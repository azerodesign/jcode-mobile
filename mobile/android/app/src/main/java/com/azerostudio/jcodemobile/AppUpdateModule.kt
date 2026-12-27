package com.azerostudio.jcodemobile

import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class AppUpdateModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
    private val worker = Executors.newSingleThreadExecutor()

    override fun getName() = "JcodeAppUpdate"

    @ReactMethod
    fun installRelease(url: String, promise: Promise) {
        if (!RELEASE_APK.matches(url)) {
            promise.reject("UPDATE_URL", "Alamat APK bukan aset rilis resmi jcode-mobile.")
            return
        }
        if (!context.packageManager.canRequestPackageInstalls()) {
            try {
                open(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${context.packageName}")))
                promise.resolve("permission")
            } catch (_: Exception) {
                promise.reject("UPDATE_PERMISSION", "Buka izin penginstalan aplikasi di setelan Android.")
            }
            return
        }

        worker.execute {
            var error = "APK gagal diunduh. Cek koneksi internet lalu coba lagi."
            var download: File? = null
            try {
                val folder = File(context.cacheDir, "updates").apply { mkdirs() }
                download = File.createTempFile("jcode-mobile-", ".apk", folder)
                downloadApk(url, download)
                progress("verifying", 0, 0)
                error = "APK tidak cocok dengan aplikasi terpasang atau versinya tidak lebih baru."
                verifyApk(download)
                error = "Installer Android gagal dibuka."
                val uri = FileProvider.getUriForFile(context, "${context.packageName}.updates", download)
                open(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
                folder.listFiles()?.filter { it != download }?.forEach { it.delete() }
                promise.resolve("installer")
            } catch (_: Exception) {
                download?.delete()
                promise.reject("UPDATE_FAILED", error)
            }
        }
    }

    private fun progress(stage: String, bytes: Long, total: Long) {
        if (!context.hasActiveReactInstance()) return
        val event = Arguments.createMap().apply {
            putString("stage", stage)
            putDouble("bytes", bytes.toDouble())
            putDouble("total", total.toDouble())
        }
        context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("JcodeUpdateProgress", event)
    }

    private fun downloadApk(url: String, file: File) {
        val connection = URL(url).openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 15_000
            connection.readTimeout = 30_000
            check(connection.responseCode == HttpURLConnection.HTTP_OK)
            val total = connection.contentLengthLong.coerceAtLeast(0)
            check(total <= MAX_APK_BYTES)
            progress("downloading", 0, total)
            connection.inputStream.use { input ->
                file.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    var size = 0L
                    var lastReport = SystemClock.elapsedRealtime()
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        size += count
                        check(size <= MAX_APK_BYTES)
                        output.write(buffer, 0, count)
                        val now = SystemClock.elapsedRealtime()
                        if (now - lastReport >= 200) {
                            progress("downloading", size, total)
                            lastReport = now
                        }
                    }
                    check(total == 0L || size == total)
                    progress("downloading", size, total)
                }
            }
        } finally {
            connection.disconnect()
        }
    }

    @Suppress("DEPRECATION")
    private fun verifyApk(file: File) {
        val manager = context.packageManager
        val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES
            else PackageManager.GET_SIGNATURES
        val installed = manager.getPackageInfo(context.packageName, flags)
        val candidate = checkNotNull(manager.getPackageArchiveInfo(file.absolutePath, flags))
        check(candidate.packageName == installed.packageName)
        check(versionCode(candidate) > versionCode(installed))
        val expected = signers(installed)
        check(expected.isNotEmpty() && signers(candidate) == expected)
    }

    @Suppress("DEPRECATION")
    private fun signers(info: PackageInfo) =
        (if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners
            else info.signatures).orEmpty().toSet()

    @Suppress("DEPRECATION")
    private fun versionCode(info: PackageInfo) =
        if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()

    private fun open(intent: Intent) {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    override fun invalidate() {
        worker.shutdown()
        super.invalidate()
    }

    private companion object {
        const val MAX_APK_BYTES = 160L * 1024 * 1024
        val RELEASE_APK = Regex(
            """https://github\.com/azerodesign/jcode-mobile/releases/download/(v\d+\.\d+\.\d+)/jcode-mobile-\1\.apk"""
        )
    }
}
