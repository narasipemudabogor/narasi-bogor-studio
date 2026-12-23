# Panduan Deploy Cloud Gratis (Tahap 2): Netlify + Supabase + Meta Facebook API

Panduan langkah demi langkah untuk meng-online-kan sistem **Narasi Bogor Newsroom & Auto-Schedule** dengan biaya **Rp 0 (100% Free Tier)** agar berjalan otomatis setiap pukul **07:00 WIB** dan terhubung resmi ke Halaman Facebook Anda.

---

## Langkah 1: Siapkan Database Gratis di Supabase (3 Menit)

1. Buka [https://supabase.com](https://supabase.com) → daftar/masuk → klik **New Project** (pilih paket **Free**).
2. Setelah proyek aktif, buka menu **SQL Editor** di sidebar kiri → klik **New Query**.
3. Buka file [`supabase/schema.sql`](./supabase/schema.sql) di proyek ini, *copy* seluruh isinya, *paste* ke SQL Editor Supabase, lalu klik **Run**.
   *(Perintah ini otomatis membuat tabel `news_queue`, `system_meta`, keamanan RLS, dan bucket penyimpanan gambar `scheduled-posts`).*
4. Buka menu **Project Settings (ikon roda gigi) → API**, lalu salin dua nilai berikut:
   - **Project URL** → simpan sebagai `SUPABASE_URL`
   - **Project API Keys → `service_role` (secret)** → simpan sebagai `SUPABASE_SERVICE_ROLE_KEY`

---

## Langkah 2: Ambil Gemini API Key Gratis (1 Menit)

1. Buka [https://aistudio.google.com/apikey](https://aistudio.google.com/apikey) menggunakan akun Google Anda.
2. Klik **Create API Key** → salin kuncinya (`AIzaSy...`) → simpan sebagai `GEMINI_API_KEY`.

---

## Langkah 3: Ambil Token Permanen Halaman Facebook (5 Menit)

Agar sistem bisa menjadwalkan 20 berita langsung ke server resmi Facebook tanpa kedaluwarsa setiap 1 jam:

1. Buka [https://developers.facebook.com/apps](https://developers.facebook.com/apps) → klik **Create App** → pilih **Other** → pilih tipe **Business**.
2. Di dashboard aplikasi Meta Anda, buka menu **App Settings → Basic**, lalu catat **App ID** dan **App Secret**.
3. Buka [Meta Graph API Explorer](https://developers.facebook.com/tools/explorer/):
   - Pada kolom **Meta App**, pilih aplikasi yang baru Anda buat.
   - Pada **User or Page**, pilih **User Token**.
   - Pada bagian **Permissions**, tambahkan 3 izin berikut:
     - `pages_show_list`
     - `pages_read_engagement`
     - `pages_manage_posts`
   - Klik **Generate Access Token**, lalu centang Halaman Facebook **Narasi Pemuda Bogor** saat popup izin Facebook muncul.
4. Sekarang jalankan aplikasi Anda di localhost (`jalankan-localhost.bat`) → buka tab **Otomasi 07:00** → klik **`⚙ Jadwal & FB`** → klik **`🔑 Ubah Token 1 Jam Jadi Permanen`**:
   - Tempel **App ID**, **App Secret**, dan **User Access Token** singkat tadi, lalu klik **`⚡ Ambil Page ID & Token Permanen Otomatis`**.
   - Sistem akan otomatis menukarnya menjadi **Token Halaman Permanen (*Never-Expiring*)** dan mengisi kolom `FB_PAGE_ID` serta `FB_PAGE_ACCESS_TOKEN`!
   - Klik **`🔌 Uji Koneksi Halaman Facebook`** untuk memastikan statusnya hijau **`✓ Terhubung!`**.

---

## Langkah 4: Hosting Gratis ke GitHub + Netlify (4 Menit)

1. Buat repositori baru (disarankan **Private Repository**) di [https://github.com](https://github.com), lalu unggah seluruh isi folder proyek ini.
   *(File `.gitignore` sudah melindungi file `.env` lokal Anda agar tidak ikut terunggah).*
2. Buka [https://app.netlify.com](https://app.netlify.com) → klik **Add new site → Import an existing project → GitHub** → pilih repositori Anda.
3. Sebelum atau sesudah klik Deploy, masuk ke menu **Site configuration → Environment variables**, lalu tambahkan variabel berikut:

| Nama Variabel | Isi Nilai | Wajib? |
| :--- | :--- | :--- |
| `ADMIN_PIN` | PIN rahasia pilihan Anda (contoh: `849201` — jangan biarkan `1234`!) | **Wajib** |
| `SUPABASE_URL` | Project URL dari Langkah 1 | **Wajib** |
| `SUPABASE_SERVICE_ROLE_KEY` | Kunci `service_role` dari Langkah 1 | **Wajib** |
| `GEMINI_API_KEY` | API Key Gemini dari Langkah 2 | **Wajib** |
| `FB_PAGE_ID` | ID Halaman Facebook dari Langkah 3 | **Wajib untuk Live FB** |
| `FB_PAGE_ACCESS_TOKEN` | Token Permanen Halaman dari Langkah 3 | **Wajib untuk Live FB** |
| `DAILY_TARGET` | `20` (atau jumlah berita harian yang diinginkan, misal `12`) | Opsional |
| `CRON_SECRET` | Kata sandi acak bebas untuk keamanan webhook cron | Opsional |
| `TELEGRAM_BOT_TOKEN` | Token bot dari `@BotFather` jika ingin notifikasi pagi di HP | Opsional |
| `TELEGRAM_CHAT_ID` | Chat ID Telegram Anda | Opsional |

4. Klik **Trigger deploy → Deploy site** di Netlify!

---

## Cara Kerja Harian Setelah Online di Netlify

1. **Pukul 07:00 WIB Setiap Pagi:** Fungsi terjadwal Netlify (`netlify/functions/morning-cron.js`, jadwal `0 0 * * *` UTC = `07:00 WIB`) otomatis menarik berita terbaru, menyusun *hook* headline + foto + kronologi caption menggunakan Gemini AI, dan menyimpannya ke Supabase dalam status **`Menunggu Izin`** (plus mengirim pesan Telegram ke HP Anda bila diatur).
2. **Verifikasi 5 Menit dari HP / Laptop:** Anda membuka alamat `https://nama-web-anda.netlify.app` → buka tab **Otomasi 07:00** → masukkan `ADMIN_PIN` rahasia Anda → cek berita & foto → klik **`✓ Setujui & Jadwalkan`** (atau tolak yang kurang pas).
3. **Tayang Otomatis Seharian:** Begitu disetujui, foto PNG `1080×1350` dan caption langsung masuk ke antrean **Scheduled Posts resmi Meta Facebook** dan tayang otomatis pada jam-jam yang telah dijadwalkan meskipun HP/laptop Anda dimatikan!
