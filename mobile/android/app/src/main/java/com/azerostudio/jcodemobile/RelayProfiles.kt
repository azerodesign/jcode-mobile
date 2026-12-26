package com.azerostudio.jcodemobile

import android.content.Context
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import org.json.JSONObject
import java.util.UUID

/** Keeps profile metadata and encrypted credentials in one preference transaction. */
internal class RelayProfiles(context: Context) {
    private val prefs = context.getSharedPreferences("jcode_mobile", Context.MODE_PRIVATE)
    private val secrets = SecureTokenStore(context)

    data class Target(val id: String, val host: String, val port: Int, val ciphertext: String)

    private fun records(): JSONObject {
        prefs.getString(PROFILES, null)?.let { return JSONObject(it) }
        val profiles = JSONObject()
        val host = prefs.getString("host", "").orEmpty()
        val port = prefs.getString("port", "7331")?.toIntOrNull() ?: 7331
        val change = prefs.edit()
        if (host.isNotBlank() && port in 1..65535) {
            val id = UUID.randomUUID().toString()
            profiles.put(id, JSONObject().put("name", host).put("host", host).put("port", port)
                .put("autoReconnect", prefs.getBoolean("auto_reconnect", true))
                .put("ciphertext", secrets.legacyCiphertext()))
            change.putString(LAST, id)
        }
        check(change.putString(PROFILES, profiles.toString()).remove("host").remove("port")
            .remove("auto_reconnect").commit())
        secrets.clearLegacy()
        return profiles
    }

    @Synchronized
    fun snapshot(): WritableMap {
        val profiles = records()
        return Arguments.createMap().apply {
            putString("lastProfileId", prefs.getString(LAST, null))
            putArray("profiles", Arguments.createArray().apply {
                for (id in profiles.keys()) {
                    val profile = profiles.getJSONObject(id)
                    pushMap(Arguments.createMap().apply {
                        putString("id", id)
                        putString("name", profile.getString("name"))
                        putString("host", profile.getString("host"))
                        putInt("port", profile.getInt("port"))
                        putBoolean("autoReconnect", profile.getBoolean("autoReconnect"))
                        putBoolean("hasToken", profile.optString("ciphertext").isNotEmpty())
                    })
                }
            })
        }
    }

    @Synchronized
    fun save(id: String?, name: String, host: String, port: Int, auto: Boolean, token: String): String {
        val profiles = records()
        val key = id ?: UUID.randomUUID().toString()
        require(host.isNotBlank() && name.isNotBlank() && port in 1..65535)
        val old = id?.let { profiles.getJSONObject(it) }
        val sameEndpoint = old != null && old.optString("host") == host && old.optInt("port") == port
        val previousToken = old?.optString("ciphertext").orEmpty()
        require(sameEndpoint || previousToken.isEmpty() || token.isNotBlank()) {
            "Masukkan token untuk alamat atau port baru."
        }
        val secret = when {
            token.isNotBlank() -> secrets.encrypt(token)
            sameEndpoint -> previousToken
            else -> ""
        }
        profiles.put(key, JSONObject().put("name", name).put("host", host).put("port", port)
            .put("autoReconnect", auto).put("ciphertext", secret))
        val change = prefs.edit().putString(PROFILES, profiles.toString())
        if (old != null && !sameEndpoint && prefs.getString(LAST, null) == key) change.remove(LAST)
        check(change.commit())
        return key
    }

    @Synchronized
    fun delete(id: String) {
        val profiles = records()
        profiles.remove(id)
        val change = prefs.edit().putString(PROFILES, profiles.toString())
        if (prefs.getString(LAST, null) == id) change.remove(LAST)
        check(change.commit())
    }

    @Synchronized
    fun target(id: String): Target = records().getJSONObject(id).let {
        Target(id, it.getString("host"), it.getInt("port"), it.optString("ciphertext"))
    }

    @Synchronized
    fun token(target: Target): String = secrets.decrypt(target.ciphertext)

    @Synchronized
    fun markConnected(snapshot: Target) {
        check(target(snapshot.id) == snapshot) { "Profil relay berubah. Sambungkan ulang." }
        check(prefs.edit().putString(LAST, snapshot.id).commit())
    }

    @Synchronized
    fun disableReconnect(id: String) {
        val profiles = records()
        val profile = profiles.optJSONObject(id) ?: return
        profile.put("autoReconnect", false)
        check(prefs.edit().putString(PROFILES, profiles.toString()).commit())
    }

    private companion object {
        const val PROFILES = "relay_profiles_v1"
        const val LAST = "last_connected_relay"
    }
}
