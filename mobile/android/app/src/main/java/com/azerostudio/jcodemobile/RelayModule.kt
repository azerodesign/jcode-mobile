package com.azerostudio.jcodemobile

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import org.json.JSONObject
import android.util.Base64
import java.io.BufferedWriter
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.concurrent.Executors

class RelayPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
        listOf(RelayModule(context), AppUpdateModule(context))

    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
        emptyList()
}

class RelayModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    private class Connection(val socket: Socket = Socket()) {
        @Volatile var writer: BufferedWriter? = null
    }

    private val writes = Executors.newSingleThreadExecutor()
    private val profiles = RelayProfiles(context)
    private var connection: Connection? = null

    override fun getName() = "JcodeRelay"

    @ReactMethod
    fun addListener(event: String) = Unit

    @ReactMethod
    fun removeListeners(count: Int) = Unit

    @ReactMethod
    fun loadProfiles(promise: Promise) = profileRequest(promise, "Profil relay gagal dibaca.") {
        profiles.snapshot()
    }

    @ReactMethod
    fun saveProfile(id: String?, name: String, host: String, port: Int, auto: Boolean,
                    token: String, promise: Promise) = profileRequest(promise, "Profil relay gagal disimpan.") {
        profiles.save(id, name, host, port, auto, token)
    }

    @ReactMethod
    fun deleteProfile(id: String, promise: Promise) = profileRequest(promise, "Profil relay gagal dihapus.") {
        profiles.delete(id)
    }

    @ReactMethod
    fun disableReconnect(id: String, promise: Promise) = profileRequest(promise, "Setelan relay gagal disimpan.") {
        profiles.disableReconnect(id)
    }

    private fun profileRequest(promise: Promise, failure: String, action: () -> Any?) {
        try {
            val result = action()
            promise.resolve(if (result == Unit) null else result)
        } catch (error: IllegalArgumentException) {
            promise.reject("RELAY_PROFILE", error.message ?: failure)
        } catch (_: Exception) {
            promise.reject("RELAY_PROFILE", failure)
        }
    }

    @ReactMethod
    fun copyText(text: String, promise: Promise) = profileRequest(promise, "Kode gagal disalin.") {
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText("Kode jcode", text))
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
    fun connectProfile(id: String, promise: Promise) {
        val target = try {
            profiles.target(id)
        } catch (_: Exception) {
            promise.reject("RELAY_PROFILE", "Profil relay tidak ditemukan.")
            return
        }
        val active = Connection()
        replaceConnection(active)
        Thread({
            var ready = false
            var error = "Relay tidak bisa dijangkau. Cek IP, port, dan jaringan privat di HP."
            try {
                val secret = profiles.token(target)
                active.socket.connect(InetSocketAddress(target.host, target.port), 12_000)
                active.socket.keepAlive = true
                active.socket.soTimeout = 12_000
                val input = active.socket.getInputStream().bufferedReader(Charsets.UTF_8)
                val output = active.socket.getOutputStream().bufferedWriter(Charsets.UTF_8)
                if (secret.isNotBlank()) {
                    error = "Relay tidak membalas autentikasi. Cek apakah port ini milik jcode-relay."
                    output.write(JSONObject().put("auth", secret).toString())
                    output.newLine()
                    output.flush()
                    when (JSONObject(input.readLine() ?: "{}").optString("ev")) {
                        "relay_ok" -> Unit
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
                    .put("min_version", 1).put("max_version", 1).put("client", "jcode-mobile/0.3.7")
                output.write(hello.toString())
                output.newLine()
                output.flush()
                val greeting = generateSequence { input.readLine() }
                    .take(32)
                    .filter { it.isNotBlank() }
                    .map { JSONObject(it) }
                    .firstOrNull {
                        val event = it.optString("ev")
                        event == "hello_ok" || event == "error" || event == "relay_denied"
                    } ?: throw IllegalStateException(error)
                check(greeting.optString("ev") == "hello_ok")

                synchronized(this) {
                    check(connection === active)
                    error = "Profil relay berubah atau gagal disimpan. Sambungkan ulang."
                    profiles.markConnected(target)
                    active.writer = output
                    active.socket.soTimeout = 0
                    ready = true
                    emit(active, "jcodeFrame", greeting.toString())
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
