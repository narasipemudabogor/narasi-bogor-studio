/**
 * Netlify Scheduled Function: Berjalan Otomatis Setiap Jam 07:00 Pagi WIB (00:00 UTC)
 * Menarik berita terbaru yang relatable untuk usia 15–40 tahun, menyusun hook headline + foto + caption kronologi,
 * menyimpannya ke Supabase dengan status "pending_review" (Menunggu Verifikasi Anda), dan mengirim notifikasi Telegram.
 */
const Runtime = require('../../services/cloud-runtime.js');
const CloudStore = require('../../services/cloud-store.js');

exports.handler = async () => {
  const cfg = Runtime.getRuntimeConfig();
  if (!CloudStore.isSupabaseConfigured(cfg)) {
    console.warn('[Morning Cron 07:00 WIB] SUPABASE_URL belum diatur di Netlify Environment Variables.');
    return { statusCode: 200, body: 'Skipped: Supabase belum dikonfigurasi' };
  }

  try {
    const todayWib = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    const res = await Runtime.executeNewsFetchAndStore({
      count: Number(cfg.DAILY_TARGET) || 20,
      scope: 'all',
      markAutoDate: todayWib,
      cfg,
    });
    console.log(`[Morning Cron 07:00 WIB] Berhasil menyiapkan ${res.fetchedCount} draft berita ke Supabase.`);
    return {
      statusCode: 200,
      body: JSON.stringify({ ok: true, fetchedCount: res.fetchedCount, date: todayWib }),
    };
  } catch (err) {
    console.error('[Morning Cron Error]', err.message);
    return { statusCode: 500, body: err.message };
  }
};
