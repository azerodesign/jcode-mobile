package com.azerostudio.jcodemobile

import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

/*
 * jcode-mobile MVP (v0.1.0) — companion, bukan IDE di HP.
 * HP buat kirim tugas ke jcode yang jalan di mesin/VPS, lihat status,
 * dan review hasil. Pairing: URL server + token disimpan lokal.
 * Protokol MVP: POST {base}/task {"prompt": "..."} dengan header
 * Authorization: Bearer <token>; balasan JSON {"reply": "..."} atau
 * teks polos. Server jcode-nya menyusul — UI + pairing + kirim tugas
 * sudah nyata dan bisa dites ke endpoint apa pun yang cocok.
 */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    primary = Color(0xFFF5F5F5),
                    onPrimary = Color(0xFF0A0A0A),
                    background = Color(0xFF0A0A0A),
                    surface = Color(0xFF141414),
                    surfaceContainerLow = Color(0xFF1C1C1C),
                    onSurface = Color(0xFFF5F5F5),
                    onSurfaceVariant = Color(0xFFA3A3A3)
                )
            ) {
                Surface(Modifier.fillMaxSize()) { CompanionScreen() }
            }
        }
    }
}

private data class Msg(val fromMe: Boolean, val text: String)

@Composable
private fun CompanionScreen() {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("jcode_pairing", Context.MODE_PRIVATE) }
    var baseUrl by remember { mutableStateOf(prefs.getString("base_url", "") ?: "") }
    var token by remember { mutableStateOf(prefs.getString("token", "") ?: "") }
    var paired by remember { mutableStateOf(baseUrl.isNotBlank()) }
    var prompt by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val messages = remember { mutableStateListOf<Msg>() }
    val scope = rememberCoroutineScope()

    Column(Modifier.fillMaxSize().padding(20.dp)) {
        Text("jcode", style = MaterialTheme.typography.headlineLarge,
            fontWeight = FontWeight.ExtraBold, fontFamily = FontFamily.Monospace)
        Text(
            if (paired) "Terhubung ke $baseUrl" else "Companion buat jcode di mesin/VPS lu",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Spacer(Modifier.height(16.dp))

        if (!paired) {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(
                    containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
            ) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("Pairing", fontWeight = FontWeight.Bold,
                        style = MaterialTheme.typography.titleMedium)
                    OutlinedTextField(
                        value = baseUrl, onValueChange = { baseUrl = it },
                        label = { Text("URL server jcode (https://…)") },
                        modifier = Modifier.fillMaxWidth(), singleLine = true
                    )
                    OutlinedTextField(
                        value = token, onValueChange = { token = it },
                        label = { Text("Token pairing") },
                        modifier = Modifier.fillMaxWidth(), singleLine = true
                    )
                    Button(
                        modifier = Modifier.fillMaxWidth(),
                        enabled = baseUrl.isNotBlank(),
                        onClick = {
                            prefs.edit().putString("base_url", baseUrl.trim())
                                .putString("token", token.trim()).apply()
                            paired = true
                            messages += Msg(false,
                                "Pairing kesimpen. Kirim tugas pertama lu — jcode di server yang ngerjain, HP ini remote-nya.")
                        }
                    ) { Text("Simpan pairing") }
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.weight(1f).fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                items(messages) { msg ->
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(
                            containerColor = if (msg.fromMe)
                                MaterialTheme.colorScheme.surfaceContainerLow
                            else MaterialTheme.colorScheme.surface)
                    ) {
                        Column(Modifier.padding(14.dp)) {
                            Text(if (msg.fromMe) "lu" else "jcode",
                                style = MaterialTheme.typography.labelSmall,
                                fontFamily = FontFamily.Monospace,
                                color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(msg.text, style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = prompt, onValueChange = { prompt = it },
                    label = { Text("Tugas buat jcode…") },
                    modifier = Modifier.weight(1f)
                )
                Button(
                    enabled = prompt.isNotBlank() && !busy,
                    onClick = {
                        val task = prompt.trim(); prompt = ""; busy = true
                        messages += Msg(true, task)
                        scope.launch {
                            val reply = sendTask(baseUrl, token, task)
                            messages += Msg(false, reply)
                            busy = false
                        }
                    }
                ) { Text(if (busy) "…" else "Kirim") }
            }
            Spacer(Modifier.height(8.dp))
            Button(
                modifier = Modifier.fillMaxWidth(),
                onClick = { paired = false }
            ) { Text("Ganti pairing") }
        }
    }
}

private suspend fun sendTask(baseUrl: String, token: String, prompt: String): String =
    withContext(Dispatchers.IO) {
        try {
            val url = URL(baseUrl.trimEnd('/') + "/task")
            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 15_000
                readTimeout = 120_000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                if (token.isNotBlank()) setRequestProperty("Authorization", "Bearer $token")
            }
            conn.outputStream.use {
                it.write(JSONObject().put("prompt", prompt).toString().toByteArray())
            }
            val code = conn.responseCode
            val body = (if (code in 200..299) conn.inputStream else conn.errorStream)
                ?.bufferedReader()?.readText().orEmpty()
            if (code !in 200..299) return@withContext "Server balas $code: ${body.take(300)}"
            try {
                val json = JSONObject(body)
                json.optString("reply").ifBlank { body.take(4000) }
            } catch (_: Exception) {
                body.take(4000).ifBlank { "(balasan kosong dari server)" }
            }
        } catch (e: Exception) {
            "Nggak nyampe ke server: ${e.message}. Cek URL pairing + server jcode-nya jalan atau belum."
        }
    }
