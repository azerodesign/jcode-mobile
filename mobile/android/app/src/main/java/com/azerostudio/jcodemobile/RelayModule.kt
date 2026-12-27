package com.azerostudio.jcodemobile

import android.content.Context
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import org.json.JSONObject
import android.util.Base64
import android.util.Log
import java.io.BufferedWriter
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.concurrent.Executors

class RelayPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
        listOf(RelayModule(context))

    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
        emptyList()
}

class RelayModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    private class Connection(val socket: Socket = Socket()) {
        @Volatile var writer: BufferedWriter? = null
    }

    private val writes = Executors.newSingleThreadExecutor()
    private val prefs = context.getSharedPreferences("jcode_mobile", Context.MODE_PRIVATE)
    private val secrets = SecureTokenStore(context)
    private var connection: Connection? = null

    override fun getName() = "JcodeRelay"

    @ReactMethod
    fun addListener(event: String) = Unit

    @ReactMethod
    fun removeListeners(count: Int) = Unit

    @ReactMethod
    fun loadPairing(promise: Promise) {
        promise.resolve(Arguments.createMap().apply {
            putString("host", prefs.getString("host", ""))
            putString("port", prefs.getString("port", "7331"))
            putBoolean("hasToken", secrets.get().isNotEmpty())
        })
    }

    @ReactMethod
    fun readFileBase64(uri: String, promise: Promise) {
        try {
            val stream = context.contentResolver.openInputStream(android.net.Uri.parse(uri))
                ?: throw IllegalStateException("File tidak bisa dibaca.")
            stream.use { promise.resolve(Base64.encodeToString(it.readBytes(), Base64.NO_WRAP)) }
        } catch (error: Exception) {
            promise.reject("ATTACHMENT_READ", error.message ?: "File tidak bisa dibaca.")
        }
    }

    @ReactMethod
    fun connect(host: String, port: Int, token: String, reuseToken: Boolean, promise: Promise) {
        val active = Connection()
        replaceConnection(active)
        Thread({
            var ready = false
            var error = "Relay tidak bisa dijangkau. Cek IP, port, dan jaringan privat di HP."
            try {
                val secret = if (reuseToken) secrets.get() else token
                active.socket.connect(InetSocketAddress(host, port), 12_000)
                active.socket.soTimeout = 12_000
                val input = active.socket.getInputStream().bufferedReader(Charsets.UTF_8)
                val output = active.socket.getOutputStream().bufferedWriter(Charsets.UTF_8)
                if (secret.isNotBlank()) {
                    error = "Relay tidak membalas autentikasi. Cek apakah port ini milik jcode-relay."
                    Log.i("JcodeRelay", "handshake tcp_connected auth_sending")
                    output.write(JSONObject().put("auth", secret).toString())
                    output.newLine()
                    output.flush()
                    when (JSONObject(input.readLine() ?: "{}").optString("ev")) {
                        "relay_ok" -> Log.i("JcodeRelay", "handshake relay_ok")
                        "relay_denied" -> {
                            error = "Token ditolak relay. Masukkan kembali token dari mesin yang menjalankan relay."
                            throw IllegalStateException(error)
                        }
                        "error" -> {
                            error = "Relay tidak bisa membuka API jcode. Cek jcode serve, API bridge, dan path jcode-api.sock."
                            throw IllegalStateException(error)
                        }
                        else -> throw IllegalStateException(error)
                    }
                }

                error = if (secret.isBlank()) {
                    "jcode tidak membalas handshake. Isi token jika memakai jcode-relay."
                } else {
                    "Relay menerima token, tetapi API jcode tidak menyelesaikan handshake."
                }
                val hello = JSONObject().put("v", 1).put("req", "hello").put("id", 1)
                    .put("min_version", 1).put("max_version", 1).put("client", "jcode-mobile/0.3.0")
                output.write(hello.toString())
                output.newLine()
                output.flush()
                Log.i("JcodeRelay", "handshake hello_sent")
                val greeting = generateSequence { input.readLine() }
                    .take(32)
                    .filter { it.isNotBlank() }
                    .map { JSONObject(it) }
                    .firstOrNull {
                        val event = it.optString("ev")
                        event == "hello_ok" || event == "error" || event == "relay_denied"
                    } ?: throw IllegalStateException(error)
                check(greeting.optString("ev") == "hello_ok")
                Log.i("JcodeRelay", "handshake hello_ok")

                synchronized(this) {
                    check(connection === active)
                    error = "Pairing berhasil, tetapi Android gagal menyimpan token. Coba lagi."
                    if (!reuseToken) secrets.put(secret)
                    prefs.edit().putString("host", host).putString("port", port.toString()).apply()
                    active.writer = output
                    active.socket.soTimeout = 0
                    ready = true
                    promise.resolve(greeting.optString("server", "jcode"))
                }
                while (true) {
                    val line = input.readLine() ?: break
                    emit(active, "jcodeFrame", line)
                }
                emit(active, "jcodeClosed", "Koneksi ke relay terputus.")
            } catch (cause: Exception) {
                if (ready) {
                    emit(active, "jcodeClosed", "Koneksi ke relay terputus.")
                } else {
                    val message = when (cause) {
                        is UnknownHostException -> "Alamat relay tidak ditemukan. Cek IP atau nama host."
                        is SocketTimeoutException -> "$error Waktu tunggu habis."
                        else -> error
                    }
                    Log.w("JcodeRelay", "handshake_failed stage=pre_ready reason=${cause::class.simpleName}")
                    promise.reject("RELAY_CONNECTION", message)
                }
            } finally {
                runCatching { active.socket.close() }
                synchronized(this) {
                    if (connection === active) connection = null
                }
            }
        }, "jcode-relay-reader").start()
    }

    @ReactMethod
    fun send(frame: String, promise: Promise) {
        val active = synchronized(this) { connection }
        writes.execute {
            try {
                val writer = checkNotNull(active?.writer)
                writer.write(frame)
                writer.newLine()
                writer.flush()
                promise.resolve(null)
            } catch (_: Exception) {
                promise.reject("RELAY_WRITE", "Pesan gagal dikirim ke relay.")
            }
        }
    }

    @ReactMethod
    fun disconnect() = replaceConnection(null)

    @Synchronized
    private fun replaceConnection(next: Connection?) {
        val previous = connection
        connection = next
        runCatching { previous?.socket?.close() }
    }

    @Synchronized
    private fun emit(active: Connection, name: String, text: String) {
        if (connection === active && context.hasActiveReactInstance()) {
            context.emitDeviceEvent(name, text)
        }
    }

    override fun invalidate() {
        disconnect()
        writes.shutdownNow()
        super.invalidate()
    }
}
