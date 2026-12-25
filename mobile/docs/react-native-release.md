## v0.3.1

## Working update

- Composer memakai palet Obsidian jcode, tombol aksesibel, chip Plan/Execute,
  lampiran foto/file dengan status, dan konfirmasi eksplisit untuk Full approve.
- File attachment diteruskan sebagai base64 ke relay bersama session ID.
- Adapter AI SDK UI stream protocol mendokumentasikan pemetaan delta, tool,
  approval, error, finish, dan cancel tanpa mengganti bridge TCP.
- VersionCode React Native dinaikkan menjadi 9 untuk update APK.

- Markdown-aware assistant rendering with readable fenced code blocks.
- Android keyboard resize keeps the prompt composer above the keyboard.
- Pairing and streaming regression tests now wait for async turns correctly.
- Existing application ID and debug signing configuration are unchanged so the
  APK remains an update for the React Native line.

- Perbaikan penyimpanan token pairing di Android Keystore.
- Pesan pairing membedakan relay tidak terjangkau, token ditolak, dan API jcode gagal terhubung.
- Header lebih ringkas, logo jcode di chat, saran prompt dekat composer, dan tombol kirim berbentuk ikon.

jcode-mobile untuk Android dengan React Native dan TypeScript. UI chat mengadaptasi pola shadcn AI Elements.

- Buka langsung ke Chat. Kolom prompt berada di bawah, dengan satu tombol Kirim/Stop.
- Buka sesi relay yang sudah ada dan baca riwayatnya di percakapan.
- Lihat balasan streaming, aktivitas tool, dan permintaan approval perubahan di chat.
- Pilih **Coba demo** untuk mencoba satu giliran dan approval secara lokal.
- Pilih **Koneksi** untuk pairing ke relay jcode di jaringan privat.

APK dibangun oleh GitHub Actions dengan Gradle. Versi React Native memakai kunci debug dan ID aplikasi terpisah, jadi bisa dipasang berdampingan dengan jcode-mobile versi Compose. Setelan pairing bisa diteruskan saat memperbarui APK React Native sebelumnya.
