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
import java.io.BufferedWriter
import java.net.InetSocketAddress
import java.net.Socket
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
    fun connect(host: String, port: Int, token: String, reuseToken: Boolean, promise: Promise) {
        val active = Connection()
        replaceConnection(active)
        Thread({
            try {
                val secret = if (reuseToken) secrets.get() else token
                active.socket.connect(InetSocketAddress(host, port), 8_000)
                active.socket.soTimeout = 8_000
                val input = active.socket.getInputStream().bufferedReader(Charsets.UTF_8)
                val output = active.socket.getOutputStream().bufferedWriter(Charsets.UTF_8)
                if (secret.isNotBlank()) {
                    output.write(JSONObject().put("auth", secret).toString())
                    output.newLine()
                    output.flush()
                    check(JSONObject(input.readLine() ?: "{}").optString("ev") == "relay_ok")
                }

                val hello = JSONObject().put("v", 1).put("req", "hello").put("id", 0)
                    .put("min_version", 1).put("max_version", 1).put("client", "jcode-mobile/0.3.0")
                output.write(hello.toString())
                output.newLine()
                output.flush()
                val greeting = JSONObject(input.readLine() ?: "{}")
                check(greeting.optString("ev") == "hello_ok")

                synchronized(this) {
                    check(connection === active)
                    secrets.put(secret)
                    prefs.edit().putString("host", host).putString("port", port.toString()).apply()
                    active.writer = output
                    active.socket.soTimeout = 0
                    promise.resolve(greeting.optString("server", "jcode"))
                }
                while (true) {
                    val line = input.readLine() ?: break
                    emit(active, "jcodeFrame", line)
                }
                emit(active, "jcodeClosed", "Koneksi ke relay terputus.")
            } catch (_: Exception) {
                promise.reject("RELAY_CONNECTION", "Gagal terhubung. Periksa alamat, jaringan, dan token relay.")
                emit(active, "jcodeClosed", "Koneksi ke relay terputus.")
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
