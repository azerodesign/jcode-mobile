//! mock-jcode — fake harness-API server for local E2E tests + demo.
//! Speaks the real wire shape (NDJSON, req/ev tags, v=1) with scripted
//! sessions, streaming text, a tool call, a permission_request carrying
//! a unified diff, and turn_done. NOT a substitute for real jcode.
//!
//! Usage: mock-jcode [unix_socket_path] [tcp_addr]
//!   e.g. mock-jcode /tmp/mock-jcode-api.sock 127.0.0.1:7332
//! TCP mode expects the relay auth line first (token: "mock-token"),
//! mirroring jcode-relay, so the phone can demo against it directly.

use jcode_mobile_core::json::{self, Json};
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::os::unix::net::UnixListener;
use std::thread;
use std::time::Duration;

fn frame(reply_to: Option<u64>, ev: &str, fields: Vec<(&str, Json)>) -> String {
    let mut pairs = vec![("v", Json::from(1u64)), ("ev", Json::from(ev))];
    if let Some(id) = reply_to {
        pairs.push(("reply_to", Json::from(id)));
    }
    pairs.extend(fields);
    Json::obj(pairs).to_string_compact()
}

fn session(id: &str, title: &str, status: &str, dir: &str, updated: u64) -> Json {
    Json::obj(vec![
        ("session_id", Json::from(id)),
        ("title", Json::from(title)),
        ("status", Json::from(status)),
        ("working_dir", Json::from(dir)),
        ("updated_at_ms", Json::from(updated)),
    ])
}

fn sessions() -> Json {
    Json::Arr(vec![
        session("mock-fox-001", "Perbaiki login KasFlow", "idle", "/home/wildan/kasflow", 1_760_000_000_000),
        session("mock-owl-002", "Refactor bot Kuro", "generating", "/home/wildan/wa-group-bot", 1_760_000_100_000),
        session("mock-bear-003", "Eksperimen AzeroMotion", "idle", "/home/wildan/azeromotion", 1_759_999_000_000),
    ])
}

fn serve<R: BufRead, W: Write>(mut reader: R, mut writer: W, expect_auth: bool) {
    let mut line = String::new();
    if expect_auth {
        if reader.read_line(&mut line).unwrap_or(0) == 0 {
            return;
        }
        let ok = json::parse(line.trim())
            .ok()
            .and_then(|v| v.str_field("auth").map(|a| a == "mock-token"))
            .unwrap_or(false);
        let _ = writeln!(writer, "{}", frame(None, if ok { "relay_ok" } else { "relay_denied" }, vec![]));
        let _ = writer.flush();
        if !ok {
            return;
        }
    }
    let mut attached = String::from("mock-fox-001");
    loop {
        line.clear();
        match reader.read_line(&mut line) {
            Ok(0) | Err(_) => return,
            Ok(_) => {}
        }
        let v = match json::parse(line.trim()) {
            Ok(v) => v,
            Err(_) => continue,
        };
        let id = v.get("id").and_then(Json::as_u64);
        let req = v.str_field("req").unwrap_or("").to_string();
        let send = |writer: &mut W, s: String| {
            let _ = writeln!(writer, "{s}");
            let _ = writer.flush();
        };
        match req.as_str() {
            "hello" => send(&mut writer, frame(id, "hello_ok", vec![
                ("version", Json::from(1u64)),
                ("server", Json::from("mock-jcode/0.1.0")),
                ("capabilities", Json::Arr(vec![Json::from("turn_outcome")])),
            ])),
            "ping" => send(&mut writer, frame(id, "pong", vec![])),
            "list_sessions" => send(&mut writer, frame(id, "sessions", vec![("sessions", sessions())])),
            "create_session" => {
                attached = "mock-new-004".into();
                send(&mut writer, frame(id, "attached", vec![
                    ("session", session(&attached, "Sesi baru (mock)", "idle", "/home/wildan", 1_760_000_200_000)),
                ]));
            }
            "attach_session" => {
                attached = v.str_field("session_id").unwrap_or("mock-fox-001").to_string();
                send(&mut writer, frame(id, "attached", vec![
                    ("session", session(&attached, "Perbaiki login KasFlow", "idle", "/home/wildan/kasflow", 1_760_000_000_000)),
                ]));
                send(&mut writer, frame(None, "model_info", vec![
                    ("session_id", Json::from(attached.as_str())),
                    ("provider", Json::from("mock")),
                    ("model", Json::from("mock-model-1")),
                ]));
                send(&mut writer, frame(None, "session_status", vec![
                    ("session_id", Json::from(attached.as_str())),
                    ("status", Json::from("idle")),
                ]));
            }
            "get_history" => send(&mut writer, frame(id, "history", vec![
                ("session_id", Json::from(attached.as_str())),
                ("messages", Json::Arr(vec![
                    Json::obj(vec![("role", Json::from("user")), ("content", Json::from("login kasflow error 500, cek dong"))]),
                    Json::obj(vec![("role", Json::from("assistant")), ("content", Json::from("Siap, gue cek handler login-nya. Ketemu: session cookie nggak ke-set karena SameSite. Mau gue perbaiki?"))]),
                ])),
            ])),
            "send_message" | "soft_interrupt" => {
                let content = v.str_field("content").unwrap_or("").to_string();
                send(&mut writer, frame(id, "ok", vec![]));
                send(&mut writer, frame(None, "message_accepted", vec![("session_id", Json::from(attached.as_str()))]));
                send(&mut writer, frame(None, "session_status", vec![
                    ("session_id", Json::from(attached.as_str())), ("status", Json::from("generating")),
                ]));
                for chunk in ["Oke, ngerjain: ", &content, "\n\nGue edit file-nya sekarang."] {
                    thread::sleep(Duration::from_millis(120));
                    send(&mut writer, frame(None, "text_delta", vec![
                        ("session_id", Json::from(attached.as_str())), ("text", Json::from(chunk)),
                    ]));
                }
                send(&mut writer, frame(None, "tool_start", vec![
                    ("session_id", Json::from(attached.as_str())), ("call_id", Json::from("c1")), ("name", Json::from("edit")),
                ]));
                send(&mut writer, frame(None, "tool_input_delta", vec![
                    ("session_id", Json::from(attached.as_str())), ("call_id", Json::from("c1")),
                    ("delta", Json::from(r#"{"path":"src/auth.ts","old_string":"sameSite: 'strict'","new_string":"sameSite: 'lax'"}"#)),
                ]));
                send(&mut writer, frame(None, "permission_request", vec![
                    ("session_id", Json::from(attached.as_str())),
                    ("request_id", Json::from("perm-1")),
                    ("tool_name", Json::from("edit")),
                    ("description", Json::from("Edit src/auth.ts\n\ndiff --git a/src/auth.ts b/src/auth.ts\n--- a/src/auth.ts\n+++ b/src/auth.ts\n@@ -12,3 +12,3 @@\n res.cookie('session', token, {\n-  sameSite: 'strict',\n+  sameSite: 'lax',\n   httpOnly: true,\n })")),
                ]));
                // next frame should be permission_response; handled below,
                // then we finish the turn there.
            }
            "permission_response" => {
                let decision = v.str_field("decision").unwrap_or("deny").to_string();
                send(&mut writer, frame(id, "ok", vec![]));
                let (output, text) = if decision == "deny" {
                    ("ditolak user", "Oke, edit dibatalkan. Nggak ada file yang berubah.")
                } else {
                    ("src/auth.ts updated", "Beress. Cookie sekarang SameSite=Lax, login harusnya jalan lagi.")
                };
                send(&mut writer, frame(None, "tool_done", vec![
                    ("session_id", Json::from(attached.as_str())), ("call_id", Json::from("c1")),
                    ("name", Json::from("edit")), ("output", Json::from(output)),
                ]));
                send(&mut writer, frame(None, "text_delta", vec![
                    ("session_id", Json::from(attached.as_str())), ("text", Json::from(text)),
                ]));
                send(&mut writer, frame(None, "text_done", vec![("session_id", Json::from(attached.as_str()))]));
                send(&mut writer, frame(None, "session_status", vec![
                    ("session_id", Json::from(attached.as_str())), ("status", Json::from("idle")),
                ]));
                send(&mut writer, frame(None, "turn_done", vec![
                    ("session_id", Json::from(attached.as_str())), ("success", Json::from(true)),
                ]));
            }
            "cancel" => {
                send(&mut writer, frame(id, "ok", vec![]));
                send(&mut writer, frame(None, "turn_done", vec![
                    ("session_id", Json::from(attached.as_str())), ("success", Json::from(false)),
                ]));
            }
            _ => send(&mut writer, frame(id, "error", vec![
                ("code", Json::from("unknown_request")),
                ("message", Json::from(format!("mock: req {req} belum diimplementasikan"))),
            ])),
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let unix_path = args.get(1).cloned();
    let tcp_addr = args.get(2).cloned();
    if unix_path.is_none() && tcp_addr.is_none() {
        eprintln!("usage: mock-jcode [unix_socket_path] [tcp_addr]");
        std::process::exit(2);
    }
    if let Some(path) = unix_path {
        let _ = std::fs::remove_file(&path);
        let listener = UnixListener::bind(&path).expect("bind unix");
        eprintln!("mock-jcode unix:{path}");
        thread::spawn(move || {
            for s in listener.incoming() {
                if let Ok(s) = s {
                    thread::spawn(move || {
                        let r = BufReader::new(s.try_clone().unwrap());
                        serve(r, s, false);
                    });
                }
            }
        });
    }
    if let Some(addr) = tcp_addr {
        let listener = TcpListener::bind(&addr).expect("bind tcp");
        eprintln!("mock-jcode tcp:{addr} (token: mock-token)");
        for s in listener.incoming() {
            if let Ok(s) = s {
                thread::spawn(move || {
                    let r = BufReader::new(s.try_clone().unwrap());
                    serve(r, s, true);
                });
            }
        }
    } else {
        loop {
            thread::sleep(Duration::from_secs(3600));
        }
    }
}
