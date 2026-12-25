package com.azerostudio.jcodemobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Shapes
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.animation.animateContentSize
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/*
 * jcode-mobile v0.1.1 — companion remote buat jcode (1jehuang/jcode),
 * BUKAN IDE di HP. Daftar sesi di depan, status agent jelas, chat tugas
 * streaming, review diff approve/reject (pola remote-agent kayak
 * opencode mobile).
 *
 * Transport nyata: TCP NDJSON ke jcode-relay (rust/src/bin/jcode-relay.rs)
 * -> Unix socket jcode-api.sock -> harness API v1 jcode. jcode sendiri
 * nggak punya TCP/token pairing; relay itu adapter kita. Koneksi ke
 * daemon jcode asli BELUM terverifikasi (butuh relay jalan di mesin/VPS).
 * Tanpa pairing: mode demo lokal, selalu dilabeli DEMO LOKAL / BELUM PAIRING.
 */

private val Bg = Color(0xFF09090B)
private val Surface1 = Color(0xFF111113)
private val Surface2 = Color(0xFF17171A)
private val Surface3 = Color(0xFF1F1F23)
private val Border = Color(0xFF26262C)
private val Fg = Color(0xFFF5F5F5)
private val Muted = Color(0xFFA1A1AA)
private val Faint = Color(0xFF71717A)
private val Accent = Color(0xFF00E5FF)
private val Purple = Color(0xFF723EC3)
private val PurpleLight = Color(0xFF9D7BEB)
private val Green = Color(0xFF4ADE80)
private val Red = Color(0xFFF87171)
private val Amber = Color(0xFFFBBF24)

enum class Screen(val label: String, val icon: Int) {
    HOME("Beranda", R.drawable.ic_home),
    TASK("Tugas", R.drawable.ic_task),
    DIFF("Diff", R.drawable.ic_diff),
    PAIRING("Pairing", R.drawable.ic_link),
    SETTINGS("Setelan", R.drawable.ic_settings),
}

data class TaskItem(
    val id: Long,
    val prompt: String,
    val agent: String,
    val model: String,
    var status: String,
    val demo: Boolean,
    var reply: String = "",
)

class AppState(private val context: Context) {
    private val prefs = context.getSharedPreferences("jcode_mobile", Context.MODE_PRIVATE)
    private val secureTokens = SecureTokenStore(context)
    private val main = Handler(Looper.getMainLooper())

    var screen by mutableStateOf(Screen.HOME)
    var connected by mutableStateOf(false)
    var demoMode by mutableStateOf(false)
    var connLabel by mutableStateOf("Belum pairing")
    var serverName by mutableStateOf("")
    var agentStatus by mutableStateOf("idle")
    var attachedId by mutableStateOf<String?>(null)
    var attachedTitle by mutableStateOf("")

    var host by mutableStateOf(prefs.getString("host", "") ?: "")
    var port by mutableStateOf(prefs.getString("port", "7331") ?: "7331")
    var pairingCode by mutableStateOf(secureTokens.get().ifBlank {
        // Migrate the old plaintext token once, then remove it immediately.
        prefs.getString("pairing_code", "")?.orEmpty().also { legacy ->
            if (!legacy.isNullOrBlank()) {
                secureTokens.put(legacy)
                prefs.edit().remove("pairing_code").apply()
            }
        } ?: ""
    })
    var defaultModel by mutableStateOf(prefs.getString("default_model", "default") ?: "default")
    var defaultAgent by mutableStateOf(prefs.getString("default_agent", "jcode") ?: "jcode")

    val sessions = mutableStateListOf<SessionInfo>()
    val tasks = mutableStateListOf<TaskItem>()
    val log = mutableStateListOf<String>()

    var pendingPermission by mutableStateOf<PermissionRequest?>(null)
    var pendingDiff by mutableStateOf<ParsedDiff?>(null)
    private var pendingTaskId: Long? = null
    private var queuedPrompt: String? = null
    private var toolInputBuffer = StringBuilder()
    private val tracker = TurnTracker()

    /** Agent lagi kerja (generating / tool / nunggu approve). */
    val busy: Boolean
        get() = agentStatus.contains("generating") || agentStatus.contains("tool") ||
            agentStatus.contains("approve") || agentStatus.contains("berjalan")

    val client = JcodeClient(object : JcodeClient.Listener {
        override fun onConnectionChanged(ok: Boolean, message: String) {
            connected = ok
            if (!ok) {
                demoMode = false
                serverName = ""
                agentStatus = "idle"
            }
            connLabel = message
            addLog(message)
        }

        override fun onEvent(ev: JSONObject) = handleEvent(ev)
    })

    init {
        loadTasks()
        seedDemoSessions()
    }

    fun addLog(s: String) {
        log.add(s)
        while (log.size > 80) log.removeAt(0)
    }

    private fun seedDemoSessions() {
        if (sessions.isNotEmpty()) return
        val now = System.currentTimeMillis()
        sessions.addAll(
            listOf(
                SessionInfo("demo-fox-001", "Contoh: perbaiki login", "idle", "~/proyek", now - 12 * 60_000, false, false),
                SessionInfo("demo-owl-002", "Contoh: refactor bot", "idle", "~/bot", now - 3 * 3_600_000, false, false),
                SessionInfo("demo-bear-003", "Contoh: eksperimen UI", "idle", "~/ui", now - 26 * 3_600_000, true, false),
            )
        )
    }

    // ---- pairing / koneksi -------------------------------------------------
    fun savePairing() {
        prefs.edit()
            .putString("host", host.trim())
            .putString("port", port.trim())
            .apply()
        secureTokens.put(pairingCode.trim())
    }

    fun connectReal() {
        savePairing()
        val p = port.trim().toIntOrNull() ?: 7331
        demoMode = false
        connLabel = "Nyambung ke ${host.trim()}:$p …"
        client.connect(host.trim(), p, pairingCode.trim())
    }

    fun connectDemo() {
        demoMode = true
        client.connectDemo()
        client.listSessions()
    }

    fun disconnect() {
        client.disconnect()
        connected = false
        demoMode = false
        connLabel = "Belum pairing"
        sessions.clear()
        seedDemoSessions()
    }

    fun saveSettings() {
        prefs.edit()
            .putString("host", host.trim())
            .putString("port", port.trim())
            .putString("default_model", defaultModel)
            .putString("default_agent", defaultAgent)
            .apply()
    }

    // ---- sesi & tugas ------------------------------------------------------
    fun openSession(s: SessionInfo) {
        attachedId = s.sessionId
        attachedTitle = s.displayTitle()
        screen = Screen.TASK
        if (connected) {
            client.attachSession(s.sessionId)
            client.getHistory(s.sessionId)
        } else {
            addLog("Sesi contoh lokal dibuka: ${s.displayTitle()} (demo lokal)")
        }
    }

    fun sendTask(prompt: String, agent: String, model: String) {
        val isDemo = !connected || demoMode
        val task = TaskItem(
            id = System.currentTimeMillis(),
            prompt = prompt, agent = agent, model = model,
            status = "berjalan", demo = isDemo,
        )
        tasks.add(0, task)
        pendingTaskId = task.id
        agentStatus = "generating…"
        saveTasks()
        when {
            connected && !demoMode -> {
                val sid = attachedId
                if (sid == null) {
                    queuedPrompt = prompt
                    client.createSession(null)
                } else {
                    client.sendMessage(sid, prompt)
                }
            }
            connected && demoMode -> {
                if (attachedId == null) {
                    attachedId = "mock-fox-001"
                    attachedTitle = "Perbaiki login KasFlow (demo)"
                    client.attachSession("mock-fox-001")
                }
                client.sendMessage(attachedId!!, prompt)
            }
            else -> simulateLocal(task)
        }
    }

    /** Simulasi jujur tanpa server: label demo lokal, diff contoh. */
    private fun simulateLocal(task: TaskItem) {
        addLog("Demo lokal: tugas jalan simulasi, bukan agent asli")
        main.postDelayed({
            task.reply = "Oke, ngerjain (simulasi demo lokal): ${task.prompt}\n" +
                "Ini contoh alur — sambungkan pairing buat agent jcode beneran."
            agentStatus = "menunggu approve"
            updateTask(task.id, "menunggu approve")
            pendingPermission = PermissionRequest(
                sessionId = "demo-lokal", requestId = "demo-perm-1",
                toolName = "edit",
                description = "Edit src/auth.ts (contoh demo lokal)",
            )
            pendingDiff = DiffParser.parseUnifiedDiff(DEMO_DIFF)
            addLog("Demo lokal: ada diff contoh buat di-review")
        }, 1200)
    }

    fun decidePermission(allow: Boolean, always: Boolean = false) {
        val perm = pendingPermission ?: return
        val taskId = pendingTaskId
        pendingPermission = null
        pendingDiff = null
        if (connected) {
            client.permissionResponse(
                perm.sessionId, perm.requestId,
                when {
                    allow && always -> "allow_always"
                    allow -> "allow"
                    else -> "deny"
                },
            )
            agentStatus = "generating…"
            if (taskId != null) updateTask(taskId, "berjalan")
        } else {
            agentStatus = "idle"
            if (taskId != null) {
                updateTask(taskId, if (allow) "selesai (demo lokal)" else "ditolak (demo lokal)")
                tasks.firstOrNull { it.id == taskId }?.let {
                    it.reply += if (allow) "\nDiff contoh di-approve. (demo lokal)"
                    else "\nDiff contoh ditolak, nggak ada file berubah. (demo lokal)"
                }
                saveTasks()
            }
            notifyDone(if (allow) "Tugas selesai (demo lokal)" else "Diff ditolak (demo lokal)")
        }
        screen = Screen.TASK
    }

    fun stopCurrent() {
        val sid = attachedId
        if (connected && sid != null) client.cancel(sid)
        agentStatus = "idle"
        pendingTaskId?.let { updateTask(it, "dihentikan") }
        addLog("Tugas dihentikan")
    }

    private fun updateTask(id: Long, status: String) {
        val i = tasks.indexOfFirst { it.id == id }
        if (i >= 0) {
            tasks[i] = tasks[i].copy(status = status, reply = tasks[i].reply)
            saveTasks()
        }
    }

    private fun appendReply(text: String) {
        val id = pendingTaskId ?: return
        val i = tasks.indexOfFirst { it.id == id }
        if (i >= 0) tasks[i] = tasks[i].copy(reply = tasks[i].reply + text)
    }

    // ---- event dari server/demo -------------------------------------------
    private fun handleEvent(ev: JSONObject) {
        val notify = tracker.apply(ev)
        tracker.status?.let { agentStatus = it.label }
        when (ev.optString("ev")) {
            "hello_ok" -> {
                serverName = ev.optString("server")
                connLabel = if (demoMode) "Demo lokal (mock)" else "Terhubung: $serverName"
                client.listSessions()
            }
            "sessions" -> {
                val arr = ev.optJSONArray("sessions") ?: JSONArray()
                val parsed = (0 until arr.length()).mapNotNull {
                    SessionInfo.fromJson(arr.optJSONObject(it) ?: JSONObject())
                }
                // Server asli yang kosong = memang kosong (jangan tampilkan contoh).
                if (parsed.isNotEmpty() || (connected && !demoMode)) {
                    sessions.clear()
                    sessions.addAll(parsed)
                }
            }
            "attached" -> {
                ev.optJSONObject("session")?.let { s ->
                    SessionInfo.fromJson(s)?.let {
                        attachedId = it.sessionId
                        attachedTitle = it.displayTitle()
                    }
                }
                queuedPrompt?.let { p ->
                    queuedPrompt = null
                    attachedId?.let { client.sendMessage(it, p) }
                }
            }
            "history" -> {
                val arr = ev.optJSONArray("messages") ?: JSONArray()
                for (i in 0 until arr.length()) {
                    val m = arr.optJSONObject(i) ?: continue
                    addLog("${m.optString("role")}: ${m.optString("content").take(160)}")
                }
            }
            "text_delta" -> appendReply(ev.optString("text"))
            "tool_start" -> {
                toolInputBuffer = StringBuilder()
                addLog("tool: ${ev.optString("name", "tool")}")
            }
            "tool_input_delta" -> toolInputBuffer.append(ev.optString("delta"))
            "tool_done" -> addLog("tool selesai: ${ev.optString("output").take(120)}")
            "permission_request" -> {
                tracker.pendingPermission?.let { perm ->
                    pendingPermission = perm
                    pendingDiff = DiffParser.bestDiff(perm.description, toolInputBuffer.toString())
                    pendingTaskId?.let { updateTask(it, "menunggu approve") }
                    screen = Screen.DIFF
                }
            }
            "turn_done" -> {
                val ok = !ev.has("success") || ev.optBoolean("success", true)
                pendingTaskId?.let {
                    updateTask(it, if (ok) "selesai" else "gagal/dihentikan")
                }
                if (notify || ok) notifyDone(if (ok) "Tugas jcode selesai" else "Tugas jcode berhenti")
                client.listSessions()
            }
            "error" -> addLog("error: ${ev.optString("message")}")
        }
    }

    private fun notifyDone(text: String) {
        try {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (Build.VERSION.SDK_INT >= 26) {
                nm.createNotificationChannel(
                    NotificationChannel("jcode_done", "Tugas selesai", NotificationManager.IMPORTANCE_DEFAULT)
                )
            }
            val n = Notification.Builder(context, "jcode_done")
                .setContentTitle("jcode-mobile")
                .setContentText(text)
                .setSmallIcon(R.drawable.ic_task)
                .setAutoCancel(true)
                .build()
            nm.notify(1001, n)
        } catch (_: Exception) {
        }
    }

    // ---- riwayat lokal ------------------------------------------------------
    private fun saveTasks() {
        val arr = JSONArray()
        for (t in tasks.take(50)) {
            arr.put(
                JSONObject()
                    .put("id", t.id).put("prompt", t.prompt)
                    .put("agent", t.agent).put("model", t.model)
                    .put("status", t.status).put("demo", t.demo)
                    .put("reply", t.reply)
            )
        }
        prefs.edit().putString("tasks_json", arr.toString()).apply()
    }

    private fun loadTasks() {
        try {
            val arr = JSONArray(prefs.getString("tasks_json", "[]") ?: "[]")
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                tasks.add(
                    TaskItem(
                        id = o.optLong("id"), prompt = o.optString("prompt"),
                        agent = o.optString("agent", "jcode"),
                        model = o.optString("model", "default"),
                        status = o.optString("status", "selesai"),
                        demo = o.optBoolean("demo"), reply = o.optString("reply"),
                    )
                )
            }
        } catch (_: Exception) {
        }
    }

    fun clearHistory() {
        tasks.clear()
        saveTasks()
    }

    companion object {
        const val DEMO_DIFF = "diff --git a/src/auth.ts b/src/auth.ts\n" +
            "--- a/src/auth.ts\n" +
            "+++ b/src/auth.ts\n" +
            "@@ -12,3 +12,3 @@\n" +
            " res.cookie('session', token, {\n" +
            "-  sameSite: 'strict',\n" +
            "+  sameSite: 'lax',\n" +
            "   httpOnly: true,\n" +
            " })"
    }
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 1)
        }
        enableEdgeToEdge()
        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    primary = Fg, onPrimary = Bg,
                    secondary = Accent, onSecondary = Bg,
                    tertiary = PurpleLight, onTertiary = Bg,
                    background = Bg, onBackground = Fg,
                    surface = Surface1, onSurface = Fg,
                    surfaceVariant = Surface3, onSurfaceVariant = Muted,
                    surfaceContainerLow = Surface2,
                    surfaceContainer = Surface2,
                    surfaceContainerHigh = Surface3,
                    outline = Border, outlineVariant = Border,
                    error = Red, onError = Bg,
                ),
                shapes = Shapes(
                    extraSmall = RoundedCornerShape(8.dp),
                    small = RoundedCornerShape(12.dp),
                    medium = RoundedCornerShape(16.dp),
                    large = RoundedCornerShape(20.dp),
                ),
            ) {
                Surface(Modifier.fillMaxSize(), color = Bg) { App() }
            }
        }
    }
}

@Composable
private fun App() {
    val context = LocalContext.current
    val state = remember { AppState(context.applicationContext) }
    Scaffold(
        containerColor = Bg,
        bottomBar = {
            Column {
                HorizontalDivider(color = Border)
                NavigationBar(containerColor = Surface1, tonalElevation = 0.dp) {
                    for (s in Screen.entries) {
                        val selected = state.screen == s
                        NavigationBarItem(
                            selected = selected,
                            onClick = { state.screen = s },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = Accent,
                                selectedTextColor = Fg,
                                unselectedIconColor = Faint,
                                unselectedTextColor = Faint,
                                indicatorColor = Accent.copy(alpha = 0.14f),
                            ),
                            icon = {
                                Box {
                                    Icon(
                                        painterResource(s.icon), contentDescription = s.label,
                                        modifier = Modifier.size(22.dp),
                                    )
                                    val showDot = (s == Screen.DIFF && state.pendingPermission != null) ||
                                        (s == Screen.TASK && state.busy)
                                    if (showDot) {
                                        Box(
                                            Modifier.align(Alignment.TopEnd).size(8.dp)
                                                .clip(CircleShape)
                                                .background(if (s == Screen.DIFF) Amber else Accent)
                                        )
                                    }
                                }
                            },
                            label = {
                                Text(
                                    s.label, fontSize = 11.sp,
                                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal,
                                )
                            },
                        )
                    }
                }
            }
        },
    ) { pad ->
        Box(Modifier.fillMaxSize().padding(pad)) {
            AnimatedContent(
                targetState = state.screen,
                transitionSpec = {
                    val dir = if (targetState.ordinal >= initialState.ordinal) 1 else -1
                    (fadeIn(tween(180)) + slideInHorizontally(tween(220)) { it / 8 * dir }) togetherWith
                        (fadeOut(tween(140)) + slideOutHorizontally(tween(180)) { -it / 8 * dir })
                },
                label = "screen",
            ) { screen ->
                when (screen) {
                    Screen.HOME -> HomeScreen(state)
                    Screen.TASK -> TaskScreen(state)
                    Screen.DIFF -> DiffScreen(state)
                    Screen.PAIRING -> PairingScreen(state)
                    Screen.SETTINGS -> SettingsScreen(state)
                }
            }
        }
    }
}

// ---- komponen kecil ---------------------------------------------------------

private fun statusColor(status: String): Color = when {
    status.contains("selesai") || status == "idle" || status.contains("siap") -> Green
    status.contains("approve") || status.contains("menunggu") || status.contains("waiting") -> Amber
    status.contains("berjalan") || status.contains("generating") ||
        status.contains("running") || status.contains("tool") -> Accent
    status.contains("tolak") || status.contains("gagal") ||
        status.contains("henti") || status.contains("error") -> Red
    else -> Muted
}

private fun statusLabel(status: String): String = when (status.lowercase()) {
    "idle" -> "siap"
    "generating", "generating…" -> "jalan…"
    "running" -> "jalan"
    "waiting", "waiting_permission" -> "menunggu"
    "done", "completed" -> "selesai"
    "unknown" -> "?"
    else -> status
}

private fun isBusyStatus(status: String): Boolean =
    status.contains("generating") || status.contains("running") ||
        status.contains("tool") || status.contains("berjalan")

private fun relativeTime(ms: Long?): String {
    if (ms == null || ms <= 0) return ""
    val diff = System.currentTimeMillis() - ms
    return when {
        diff < 60_000 -> "baru aja"
        diff < 3_600_000 -> "${diff / 60_000} mnt lalu"
        diff < 86_400_000 -> "${diff / 3_600_000} jam lalu"
        diff < 172_800_000 -> "kemarin"
        diff < 7 * 86_400_000L -> "${diff / 86_400_000} hari lalu"
        else -> SimpleDateFormat("d MMM, HH:mm", Locale("id", "ID")).format(Date(ms))
    }
}

@Composable
private fun PulsingDot(color: Color, pulsing: Boolean, size: Int = 9) {
    val transition = rememberInfiniteTransition(label = "dot")
    val alpha by transition.animateFloat(
        initialValue = 0.3f, targetValue = 1f,
        animationSpec = infiniteRepeatable(
            tween(650, easing = LinearEasing), RepeatMode.Reverse,
        ),
        label = "dotAlpha",
    )
    val animatedColor by animateColorAsState(color, tween(300), label = "dotColor")
    Box(
        Modifier.size(size.dp).clip(CircleShape)
            .alpha(if (pulsing) alpha else 1f)
            .background(animatedColor)
    )
}

@Composable
private fun StatusChip(label: String, color: Color, pulsing: Boolean = false) {
    Row(
        Modifier.clip(RoundedCornerShape(999.dp))
            .background(color.copy(alpha = 0.13f))
            .padding(horizontal = 8.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        PulsingDot(color, pulsing, size = 7)
        Text(label, fontSize = 11.sp, color = color, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun TagChip(text: String, color: Color, mono: Boolean = false) {
    Box(
        Modifier.clip(RoundedCornerShape(8.dp)).background(color.copy(alpha = 0.13f))
            .padding(horizontal = 7.dp, vertical = 3.dp)
    ) {
        Text(
            text, fontSize = 11.sp, color = color, fontWeight = FontWeight.SemiBold,
            fontFamily = if (mono) FontFamily.Monospace else FontFamily.Default,
        )
    }
}

@Composable
private fun Header(state: AppState, title: String, sub: String) {
    Column {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier.size(34.dp).clip(RoundedCornerShape(10.dp)).background(Surface3),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    painterResource(R.drawable.ic_jcode_mark),
                    contentDescription = "Logo Jcode",
                    modifier = Modifier.size(28.dp),
                )
            }
            Spacer(Modifier.width(9.dp))
            Column {
                Text("jcode", fontSize = 22.sp, fontWeight = FontWeight.ExtraBold, color = Fg)
                Text("remote agent", fontSize = 10.sp, color = Faint)
            }
            Spacer(Modifier.width(9.dp))
            when {
                state.demoMode -> TagChip("DEMO LOKAL", Amber)
                !state.connected -> TagChip("BELUM PAIRING", Amber)
                else -> StatusChip("terhubung", Green, pulsing = state.busy)
            }
        }
        Spacer(Modifier.height(10.dp))
        Text(title, fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Fg)
        Text(sub, fontSize = 13.sp, color = Muted)
    }
}

@Composable
private fun Panel(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val shape = RoundedCornerShape(18.dp)
    val colors = CardDefaults.cardColors(containerColor = Surface2)
    val border = BorderStroke(1.dp, Border)
    if (onClick != null) {
        Card(
            onClick = onClick, modifier = modifier.fillMaxWidth(),
            shape = shape, colors = colors, border = border,
        ) { Column(Modifier.padding(14.dp)) { content() } }
    } else {
        Card(
            modifier = modifier.fillMaxWidth(),
            shape = shape, colors = colors, border = border,
        ) { Column(Modifier.padding(14.dp)) { content() } }
    }
}

@Composable
private fun SectionHeader(title: String, count: Int? = null) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(title, fontWeight = FontWeight.Bold, color = Fg, fontSize = 15.sp)
        if (count != null) {
            Spacer(Modifier.width(8.dp))
            TagChip(count.toString(), Muted)
        }
    }
}

@Composable
private fun EmptyState(
    icon: Int, title: String, sub: String,
    actionLabel: String? = null, onAction: (() -> Unit)? = null,
) {
    Panel {
        Column(
            Modifier.fillMaxWidth().padding(vertical = 10.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(
                Modifier.size(52.dp).clip(CircleShape).background(Surface3),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    painterResource(icon), contentDescription = null,
                    modifier = Modifier.size(26.dp), tint = Muted,
                )
            }
            Spacer(Modifier.height(10.dp))
            Text(title, fontWeight = FontWeight.Bold, color = Fg, fontSize = 15.sp)
            Spacer(Modifier.height(4.dp))
            Text(sub, fontSize = 13.sp, color = Muted)
            if (actionLabel != null && onAction != null) {
                Spacer(Modifier.height(12.dp))
                Button(onClick = onAction) { Text(actionLabel) }
            }
        }
    }
}

@Composable
private fun SmallIcon(icon: Int, tint: Color, size: Int = 18) {
    Icon(
        painterResource(icon), contentDescription = null,
        modifier = Modifier.size(size.dp), tint = tint,
    )
}

// ---- Beranda ----------------------------------------------------------------

@Composable
private fun HomeScreen(state: AppState) {
    LazyColumn(
        Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item { Header(state, "Beranda", "Remote buat agent jcode — bukan IDE di HP.") }
        item {
            Card(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(20.dp),
                colors = CardDefaults.cardColors(containerColor = Surface2),
                border = BorderStroke(1.dp, Border),
            ) {
                Box(
                    Modifier.background(
                        Brush.linearGradient(
                            listOf(
                                Purple.copy(alpha = 0.38f),
                                Surface2,
                                Accent.copy(alpha = 0.10f),
                            )
                        )
                    )
                ) {
                    Column(Modifier.padding(16.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            PulsingDot(
                                if (state.connected) Green else Red,
                                pulsing = state.busy, size = 11,
                            )
                            Spacer(Modifier.width(10.dp))
                            Column(Modifier.weight(1f)) {
                                Text(
                                    state.connLabel, fontWeight = FontWeight.Bold,
                                    color = Fg, fontSize = 16.sp,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    when {
                                        state.connected && !state.demoMode ->
                                            "Agent di mesin lu, dikontrol dari sini."
                                        state.demoMode ->
                                            "Mock in-app — bukan agent asli."
                                        else ->
                                            "Pairing dulu, atau coba demo lokalnya."
                                    },
                                    fontSize = 12.sp, color = Muted,
                                )
                            }
                        }
                        Spacer(Modifier.height(12.dp))
                        Row(
                            Modifier.horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            StatusChip(
                                "agent: ${statusLabel(state.agentStatus)}",
                                statusColor(state.agentStatus), pulsing = state.busy,
                            )
                            if (state.attachedTitle.isNotEmpty()) {
                                TagChip("sesi: ${state.attachedTitle}", Accent)
                            }
                            TagChip("${state.sessions.size} sesi", Muted)
                            TagChip("${state.tasks.size} tugas", Muted)
                        }
                        Spacer(Modifier.height(14.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = { state.screen = Screen.TASK },
                                modifier = Modifier.weight(1f).height(46.dp),
                                shape = RoundedCornerShape(14.dp),
                            ) {
                                SmallIcon(R.drawable.ic_bolt, Bg)
                                Spacer(Modifier.width(6.dp))
                                Text("Tugas baru", fontWeight = FontWeight.Bold)
                            }
                            OutlinedButton(
                                onClick = { state.screen = Screen.PAIRING },
                                modifier = Modifier.weight(1f).height(46.dp),
                                shape = RoundedCornerShape(14.dp),
                                border = BorderStroke(1.dp, Border),
                            ) {
                                SmallIcon(R.drawable.ic_link, Fg)
                                Spacer(Modifier.width(6.dp))
                                Text(if (state.connected) "Koneksi" else "Pairing")
                            }
                        }
                    }
                }
            }
        }
        item {
            AnimatedVisibility(visible = state.pendingPermission != null) {
                Card(
                    onClick = { state.screen = Screen.DIFF },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(18.dp),
                    colors = CardDefaults.cardColors(containerColor = Amber.copy(alpha = 0.14f)),
                    border = BorderStroke(1.dp, Amber.copy(alpha = 0.5f)),
                ) {
                    Row(
                        Modifier.padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        PulsingDot(Amber, pulsing = true, size = 10)
                        Spacer(Modifier.width(10.dp))
                        Column(Modifier.weight(1f)) {
                            Text(
                                "Ada diff nunggu approve", fontWeight = FontWeight.Bold,
                                color = Amber, fontSize = 14.sp,
                            )
                            Text(
                                state.pendingPermission?.description ?: "",
                                fontSize = 12.sp, color = Muted,
                                maxLines = 1, overflow = TextOverflow.Ellipsis,
                            )
                        }
                        SmallIcon(R.drawable.ic_chevron, Amber, 20)
                    }
                }
            }
        }
        item {
            SectionHeader(
                if (state.connected && !state.demoMode) "Sesi" else "Sesi contoh (demo lokal)",
                state.sessions.size,
            )
        }
        if (state.sessions.isEmpty()) {
            item {
                EmptyState(
                    R.drawable.ic_task, "Belum ada sesi",
                    "Kirim tugas pertama, sesinya muncul di sini.",
                    "Kirim tugas",
                ) { state.screen = Screen.TASK }
            }
        }
        items(state.sessions, key = { it.sessionId }) { s -> SessionCard(state, s) }
        item { SectionHeader("Tugas terakhir", state.tasks.size) }
        if (state.tasks.isEmpty()) {
            item {
                EmptyState(
                    R.drawable.ic_bolt, "Belum ada tugas",
                    "Tugas yang lu kirim bakal nongol di sini.",
                    "Kirim tugas pertama",
                ) { state.screen = Screen.TASK }
            }
        }
        items(state.tasks.take(5), key = { it.id }) { t -> TaskBubble(t, compact = true) }
    }
}

@Composable
private fun SessionCard(state: AppState, s: SessionInfo) {
    val attached = state.attachedId == s.sessionId
    Panel(onClick = { state.openSession(s) }) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier.size(42.dp).clip(RoundedCornerShape(13.dp))
                    .background(if (attached) Purple else Surface3),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    s.displayTitle().trim().firstOrNull()?.uppercase() ?: "S",
                    fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold,
                    color = if (attached) Fg else Accent, fontSize = 17.sp,
                )
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    s.displayTitle(), fontWeight = FontWeight.SemiBold, color = Fg,
                    fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    listOfNotNull(s.workingDir, s.sessionId.take(12)).joinToString(" · "),
                    fontSize = 11.sp, color = Faint, fontFamily = FontFamily.Monospace,
                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
                val rel = relativeTime(s.updatedAtMs)
                if (rel.isNotEmpty() || s.saved || s.archived) {
                    Spacer(Modifier.height(5.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                        if (rel.isNotEmpty()) TagChip(rel, Faint)
                        if (s.saved) TagChip("tersimpan", PurpleLight)
                        if (s.archived) TagChip("arsip", Faint)
                        if (attached) TagChip("lagi dibuka", Accent)
                    }
                }
            }
            Spacer(Modifier.width(8.dp))
            Column(horizontalAlignment = Alignment.End) {
                StatusChip(
                    statusLabel(s.status), statusColor(s.status),
                    pulsing = isBusyStatus(s.status),
                )
                Spacer(Modifier.height(6.dp))
                SmallIcon(R.drawable.ic_chevron, Faint, 18)
            }
        }
    }
}

// ---- bubble tugas (chat) -----------------------------------------------------

@Composable
private fun TaskBubble(t: TaskItem, compact: Boolean = false) {
    val running = t.status.contains("berjalan")
    Column(Modifier.fillMaxWidth().animateContentSize(tween(220))) {
        // User messages use a restrained bubble, like modern AI chat clients.
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            Box(
                Modifier.fillMaxWidth(0.86f)
                    .clip(RoundedCornerShape(20.dp, 20.dp, 6.dp, 20.dp))
                    .background(Color(0xFF2B2442))
                    .padding(horizontal = 14.dp, vertical = 11.dp)
            ) {
                Text(t.prompt, fontSize = 14.sp, color = Fg)
            }
        }
        Spacer(Modifier.height(4.dp))
        Row(
            Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (t.demo) {
                TagChip("demo lokal", Amber)
                Spacer(Modifier.width(6.dp))
            }
            Text(relativeTime(t.id), fontSize = 11.sp, color = Faint)
        }
        Spacer(Modifier.height(8.dp))
        // Assistant messages are open on the canvas, not trapped in a card.
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
            Box(
                Modifier.size(28.dp).clip(RoundedCornerShape(9.dp)).background(Accent),
                contentAlignment = Alignment.Center,
            ) { SmallIcon(R.drawable.ic_terminal, Bg, 16) }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(t.agent, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Fg)
                    Spacer(Modifier.width(7.dp))
                    Text("· ${t.model}", fontSize = 11.sp, color = Faint)
                    Spacer(Modifier.weight(1f))
                    if (running) PulsingDot(Accent, pulsing = true, size = 7)
                }
                Spacer(Modifier.height(6.dp))
                when {
                    t.reply.isNotBlank() -> Row(verticalAlignment = Alignment.Bottom) {
                        Text(
                            t.reply, fontSize = 14.sp, color = Fg,
                            lineHeight = 21.sp,
                            maxLines = if (compact) 4 else Int.MAX_VALUE,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        if (running) BlinkingCursor()
                    }
                    running -> Row(verticalAlignment = Alignment.CenterVertically) {
                        PulsingDot(Accent, pulsing = true, size = 8)
                        Spacer(Modifier.width(8.dp))
                        Text("Agent lagi kerja…", fontSize = 13.sp, color = Muted)
                    }
                    else -> Text("Belum ada balasan.", fontSize = 13.sp, color = Faint)
                }
            }
        }
    }
}

@Composable
private fun BlinkingCursor() {
    val transition = rememberInfiniteTransition(label = "cursor")
    val alpha by transition.animateFloat(
        initialValue = 0f, targetValue = 1f,
        animationSpec = infiniteRepeatable(
            tween(450, easing = LinearEasing), RepeatMode.Reverse,
        ),
        label = "cursorAlpha",
    )
    Text("▍", fontSize = 13.sp, color = Accent, modifier = Modifier.alpha(alpha))
}

// ---- Tugas -------------------------------------------------------------------

@Composable
private fun ChipRow(label: String, options: List<String>, selected: String, onPick: (String) -> Unit) {
    Text(label, fontSize = 11.sp, color = Faint, fontWeight = FontWeight.Bold)
    Spacer(Modifier.height(6.dp))
    Row(
        Modifier.horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(7.dp),
    ) {
        for (o in options) {
            FilterChip(
                selected = o == selected,
                onClick = { onPick(o) },
                label = { Text(o, fontSize = 13.sp) },
                shape = RoundedCornerShape(999.dp),
                colors = FilterChipDefaults.filterChipColors(
                    containerColor = Surface3,
                    labelColor = Muted,
                    selectedContainerColor = Purple.copy(alpha = 0.45f),
                    selectedLabelColor = Fg,
                ),
                border = FilterChipDefaults.filterChipBorder(
                    enabled = true, selected = o == selected,
                    borderColor = Border, selectedBorderColor = PurpleLight,
                ),
            )
        }
    }
}

@Composable
private fun fieldColors() = OutlinedTextFieldDefaults.colors(
    focusedBorderColor = Accent,
    unfocusedBorderColor = Border,
    focusedLabelColor = Accent,
    unfocusedLabelColor = Muted,
    focusedContainerColor = Surface1,
    unfocusedContainerColor = Surface1,
    cursorColor = Accent,
)

@Composable
private fun TaskScreen(state: AppState) {
    var prompt by remember { mutableStateOf("") }
    var agent by remember { mutableStateOf(state.defaultAgent) }
    var model by remember { mutableStateOf(state.defaultModel) }
    var showLog by remember { mutableStateOf(false) }
    LazyColumn(
        Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Header(
                state, if (state.attachedTitle.isNotEmpty()) state.attachedTitle else "Chat",
                when {
                    state.connected && !state.demoMode ->
                        "${state.serverName.ifEmpty { "Jcode" }} · ${state.connLabel}"
                    state.demoMode -> "Demo lokal · mock agent"
                    else -> "Belum pairing · demo lokal"
                },
            )
        }
        item {
            Column {
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Surface2)
                        .padding(horizontal = 12.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    SmallIcon(R.drawable.ic_link, if (state.attachedTitle.isNotEmpty()) Accent else Faint, 15)
                    Spacer(Modifier.width(7.dp))
                    Text(
                        if (state.attachedTitle.isNotEmpty()) "${state.attachedTitle} · aktif"
                        else "Sesi baru dibuat saat pesan dikirim",
                        fontSize = 12.sp,
                        color = if (state.attachedTitle.isNotEmpty()) Accent else Muted,
                        maxLines = 1, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    if (state.busy) StatusChip("jalan", Accent, pulsing = true)
                }
                Spacer(Modifier.height(18.dp))
                if (state.tasks.isEmpty()) {
                    Text("Apa yang ingin kamu kerjakan?", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = Fg)
                    Spacer(Modifier.height(5.dp))
                    Text("Tulis instruksi untuk agent. Jcode akan mengerjakannya di mesin yang terhubung.", fontSize = 13.sp, color = Muted)
                    Spacer(Modifier.height(16.dp))
                }
                ChipRow("AGENT", listOf("jcode", "jcode (plan)", "jcode (review)"), agent) { agent = it }
                Spacer(Modifier.height(10.dp))
                ChipRow("MODEL", listOf("default", "cepat", "pinter", "hemat"), model) { model = it }
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    value = prompt, onValueChange = { prompt = it },
                    label = { Text("Tugas buat agent…") },
                    placeholder = { Text("cth: perbaiki error login, cek handler-nya") },
                    modifier = Modifier.fillMaxWidth(), minLines = 4,
                    shape = RoundedCornerShape(18.dp), colors = fieldColors(),
                )
                if (state.tasks.isEmpty() && prompt.isBlank()) {
                    Spacer(Modifier.height(10.dp))
                    Row(
                        Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(7.dp),
                    ) {
                        for (s in listOf(
                            "Perbaiki error terakhir, jelasin penyebabnya",
                            "Review perubahan terakhir sebelum commit",
                            "Jalanin test, ringkas hasilnya",
                        )) {
                            Box(
                                Modifier.clip(RoundedCornerShape(999.dp))
                                    .background(Surface3)
                                    .clickable { prompt = s }
                                    .padding(horizontal = 11.dp, vertical = 7.dp)
                            ) { Text(s, fontSize = 12.sp, color = Muted) }
                        }
                    }
                }
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        enabled = prompt.isNotBlank(),
                        onClick = {
                            state.sendTask(prompt.trim(), agent, model)
                            prompt = ""
                        },
                        modifier = Modifier.weight(1f).height(52.dp),
                        shape = RoundedCornerShape(16.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = Accent, contentColor = Bg,
                            disabledContainerColor = Surface3, disabledContentColor = Faint,
                        ),
                    ) {
                        SmallIcon(R.drawable.ic_send, if (prompt.isNotBlank()) Bg else Faint)
                        Spacer(Modifier.width(7.dp))
                        Text("Kirim", fontWeight = FontWeight.Bold, fontSize = 15.sp)
                    }
                    OutlinedButton(
                        onClick = { state.stopCurrent() },
                        enabled = state.busy,
                        modifier = Modifier.height(52.dp),
                        shape = RoundedCornerShape(16.dp),
                        border = BorderStroke(1.dp, if (state.busy) Red else Border),
                        colors = ButtonDefaults.outlinedButtonColors(
                            contentColor = Red, disabledContentColor = Faint,
                        ),
                    ) {
                        SmallIcon(R.drawable.ic_stop, if (state.busy) Red else Faint)
                        Spacer(Modifier.width(6.dp))
                        Text("Stop", fontWeight = FontWeight.Bold)
                    }
                }
                Spacer(Modifier.height(12.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    PulsingDot(statusColor(state.agentStatus), pulsing = state.busy, size = 8)
                    Spacer(Modifier.width(7.dp))
                    Text(
                        "Agent: ${statusLabel(state.agentStatus)}" +
                            if (state.busy) " — lagi kerja, bisa di-stop" else "",
                        fontSize = 12.sp, color = Muted,
                    )
                    if (state.pendingPermission != null) {
                        Spacer(Modifier.weight(1f))
                        TextButton(onClick = { state.screen = Screen.DIFF }) {
                            Text("Review diff", color = Amber, fontSize = 13.sp)
                        }
                    }
                }
            }
        }
        item { SectionHeader("Riwayat tugas (lokal)", state.tasks.size) }
        if (state.tasks.isEmpty()) {
            item {
                EmptyState(
                    R.drawable.ic_task, "Belum ada tugas",
                    "Kirim yang pertama di atas — balasannya streaming di sini.",
                )
            }
        }
        items(state.tasks, key = { it.id }) { t -> TaskBubble(t) }
        if (state.log.isNotEmpty()) {
            item {
                Panel {
                    Row(
                        Modifier.fillMaxWidth().clickable { showLog = !showLog },
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        SmallIcon(R.drawable.ic_terminal, Muted, 16)
                        Spacer(Modifier.width(7.dp))
                        Text("Log", fontWeight = FontWeight.Bold, color = Fg, fontSize = 14.sp)
                        Spacer(Modifier.width(8.dp))
                        TagChip(state.log.size.toString(), Faint)
                        Spacer(Modifier.weight(1f))
                        Text(
                            if (showLog) "sembunyiin" else "tampilin",
                            fontSize = 12.sp, color = Accent,
                        )
                    }
                    AnimatedVisibility(visible = showLog) {
                        Column {
                            Spacer(Modifier.height(8.dp))
                            for (l in state.log.takeLast(14)) {
                                Text(
                                    l, fontSize = 11.sp, color = Muted,
                                    fontFamily = FontFamily.Monospace,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

// ---- Diff --------------------------------------------------------------------

@Composable
private fun DiffScreen(state: AppState) {
    val perm = state.pendingPermission
    val diff = state.pendingDiff
    Column(
        Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 16.dp)
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Header(state, "Review diff", "Approve/reject perubahan yang agent mau lakukan.")
        if (perm == null && diff == null) {
            EmptyState(
                R.drawable.ic_diff, "Nggak ada diff yang nunggu",
                "Diff asli muncul pas agent minta izin edit file. " +
                    "Di bawah ini contoh tampilannya (demo lokal).",
                "Kirim tugas",
            ) { state.screen = Screen.TASK }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                TagChip("CONTOH — DEMO LOKAL", Amber)
                val demo = remember { DiffParser.parseUnifiedDiff(AppState.DEMO_DIFF) }
                TagChip("+${demo.additions}", Green, mono = true)
                TagChip("−${demo.deletions}", Red, mono = true)
            }
            DiffView(DiffParser.parseUnifiedDiff(AppState.DEMO_DIFF))
        } else {
            Panel {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    PulsingDot(Amber, pulsing = true, size = 9)
                    Spacer(Modifier.width(8.dp))
                    Text(
                        "Agent minta izin", fontWeight = FontWeight.Bold,
                        color = Amber, fontSize = 14.sp,
                    )
                    Spacer(Modifier.weight(1f))
                    TagChip(perm?.toolName ?: "edit", PurpleLight, mono = true)
                }
                Spacer(Modifier.height(8.dp))
                Text(perm?.description ?: "", fontSize = 13.sp, color = Fg)
                if (diff != null) {
                    Spacer(Modifier.height(10.dp))
                    Row(
                        Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        for (f in diff.files) TagChip(f, Accent, mono = true)
                        TagChip("+${diff.additions} baris", Green, mono = true)
                        TagChip("−${diff.deletions} baris", Red, mono = true)
                    }
                }
            }
            if (diff != null) DiffView(diff)
            else Panel {
                Text(
                    "Nggak ada diff terstruktur di permintaan ini — " +
                        "putuskan dari deskripsi di atas.",
                    color = Muted, fontSize = 13.sp,
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                Button(
                    onClick = { state.decidePermission(allow = true) },
                    modifier = Modifier.weight(1f).height(56.dp),
                    shape = RoundedCornerShape(16.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = Green, contentColor = Bg,
                    ),
                ) {
                    SmallIcon(R.drawable.ic_check, Bg, 20)
                    Spacer(Modifier.width(7.dp))
                    Text("Approve", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp)
                }
                Button(
                    onClick = { state.decidePermission(allow = false) },
                    modifier = Modifier.weight(1f).height(56.dp),
                    shape = RoundedCornerShape(16.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = Red, contentColor = Bg,
                    ),
                ) {
                    SmallIcon(R.drawable.ic_close, Bg, 20)
                    Spacer(Modifier.width(7.dp))
                    Text("Reject", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp)
                }
            }
            if (state.connected) {
                OutlinedButton(
                    onClick = { state.decidePermission(allow = true, always = true) },
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(1.dp, Green.copy(alpha = 0.55f)),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = Green),
                ) { Text("Approve selalu buat tool ini (allow_always)") }
                Text(
                    "Keputusan dikirim ke agent sebagai permission_response.",
                    fontSize = 12.sp, color = Faint,
                )
            } else {
                Text(
                    "Demo lokal — keputusan ini nggak ngubah file apa pun.",
                    fontSize = 12.sp, color = Faint,
                )
            }
        }
    }
}

@Composable
private fun DiffView(diff: ParsedDiff) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = Color(0xFF0B0E13)),
        border = BorderStroke(1.dp, Border),
    ) {
        Box(Modifier.horizontalScroll(rememberScrollState())) {
            Column(Modifier.width(IntrinsicSize.Max).padding(vertical = 8.dp)) {
                for (line in diff.lines) {
                    val (fg, bg, sign) = when (line.kind) {
                        DiffLineKind.ADD -> Triple(Green, Green.copy(alpha = 0.13f), "+")
                        DiffLineKind.REMOVE -> Triple(Red, Red.copy(alpha = 0.13f), "−")
                        DiffLineKind.HUNK_HEADER ->
                            Triple(Accent, Purple.copy(alpha = 0.22f), "@")
                        DiffLineKind.FILE_HEADER -> Triple(Fg, Surface3, " ")
                        DiffLineKind.META -> Triple(Faint, Color.Transparent, " ")
                        DiffLineKind.CONTEXT ->
                            Triple(Color(0xFFC9D1D9), Color.Transparent, " ")
                    }
                    Row(
                        Modifier.fillMaxWidth().background(bg)
                            .padding(horizontal = 10.dp, vertical = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            sign, fontSize = 12.sp, fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold, color = fg,
                            modifier = Modifier.width(16.dp),
                        )
                        Text(
                            line.text.ifEmpty { " " },
                            fontSize = 12.sp, fontFamily = FontFamily.Monospace,
                            color = fg,
                            fontWeight = if (line.kind == DiffLineKind.FILE_HEADER ||
                                line.kind == DiffLineKind.HUNK_HEADER
                            ) FontWeight.Bold else FontWeight.Normal,
                            softWrap = false,
                        )
                    }
                }
            }
        }
    }
}

// ---- Pairing -----------------------------------------------------------------

@Composable
private fun PairingScreen(state: AppState) {
    var showCode by remember { mutableStateOf(false) }
    Column(
        Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 16.dp)
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Header(state, "Pairing", "Sambungkan HP ini ke jcode di mesin/VPS lu.")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val steps = listOf("Jalanin relay", "Isi alamat + kode", "Hubungkan")
            for ((i, label) in steps.withIndex()) {
                Column(
                    Modifier.weight(1f).clip(RoundedCornerShape(14.dp))
                        .background(Surface2).padding(10.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Box(
                        Modifier.size(24.dp).clip(CircleShape)
                            .background(Purple.copy(alpha = 0.4f)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            (i + 1).toString(), fontSize = 12.sp,
                            fontWeight = FontWeight.Bold, color = Fg,
                        )
                    }
                    Spacer(Modifier.height(6.dp))
                    Text(label, fontSize = 11.sp, color = Muted)
                }
            }
        }
        Panel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                PulsingDot(if (state.connected) Green else Red, pulsing = state.busy, size = 10)
                Spacer(Modifier.width(9.dp))
                Text(
                    state.connLabel, fontWeight = FontWeight.Bold, color = Fg,
                    fontSize = 15.sp, modifier = Modifier.weight(1f),
                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
                StatusChip(
                    when {
                        state.demoMode -> "demo lokal"
                        state.connected -> "terhubung"
                        else -> "belum pairing"
                    },
                    when {
                        state.connected && !state.demoMode -> Green
                        else -> Amber
                    },
                )
            }
            Spacer(Modifier.height(14.dp))
            OutlinedTextField(
                value = state.host, onValueChange = { state.host = it },
                label = { Text("Alamat server (host/IP relay)") },
                placeholder = { Text("cth: 100.x.x.x (Tailscale) / vps.lu") },
                leadingIcon = { SmallIcon(R.drawable.ic_link, Muted) },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                shape = RoundedCornerShape(14.dp), colors = fieldColors(),
            )
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = state.port, onValueChange = { state.port = it },
                    label = { Text("Port") }, modifier = Modifier.weight(1f),
                    singleLine = true, shape = RoundedCornerShape(14.dp),
                    colors = fieldColors(),
                )
                OutlinedTextField(
                    value = state.pairingCode, onValueChange = { state.pairingCode = it },
                    label = { Text("Kode pairing (token relay)") },
                    modifier = Modifier.weight(2f), singleLine = true,
                    shape = RoundedCornerShape(14.dp), colors = fieldColors(),
                    visualTransformation = if (showCode) VisualTransformation.None
                    else PasswordVisualTransformation(),
                    trailingIcon = {
                        TextButton(onClick = { showCode = !showCode }) {
                            Text(
                                if (showCode) "Sembunyi" else "Lihat",
                                fontSize = 12.sp, color = Accent,
                            )
                        }
                    },
                )
            }
            if (state.host.isBlank()) {
                Spacer(Modifier.height(8.dp))
                Text(
                    "Isi alamat relay dulu — biasanya IP Tailscale mesin yang jalanin jcode.",
                    fontSize = 12.sp, color = Faint,
                )
            }
            Spacer(Modifier.height(14.dp))
            Button(
                enabled = state.host.isNotBlank(),
                onClick = { state.connectReal() },
                modifier = Modifier.fillMaxWidth().height(52.dp),
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = Accent, contentColor = Bg,
                    disabledContainerColor = Surface3, disabledContentColor = Faint,
                ),
            ) {
                SmallIcon(R.drawable.ic_link, if (state.host.isNotBlank()) Bg else Faint)
                Spacer(Modifier.width(7.dp))
                Text("Simpan & hubungkan", fontWeight = FontWeight.Bold, fontSize = 15.sp)
            }
            Spacer(Modifier.height(9.dp))
            OutlinedButton(
                onClick = { state.connectDemo() },
                modifier = Modifier.fillMaxWidth().height(48.dp),
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(1.dp, Amber.copy(alpha = 0.55f)),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = Amber),
            ) {
                SmallIcon(R.drawable.ic_bolt, Amber)
                Spacer(Modifier.width(7.dp))
                Text("Coba mode demo lokal (tanpa server)")
            }
            if (state.connected) {
                Spacer(Modifier.height(6.dp))
                TextButton(onClick = { state.disconnect() }, modifier = Modifier.fillMaxWidth()) {
                    Text("Putuskan koneksi", color = Red)
                }
            }
        }
        Panel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                SmallIcon(R.drawable.ic_shield, Amber, 19)
                Spacer(Modifier.width(8.dp))
                Text("Jujur soal status", fontWeight = FontWeight.Bold, color = Fg)
            }
            Spacer(Modifier.height(8.dp))
            Text(
                "jcode asli jalan lewat Unix socket lokal, bukan TCP — jadi HP " +
                    "nyambung lewat jcode-relay (adapter Rust di repo ini, folder rust/) " +
                    "yang jalan di mesin/VPS yang sama dengan jcode. Pairing ini " +
                    "menyimpan alamat + kode secara lokal dan mencoba connect beneran, " +
                    "tapi koneksi ke daemon jcode asli belum terverifikasi end-to-end. " +
                    "Jangan expose relay mentah ke internet.",
                fontSize = 13.sp, color = Muted,
            )
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                TagChip("Tailscale", Green)
                TagChip("WireGuard", Green)
                TagChip("SSH tunnel", Green)
            }
        }
    }
}

// ---- Pengaturan ---------------------------------------------------------------

@Composable
private fun SettingsScreen(state: AppState) {
    var saved by remember { mutableStateOf(false) }
    var confirmClear by remember { mutableStateOf(false) }
    Column(
        Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 16.dp)
            .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Header(state, "Pengaturan", "Alamat server & default tugas.")
        SectionHeader("Koneksi")
        Panel {
            OutlinedTextField(
                value = state.host, onValueChange = { state.host = it; saved = false },
                label = { Text("Alamat server") },
                leadingIcon = { SmallIcon(R.drawable.ic_link, Muted) },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                shape = RoundedCornerShape(14.dp), colors = fieldColors(),
            )
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(
                value = state.port, onValueChange = { state.port = it; saved = false },
                label = { Text("Port relay") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
                shape = RoundedCornerShape(14.dp), colors = fieldColors(),
            )
        }
        SectionHeader("Default tugas")
        Panel {
            ChipRow("AGENT DEFAULT", listOf("jcode", "jcode (plan)", "jcode (review)"), state.defaultAgent) {
                state.defaultAgent = it; saved = false
            }
            Spacer(Modifier.height(10.dp))
            ChipRow("MODEL DEFAULT", listOf("default", "cepat", "pinter", "hemat"), state.defaultModel) {
                state.defaultModel = it; saved = false
            }
            Spacer(Modifier.height(14.dp))
            Button(
                onClick = { state.saveSettings(); saved = true },
                modifier = Modifier.fillMaxWidth().height(50.dp),
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (saved) Green else Accent, contentColor = Bg,
                ),
            ) {
                if (saved) {
                    SmallIcon(R.drawable.ic_check, Bg)
                    Spacer(Modifier.width(7.dp))
                }
                Text(
                    if (saved) "Tersimpan" else "Simpan pengaturan",
                    fontWeight = FontWeight.Bold, fontSize = 15.sp,
                )
            }
        }
        SectionHeader("Tentang")
        Panel {
            val rows = listOf(
                "Versi" to "jcode-mobile v0.1.1",
                "Core" to NativeCore.version(),
                "Upstream" to "jcode (1jehuang/jcode, MIT)",
                "Ikon" to "mark resmi jcode",
                "Status" to if (state.connected && !state.demoMode) "terhubung"
                else "demo lokal / belum pairing",
            )
            for ((i, row) in rows.withIndex()) {
                Row(Modifier.fillMaxWidth().padding(vertical = 7.dp)) {
                    Text(row.first, fontSize = 13.sp, color = Muted, modifier = Modifier.width(86.dp))
                    Text(row.second, fontSize = 13.sp, color = Fg, fontWeight = FontWeight.SemiBold)
                }
                if (i < rows.lastIndex) HorizontalDivider(color = Border)
            }
        }
        SectionHeader("Data lokal")
        Panel {
            Text(
                "Riwayat tugas tersimpan di HP ini aja (${state.tasks.size} tugas).",
                fontSize = 13.sp, color = Muted,
            )
            Spacer(Modifier.height(11.dp))
            if (!confirmClear) {
                OutlinedButton(
                    onClick = { confirmClear = true },
                    enabled = state.tasks.isNotEmpty(),
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                    shape = RoundedCornerShape(14.dp),
                    border = BorderStroke(1.dp, Red.copy(alpha = 0.55f)),
                    colors = ButtonDefaults.outlinedButtonColors(
                        contentColor = Red, disabledContentColor = Faint,
                    ),
                ) { Text("Hapus riwayat tugas lokal") }
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = { state.clearHistory(); confirmClear = false },
                        modifier = Modifier.weight(1f).height(48.dp),
                        shape = RoundedCornerShape(14.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = Red, contentColor = Bg,
                        ),
                    ) { Text("Yakin, hapus", fontWeight = FontWeight.Bold) }
                    OutlinedButton(
                        onClick = { confirmClear = false },
                        modifier = Modifier.weight(1f).height(48.dp),
                        shape = RoundedCornerShape(14.dp),
                        border = BorderStroke(1.dp, Border),
                    ) { Text("Batal") }
                }
            }
        }
    }
}
