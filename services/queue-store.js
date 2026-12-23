/**
 * Penyimpanan Antrean Berita, Keamanan Verifikasi PIN Admin, & Bank Foto Lokal Bogor
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const IS_SERVERLESS = Boolean(
  process.env.NETLIFY ||
  process.env.AWS_LAMBDA_FUNCTION_NAME ||
  process.env.LAMBDA_TASK_ROOT
);

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = IS_SERVERLESS
  ? path.join(os.tmpdir(), 'narasi-bogor-data')
  : path.join(ROOT, 'data');
const SCHEDULED_DIR = path.join(DATA_DIR, 'scheduled-posts');

function resolveStockDir() {
  const candidates = [
    path.join(process.cwd(), 'assets', 'bogor-stock'),
    path.join(ROOT, 'assets', 'bogor-stock'),
    path.resolve(__dirname, '..', '..', 'assets', 'bogor-stock'),
  ];
  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir)) return dir;
    } catch {}
  }
  return IS_SERVERLESS
    ? path.join(os.tmpdir(), 'narasi-bogor-stock')
    : path.join(ROOT, 'assets', 'bogor-stock');
}

const STOCK_DIR = resolveStockDir();
const QUEUE_FILE = path.join(DATA_DIR, 'queue-v3.json');

function ensureDirSafe(dir) {
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  } catch {}
}

if (!IS_SERVERLESS) {
  for (const dir of [DATA_DIR, SCHEDULED_DIR, STOCK_DIR]) {
    ensureDirSafe(dir);
  }
}

// Secret sesi acak per proses + turunan PIN agar token tidak bisa dipalsukan
const SESSION_SALT = crypto.randomBytes(16).toString('hex');

function createAdminToken(pin) {
  const payload = `admin:${Date.now()}`;
  const sig = crypto
    .createHmac('sha256', `${SESSION_SALT}:${pin}`)
    .update(payload)
    .digest('hex');
  return Buffer.from(`${payload}:${sig}`).toString('base64url');
}

function verifyAdminToken(token, currentPin) {
  if (!token || !currentPin) return false;
  try {
    const decoded = Buffer.from(String(token), 'base64url').toString('utf8');
    const parts = decoded.split(':');
    if (parts.length !== 3 || parts[0] !== 'admin') return false;
    const ts = Number(parts[1]);
    // Berlaku 12 jam sejak verifikasi PIN
    if (!ts || Date.now() - ts > 12 * 3600 * 1000) return false;
    const expected = crypto
      .createHmac('sha256', `${SESSION_SALT}:${currentPin}`)
      .update(`${parts[0]}:${parts[1]}`)
      .digest('hex');
    return crypto.timingSafeEqual(Buffer.from(parts[2]), Buffer.from(expected));
  } catch {
    return false;
  }
}

function loadState() {
  if (!fs.existsSync(QUEUE_FILE)) {
    return {
      lastAutoFetchDate: null,
      lastFetchAt: null,
      dailyTarget: 20,
      autoFetchHour: '07:00',
      items: [],
    };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(QUEUE_FILE, 'utf8'));
    return {
      lastAutoFetchDate: parsed.lastAutoFetchDate || null,
      lastFetchAt: parsed.lastFetchAt || null,
      dailyTarget: Number(parsed.dailyTarget) || 20,
      autoFetchHour: parsed.autoFetchHour || '07:00',
      items: Array.isArray(parsed.items) ? parsed.items : [],
    };
  } catch {
    return {
      lastAutoFetchDate: null,
      lastFetchAt: null,
      dailyTarget: 20,
      autoFetchHour: '07:00',
      items: [],
    };
  }
}

function saveState(state) {
  ensureDirSafe(DATA_DIR);
  fs.writeFileSync(QUEUE_FILE, JSON.stringify(state, null, 2), 'utf8');
  return state;
}

// Daftar foto di assets/bogor-stock/ (aman hak cipta, milik sendiri)
function listStockPhotos() {
  if (!fs.existsSync(STOCK_DIR)) return [];
  const files = fs
    .readdirSync(STOCK_DIR)
    .filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
    .sort();

  return files.map((file) => {
    const low = file.toLowerCase();
    let category = 'kota';
    for (const cat of ['cuaca', 'lalin', 'ekonomi', 'pemuda', 'peristiwa', 'kota']) {
      if (low.includes(cat)) {
        category = cat;
        break;
      }
    }
    return {
      filename: file,
      category,
      url: `/assets/bogor-stock/${encodeURIComponent(file)}`,
    };
  });
}

function pickStockPhotoForCategory(category) {
  const photos = listStockPhotos();
  if (!photos.length) return '';
  const matches = photos.filter((p) => p.category === category);
  const pool = matches.length ? matches : photos;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  return pick.url;
}

function saveUploadedStockPhoto({ filename, dataUrl, category = 'kota' }) {
  const m = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i.exec(dataUrl || '');
  if (!m) throw new Error('Format gambar tidak didukung');
  const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
  const safeBase = String(filename || 'bogor')
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32) || 'foto';
  const finalName = `${category}-${safeBase}-${Date.now().toString().slice(-5)}.${ext}`;
  const targetDir = IS_SERVERLESS ? path.join(os.tmpdir(), 'narasi-bogor-stock') : STOCK_DIR;
  ensureDirSafe(targetDir);
  const dest = path.join(targetDir, finalName);
  fs.writeFileSync(dest, Buffer.from(m[2], 'base64'));
  return {
    filename: finalName,
    category,
    url: `/assets/bogor-stock/${encodeURIComponent(finalName)}`,
  };
}

function saveRenderedPostPng(itemId, pngDataUrl) {
  const m = /^data:image\/png;base64,(.+)$/i.exec(pngDataUrl || '');
  if (!m) throw new Error('Data gambar PNG hasil render tidak valid');
  const fileName = `post-${itemId}.png`;
  ensureDirSafe(SCHEDULED_DIR);
  const filePath = path.join(SCHEDULED_DIR, fileName);
  const buffer = Buffer.from(m[1], 'base64');
  fs.writeFileSync(filePath, buffer);
  return {
    fileName,
    filePath,
    publicUrl: `/data/scheduled-posts/${encodeURIComponent(fileName)}`,
    buffer,
  };
}

function addFetchedItemsToQueue(fetchedList, slots) {
  const state = loadState();
  const added = [];

  fetchedList.forEach((item, idx) => {
    const id = `npb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const record = {
      id,
      status: 'pending_review', // WAJIB verifikasi user sebelum bisa terupload!
      headline: item.headline,
      rawTitle: item.rawTitle,
      topic: item.topic,
      stockCategory: item.stockCategory,
      photoUrl: item.photoUrl || pickStockPhotoForCategory(item.stockCategory),
      photoCandidates: Array.isArray(item.photoCandidates) ? item.photoCandidates : [],
      photoQuery: item.photoQuery || '',
      articleExcerpt: item.articleExcerpt || '',
      caption: item.caption,
      sourceName: item.sourceName,
      sourceLink: item.sourceLink,
      trusted: item.trusted,
      publishedAt: item.publishedAt,
      scheduledFor: slots[idx] || new Date(Date.now() + (idx + 1) * 3600 * 1000).toISOString(),
      createdAt: new Date().toISOString(),
      verifiedAt: null,
      fbPostId: null,
      publishMode: null,
    };
    added.push(record);
  });

  // Ganti draft pending_review lama yang belum disetujui agar selalu segar, simpan yang sudah terjadwal/tayang
  const kept = state.items.filter((it) => it.status !== 'pending_review');
  state.items = [...added, ...kept].slice(0, 120);
  state.lastFetchAt = new Date().toISOString();
  saveState(state);
  return { addedCount: added.length, state };
}

function updateQueueItem(id, patch) {
  const state = loadState();
  const idx = state.items.findIndex((it) => it.id === id);
  if (idx === -1) throw new Error('Item berita tidak ditemukan di antrean');
  state.items[idx] = { ...state.items[idx], ...patch };
  saveState(state);
  return state.items[idx];
}

function deleteQueueItem(id) {
  const state = loadState();
  state.items = state.items.filter((it) => it.id !== id);
  saveState(state);
  return state;
}

module.exports = {
  SCHEDULED_DIR,
  STOCK_DIR,
  createAdminToken,
  verifyAdminToken,
  loadState,
  saveState,
  listStockPhotos,
  pickStockPhotoForCategory,
  saveUploadedStockPhoto,
  saveRenderedPostPng,
  addFetchedItemsToQueue,
  updateQueueItem,
  deleteQueueItem,
};
