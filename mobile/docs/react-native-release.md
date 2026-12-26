## jcode-mobile v0.3.4

- Aplikasi menyambung ulang memakai konfigurasi relay tersimpan saat dibuka
  dan mengulang percobaan secara bertahap selama aplikasi aktif.
- Pemeriksaan koneksi berjalan saat aplikasi aktif dan sesi sedang idle.
  **Putuskan koneksi** mematikan sambung ulang sampai pairing berikutnya.
- **Pengaturan → Cek pembaruan** memeriksa rilis reguler GitHub. Aplikasi
  mengunduh APK yang dipilih dan memeriksa versi, paket, serta sertifikat
  tanda tangan sebelum membuka installer Android.
- Android tetap meminta konfirmasi pemasangan. Izin instalasi dari
  jcode-mobile mungkin diperlukan saat pertama kali memakai fitur ini.

Pembaruan menjaga ID aplikasi dan tanda tangan APK sebelumnya. Pengujian
pairing dengan relay asli dan alur pemasangan di perangkat belum dilakukan.
