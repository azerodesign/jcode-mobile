//! jcode-relay — ADAPTER (not part of jcode): exposes the jcode harness
//! API Unix socket over TCP, gated by a shared token, so jcode-mobile
//! can pair with "address + token".
//!
//! Usage:
//!   JCODE_RELAY_TOKEN=<token> jcode-relay [listen_addr] [api_socket]
//!   defaults: 127.0.0.1:7331  $XDG_RUNTIME_DIR/jcode-api.sock
//!
//! Wire: client first line `{"auth":"<token>"}` -> relay replies
//! `{"v":1,"ev":"relay_ok"}` or `{"v":1,"ev":"relay_denied"}` + close,
//! then raw NDJSON passthrough both ways.
//!
//! SECURITY: token is a gate, not encryption. Run it behind Tailscale /
//! WireGuard / SSH tunnel, or bind to a private interface. Anyone with
//! the token gets full agent access (the harness API can run tools).

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::os::unix::net::UnixStream;
use std::thread;

fn api_socket_default() -> String {
    if let Ok(p) = std::env::var("JCODE_API_SOCKET") {
        return p;
    }
    if let Ok(dir) = std::env::var("XDG_RUNTIME_DIR") {
        return format!("{dir}/jcode-api.sock");
    }
    format!("/run/user/{}/jcode-api.sock", std::env::var("UID").unwrap_or_default())
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    // Localhost is the safe default. Exposing the relay remotely must be an
    // explicit operator choice, ideally through Tailscale/WireGuard/SSH.
    let listen = args.get(1).cloned().unwrap_or_else(|| "127.0.0.1:7331".into());
    let socket = args.get(2).cloned().unwrap_or_else(api_socket_default);
    let token = match std::env::var("JCODE_RELAY_TOKEN") {
        Ok(t) if t.len() >= 8 => t,
        _ => {
            eprintln!("JCODE_RELAY_TOKEN wajib di-set (min 8 char). Contoh:");
            eprintln!("  JCODE_RELAY_TOKEN=$(openssl rand -hex 16) jcode-relay {listen} {socket}");
            std::process::exit(2);
        }
    };
    let listener = TcpListener::bind(&listen).unwrap_or_else(|e| {
        eprintln!("bind {listen} gagal: {e}");
        std::process::exit(1);
    });
    eprintln!("jcode-relay listening {listen} -> unix:{socket} (token gate aktif)");
    for stream in listener.incoming() {
        match stream {
            Ok(s) => {
                let (token, socket) = (token.clone(), socket.clone());
                thread::spawn(move || handle(s, &token, &socket));
            }
            Err(e) => eprintln!("accept error: {e}"),
        }
    }
}

fn handle(tcp: TcpStream, token: &str, socket: &str) {
    let peer = tcp.peer_addr().map(|a| a.to_string()).unwrap_or_default();
    let _ = tcp.set_nodelay(true);
    let _ = tcp.set_read_timeout(Some(std::time::Duration::from_secs(10)));
    let mut reader = BufReader::new(match tcp.try_clone() {
        Ok(s) => s,
        Err(_) => return,
    });
    // Do not allow an unauthenticated peer to make us allocate an arbitrary
    // amount of memory while waiting for the first newline.
    let mut first = Vec::with_capacity(256);
    if reader.read_until(b'\n', &mut first).unwrap_or(0) == 0 || first.len() > 4096 {
        return;
    }
    let authed = std::str::from_utf8(&first).ok()
        .and_then(|line| jcode_mobile_core::json::parse(line.trim()).ok())
        .and_then(|v| v.str_field("auth").map(|a| constant_time_eq(a, token)))
        .unwrap_or(false);
    let mut writer = tcp;
    if !authed {
        eprintln!("{peer}: auth ditolak");
        let _ = writer.write_all(b"{\"v\":1,\"ev\":\"relay_denied\"}\n");
        return;
    }
    // The timeout only protects the unauthenticated handshake. Established
    // sessions may legitimately stay idle while the agent is thinking.
    let _ = writer.set_read_timeout(None);
    let unix = match UnixStream::connect(socket) {
        Ok(u) => u,
        Err(e) => {
            eprintln!("{peer}: connect unix {socket} gagal: {e} (jcode serve / api-bridge jalan?)");
            let _ = writer.write_all(
                b"{\"v\":1,\"ev\":\"error\",\"code\":\"internal\",\"message\":\"relay: cannot connect to jcode API\"}\n",
            );
            return;
        }
    };
    if writer.write_all(b"{\"v\":1,\"ev\":\"relay_ok\"}\n").is_err() {
        return;
    }
    eprintln!("{peer}: paired, relay aktif");
    // client -> unix (reader already buffered past auth line)
    let mut unix_w = match unix.try_clone() {
        Ok(u) => u,
        Err(_) => return,
    };
    let up = thread::spawn(move || {
        let mut buf = [0u8; 8192];
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    if unix_w.write_all(&buf[..n]).is_err() {
                        break;
                    }
                }
            }
        }
        let _ = unix_w.shutdown(std::net::Shutdown::Write);
    });
    // unix -> client
    let mut unix_r = unix;
    let mut buf = [0u8; 8192];
    loop {
        match unix_r.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                if writer.write_all(&buf[..n]).is_err() {
                    break;
                }
            }
        }
    }
    let _ = writer.shutdown(std::net::Shutdown::Both);
    let _ = up.join();
    eprintln!("{peer}: disconnect");
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}
