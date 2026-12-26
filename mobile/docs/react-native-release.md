## jcode-mobile v0.3.6

- Composer punya tombol model yang membaca katalog jcode dan menerapkan
  pilihan lewat API sesi. Model aktif tampil di header.
- Plan dan Execute punya ikon, indikator pilihan aktif, dan penjelasan mode.
- Ketik `/` untuk membuka aksi lokal dan perintah runtime yang diekspos
  bridge, lalu kirim untuk menjalankannya. Perintah runtime yang dapat
  mengubah pengaturan atau menjalankan pekerjaan meminta konfirmasi.
- Ketik `@` untuk menyisipkan path file dari sesi aktif atau link repo
  GitHub yang ditetapkan di Pengaturan.
- Pengaturan dibagi menurut fungsi. Artifacts punya daftar dan tampilan
  detail yang menyertakan sesi asal.

Dukungan model, pencarian file, dan perintah runtime mengikuti API bridge.
Perintah khusus terminal dan integrasi akun GitHub tidak tersedia lewat
menu mobile. APK Android dibangun lewat GitHub Actions.
