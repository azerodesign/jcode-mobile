#!/usr/bin/env python3
"""E2E mock test: mock-jcode (unix socket, harness API shape)
   -> jcode-relay (TCP + token gate) -> this client.
Verifies: token deny/allow, hello, list_sessions, attach, history,
send_message streaming, permission_request w/ diff, approve, turn_done.
Usage: python3 tools/e2e_mock_test.py [relay_port]
Requires: cargo build (debug bins) beforehand; spawns/kills its own procs.
"""
import json, os, socket, subprocess, sys, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BIN = os.path.join(ROOT, "rust", "target", "debug")
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 17331
TOKEN = "test-token-123456"

def recv_lines(sock, want_ev, timeout=10):
    sock.settimeout(timeout)
    buf, events = b"", []
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            chunk = sock.recv(65536)
        except socket.timeout:
            break
        if not chunk:
            break
        buf += chunk
        while b"\n" in buf:
            line, buf = buf.split(b"\n", 1)
            if line.strip():
                ev = json.loads(line)
                events.append(ev)
                if ev.get("ev") == want_ev:
                    return events
    raise AssertionError(f"timeout waiting ev={want_ev}, got {[e.get('ev') for e in events]}")

def send(sock, obj):
    sock.sendall((json.dumps(obj) + "\n").encode())

def main():
    tmp = tempfile.mkdtemp(prefix="jcode-mobile-e2e-")
    unix_path = os.path.join(tmp, "jcode-api.sock")
    mock = subprocess.Popen([os.path.join(BIN, "mock-jcode"), unix_path],
                            stderr=subprocess.DEVNULL)
    env = dict(os.environ, JCODE_RELAY_TOKEN=TOKEN)
    relay = subprocess.Popen([os.path.join(BIN, "jcode-relay"),
                              f"127.0.0.1:{PORT}", unix_path],
                             env=env, stderr=subprocess.DEVNULL)
    try:
        for _ in range(50):
            if os.path.exists(unix_path):
                try:
                    socket.create_connection(("127.0.0.1", PORT), 0.2).close()
                    break
                except OSError:
                    pass
            time.sleep(0.1)

        # 1) wrong token denied
        s = socket.create_connection(("127.0.0.1", PORT), 5)
        send(s, {"auth": "salah-token"})
        evs = recv_lines(s, "relay_denied")
        assert evs[-1]["ev"] == "relay_denied"
        s.close()
        print("ok 1 token salah ditolak")

        # 2) pairing + hello + sessions
        s = socket.create_connection(("127.0.0.1", PORT), 5)
        send(s, {"auth": TOKEN})
        assert recv_lines(s, "relay_ok")[-1]["ev"] == "relay_ok"
        send(s, {"v": 1, "id": 1, "req": "hello", "min_version": 1,
                 "max_version": 1, "client": "jcode-mobile/0.1.0"})
        evs = recv_lines(s, "hello_ok")
        assert evs[-1]["server"].startswith("mock-jcode")
        send(s, {"v": 1, "id": 2, "req": "list_sessions", "limit": 50})
        evs = recv_lines(s, "sessions")
        sessions = evs[-1]["sessions"]
        assert len(sessions) == 3 and sessions[0]["session_id"] == "mock-fox-001"
        print("ok 2 pairing + hello + list_sessions (3 sesi)")

        # 3) attach + history
        send(s, {"v": 1, "id": 3, "req": "attach_session", "session_id": "mock-fox-001"})
        recv_lines(s, "attached")
        send(s, {"v": 1, "id": 4, "req": "get_history", "session_id": "mock-fox-001"})
        evs = recv_lines(s, "history")
        assert len(evs[-1]["messages"]) == 2
        print("ok 3 attach + history")

        # 4) send tugas -> streaming + permission_request(diff)
        send(s, {"v": 1, "id": 5, "req": "send_message",
                 "session_id": "mock-fox-001", "content": "perbaiki loginnya"})
        evs = recv_lines(s, "permission_request")
        kinds = [e["ev"] for e in evs]
        assert "text_delta" in kinds and "tool_start" in kinds, kinds
        perm = evs[-1]
        assert perm["tool_name"] == "edit" and "diff --git" in perm["description"]
        assert "+  sameSite: 'lax'," in perm["description"]
        print("ok 4 streaming + permission_request berisi diff")

        # 5) approve -> tool_done + turn_done success
        send(s, {"v": 1, "id": 6, "req": "permission_response",
                 "session_id": "mock-fox-001", "request_id": perm["request_id"],
                 "decision": "allow"})
        evs = recv_lines(s, "turn_done")
        kinds = [e["ev"] for e in evs]
        assert "tool_done" in kinds and evs[-1]["success"] is True, kinds
        print("ok 5 approve -> tool_done + turn_done(success)")

        # 6) ping/pong
        send(s, {"v": 1, "id": 7, "req": "ping"})
        assert recv_lines(s, "pong")[-1]["ev"] == "pong"
        s.close()
        print("ok 6 ping/pong")
        print("E2E MOCK: SEMUA LULUS")
    finally:
        mock.kill(); relay.kill()

if __name__ == "__main__":
    main()
