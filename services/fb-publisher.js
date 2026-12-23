/**
 * Konektor Produksi Meta Facebook Pages Graph API (v21.0)
 * Fitur Lengkap Tahap 2:
 * 1. Penjadwalan Otomatis Resmi Meta (published=false + scheduled_publish_time)
 * 2. Upload Langsung (published=true) + Opsional Komentar Pertama Otomatis
 * 3. Uji Koneksi Live Halaman Facebook (Cek Nama Page & Validitas Token)
 * 4. Generator Never-Expiring Page Access Token (menukar User Token 1 jam menjadi Token Halaman Permanen!)
 */

const GRAPH_BASE = 'https://graph.facebook.com/v21.0';

async function verifyFacebookPageConnection({ fbPageId, fbPageAccessToken }) {
  const pageId = String(fbPageId || '').trim();
  const token = String(fbPageAccessToken || '').trim();
  if (!pageId || !token) {
    throw new Error('Facebook Page ID dan Page Access Token wajib diisi terlebih dahulu.');
  }

  const url = `${GRAPH_BASE}/${encodeURIComponent(pageId)}?fields=id,name,followers_count,fan_count&access_token=${encodeURIComponent(token)}`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(15000) });
  const data = await resp.json().catch(() => ({}));

  if (!resp.ok || data.error) {
    throw new Error(data?.error?.message || `Gagal terhubung ke Facebook Graph API (HTTP ${resp.status})`);
  }

  return {
    ok: true,
    pageId: data.id,
    pageName: data.name || 'Facebook Page',
    followers: data.followers_count ?? data.fan_count ?? null,
  };
}

/**
 * Menukar Short-Lived User Access Token (dari Meta Graph API Explorer)
 * menjadi NEVER-EXPIRING (Permanen) Facebook Page Access Token!
 */
async function exchangeForPermanentPageToken({ appId, appSecret, shortUserToken, targetPageId = '' }) {
  if (!appId || !appSecret || !shortUserToken) {
    throw new Error('App ID, App Secret, dan User Access Token dari Graph API Explorer wajib diisi.');
  }

  // Langkah 1: Tukar menjadi Long-Lived User Token (60 hari)
  const exUrl =
    `${GRAPH_BASE}/oauth/access_token` +
    `?grant_type=fb_exchange_token` +
    `&client_id=${encodeURIComponent(appId.trim())}` +
    `&client_secret=${encodeURIComponent(appSecret.trim())}` +
    `&fb_exchange_token=${encodeURIComponent(shortUserToken.trim())}`;

  const exResp = await fetch(exUrl, { signal: AbortSignal.timeout(15000) });
  const exData = await exResp.json().catch(() => ({}));
  if (!exResp.ok || exData.error || !exData.access_token) {
    throw new Error(exData?.error?.message || 'Gagal menukar Long-Lived User Token.');
  }

  // Langkah 2: Ambil daftar Halaman yang dikelola -> Token Halaman dari sini bersifat PERMANEN!
  const pagesUrl = `${GRAPH_BASE}/me/accounts?fields=id,name,access_token,tasks&access_token=${encodeURIComponent(exData.access_token)}`;
  const pagesResp = await fetch(pagesUrl, { signal: AbortSignal.timeout(15000) });
  const pagesData = await pagesResp.json().catch(() => ({}));
  if (!pagesResp.ok || pagesData.error) {
    throw new Error(pagesData?.error?.message || 'Gagal membaca daftar Halaman Facebook Anda.');
  }

  const pages = Array.isArray(pagesData.data) ? pagesData.data : [];
  if (!pages.length) {
    throw new Error(
      'Tidak ada Halaman Facebook yang ditemukan. Pastikan saat membuat token di Graph API Explorer Anda sudah mencentang izin pages_show_list, pages_manage_posts, dan pages_read_engagement serta memilih Halaman Narasi Pemuda Bogor.'
    );
  }

  const chosen =
    (targetPageId && pages.find((p) => p.id === String(targetPageId).trim())) ||
    pages.find((p) => /narasi/i.test(p.name)) ||
    pages[0];

  return {
    pageId: chosen.id,
    pageName: chosen.name,
    permanentPageToken: chosen.access_token,
    allPages: pages.map((p) => ({ id: p.id, name: p.name })),
  };
}

async function publishOrScheduleToFacebook({
  pngBuffer,
  publicPngUrl = null,
  caption,
  scheduledForIso,
  publishNow = false,
  fbPageId,
  fbPageAccessToken,
  firstComment = '',
}) {
  if (!fbPageId || !fbPageAccessToken) {
    return {
      simulated: true,
      mode: publishNow ? 'published_local' : 'scheduled_local',
      fbPostId: `SIM-${Date.now().toString().slice(-6)}`,
      effectiveScheduleIso: publishNow ? new Date().toISOString() : scheduledForIso,
      message:
        'Tersimpan di jadwal simulasi. Isi FB_PAGE_ID & FB_PAGE_ACCESS_TOKEN di menu Pengaturan / Environment Netlify untuk mengirim langsung ke Facebook.',
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  let targetSec = scheduledForIso ? Math.floor(new Date(scheduledForIso).getTime() / 1000) : nowSec;

  // Aturan resmi Meta: scheduled_publish_time wajib antara 10 menit s.d. 30 hari ke depan
  const isScheduled = !publishNow;
  if (isScheduled) {
    if (targetSec < nowSec + 660) {
      targetSec = nowSec + 660;
    }
    const maxSec = nowSec + 29 * 24 * 3600;
    if (targetSec > maxSec) targetSec = maxSec;
  }

  const form = new FormData();
  if (pngBuffer) {
    const blob = new Blob([pngBuffer], { type: 'image/png' });
    form.append('source', blob, 'narasi-bogor-post.png');
  } else if (publicPngUrl) {
    form.append('url', publicPngUrl);
  } else {
    throw new Error('Tidak ada gambar PNG untuk diunggah ke Facebook.');
  }

  form.append('caption', caption || '');
  form.append('access_token', fbPageAccessToken);

  if (isScheduled) {
    form.append('published', 'false');
    form.append('scheduled_publish_time', String(targetSec));
  } else {
    form.append('published', 'true');
  }

  const endpoint = `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/photos`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(25000),
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data.error) {
    const errMsg = data?.error?.message || `Facebook Graph API HTTP ${resp.status}`;
    throw new Error(errMsg);
  }

  const createdPostId = data.post_id || data.id;

  // Jika tayang langsung & ada komentar pertama (misal link website / ajakan follow), kirim otomatis!
  if (!isScheduled && firstComment && createdPostId) {
    fetch(`${GRAPH_BASE}/${encodeURIComponent(createdPostId)}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: firstComment,
        access_token: fbPageAccessToken,
      }),
    }).catch(() => {});
  }

  return {
    simulated: false,
    mode: isScheduled ? 'scheduled_fb' : 'published_fb',
    fbPostId: createdPostId || 'FB-OK',
    effectiveScheduleIso: isScheduled
      ? new Date(targetSec * 1000).toISOString()
      : new Date().toISOString(),
    message: isScheduled
      ? `Berhasil dijadwalkan di server resmi Facebook (ID: ${createdPostId})!`
      : `Berhasil tayang langsung di Halaman Facebook (ID: ${createdPostId})!`,
  };
}

module.exports = {
  verifyFacebookPageConnection,
  exchangeForPermanentPageToken,
  publishOrScheduleToFacebook,
};
