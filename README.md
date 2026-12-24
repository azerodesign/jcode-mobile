# jcode-mobile v0.1.1 (MVP)

Companion remote Android buat [jcode](https://github.com/1jehuang/jcode)
(Rust coding agent harness). Pairing address+token, chat tugas streaming,
status agent realtime, diff viewer approve/reject, sesi list/resume/history,
notif selesai. **Tanpa** editor/terminal/git UI (sesuai scope MVP).

> Catatan nama: upstream punya repo resmi `1jehuang/jcode-mobile`
> (klien iPhone Rust/GPUI). Ini proyek Android terpisah, bukan fork-nya.

## Temuan protokol (riset 2026-12-22, jcode @ master)

- **Transport asli jcode: Unix socket, bukan TCP.** Daemon `jcode serve`
  listen di `$XDG_RUNTIME_DIR/jcode.sock`; klien resmi connect ke situ
  (Windows: named pipe). Tidak ada TCP listener, tidak ada pairing token
  di jcode sendiri.
- **API publik yang stabil: `crates/jcode-harness-api`** — "stable,
  versioned client API", versi **1.17**. NDJSON, tiap frame bawa `v`.
  - Client: `{"v":1,"id":N,"req":"hello","min_version":1,"max_version":1,"client":"..."}`
    (`req` = tag snake_case; request lain: `list_sessions`,
    `create_session`, `attach_session`, `get_history`, `send_message`,
    `soft_interrupt`, `cancel`, `permission_response`, `ping`, …)
  - Server: `{"v":1,"reply_to":N,"ev":"hello_ok",...}` (`ev` = tag;
    streaming: `text_delta`, `reasoning_delta`, `tool_start`,
    `tool_input_delta`, `tool_done`, `permission_request`,
    `session_status`, `connection_phase`, `model_info`, `turn_done`, …)
  - Aturan kompat: abaikan field tak dikenal, skip `ev` tak dikenal.
- **Bridge**: `jcode-harness-api-bridge` / `jcode api-bridge --stdio`
  menerjemahkan harness API (socket `jcode-api.sock`, sebelahan daemon
  socket) ke protokol internal daemon. Jadi target connect kita adalah
  **`jcode-api.sock`**, bukan `jcode.sock`.
- **Remote resmi upstream**: SSH (jcode-sdk `native_ssh`) dan Jcode Cloud
  mobile pairing (`jcode mobile enable`, account gateway) — bukan
  self-hosted address+token.
- **Permission/diff**: `permission_request` cuma bawa `tool_name` +
  `description` (teks bebas), **tidak ada field diff terstruktur**.
  Jawaban: `permission_response` dengan `decision`:
  `allow` / `allow_always` / `deny`. Diff viewer kita mengekstrak
  unified diff dari description, atau mensintesis dari input tool edit
  (`old_string`/`new_string` dll dari `tool_input_delta`), atau
  menampilkan deskripsi mentah. Degradasi jujur, approve/reject tetap jalan.

### Adapter kita (jelas ditandai, bukan bagian jcode)

`rust/src/bin/jcode-relay.rs`: TCP + token gate → Unix socket.

```
phone ──TCP NDJSON──▶ jcode-relay ──unix──▶ jcode-api.sock ──▶ jcode daemon
        baris pertama {"auth":"<token>"} → {"ev":"relay_ok"|"relay_denied"}
        setelah itu NDJSON passthrough apa adanya
```

Token = gerbang, **bukan enkripsi**. Siapa pun yang pegang token dapat
akses agent penuh (harness API bisa jalanin tool). Untuk HP, gunakan
Tailscale sebagai pilihan termudah, atau WireGuard/SSH tunnel. Jangan expose
relay mentah ke internet.

### Rekomendasi koneksi HP

Gunakan Tailscale di komputer/VPS dan Android, login ke tailnet yang sama,
lalu jalankan relay pada IP Tailscale host. Panduan lengkap ada di
[docs/TAILSCALE.md](docs/TAILSCALE.md). Panduan WireGuard manual tetap ada di
[docs/WIREGUARD.md](docs/WIREGUARD.md).

## Arsitektur

```
jcode-mobile/
├── app/                     Android Kotlin + Jetpack Compose (Material 3 dark)
│   └── src/main/java/com/azerostudio/jcodemobile/
│       ├── MainActivity.kt  Beranda / Tugas / Diff / Pairing / Pengaturan (Compose)
│       ├── JcodeClient.kt   socket NDJSON + DemoEngine (mock in-app)
│       ├── Models.kt        SessionInfo, AgentStatus, TurnTracker (mirror Rust)
│       ├── DiffParser.kt    extract/parse/synthesize diff (mirror Rust)
│       └── NativeCore.kt    JNI stub — BELUM di-wire (lihat bawah)
├── rust/                    Rust crate jcode-mobile-core (zero dependency)
│   ├── src/lib.rs           frame builder/parser, TurnTracker, status
│   ├── src/diff.rs          diff extraction/parsing/synthesis
│   ├── src/json.rs          parser JSON mini (offline build)
│   ├── src/jni.rs           ekspor JNI hand-written (feature "jni", stub)
│   └── src/bin/
│       ├── jcode-relay.rs   adapter TCP+token → unix socket
│       └── mock-jcode.rs    server mock bentuk harness API (unix + TCP)
├── tools/e2e_mock_test.py   E2E: mock → relay → client (6 cek)
└── .github/workflows/       CI: cargo test + gradle assembleDebug
```

UI Compose Material 3 dark, 5 tab (pola remote-agent kayak opencode
mobile): Beranda (hero status koneksi/agent + kartu sesi ber-chip status
jalan/selesai/menunggu + timestamp relatif + empty state), Tugas (chat
bubble user/agent, chip agent/model, kirim/stop jelas, indikator
streaming + kursor berkedip, saran prompt, log bisa dilipat), Diff
(warna tambah/hapus/hunk tegas + gutter tanda, ringkasan +n/−n,
Approve/Reject besar berikon), Pairing (langkah 1-2-3, token bisa
disembunyikan), Pengaturan (grup koneksi/default/tentang, hapus riwayat
2 langkah). Ikon vektor sendiri (bukan emoji), transisi antar-tab
fade+slide, dot status berdenyut pas agent kerja, badge titik di tab
Diff/Tugas. Tanpa pairing, semua jalan sebagai demo lokal berlabel
jelas (DEMO LOKAL / BELUM PAIRING).

Kenapa Rust core belum masuk APK: VM tidak punya Android NDK dan target
`aarch64-linux-android`, jadi `libjcode_mobile_core.so` tidak bisa
dibangun di sini. Logika Rust di-mirror persis di Kotlin
(`Models.kt`/`DiffParser.kt`); relay + mock memakai Rust core beneran.
TODO wiring: install NDK → `cargo build --features jni --target
aarch64-linux-android` → `jniLibs/arm64-v8a/` → `System.loadLibrary`.

## Build & test

```bash
# Rust core (10 unit tests)
cd rust && cargo test --offline && cargo build --offline

# E2E mock: mock-jcode (unix) → jcode-relay (TCP+token) → client Python
python3 tools/e2e_mock_test.py

# APK (Gradle; CI GitHub Actions juga build + cargo test)
gradle assembleDebug   # → app/build/outputs/apk/debug/app-debug.apk
```

Di HP tanpa server: buka app → **Mode DEMO** (mock in-app, label DEMO
selalu tampil) buat nyoba alur sesi → chat streaming → diff approve →
notif selesai. Atau jalanin mock beneran:
`rust/target/debug/mock-jcode /tmp/x.sock 127.0.0.1:7332` lalu pairing
ke host itu dengan token `mock-token`.

## Tes terhadap jcode asli di VPS (langkah berikutnya)

1. Di VPS: install/ jalanin jcode, pastikan daemon + bridge hidup:
   `jcode serve` (daemon) dan bridge yang menyediakan `jcode-api.sock`
   (cek `ls $XDG_RUNTIME_DIR/jcode*.sock`; kalau bridge belum jalan,
   jalanin `jcode-harness-api-bridge` / `jcode api-bridge` sesuai build).
2. Build relay di VPS: `cd rust && cargo build --release --bin jcode-relay`
3. Jalankan dengan bind ke interface WireGuard: `JCODE_RELAY_TOKEN=$(openssl rand -hex 32) ./target/release/jcode-relay 10.8.0.1:7331 "$XDG_RUNTIME_DIR/jcode-api.sock"`
   (simpan tokennya, dan jangan expose port relay ke internet publik).
4. Di HP: pairing host = IP WireGuard VPS (`10.8.0.1` pada contoh), port 7331, token di atas. Lihat [panduan WireGuard](docs/WIREGUARD.md).
5. Verifikasi berurutan: hello_ok (nama server asli) → list sesi →
   attach + history → kirim tugas kecil → streaming + status →
   permission request (cek bentuk description asli jcode — ini yang
   menentukan kualitas diff viewer) → approve/reject → turn_done + notif.

Yang belum terverifikasi terhadap jcode asli: bentuk `description`
permission di dunia nyata, perilaku attach ke sesi yang lagi dipakai
TUI lain (takeover), dan reconnect setelah daemon reload. Semua itu
butuh langkah di atas; mock hanya membuktikan bentuk wire-nya.

## Status live vs mock

| Bagian | Status |
|---|---|
| Protokol harness API v1 (frame/req/ev) | dari source upstream, diimplementasikan apa adanya |
| Relay TCP+token | kode kita, teruji E2E lawan mock |
| Mock server + demo in-app | mock, dilabeli jelas |
| Koneksi ke jcode asli | **belum diuji** — butuh VPS + relay (langkah di atas) |
| Rust core di dalam APK (JNI) | **belum di-wire** — mirror Kotlin yang jalan |
| APK | v0.1.1, Gradle assembleDebug via CI, debug signing |

## Kredit

- [jcode](https://github.com/1jehuang/jcode) oleh 1jehuang — MIT License.
  Ikon aplikasi memakai mark resmi jcode (`assets/brand/jcode-mark.png`
  dari repo upstream, branch master) sebagai adaptive-icon foreground
  di atas background gelap.
- Catatan: upstream juga punya repo resmi `1jehuang/jcode-mobile`
  (klien iPhone). Proyek ini companion Android terpisah, bukan fork-nya.
