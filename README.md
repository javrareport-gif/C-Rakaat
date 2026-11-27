# Hitung Rakaat

Aplikasi penghitung rakaat sholat. HTML + CSS + JS, dibungkus jadi APK pakai Capacitor.

Fitur:
- Pilih Subuh (2), Dzuhur (4), Ashar (4), Maghrib (3), Isya (4)
- Hitungan sepenuhnya otomatis dari kamera: HP ditaruh di samping, gerakan dikenali dan rakaat dihitung sendiri
- Bisa pilih kamera depan atau belakang (pilihan diingat)
- Suara: tiap rakaat selesai bunyi "ting" sebanyak nomor rakaatnya (nada makin tinggi), rakaat terakhir ditutup akor
- Alarm: kalau setelah rakaat terakhir terdeteksi ruku lagi, alarm bunyi dan layar memperingatkan. Suara bisa dimatikan
- Pengingat tasyahud awal dan tasyahud akhir
- Kurangi satu, ulangi dari awal
- Hitungan tersimpan, getar saat hitung bertambah, layar tetap menyala

## Mode kamera

Cara kerja: model pose (MediaPipe Pose Landmarker) membaca titik badan (bahu, pinggul, lutut, kaki, kepala)
dari kamera. Dari situ dikenali berdiri, ruku, sujud, dan duduk. Satu rakaat dihitung setiap dua kali sujud.
Semua diproses di HP. Video tidak disimpan dan tidak dikirim ke mana pun.

Posisi HP supaya akurat:
- Taruh HP di samping sajadah, miring ke arah badan dari **samping** (bukan depan atau belakang).
- Jarak sekitar 1,5 sampai 2 meter, seluruh badan dari kepala sampai kaki harus terlihat, termasuk saat sujud.
- Ruangan cukup terang, HP bersandar stabil.
- Preview kecil dengan garis badan muncul di layar untuk membantu mengatur posisi.
- Kalau hitungan meleset, pakai tombol "Kurangi satu" untuk koreksi.

Angka ambang pengenal gerakan ada di bagian `CFG` pada `www/kamera.js`. Itu tebakan awal dan perlu disetel.
Saat mode kamera aktif, ada baris kecil `sudut / pinggul / kepala` di layar untuk membantu menyetel.

Setelah rakaat terakhir selesai, kamera tetap berjaga sekitar 1 menit lalu mati sendiri.

## 1. Coba tampilan di browser

Buka `www/index.html` langsung untuk melihat tampilan. Hitungan butuh mode kamera, jadi ikuti langkah di bawah.

Untuk coba mode kamera di laptop (webcam):
```
npm install
npm run siapkan
npx serve www
```
lalu buka alamat `localhost` yang muncul.

## 2. Jadi APK (pilih salah satu)

### A. Lewat GitHub (paling gampang dari HP, tanpa Android Studio)

1. Buat repo baru di GitHub, upload semua isi folder ini (termasuk folder `.github`).
2. Buka tab **Actions**, pilih **Build APK**, klik **Run workflow**.
3. Tunggu selesai, download `hitung-rakaat-apk` di bagian **Artifacts**.
4. Extract, install `app-debug.apk` di HP, izinkan kamera saat diminta.

Workflow otomatis mengunduh library dan model kamera, dan menambahkan izin kamera ke APK.

### B. Lewat komputer (Node 20, JDK 21, Android SDK)

```
npm install
npm run siapkan
npx cap add android
```
Tambahkan izin kamera di `android/app/src/main/AndroidManifest.xml`, sebelum tag `<application`:
```
<uses-permission android:name="android.permission.CAMERA" />
<uses-permission android:name="android.permission.VIBRATE" />
```
lalu:
```
npx cap sync android
cd android
./gradlew assembleDebug
```
APK ada di `android/app/build/outputs/apk/debug/app-debug.apk`.

Setelah ubah file di `www/`, jalankan lagi `npx cap sync android` lalu build ulang.

## Struktur

```
www/index.html       halaman
www/style.css        tampilan (warna ikut waktu sholat)
www/app.js           logika hitung manual
www/kamera.js        deteksi gerakan dan hitung otomatis
www/suara.js         bunyi rakaat dan alarm (Web Audio, tanpa file suara)
scripts/siapkan.js   salin library + unduh model kamera
capacitor.config.json   nama dan id aplikasi
```
