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
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject

/*
 * jcode-mobile v0.1.0 — companion remote buat jcode (1jehuang/jcode),
 * BUKAN IDE di HP. Kirim tugas, lihat status agent, review diff,
 * approve/reject/stop, riwayat sesi + tugas.
 *
 * Transport nyata: TCP NDJSON ke jcode-relay (rust/src/bin/jcode-relay.rs)
 * -> Unix socket jcode-api.sock -> harness API v1 jcode. jcode sendiri
 * nggak punya TCP/token pairing; relay itu adapter kita. Koneksi ke
 * daemon jcode asli BELUM terverifikasi (butuh relay jalan di mesin/VPS).
 * Tanpa pairing: mode demo lokal, selalu dilabeli DEMO LOKAL.
 */

private val Bg = Color(0xFF0A0A0A)
private val Surface1 = Color(0xFF141414)
private val Surface2 = Color(0xFF1C1C1C)
private val Fg = Color(0xFFF5F5F5)
private val Muted = Color(0xFFA3A3A3)
private val Accent = Color(0xFF00E5FF)
private val Purple = Color(0xFF723EC3)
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
    var pairingCode by mutableStateOf(prefs.getString("pairing_code", "") ?: "")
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
        sessions.addAll(
            listOf(
                SessionInfo("demo-fox-001", "Contoh: perbaiki login", "idle", "~/proyek", null, false, false),
                SessionInfo("demo-owl-002", "Contoh: refactor bot", "idle", "~/bot", null, false, false),
                SessionInfo("demo-bear-003", "Contoh: eksperimen UI", "idle", "~/ui", null, false, false),
            )
        )
    }

    // ---- pairing / koneksi -------------------------------------------------
    fun savePairing() {
        prefs.edit()
            .putString("host", host.trim())
            .putString("port", port.trim())
            .putString("pairing_code", pairingCode.trim())
            .apply()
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
                if (parsed.isNotEmpty()) {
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
                    background = Bg, surface = Surface1,
                    surfaceContainerLow = Surface2,
                    onSurface = Fg, onSurfaceVariant = Muted,
                )
            ) {
                Surface(Modifier.fillMaxSize()) { App() }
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
            NavigationBar(containerColor = Surface1) {
                for (s in Screen.entries) {
                    NavigationBarItem(
                        selected = state.screen == s,
                        onClick = { state.screen = s },
                        icon = {
                            Icon(
                                painterResource(s.icon), contentDescription = s.label,
                                modifier = Modifier.size(22.dp),
                                tint = if (state.screen == s) Accent else Muted,
                            )
                        },
                        label = { Text(s.label, fontSize = 11.sp) },
                    )
                }
            }
        },
    ) { pad ->
        Box(Modifier.fillMaxSize().padding(pad)) {
            when (state.screen) {
                Screen.HOME -> HomeScreen(state)
                Screen.TASK -> TaskScreen(state)
                Screen.DIFF -> DiffScreen(state)
                Screen.PAIRING -> PairingScreen(state)
                Screen.SETTINGS -> SettingsScreen(state)
            }
        }
    }
}

@Composable
private fun Header(state: AppState, title: String, sub: String) {
    Column {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                "jcode", fontSize = 28.sp, fontWeight = FontWeight.ExtraBold,
                fontFamily = FontFamily.Monospace, color = Fg,
            )
            Spacer(Modifier.width(8.dp))
            Box(
                Modifier.clip(RoundedCornerShape(8.dp)).background(Purple)
                    .padding(horizontal = 8.dp, vertical = 3.dp)
            ) { Text("mobile", fontSize = 11.sp, color = Fg, fontWeight = FontWeight.Bold) }
            if (state.demoMode || !state.connected) {
                Spacer(Modifier.width(8.dp))
                Box(
                    Modifier.clip(RoundedCornerShape(8.dp)).background(Amber)
                        .padding(horizontal = 8.dp, vertical = 3.dp)
                ) {
                    Text(
                        if (state.demoMode) "DEMO LOKAL" else "BELUM PAIRING",
                        fontSize = 11.sp, color = Bg, fontWeight = FontWeight.Bold,
                    )
                }
            }
        }
        Spacer(Modifier.height(4.dp))
        Text(title, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = Fg)
        Text(sub, fontSize = 13.sp, color = Muted)
    }
}

@Composable
private fun Panel(content: @Composable () -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(20.dp),
        colors = CardDefaults.cardColors(containerColor = Surface2),
    ) { Column(Modifier.padding(16.dp)) { content() } }
}

@Composable
private fun StatusDot(color: Color) {
    Box(Modifier.size(10.dp).clip(CircleShape).background(color))
}

private fun statusColor(status: String): Color = when {
    status.contains("selesai") -> Green
    status.contains("approve") -> Amber
    status.contains("berjalan") || status.contains("generating") -> Accent
    status.contains("tolak") || status.contains("gagal") || status.contains("henti") -> Red
    else -> Muted
}

@Composable
private fun HomeScreen(state: AppState) {
    LazyColumn(
        Modifier.fillMaxSize().padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Header(state, "Beranda", "Remote buat agent jcode — bukan IDE di HP.")
        }
        item {
            Panel {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    StatusDot(if (state.connected) Green else Red)
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(state.connLabel, fontWeight = FontWeight.Bold, color = Fg)
                        Text(
                            "Status agent: ${state.agentStatus}" +
                                if (state.attachedTitle.isNotEmpty()) " · ${state.attachedTitle}" else "",
                            fontSize = 13.sp, color = Muted,
                        )
                    }
                }
                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = { state.screen = Screen.TASK }, modifier = Modifier.weight(1f)) {
                        Text("Tugas baru")
                    }
                    OutlinedButton(
                        onClick = { state.screen = Screen.PAIRING },
                        modifier = Modifier.weight(1f),
                    ) { Text(if (state.connected) "Koneksi" else "Pairing") }
                }
                if (state.pendingPermission != null) {
                    Spacer(Modifier.height(10.dp))
                    Button(
                        onClick = { state.screen = Screen.DIFF },
                        modifier = Modifier.fillMaxWidth(),
                        colors = ButtonDefaults.buttonColors(containerColor = Amber, contentColor = Bg),
                    ) { Text("Ada diff nunggu approve — review") }
                }
            }
        }
        item {
            Text(
                if (state.connected) "Sesi" else "Sesi contoh (demo lokal)",
                fontWeight = FontWeight.Bold, color = Fg, fontSize = 16.sp,
            )
        }
        items(state.sessions) { s ->
            Panel {
                Row(
                    Modifier.fillMaxWidth().clickable { state.openSession(s) },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    StatusDot(statusColor(s.status))
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(s.displayTitle(), fontWeight = FontWeight.SemiBold, color = Fg)
                        Text(
                            "${s.status}${s.workingDir?.let { " · $it" } ?: ""}",
                            fontSize = 12.sp, color = Muted, fontFamily = FontFamily.Monospace,
                        )
                    }
                    Text("buka", color = Accent, fontSize = 13.sp)
                }
            }
        }
        if (state.tasks.isNotEmpty()) {
            item { Text("Tugas terakhir", fontWeight = FontWeight.Bold, color = Fg, fontSize = 16.sp) }
            items(state.tasks.take(5)) { t -> TaskCard(t) }
        }
    }
}

@Composable
private fun TaskCard(t: TaskItem) {
    Panel {
        Row(verticalAlignment = Alignment.CenterVertically) {
            StatusDot(statusColor(t.status))
            Spacer(Modifier.width(10.dp))
            Text(t.prompt, fontWeight = FontWeight.SemiBold, color = Fg, modifier = Modifier.weight(1f))
        }
        Spacer(Modifier.height(6.dp))
        Text(
            "${t.agent} · model ${t.model} · ${t.status}" + if (t.demo) " · demo lokal" else "",
            fontSize = 12.sp, color = Muted, fontFamily = FontFamily.Monospace,
        )
        if (t.reply.isNotBlank()) {
            Spacer(Modifier.height(8.dp))
            Text(t.reply, fontSize = 13.sp, color = Fg)
        }
    }
}

@Composable
private fun ChipRow(label: String, options: List<String>, selected: String, onPick: (String) -> Unit) {
    Text(label, fontSize = 12.sp, color = Muted, fontWeight = FontWeight.Bold)
    Spacer(Modifier.height(6.dp))
    Row(
        Modifier.horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        for (o in options) {
            FilterChip(
                selected = o == selected,
                onClick = { onPick(o) },
                label = { Text(o) },
            )
        }
    }
}

@Composable
private fun TaskScreen(state: AppState) {
    var prompt by remember { mutableStateOf("") }
    var agent by remember { mutableStateOf(state.defaultAgent) }
    var model by remember { mutableStateOf(state.defaultModel) }
    LazyColumn(
        Modifier.fillMaxSize().padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Header(
                state, "Kirim tugas",
                when {
                    state.connected && !state.demoMode -> "Nyambung ke ${state.serverName.ifEmpty { state.connLabel }}"
                    state.demoMode -> "Mode demo lokal (mock) — bukan agent asli."
                    else -> "Belum pairing — tugas jalan simulasi demo lokal."
                },
            )
        }
        item {
            Panel {
                if (state.attachedTitle.isNotEmpty()) {
                    Text("Sesi: ${state.attachedTitle}", fontSize = 13.sp, color = Accent)
                    Spacer(Modifier.height(10.dp))
                }
                ChipRow("AGENT", listOf("jcode", "jcode (plan)", "jcode (review)"), agent) { agent = it }
                Spacer(Modifier.height(10.dp))
                ChipRow("MODEL", listOf("default", "cepat", "pinter", "hemat"), model) { model = it }
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    value = prompt, onValueChange = { prompt = it },
                    label = { Text("Tugas buat agent…") },
                    placeholder = { Text("cth: perbaiki error login, cek handler-nya") },
                    modifier = Modifier.fillMaxWidth(), minLines = 3,
                )
                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        enabled = prompt.isNotBlank(),
                        onClick = {
                            state.sendTask(prompt.trim(), agent, model)
                            prompt = ""
                        },
                        modifier = Modifier.weight(1f),
                    ) { Text("Kirim tugas") }
                    OutlinedButton(onClick = { state.stopCurrent() }) { Text("Stop") }
                }
                Text(
                    "Status agent: ${state.agentStatus}",
                    fontSize = 12.sp, color = Muted, modifier = Modifier.padding(top = 10.dp),
                )
            }
        }
        item { Text("Riwayat tugas (lokal)", fontWeight = FontWeight.Bold, color = Fg, fontSize = 16.sp) }
        if (state.tasks.isEmpty()) {
            item { Text("Belum ada tugas. Kirim yang pertama di atas.", color = Muted, fontSize = 13.sp) }
        }
        items(state.tasks) { t -> TaskCard(t) }
        if (state.log.isNotEmpty()) {
            item {
                Panel {
                    Text("Log", fontWeight = FontWeight.Bold, color = Fg)
                    Spacer(Modifier.height(6.dp))
                    for (l in state.log.takeLast(12)) {
                        Text(l, fontSize = 11.sp, color = Muted, fontFamily = FontFamily.Monospace)
                    }
                }
            }
        }
    }
}

@Composable
private fun DiffScreen(state: AppState) {
    val perm = state.pendingPermission
    val diff = state.pendingDiff
    Column(
        Modifier.fillMaxSize().padding(20.dp).verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Header(state, "Review diff", "Approve/reject perubahan yang agent mau lakukan.")
        if (perm == null && diff == null) {
            Panel {
                Text("Nggak ada diff yang nunggu.", fontWeight = FontWeight.Bold, color = Fg)
                Spacer(Modifier.height(6.dp))
                Text(
                    "Contoh tampilan diff (demo lokal) di bawah. Diff asli muncul " +
                        "pas agent minta izin edit file.",
                    fontSize = 13.sp, color = Muted,
                )
            }
            DiffView(DiffParser.parseUnifiedDiff(AppState.DEMO_DIFF))
        } else {
            Panel {
                Text("Tool: ${perm?.toolName ?: "edit"}", fontWeight = FontWeight.Bold, color = Fg)
                Spacer(Modifier.height(6.dp))
                Text(perm?.description ?: "", fontSize = 13.sp, color = Muted)
                if (diff != null) {
                    Spacer(Modifier.height(6.dp))
                    Text(
                        "${diff.files.joinToString(", ")} · ${diff.summary()}",
                        fontSize = 12.sp, color = Accent, fontFamily = FontFamily.Monospace,
                    )
                }
            }
            if (diff != null) DiffView(diff)
            else Panel { Text("Nggak ada diff terstruktur di permintaan ini — putuskan dari deskripsi di atas.", color = Muted, fontSize = 13.sp) }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = { state.decidePermission(allow = true) },
                    modifier = Modifier.weight(1f),
                    colors = ButtonDefaults.buttonColors(containerColor = Green, contentColor = Bg),
                ) { Text("Approve") }
                Button(
                    onClick = { state.decidePermission(allow = false) },
                    modifier = Modifier.weight(1f),
                    colors = ButtonDefaults.buttonColors(containerColor = Red, contentColor = Bg),
                ) { Text("Reject") }
            }
            if (state.connected) {
                OutlinedButton(
                    onClick = { state.decidePermission(allow = true, always = true) },
                    modifier = Modifier.fillMaxWidth(),
                ) { Text("Approve selalu (allow_always)") }
            }
        }
    }
}

@Composable
private fun DiffView(diff: ParsedDiff) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = Color(0xFF0D1117)),
    ) {
        Column(
            Modifier.padding(12.dp).horizontalScroll(rememberScrollState()),
        ) {
            for (line in diff.lines) {
                val (fg, bg) = when (line.kind) {
                    DiffLineKind.ADD -> Green to Color(0xFF12261A)
                    DiffLineKind.REMOVE -> Red to Color(0xFF2A1416)
                    DiffLineKind.HUNK_HEADER -> Accent to Color.Transparent
                    DiffLineKind.FILE_HEADER -> Fg to Color.Transparent
                    DiffLineKind.META -> Muted to Color.Transparent
                    DiffLineKind.CONTEXT -> Color(0xFFC9D1D9) to Color.Transparent
                }
                Text(
                    line.text.ifEmpty { " " },
                    fontSize = 12.sp, fontFamily = FontFamily.Monospace,
                    color = fg,
                    modifier = Modifier.background(bg).padding(horizontal = 4.dp),
                )
            }
        }
    }
}

@Composable
private fun PairingScreen(state: AppState) {
    Column(
        Modifier.fillMaxSize().padding(20.dp).verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Header(state, "Pairing", "Sambungkan HP ini ke jcode di mesin/VPS lu.")
        Panel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                StatusDot(if (state.connected) Green else Red)
                Spacer(Modifier.width(10.dp))
                Text(state.connLabel, fontWeight = FontWeight.Bold, color = Fg)
            }
            Spacer(Modifier.height(14.dp))
            OutlinedTextField(
                value = state.host, onValueChange = { state.host = it },
                label = { Text("Alamat server (host/IP relay)") },
                placeholder = { Text("cth: 100.x.x.x (Tailscale) / vps.lu") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
            )
            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = state.port, onValueChange = { state.port = it },
                    label = { Text("Port") }, modifier = Modifier.weight(1f), singleLine = true,
                )
                OutlinedTextField(
                    value = state.pairingCode, onValueChange = { state.pairingCode = it },
                    label = { Text("Kode pairing (token relay)") },
                    modifier = Modifier.weight(2f), singleLine = true,
                )
            }
            Spacer(Modifier.height(14.dp))
            Button(
                enabled = state.host.isNotBlank(),
                onClick = { state.connectReal() },
                modifier = Modifier.fillMaxWidth(),
            ) { Text("Simpan & hubungkan") }
            Spacer(Modifier.height(8.dp))
            OutlinedButton(
                onClick = { state.connectDemo() },
                modifier = Modifier.fillMaxWidth(),
            ) { Text("Coba mode demo lokal (tanpa server)") }
            if (state.connected) {
                Spacer(Modifier.height(8.dp))
                TextButton(onClick = { state.disconnect() }, modifier = Modifier.fillMaxWidth()) {
                    Text("Putuskan koneksi", color = Red)
                }
            }
        }
        Panel {
            Text("Jujur soal status", fontWeight = FontWeight.Bold, color = Fg)
            Spacer(Modifier.height(6.dp))
            Text(
                "jcode asli jalan lewat Unix socket lokal, bukan TCP — jadi HP " +
                    "nyambung lewat jcode-relay (adapter Rust di repo ini, folder rust/) " +
                    "yang jalan di mesin/VPS yang sama dengan jcode. Pairing ini " +
                    "menyimpan alamat + kode secara lokal dan mencoba connect beneran, " +
                    "tapi koneksi ke daemon jcode asli belum terverifikasi end-to-end. " +
                    "Jangan expose relay mentah ke internet: pakai Tailscale/WireGuard/SSH tunnel.",
                fontSize = 13.sp, color = Muted,
            )
        }
    }
}

@Composable
private fun SettingsScreen(state: AppState) {
    Column(
        Modifier.fillMaxSize().padding(20.dp).verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Header(state, "Pengaturan", "Alamat server & default tugas.")
        Panel {
            OutlinedTextField(
                value = state.host, onValueChange = { state.host = it },
                label = { Text("Alamat server") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
            )
            Spacer(Modifier.height(10.dp))
            OutlinedTextField(
                value = state.port, onValueChange = { state.port = it },
                label = { Text("Port relay") },
                modifier = Modifier.fillMaxWidth(), singleLine = true,
            )
            Spacer(Modifier.height(14.dp))
            ChipRow("AGENT DEFAULT", listOf("jcode", "jcode (plan)", "jcode (review)"), state.defaultAgent) {
                state.defaultAgent = it
            }
            Spacer(Modifier.height(10.dp))
            ChipRow("MODEL DEFAULT", listOf("default", "cepat", "pinter", "hemat"), state.defaultModel) {
                state.defaultModel = it
            }
            Spacer(Modifier.height(14.dp))
            Button(onClick = { state.saveSettings() }, modifier = Modifier.fillMaxWidth()) {
                Text("Simpan pengaturan")
            }
        }
        Panel {
            Text("Tentang", fontWeight = FontWeight.Bold, color = Fg)
            Spacer(Modifier.height(6.dp))
            Text(
                "jcode-mobile v0.1.0 · Kotlin + Compose, core Rust di folder rust/.\n" +
                    "Core: ${NativeCore.version()}\n" +
                    "Companion buat jcode (1jehuang/jcode, MIT). Ikon: mark resmi jcode.",
                fontSize = 13.sp, color = Muted,
            )
            Spacer(Modifier.height(10.dp))
            HorizontalDivider(color = Surface1)
            Spacer(Modifier.height(10.dp))
            OutlinedButton(onClick = { state.clearHistory() }, modifier = Modifier.fillMaxWidth()) {
                Text("Hapus riwayat tugas lokal", color = Red)
            }
        }
    }
}
