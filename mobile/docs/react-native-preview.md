## v0.3.0-preview.4

- Perbaikan penyimpanan token pairing di Android Keystore.
- Pesan pairing membedakan relay tidak terjangkau, token ditolak, dan API jcode gagal terhubung.
- Header lebih ringkas, logo jcode di chat, saran prompt dekat composer, dan tombol kirim berbentuk ikon.

Preview Android jcode-mobile dengan React Native dan TypeScript. UI chat mengadaptasi pola shadcn AI Elements.

- Buka langsung ke Chat. Kolom prompt berada di bawah, dengan satu tombol Kirim/Stop.
- Buka sesi relay yang sudah ada dan baca riwayatnya di percakapan.
- Lihat balasan streaming, aktivitas tool, dan permintaan approval perubahan di chat.
- Pilih **Coba demo** untuk mencoba satu giliran dan approval secara lokal.
- Pilih **Koneksi** untuk pairing ke relay jcode di jaringan privat.

APK dibangun oleh GitHub Actions dengan Gradle. Preview memakai kunci debug dan ID aplikasi terpisah, jadi bisa dipasang berdampingan dengan jcode-mobile versi Compose. Pairing preview disimpan sendiri.
