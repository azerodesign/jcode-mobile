# jcode-mobile

Companion Android buat [jcode](https://github.com/1jehuang/jcode) —
bukan IDE di HP. HP buat kirim tugas, lihat status, review hasil;
jcode-nya tetap jalan di mesin/VPS.

- Kotlin + Jetpack Compose, Material 3 dark
- Ikon aplikasi: mark resmi jcode (`assets/brand/jcode-mark.png`)
- Pairing: URL server + token, disimpan lokal
- Protokol MVP: `POST {base}/task` JSON `{"prompt": "..."}`,
  header `Authorization: Bearer <token>`, balasan `{"reply": "..."}`

## Roadmap
- Server bridge jcode (Rust) + streaming status tugas
- Review diff + approve/reject dari HP
- Notifikasi tugas selesai, widget status
