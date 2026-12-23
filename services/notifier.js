/**
 * Pengirim Notifikasi Pagi (Telegram Bot Gratis - Opsional)
 * Mengirim pemberitahuan ke HP Admin saat Cron pukul 07:00 WIB selesai menyiapkan 20 draft berita.
 */

async function sendMorningTelegramAlert({ fetchedCount, dashboardUrl = '', env = process.env }) {
  const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (env.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chatId) return false;

  const linkLine = dashboardUrl ? `\n\n🔗 Buka Dashboard Verifikasi:\n${dashboardUrl}` : '';
  const text =
    `☀️ *Selamat Pagi, Redaksi Narasi Bogor!*\n\n` +
    `Sistem otomatis pukul 07:00 WIB baru saja menyiapkan *${fetchedCount} draft berita baru* lengkap dengan headline hook, foto, dan caption kronologinya.\n\n` +
    `Silakan buka dashboard untuk verifikasi PIN dan menjadwalkannya ke Facebook.${linkLine}`;

  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'Markdown',
      }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

module.exports = {
  sendMorningTelegramAlert,
};
