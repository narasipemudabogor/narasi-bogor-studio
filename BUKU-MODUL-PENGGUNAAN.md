# Buku Modul Penggunaan Website – Narasi Pemuda Bogor Studio

Panduan operasional resmi pembuatan konten berita visual, penulisan headline hangat bergaya Gen-Z skala Nasional, pencarian foto otomatis, serta verifikasi dan penjadwalan postingan ke Facebook **Narasi Pemuda Bogor**.

> **Tip:** Versi visual interaktif (siap cetak ke PDF) tersedia langsung di aplikasi melalui tombol **`📖 Modul`** di pojok kanan atas website atau buka `http://localhost:3000/modul-panduan.html`.

---

## Bab 1. Pengenalan Sistem & Standar Headline Gen-Z

- **Tampilan Kerja Putih Bersih (*White Clean UI*):** Area kerja website menggunakan warna terang bersih agar nyaman dipakai redaksi berjam-jam, sedangkan **desain gambar postingan tetap berwarna Biru Navy (`#001F3E`) & Biru Muda (`#38BDF8`)** sesuai identitas resmi Narasi Pemuda Bogor.
- **Cakupan Berita Nasional:** Penarik berita otomatis mencakup berita aktual skala **Nasional Indonesia** (isu publik, generasi muda, kampus, teknologi, timnas/olahraga, ekonomi warga, kesehatan, hingga cerita unik daerah termasuk Bogor).
- **Gaya Headline Hangat, Humanis & Interaktif (Anti-Humas):**
  Sistem otomatis mengubah judul berita asal agar **tidak copas** dan tidak kaku:
  - `BUKAN SEKADAR BATU, INI *IKON UNIK* DESA CIARUTEUN!`
  - `PARUNG PANJANG BAKAL PUNYA *RUMAH SAKIT DAERAH* SENDIRI?`
  - `BANJIR SURUT, PUSKESMAS CITEUREUP *GELAR PENGOBATAN GRATIS* UNTUK WARGA TERDAMPAK`
  - `DARI PAKANSARI, *CALON BINTANG SEPAKBOLA* INDONESIA BERSIAP MENDUNIA!`

---

## Bab 2. Cara Menjalankan Aplikasi

1. Masuk ke folder `frame-narasi-pemuda-bogor`.
2. Klik dua kali **`jalankan-localhost.bat`** (atau jalankan `npm start` di terminal).
3. Buka `http://localhost:3000` di browser Chrome atau Edge.

---

## Bab 3. Penggunaan Tab Studio Manual

1. **Tulis atau Ubah Headline ke Gaya Gen-Z:**
   - Ketik/tempel judul berita di kotak **2. Headline**, lalu klik **`✦ Ubah ke Gaya Gen-Z`** bila ingin AI mengubah judul formal menjadi headline huruf kapital yang hangat & interaktif.
   - Apit kata kunci penting dengan tanda bintang `*kata penting*` untuk sorotan biru muda.
2. **Pasang atau Cari Foto Otomatis:**
   - Klik **`🔍 Cari Foto Sesuai Headline`** agar sistem mencarikan foto nyata yang relevan secara otomatis, atau unggah / **`Ctrl + V`** foto dari WhatsApp.
   - Geser (*drag*) foto langsung di kanvas pratinjau untuk mengatur posisi, dan *scroll* mouse untuk *zoom*.
3. **Salin Caption SEO & Unduh PNG:**
   - Model AI otomatis menulis caption Facebook humanis begitu headline terisi. Klik **`Salin Caption`** dan **`Unduh Gambar (PNG)`**.

---

## Bab 4. Otomasi Pukul 07:00 WIB & Verifikasi User

1. **Update Otomatis Pagi & Tarik Manual:**
   - Setiap pukul **07:00 WIB** sistem menarik hingga **20 berita nasional terbaru**, mengubah seluruh headline ke gaya Gen-Z, mencarikan foto otomatis yang sesuai untuk tiap berita, dan membagi jadwal tayang *Prime Time* (`07:30 – 21:30 WIB`).
   - Kapan pun dibutuhkan, pilih cakupan berita (*Nasional* atau *Lokal Bogor & Jabar*) lalu klik **`🔄 Tarik Berita Nasional & Cari Foto Otomatis`**.
2. **Kontrol Verifikasi PIN Admin:**
   - Masukkan PIN Admin (default awal: **`1234`**, segera ubah di menu `⚙ Jadwal & FB`).
   - Tanpa persetujuan PIN Anda, tidak ada berita yang bisa terunggah ke Facebook.
3. **Pemeriksaan & Persetujuan:**
   - Klik kartu berita di daftar **Menunggu** → cek **`Cek Artikel Asli ↗`** → pilih variasi foto di deretan thumbnail atau klik **`🔍 Cari Ulang Foto`** → klik **`✓ Setujui & Jadwalkan`** (atau **`✓ Verifikasi & Jadwalkan Semua`** untuk menjadwalkan seluruh draft sekaligus).

---

## Bab 5. Pengaturan Model AI & Koneksi Facebook

- **Tombol `✦ AI`:** Pilih **Otomatis**, **Google Gemini (`gemini-2.5-flash`)** dengan API Key gratis dari Google AI Studio, **Groq / OpenAI**, atau **Ollama Lokal**.
- **Tombol `⚙ Jadwal & FB`:**
  - Atur jam tarik otomatis (`07:00`), kuota berita harian (`1–25`), dan ganti PIN Admin.
  - Isi **`FB_PAGE_ID`** dan **`FB_PAGE_ACCESS_TOKEN`** (izin `pages_manage_posts` dari Meta for Developers) untuk mengaktifkan penjadwalan langsung ke server resmi Facebook Narasi Pemuda Bogor. Bila dikosongkan, sistem berjalan aman dalam **Mode Simulasi Lokal** dan menyimpan hasil PNG di `data/scheduled-posts/`.
