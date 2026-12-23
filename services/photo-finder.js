/**
 * Pencari Foto Berita Media Massa & Mesin Pencari Gambar (Google / Bing / Yahoo / OG Media)
 * Memastikan setiap berita memiliki foto nyata beresolusi jelas yang cocok dengan headline & isi beritanya.
 * Semua URL foto eksternal dilewatkan ke /api/photo-proxy agar Canvas PNG bebas blokir CORS.
 */
const Extractor = require('./article-extractor.js');

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const STOP_ID = new Set([
  'bukan', 'sekadar', 'sekedar', 'ini', 'itu', 'dan', 'di', 'ke', 'dari', 'untuk',
  'pada', 'dengan', 'yang', 'akan', 'bakal', 'punya', 'sendiri', 'gelar', 'warga',
  'terdampak', 'calon', 'bersiap', 'mendunia', 'resmi', 'mulai', 'bikin', 'jadi',
  'lebih', 'baru', 'usai', 'saat', 'masih', 'bisa', 'agar', 'karena', 'hingga',
  'tak', 'banyak', 'tahu', 'simak', 'fakta', 'begini', 'kronologi', 'ternyata',
]);

function toProxyUrl(rawUrl) {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return '';
  // Hindari logo placeholder kecil / pixel tracker
  if (/\b(logo|favicon|avatar|sprite|pixel|1x1|blank|placeholder)\b/i.test(rawUrl)) return '';
  const hiRes = Extractor.upgradeMediaImageResolution(rawUrl);
  return `/api/photo-proxy?url=${encodeURIComponent(hiRes)}`;
}

function extractSearchQuery(headline, rawTitle, customQuery = '') {
  if (customQuery && customQuery.trim().length > 4) return customQuery.trim();

  // Kombinasikan subjek faktual dari rawTitle & headline yang telah dibuat
  const source = String(rawTitle || headline || '')
    .replace(/\*/g, '')
    .replace(/[?!.,:;"'()[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = source
    .split(' ')
    .filter((w) => w.length > 2 && !STOP_ID.has(w.toLowerCase()));

  return words.slice(0, 7).join(' ') || 'Berita Indonesia';
}

// 1. Cari foto berita dari Google Images (tbm=isch)
async function searchGoogleImages(query, count = 5) {
  const q = encodeURIComponent(`${query} berita indonesia`);
  const url = `https://www.google.com/search?q=${q}&tbm=isch&hl=id&gl=ID`;
  try {
    const resp = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
      },
      signal: AbortSignal.timeout(7500),
    });
    if (!resp.ok) return [];
    const html = await resp.text();

    const urls = [];
    const seen = new Set();
    // Ekstrak URL gambar resolusi penuh dari blok script AF_initDataCallback Google Images
    const re = /\["(https?:\/\/[^"\s\\]+\.(?:jpg|jpeg|png|webp)(?:\?[^"\s\\]*)?)",\s*(\d+),\s*(\d+)\]/gi;
    let m;
    while ((m = re.exec(html)) !== null && urls.length < count) {
      const u = m[1].replace(/\\u003d/g, '=').replace(/\\u0026/g, '&');
      const h = Number(m[2]);
      const w = Number(m[3]);
      if (/gstatic\.com|google\.com/i.test(u)) continue;
      if (w >= 400 && h >= 250 && !seen.has(u)) {
        seen.add(u);
        const prox = toProxyUrl(u);
        if (prox) urls.push(prox);
      }
    }
    return urls;
  } catch {
    return [];
  }
}

// 2. Cari foto dari Bing Image Search (mendukung murl HD maupun turl HD)
async function searchBingImages(query, count = 5) {
  const q = encodeURIComponent(query);
  const url = `https://www.bing.com/images/search?q=${q}&form=HDRSC2&first=1`;
  try {
    const resp = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
      },
      signal: AbortSignal.timeout(7500),
    });
    if (!resp.ok) return [];
    const html = await resp.text();

    const results = [];
    const seen = new Set();

    // Cek murl (URL foto asli media massa) baik yang di-escape &quot; maupun kutip biasa
    const murlRe = /murl(?:&quot;|"):\s*(?:&quot;|")(https?:\/\/[^"&]+?)(?:&quot;|")/gi;
    let m;
    while ((m = murlRe.exec(html)) !== null && results.length < count) {
      const u = m[1].replace(/&amp;/g, '&');
      if (!seen.has(u)) {
        seen.add(u);
        const prox = toProxyUrl(u);
        if (prox) results.push(prox);
      }
    }

    // Tambah turl resolusi tinggi dari Bing CDN sebagai cadangan cepat
    const turlRe = /turl(?:&quot;|"):\s*(?:&quot;|")(https?:\/\/[^"&]+?)(?:&quot;|")/gi;
    while ((m = turlRe.exec(html)) !== null && results.length < count + 2) {
      let u = m[1].replace(/&amp;/g, '&');
      if (!seen.has(u)) {
        seen.add(u);
        u = u.includes('?') ? `${u}&w=1080&c=7` : u;
        const prox = toProxyUrl(u);
        if (prox) results.push(prox);
      }
    }

    return results.slice(0, count);
  } catch {
    return [];
  }
}

// 3. Cari foto dari Yahoo Images Indonesia
async function searchYahooImages(query, count = 4) {
  const q = encodeURIComponent(query);
  const url = `https://id.images.search.yahoo.com/search/images?p=${q}`;
  try {
    const resp = await fetch(url, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(7500),
    });
    if (!resp.ok) return [];
    const html = await resp.text();
    const results = [];
    const seen = new Set();
    const re = /"iurl"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/gi;
    let m;
    while ((m = re.exec(html)) !== null && results.length < count) {
      const u = m[1].replace(/\\\//g, '/');
      if (!seen.has(u)) {
        seen.add(u);
        const prox = toProxyUrl(u);
        if (prox) results.push(prox);
      }
    }
    return results;
  } catch {
    return [];
  }
}

async function findPhotosForNews({
  headline,
  rawTitle,
  rssImageUrl = '',
  articleOgImageUrl = '',
  photoQuery = '',
  fallbackLocalUrl = '',
}) {
  const candidates = [];
  const addUnique = (proxUrl) => {
    if (proxUrl && !candidates.includes(proxUrl)) candidates.push(proxUrl);
  };

  // Prioritas 1: Foto asli dari halaman artikel media massa (og:image HD) & foto RSS media (<enclosure>/<media:content>)
  if (articleOgImageUrl) addUnique(toProxyUrl(articleOgImageUrl));
  if (rssImageUrl) addUnique(toProxyUrl(rssImageUrl));

  // Prioritas 2: Cari foto tambahan yang relevan dengan headline dari Google Images & Bing Images
  const query = extractSearchQuery(headline, rawTitle, photoQuery);

  const [googleImgs, bingImgs] = await Promise.all([
    searchGoogleImages(query, 4),
    searchBingImages(query, 4),
  ]);
  googleImgs.forEach(addUnique);
  bingImgs.forEach(addUnique);

  if (candidates.length < 2) {
    const yahooImgs = await searchYahooImages(query, 3);
    yahooImgs.forEach(addUnique);
  }

  // Fallback paling akhir hanya jika komputer benar-benar tanpa internet
  if (fallbackLocalUrl) addUnique(fallbackLocalUrl);

  return {
    query,
    primaryUrl: candidates[0] || fallbackLocalUrl || '',
    candidates: candidates.slice(0, 8),
  };
}

module.exports = {
  toProxyUrl,
  extractSearchQuery,
  findPhotosForNews,
};
