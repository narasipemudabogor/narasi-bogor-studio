/**
 * Penarik & Penyaring Berita Ringan Relatable Usia 15–40 Tahun (Pelajar, Gen-Z & Pekerja Muda)
 * + Filter Topik: Mengutamakan edukasi/sekolah/kampus, karier/biaya hidup, teknologi/AI/gadget,
 *   gaya hidup, olahraga populer, & kebijakan publik unik yang memancing diskusi!
 * + Headline Hook Conversational (TIDAK CAPSLOCK SEMUA, memancing berpikir & berkomentar!)
 * + Ekstraksi Kronologi Artikel & Foto Media Massa / Google Images
 */
const Persona = require('../templates/ai-persona.js');
const Extractor = require('./article-extractor.js');
const PhotoFinder = require('./photo-finder.js');

// Feed RSS yang kaya topik ringan, teknologi, gaya hidup, edukasi, olahraga, & isu publik relatable (15-40 thn)
const YOUTH_RELATABLE_FEEDS = {
  all: [
    { source: 'CNN Teknologi & Gadget', url: 'https://www.cnnindonesia.com/teknologi/rss' },
    { source: 'CNN Gaya Hidup', url: 'https://www.cnnindonesia.com/gaya-hidup/rss' },
    { source: 'CNN Olahraga', url: 'https://www.cnnindonesia.com/olahraga/rss' },
    { source: 'CNN Nasional', url: 'https://www.cnnindonesia.com/nasional/rss' },
    { source: 'CNN Ekonomi', url: 'https://www.cnnindonesia.com/ekonomi/rss' },
    { source: 'CNBC Tech & Tren', url: 'https://www.cnbcindonesia.com/tech/rss' },
    { source: 'CNBC Lifestyle', url: 'https://www.cnbcindonesia.com/lifestyle/rss' },
    { source: 'ANTARA Humaniora & Edukasi', url: 'https://www.antaranews.com/rss/humaniora.xml' },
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

// Kata kunci topik yang SANGAT RELATABLE untuk usia 15–40 tahun (pelajar, mahasiswa, pekerja muda, keluarga muda)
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

// Filter pembuang berita birokrasi kaku, seremoni pejabat, korporasi saham berat, atau kriminalitas sadis
const BORING_OR_HEAVY_BLACKLIST = /\b(ihsg|obligasi|dividen|emiten|rups|kupon sukuk|paripurna dprd|lkpj|mou sinergitas|apel gelar pasukan|kunjungan kerja komisi|rapat koordinasi teknis|serah terima jabatan|sertijab|pembunuhan sadis|mutilasi|pemerkosaan|pencabulan|jenazah membusuk)\b/i;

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

// Hitung skor seberapa cocok & memancing diskusi berita ini untuk usia 15–40 tahun
function scoreYouthRelatability(item) {
  const text = `${item.rawTitle} ${item.rssDesc}`.toLowerCase();
  let score = 0;

  for (const kw of YOUTH_BOOST_KEYWORDS) {
    if (text.includes(kw)) score += 3;
  }
  // Berita yang memuat angka rupiah/persen/tarif/kuota biasanya sangat memancing perbandingan & komentar
  if (/\b(rp\s?\d|\d+\s?(ribu|juta|miliar|persen|%)|jam\s?\d)/i.test(text)) score += 4;
  // Berita yang punya unsur perdebatan / aturan baru / respons publik
  if (/\b(wacana|usul|aturan|syarat|protes|viral|ramai|debat|bantah|hoaks|klaim|larang|wajib)\b/i.test(text)) {
    score += 4;
  }
  // Kanal teknologi, gaya hidup, humaniora/edukasi, olahraga otomatis relevan dengan usia 15-40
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

// Pastikan headline TIDAK CAPSLOCK SEMUA: jika AI terlanjur mengirim ALL CAPS, ubah ke Title Case cerdas!
const ALLOWED_ACRONYMS = new Set([
  'RI', 'RP', 'BPS', 'DPD', 'DPR', 'KPK', 'KPU', 'UMR', 'UMP', 'UKT', 'KRL', 'MRT', 'LRT',
  'BBM', 'BPJS', 'UMKM', 'AI', 'HP', 'PNS', 'ASN', 'CPNS', 'PPPK', 'BSI', 'BRI', 'BCA',
  'TNI', 'POLRI', 'BMKG', 'PSSI', 'FIFA', 'AFC', 'HOAKS', 'WAPRES', 'VIP', ' KTP', 'SIM', 'PTN',
]);
const LOWER_CONNECTORS = new Set(['di', 'ke', 'dari', 'dan', 'atau', 'yang', 'untuk', 'buat', 'sama', 'dengan']);

function normalizeNotAllCaps(headline) {
  const str = String(headline || '').replace(/\s+/g, ' ').trim();
  if (!str) return '';

  // Cek persentase huruf kapital
  const letters = str.replace(/[^A-Za-z]/g, '');
  const upperCount = str.replace(/[^A-Z]/g, '').length;
  const isAllCaps = letters.length > 8 && upperCount / letters.length > 0.78;

  if (!isAllCaps) return str;

  // Konversi dari ALL CAPS ke Title Case natural sambil menjaga singkatan & tanda *...*
  return str
    .split(' ')
    .map((rawWord, idx) => {
      const prefixMatch = /^([*"'(]*)(.*?)([*"'?!.,:;)]*)$/.exec(rawWord);
      if (!prefixMatch) return rawWord;
      const [, pre, core, post] = prefixMatch;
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

  // Utamakan menyorot angka Rupiah / angka unik bila ada (misal *Rp22.000 Sehari*, *3 WAPRES?!*)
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

/**
 * Komposer Headline Hook Gen-Z Anti-Plagiasi (TIDAK CAPSLOCK SEMUA + Pertanyaan Diskusi):
 * Dipakai jika AI sedang sibuk/rate-limit atau jika hasil AI masih terlalu mirip judul sumber.
 */
function buildGenZDebateHookHeadline(rawTitle, paragraphs = [], topicInfo = { category: 'kota' }) {
  const cleanRaw = normalizeNotAllCaps(String(rawTitle || '').replace(/\*/g, '').trim());

  // Bersihkan diksi formal jadi gaya percakapan santai anak muda
  let core = cleanRaw
    .replace(/\bTidak\b/g, 'Gak')
    .replace(/\btidak\b/g, 'gak')
    .replace(/\bAkan\b/g, 'Bakal')
    .replace(/\bakan\b/g, 'bakal')
    .replace(/\bPemerintah\b/gi, 'Pemerintah')
    .replace(/\bMasyarakat\b/gi, 'Warga')
    .replace(/\bWarganet\b/gi, 'Netizen')
    .replace(/\bMengungkapkan\b/gi, 'Bilang')
    .replace(/\bMenilai\b/gi, 'Sebut')
    .replace(/\bDiusulkan\b/gi, 'Mau Dibikin')
    .replace(/\bWacanakan\b/gi, 'Mau Bikin')
    .replace(/\bBerpotensi\b/gi, 'Bisa Bikin');

  // Pilih pertanyaan pemancing komentar yang cocok dengan konteks kalimat
  const low = `${core} ${paragraphs[0] || ''}`.toLowerCase();
  let debateTail = 'Menurut Kamu Gimana?';

  if (/\b(usul|wacana|ide|rencana|aturan|bakal|mau)\b/.test(low)) {
    debateTail = 'Ngide atau Justru Solusi Jenius?';
  } else if (/\b(bantah|hoaks|klaim|beda|debat|kritik|protes|ngamuk)\b/.test(low)) {
    debateTail = 'Siapa yang Benar, Kamu Tim Mana?';
  } else if (/\b(rp\s?\d|harga|gaji|umr|biaya|pajak|tarif|ukt|miskin|dana)\b/.test(low)) {
    debateTail = 'Masuk Akal Gak Buat Kantong Kita?';
  } else if (/\b(sekolah|kampus|pelajar|mahasiswa|guru|kuliah|kerja|loker)\b/.test(low)) {
    debateTail = 'Setuju Gak Kalau Diterapin Sekarang?';
  } else if (/\b(ai|aplikasi|gadget|tiktok|medsos|game|teknologi)\b/.test(low)) {
    debateTail = 'Makin Ngebantu atau Malah Bikin Khawatir?';
  } else if (/\b(juara|menang|timnas|prestasi|rekor)\b/.test(low)) {
    debateTail = 'Optimis Bisa Makin Mendunia Gak Nih?';
  }

  // Ambil inti klaim secara ringkas dan balik strukturnya agar bebas plagiasi
  const parts = core.split(/[,:;–-]/).map((s) => s.trim()).filter((s) => s.length > 6);
  let statement = '';
  if (parts.length >= 2) {
    statement = `${parts[1].replace(/[.!?]+$/, '')}! Soal ${parts[0].replace(/[.!?]+$/, '')}`;
  } else {
    statement = `${core.replace(/[.!?]+$/, '')}?!`;
  }

  const combined = `${statement.replace(/[.!?]+$/, '')}! ${debateTail}`;
  return ensureHighlightStars(normalizeNotAllCaps(combined));
}

function enforceDistinctHeadline(candidateHeadline, rawTitle, paragraphs, topicInfo) {
  if (!candidateHeadline || candidateHeadline.trim().length < 15) {
    return buildGenZDebateHookHeadline(rawTitle, paragraphs, topicInfo);
  }
  const normalized = normalizeNotAllCaps(candidateHeadline);
  const sim = jaccardSimilarity(wordSet(normalized), wordSet(rawTitle));
  const cleanCand = normalized.replace(/\*/g, '').trim().toLowerCase();
  const cleanRaw = String(rawTitle || '').trim().toLowerCase();

  if (sim > 0.52 || cleanCand === cleanRaw || cleanCand.includes(cleanRaw)) {
    return buildGenZDebateHookHeadline(rawTitle, paragraphs, topicInfo);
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
  const tagLine = ['#NarasiPemudaBogor', ...dynamicTags, '#SuaraGenZ', '#DiskusiAnakMuda']
    .slice(0, 5)
    .join(' ');

  return Persona.humanizeText([p1, p2, p3, tagLine].join('\n\n'));
}

async function processSingleNewsCandidate(cand, { callAiJsonFn, pickLocalStockFn }) {
  const topicInfo = classifyTopic(cand.rawTitle);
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

JUDUL ASLI SUMBER (DILARANG COPAS & JANGAN CAPSLOCK SEMUA!):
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
    topicInfo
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

  // Gabungkan semua kandidat, lalu urutkan berdasarkan Skor Kecocokan Usia 15–40 Tahun (Pelajar & Gen-Z)!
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

  const drafts = await mapWithConcurrency(pickedRaw, 4, (cand) =>
    processSingleNewsCandidate(cand, { callAiJsonFn, pickLocalStockFn })
  );

  return drafts;
}

module.exports = {
  fetchLatestNationalNews,
  fetchLatestBogorNews: fetchLatestNationalNews,
  generateDailyScheduleSlots,
  classifyTopic,
  normalizeNotAllCaps,
  buildAntiPlagiarismGenZHeadline: buildGenZDebateHookHeadline,
  buildGenZDebateHookHeadline,
  enforceDistinctHeadline,
  buildChronologicalCaptionFromArticle,
  ensureHighlightStars,
};
