package com.azerostudio.jcodemobile

import org.json.JSONObject

/**
 * Mirror of rust/src/lib.rs (Rust). Semantics must stay identical until
 * JNI wiring lands (needs NDK + aarch64 target; see rust/src/jni.rs).
 * Protocol: jcode harness API v1, NDJSON, req/ev snake_case tags.
 */

data class SessionInfo(
    val sessionId: String,
    val title: String?,
    val status: String,
    val workingDir: String?,
    val updatedAtMs: Long?,
    val saved: Boolean,
    val archived: Boolean,
) {
    fun displayTitle(): String =
        if (!title.isNullOrBlank()) title else "Sesi ${sessionId.take(8)}"

    companion object {
        fun fromJson(o: JSONObject): SessionInfo? {
            val id = o.optString("session_id")
            if (id.isEmpty()) return null
            return SessionInfo(
                sessionId = id,
                title = o.optString("title").ifEmpty { null },
                status = o.optString("status", "unknown"),
                workingDir = o.optString("working_dir").ifEmpty { null },
                updatedAtMs = if (o.has("updated_at_ms")) o.optLong("updated_at_ms") else null,
                saved = o.optBoolean("saved"),
                archived = o.optBoolean("archived"),
            )
        }
    }
}

sealed class AgentStatus(val label: String) {
    object Idle : AgentStatus("idle")
    object Generating : AgentStatus("generating…")
    class ToolRunning(tool: String) : AgentStatus(if (tool.isEmpty()) "tool running" else "tool: $tool")
    object WaitingPermission : AgentStatus("menunggu approve")
    object Done : AgentStatus("selesai")
    class Error(msg: String) : AgentStatus("error: $msg")
    class Unknown(s: String) : AgentStatus(s)

    val isBusy: Boolean
        get() = this is Generating || this is ToolRunning || this is WaitingPermission
}

data class PermissionRequest(
    val sessionId: String,
    val requestId: String,
    val toolName: String,
    val description: String,
)

/** Folds server events into status. Returns true => fire "selesai" notif. */
class TurnTracker {
    var status: AgentStatus? = null
        private set
    var pendingPermission: PermissionRequest? = null
        private set

    fun beginTurn() {
        status = AgentStatus.Generating
    }

    fun clearPermission() {
        pendingPermission = null
        if (status is AgentStatus.WaitingPermission) status = AgentStatus.Generating
    }

    fun apply(ev: JSONObject): Boolean {
        when (ev.optString("ev")) {
            "text_delta", "reasoning_delta" -> status = AgentStatus.Generating
            "tool_start", "tool_exec" -> status = AgentStatus.ToolRunning(ev.optString("name", "tool"))
            "tool_done" -> status = AgentStatus.Generating
            "permission_request" -> {
                pendingPermission = PermissionRequest(
                    sessionId = ev.optString("session_id"),
                    requestId = ev.optString("request_id"),
                    toolName = ev.optString("tool_name", "tool"),
                    description = ev.optString("description"),
                )
                status = AgentStatus.WaitingPermission
            }
            "session_status" -> status = when (val s = ev.optString("status")) {
                "idle" -> AgentStatus.Idle
                "generating" -> AgentStatus.Generating
                "tool_running" -> AgentStatus.ToolRunning("")
                else -> AgentStatus.Unknown(s)
            }
            "turn_done" -> {
                val wasBusy = status?.isBusy == true
                pendingPermission = null
                status = if (ev.has("success") && !ev.optBoolean("success", true)) {
                    AgentStatus.Error("turn gagal")
                } else {
                    AgentStatus.Done
                }
                return wasBusy
            }
            "turn_stopped" -> status = AgentStatus.Error(ev.optString("message", "berhenti"))
            "error" -> status = AgentStatus.Error(ev.optString("message", "error"))
        }
        return false
    }
}
