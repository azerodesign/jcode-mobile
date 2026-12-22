package com.azerostudio.jcodemobile

import android.os.Handler
import android.os.Looper
import org.json.JSONObject
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.atomic.AtomicLong

/**
 * Transport: TCP NDJSON to jcode-relay (adapter) -> Unix socket
 * jcode-api.sock -> jcode harness API v1. jcode itself has no TCP/token
 * pairing; see README "Protokol". Empty token = skip relay auth line
 * (e.g. socat/SSH-forwarded raw socket).
 */
class JcodeClient(private val listener: Listener) {

    interface Listener {
        fun onEvent(ev: JSONObject)
        fun onConnectionChanged(connected: Boolean, message: String)
    }

    private val main = Handler(Looper.getMainLooper())
    private val nextId = AtomicLong(1)
    @Volatile private var socket: Socket? = null
    @Volatile private var writer: BufferedWriter? = null
    @Volatile var connected: Boolean = false
        private set
    @Volatile private var demo = false

    fun connect(host: String, port: Int, token: String) {
        disconnect(silent = true)
        demo = false
        Thread({
            try {
                val s = Socket()
                s.connect(InetSocketAddress(host, port), 8000)
                s.tcpNoDelay = true
                socket = s
                val w = BufferedWriter(OutputStreamWriter(s.getOutputStream(), "UTF-8"))
                writer = w
                val reader = BufferedReader(InputStreamReader(s.getInputStream(), "UTF-8"))
                if (token.isNotEmpty()) {
                    w.write(JSONObject().put("auth", token).toString()); w.write("\n"); w.flush()
                    val first = reader.readLine()
                        ?: throw IllegalStateException("relay menutup koneksi")
                    val ev = JSONObject(first).optString("ev")
                    if (ev == "relay_denied") throw IllegalStateException("token ditolak relay")
                    if (ev != "relay_ok") throw IllegalStateException("respons relay aneh: $ev")
                }
                connected = true
                post { listener.onConnectionChanged(true, "terhubung ke $host:$port") }
                send("hello", JSONObject()
                    .put("min_version", 1).put("max_version", 1)
                    .put("client", "jcode-mobile/0.1.0")
                    .put("supports_tool_output_delta", true))
                while (true) {
                    val line = reader.readLine() ?: break
                    if (line.isBlank()) continue
                    val ev = try { JSONObject(line) } catch (e: Exception) { continue }
                    post { listener.onEvent(ev) }
                }
                throw IllegalStateException("koneksi ditutup server")
            } catch (e: Exception) {
                val was = connected
                connected = false
                if (!demo) post {
                    listener.onConnectionChanged(false, e.message ?: "gagal connect")
                }
                if (was) { /* status handled by UI */ }
            }
        }, "jcode-reader").start()
    }

    /** In-app scripted demo (same event shapes as mock-jcode). Clearly
     *  labeled DEMO in UI; no network. */
    fun connectDemo() {
        disconnect(silent = true)
        demo = true
        connected = true
        post { listener.onConnectionChanged(true, "mode DEMO (mock lokal)") }
        DemoEngine.start(this)
    }

    val isDemo: Boolean get() = demo

    fun disconnect(silent: Boolean = false) {
        demo = false
        connected = false
        try { socket?.close() } catch (e: Exception) { }
        socket = null
        writer = null
        if (!silent) post { listener.onConnectionChanged(false, "terputus") }
    }

    fun send(req: String, fields: JSONObject = JSONObject()): Long {
        val id = nextId.getAndIncrement()
        if (demo) {
            DemoEngine.handle(this, req, fields, id)
            return id
        }
        val frame = JSONObject()
            .put("v", 1).put("id", id).put("req", req)
        val keys = fields.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            frame.put(k, fields.get(k))
        }
        Thread({
            try {
                val w = writer ?: return@Thread
                synchronized(w) {
                    w.write(frame.toString()); w.write("\n"); w.flush()
                }
            } catch (e: Exception) {
                connected = false
                post { listener.onConnectionChanged(false, "gagal kirim: ${e.message}") }
            }
        }, "jcode-writer").start()
        return id
    }

    fun emitDemo(ev: JSONObject) = post { listener.onEvent(ev) }

    private fun post(block: () -> Unit) = main.post(block)

    // Convenience requests -------------------------------------------------
    fun listSessions() = send("list_sessions", JSONObject().put("limit", 50))
    fun createSession(workingDir: String?) = send(
        "create_session",
        if (workingDir.isNullOrBlank()) JSONObject()
        else JSONObject().put("working_dir", workingDir),
    )
    fun attachSession(id: String) =
        send("attach_session", JSONObject().put("session_id", id))
    fun getHistory(id: String) =
        send("get_history", JSONObject().put("session_id", id))
    fun sendMessage(sessionId: String, content: String) = send(
        "send_message",
        JSONObject().put("session_id", sessionId).put("content", content),
    )
    fun softInterrupt(sessionId: String, content: String) = send(
        "soft_interrupt",
        JSONObject().put("session_id", sessionId).put("content", content),
    )
    fun cancel(sessionId: String) =
        send("cancel", JSONObject().put("session_id", sessionId))
    fun permissionResponse(sessionId: String, requestId: String, decision: String) = send(
        "permission_response",
        JSONObject().put("session_id", sessionId)
            .put("request_id", requestId).put("decision", decision),
    )
    fun ping() = send("ping")
}

/** Scripted demo mirroring rust/src/bin/mock-jcode.rs event shapes. */
object DemoEngine {
    private var attached = "mock-fox-001"

    private fun ev(name: String, vararg pairs: Pair<String, Any>): JSONObject {
        val o = JSONObject().put("v", 1).put("ev", name)
        for ((k, v) in pairs) o.put(k, v)
        return o
    }

    private fun session(id: String, title: String, status: String, dir: String): JSONObject =
        JSONObject().put("session_id", id).put("title", title)
            .put("status", status).put("working_dir", dir)
            .put("updated_at_ms", System.currentTimeMillis())

    fun start(client: JcodeClient) {
        client.emitDemo(ev("hello_ok", "version" to 1, "server" to "mock-jcode/0.1.0 (DEMO)"))
    }

    fun handle(client: JcodeClient, req: String, fields: JSONObject, id: Long) {
        fun reply(o: JSONObject) { o.put("reply_to", id); client.emitDemo(o) }
        when (req) {
            "hello" -> start(client)
            "ping" -> reply(ev("pong"))
            "list_sessions" -> {
                val arr = org.json.JSONArray()
                    .put(session("mock-fox-001", "Perbaiki login KasFlow", "idle", "/home/wildan/kasflow"))
                    .put(session("mock-owl-002", "Refactor bot Kuro", "generating", "/home/wildan/wa-group-bot"))
                    .put(session("mock-bear-003", "Eksperimen AzeroMotion", "idle", "/home/wildan/azeromotion"))
                reply(ev("sessions", "sessions" to arr))
            }
            "create_session" -> {
                attached = "mock-new-004"
                reply(ev("attached", "session" to session(attached, "Sesi baru (mock)", "idle", "/home/wildan")))
            }
            "attach_session" -> {
                attached = fields.optString("session_id", "mock-fox-001")
                reply(ev("attached", "session" to session(attached, "Perbaiki login KasFlow", "idle", "/home/wildan/kasflow")))
                client.emitDemo(ev("model_info", "session_id" to attached, "provider" to "mock", "model" to "mock-model-1"))
                client.emitDemo(ev("session_status", "session_id" to attached, "status" to "idle"))
            }
            "get_history" -> {
                val msgs = org.json.JSONArray()
                    .put(JSONObject().put("role", "user").put("content", "login kasflow error 500, cek dong"))
                    .put(JSONObject().put("role", "assistant").put("content", "Siap, gue cek handler login-nya. Ketemu: session cookie nggak ke-set karena SameSite. Mau gue perbaiki?"))
                reply(ev("history", "session_id" to attached, "messages" to msgs))
            }
            "send_message", "soft_interrupt" -> {
                val content = fields.optString("content")
                reply(ev("ok"))
                Thread({
                    fun emit(o: JSONObject) = client.emitDemo(o)
                    emit(ev("message_accepted", "session_id" to attached))
                    emit(ev("session_status", "session_id" to attached, "status" to "generating"))
                    for (chunk in listOf("Oke, ngerjain: ", content, "\n\nGue edit file-nya sekarang.")) {
                        Thread.sleep(350)
                        emit(ev("text_delta", "session_id" to attached, "text" to chunk))
                    }
                    emit(ev("tool_start", "session_id" to attached, "call_id" to "c1", "name" to "edit"))
                    emit(ev("tool_input_delta", "session_id" to attached, "call_id" to "c1",
                        "delta" to """{"path":"src/auth.ts","old_string":"sameSite: 'strict'","new_string":"sameSite: 'lax'"}"""))
                    Thread.sleep(300)
                    emit(ev("permission_request", "session_id" to attached,
                        "request_id" to "perm-1", "tool_name" to "edit",
                        "description" to "Edit src/auth.ts\n\ndiff --git a/src/auth.ts b/src/auth.ts\n--- a/src/auth.ts\n+++ b/src/auth.ts\n@@ -12,3 +12,3 @@\n res.cookie('session', token, {\n-  sameSite: 'strict',\n+  sameSite: 'lax',\n   httpOnly: true,\n })"))
                }, "demo-turn").start()
            }
            "permission_response" -> {
                val decision = fields.optString("decision", "deny")
                reply(ev("ok"))
                Thread({
                    val denied = decision == "deny"
                    client.emitDemo(ev("tool_done", "session_id" to attached, "call_id" to "c1",
                        "name" to "edit", "output" to if (denied) "ditolak user" else "src/auth.ts updated"))
                    Thread.sleep(300)
                    client.emitDemo(ev("text_delta", "session_id" to attached,
                        "text" to if (denied) "Oke, edit dibatalkan. Nggak ada file yang berubah."
                        else "Beress. Cookie sekarang SameSite=Lax, login harusnya jalan lagi."))
                    client.emitDemo(ev("text_done", "session_id" to attached))
                    client.emitDemo(ev("session_status", "session_id" to attached, "status" to "idle"))
                    client.emitDemo(ev("turn_done", "session_id" to attached, "success" to true))
                }, "demo-perm").start()
            }
            "cancel" -> {
                reply(ev("ok"))
                client.emitDemo(ev("turn_done", "session_id" to attached, "success" to false))
            }
        }
    }
}
