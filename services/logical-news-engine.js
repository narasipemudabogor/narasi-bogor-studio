/**
 * Logical News Engine - Narasi Bogor
 * - Mengutamakan pemahaman logis atas ISI ARTIKEL BERITA (menggunakan LLM AI dengan retry & rate-control).
 * - Bebas 100% dari kalimat tempelan asal-asalan! Jika AI sedang offline/tanpa key, fallback mengambil
 *   inti kalimat fakta dari paragraf lead berita secara gramatikal & masuk akal sesuai kategori peristiwa.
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
  'harga', 'murah', 'mahal', 'miskin', 'bps', 'pajak', 'gratis', 'subsidi', 'tarif', 'tiket',
  'ai', 'chatgpt', 'aplikasi', 'iphone', 'android', 'hp', 'gadget', 'game', 'tiktok', 'instagram',
  'media sosial', 'viral', 'netizen', 'warganet', 'hoaks', 'aturan', 'usul', 'wacana',
  'timnas', 'sepak bola', 'konser', 'film', 'musik', 'kopi', 'kuliner', 'mental', 'burnout', 'libur',
  'kereta', 'krl', 'mrt', 'whoosh', 'ojol', 'warga', 'unik',
];

// Buang berita bursa saham kaku, seremoni birokrasi, kriminal sadis, DAN iklan/advertorial hotel/produk!
const BLACKLIST_PATTERNS =
  /\b(ihsg|obligasi|dividen|emiten|rups|kupon sukuk|paripurna dprd|lkpj|mou sinergitas|apel gelar pasukan|kunjungan kerja komisi|rapat koordinasi teknis|serah terima jabatan|sertijab|pembunuhan sadis|mutilasi|pemerkosaan|pencabulan|paket mulai rp|promo menginap|resort bogor,\s*paket|booking sekarang|diskon spesial akhir tahun)\b/i;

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
    if (BLACKLIST_PATTERNS.test(`${rawTitle} ${rssDesc}`)) continue;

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
  if (/\b(rp\s?\d|\d+\s?(ribu|juta|miliar|persen|%)|jam\s?\d)/i.test(text)) score += 3;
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

// Klasifikasi konteks logis berita (termasuk membedakan musibah/darurat vs hukum vs kebijakan vs lifestyle!)
function classifyNewsNature(text) {
  const low = String(text || '').toLowerCase();
  if (/\b(terbakar|kebakaran|banjir|longsor|gempa|kecelakaan|tewas|luka|padam|gelap gulita|evakuasi|darurat|bencana|pohon tumbang)\b/.test(low)) {
    return { nature: 'incident', category: 'cuaca', label: 'Peristiwa & Warga' };
  }
  if (/\b(divonis|vonis|korupsi|tersangka|ditangkap|penjara|denda|sidang|kpk|kejagung|polisi|hukum)\b/.test(low)) {
    return { nature: 'legal', category: 'kota', label: 'Hukum & Keadilan' };
  }
  if (/\b(pelajar|siswa|sekolah|mahasiswa|kampus|kuliah|beasiswa|ukt|guru|dosen|pendidikan)\b/.test(low)) {
    return { nature: 'youth', category: 'pemuda', label: 'Sekolah & Kampus' };
  }
  if (/\b(ai|aplikasi|gadget|hp|iphone|android|game|teknologi|tiktok|instagram|medsos|internet)\b/.test(low)) {
    return { nature: 'tech', category: 'pemuda', label: 'Tekno & Digital' };
  }
  if (/\b(kerja|loker|gaji|umr|hrd|karier|harga|miskin|bps|pajak|biaya|kos|rumah|ekonomi|dana|tarif|tiket)\b/.test(low)) {
    return { nature: 'economy', category: 'ekonomi', label: 'Karier & Biaya Hidup' };
  }
  if (/\b(timnas|sepak bola|sepakbola|atlet|juara|stadion|liga|badminton|olahraga)\b/.test(low)) {
    return { nature: 'sports', category: 'pemuda', label: 'Olahraga' };
  }
  return { nature: 'public', category: 'kota', label: 'Isu Publik' };
}

const ALLOWED_ACRONYMS = new Set([
  'RI', 'BPS', 'DPD', 'DPR', 'KPK', 'KPU', 'UMR', 'UMP', 'UKT', 'KRL', 'MRT', 'LRT',
  'BBM', 'BPJS', 'UMKM', 'AI', 'HP', 'PNS', 'ASN', 'CPNS', 'PPPK', 'BSI', 'BRI', 'BCA',
  'TNI', 'POLRI', 'BMKG', 'PSSI', 'FIFA', 'AFC', 'HOAKS', 'WAPRES', 'VIP', 'KTP', 'SIM',
  'PTN', 'PLN', 'KCIC', 'RSUD', 'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'SMA', 'SMK', 'SMP', 'SD',
]);
const LOWER_CONNECTORS = new Set(['di', 'ke', 'dari', 'dan', 'atau', 'yang', 'untuk', 'buat', 'sama', 'dengan', 'hingga', 'demi', 'saat', 'pada']);

function toTitleCaseClean(sentence) {
  return String(sentence || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((rawWord, idx) => {
      const m = /^([*"'(]*)(.*?)([*"'?!.,:;)]*)$/.exec(rawWord);
      if (!m) return rawWord;
      const [, pre, core, post] = m;
      if (!core) return rawWord;
      const upper = core.toUpperCase();
      if (/^RP\d/i.test(core)) return `${pre}Rp${core.slice(2)}${post}`;
      if (ALLOWED_ACRONYMS.has(upper)) return `${pre}${upper}${post}`;
      const low = core.toLowerCase();
      if (idx > 0 && LOWER_CONNECTORS.has(low)) return `${pre}${low}${post}`;
      return `${pre}${low.charAt(0).toUpperCase() + low.slice(1)}${post}`;
    })
    .join(' ');
}

function normalizeNotAllCaps(headline) {
  const str = String(headline || '').replace(/\s+/g, ' ').trim();
  if (!str) return '';
  const letters = str.replace(/[^A-Za-z]/g, '');
  const upperCount = str.replace(/[^A-Z]/g, '').length;
  if (letters.length > 6 && upperCount / letters.length > 0.55) {
    return toTitleCaseClean(str);
  }
  return str;
}

function ensureHighlightStars(headline) {
  const clean = normalizeNotAllCaps(headline);
  if (/\*[^*]+\*/.test(clean)) return clean;

  const numPhrase = /((?:Rp[\d.,]+(?:\s+[A-Za-z]+)?|\d+\s+(?:Tahun|Persen|Juta|Miliar|Ribu|Jabatan|Kota|Jam|Hari)))/i.exec(clean);
  if (numPhrase) {
    return clean.replace(numPhrase[1], `*${numPhrase[1]}*`);
  }

  const words = clean.split(' ');
  if (words.length >= 5) {
    const mid = Math.max(1, Math.floor(words.length / 2) - 1);
    for (let s = mid; s >= 1; s--) {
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
 * Fallback Logis Berbasis Makna Peristiwa (100% MENYESUAIKAN ISI BERITA, BUKAN ACAK!):
 * Menganalisis jenis kejadian terlebih dahulu (musibah vs vonis hukum vs lonjakan liburan vs
 * kenaikan biaya vs wacana kebijakan) sehingga hook selalu nyambung dengan akal sehat.
 */
function buildLogicalLeadHeadline(rawTitle, paragraphs = []) {
  const rawClean = String(rawTitle || '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
  const fullContext = `${rawClean} ${paragraphs[0] || ''}`;
  const low = fullContext.toLowerCase();

  let base = rawClean
    .replace(/\bmemprediksi\b/gi, 'Perkirakan')
    .replace(/\bdiprediksi\b/gi, 'Diperkirakan')
    .replace(/\bmengungkapkan\b/gi, 'Ungkap')
    .replace(/\bmenjelaskan\b/gi, 'Jelaskan')
    .replace(/\bwacanakan\b/gi, 'Gulirkan Wacana')
    .replace(/\bdikerahkan\b/gi, 'Disiagakan')
    .replace(/\btidak\b/gi, 'Gak')
    .replace(/[.!?]+$/, '');

  const parts = base.split(/,\s*/).filter((p) => p.length > 6);

  // 1. LOGIKA MUSIBAH / KEBAKARAN / MATI LAMPU / BENCANA (Jangan pernah tanya setuju/kontra!)
  if (/\b(terbakar|kebakaran|padam|gelap gulita|banjir|longsor|gempa|pohon tumbang|kecelakaan|darurat)\b/.test(low)) {
    if (parts.length === 2) {
      // Taruh dampak yang dirasakan warga di depan, diikuti penyebabnya secara logis
      return ensureHighlightStars(
        toTitleCaseClean(`Mendadak ${parts[1]}, Dipicu ${parts[0]}`)
      );
    }
    return ensureHighlightStars(
      toTitleCaseClean(`Bikin Warga Sekitar Panik, ${base}`)
    );
  }

  // 2. LOGIKA VONIS HUKUM / KORUPSI / DENDA (Pancing rasa keadilan pembaca!)
  if (/\b(divonis|vonis|korupsi|tersangka|penjara|denda)\b/.test(low)) {
    const coreLegal =
      parts.length === 2 && parts[0].split(/\s+/).length <= 4
        ? `${parts[1]} di Kasus ${parts[0]}`
        : base;
    return ensureHighlightStars(
      toTitleCaseClean(`${coreLegal}, Hukuman Segitu Udah Setimpal Belum?`)
    );
  }

  // 3. LOGIKA LONJAKAN PENUMPANG / LIBURAN / TRANSPORTASI (Relate sama rencana jalan warga)
  if (/\b(penumpang|whoosh|krl|kereta|bandara|tiket|mudik|libur|nataru|wisatawan)\b/.test(low) && /\b(naik|melonjak|padat|penuh|ramai|persen)\b/.test(low)) {
    return ensureHighlightStars(
      toTitleCaseClean(`${base}, yang Mau Jalan Liburan Siap-siap Antre Lebih Awal`)
    );
  }

  // 4. LOGIKA HARGA / BIAYA HIDUP / GAJI / PAJAK / TARIF (Relate sama dompet harian)
  if (/\b(harga|tarif|pajak|ukt|biaya|sembako|cabai|beras|miskin|bps|gaji|umr)\b/.test(low)) {
    if (/\b(naik|mahal|membengkak|keluh)\b/.test(low)) {
      return ensureHighlightStars(
        toTitleCaseClean(`${base}, Siap-siap Atur Ulang Pengeluaran Bulanan`)
      );
    }
    return ensureHighlightStars(
      toTitleCaseClean(`${base}, Gimana Dampaknya Buat Kantong Harian Kita?`)
    );
  }

  // 5. LOGIKA WACANA KEBIJAKAN / PEMANGKASAN / ATURAN BARU (Pancing pemikiran kritis efektivitasnya)
  if (/\b(pangkas|efisiensi|wacana|usul|aturan|larang|wajibkan|kebijakan|konversi)\b/.test(low)) {
    return ensureHighlightStars(
      toTitleCaseClean(`${base}, Bakal Efektif di Lapangan atau Cuma Ramai di Awal?`)
    );
  }

  // 6. LOGIKA UMUM / PRESTASI / TEKNOLOGI / KISAH UNIK: Ambil fakta paling menarik dari lead berita
  const lead = (paragraphs[0] || '').trim();
  if (lead.length >= 45) {
    let firstSentence = lead.split(/(?<=[.!?])\s+/)[0] || lead;
    firstSentence = firstSentence
      .replace(/,\s*(?:Senin|Selasa|Rabu|Kamis|Jumat|Sabtu|Minggu)\s*\(\d+\/\d+(?:\/\d+)?\)/gi, '')
      .replace(/\s*\(\d+\/\d+(?:\/\d+)?\)/g, '')
      .replace(/[.]+$/, '')
      .trim();
    const clauses = firstSentence.split(/,\s+/).filter(Boolean);
    let compact = firstSentence;
    if (compact.split(/\s+/).length > 15 && clauses.length >= 2) {
      compact = clauses[0].split(/\s+/).length >= 7 ? clauses[0] : `${clauses[0]}, ${clauses[1]}`;
    }
    const words = compact.split(/\s+/);
    if (words.length >= 6 && words.length <= 16) {
      const candidate = toTitleCaseClean(compact);
      if (jaccardSimilarity(wordSet(candidate), wordSet(rawTitle)) < 0.65) {
        return ensureHighlightStars(candidate);
      }
    }
  }

  if (parts.length === 2 && parts[0].split(/\s+/).length >= 4 && parts[1].split(/\s+/).length >= 3) {
    base = `${parts[1]}, ${parts[0]}`;
  }
  return ensureHighlightStars(toTitleCaseClean(base));
}

// Validasi hasil AI: tolak jika kosong, jika terpotong aneh, atau jika masih copas judul asal
function validateOrFallbackHeadline(aiHeadline, rawTitle, paragraphs) {
  if (!aiHeadline || typeof aiHeadline !== 'string' || aiHeadline.trim().length < 15) {
    return buildLogicalLeadHeadline(rawTitle, paragraphs);
  }
  const normalized = normalizeNotAllCaps(aiHeadline);
  const sim = jaccardSimilarity(wordSet(normalized), wordSet(rawTitle));
  const cleanCand = normalized.replace(/\*/g, '').trim().toLowerCase();
  const cleanRaw = String(rawTitle || '').trim().toLowerCase();

  if (sim > 0.62 || cleanCand === cleanRaw) {
    return buildLogicalLeadHeadline(rawTitle, paragraphs);
  }
  return ensureHighlightStars(normalized);
}

function paraphraseSentence(sent) {
  return String(sent || '')
    .replace(/\bSementara itu,\s*/gi, 'Di sisi lain, ')
    .replace(/\bSelain itu,\s*/gi, 'Tak hanya itu, ')
    .replace(/\bBerdasarkan informasi yang dihimpun,\s*/gi, 'Dari keterangan kejadian di lapangan, ')
    .replace(/\bIa menjelaskan(?: bahwa)?\s*/gi, 'Dijelaskan bahwa ')
    .replace(/\bIa mengatakan(?: bahwa)?\s*/gi, 'Disampaikan pula bahwa ')
    .replace(/\bMenurutnya,\s*/gi, 'Dalam keterangannya, ')
    .trim();
}

// Penutup interaksi caption yang LOGIS menyesuaikan sifat beritanya (tidak pernah tanya "setuju/kontra" di berita musibah!)
function getLogicalClosingQuestion(natureInfo) {
  switch (natureInfo.nature) {
    case 'incident':
      return 'Semoga situasi di lokasi segera tertangani dan tidak ada dampak lebih luas. Buat yang berada di sekitar wilayah tersebut, gimana kondisi terkininya sekarang?';
    case 'legal':
      return 'Gimana pandangan kalian melihat putusan dan penanganan kasus yang satu ini? Tulis tanggapan kalian di kolom komentar.';
    case 'economy':
      return 'Kalau dari pengalaman kalian sehari-hari, seberapa terasa dampaknya buat aktivitas atau pengeluaran saat ini? Ceritakan di kolom komentar.';
    case 'youth':
      return 'Buat teman-teman pelajar, mahasiswa, atau orang tua, gimana tanggapan kalian soal kabar ini? Bagikan pendapatmu di komentar.';
    case 'tech':
      return 'Menurut kalian perkembangan teknologi yang satu ini bakal banyak membantu keseharian kita gak? Yuk diskusi di kolom komentar.';
    case 'sports':
      return 'Gimana komentar kalian melihat perkembangan kabar olahraga yang satu ini? Tulis prediksi atau dukunganmu di kolom komentar.';
    default:
      return 'Gimana tanggapan kalian melihat kabar dan perkembangan ini? Bagikan pendapat kalian di kolom komentar.';
  }
}

function buildChronologicalCaptionFromArticle(rawTitle, paragraphs = [], rssDesc = '', natureInfo = { nature: 'public' }) {
  const usable = paragraphs.filter((p) => p && p.length > 45);
  if (!usable.length && rssDesc && rssDesc.length > 40) {
    usable.push(rssDesc);
  }

  const closing = getLogicalClosingQuestion(natureInfo);
  let p1, p2, p3;

  if (usable.length >= 3) {
    p1 = paraphraseSentence(usable[0]);
    p2 = paraphraseSentence(usable.slice(1, 3).join(' '));
    const tail = paraphraseSentence(usable[3] || '');
    p3 = tail ? `${tail}\n\n${closing}` : closing;
  } else if (usable.length >= 1) {
    p1 = paraphraseSentence(usable[0]);
    p2 = usable[1] ? paraphraseSentence(usable[1]) : '';
    p3 = closing;
  } else {
    p1 = `${rawTitle}.`;
    p2 = '';
    p3 = closing;
  }

  const words = Array.from(wordSet(`${rawTitle} ${usable[0] || ''}`)).slice(0, 3);
  const dynamicTags = words
    .map((w) => '#' + w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .filter((t) => t.length >= 5 && t.length <= 22);
  const tagLine = ['#NarasiBogor', ...dynamicTags, '#InfoTerkini', '#SuaraAnakMuda']
    .slice(0, 5)
    .join(' ');

  return Persona.humanizeText([p1, p2, p3, tagLine].filter(Boolean).join('\n\n'));
}

async function processSingleNewsCandidate(cand, { callAiJsonFn, pickLocalStockFn }) {
  const natureInfo = classifyNewsNature(cand.rawTitle);
  const extracted = await Extractor.extractArticleFromUrl(cand.link);
  const paragraphs = extracted.paragraphs.length
    ? extracted.paragraphs
    : cand.rssDesc
      ? [cand.rssDesc]
      : [];

  // Perbarui klasifikasi dengan menyertakan paragraf pertama berita agar logika semakin akurat
  const fullNature = classifyNewsNature(`${cand.rawTitle} ${paragraphs[0] || ''}`);
  const articleSummaryText = paragraphs.slice(0, 5).join('\n');

  let aiResult = null;
  if (typeof callAiJsonFn === 'function') {
    try {
      const prompt = `${Persona.HEADLINE_AND_CAPTION_ITEM_PROMPT}

JUDUL ASAL SUMBER:
"${cand.rawTitle}"

ISI & KRONOLOGI BERITA ASLI (PAHAMI LOGIKA PERISTIWANYA SEBELUM MENULIS HEADLINE & CAPTION):
"${articleSummaryText || cand.rssDesc || cand.rawTitle}"`;

      aiResult = await callAiJsonFn(prompt);
    } catch {}
  }

  const finalHeadline = validateOrFallbackHeadline(
    aiResult && aiResult.headline,
    cand.rawTitle,
    paragraphs
  );

  const finalTopic = (aiResult && aiResult.topic) || fullNature.label;

  const finalCaption =
    aiResult && typeof aiResult.caption === 'string' && aiResult.caption.trim().length > 130
      ? Persona.humanizeText(aiResult.caption)
      : buildChronologicalCaptionFromArticle(cand.rawTitle, paragraphs, cand.rssDesc, fullNature);

  const fallbackStock =
    typeof pickLocalStockFn === 'function' ? pickLocalStockFn(fullNature.category) : '';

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
    aiGenerated: Boolean(aiResult && aiResult.headline),
    stockCategory: fullNature.category,
    photoUrl: photoSearch.primaryUrl,
    photoCandidates: photoSearch.candidates,
    photoQuery: photoSearch.query,
    caption: finalCaption,
    articleExcerpt: paragraphs.slice(0, 4).join(' '),
    sourceName: cand.sourceName,
    sourceLink: cand.link,
    trusted: true,
    publishedAt: cand.publishedAt,
  };
}

// Concurrency = 2 agar API AI gratis maupun Gemini Free Tier tidak terkena rate-limit 429 saat memproses 20 berita!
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
      !/\b(bogor|cibinong|puncak|ciawi|pakansari|citeureup|parung|sentul|cileungsi|babakan madang|jabar|jawa barat)\b/i.test(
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

  const drafts = await mapWithConcurrency(pickedRaw, 2, (cand) =>
    processSingleNewsCandidate(cand, { callAiJsonFn, pickLocalStockFn })
  );

  return drafts;
}

module.exports = {
  fetchLatestNationalNews,
  generateDailyScheduleSlots,
  classifyTopic: classifyNewsNature,
  classifyNewsNature,
  normalizeNotAllCaps,
  buildLogicalLeadHeadline,
  buildGenZVariedHookHeadline: buildLogicalLeadHeadline,
  enforceDistinctHeadline: validateOrFallbackHeadline,
  validateOrFallbackHeadline,
  buildChronologicalCaptionFromArticle,
  ensureHighlightStars,
};
