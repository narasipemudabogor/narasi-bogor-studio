/**
 * Mesin Berita Ringan & Relatable Media Pelajar / Gen-Z (Usia 15–40 Tahun)
 * File baru bebas konflik tab editor:
 * - Memastikan headline TIDAK PERNAH CAPSLOCK SEMUA (Title Case percakapan + Hook pertanyaan debat)
 * - Menyaring topik ringan & relatable untuk usia 15–40 tahun
 * - Mengekstrak kronologi isi artikel asli & foto media massa / Google Images
 */
const Persona = require('../templates/ai-persona.js');
const Extractor = require('./article-extractor.js');
const PhotoFinder = require('./photo-finder.js');

const YOUTH_RELATABLE_FEEDS = {
  all: [
    { source: 'CNN Teknologi', url: 'https://www.cnnindonesia.com/teknologi/rss' },
    { source: 'CNN Gaya Hidup', url: 'https://www.cnnindonesia.com/gaya-hidup/rss' },
    { source: 'CNN Olahraga', url: 'https://www.cnnindonesia.com/olahraga/rss' },
    { source: 'CNN Nasional', url: 'https://www.cnnindonesia.com/nasional/rss' },
    { source: 'CNN Ekonomi', url: 'https://www.cnnindonesia.com/ekonomi/rss' },
    { source: 'CNBC Tech', url: 'https://www.cnbcindonesia.com/tech/rss' },
    { source: 'CNBC Lifestyle', url: 'https://www.cnbcindonesia.com/lifestyle/rss' },
    { source: 'ANTARA Humaniora', url: 'https://www.antaranews.com/rss/humaniora.xml' },
    { source: 'ANTARA Tekno', url: 'https://www.antaranews.com/rss/tekno.xml' },
    { source: 'Suara.com', url: 'https://www.suara.com/rss/news' },
    { source: 'Tempo Nasional', url: 'https://rss.tempo.co/nasional' },
  ],
  bogor: [
    { source: 'ANTARA Jabar', url: 'https://jabar.antaranews.com/rss/terkini.xml' },
    { source: 'Bogor Daily', url: 'https://bogordaily.net/feed/' },
    { source: 'Bogor24Update', url: 'https://bogor24update.id/feed/' },
    { source: 'CNN Gaya Hidup', url: 'https://www.cnnindonesia.com/gaya-hidup/rss' },
    { source: 'CNN Teknologi', url: 'https://www.cnnindonesia.com/teknologi/rss' },
  ],
};

const YOUTH_BOOST_KEYWORDS = [
  'pelajar', 'siswa', 'sekolah', 'mahasiswa', 'kampus', 'kuliah', 'ukt', 'beasiswa', 'guru', 'dosen',
  'gen z', 'anak muda', 'remaja', 'milenial', 'kerja', 'loker', 'lowongan', 'hrd', 'gaji', 'umr', 'ump',
  'phk', 'magang', 'freelance', 'wfh', 'kantor', 'kos', 'kontrakan', 'rumah', 'kpr', 'kelas menengah',
  'harga', 'murah', 'mahal', 'miskin', 'bps', 'pajak', 'diskon', 'gratis', 'subsidi', 'tarif', 'tiket',
  'ai', 'chatgpt', 'aplikasi', 'iphone', 'android', 'hp', 'gadget', 'game', 'tiktok', 'instagram',
  'media sosial', 'viral', 'netizen', 'warganet', 'hoaks', 'aturan', 'usul', 'wacana', 'kontroversi',
  'timnas', 'sepak bola', 'konser', 'film', 'musik', 'kopi', 'kuliner', 'mental', 'burnout', 'libur',
  'kereta', 'krl', 'mrt', 'ojol', 'nikah', 'anak', 'emak-emak', 'warga', 'unik', 'rekor',
];

const BORING_OR_HEAVY_BLACKLIST =
  /\b(ihsg|obligasi|dividen|emiten|rups|kupon sukuk|paripurna dprd|lkpj|mou sinergitas|apel gelar pasukan|kunjungan kerja komisi|rapat koordinasi teknis|serah terima jabatan|sertijab|pembunuhan sadis|mutilasi|pemerkosaan|pencabulan|jenazah membusuk)\b/i;

function extractTag(xmlBlock, tagName) {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = re.exec(xmlBlock);
  return m ? Extractor.decodeHtml(m[1]) : '';
}

function extractRssImage(xmlBlock) {
  const patterns = [
    /<media:content[^>]+url=["'](https?:\/\/[^"']+)["']/i,
    /<enclosure[^>]+url=["'](https?:\/\/[^"']+)["']/i,
    /<media:thumbnail[^>]+url=["'](https?:\/\/[^"']+)["']/i,
    /<img[^>]+src=["'](https?:\/\/[^"']+\.(?:jpg|jpeg|png|webp)(?:\?[^"']*)?)["']/i,
  ];
  for (const re of patterns) {
    const m = re.exec(xmlBlock);
    if (m && m[1]) return Extractor.upgradeMediaImageResolution(m[1]);
  }
  return '';
}

function parseDirectRssItems(xmlText, defaultSource) {
  const items = [];
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRegex.exec(xmlText)) !== null) {
    const block = match[1];
    let rawTitle = extractTag(block, 'title');
    let link = extractTag(block, 'link');
    if (!link) {
      const guid = extractTag(block, 'guid');
      if (/^https?:\/\//i.test(guid)) link = guid;
    }
    const pubDate = extractTag(block, 'pubDate');
    const rawDescHtml = extractTag(block, 'content:encoded') || extractTag(block, 'description');
    const rssDesc = Extractor.cleanParagraphText(rawDescHtml);
    const rssImage = extractRssImage(block) || extractRssImage(rawDescHtml);

    rawTitle = rawTitle
      .replace(/^(?:\[[^\]]+\]|breaking news|berita terkini|video|foto|infografis|update|populer)\s*[:\-–]\s*/i, '')
      .trim();

    if (!rawTitle || rawTitle.length < 20 || !link) continue;
    if (BORING_OR_HEAVY_BLACKLIST.test(`${rawTitle} ${rssDesc}`)) continue;

    items.push({
      rawTitle,
      link,
      rssImage,
      rssDesc,
      sourceName: defaultSource || 'Media Nasional',
      trusted: true,
      publishedAt:
        pubDate && !Number.isNaN(Date.parse(pubDate))
          ? new Date(pubDate).toISOString()
          : new Date().toISOString(),
    });
  }
  return items;
}

function scoreYouthRelatability(item) {
  const text = `${item.rawTitle} ${item.rssDesc}`.toLowerCase();
  let score = 0;
  for (const kw of YOUTH_BOOST_KEYWORDS) {
    if (text.includes(kw)) score += 3;
  }
  if (/\b(rp\s?\d|\d+\s?(ribu|juta|miliar|persen|%)|jam\s?\d)/i.test(text)) score += 4;
  if (/\b(wacana|usul|aturan|syarat|protes|viral|ramai|debat|bantah|hoaks|klaim|larang|wajib)\b/i.test(text)) {
    score += 4;
  }
  if (/teknologi|gaya hidup|lifestyle|tech|humaniora|olahraga/i.test(item.sourceName)) {
    score += 3;
  }
  return score;
}

function wordSet(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .replace(/\*/g, '')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 3)
  );
}

function jaccardSimilarity(aSet, bSet) {
  if (!aSet.size || !bSet.size) return 0;
  let inter = 0;
  for (const w of aSet) {
    if (bSet.has(w)) inter++;
  }
  return inter / (aSet.size + bSet.size - inter);
}

function classifyTopic(text) {
  const low = String(text || '').toLowerCase();
  if (/\b(pelajar|siswa|sekolah|mahasiswa|kampus|kuliah|beasiswa|ukt|guru|dosen|pendidikan)\b/.test(low)) {
    return { category: 'pemuda', label: 'Sekolah & Kampus' };
  }
  if (/\b(ai|aplikasi|gadget|hp|iphone|android|game|teknologi|tiktok|instagram|medsos|internet)\b/.test(low)) {
    return { category: 'pemuda', label: 'Tekno & Medsos' };
  }
  if (/\b(kerja|loker|gaji|umr|hrd|karier|harga|miskin|bps|pajak|biaya|kos|rumah|ekonomi|dana)\b/.test(low)) {
    return { category: 'ekonomi', label: 'Karier & Biaya Hidup' };
  }
  if (/\b(timnas|sepak bola|sepakbola|atlet|juara|stadion|liga|badminton|olahraga)\b/.test(low)) {
    return { category: 'pemuda', label: 'Olahraga & Timnas' };
  }
  if (/\b(film|musik|konser|kuliner|kopi|wisata|libur|mental|kesehatan|gaya hidup)\b/.test(low)) {
    return { category: 'kota', label: 'Lifestyle & Tren' };
  }
  return { category: 'kota', label: 'Isu Publik & Viral' };
}

// Singkatan resmi yang boleh tetap huruf besar ketika teks dikonversi dari ALL CAPS ke Title Case
const ALLOWED_ACRONYMS = new Set([
  'RI', 'BPS', 'DPD', 'DPR', 'KPK', 'KPU', 'UMR', 'UMP', 'UKT', 'KRL', 'MRT', 'LRT',
  'BBM', 'BPJS', 'UMKM', 'AI', 'HP', 'PNS', 'ASN', 'CPNS', 'PPPK', 'BSI', 'BRI', 'BCA',
  'TNI', 'POLRI', 'BMKG', 'PSSI', 'FIFA', 'AFC', 'HOAKS', 'WAPRES', 'VIP', 'KTP', 'SIM', 'PTN',
]);
const LOWER_CONNECTORS = new Set(['di', 'ke', 'dari', 'dan', 'atau', 'yang', 'untuk', 'buat', 'sama', 'dengan']);

function normalizeNotAllCaps(headline) {
  const str = String(headline || '').replace(/\s+/g, ' ').trim();
  if (!str) return '';

  const letters = str.replace(/[^A-Za-z]/g, '');
  const upperCount = str.replace(/[^A-Z]/g, '').length;
  // Jika > 55% huruf besar (termasuk sisa judul ALL CAPS lama), ubah paksa ke Title Case natural!
  const tooManyCaps = letters.length > 6 && upperCount / letters.length > 0.55;
  if (!tooManyCaps) return str;

  return str
    .split(' ')
    .map((rawWord, idx) => {
      const prefixMatch = /^([*"'(]*)(.*?)([*"'?!.,:;)]*)$/.exec(rawWord);
      if (!prefixMatch) return rawWord;
      const [, pre, core, post] = prefixMatch;
      if (!core) return rawWord;
      const upperCore = core.toUpperCase();

      if (/^RP\d/i.test(core)) {
        return `${pre}Rp${core.slice(2).toLowerCase()}${post}`;
      }
      if (ALLOWED_ACRONYMS.has(upperCore)) {
        return `${pre}${upperCore}${post}`;
      }
      const lowCore = core.toLowerCase();
      if (idx > 0 && LOWER_CONNECTORS.has(lowCore)) {
        return `${pre}${lowCore}${post}`;
      }
      return `${pre}${lowCore.charAt(0).toUpperCase() + lowCore.slice(1)}${post}`;
    })
    .join(' ');
}

function ensureHighlightStars(headline) {
  const clean = normalizeNotAllCaps(headline);
  if (/\*[^*]+\*/.test(clean)) return clean;

  const numPhrase = /((?:Rp[\d.,]+(?:\s+\w+)?|\d+\s+[A-Za-z!?]+))/.exec(clean);
  if (numPhrase) {
    return clean.replace(numPhrase[1], `*${numPhrase[1]}*`);
  }

  const words = clean.split(' ');
  if (words.length >= 5) {
    for (let s = 1; s <= words.length - 3; s++) {
      if (!/[,:?!.]/.test(words[s]) && !/[,:?!.]/.test(words[s + 1])) {
        return [
          ...words.slice(0, s),
          '*' + words.slice(s, s + 2).join(' ') + '*',
          ...words.slice(s + 2),
        ].join(' ');
      }
    }
  }
  return clean;
}

function buildGenZVariedHookHeadline(rawTitle, paragraphs = [], styleIndex = 0) {
  const cleanRaw = normalizeNotAllCaps(String(rawTitle || '').replace(/\*/g, '').trim());

  const core = cleanRaw
    .replace(/\bTidak\b/g, 'Gak')
    .replace(/\btidak\b/g, 'gak')
    .replace(/\bAkan\b/g, 'Bakal')
    .replace(/\bakan\b/g, 'bakal')
    .replace(/\bMasyarakat\b/gi, 'Warga')
    .replace(/\bWarganet\b/gi, 'Netizen')
    .replace(/\bMengungkapkan\b/gi, 'Ungkap')
    .replace(/\bMenilai\b/gi, 'Sebut')
    .replace(/\bDiusulkan\b/gi, 'Mau Dibikin')
    .replace(/\bWacanakan\b/gi, 'Siapkan Wacana')
    .replace(/\bBerpotensi\b/gi, 'Punya Potensi')
    .replace(/[.!?]+$/, '');

  const parts = core.split(/[,:;–-]/).map((s) => s.trim()).filter((s) => s.length > 6);
  const mode = Math.abs(Number(styleIndex) || 0) % 6;
  let result = '';

  // 5 dari 6 pola TIDAK menggunakan tanda tanya (variatif: pernyataan punchy, kontras, fakta baru, sorotan, dan 1 pertanyaan debat)
  if (mode === 0) {
    result =
      parts.length >= 2
        ? `${parts[1]}, Ternyata Begini Fakta Soal ${parts[0]}`
        : `Jarang Disadari, Ternyata ${core} Jadi Sorotan Ramai Hari Ini`;
  } else if (mode === 1) {
    result =
      parts.length >= 2
        ? `Bukan Hal Sepele, ${parts[0]} Kini Bikin ${parts[1]}`
        : `Ramai Jadi Obrolan Anak Muda, ${core} Bikin Netizen Buka Suara!`;
  } else if (mode === 2) {
    result =
      parts.length >= 2
        ? ` Mendadak Ramai! ${parts[1]} Menyusul Kabar ${parts[0]}`
        : `Bikin Banyak Orang Melirik, Begini Duduk Perkara ${core}`;
  } else if (mode === 3) {
    result =
      parts.length >= 2
        ? `${parts[0]}, Langkah Terbarunya: ${parts[1]}!`
        : `Mulai Jadi Perhatian Publik, ${core} Langsung Tuai Beragam Respons`;
  } else if (mode === 4) {
    result =
      parts.length >= 2
        ? `Fakta di Lapangan: ${parts[1]} Saat ${parts[0]}`
        : `Gak Banyak yang Nyangka, ${core} Ternyata Punya Dampak Besar!`;
  } else {
    // Hanya 1 dari 6 yang memakai pertanyaan debat "?"
    const low = `${core} ${paragraphs[0] || ''}`.toLowerCase();
    const qTail = /\b(usul|wacana|aturan|bakal|mau)\b/.test(low)
      ? 'Ngide atau Justru Solusi?'
      : /\b(rp\s?\d|harga|gaji|biaya|tarif|dana)\b/.test(low)
        ? 'Masuk Akal Gak Menurut Kamu?'
        : 'Kamu Tim Setuju atau Kontra?';
    result = `${parts.length >= 2 ? parts[1] : core}! ${qTail}`;
  }

  return ensureHighlightStars(normalizeNotAllCaps(result.trim()));
}

function enforceDistinctHeadline(candidateHeadline, rawTitle, paragraphs, topicInfo, styleIndex = 0) {
  if (!candidateHeadline || candidateHeadline.trim().length < 15) {
    return buildGenZVariedHookHeadline(rawTitle, paragraphs, styleIndex);
  }
  let normalized = normalizeNotAllCaps(candidateHeadline);

  // Jika jatah styleIndex BUKAN pertanyaan (mode 0..4), tetapi AI masih membandel menaruh "?" di akhir, ubah halus atau pakai sesuai konteks
  if (styleIndex % 6 !== 5 && /\?\s*$/.test(normalized)) {
    // Biarkan hanya jika memang ada tanda tanya kontras di tengah, tapi jika sekadar ", Setuju?" di ujung, variasikan
    normalized = normalized
      .replace(/,\s*(?:kamu\s+)?setuju(?:\s+gak|\s+siapa)?\?$/i, ', Netizen Langsung Terbelah Dua Kubu!')
      .replace(/,\s*menurut\s+(?:kamu|kalian)\s+gimana\?$/i, ', Ramai Jadi Perdebatan Warganet!');
  }

  const sim = jaccardSimilarity(wordSet(normalized), wordSet(rawTitle));
  const cleanCand = normalized.replace(/\*/g, '').trim().toLowerCase();
  const cleanRaw = String(rawTitle || '').trim().toLowerCase();

  if (sim > 0.52 || cleanCand === cleanRaw || cleanCand.includes(cleanRaw)) {
    return buildGenZVariedHookHeadline(rawTitle, paragraphs, styleIndex);
  }
  return ensureHighlightStars(normalized);
}

function paraphraseSentence(sent) {
  return String(sent || '')
    .replace(/\bSementara itu,\s*/gi, 'Di sisi lain, ')
    .replace(/\bSelain itu,\s*/gi, 'Gak cuma itu, ')
    .replace(/\bBerdasarkan informasi yang dihimpun,\s*/gi, 'Dari kronologi yang beredar, ')
    .replace(/\bIa menjelaskan(?: bahwa)?\s*/gi, 'Dijelaskan kalau ')
    .replace(/\bIa mengatakan(?: bahwa)?\s*/gi, 'Disebutkan juga kalau ')
    .replace(/\bMenurutnya,\s*/gi, 'Dalam keterangannya, ')
    .replace(/\bmengungkapkan bahwa\b/gi, 'bilang kalau')
    .replace(/\bmenegaskan bahwa\b/gi, 'menekankan kalau')
    .replace(/\btidak\b/g, 'gak')
    .trim();
}

function buildChronologicalCaptionFromArticle(genzHeadline, rawTitle, paragraphs = [], rssDesc = '') {
  const usable = paragraphs.filter((p) => p && p.length > 45);
  if (!usable.length && rssDesc && rssDesc.length > 40) {
    usable.push(rssDesc);
  }

  let p1, p2, p3;
  if (usable.length >= 3) {
    p1 = paraphraseSentence(usable[0]);
    p2 = paraphraseSentence(usable.slice(1, 3).join(' '));
    const tail = paraphraseSentence(usable[3] || '');
    p3 = tail
      ? `${tail} Kalau dari sudut pandang kamu sendiri, setuju gak atau malah punya pendapat lain? Tulis di kolom komentar ya!`
      : `Kabar ini pun langsung memancing beragam reaksi dari publik. Kalau menurut kamu sendiri gimana, masuk akal gak? Yuk diskusi di komentar!`;
  } else if (usable.length >= 1) {
    p1 = paraphraseSentence(usable[0]);
    p2 = usable[1]
      ? paraphraseSentence(usable[1])
      : `Isu soal ${rawTitle.toLowerCase()} ini lagi ramai memancing perdebatan karena relate banget sama keseharian banyak orang saat ini.`;
    p3 = `Kalau kamu ada di posisi ini, kamu bakal setuju atau justru kontra? Tulis alasan kamu di kolom komentar!`;
  } else {
    p1 = `${rawTitle}. Topik ini lagi ramai jadi bahan obrolan karena menyangkut hal yang dekat dengan keseharian kita.`;
    p2 = `Banyak pandangan berbeda yang muncul soal langkah dan pernyataan terkait hal tersebut di ruang publik.`;
    p3 = `Menurut kamu sendiri gimana, setuju atau gak? Coba tulis pendapatmu di kolom komentar!`;
  }

  const words = Array.from(wordSet(`${rawTitle} ${usable[0] || ''}`)).slice(0, 3);
  const dynamicTags = words
    .map((w) => '#' + w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .filter((t) => t.length >= 5 && t.length <= 22);
  const tagLine = ['#NarasiBogor', ...dynamicTags, '#SuaraGenZ', '#DiskusiAnakMuda']
    .slice(0, 5)
    .join(' ');

  return Persona.humanizeText([p1, p2, p3, tagLine].join('\n\n'));
}

async function processSingleNewsCandidate(cand, itemIndex, { callAiJsonFn, pickLocalStockFn }) {
  const topicInfo = classifyTopic(cand.rawTitle);
  const assignedHook = Persona.pickHookStyle(itemIndex, cand.rawTitle);
  const extracted = await Extractor.extractArticleFromUrl(cand.link);
  const paragraphs = extracted.paragraphs.length
    ? extracted.paragraphs
    : cand.rssDesc
      ? [cand.rssDesc]
      : [];

  const articleSummaryText = paragraphs.slice(0, 5).join('\n');

  let aiResult = null;
  if (typeof callAiJsonFn === 'function') {
    try {
      const prompt = `${Persona.HEADLINE_AND_CAPTION_ITEM_PROMPT}

INSTRUKSI KHUSUS VARIASI HOOK UNTUK BERITA INI:
${assignedHook.instruction}

JUDUL ASLI SUMBER (DILARANG COPAS & DILARANG CAPSLOCK SEMUA!):
"${cand.rawTitle}"

ISI & KRONOLOGI BERITA ASLI:
"${articleSummaryText || cand.rssDesc || cand.rawTitle}"`;

      aiResult = await callAiJsonFn(prompt);
    } catch {}
  }

  const finalHeadline = enforceDistinctHeadline(
    aiResult && aiResult.headline,
    cand.rawTitle,
    paragraphs,
    topicInfo,
    itemIndex
  );

  const finalTopic = (aiResult && aiResult.topic) || topicInfo.label;

  const finalCaption =
    aiResult && typeof aiResult.caption === 'string' && aiResult.caption.trim().length > 130
      ? Persona.humanizeText(aiResult.caption)
      : buildChronologicalCaptionFromArticle(finalHeadline, cand.rawTitle, paragraphs, cand.rssDesc);

  const fallbackStock =
    typeof pickLocalStockFn === 'function' ? pickLocalStockFn(topicInfo.category) : '';

  const photoSearch = await PhotoFinder.findPhotosForNews({
    headline: finalHeadline,
    rawTitle: cand.rawTitle,
    rssImageUrl: cand.rssImage,
    articleOgImageUrl: extracted.ogImage,
    photoQuery: (aiResult && aiResult.photoQuery) || '',
    fallbackLocalUrl: fallbackStock,
  });

  return {
    rawTitle: cand.rawTitle,
    headline: finalHeadline,
    topic: finalTopic,
    stockCategory: topicInfo.category,
    photoUrl: photoSearch.primaryUrl,
    photoCandidates: photoSearch.candidates,
    photoQuery: photoSearch.query,
    caption: finalCaption,
    articleExcerpt: paragraphs.slice(0, 3).join(' '),
    sourceName: cand.sourceName,
    sourceLink: cand.link,
    trusted: true,
    publishedAt: cand.publishedAt,
  };
}

async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function runner() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => runner());
  await Promise.all(workers);
  return results;
}

function generateDailyScheduleSlots(count, baseDate = new Date()) {
  const slots = [];
  const startMin = 7 * 60 + 30;
  const endMin = 21 * 60 + 30;
  const now = new Date();

  const targetDay = new Date(baseDate);
  if (targetDay.toDateString() === now.toDateString() && now.getHours() >= 20 && now.getMinutes() >= 30) {
    targetDay.setDate(targetDay.getDate() + 1);
  }

  const effectiveStart =
    targetDay.toDateString() === now.toDateString()
      ? Math.max(startMin, now.getHours() * 60 + now.getMinutes() + 20)
      : startMin;

  const span = Math.max(60, endMin - effectiveStart);
  const step = count > 1 ? Math.floor(span / (count - 1)) : 0;

  for (let i = 0; i < count; i++) {
    const totalMin = Math.min(endMin + 30, effectiveStart + i * step);
    const d = new Date(targetDay);
    d.setHours(Math.floor(totalMin / 60), totalMin % 60, 0, 0);
    slots.push(d.toISOString());
  }
  return slots;
}

async function fetchLatestNationalNews({
  limit = 20,
  scope = 'all',
  existingItems = [],
  callAiJsonFn = null,
  pickLocalStockFn = null,
} = {}) {
  const feeds = scope === 'bogor' ? YOUTH_RELATABLE_FEEDS.bogor : YOUTH_RELATABLE_FEEDS.all;
  const approvedItems = existingItems.filter((it) => it.status === 'scheduled' || it.status === 'published');
  const existingSets = approvedItems.map((it) => wordSet(it.rawTitle || it.headline));

  const feedLists = await Promise.all(
    feeds.map(async (feed) => {
      try {
        const resp = await fetch(feed.url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0 Safari/537.36',
            Accept: 'application/rss+xml, application/xml, text/xml, */*',
          },
          signal: AbortSignal.timeout(10000),
        });
        if (!resp.ok) return [];
        const xml = await resp.text();
        return parseDirectRssItems(xml, feed.source);
      } catch {
        return [];
      }
    })
  );

  const allCandidates = feedLists.flat().map((item) => ({
    ...item,
    youthScore: scoreYouthRelatability(item),
  }));

  allCandidates.sort((a, b) => {
    if (b.youthScore !== a.youthScore) return b.youthScore - a.youthScore;
    return new Date(b.publishedAt) - new Date(a.publishedAt);
  });

  const pickedRaw = [];
  const acceptedSets = [...existingSets];

  for (const cand of allCandidates) {
    if (pickedRaw.length >= limit) break;
    if (
      scope === 'bogor' &&
      !/\b(bogor|cibinong|puncak|ciawi|pakansari|citeureup|parung|sentul|cileungsi|jabar|jawa barat)\b/i.test(
        `${cand.rawTitle} ${cand.rssDesc}`
      )
    ) {
      continue;
    }

    const wSet = wordSet(cand.rawTitle);
    const isDuplicate = acceptedSets.some((prev) => jaccardSimilarity(wSet, prev) >= 0.50);
    if (isDuplicate) continue;

    acceptedSets.push(wSet);
    pickedRaw.push(cand);
  }

  const drafts = await mapWithConcurrency(pickedRaw, 4, (cand, idx) =>
    processSingleNewsCandidate(cand, idx, { callAiJsonFn, pickLocalStockFn })
  );

  return drafts;
}

module.exports = {
  fetchLatestNationalNews,
  generateDailyScheduleSlots,
  classifyTopic,
  normalizeNotAllCaps,
  buildGenZDebateHookHeadline: buildGenZVariedHookHeadline,
  buildGenZVariedHookHeadline,
  enforceDistinctHeadline,
  buildChronologicalCaptionFromArticle,
  ensureHighlightStars,
};
