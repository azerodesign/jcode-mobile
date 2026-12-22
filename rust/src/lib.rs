//! jcode-mobile core: client logic for the jcode harness API.
//!
//! Protocol facts (researched 2026-12-22 from 1jehuang/jcode @ master):
//! - `crates/jcode-harness-api` is the *stable, versioned* public boundary:
//!   NDJSON frames, every frame carries `v` (major). API_VERSION 1.17.
//! - Client frame: `{"v":1,"id":N,"req":"hello",...}` (`req` snake_case tag)
//! - Server frame: `{"v":1,"reply_to":N,"ev":"hello_ok",...}` (`ev` tag)
//! - Transport in jcode itself: Unix socket `$XDG_RUNTIME_DIR/jcode-api.sock`
//!   (bridge daemon `jcode-harness-api-bridge` / `jcode api-bridge --stdio`)
//!   translating onto the internal daemon socket `jcode.sock`.
//!   There is NO documented TCP listener and NO pairing token in jcode.
//!   Official remote paths: SSH (jcode-sdk native_ssh) and Jcode Cloud
//!   mobile pairing (`jcode mobile enable`, account gateway).
//! - ADAPTER (ours, clearly marked): `jcode-relay` (src/bin) exposes the
//!   Unix socket over TCP gated by a shared token first-line:
//!   client sends `{"auth":"<token>"}\n`, relay replies `{"ev":"relay_ok"}`
//!   or `{"ev":"relay_denied"}` then raw NDJSON passthrough. That gives the
//!   phone the approved "address + token" pairing without forking jcode.
//!   Prefer Tailscale/WireGuard/SSH tunnel underneath; token is a gate,
//!   not encryption.

pub mod diff;
pub mod json;
#[cfg(feature = "jni")]
pub mod jni;

use json::Json;

/// Harness API major version we speak.
pub const API_VERSION_MAJOR: u64 = 1;
/// Minor we were built against (additive only; unknown ev/fields ignored).
pub const API_VERSION_MINOR: u64 = 17;
pub const CLIENT_NAME: &str = "jcode-mobile/0.1.0";

// ---------------------------------------------------------------- frames

/// Build a client frame line (without trailing newline).
pub fn client_frame(id: u64, req: &str, fields: Vec<(&str, Json)>) -> String {
    let mut pairs: Vec<(&str, Json)> = vec![
        ("v", Json::from(API_VERSION_MAJOR)),
        ("id", Json::from(id)),
        ("req", Json::from(req)),
    ];
    pairs.extend(fields);
    Json::obj(pairs).to_string_compact()
}

pub fn hello_frame(id: u64) -> String {
    client_frame(
        id,
        "hello",
        vec![
            ("min_version", Json::from(API_VERSION_MAJOR)),
            ("max_version", Json::from(API_VERSION_MAJOR)),
            ("client", Json::from(CLIENT_NAME)),
            ("supports_tool_output_delta", Json::from(true)),
        ],
    )
}

pub fn list_sessions_frame(id: u64, limit: u64) -> String {
    client_frame(id, "list_sessions", vec![("limit", Json::from(limit))])
}

pub fn create_session_frame(id: u64, working_dir: Option<&str>) -> String {
    let mut f = Vec::new();
    if let Some(d) = working_dir {
        if !d.is_empty() {
            f.push(("working_dir", Json::from(d)));
        }
    }
    client_frame(id, "create_session", f)
}

pub fn attach_session_frame(id: u64, session_id: &str) -> String {
    client_frame(id, "attach_session", vec![("session_id", Json::from(session_id))])
}

pub fn get_history_frame(id: u64, session_id: &str) -> String {
    client_frame(id, "get_history", vec![("session_id", Json::from(session_id))])
}

pub fn send_message_frame(id: u64, session_id: &str, content: &str) -> String {
    client_frame(
        id,
        "send_message",
        vec![
            ("session_id", Json::from(session_id)),
            ("content", Json::from(content)),
        ],
    )
}

/// Steer a running turn without cancelling it.
pub fn soft_interrupt_frame(id: u64, session_id: &str, content: &str) -> String {
    client_frame(
        id,
        "soft_interrupt",
        vec![
            ("session_id", Json::from(session_id)),
            ("content", Json::from(content)),
        ],
    )
}

pub fn cancel_frame(id: u64, session_id: &str) -> String {
    client_frame(id, "cancel", vec![("session_id", Json::from(session_id))])
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PermissionDecision {
    Allow,
    AllowAlways,
    Deny,
}

impl PermissionDecision {
    pub fn wire(&self) -> &'static str {
        match self {
            PermissionDecision::Allow => "allow",
            PermissionDecision::AllowAlways => "allow_always",
            PermissionDecision::Deny => "deny",
        }
    }
}

pub fn permission_response_frame(
    id: u64,
    session_id: &str,
    request_id: &str,
    decision: PermissionDecision,
) -> String {
    client_frame(
        id,
        "permission_response",
        vec![
            ("session_id", Json::from(session_id)),
            ("request_id", Json::from(request_id)),
            ("decision", Json::from(decision.wire())),
        ],
    )
}

pub fn ping_frame(id: u64) -> String {
    client_frame(id, "ping", vec![])
}

/// Relay adapter auth line (NOT part of jcode protocol).
pub fn relay_auth_frame(token: &str) -> String {
    Json::obj(vec![("auth", Json::from(token))]).to_string_compact()
}

// ---------------------------------------------------------------- events

#[derive(Debug, Clone, PartialEq)]
pub struct SessionInfo {
    pub session_id: String,
    pub title: Option<String>,
    pub status: String,
    pub working_dir: Option<String>,
    pub updated_at_ms: Option<u64>,
    pub saved: bool,
    pub archived: bool,
}

impl SessionInfo {
    pub fn from_json(v: &Json) -> Option<SessionInfo> {
        Some(SessionInfo {
            session_id: v.str_field("session_id")?.to_string(),
            title: v.str_field("title").map(str::to_string),
            status: v.str_field("status").unwrap_or("unknown").to_string(),
            working_dir: v.str_field("working_dir").map(str::to_string),
            updated_at_ms: v.get("updated_at_ms").and_then(Json::as_u64),
            saved: v.get("saved").and_then(Json::as_bool).unwrap_or(false),
            archived: v.get("archived").and_then(Json::as_bool).unwrap_or(false),
        })
    }
    pub fn display_title(&self) -> String {
        match &self.title {
            Some(t) if !t.trim().is_empty() => t.clone(),
            _ => {
                let short: String = self.session_id.chars().take(8).collect();
                format!("Sesi {short}")
            }
        }
    }
}

/// Curated server events the mobile UI cares about. Unknown `ev` kinds map
/// to `Unknown` and must be skipped (protocol forward-compat rule).
#[derive(Debug, Clone, PartialEq)]
pub enum ServerEvent {
    HelloOk { version: u64, server: String, capabilities: Vec<String> },
    Ok,
    Pong,
    Error { code: String, message: String },
    Sessions(Vec<SessionInfo>),
    Attached(SessionInfo),
    History { session_id: String, messages: Vec<(String, String)> },
    TextDelta { session_id: String, text: String },
    TextDone { session_id: String },
    TextReplace { session_id: String, text: String },
    ReasoningDelta { session_id: String, text: String },
    ToolStart { session_id: String, call_id: String, name: String },
    ToolInputDelta { session_id: String, call_id: String, delta: String },
    ToolDone { session_id: String, call_id: String, name: String, output: String, error: Option<String> },
    PermissionRequest { session_id: String, request_id: String, tool_name: String, description: String },
    SessionStatus { session_id: String, status: String },
    ConnectionPhase { session_id: String, phase: String },
    ModelInfo { session_id: String, provider: Option<String>, model: Option<String> },
    MessageAccepted { session_id: String },
    PeerUserMessage { session_id: String, content: String },
    TurnDone { session_id: String, success: Option<bool> },
    TurnStopped { session_id: String, message: String },
    /// Relay adapter only (not jcode): auth accepted / denied.
    RelayOk,
    RelayDenied,
    Unknown(String),
}

pub fn parse_server_frame(line: &str) -> Result<(Option<u64>, ServerEvent), String> {
    let v = json::parse(line.trim())?;
    let reply_to = v.get("reply_to").and_then(Json::as_u64);
    let ev = v.str_field("ev").unwrap_or("").to_string();
    let sid = || v.str_field("session_id").unwrap_or("").to_string();
    let event = match ev.as_str() {
        "hello_ok" => ServerEvent::HelloOk {
            version: v.get("version").and_then(Json::as_u64).unwrap_or(0),
            server: v.str_field("server").unwrap_or("").to_string(),
            capabilities: v
                .get("capabilities")
                .and_then(Json::as_arr)
                .map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect())
                .unwrap_or_default(),
        },
        "ok" => ServerEvent::Ok,
        "pong" => ServerEvent::Pong,
        "error" => ServerEvent::Error {
            code: v.str_field("code").unwrap_or("internal").to_string(),
            message: v.str_field("message").unwrap_or("").to_string(),
        },
        "sessions" => ServerEvent::Sessions(
            v.get("sessions")
                .and_then(Json::as_arr)
                .map(|a| a.iter().filter_map(SessionInfo::from_json).collect())
                .unwrap_or_default(),
        ),
        "attached" | "session_forked" => match v.get("session").and_then(SessionInfo::from_json) {
            Some(s) => ServerEvent::Attached(s),
            None => ServerEvent::Unknown(ev),
        },
        "history" => ServerEvent::History {
            session_id: sid(),
            messages: v
                .get("messages")
                .and_then(Json::as_arr)
                .map(|a| {
                    a.iter()
                        .map(|m| {
                            (
                                m.str_field("role").unwrap_or("").to_string(),
                                m.str_field("content").unwrap_or("").to_string(),
                            )
                        })
                        .collect()
                })
                .unwrap_or_default(),
        },
        "text_delta" => ServerEvent::TextDelta {
            session_id: sid(),
            text: v.str_field("text").unwrap_or("").to_string(),
        },
        "text_done" => ServerEvent::TextDone { session_id: sid() },
        "text_replace" => ServerEvent::TextReplace {
            session_id: sid(),
            text: v.str_field("text").unwrap_or("").to_string(),
        },
        "reasoning_delta" => ServerEvent::ReasoningDelta {
            session_id: sid(),
            text: v.str_field("text").unwrap_or("").to_string(),
        },
        "tool_start" | "tool_exec" => ServerEvent::ToolStart {
            session_id: sid(),
            call_id: v.str_field("call_id").unwrap_or("").to_string(),
            name: v.str_field("name").unwrap_or("tool").to_string(),
        },
        "tool_input_delta" => ServerEvent::ToolInputDelta {
            session_id: sid(),
            call_id: v.str_field("call_id").unwrap_or("").to_string(),
            delta: v.str_field("delta").unwrap_or("").to_string(),
        },
        "tool_done" => ServerEvent::ToolDone {
            session_id: sid(),
            call_id: v.str_field("call_id").unwrap_or("").to_string(),
            name: v.str_field("name").unwrap_or("tool").to_string(),
            output: v.str_field("output").unwrap_or("").to_string(),
            error: v.str_field("error").map(str::to_string),
        },
        "permission_request" => ServerEvent::PermissionRequest {
            session_id: sid(),
            request_id: v.str_field("request_id").unwrap_or("").to_string(),
            tool_name: v.str_field("tool_name").unwrap_or("tool").to_string(),
            description: v.str_field("description").unwrap_or("").to_string(),
        },
        "session_status" => ServerEvent::SessionStatus {
            session_id: sid(),
            status: v.str_field("status").unwrap_or("").to_string(),
        },
        "connection_phase" => ServerEvent::ConnectionPhase {
            session_id: sid(),
            phase: v.str_field("phase").unwrap_or("").to_string(),
        },
        "model_info" => ServerEvent::ModelInfo {
            session_id: sid(),
            provider: v.str_field("provider").map(str::to_string),
            model: v.str_field("model").map(str::to_string),
        },
        "message_accepted" => ServerEvent::MessageAccepted { session_id: sid() },
        "peer_user_message" => ServerEvent::PeerUserMessage {
            session_id: sid(),
            content: v.str_field("content").unwrap_or("").to_string(),
        },
        "turn_done" => ServerEvent::TurnDone {
            session_id: sid(),
            success: v.get("success").and_then(Json::as_bool),
        },
        "turn_stopped" => ServerEvent::TurnStopped {
            session_id: sid(),
            message: v.str_field("message").unwrap_or("").to_string(),
        },
        "relay_ok" => ServerEvent::RelayOk,
        "relay_denied" => ServerEvent::RelayDenied,
        other => ServerEvent::Unknown(other.to_string()),
    };
    Ok((reply_to, event))
}

// ---------------------------------------------------------------- state

/// Realtime agent status for one attached session (UI pill + notif logic).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AgentStatus {
    Idle,
    Generating,
    ToolRunning(String),
    WaitingPermission,
    Done,
    Error(String),
    Unknown(String),
}

impl AgentStatus {
    pub fn label(&self) -> String {
        match self {
            AgentStatus::Idle => "idle".into(),
            AgentStatus::Generating => "generating…".into(),
            AgentStatus::ToolRunning(t) => format!("tool: {t}"),
            AgentStatus::WaitingPermission => "menunggu approve".into(),
            AgentStatus::Done => "selesai".into(),
            AgentStatus::Error(m) => format!("error: {m}"),
            AgentStatus::Unknown(s) => s.clone(),
        }
    }
    pub fn is_busy(&self) -> bool {
        matches!(
            self,
            AgentStatus::Generating | AgentStatus::ToolRunning(_) | AgentStatus::WaitingPermission
        )
    }
}

/// Folds server events into status + streaming text. Mirrored in Kotlin
/// (Models.kt) until JNI wiring lands; keep semantics identical.
#[derive(Debug, Default)]
pub struct TurnTracker {
    pub status: Option<AgentStatus>,
    pub streaming_text: String,
    pub reasoning_text: String,
    pub pending_permission: Option<(String, String, String)>, // request_id, tool, description
}

impl TurnTracker {
    /// Returns true when a "tugas selesai" notification should fire.
    pub fn apply(&mut self, ev: &ServerEvent) -> bool {
        match ev {
            ServerEvent::TextDelta { text, .. } => {
                self.streaming_text.push_str(text);
                self.status = Some(AgentStatus::Generating);
            }
            ServerEvent::TextReplace { text, .. } => {
                self.streaming_text = text.clone();
            }
            ServerEvent::ReasoningDelta { text, .. } => {
                self.reasoning_text.push_str(text);
                self.status = Some(AgentStatus::Generating);
            }
            ServerEvent::ToolStart { name, .. } => {
                self.status = Some(AgentStatus::ToolRunning(name.clone()));
            }
            ServerEvent::ToolDone { .. } => {
                self.status = Some(AgentStatus::Generating);
            }
            ServerEvent::PermissionRequest { request_id, tool_name, description, .. } => {
                self.pending_permission =
                    Some((request_id.clone(), tool_name.clone(), description.clone()));
                self.status = Some(AgentStatus::WaitingPermission);
            }
            ServerEvent::SessionStatus { status, .. } => {
                self.status = Some(match status.as_str() {
                    "idle" => AgentStatus::Idle,
                    "generating" => AgentStatus::Generating,
                    "tool_running" => AgentStatus::ToolRunning(String::new()),
                    other => AgentStatus::Unknown(other.to_string()),
                });
            }
            ServerEvent::TurnDone { success, .. } => {
                let was_busy = self.status.as_ref().map(AgentStatus::is_busy).unwrap_or(false);
                self.pending_permission = None;
                self.status = Some(if *success == Some(false) {
                    AgentStatus::Error("turn gagal".into())
                } else {
                    AgentStatus::Done
                });
                return was_busy;
            }
            ServerEvent::TurnStopped { message, .. } => {
                self.status = Some(AgentStatus::Error(message.clone()));
            }
            ServerEvent::Error { message, .. } => {
                self.status = Some(AgentStatus::Error(message.clone()));
            }
            _ => {}
        }
        false
    }

    pub fn begin_turn(&mut self) {
        self.streaming_text.clear();
        self.reasoning_text.clear();
        self.status = Some(AgentStatus::Generating);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hello_frame_shape() {
        let v = json::parse(&hello_frame(1)).unwrap();
        assert_eq!(v.get("v").and_then(Json::as_u64), Some(1));
        assert_eq!(v.str_field("req"), Some("hello"));
        assert_eq!(v.str_field("client"), Some("jcode-mobile/0.1.0"));
    }

    #[test]
    fn send_and_permission_frames() {
        let v = json::parse(&send_message_frame(7, "s1", "halo \"dunia\"\n")).unwrap();
        assert_eq!(v.str_field("req"), Some("send_message"));
        assert_eq!(v.str_field("content"), Some("halo \"dunia\"\n"));
        let v = json::parse(&permission_response_frame(8, "s1", "r1", PermissionDecision::Deny)).unwrap();
        assert_eq!(v.str_field("decision"), Some("deny"));
    }

    #[test]
    fn parse_hello_ok_and_sessions() {
        let (_, ev) = parse_server_frame(
            r#"{"v":1,"reply_to":1,"ev":"hello_ok","version":1,"server":"jcode/0.55.1","capabilities":["turn_outcome"]}"#,
        )
        .unwrap();
        assert!(matches!(ev, ServerEvent::HelloOk { version: 1, .. }));
        let (_, ev) = parse_server_frame(
            r#"{"v":1,"reply_to":2,"ev":"sessions","sessions":[{"session_id":"abc12345xyz","title":"Fix bug","status":"idle","working_dir":"/home/u/proj","updated_at_ms":1730000000000}]}"#,
        )
        .unwrap();
        match ev {
            ServerEvent::Sessions(s) => {
                assert_eq!(s.len(), 1);
                assert_eq!(s[0].display_title(), "Fix bug");
            }
            _ => panic!("expected sessions"),
        }
    }

    #[test]
    fn unknown_event_is_skipped_not_fatal() {
        let (_, ev) = parse_server_frame(r#"{"v":1,"ev":"future_thing","x":1}"#).unwrap();
        assert_eq!(ev, ServerEvent::Unknown("future_thing".into()));
    }

    #[test]
    fn streaming_and_turn_done_notif() {
        let mut t = TurnTracker::default();
        t.begin_turn();
        for line in [
            r#"{"v":1,"ev":"text_delta","session_id":"s1","text":"Ha"}"#,
            r#"{"v":1,"ev":"text_delta","session_id":"s1","text":"lo"}"#,
            r#"{"v":1,"ev":"tool_start","session_id":"s1","call_id":"c1","name":"edit"}"#,
            r#"{"v":1,"ev":"permission_request","session_id":"s1","request_id":"r9","tool_name":"edit","description":"edit main.rs"}"#,
        ] {
            let (_, ev) = parse_server_frame(line).unwrap();
            assert!(!t.apply(&ev));
        }
        assert_eq!(t.streaming_text, "Halo");
        assert_eq!(t.status, Some(AgentStatus::WaitingPermission));
        let (_, ev) =
            parse_server_frame(r#"{"v":1,"ev":"turn_done","session_id":"s1","success":true}"#).unwrap();
        assert!(t.apply(&ev), "busy -> done must notify");
        assert_eq!(t.status, Some(AgentStatus::Done));
        // second turn_done while idle: no duplicate notif
        assert!(!t.apply(&ev));
    }

    #[test]
    fn json_unicode_and_escapes() {
        let v = json::parse(r#"{"a":"é😀\n\"x\"","b":[1,-2.5,true,null]}"#).unwrap();
        assert_eq!(v.str_field("a"), Some("é😀\n\"x\""));
        let round = json::parse(&v.to_string_compact()).unwrap();
        assert_eq!(v, round);
    }
}
