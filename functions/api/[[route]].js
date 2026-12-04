// =============================================================
//  API Website SMKN 8 Surabaya — Cloudflare Pages Functions + D1
//  Semua permintaan ke /api/* ditangani file ini.
//  Binding database yang dibutuhkan: DB (Cloudflare D1)
// =============================================================
import { SCHEMA_VERSION, TABLES, DEFAULT_SETTINGS, DEFAULT_UNITS, MIGRATIONS } from '../../lib/schema.js';
import { SARPRAS_ASSETS, SARPRAS_LOCATIONS, SARPRAS_ANNOUNCEMENT, SARPRAS_TEMPLATE } from '../../lib/sarpras-seed.js';
import { DUDI_SEED } from '../../lib/dudi-seed.js';
import { PRESTASI_SEED } from '../../lib/prestasi-seed.js';
import { LOWONGAN_SEED } from '../../lib/lowongan-seed.js';
import { FACILITIES_SEED } from '../../lib/facilities-seed.js';
import { cleanProfile, profileImages, completeness, MAX_PROFILE_IMAGES, PROFILE_MEDIA_TAG } from '../../lib/guru-profile.js';
const JURUSAN = new Set(DEFAULT_UNITS.filter((u) => u.type === 'jurusan').map((u) => u.slug));

const SESSION_DAYS = 7;
const MAX_MEDIA_BYTES = 1_900_000;
const ROLES = ['admin', 'unit', 'guru'];
// Tulisan guru: hanya kategori ini, wajib disetujui WMM sebelum tayang
const GURU_CATS = ['opini', 'tips', 'artikel'];
const POST_CATS = ['berita', 'kegiatan', 'prestasi', 'pengumuman', ...GURU_CATS];
const isGuru = (user) => user.role === 'guru';
const canReview = (user) => user.role === 'admin' || user.unit_slug === 'waka-wmm';
const PRIVATE_SETTINGS = ['schema_version', 'ig_token', 'ig_token_refreshed', 'dudi_seeded', 'prestasi_seeded', 'sarpras_seeded', 'tefa_seeded', 'facilities_seeded', 'backup_interval', 'notif_email', 'notif_from', 'notif_last'];
const FEED_TTL = 60 * 60 * 1000; // feed YouTube/Instagram diperbarui tiap 1 jam

// ---------------- feed YouTube & Instagram ----------------
async function cacheGet(db, key) { return db.prepare(`SELECT value, updated_at FROM cache WHERE key=?`).bind(key).first(); }
async function cachePut(db, key, value) {
  await db.prepare(`INSERT OR REPLACE INTO cache(key,value,updated_at) VALUES(?,?,?)`).bind(key, JSON.stringify(value), Date.now()).run();
}
// Ambil dari cache bila masih baru; bila tidak, ambil ulang. Jika gagal, pakai data lama.
async function cachedFeed(db, key, loader) {
  const c = await cacheGet(db, key);
  if (c && Date.now() - c.updated_at < FEED_TTL) return JSON.parse(c.value);
  try { const fresh = await loader(); await cachePut(db, key, fresh); return fresh; }
  catch (e) { console.error(key, e); if (c) return JSON.parse(c.value); throw e; }
}
const xmlText = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
// Ubah handle/nama kanal (mis. "smknegeri8surabayaofficial32" atau link /@handle) menjadi ID kanal UC…
async function resolveChannelId(db, v) {
  const direct = channelIdFrom(v);
  if (direct) return direct;
  const handle = String(v || '').trim().replace(/^https?:\/\/(www\.|m\.)?youtube\.com\//i, '').replace(/^@/, '').split(/[/?#]/)[0];
  if (!/^[\w.-]{3,100}$/.test(handle)) return '';
  const key = 'ytid:' + handle.toLowerCase();
  const c = await cacheGet(db, key);
  if (c) return JSON.parse(c.value);
  const r = await fetch(`https://www.youtube.com/@${encodeURIComponent(handle)}`, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'id,en' } });
  const html = r.ok ? await r.text() : '';
  const id = (html.match(/"(?:externalId|channelId|browseId)":"(UC[\w-]{22})"/) || html.match(/youtube\.com\/channel\/(UC[\w-]{22})/) || [])[1] || '';
  if (id) await cachePut(db, key, id);
  return id;
}
function channelIdFrom(v) { const m = String(v || '').match(/(UC[\w-]{22})/); return m ? m[1] : ''; }
async function loadYouTube(channelId) {
  // Coba feed kanal, lalu feed playlist "Uploads" (UU…) sebagai cadangan
  const urls = [`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`, `https://www.youtube.com/feeds/videos.xml?playlist_id=UU${channelId.slice(2)}`];
  let xml = '', lastErr = '';
  for (const u of urls) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36', 'Accept-Language': 'id,en;q=0.8' } });
      const t = r.ok ? await r.text() : '';
      if (t.includes('<entry>')) { xml = t; break; }
      lastErr = 'status ' + r.status;
    } catch (e) { lastErr = e.message; }
  }
  if (!xml) throw new Error('YouTube feed ' + lastErr);
  const items = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => {
    const g = (re) => (e.match(re) || [])[1] || '';
    const id = g(/<yt:videoId>([^<]+)<\/yt:videoId>/);
    return {
      id, title: xmlText(g(/<title>([\s\S]*?)<\/title>/)), published: g(/<published>([^<]+)<\/published>/),
      thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, url: xmlText(g(/<link rel="alternate" href="([^"]+)"/)) || `https://www.youtube.com/watch?v=${id}`,
      short: /\/shorts\//.test(g(/<link rel="alternate" href="([^"]+)"/)), views: +g(/<media:statistics views="(\d+)"/) || 0,
    };
  }).filter((v) => v.id);
  return { channel: xmlText((xml.match(/<title>([\s\S]*?)<\/title>/) || [])[1]), items };
}
async function loadInstagram(db) {
  const tok = await db.prepare(`SELECT value FROM settings WHERE key='ig_token'`).first('value');
  if (!tok) {
    // Alternatif tanpa token: URL feed JSON dari layanan seperti Behold.so
    const feedUrl = await db.prepare(`SELECT value FROM settings WHERE key='ig_feed_url'`).first('value');
    if (!feedUrl || !/^https:\/\//i.test(feedUrl)) return { items: [], configured: false };
    const r = await fetch(feedUrl, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('Feed IG ' + r.status);
    const d = await r.json();
    const posts = Array.isArray(d) ? d : d.posts || d.data || d.items || [];
    return {
      configured: true, username: d.username || '',
      items: posts.map((m) => {
        const type = String(m.mediaType || m.media_type || '').toUpperCase();
        const sz = m.sizes || {};
        const pick = (o) => (o && (o.mediaUrl || o.url)) || '';
        const image = pick(sz.medium) || pick(sz.large) || (type === 'VIDEO' ? m.thumbnailUrl || m.thumbnail_url : '') || m.mediaUrl || m.media_url || m.thumbnailUrl || '';
        return { id: m.id, permalink: m.permalink, type, timestamp: m.timestamp, caption: String(m.caption || m.prunedCaption || '').slice(0, 300), image };
      }).filter((m) => m.image && /^https:\/\//.test(m.image) && m.permalink).slice(0, 12),
    };
  }
  // Perpanjang token otomatis (token berlaku 60 hari; diperbarui tiap ±7 hari)
  const last = +(await db.prepare(`SELECT value FROM settings WHERE key='ig_token_refreshed'`).first('value') || 0);
  let token = tok;
  if (Date.now() - last > 7 * 86400e3) {
    try {
      const rr = await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(tok)}`);
      const rj = await rr.json();
      if (rj.access_token) token = rj.access_token;
      await db.batch([
        db.prepare(`INSERT OR REPLACE INTO settings(key,value) VALUES('ig_token',?)`).bind(token),
        db.prepare(`INSERT OR REPLACE INTO settings(key,value) VALUES('ig_token_refreshed',?)`).bind(String(Date.now())),
      ]);
    } catch (e) { console.error('ig refresh', e); }
  }
  const r = await fetch(`https://graph.instagram.com/me/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp&limit=12&access_token=${encodeURIComponent(token)}`);
  const d = await r.json();
  if (!r.ok || d.error) throw new Error('Instagram: ' + (d.error?.message || r.status));
  return {
    configured: true,
    items: (d.data || []).map((m) => ({
      id: m.id, permalink: m.permalink, type: m.media_type, timestamp: m.timestamp,
      caption: String(m.caption || '').slice(0, 300),
      image: m.media_type === 'VIDEO' ? m.thumbnail_url : m.media_url,
    })).filter((m) => m.image && m.permalink),
  };
}
const IG_IMG_HOST = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/i;

// ---------------- util ----------------
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...headers } });
const err = (message, status = 400) => json({ error: message }, status);
const now = () => new Date().toISOString();
const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const randHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
async function sha256(s) { return b64(await crypto.subtle.digest('SHA-256', enc.encode(s))); }
const clampInt = (v, d, min, max) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };
const str = (v, max = 500) => (v == null ? '' : String(v)).trim().slice(0, max);

function slugify(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'post';
}

// Pembersih HTML sederhana untuk isi berita (tambahan dari sanitasi di browser)
function cleanHtml(html) {
  return String(html || '')
    .replace(/<\s*(script|style|iframe|object|embed|form|input|button|textarea|select|meta|link|base)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*\/?\s*(script|style|iframe|object|embed|form|input|button|textarea|select|meta|link|base)[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*("|')\s*(javascript|vbscript|data:text)[^"']*\2/gi, '$1="#"')
    .slice(0, 500_000);
}
const textOnly = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

// ---------------- skema otomatis ----------------
let schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady) return;
  try {
    const row = await db.prepare(`SELECT value FROM settings WHERE key='schema_version'`).first();
    if (row && row.value === SCHEMA_VERSION) { schemaReady = true; return; }
  } catch (_) { /* tabel belum ada */ }
  await db.batch(TABLES.map((s) => db.prepare(s)));
  // ALTER dijalankan satu per satu (boleh gagal bila kolom sudah ada); sisanya sekaligus dalam satu batch
  for (const m of MIGRATIONS.filter((x) => /^\s*ALTER/i.test(x))) { try { await db.prepare(m).run(); } catch (_) { /* sudah ada */ } }
  const upd = MIGRATIONS.filter((x) => !/^\s*ALTER/i.test(x));
  try { await db.batch(upd.map((m) => db.prepare(m))); }
  catch (_) { for (const m of upd) { try { await db.prepare(m).run(); } catch (e) { /* abaikan */ } } }
  const dkv = DEFAULT_UNITS.find((u) => u.slug === 'dkv');
  try { // isi profil DKV menggantikan teks bawaan Multimedia (hanya bila belum diubah pengelola)
    await db.prepare(`UPDATE units SET description=?, kompetensi=?, prospek=? WHERE slug='dkv' AND description LIKE 'Program Keahlian Multimedia%'`)
      .bind(dkv.description, dkv.kompetensi, dkv.prospek).run();
  } catch (_) { /* abaikan */ }
  const stmts = [];
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) stmts.push(db.prepare(`INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)`).bind(k, v));
  // Sekali jalan: sebut layanan pendidikan inklusi pada teks hero beranda (teks buatan admin dipertahankan)
  try {
    const done = await db.prepare(`SELECT value FROM settings WHERE key='hero_inklusi_done'`).first('value');
    if (!done) {
      const cur = await db.prepare(`SELECT value FROM settings WHERE key='hero_subtitle'`).first('value');
      if (cur && !/inklusi/i.test(cur)) {
        const add = 'layanan pendidikan inklusi bagi peserta didik berkebutuhan khusus';
        const next = /,\s*didukung/i.test(cur) ? cur.replace(/,\s*didukung/i, `, ${add}, didukung`) : `${cur.replace(/\s*\.?\s*$/, '')}, serta ${add}.`;
        stmts.push(db.prepare(`UPDATE settings SET value=? WHERE key='hero_subtitle'`).bind(next));
      }
      stmts.push(db.prepare(`INSERT OR REPLACE INTO settings(key,value) VALUES('hero_inklusi_done','1')`));
    }
  } catch (_) { /* abaikan */ }
  for (const u of DEFAULT_UNITS) {
    stmts.push(db.prepare(`INSERT OR IGNORE INTO units(slug,type,name,short,tagline,color,icon,logo,description,kompetensi,prospek,parent,sort,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(u.slug, u.type, u.name, u.short, u.tagline, u.color, u.icon, u.logo || '', u.description, u.kompetensi, u.prospek, u.parent || null, u.sort, now()));
    if (u.parent) stmts.push(db.prepare(`UPDATE units SET parent=? WHERE slug=? AND parent IS NULL`).bind(u.parent, u.slug));
  }
  // video profil bawaan unit (untuk instalasi baru, setelah baris unit dibuat)
  for (const m of MIGRATIONS.filter((x) => /^\s*UPDATE units SET video/.test(x))) stmts.push(db.prepare(m));
  const t = now();
  stmts.push(db.prepare(`INSERT OR IGNORE INTO posts(id,slug,title,excerpt,content,category,unit_slug,status,featured,author_name,published_at,created_at,updated_at)
    VALUES(1,'selamat-datang-di-website-baru-smkn-8-surabaya',?,?,?,'pengumuman','sekolah','publish',1,'Admin',?,?,?)`).bind(
    'Selamat Datang di Website Baru SMKN 8 Surabaya',
    'Website resmi SMK Negeri 8 Surabaya kini hadir dengan halaman khusus untuk setiap program keahlian, LSP, dan Bursa Kerja Khusus.',
    '<p>Website resmi SMK Negeri 8 Surabaya kini hadir dengan tampilan baru. Setiap program keahlian — Kecantikan, Perhotelan, Kuliner/Tata Boga, Desain Komunikasi Visual (DKV), dan Tata Busana — serta Teaching Factory (TEFA) di setiap keahlian memiliki halaman sendiri yang berisi profil, kompetensi, kegiatan, agenda, dan galeri.</p><p>Selain itu, tersedia halaman <strong>LSP P1</strong> untuk informasi skema sertifikasi kompetensi, serta <strong>Bursa Kerja Khusus (BKK)</strong> untuk informasi lowongan kerja bagi lulusan.</p><p>Ikuti juga kabar terbaru kami di Instagram <strong>@skadela_sby</strong>, Facebook <strong>@smekdels</strong>, serta kanal YouTube <strong>SMK NEGERI 8 SURABAYA OFFICIAL</strong>.</p>',
    t, t, t));
  await db.batch(stmts);
  await syncDudi(db);
  await seedPrestasi(db);
  await seedLowongan(db);
  await seedTefa(db);
  await seedFacilities(db);
  await seedSarpras(db);
  try { await db.prepare(`UPDATE sarpras_assets SET src_updated=updated_at WHERE src_updated IS NULL AND created_by IS NULL`).run(); } catch (_) { /* abaikan */ }
  await db.prepare(`INSERT OR REPLACE INTO settings(key,value) VALUES('schema_version',?)`).bind(SCHEMA_VERSION).run();
  schemaReady = true;
}

// Data awal prestasi siswa — sekali saja; kunci unik (skey) mencegah data ganda
async function seedPrestasi(db) {
  if ((await db.prepare(`SELECT value FROM settings WHERE key='prestasi_seeded'`).first('value')) === '1') return;
  const t = now(), cols = ['skey', 'title', 'field', 'rank', 'level', 'level_detail', 'date_text', 'year', 'students', 'unit_slug', 'category', 'image', 'images', 'sort', 'created_at'];
  const ins = [];
  for (let i = 0; i < PRESTASI_SEED.length; i += 6) { // 6 baris x 15 kolom = 90 parameter
    const chunk = PRESTASI_SEED.slice(i, i + 6);
    ins.push(db.prepare(`INSERT OR IGNORE INTO prestasi(${cols.join(',')}) VALUES ${chunk.map(() => `(${cols.map(() => '?').join(',')})`).join(',')}`)
      .bind(...chunk.flatMap((r) => [r.skey, r.title, r.field, r.rank, r.level, r.level_detail, r.date_text, r.year, r.students, r.unit_slug, r.category, r.image, JSON.stringify(r.images || []), r.sort, t])));
  }
  ins.push(db.prepare(`INSERT OR REPLACE INTO settings(key,value) VALUES('prestasi_seeded','1')`));
  await db.batch(ins);
}
// Lowongan dari pamflet — setiap entri hanya sekali (kunci skey)
async function seedLowongan(db) {
  await db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS ux_lowongan_skey ON lowongan(skey)`).run();
  const t = now();
  await db.batch(LOWONGAN_SEED.map((j) => db.prepare(`INSERT OR IGNORE INTO lowongan(skey,company,position,location,job_type,majors,description,apply_link,poster,status,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,'buka',?)`).bind(j.skey, j.company, j.position, j.location, j.job_type, j.majors, j.description, j.apply_link, j.poster, t)));
}

// Katalog TEFA awal: diambil dari daftar "Produk & Layanan" lama (satu baris = satu item), sekali saja
async function seedTefa(db) {
  if ((await db.prepare(`SELECT value FROM settings WHERE key='tefa_seeded'`).first('value')) === '1') return;
  const units = (await db.prepare(`SELECT slug,kompetensi FROM units WHERE type='tefa'`).all()).results;
  const t = now(), stmts = [];
  for (const u of units) {
    const has = await db.prepare(`SELECT COUNT(*) n FROM tefa_products WHERE unit_slug=?`).bind(u.slug).first('n');
    if (has) continue;
    String(u.kompetensi || '').split('\n').map((x) => x.trim()).filter(Boolean).forEach((name, i) =>
      stmts.push(db.prepare(`INSERT INTO tefa_products(unit_slug,name,active,sort,created_at,updated_at) VALUES(?,?,1,?,?,?)`).bind(u.slug, name.slice(0, 150), i + 1, t, t)));
  }
  stmts.push(db.prepare(`INSERT OR REPLACE INTO settings(key,value) VALUES('tefa_seeded','1')`));
  await db.batch(stmts);
}

// Data fasilitas awal dari Sarpras (sekali saja). Fasilitas yang namanya sudah ada tidak ditimpa, foto diunggah manual.
async function seedFacilities(db) {
  if ((await db.prepare(`SELECT value FROM settings WHERE key='facilities_seeded'`).first('value')) === '1') return;
  const have = new Set((await db.prepare(`SELECT LOWER(TRIM(name)) n FROM facilities`).all()).results.map((r) => r.n));
  const units = new Set((await db.prepare(`SELECT slug FROM units`).all()).results.map((r) => r.slug));
  const t = now(), stmts = [];
  for (const f of FACILITIES_SEED) {
    if (have.has(f.name.trim().toLowerCase())) continue;
    stmts.push(db.prepare(`INSERT INTO facilities(name,category,unit_slug,location,quantity,capacity,area,condition,description,features,sort,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(f.name, f.category, units.has(f.unit_slug) ? f.unit_slug : 'sekolah', f.location || null, f.quantity ?? null, f.capacity ?? null, f.area ?? null, f.condition || null, f.description || null, f.features || null, f.sort || 0, t, t));
  }
  stmts.push(db.prepare(`INSERT OR REPLACE INTO settings(key,value) VALUES('facilities_seeded','1')`));
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
}

// ---------------- VIDEO BERITA (YouTube / TikTok / Instagram) ----------------
const VIDEO_HOST = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|tiktok\.com|instagram\.com)$/i;
// Merapikan link video; link pendek TikTok (vt./vm.tiktok.com) diikuti agar mendapat nomor videonya
async function normalizeVideo(raw) {
  let u = String(raw || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  let url; try { url = new URL(u); } catch { throw new Error('Link video tidak valid.'); }
  if (!VIDEO_HOST.test(url.hostname)) throw new Error('Link video harus dari YouTube, TikTok, atau Instagram.');
  if (/tiktok\.com$/i.test(url.hostname) && !/\/video\/\d+/.test(url.pathname)) {
    try {
      let next = url.href;
      for (let i = 0; i < 4; i++) {
        const r = await fetch(next, { method: 'GET', redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SMKN8-Website)' } });
        const loc = r.headers.get('Location'); if (!loc) break;
        next = new URL(loc, next).href;
        if (/\/video\/\d+/.test(next)) { url = new URL(next); break; }
      }
    } catch (_) { /* biarkan link asli */ }
    url.search = '';
  }
  if (/instagram\.com$/i.test(url.hostname)) url.search = '';
  return url.href.slice(0, 300);
}

// ---------------- NOTIFIKASI EMAIL PESAN MASUK ----------------
// Pesan masuk boleh dibaca admin, BKK, dan Waka Humas
const canMessages = (user) => user.role === 'admin' || isBkk(user);
const EMAIL_RE = /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/;
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Kirim lewat Resend (resend.com). Butuh variabel rahasia RESEND_API_KEY di Cloudflare Pages.
async function sendNotif(env, db, m, test = false) {
  const get = async (k, d) => (await db.prepare(`SELECT value FROM settings WHERE key=?`).bind(k).first('value')) || d;
  const to = String(await get('notif_email', '')).split(/[,;\s]+/).filter((x) => EMAIL_RE.test(x)).slice(0, 5);
  const from = String(await get('notif_from', 'noreply@smkn8-sby.sch.id')).trim();
  const school = await get('school_short', 'SMKN 8 Surabaya');
  const log = (v) => db.prepare(`INSERT OR REPLACE INTO settings(key,value) VALUES('notif_last',?)`).bind(v).run();
  if (!env.RESEND_API_KEY) { if (test) throw new Error('RESEND_API_KEY belum diisi di pengaturan Cloudflare Pages.'); return; }
  if (!to.length) { if (test) throw new Error('Alamat email tujuan belum diisi.'); return; }
  const rows = [['Nama', m.name], ['Email', m.email], ['Telepon/WA', m.phone], ['Subjek', m.subject]].filter(([, v]) => v);
  const html = `<div style="font-family:Arial,sans-serif;max-width:620px;color:#17202c">
    <div style="background:#0d1a2e;color:#fff;padding:16px 20px;border-radius:8px 8px 0 0"><b>${escHtml(test ? 'Uji coba notifikasi' : 'Pesan baru dari website')}</b><br><span style="color:#84b2df;font-size:13px">${escHtml(school)} · smkn8-sby.sch.id</span></div>
    <div style="border:1px solid #d9dee6;border-top:0;padding:18px 20px;border-radius:0 0 8px 8px">
      <table style="font-size:14px;border-collapse:collapse;margin-bottom:12px">${rows.map(([k, v]) => `<tr><td style="padding:3px 14px 3px 0;color:#5a6474">${k}</td><td style="padding:3px 0"><b>${escHtml(v)}</b></td></tr>`).join('')}</table>
      <div style="white-space:pre-wrap;font-size:14px;line-height:1.6;background:#f3f4f6;padding:14px;border-radius:6px">${escHtml(m.message)}</div>
      <p style="font-size:12px;color:#5a6474;margin-top:16px">Balas email ini untuk langsung menjawab pengirim${m.email ? '' : ' (pengirim tidak mencantumkan email)'}. Pesan juga tersimpan di Panel Admin → Pesan Masuk.</p></div></div>`;
  const payload = { from: `Website ${school} <${from}>`, to, subject: `[Website] ${m.subject || 'Pesan baru'} — ${m.name}`, html };
  if (m.email && EMAIL_RE.test(m.email)) payload.reply_to = m.email;
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.message || d.error || ('HTTP ' + r.status));
    await log(`ok|${now()}|${to.join(', ')}`);
  } catch (e) {
    await log(`gagal|${now()}|${String(e.message || e).slice(0, 200)}`);
    if (test) throw new Error('Email gagal dikirim: ' + (e.message || e));
  }
}

// ---------------- BACKUP & PEMULIHAN ----------------
// Tabel yang dicadangkan (sesi login, percobaan login, dan cache feed tidak perlu)
const BACKUP_SKIP = new Set(['sessions', 'login_attempts', 'cache', 'backup_log']);
const BACKUP_ORDER = ['settings', 'units', 'users', 'posts', 'agenda', 'gallery', 'programs', 'prestasi', 'lowongan', 'skema', 'dudi', 'messages', 'sarpras_meta', 'sarpras_assets', 'sarpras_bast', 'teacher_profiles', 'notifications', 'facilities', 'media'];
async function backupTables(db) {
  const rows = (await db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'`).all()).results.map((r) => r.name);
  const ok = rows.filter((n) => !BACKUP_SKIP.has(n) && /^[a-z_]+$/.test(n));
  return [...BACKUP_ORDER.filter((n) => ok.includes(n)), ...ok.filter((n) => !BACKUP_ORDER.includes(n)).sort()];
}
async function tableCols(db, t) { return (await db.prepare(`PRAGMA table_info(${t})`).all()).results.map((c) => c.name); }
function toB64(buf) {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf instanceof ArrayBuffer ? buf : buf || []);
  let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(b) { const s = atob(String(b || '')); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; }
async function handleBackup(db, parts, method, q, user, body) {
  const action = parts[2];
  const tables = await backupTables(db);
  if (!action && method === 'GET') {
    const counts = await db.batch(tables.map((t) => db.prepare(`SELECT COUNT(*) n FROM ${t}`)));
    const mediaBytes = tables.includes('media') ? (await db.prepare(`SELECT COALESCE(SUM(size),0) n FROM media`).first('n')) : 0;
    const log = (await db.prepare(`SELECT * FROM backup_log ORDER BY id DESC LIMIT 30`).all()).results;
    const last = (await db.prepare(`SELECT created_at FROM backup_log WHERE kind='unduh' ORDER BY id DESC LIMIT 1`).first('created_at')) || null;
    const interval = clampInt(await db.prepare(`SELECT value FROM settings WHERE key='backup_interval'`).first('value'), 7, 1, 90);
    return json({ tables: tables.map((t, i) => ({ name: t, count: counts[i].results[0].n })), mediaBytes, log, last, interval, schema: SCHEMA_VERSION });
  }
  if (action === 'table' && method === 'GET') {
    const t = parts[3];
    if (!tables.includes(t)) return err('Tabel tidak dikenal.');
    const offset = clampInt(q.get('offset'), 0, 0, 1e9);
    const limit = t === 'media' ? clampInt(q.get('limit'), 4, 1, 8) : clampInt(q.get('limit'), 500, 1, 1000);
    const rows = (await db.prepare(`SELECT * FROM ${t} ORDER BY rowid LIMIT ? OFFSET ?`).bind(limit, offset).all()).results;
    if (t === 'media') rows.forEach((r) => { r.data = toB64(r.data); });
    return json({ rows, next: rows.length === limit ? offset + limit : null }, 200, { 'Cache-Control': 'no-store' });
  }
  if (action === 'log' && method === 'POST') {
    const b = await body();
    await db.prepare(`INSERT INTO backup_log(kind,note,size,tables,rows,user_name,created_at) VALUES(?,?,?,?,?,?,?)`)
      .bind(b.kind === 'pulihkan' ? 'pulihkan' : 'unduh', str(b.note, 300), clampInt(b.size, 0, 0, 1e12), clampInt(b.tables, 0, 0, 1000), clampInt(b.rows, 0, 0, 1e9), user.name || user.username, now()).run();
    return json({ ok: true });
  }
  if (action === 'interval' && method === 'PUT') {
    const b = await body();
    await db.prepare(`INSERT OR REPLACE INTO settings(key,value) VALUES('backup_interval',?)`).bind(String(clampInt(b.days, 7, 1, 90))).run();
    return json({ ok: true });
  }
  if (action === 'restore' && method === 'POST') {
    const b = await body();
    const t = String(b.table || '');
    if (!tables.includes(t)) return json({ ok: true, skipped: true }); // tabel tidak ada di versi ini
    const cols = await tableCols(db, t);
    const rows = Array.isArray(b.rows) ? b.rows.slice(0, 1000) : [];
    const stmts = [];
    if (b.reset) {
      if (t === 'users') stmts.push(db.prepare(`DELETE FROM users WHERE id<>?`).bind(user.id)); // akun yang sedang dipakai tetap ada
      else if (t === 'settings') stmts.push(db.prepare(`DELETE FROM settings WHERE key NOT IN ('schema_version')`));
      else stmts.push(db.prepare(`DELETE FROM ${t}`));
    }
    for (const r of rows) {
      if (!r || typeof r !== 'object') continue;
      if (t === 'settings' && r.key === 'schema_version') continue;
      if (t === 'users' && r.id === user.id) continue; // jangan timpa akun yang sedang login
      const c = cols.filter((k) => k in r);
      if (!c.length) continue;
      const vals = c.map((k) => (t === 'media' && k === 'data' ? fromB64(r[k]) : r[k] === undefined ? null : typeof r[k] === 'object' && r[k] !== null ? JSON.stringify(r[k]) : r[k]));
      stmts.push(db.prepare(`INSERT OR REPLACE INTO ${t}(${c.join(',')}) VALUES(${c.map(() => '?').join(',')})`).bind(...vals));
    }
    for (let i = 0; i < stmts.length; i += 100) await db.batch(stmts.slice(i, i + 100));
    return json({ ok: true, count: rows.length });
  }
  return err('Endpoint tidak ditemukan', 404);
}

// ---------------- SI-SARPRAS ----------------
const SARPRAS_COLS = ['id', 'code', 'kode_tu', 'name', 'specs', 'location', 'condition', 'quantity', 'procurement_date', 'handover_date', 'photo', 'photo_link', 'updated_at'];
const SARPRAS_COND = ['Baik', 'Rusak Ringan', 'Rusak Berat'];
// Data dari aplikasi Sarpras lama dimasukkan sekali saja
async function seedSarpras(db) {
  if ((await db.prepare(`SELECT value FROM settings WHERE key='sarpras_seeded'`).first('value')) === '1') return;
  const ins = [];
  for (let i = 0; i < SARPRAS_ASSETS.length; i += 7) { // 7 baris x 13 kolom = 91 parameter
    const chunk = SARPRAS_ASSETS.slice(i, i + 7);
    ins.push(db.prepare(`INSERT OR IGNORE INTO sarpras_assets(${SARPRAS_COLS.join(',')}) VALUES ${chunk.map(() => `(${SARPRAS_COLS.map(() => '?').join(',')})`).join(',')}`)
      .bind(...chunk.flatMap((r) => SARPRAS_COLS.map((c) => r[c] ?? ''))));
  }
  const meta = { locations: SARPRAS_LOCATIONS, announcement: SARPRAS_ANNOUNCEMENT, template: SARPRAS_TEMPLATE };
  for (const [k, v] of Object.entries(meta)) ins.push(db.prepare(`INSERT OR IGNORE INTO sarpras_meta(key,value) VALUES(?,?)`).bind(k, JSON.stringify(v)));
  ins.push(db.prepare(`INSERT OR REPLACE INTO settings(key,value) VALUES('sarpras_seeded','1')`));
  await db.batch(ins);
}
const canSarpras = (user) => !!user && (user.role === 'admin' || user.unit_slug === 'waka-sarpras');
async function sarprasMeta(db) {
  const rows = (await db.prepare(`SELECT key,value FROM sarpras_meta`).all()).results;
  const m = Object.fromEntries(rows.map((r) => { try { return [r.key, JSON.parse(r.value)]; } catch { return [r.key, null]; } }));
  return { locations: Array.isArray(m.locations) ? m.locations : [], announcement: m.announcement || {}, template: m.template || {} };
}
function sarprasAsset(b) {
  const condition = SARPRAS_COND.includes(b.condition) ? b.condition : 'Baik';
  const qty = clampInt(b.quantity, 1, 1, 1_000_000);
  return {
    code: str(b.code, 80) || 'INV-S8-' + Math.floor(1000 + Math.random() * 9000),
    kode_tu: str(b.kode_tu, 300), name: str(b.name, 300), specs: str(b.specs, 2000), location: str(b.location, 300),
    condition, quantity: qty, procurement_date: str(b.procurement_date, 40), handover_date: str(b.handover_date, 40),
    photo: str(b.photo, 500), photo_link: str(b.photo_link, 500),
  };
}
function sarprasBast(b) {
  return {
    type: b.type === 'BAPB' ? 'BAPB' : 'BAST', no_surat: str(b.no_surat, 150), pihak1: str(b.pihak1, 300), pihak2: str(b.pihak2, 300),
    asset_name: str(b.asset_name, 300), qty: clampInt(b.qty, 1, 1, 1_000_000), date: str(b.date, 40), file: str(b.file, 500), file_link: str(b.file_link, 500),
  };
}
const SARPRAS_META_LIMITS = { locations: 20000, announcement: 6000, template: 6000 };
async function deleteMediaUrl(db, u) { if (String(u || '').startsWith('/api/media/')) await db.prepare(`DELETE FROM media WHERE id=?`).bind(u.split('/').pop()).run(); }

// Sinkronisasi dari aplikasi Sarpras lama (Firestore publik sarprassmkn8sby)
const OLD_FS = 'https://firestore.googleapis.com/v1/projects/sarprassmkn8sby/databases/(default)/documents';
const OLD_KEY = 'AIzaSyCUL0XLYq-9O5603h5EjXf0IIgP8LtG5qo'; // kunci web publik aplikasi lama (bukan rahasia)
const fsVal = (v) => (!v ? '' : 'stringValue' in v ? v.stringValue : 'integerValue' in v ? Number(v.integerValue) : 'doubleValue' in v ? v.doubleValue
  : 'booleanValue' in v ? v.booleanValue : 'arrayValue' in v ? (v.arrayValue.values || []).map(fsVal)
  : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fsVal(x)])) : '');
async function fsList(col, mask) {
  const out = []; let token = '';
  do {
    const u = `${OLD_FS}/${col}?pageSize=300&key=${OLD_KEY}${mask ? mask.map((m) => '&mask.fieldPaths=' + m).join('') : ''}${token ? '&pageToken=' + encodeURIComponent(token) : ''}`;
    const r = await fetch(u);
    if (!r.ok) throw new Error('Aplikasi lama tidak dapat diakses (' + r.status + ').');
    const j = await r.json();
    (j.documents || []).forEach((d) => out.push({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, fsVal(v)])) }));
    token = j.nextPageToken || '';
  } while (token && out.length < 10000);
  return out;
}
const isLh3 = (u) => /^https:\/\/lh3\.googleusercontent\.com\/d\/[\w-]+$/.test(String(u || ''));
async function sarprasSync(db, step, user, opts = {}) {
  if (step === 'photos') { // salin foto Google Drive ke database website, 6 foto per panggilan
    const rows = (await db.prepare(`SELECT id,photo FROM sarpras_assets WHERE photo LIKE 'https://lh3.googleusercontent.com/d/%' AND id>? ORDER BY id LIMIT 6`).bind(str(opts.after, 100)).all()).results;
    let copied = 0; const failed = [];
    for (const r of rows) {
      try {
        const res = await fetch(r.photo + '=w1400', { cf: { cacheTtl: 3600 } });
        const mime = (res.headers.get('Content-Type') || '').split(';')[0];
        if (!res.ok || !/^image\/(jpeg|png|webp|gif)$/.test(mime)) throw new Error('status ' + res.status);
        const buf = await res.arrayBuffer();
        if (buf.byteLength > MAX_MEDIA_BYTES) throw new Error('terlalu besar');
        const id = randHex(12);
        await db.batch([
          db.prepare(`INSERT INTO media(id,mime,data,size,unit_slug,created_by,created_at) VALUES(?,?,?,?,?,?,?)`).bind(id, mime, buf, buf.byteLength, 'waka-sarpras', user.id, now()),
          db.prepare(`UPDATE sarpras_assets SET photo=?, src_photo=? WHERE id=?`).bind(`/api/media/${id}`, r.photo.split('/').pop(), r.id),
        ]);
        copied++;
      } catch (e) { failed.push(r.id); }
    }
    const left = await db.prepare(`SELECT COUNT(*) n FROM sarpras_assets WHERE photo LIKE 'https://lh3.googleusercontent.com/d/%'`).first('n');
    return { copied, failed: failed.length, left, last: rows.length ? rows[rows.length - 1].id : null };
  }
  // langkah data: tarik aset, BAST, dan lokasi terbaru
  const [old, oldBast, cms] = await Promise.all([fsList('assets'), fsList('serahTerima'), fsList('settings', ['locations'])]);
  const local = Object.fromEntries((await db.prepare(`SELECT id,updated_at,src_updated,photo,src_photo FROM sarpras_assets`).all()).results.map((r) => [r.id, r]));
  const stmts = []; const stat = { added: 0, updated: 0, photoFilled: 0, keptLocal: 0, same: 0, bastAdded: 0 };
  for (const o of old) {
    if (!o.name) continue;
    const ou = String(o.updatedAt || '');
    const photo = isLh3(o.doc) ? o.doc : (o.docDriveId ? `https://lh3.googleusercontent.com/d/${o.docDriveId}` : '');
    const f = {
      code: str(o.code, 80), kode_tu: str(o.kodeTu, 300), name: str(o.name, 300), specs: str(o.specs, 2000), location: str(o.location, 300),
      condition: SARPRAS_COND.includes(o.condition) ? o.condition : 'Baik', quantity: clampInt(o.quantity, 1, 1, 1e6),
      procurement_date: str(o.procurementDate, 40), handover_date: str(o.handoverDate, 40), photo_link: str(o.docDriveWebViewLink, 500),
    };
    const l = local[o.id];
    const photoId = photo ? photo.split('/').pop() : '';
    if (!l) {
      stmts.push(db.prepare(`INSERT INTO sarpras_assets(id,${Object.keys(f).join(',')},photo,updated_at,src_updated,src_photo) VALUES(?,${Object.keys(f).map(() => '?').join(',')},?,?,?,'')`)
        .bind(o.id, ...Object.values(f), photo, ou || now(), ou));
      stat.added++;
    } else if (l.updated_at === l.src_updated) { // belum diubah di website baru → ikuti aplikasi lama
      if (ou === l.src_updated && (!photoId || photoId === l.src_photo || l.photo === photo)) { stat.same++; continue; }
      const keepPhoto = photoId && photoId === l.src_photo; // foto sama dan sudah disalin
      stmts.push(db.prepare(`UPDATE sarpras_assets SET ${Object.keys(f).map((k) => k + '=?').join(',')}, photo=?, updated_at=?, src_updated=? WHERE id=?`)
        .bind(...Object.values(f), keepPhoto ? l.photo : photo, ou, ou, o.id));
      stat.updated++;
    } else { // sudah diubah di website baru → data lokal dipertahankan, hanya foto kosong yang diisi
      if (!l.photo && photo) { stmts.push(db.prepare(`UPDATE sarpras_assets SET photo=?, photo_link=? WHERE id=?`).bind(photo, f.photo_link, o.id)); stat.photoFilled++; }
      else stat.keptLocal++;
    }
  }
  const localBast = new Set((await db.prepare(`SELECT id FROM sarpras_bast`).all()).results.map((r) => r.id));
  for (const b of oldBast) {
    if (localBast.has(b.id) || !b.noSurat) continue;
    stmts.push(db.prepare(`INSERT INTO sarpras_bast(id,type,no_surat,pihak1,pihak2,asset_name,qty,date,file,file_link,updated_at) VALUES(?,?,?,?,?,?,?,?,'',?,?)`)
      .bind(b.id, b.type === 'BAPB' ? 'BAPB' : 'BAST', str(b.noSurat, 150), str(b.pihak1, 300), str(b.pihak2, 300), str(b.assetName, 300), clampInt(b.qty, 1, 1, 1e6), str(b.date, 40), str(b.driveWebViewLink, 500), str(b.updatedAt, 40) || now()));
    stat.bastAdded++;
  }
  const oldLocs = (cms.find((c) => c.id === 'cms') || {}).locations;
  if (Array.isArray(oldLocs)) {
    const meta = await sarprasMeta(db);
    const merged = [...meta.locations]; oldLocs.forEach((x) => { const v = str(x, 300); if (v && !merged.includes(v)) merged.push(v); });
    stmts.push(db.prepare(`INSERT OR REPLACE INTO sarpras_meta(key,value) VALUES('locations',?)`).bind(JSON.stringify(merged)));
  }
  for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
  const oldIds = new Set(old.map((o) => o.id));
  stat.goneInOld = (await db.prepare(`SELECT id FROM sarpras_assets WHERE created_by IS NULL`).all()).results.filter((r) => !oldIds.has(r.id)).length;
  stat.total = old.length;
  stat.photosLeft = await db.prepare(`SELECT COUNT(*) n FROM sarpras_assets WHERE photo LIKE 'https://lh3.googleusercontent.com/d/%'`).first('n');
  return stat;
}
// ---------------- Profil / CV guru ----------------
const parseJ = (v, d) => { try { return JSON.parse(v || '') ?? d; } catch { return d; } };
const profileOut = (p) => p && ({ ...p, links: parseJ(p.links, {}), data: parseJ(p.data, {}) });
async function ensureProfile(db, user) {
  let p = await db.prepare(`SELECT * FROM teacher_profiles WHERE user_id=?`).bind(user.id).first();
  if (p) return p;
  let base = (user.username || 'guru').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'guru', slug = base, n = 1;
  while (await db.prepare(`SELECT 1 FROM teacher_profiles WHERE slug=?`).bind(slug).first()) slug = `${base}-${++n}`;
  await db.prepare(`INSERT INTO teacher_profiles(user_id,slug,visibility,full_name,position,data,links,created_at,updated_at) VALUES(?,?,'private',?,?,'{}','{}',?,?)`)
    .bind(user.id, slug, user.name || user.username, user.title || null, now(), now()).run();
  return db.prepare(`SELECT * FROM teacher_profiles WHERE user_id=?`).bind(user.id).first();
}
// Hapus gambar profil milik guru yang sudah tidak dipakai lagi
async function cleanProfileMedia(db, userId, keep, olderThan) {
  const rows = (await db.prepare(`SELECT id FROM media WHERE created_by=? AND unit_slug=?${olderThan ? ' AND created_at<?' : ''}`).bind(userId, PROFILE_MEDIA_TAG, ...(olderThan ? [olderThan] : [])).all()).results;
  const del = rows.filter((r) => !keep.has(`/api/media/${r.id}`)).map((r) => db.prepare(`DELETE FROM media WHERE id=?`).bind(r.id));
  if (del.length) await db.batch(del);
  return del.length;
}
const PUBLIC_PROFILE = `p.visibility='public' AND p.hidden=0 AND u.active=1 AND u.role='guru'`;
async function guruFlags(db) {
  const r = (await db.prepare(`SELECT key,value FROM settings WHERE key IN ('guru_profiles','guru_share')`).all()).results;
  const g = Object.fromEntries(r.map((x) => [x.key, x.value]));
  return { enabled: g.guru_profiles !== '0', share: g.guru_profiles !== '0' && g.guru_share !== '0' };
}
const shareValid = (p, k) => !!(k && p.share_token && /^[a-f0-9]{32}$/.test(k) && k === p.share_token && (!p.share_expires || p.share_expires > now()));
const shareInfo = (p) => (p.share_token && (!p.share_expires || p.share_expires > now()) ? { token: p.share_token, expires: p.share_expires || null, created: p.share_created } : null);

// ---------------- Notifikasi panel ----------------
async function notify(db, userId, kind, title, body, link) {
  if (!userId) return;
  try {
    await db.prepare(`INSERT INTO notifications(user_id,kind,title,body,link,created_at) VALUES(?,?,?,?,?,?)`).bind(userId, kind, String(title).slice(0, 200), String(body || '').slice(0, 1000), link || null, now()).run();
    // simpan maksimal 100 notifikasi terakhir per pengguna
    await db.prepare(`DELETE FROM notifications WHERE user_id=? AND id NOT IN (SELECT id FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 100)`).bind(userId, userId).run();
  } catch (_) { /* notifikasi tidak boleh menggagalkan proses utama */ }
}
// Tulisan guru yang dikembalikan & tidak direvisi dalam N hari dipindah ke Arsip (tidak dihapus)
async function autoArchive(db) {
  const d = parseInt((await db.prepare(`SELECT value FROM settings WHERE key='review_archive_days'`).first('value')) ?? '30', 10);
  if (!(d > 0)) return 0;
  const cut = new Date(Date.now() - d * 864e5).toISOString();
  const rows = (await db.prepare(`SELECT id,title,author_id FROM posts WHERE status='ditolak' AND COALESCE(reviewed_at,updated_at) < ? AND author_id IN (SELECT id FROM users WHERE role='guru') LIMIT 100`).bind(cut).all()).results;
  for (const r of rows) {
    await db.prepare(`UPDATE posts SET status='arsip', archived_at=?, archive_reason='auto' WHERE id=?`).bind(now(), r.id).run();
    await notify(db, r.author_id, 'arsip', `Tulisan "${r.title}" dipindah ke Arsip`, `Tulisan ini dikembalikan untuk direvisi namun belum diperbaiki dalam ${d} hari, sehingga otomatis diarsipkan. Anda tetap dapat memperbaikinya lalu mengirim ulang ke WMM.`, `#/posts/${r.id}`);
  }
  return rows.length;
}

async function handleSarpras(db, req, parts, method, user, body) {
  const [, kind, id] = parts;
  if (!canSarpras(user)) return err('Menu SI-SARPRAS khusus Waka Sarpras dan admin.', 403);
  const t = now();
  if (kind === 'sync' && method === 'POST') {
    try { return json({ ok: true, ...(await sarprasSync(db, id === 'photos' ? 'photos' : 'data', user, await body())) }); }
    catch (e) { return err(e.message || 'Sinkronisasi gagal.', 502); }
  }
  if (kind === 'assets' && id === 'import' && method === 'POST') {
    const b = await body();
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 2000).map(sarprasAsset).filter((x) => x.name);
    if (!items.length) return err('Tidak ada data aset valid untuk diimpor.');
    const stmts = items.map((x) => db.prepare(`INSERT INTO sarpras_assets(${SARPRAS_COLS.join(',')},created_by) VALUES(${SARPRAS_COLS.map(() => '?').join(',')},?)`)
      .bind('ast-' + Date.now().toString(36) + randHex(4), ...SARPRAS_COLS.slice(1, -1).map((c) => x[c]), t, user.id));
    const meta = await sarprasMeta(db);
    const locs = [...meta.locations]; items.forEach((x) => { if (x.location && !locs.includes(x.location)) locs.push(x.location); });
    stmts.push(db.prepare(`INSERT OR REPLACE INTO sarpras_meta(key,value) VALUES('locations',?)`).bind(JSON.stringify(locs)));
    for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
    return json({ ok: true, count: items.length });
  }
  if (kind === 'assets' || kind === 'bast') {
    const table = kind === 'assets' ? 'sarpras_assets' : 'sarpras_bast';
    if (method === 'DELETE' && id) {
      const old = await db.prepare(`SELECT * FROM ${table} WHERE id=?`).bind(id).first();
      if (!old) return err('Data tidak ditemukan.', 404);
      await db.prepare(`DELETE FROM ${table} WHERE id=?`).bind(id).run();
      await deleteMediaUrl(db, kind === 'assets' ? old.photo : old.file);
      return json({ ok: true });
    }
    if (method === 'POST' || method === 'PUT') {
      const data = kind === 'assets' ? sarprasAsset(await body()) : sarprasBast(await body());
      if (kind === 'assets' && (!data.name || !data.kode_tu)) return err('Nama barang dan kode TU wajib diisi.');
      if (kind === 'bast' && (!data.no_surat || !data.pihak1 || !data.pihak2 || !data.asset_name || !data.date)) return err('Lengkapi nomor surat, pihak 1 & 2, nama barang, dan tanggal.');
      const cols = Object.keys(data);
      if (method === 'PUT' && id) {
        const old = await db.prepare(`SELECT * FROM ${table} WHERE id=?`).bind(id).first();
        if (!old) return err('Data tidak ditemukan.', 404);
        await db.prepare(`UPDATE ${table} SET ${cols.map((c) => c + '=?').join(',')}, updated_at=? WHERE id=?`).bind(...cols.map((c) => data[c]), t, id).run();
        const f = kind === 'assets' ? 'photo' : 'file';
        if (old[f] && old[f] !== data[f]) await deleteMediaUrl(db, old[f]);
        return json({ ok: true, id });
      }
      const nid = (kind === 'assets' ? 'ast-' : 'ST-') + Date.now().toString(36) + randHex(4);
      await db.prepare(`INSERT INTO ${table}(id,${cols.join(',')},updated_at,created_by) VALUES(?,${cols.map(() => '?').join(',')},?,?)`).bind(nid, ...cols.map((c) => data[c]), t, user.id).run();
      return json({ ok: true, id: nid });
    }
  }
  if (kind === 'meta' && method === 'PUT') {
    const b = await body(); const stmts = [];
    for (const [k, lim] of Object.entries(SARPRAS_META_LIMITS)) {
      if (!(k in b)) continue;
      let v = b[k];
      if (k === 'locations') v = [...new Set((Array.isArray(v) ? v : []).map((x) => str(x, 300)).filter(Boolean))];
      else v = Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).map(([kk, vv]) => [str(kk, 40), str(vv, 2000)]));
      const j = JSON.stringify(v);
      if (j.length > lim) return err('Data terlalu panjang.');
      stmts.push(db.prepare(`INSERT OR REPLACE INTO sarpras_meta(key,value) VALUES(?,?)`).bind(k, j));
    }
    if (stmts.length) await db.batch(stmts);
    return json({ ok: true });
  }
  return err('Endpoint tidak ditemukan', 404);
}

const PRESTASI_ORDER = "(year IS NULL), year DESC, CASE level WHEN 'Internasional' THEN 0 WHEN 'Nasional' THEN 1 WHEN 'Provinsi' THEN 2 ELSE 3 END, sort, id DESC";

// Kunci pembanding nama DUDI: huruf kecil, tanpa spasi/tanda baca ("Hotel Neo Gubeng" = "HOTEL NEO-GUBENG")
const dudiKey = (n) => String(n || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

// Hapus DUDI ganda per jurusan (sisakan yang pertama), pasang kunci unik, lalu lengkapi data awal yang belum ada
async function syncDudi(db) {
  const rows = (await db.prepare(`SELECT id, major, name, nkey FROM dudi ORDER BY id`).all()).results;
  const seen = new Set(), dupIds = [], fix = [];
  for (const r of rows) {
    const k = dudiKey(r.name), key = r.major + '|' + k;
    if (seen.has(key)) { dupIds.push(r.id); continue; }
    seen.add(key);
    if (r.nkey !== k) fix.push([k, r.id]);
  }
  const ops = [];
  for (let i = 0; i < dupIds.length; i += 90) {
    const c = dupIds.slice(i, i + 90);
    ops.push(db.prepare(`DELETE FROM dudi WHERE id IN (${c.map(() => '?').join(',')})`).bind(...c));
  }
  for (const [k, id] of fix) ops.push(db.prepare(`UPDATE dudi SET nkey=? WHERE id=?`).bind(k, id));
  for (let i = 0; i < ops.length; i += 50) await db.batch(ops.slice(i, i + 50));
  await db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS ux_dudi_major_nkey ON dudi(major, nkey)`).run();

  const seeded = await db.prepare(`SELECT value FROM settings WHERE key='dudi_seeded'`).first('value');
  if (seeded !== '2') {
    const t2 = now(), ins = [];
    for (let i = 0; i < DUDI_SEED.length; i += 15) { // 15 baris x 6 kolom = 90 parameter
      const chunk = DUDI_SEED.slice(i, i + 15);
      ins.push(db.prepare(`INSERT OR IGNORE INTO dudi(name,address,major,nkey,sort,created_at) VALUES ${chunk.map(() => '(?,?,?,?,?,?)').join(',')}`)
        .bind(...chunk.flatMap(([major, name, address], j) => [name, address, major, dudiKey(name), i + j, t2])));
    }
    ins.push(db.prepare(`INSERT OR REPLACE INTO settings(key,value) VALUES('dudi_seeded','2')`));
    await db.batch(ins);
  }
}

// ---------------- password & sesi ----------------
async function hashPassword(pw, saltBytes) {
  const salt = saltBytes || crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
  return `pbkdf2$100000$${b64(salt)}$${b64(bits)}`;
}
async function verifyPassword(pw, stored) {
  const [, , salt] = String(stored).split('$');
  if (!salt) return false;
  const test = await hashPassword(pw, unb64(salt));
  if (test.length !== stored.length) return false;
  let diff = 0; for (let i = 0; i < test.length; i++) diff |= test.charCodeAt(i) ^ stored.charCodeAt(i);
  return diff === 0;
}
function getCookie(req, name) {
  const c = req.headers.get('Cookie') || '';
  const m = c.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? decodeURIComponent(m[1]) : null;
}
function sessionCookie(token, maxAge, req) {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}
async function currentUser(db, req) {
  const token = getCookie(req, 'sid');
  if (!token) return null;
  const row = await db.prepare(`SELECT u.id,u.username,u.name,u.title,u.role,u.unit_slug,u.active,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?`)
    .bind(await sha256(token)).first();
  if (!row || !row.active || row.expires_at < Date.now()) return null;
  return row;
}
async function createSession(db, userId, req) {
  const token = randHex(32);
  const exp = Date.now() + SESSION_DAYS * 86400e3;
  await db.batch([
    db.prepare(`DELETE FROM sessions WHERE expires_at < ?`).bind(Date.now()),
    db.prepare(`INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?,?)`).bind(await sha256(token), userId, exp),
    db.prepare(`UPDATE users SET last_login=? WHERE id=?`).bind(now(), userId),
  ]);
  return sessionCookie(token, SESSION_DAYS * 86400, req);
}
const publicUser = (u) => u && ({ id: u.id, username: u.username, name: u.name, title: u.title || '', role: u.role, unit_slug: u.unit_slug });

// ---------------- izin akses ----------------
// admin  : semua data
// unit   : hanya data unit (jurusan/lembaga) miliknya; BKK -> lowongan, LSP -> skema
const RESOURCES = {
  posts: {
    table: 'posts', scope: 'unit', order: 'COALESCE(published_at,created_at) DESC',
    fields: { title: 200, excerpt: 400, content: 'html', cover: 300, video_url: 300, category: 30, unit_slug: 40, status: 20, featured: 'bool', published_at: 40 },
    required: ['title'],
  },
  agenda: {
    table: 'agenda', scope: 'unit', order: 'date DESC',
    fields: { title: 200, description: 2000, date: 10, end_date: 10, time: 40, location: 200, unit_slug: 40 },
    required: ['title', 'date'],
  },
  gallery: {
    table: 'gallery', scope: 'unit', order: 'id DESC',
    fields: { image: 300, caption: 300, unit_slug: 40 },
    required: ['image'],
  },
  lowongan: {
    table: 'lowongan', scope: 'bkk', order: "CASE status WHEN 'buka' THEN 0 ELSE 1 END, id DESC",
    fields: { company: 150, position: 150, location: 150, job_type: 40, majors: 200, deadline: 10, description: 5000, apply_link: 300, logo: 300, poster: 300, status: 10 },
    required: ['company', 'position'],
  },
  skema: {
    table: 'skema', scope: 'lsp', order: 'sort ASC, id ASC',
    fields: { code: 60, name: 200, major: 40, level: 60, units_count: 'int', description: 2000, sort: 'int' },
    required: ['name'],
  },
  product: {
    table: 'tefa_products', scope: 'unit', order: 'unit_slug, sort ASC, id DESC',
    fields: { name: 150, category: 60, price: 'int', price_note: 60, description: 1500, image: 300, duration: 80, badge: 20, active: 'bool', sort: 'int', unit_slug: 40 },
    required: ['name'],
  },
  program: {
    table: 'programs', scope: 'unit', order: "unit_slug, sort, id DESC",
    fields: { title: 200, summary: 400, description: 5000, period: 80, status: 20, image: 300, unit_slug: 40, sort: 'int' },
    required: ['title'],
  },
  prestasi: {
    table: 'prestasi', scope: 'unit', order: PRESTASI_ORDER,
    fields: { title: 250, field: 200, rank: 120, level: 30, level_detail: 150, date_text: 80, year: 'int', students: 3000, unit_slug: 40,
      category: 40, image: 300, images: 3000, description: 3000, featured: 'bool', sort: 'int' },
    required: ['title'],
  },
  // Fasilitas: admin & Waka Sarpras semua data; unit lain (jurusan, TEFA, lembaga) hanya fasilitas miliknya
  facility: {
    table: 'facilities', scope: 'unit', order: "CASE WHEN unit_slug='sekolah' THEN 0 ELSE 1 END, unit_slug, sort, category, name",
    fields: { name: 150, category: 30, unit_slug: 40, location: 150, quantity: 'int', capacity: 'int', area: 'int', condition: 20, description: 2000, features: 1000,
      image: 300, images: 2000, featured: 'bool', sort: 'int' },
    required: ['name'],
  },
  // DUDI: admin & BKK semua data; pengelola jurusan hanya DUDI jurusannya
  dudi: {
    table: 'dudi', scope: 'major', order: 'major, sort, name',
    fields: { name: 200, address: 400, major: 40, field: 100, website: 300, logo: 300, description: 1000, sort: 'int' },
    required: ['name'],
  },
};
// Waka Humas ikut mengurus hubungan industri: aksesnya setara BKK untuk Lowongan & DUDI
const BKK_ACCESS = new Set(['bkk', 'waka-humas']);
const isBkk = (user) => BKK_ACCESS.has(user.unit_slug);
const FAC_CATS = ['kelas', 'lab', 'tefa', 'studio', 'aula', 'olahraga', 'kreativitas', 'perpustakaan', 'ibadah', 'kesehatan', 'kantin', 'toilet', 'taman', 'kantor', 'parkir', 'lainnya'];
// pengelola yang boleh mengatur data SEMUA unit untuk sebuah tabel (selain admin)
const fullScope = (user, res) => user.role === 'admin' || (res.table === 'facilities' && user.unit_slug === 'waka-sarpras');
const dudiAll = (user) => user.role === 'admin' || isBkk(user);
const scopeOk = (user, scope) => (scope === 'bkk' ? isBkk(user) : user.unit_slug === scope);
function canUseResource(user, res) {
  if (user.role === 'admin') return true;
  if (isGuru(user)) return res.table === 'posts'; // guru hanya menulis artikel
  if (res.table === 'programs') return String(user.unit_slug || '').startsWith('waka-'); // Program Sekolah: khusus Waka
  if (res.table === 'tefa_products') return String(user.unit_slug || '').startsWith('tefa-'); // Katalog: khusus TEFA
  if (res.table === 'facilities') return fullScope(user, res) || JURUSAN.has(user.unit_slug) || /^tefa-/.test(user.unit_slug || '') || ['lsp', 'bkk'].includes(user.unit_slug); // Fasilitas: Sarpras + unit pemilik ruang
  if (res.scope === 'unit') return !!user.unit_slug;
  if (res.scope === 'major') return dudiAll(user) || JURUSAN.has(user.unit_slug);
  return scopeOk(user, res.scope);
}
function canTouchRow(user, res, row) {
  if (user.role === 'admin') return true;
  if (isGuru(user)) return res.table === 'posts' && row.author_id === user.id;
  if (fullScope(user, res)) return true;
  if (res.scope === 'unit') return row.unit_slug === user.unit_slug;
  if (res.scope === 'major') return dudiAll(user) || row.major === user.unit_slug;
  return scopeOk(user, res.scope);
}
function pickFields(res, body) {
  const out = {};
  for (const [k, rule] of Object.entries(res.fields)) {
    if (!(k in body)) continue;
    const v = body[k];
    if (rule === 'html') out[k] = cleanHtml(v);
    else if (rule === 'bool') out[k] = v ? 1 : 0;
    else if (rule === 'int') out[k] = v === '' || v == null ? null : clampInt(v, 0, -1e9, 1e9);
    else out[k] = str(v, rule);
  }
  return out;
}

// ---------------- router ----------------
export async function onRequest(ctx) {
  const { request: req, env } = ctx;
  if (!env.DB) return err('Database D1 belum terhubung. Tambahkan binding "DB" di pengaturan Cloudflare Pages.', 500);
  const db = env.DB;
  try {
    await ensureSchema(db);
    const url = new URL(req.url);
    const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    const method = req.method.toUpperCase();
    const q = url.searchParams;

    // Perlindungan CSRF: permintaan yang mengubah data wajib JSON / gambar (bukan form biasa)
    if (method !== 'GET' && method !== 'HEAD') {
      const ct = (req.headers.get('Content-Type') || '').toLowerCase();
      if (!ct.startsWith('application/json') && !ct.startsWith('image/') && !ct.startsWith('application/pdf')) return err('Content-Type tidak didukung', 415);
    }
    const body = async () => { try { return await req.json(); } catch { return {}; } };

    // ===== MEDIA (gambar) =====
    if (parts[0] === 'media' && parts[1] && method === 'GET') {
      const m = await db.prepare(`SELECT mime,data FROM media WHERE id=?`).bind(parts[1]).first();
      if (!m) return new Response('Not found', { status: 404 });
      const data = m.data instanceof ArrayBuffer ? m.data : new Uint8Array(m.data);
      return new Response(data, { headers: { 'Content-Type': m.mime, 'Cache-Control': 'public, max-age=31536000, immutable' } });
    }

    // ===== PUBLIK =====
    if (method === 'GET' && parts[0] === 'site') {
      const [s, u, counts] = await Promise.all([
        db.prepare(`SELECT key,value FROM settings`).all(),
        db.prepare(`SELECT slug,type,name,short,tagline,color,icon,logo,cover,parent,sort,CASE WHEN type='tefa' THEN phone END phone,CASE WHEN type='tefa' THEN order_note END order_note FROM units ORDER BY sort`).all(),
        db.prepare(`SELECT (SELECT COUNT(*) FROM posts WHERE status='publish') posts,
          (SELECT COUNT(*) FROM lowongan WHERE status='buka') lowongan, (SELECT COUNT(*) FROM skema) skema,
          (SELECT COUNT(DISTINCT nkey) FROM dudi) dudi, (SELECT COUNT(*) FROM prestasi) prestasi, (SELECT COUNT(*) FROM programs) programs`).first(),
      ]);
      const settings = Object.fromEntries(s.results.filter((r) => !PRIVATE_SETTINGS.includes(r.key)).map((r) => [r.key, r.value]));
      settings.ig_connected = s.results.some((r) => (r.key === 'ig_token' || r.key === 'ig_feed_url') && r.value) ? '1' : '';
      return json({ settings, units: u.results, counts }, 200, { 'Cache-Control': 'public, max-age=60' });
    }

    // ===== FEED MEDIA SOSIAL =====
    if (method === 'GET' && parts[0] === 'feeds') {
      const hdr = { 'Cache-Control': 'public, max-age=300' };
      if (parts[1] === 'youtube') {
        const url = await db.prepare(`SELECT value FROM settings WHERE key='youtube'`).first('value');
        const ch = await resolveChannelId(db, url).catch(() => '');
        if (!ch) return json({ items: [], error: 'Kanal YouTube tidak ditemukan. Isi dengan link https://www.youtube.com/channel/UC…' }, 200, hdr);
        try { return json({ channelId: ch, ...(await cachedFeed(db, 'yt:' + ch, () => loadYouTube(ch))) }, 200, hdr); }
        catch (e) { return json({ channelId: ch, items: [], error: 'Feed YouTube belum tersedia: ' + e.message }, 200, hdr); }
      }
      if (parts[1] === 'instagram') {
        try { return json(await cachedFeed(db, 'ig', () => loadInstagram(db)), 200, hdr); }
        catch (e) { return json({ items: [], configured: true, error: 'Feed Instagram belum tersedia.' }, 200, hdr); }
      }
      if (parts[1] === 'ig-img') { // perantara gambar Instagram (hanya dari server CDN Instagram)
        let u; try { u = new URL(q.get('u') || ''); } catch { return err('URL tidak valid'); }
        if (u.protocol !== 'https:' || !IG_IMG_HOST.test(u.hostname)) return err('Host tidak diizinkan', 403);
        const r = await fetch(u.toString(), { cf: { cacheTtl: 86400, cacheEverything: true } });
        if (!r.ok) return new Response('Not found', { status: 404 });
        return new Response(r.body, { headers: { 'Content-Type': r.headers.get('Content-Type') || 'image/jpeg', 'Cache-Control': 'public, max-age=86400' } });
      }
    }

    if (method === 'GET' && parts[0] === 'units' && parts[1]) {
      const unit = await db.prepare(`SELECT * FROM units WHERE slug=?`).bind(parts[1]).first();
      if (!unit) return err('Unit tidak ditemukan', 404);
      return json({ unit }, 200, { 'Cache-Control': 'public, max-age=60' });
    }

    if (method === 'GET' && parts[0] === 'posts') {
      if (parts[1]) {
        const post = await db.prepare(`SELECT * FROM posts WHERE slug=? AND status='publish'`).bind(parts[1]).first();
        if (!post) return err('Berita tidak ditemukan', 404);
        ctx.waitUntil(db.prepare(`UPDATE posts SET views=views+1 WHERE id=?`).bind(post.id).run());
        const guruPost = GURU_CATS.includes(post.category);
        const related = await db.prepare(`SELECT slug,title,cover,video_url,category,unit_slug,published_at FROM posts
          WHERE status='publish' AND id<>? AND ${guruPost ? `category IN ('opini','tips','artikel')` : 'unit_slug=?'} ORDER BY published_at DESC LIMIT 3`).bind(...(guruPost ? [post.id] : [post.id, post.unit_slug])).all();
        if (guruPost && post.author_id && (await guruFlags(db)).enabled) post.author_profile = await db.prepare(`SELECT p.slug FROM teacher_profiles p JOIN users u ON u.id=p.user_id WHERE p.user_id=? AND ${PUBLIC_PROFILE}`).bind(post.author_id).first('slug');
        delete post.review_note; delete post.reviewed_by; delete post.reviewed_at; delete post.submitted_at;
        return json({ post, related: related.results });
      }
      const where = [`status='publish'`]; const args = [];
      if (q.get('unit')) { where.push('unit_slug=?'); args.push(q.get('unit')); }
      if (q.get('category') === 'tulisan-guru') where.push(`category IN ('opini','tips','artikel')`);
      else if (q.get('category') === 'kabar') where.push(`category NOT IN ('opini','tips','artikel')`); // berita & kegiatan tanpa tulisan guru
      else if (q.get('category')) { where.push('category=?'); args.push(q.get('category')); }
      if (q.get('featured')) where.push('featured=1');
      if (q.get('q')) { where.push('(title LIKE ? OR excerpt LIKE ?)'); args.push(`%${q.get('q')}%`, `%${q.get('q')}%`); }
      const limit = clampInt(q.get('limit'), 9, 1, 50), page = clampInt(q.get('page'), 1, 1, 9999);
      const w = where.join(' AND ');
      const [rows, total] = await Promise.all([
        db.prepare(`SELECT id,slug,title,excerpt,cover,video_url,category,unit_slug,featured,views,author_name,author_title,published_at FROM posts WHERE ${w}
          ORDER BY published_at DESC LIMIT ? OFFSET ?`).bind(...args, limit, (page - 1) * limit).all(),
        db.prepare(`SELECT COUNT(*) n FROM posts WHERE ${w}`).bind(...args).first(),
      ]);
      return json({ items: rows.results, total: total.n, page, pages: Math.max(1, Math.ceil(total.n / limit)) });
    }

    if (method === 'GET' && parts[0] === 'agenda') {
      const where = ['1=1']; const args = [];
      if (q.get('unit')) { where.push('unit_slug=?'); args.push(q.get('unit')); }
      const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); // WIB
      let order = 'date DESC';
      if (q.get('upcoming')) { where.push('COALESCE(end_date,date)>=?'); args.push(today); order = 'date ASC'; }
      if (q.get('past')) { where.push('COALESCE(end_date,date)<?'); args.push(today); }
      const limit = clampInt(q.get('limit'), 20, 1, 100);
      const rows = await db.prepare(`SELECT * FROM agenda WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ?`).bind(...args, limit).all();
      return json({ items: rows.results, today });
    }

    if (method === 'GET' && parts[0] === 'gallery') {
      const where = ['1=1']; const args = [];
      if (q.get('unit')) { where.push('unit_slug=?'); args.push(q.get('unit')); }
      const limit = clampInt(q.get('limit'), 24, 1, 60), page = clampInt(q.get('page'), 1, 1, 9999);
      const [rows, total] = await Promise.all([
        db.prepare(`SELECT id,image,caption,unit_slug,created_at FROM gallery WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ? OFFSET ?`).bind(...args, limit, (page - 1) * limit).all(),
        db.prepare(`SELECT COUNT(*) n FROM gallery WHERE ${where.join(' AND ')}`).bind(...args).first(),
      ]);
      return json({ items: rows.results, total: total.n, page, pages: Math.max(1, Math.ceil(total.n / limit)) });
    }

    if (method === 'GET' && parts[0] === 'sarpras' && !parts[1]) {
      const [a, b, meta, user] = await Promise.all([
        db.prepare(`SELECT ${SARPRAS_COLS.join(',')} FROM sarpras_assets ORDER BY updated_at DESC, id DESC LIMIT 5000`).all(),
        db.prepare(`SELECT id,type,no_surat,pihak1,pihak2,asset_name,qty,date,file,file_link,updated_at FROM sarpras_bast ORDER BY date DESC, updated_at DESC LIMIT 2000`).all(),
        sarprasMeta(db), currentUser(db, req),
      ]);
      return json({ assets: a.results, bast: b.results, ...meta, canEdit: canSarpras(user), user: user ? { name: user.name } : null }, 200, { 'Cache-Control': 'no-store' });
    }

    if (method === 'GET' && parts[0] === 'lowongan') {
      const where = ['1=1']; const args = [];
      if (q.get('status')) { where.push('status=?'); args.push(q.get('status')); }
      if (q.get('major')) { where.push(`(','||majors||',' LIKE ? OR majors='' OR majors IS NULL)`); args.push(`%,${q.get('major')},%`); }
      const limit = clampInt(q.get('limit'), 50, 1, 100);
      const rows = await db.prepare(`SELECT * FROM lowongan WHERE ${where.join(' AND ')} ORDER BY ${RESOURCES.lowongan.order} LIMIT ?`).bind(...args, limit).all();
      return json({ items: rows.results });
    }

    if (method === 'GET' && parts[0] === 'program') {
      const where = ['1=1']; const args = [];
      if (q.get('unit')) { where.push('unit_slug=?'); args.push(q.get('unit')); }
      const rows = await db.prepare(`SELECT * FROM programs WHERE ${where.join(' AND ')} ORDER BY CASE status WHEN 'berjalan' THEN 0 WHEN 'rencana' THEN 1 ELSE 2 END, sort, id DESC LIMIT 300`).bind(...args).all();
      return json({ items: rows.results }, 200, { 'Cache-Control': 'public, max-age=60' });
    }

    // Katalog produk & layanan TEFA (publik)
    if (method === 'GET' && parts[0] === 'produk') {
      const where = ['p.active=1']; const args = [];
      if (q.get('unit')) { where.push('p.unit_slug=?'); args.push(q.get('unit')); }
      if (q.get('cat')) { where.push('p.category=?'); args.push(q.get('cat')); }
      if (q.get('q')) { where.push('(p.name LIKE ? OR p.description LIKE ? OR p.category LIKE ?)'); const k = '%' + str(q.get('q'), 60) + '%'; args.push(k, k, k); }
      const rows = await db.prepare(`SELECT p.id,p.unit_slug,p.name,p.category,p.price,p.price_note,p.description,p.image,p.duration,p.badge FROM tefa_products p
        JOIN units u ON u.slug=p.unit_slug WHERE ${where.join(' AND ')} ORDER BY u.sort, p.sort ASC, p.id DESC LIMIT 500`).bind(...args).all();
      return json({ items: rows.results }, 200, { 'Cache-Control': 'public, max-age=60' });
    }

    if (method === 'GET' && parts[0] === 'prestasi') {
      const where = ['1=1']; const args = [];
      if (q.get('unit')) { where.push('unit_slug=?'); args.push(q.get('unit')); }
      if (q.get('level')) { where.push('level=?'); args.push(q.get('level')); }
      if (q.get('featured')) where.push("(featured=1 OR level IN ('Internasional','Nasional'))");
      const limit = clampInt(q.get('limit'), 300, 1, 500);
      const [rows, per] = await Promise.all([
        db.prepare(`SELECT * FROM prestasi WHERE ${where.join(' AND ')} ORDER BY ${q.get('featured') ? "featured DESC, CASE level WHEN 'Internasional' THEN 0 WHEN 'Nasional' THEN 1 ELSE 2 END, " : ''}${PRESTASI_ORDER} LIMIT ?`).bind(...args, limit).all(),
        db.prepare(`SELECT level, COUNT(*) n FROM prestasi GROUP BY level`).all(),
      ]);
      return json({ items: rows.results, perLevel: Object.fromEntries(per.results.map((r) => [r.level, r.n])) }, 200, { 'Cache-Control': 'public, max-age=60' });
    }

    if (method === 'GET' && parts[0] === 'fasilitas') {
      const where = ['1=1']; const args = [];
      if (q.get('unit')) { where.push('unit_slug=?'); args.push(q.get('unit')); }
      if (q.get('category')) { where.push('category=?'); args.push(q.get('category')); }
      const rows = await db.prepare(`SELECT id,name,category,unit_slug,location,quantity,capacity,area,condition,description,features,image,images,featured FROM facilities WHERE ${where.join(' AND ')}
        ORDER BY featured DESC, CASE WHEN unit_slug='sekolah' THEN 0 ELSE 1 END, sort, name LIMIT 500`).bind(...args).all();
      return json({ items: rows.results }, 200, { 'Cache-Control': 'public, max-age=60' });
    }

    if (method === 'GET' && parts[0] === 'dudi') {
      const where = ['1=1']; const args = [];
      if (q.get('major')) { where.push('major=?'); args.push(q.get('major')); }
      if (q.get('q')) { where.push('(name LIKE ? OR address LIKE ? OR field LIKE ?)'); args.push(...Array(3).fill(`%${q.get('q')}%`)); }
      const [rows, per] = await Promise.all([
        db.prepare(`SELECT id,name,address,major,field,website,logo,description FROM dudi WHERE ${where.join(' AND ')} ORDER BY major, sort, name LIMIT 500`).bind(...args).all(),
        db.prepare(`SELECT major, COUNT(*) n FROM dudi GROUP BY major`).all(),
      ]);
      return json({ items: rows.results, perMajor: Object.fromEntries(per.results.map((r) => [r.major, r.n])) }, 200, { 'Cache-Control': 'public, max-age=60' });
    }

    if (method === 'GET' && parts[0] === 'skema') {
      const where = ['1=1']; const args = [];
      if (q.get('major')) { where.push('major=?'); args.push(q.get('major')); }
      const rows = await db.prepare(`SELECT * FROM skema WHERE ${where.join(' AND ')} ORDER BY sort, id`).bind(...args).all();
      return json({ items: rows.results });
    }

    // ===== PROFIL GURU (publik) =====
    if (method === 'GET' && parts[0] === 'guru') {
      const flags = await guruFlags(db);
      if (!parts[1]) {
        if (!flags.enabled) return json({ disabled: true, items: [] }, 200, { 'Cache-Control': 'no-store' });
        // Semua akun guru aktif tampil. Isi profil (foto, bidang, keahlian) hanya dikirim untuk profil yang dipublikasikan;
        // profil privat cukup nama & jabatan dari akun (sudah tampil sebagai penulis artikel).
        const rows = (await db.prepare(`SELECT u.id,u.name,u.title,p.slug,p.full_name,p.position,p.unit_slug,p.subjects,p.photo,p.skills,
          CASE WHEN p.visibility='public' AND p.hidden=0 THEN 1 ELSE 0 END pub
          FROM users u LEFT JOIN teacher_profiles p ON p.user_id=u.id WHERE u.role='guru' AND u.active=1`).all()).results;
        const items = rows.map((r) => (r.pub
          ? { public: 1, slug: r.slug, full_name: r.full_name, position: r.position, unit_slug: r.unit_slug, subjects: r.subjects, photo: r.photo, skills: r.skills }
          : { public: 0, key: r.id, full_name: r.name || 'Guru SMKN 8 Surabaya', position: r.title || '' }))
          .sort((x, y) => y.public - x.public || x.full_name.localeCompare(y.full_name, 'id', { sensitivity: 'base' }));
        return json({ items, publicCount: items.filter((x) => x.public).length }, 200, { 'Cache-Control': 'public, max-age=60' });
      }
      const p = await db.prepare(`SELECT p.*, u.active, u.role FROM teacher_profiles p JOIN users u ON u.id=p.user_id WHERE p.slug=?`).bind(parts[1]).first();
      const okUser = p && !p.hidden && p.active && p.role === 'guru';
      const pub = flags.enabled && okUser && p.visibility === 'public';
      const shared = !pub && flags.share && okUser && shareValid(p, q.get('k')); // tautan khusus dari pemilik profil privat
      let preview = false;
      if (p && !pub && !shared) { // pemilik profil & admin tetap dapat melihat pratinjau
        const me = await currentUser(db, req);
        preview = !!me && (me.id === p.user_id || me.role === 'admin');
      }
      if (!p || (!pub && !shared && !preview)) return err(flags.enabled ? 'Profil guru tidak ditemukan, diprivat, atau tautannya sudah tidak berlaku.' : 'Halaman Profil Guru sedang tidak ditampilkan.', 404);
      const posts = await db.prepare(`SELECT slug,title,category,cover,published_at FROM posts WHERE author_id=? AND status='publish' ORDER BY published_at DESC LIMIT 6`).bind(p.user_id).all();
      const out = profileOut(p);
      delete out.user_id; delete out.active; delete out.role; delete out.share_token; delete out.share_expires; delete out.share_created;
      if (!preview) delete out.hidden;
      return json({ profile: out, posts: posts.results, preview: preview && !pub, shared, enabled: flags.enabled }, 200, { 'Cache-Control': pub ? 'public, max-age=60' : 'no-store', ...(pub ? {} : { 'X-Robots-Tag': 'noindex' }) });
    }

    if (method === 'POST' && parts[0] === 'pesan') {
      const b = await body();
      if (b.website) return json({ ok: true }); // honeypot anti-spam
      const name = str(b.name, 100), message = str(b.message, 3000);
      if (!name || message.length < 5) return err('Nama dan pesan wajib diisi.');
      const msg = { name, email: str(b.email, 120), phone: str(b.phone, 30), subject: str(b.subject, 150), message };
      await db.prepare(`INSERT INTO messages(name,email,phone,subject,message,created_at) VALUES(?,?,?,?,?,?)`)
        .bind(msg.name, msg.email, msg.phone, msg.subject, msg.message, now()).run();
      ctx.waitUntil(sendNotif(env, db, msg).catch(() => {})); // kirim email di belakang layar
      return json({ ok: true });
    }

    // ===== AUTENTIKASI =====
    if (parts[0] === 'auth') {
      const action = parts[1];
      if (action === 'status' && method === 'GET') {
        const n = await db.prepare(`SELECT COUNT(*) n FROM users`).first();
        return json({ needsSetup: n.n === 0, user: publicUser(await currentUser(db, req)) });
      }
      if (action === 'setup' && method === 'POST') {
        const n = await db.prepare(`SELECT COUNT(*) n FROM users`).first();
        if (n.n > 0) return err('Akun admin sudah dibuat.', 403);
        const b = await body();
        const username = str(b.username, 40).toLowerCase(), password = String(b.password || '');
        if (!/^[a-z0-9._-]{3,40}$/.test(username)) return err('Username 3–40 karakter: huruf kecil, angka, titik, strip.');
        if (password.length < 8) return err('Password minimal 8 karakter.');
        const r = await db.prepare(`INSERT INTO users(username,name,password,role,created_at) VALUES(?,?,?,'admin',?)`)
          .bind(username, str(b.name, 100) || 'Administrator', await hashPassword(password), now()).run();
        const cookie = await createSession(db, r.meta.last_row_id, req);
        return json({ ok: true }, 200, { 'Set-Cookie': cookie });
      }
      if (action === 'login' && method === 'POST') {
        const b = await body();
        const username = str(b.username, 40).toLowerCase();
        const since = Date.now() - 15 * 60e3;
        const fails = await db.prepare(`SELECT COUNT(*) n FROM login_attempts WHERE username=? AND ts>?`).bind(username, since).first();
        if (fails.n >= 8) return err('Terlalu banyak percobaan. Coba lagi 15 menit lagi.', 429);
        const u = await db.prepare(`SELECT * FROM users WHERE username=?`).bind(username).first();
        if (!u || !u.active || !(await verifyPassword(String(b.password || ''), u.password))) {
          await db.prepare(`INSERT INTO login_attempts(username,ts) VALUES(?,?)`).bind(username, Date.now()).run();
          return err('Username atau password salah.', 401);
        }
        await db.prepare(`DELETE FROM login_attempts WHERE username=? OR ts<?`).bind(username, since).run();
        const cookie = await createSession(db, u.id, req);
        return json({ ok: true, user: publicUser(u) }, 200, { 'Set-Cookie': cookie });
      }
      if (action === 'logout' && method === 'POST') {
        const t = getCookie(req, 'sid');
        if (t) await db.prepare(`DELETE FROM sessions WHERE token=?`).bind(await sha256(t)).run();
        return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', 0, req) });
      }
    }

    // ===== ADMIN (wajib login) =====
    const user = await currentUser(db, req);
    if (!user) return err('Silakan login terlebih dahulu.', 401);
    const isAdmin = user.role === 'admin';

    if (parts[0] === 'auth' && parts[1] === 'me') return json({ user: publicUser(user) });
    if (parts[0] === 'auth' && parts[1] === 'password' && method === 'POST') {
      const b = await body();
      const full = await db.prepare(`SELECT password FROM users WHERE id=?`).bind(user.id).first();
      if (!(await verifyPassword(String(b.old || ''), full.password))) return err('Password lama salah.');
      if (String(b.new || '').length < 8) return err('Password baru minimal 8 karakter.');
      await db.prepare(`UPDATE users SET password=? WHERE id=?`).bind(await hashPassword(String(b.new)), user.id).run();
      return json({ ok: true });
    }

    // Upload gambar (badan permintaan = file gambar mentah)
    if (parts[0] === 'media' && method === 'POST') {
      const mime = (req.headers.get('Content-Type') || '').split(';')[0];
      if (!/^image\/(jpeg|png|webp|gif)$/.test(mime) && !(mime === 'application/pdf' && canSarpras(user))) return err('Format gambar harus JPG, PNG, WEBP, atau GIF.');
      const buf = await req.arrayBuffer();
      if (buf.byteLength > MAX_MEDIA_BYTES) return err('Ukuran gambar terlalu besar (maks ±1,9 MB setelah dikompres).');
      const forProfile = q.get('for') === 'profil' && isGuru(user);
      if (forProfile) { // batas gambar profil guru (foto + bukti); gambar yang tidak terpakai dibersihkan dulu
        const p = await db.prepare(`SELECT photo,data FROM teacher_profiles WHERE user_id=?`).bind(user.id).first();
        const n = await db.prepare(`SELECT COUNT(*) n FROM media WHERE created_by=? AND unit_slug=?`).bind(user.id, PROFILE_MEDIA_TAG).first('n');
        if (n >= MAX_PROFILE_IMAGES + 1) {
          // hanya gambar lama (>12 jam) yang tidak dipakai; gambar yang baru diunggah tapi belum disimpan tetap aman
          await cleanProfileMedia(db, user.id, profileImages(p), new Date(Date.now() - 12 * 3600e3).toISOString());
          const n2 = await db.prepare(`SELECT COUNT(*) n FROM media WHERE created_by=? AND unit_slug=?`).bind(user.id, PROFILE_MEDIA_TAG).first('n');
          if (n2 >= MAX_PROFILE_IMAGES + 1) return err(`Batas gambar profil sudah tercapai (foto profil + ${MAX_PROFILE_IMAGES} gambar bukti). Hapus gambar yang tidak perlu, simpan profil, lalu coba lagi — atau gunakan tautan bukti (Google Drive, dll).`);
        }
      }
      const id = randHex(12);
      await db.prepare(`INSERT INTO media(id,mime,data,size,unit_slug,created_by,created_at) VALUES(?,?,?,?,?,?,?)`)
        .bind(id, mime, buf, buf.byteLength, forProfile ? PROFILE_MEDIA_TAG : user.unit_slug || 'sekolah', user.id, now()).run();
      return json({ ok: true, url: `/api/media/${id}` });
    }

    if (parts[0] === 'sarpras') return handleSarpras(db, req, parts, method, user, body);
    if (parts[0] !== 'admin') return err('Endpoint tidak ditemukan', 404);
    const area = parts[1];

    // Dashboard ringkas
    if (area === 'dashboard' && method === 'GET') {
      if (isGuru(user)) {
        const rows = (await db.prepare(`SELECT status, COUNT(*) n, COALESCE(SUM(views),0) v FROM posts WHERE author_id=? GROUP BY status`).bind(user.id).all()).results;
        const by = Object.fromEntries(rows.map((r) => [r.status, r.n]));
        const recent = await db.prepare(`SELECT id,slug,title,category,status,review_note,submitted_at,published_at,views FROM posts WHERE author_id=? ORDER BY COALESCE(updated_at,created_at) DESC LIMIT 6`).bind(user.id).all();
        const prof = await db.prepare(`SELECT slug,visibility,hidden,photo,full_name,position,bio,skills,data FROM teacher_profiles WHERE user_id=?`).bind(user.id).first();
        const profile = prof ? { slug: prof.slug, visibility: prof.visibility, hidden: prof.hidden, completeness: completeness(prof), enabled: (await guruFlags(db)).enabled } : null;
        await autoArchive(db);
        const notifs = (await db.prepare(`SELECT id,kind,title,body,link,created_at FROM notifications WHERE user_id=? AND read_at IS NULL ORDER BY id DESC LIMIT 5`).bind(user.id).all()).results;
        const notif = (await db.prepare(`SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL`).bind(user.id).first('n')) || 0;
        return json({ guru: true, profile, notif, notifs, draft: by.draft || 0, review: by.review || 0, ditolak: by.ditolak || 0, arsip: by.arsip || 0, publish: by.publish || 0, views: rows.reduce((a, r) => a + r.v, 0), recent: recent.results });
      }
      const scope = isAdmin ? '' : ' WHERE unit_slug=?';
      const a = isAdmin ? [] : [user.unit_slug];
      const one = (sql) => db.prepare(sql).bind(...a).first().then((r) => r.n);
      const [posts, agenda, gallery, views] = await Promise.all([
        one(`SELECT COUNT(*) n FROM posts${scope}`), one(`SELECT COUNT(*) n FROM agenda${scope}`),
        one(`SELECT COUNT(*) n FROM gallery${scope}`), one(`SELECT COALESCE(SUM(views),0) n FROM posts${scope}`),
      ]);
      const recent = await db.prepare(`SELECT id,title,status,unit_slug,published_at,views FROM posts${scope} ORDER BY id DESC LIMIT 6`).bind(...a).all();
      const extra = {};
      if (isAdmin) {
        extra.users = (await db.prepare(`SELECT COUNT(*) n FROM users`).first()).n;
        extra.backup_last = (await db.prepare(`SELECT created_at FROM backup_log WHERE kind='unduh' ORDER BY id DESC LIMIT 1`).first('created_at')) || null;
        extra.backup_interval = clampInt(await db.prepare(`SELECT value FROM settings WHERE key='backup_interval'`).first('value'), 7, 1, 90);
      }
      extra.notif = (await db.prepare(`SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL`).bind(user.id).first('n')) || 0;
      if (canReview(user)) extra.pending = (await db.prepare(`SELECT COUNT(*) n FROM posts WHERE (status='review' OR rev_state='review') AND author_id IN (SELECT id FROM users WHERE role='guru')`).first()).n;
      if (canMessages(user)) extra.unread = (await db.prepare(`SELECT COUNT(*) n FROM messages WHERE is_read=0`).first()).n;
      if (isAdmin || isBkk(user)) extra.lowongan = (await db.prepare(`SELECT COUNT(*) n FROM lowongan WHERE status='buka'`).first()).n;
      if (isAdmin || user.unit_slug === 'lsp') extra.skema = (await db.prepare(`SELECT COUNT(*) n FROM skema`).first()).n;
      return json({ posts, agenda, gallery, views, recent: recent.results, ...extra });
    }

    // Profil unit (jurusan / lembaga)
    if (area === 'units') {
      if (method === 'GET' && !parts[2]) {
        const rows = await db.prepare(`SELECT slug,type,name,short,color,logo,parent,sort FROM units ORDER BY sort`).all();
        return json({ items: isAdmin ? rows.results : rows.results.filter((r) => r.slug === user.unit_slug) });
      }
      const slug = parts[2];
      if (!isAdmin && slug !== user.unit_slug) return err('Anda tidak memiliki akses ke unit ini.', 403);
      if (method === 'GET') return json({ unit: await db.prepare(`SELECT * FROM units WHERE slug=?`).bind(slug).first() });
      if (method === 'PUT') {
        const b = await body();
        const F = { name: 120, short: 20, tagline: 250, color: 9, logo: 300, cover: 300, description: 5000, visi: 2000, misi: 4000,
          kompetensi: 4000, prospek: 4000, video: 300, head_name: 120, head_title: 120, head_photo: 300, phone: 40, email: 120, instagram: 60,
          hours: 200, address: 200, order_note: 400 };
        const sets = [], args = [];
        for (const [k, max] of Object.entries(F)) if (k in b) { sets.push(`${k}=?`); args.push(str(b[k], max)); }
        if (b.color && !/^#[0-9a-fA-F]{6}$/.test(b.color)) return err('Warna harus format hex, mis. #1E5AA8');
        if (!sets.length) return err('Tidak ada perubahan.');
        await db.prepare(`UPDATE units SET ${sets.join(',')}, updated_at=? WHERE slug=?`).bind(...args, now(), slug).run();
        return json({ ok: true });
      }
    }

    // Backup & pemulihan (khusus admin)
    if (area === 'backup') {
      if (!isAdmin) return err('Khusus admin.', 403);
      return handleBackup(db, parts, method, q, user, body);
    }

    // Pengaturan situs (khusus admin)
    if (area === 'settings') {
      if (!isAdmin) return err('Khusus admin.', 403);
      if (method === 'GET') {
        const s = await db.prepare(`SELECT key,value FROM settings`).all();
        const out = Object.fromEntries(s.results.filter((r) => r.key !== 'ig_token_refreshed').map((r) => [r.key, r.value]));
        out.ig_token = out.ig_token ? '••••••' + out.ig_token.slice(-4) : '';
        return json({ settings: out, notif: { ready: !!env.RESEND_API_KEY, last: out.notif_last || '' } });
      }
      if (method === 'PUT') {
        const b = await body();
        if ('ig_token' in b && String(b.ig_token).startsWith('••••••')) delete b.ig_token; // tidak diubah
        const stmts = Object.keys(DEFAULT_SETTINGS).filter((k) => k in b)
          .map((k) => db.prepare(`INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)`).bind(k, str(b[k], 8000)));
        if ('ig_token' in b || 'ig_feed_url' in b) stmts.push(db.prepare(`DELETE FROM settings WHERE key='ig_token_refreshed'`), db.prepare(`DELETE FROM cache WHERE key='ig'`));
        if ('youtube' in b) stmts.push(db.prepare(`DELETE FROM cache WHERE key LIKE 'yt:%'`));
        if (stmts.length) await db.batch(stmts);
        return json({ ok: true });
      }
    }

    // Uji kirim email notifikasi (khusus admin)
    if (area === 'notif-test' && method === 'POST') {
      if (!isAdmin) return err('Khusus admin.', 403);
      try { await sendNotif(env, db, { name: user.name || user.username, email: '', phone: '', subject: 'Uji coba notifikasi', message: 'Ini email uji coba dari Panel Admin website. Bila email ini diterima, notifikasi pesan masuk sudah berjalan.' }, true); }
      catch (e) { return err(e.message, 400); }
      return json({ ok: true });
    }

    // Pengguna (khusus admin)
    if (area === 'users') {
      if (!isAdmin) return err('Khusus admin.', 403);
      const id = parts[2] ? clampInt(parts[2], 0, 0, 1e12) : null;
      if (method === 'GET') {
        const rows = await db.prepare(`SELECT id,username,name,title,role,unit_slug,active,created_at,last_login FROM users ORDER BY role, unit_slug, name, username`).all();
        return json({ items: rows.results });
      }
      if (method === 'DELETE' && id) {
        if (id === user.id) return err('Anda tidak dapat menghapus akun sendiri.');
        await db.batch([db.prepare(`DELETE FROM sessions WHERE user_id=?`).bind(id), db.prepare(`DELETE FROM users WHERE id=?`).bind(id),
          db.prepare(`DELETE FROM teacher_profiles WHERE user_id=?`).bind(id), db.prepare(`DELETE FROM media WHERE created_by=? AND unit_slug=?`).bind(id, PROFILE_MEDIA_TAG)]);
        return json({ ok: true });
      }
      const b = await body();
      // Tambah banyak akun guru sekaligus
      if (parts[2] === 'bulk' && method === 'POST') {
        const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 300);
        const taken = new Set((await db.prepare(`SELECT username FROM users`).all()).results.map((r) => r.username));
        const created = [], skipped = [];
        const words = 'abcdefghjkmnpqrstuvwxyz', digits = '23456789';
        const genPass = () => { const r = crypto.getRandomValues(new Uint8Array(8)); return Array.from(r, (x, i) => (i < 5 ? words[x % words.length] : digits[x % digits.length])).join(''); };
        for (const r of rows) {
          const name = str(r.name, 100); if (!name) continue;
          let username = str(r.username, 40).toLowerCase();
          if (!username) {
            const parts2 = name.toLowerCase().replace(/,.*$/, '').replace(/\b[a-z]{1,4}\.\s*/g, ' ').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 1);
            username = (parts2.slice(0, 2).join('.') || 'guru').slice(0, 30);
          }
          if (!/^[a-z0-9._-]{3,40}$/.test(username)) { skipped.push({ name, reason: 'username tidak valid' }); continue; }
          let u = username, n = 1; while (taken.has(u)) u = `${username}${++n}`;
          const password = String(r.password || '').length >= 8 ? String(r.password) : genPass();
          await db.prepare(`INSERT INTO users(username,name,title,password,role,unit_slug,active,created_at) VALUES(?,?,?,?,'guru',NULL,1,?)`)
            .bind(u, name, str(r.title, 100) || null, await hashPassword(password), now()).run();
          taken.add(u); created.push({ name, username: u, password, title: str(r.title, 100) });
        }
        return json({ ok: true, created, skipped });
      }
      const role = ROLES.includes(b.role) ? b.role : 'unit';
      const unit = role === 'unit' ? str(b.unit_slug, 40) : null;
      if (role === 'unit' && !(await db.prepare(`SELECT slug FROM units WHERE slug=?`).bind(unit).first())) return err('Pilih unit (jurusan/lembaga) untuk pengguna ini.');
      if (method === 'POST') {
        const username = str(b.username, 40).toLowerCase();
        if (!/^[a-z0-9._-]{3,40}$/.test(username)) return err('Username 3–40 karakter: huruf kecil, angka, titik, strip.');
        if (String(b.password || '').length < 8) return err('Password minimal 8 karakter.');
        if (await db.prepare(`SELECT id FROM users WHERE username=?`).bind(username).first()) return err('Username sudah dipakai.');
        await db.prepare(`INSERT INTO users(username,name,title,password,role,unit_slug,active,created_at) VALUES(?,?,?,?,?,?,1,?)`)
          .bind(username, str(b.name, 100), str(b.title, 100) || null, await hashPassword(String(b.password)), role, unit, now()).run();
        return json({ ok: true });
      }
      if (method === 'PUT' && id) {
        if (id === user.id && (role !== 'admin' || !b.active)) return err('Anda tidak dapat menurunkan atau menonaktifkan akun Anda sendiri.');
        await db.prepare(`UPDATE users SET name=?, title=?, role=?, unit_slug=?, active=? WHERE id=?`).bind(str(b.name, 100), str(b.title, 100) || null, role, unit, b.active ? 1 : 0, id).run();
        if (role === 'guru') await db.prepare(`UPDATE posts SET author_name=?, author_title=? WHERE author_id=?`).bind(str(b.name, 100), str(b.title, 100) || null, id).run();
        if (b.password) {
          if (String(b.password).length < 8) return err('Password minimal 8 karakter.');
          await db.batch([
            db.prepare(`UPDATE users SET password=? WHERE id=?`).bind(await hashPassword(String(b.password)), id),
            db.prepare(`DELETE FROM sessions WHERE user_id=?`).bind(id),
          ]);
        }
        if (!b.active) await db.prepare(`DELETE FROM sessions WHERE user_id=?`).bind(id).run();
        return json({ ok: true });
      }
    }

    // Profil / CV milik guru yang sedang login
    if (area === 'profil') {
      if (!isGuru(user)) return err('Profil/CV hanya untuk akun guru.', 403);
      const cur = await ensureProfile(db, user);
      if (method === 'GET') {
        const imgs = (await db.prepare(`SELECT COUNT(*) n FROM media WHERE created_by=? AND unit_slug=?`).bind(user.id, PROFILE_MEDIA_TAG).first('n'));
        const out = profileOut(cur); delete out.share_token; delete out.share_expires; delete out.share_created;
        return json({ profile: { ...out, completeness: completeness(cur) }, maxImages: MAX_PROFILE_IMAGES, mediaCount: imgs, share: shareInfo(cur), flags: await guruFlags(db) });
      }
      // Tautan khusus untuk membagikan profil privat ke orang tertentu
      if (parts[2] === 'share' && method === 'POST') {
        const b = await body();
        if (b.action === 'revoke') {
          await db.prepare(`UPDATE teacher_profiles SET share_token=NULL, share_expires=NULL, share_created=NULL WHERE user_id=?`).bind(user.id).run();
          return json({ ok: true, share: null });
        }
        if (!(await guruFlags(db)).share) return err('Fitur bagikan tautan profil sedang dinonaktifkan admin sekolah.', 403);
        const days = [1, 7, 30, 90].includes(Number(b.days)) ? Number(b.days) : 7;
        const token = randHex(16), exp = new Date(Date.now() + days * 864e5).toISOString();
        await db.prepare(`UPDATE teacher_profiles SET share_token=?, share_expires=?, share_created=? WHERE user_id=?`).bind(token, exp, now(), user.id).run();
        return json({ ok: true, share: { token, expires: exp, created: now() } });
      }
      if (method === 'PUT') {
        const p = cleanProfile(await body());
        if (!p.full_name) return err('Nama lengkap wajib diisi.');
        const used = profileImages(p);
        if (used.size - (p.photo ? 1 : 0) > MAX_PROFILE_IMAGES) return err(`Maksimal ${MAX_PROFILE_IMAGES} gambar bukti per profil. Gunakan tautan untuk bukti lainnya.`);
        // gambar hanya boleh milik guru ini sendiri
        for (const u of used) {
          const own = await db.prepare(`SELECT created_by FROM media WHERE id=?`).bind(u.split('/').pop()).first('created_by');
          if (own !== user.id) return err('Ada gambar yang tidak valid. Silakan unggah ulang gambar tersebut.');
        }
        const pubAt = p.visibility === 'public' ? (cur.published_at || now()) : cur.published_at;
        await db.prepare(`UPDATE teacher_profiles SET full_name=?,position=?,unit_slug=?,subjects=?,bio=?,skills=?,email=?,photo=?,visibility=?,links=?,data=?,updated_at=?,published_at=? WHERE user_id=?`)
          .bind(p.full_name, p.position, p.unit_slug, p.subjects, p.bio, p.skills, p.email, p.photo, p.visibility, p.links, p.data, now(), pubAt, user.id).run();
        const removed = await cleanProfileMedia(db, user.id, used);
        const saved = await db.prepare(`SELECT * FROM teacher_profiles WHERE user_id=?`).bind(user.id).first();
        const out = profileOut(saved); delete out.share_token; delete out.share_expires; delete out.share_created;
        return json({ ok: true, removed, profile: { ...out, completeness: completeness(saved) } });
      }
    }

    // Admin: daftar semua profil guru + sembunyikan profil yang tidak pantas
    if (area === 'profil-guru') {
      if (!isAdmin) return err('Khusus admin.', 403);
      if (method === 'GET') {
        const rows = await db.prepare(`SELECT u.id user_id,u.username,u.name,u.title,u.active,p.slug,p.full_name,p.position,p.unit_slug,p.photo,p.visibility,p.hidden,p.updated_at,p.data,p.bio,p.skills
          ,p.share_token,p.share_expires FROM users u LEFT JOIN teacher_profiles p ON p.user_id=u.id WHERE u.role='guru' ORDER BY COALESCE(p.full_name,u.name,u.username) COLLATE NOCASE`).all();
        return json({ flags: await guruFlags(db), items: rows.results.map((r) => { const c = r.slug ? completeness(r) : 0; const shared = !!shareInfo(r); delete r.data; delete r.bio; delete r.skills; delete r.share_token; delete r.share_expires; return { ...r, completeness: c, shared }; }) });
      }
      const uid = clampInt(parts[2], 0, 0, 1e12);
      if (method === 'POST' && uid) {
        const b = await body();
        if (b.revokeShare) { await db.prepare(`UPDATE teacher_profiles SET share_token=NULL, share_expires=NULL, share_created=NULL WHERE user_id=?`).bind(uid).run(); return json({ ok: true }); }
        await db.prepare(`UPDATE teacher_profiles SET hidden=? WHERE user_id=?`).bind(b.hidden ? 1 : 0, uid).run();
        return json({ ok: true });
      }
    }

    // Persetujuan tulisan guru (WMM & admin)
    if (area === 'review') {
      if (!canReview(user)) return err('Menu ini khusus WMM dan admin.', 403);
      const id = parts[2] ? clampInt(parts[2], 0, 0, 1e12) : null;
      const guruOnly = `author_id IN (SELECT id FROM users WHERE role='guru')`;
      if (method === 'GET' && !id) {
        await autoArchive(db);
        const st = ['review', 'draft', 'publish', 'ditolak', 'revisi', 'arsip'].includes(q.get('status')) ? q.get('status') : 'review';
        const cols = `id,slug,title,excerpt,cover,category,status,author_name,author_title,submitted_at,review_note,reviewed_by,reviewed_at,published_at,views,rev_state,rev_at,rev_data,reminded_at,archived_at,archive_reason`;
        const rows = st === 'revisi'
          ? await db.prepare(`SELECT ${cols} FROM posts WHERE ${guruOnly} AND status='publish' AND rev_state='review' ORDER BY rev_at ASC LIMIT 200`).all()
          : await db.prepare(`SELECT ${cols} FROM posts WHERE ${guruOnly} AND status=? ORDER BY ${st === 'publish' ? 'published_at' : st === 'arsip' ? 'archived_at' : st === 'ditolak' ? 'COALESCE(reviewed_at,updated_at)' : 'COALESCE(submitted_at,updated_at)'} ${st === 'review' || st === 'ditolak' ? 'ASC' : 'DESC'} LIMIT 200`).bind(st).all();
        for (const r of rows.results) { // judul/ringkasan revisi untuk tab Revisi
          if (st === 'revisi' && r.rev_data) { try { const v = JSON.parse(r.rev_data); r.rev_title = v.title; r.excerpt = v.excerpt || r.excerpt; } catch { /* abaikan */ } }
          delete r.rev_data;
        }
        const counts = Object.fromEntries((await db.prepare(`SELECT status, COUNT(*) n FROM posts WHERE ${guruOnly} GROUP BY status`).all()).results.map((r) => [r.status, r.n]));
        counts.revisi = (await db.prepare(`SELECT COUNT(*) n FROM posts WHERE ${guruOnly} AND status='publish' AND rev_state='review'`).first()).n;
        const archiveDays = parseInt((await db.prepare(`SELECT value FROM settings WHERE key='review_archive_days'`).first('value')) ?? '30', 10) || 0;
        return json({ items: rows.results, counts, archiveDays });
      }
      const post = id ? await db.prepare(`SELECT * FROM posts WHERE id=? AND ${guruOnly}`).bind(id).first() : null;
      if (!post) return err('Tulisan tidak ditemukan.', 404);
      if (method === 'GET') return json({ item: post });
      if (method === 'DELETE') { // hapus permanen hanya untuk tulisan yang sudah diarsipkan
        if (post.status !== 'arsip') return err('Hanya tulisan di Arsip yang dapat dihapus permanen. Arsipkan terlebih dahulu.');
        await db.prepare(`DELETE FROM posts WHERE id=?`).bind(id).run();
        await notify(db, post.author_id, 'hapus', `Tulisan "${post.title}" dihapus dari arsip`, `Tulisan yang diarsipkan telah dihapus oleh ${user.name || user.username}.`, '#/posts');
        return json({ ok: true });
      }
      if (method === 'POST') {
        const b = await body();
        const note = str(b.note, 1000).replace(/[.\s]+$/, ''); // tanpa titik di akhir agar kalimat notifikasi rapi
        const edits = {};
        if (b.title !== undefined) { edits.title = str(b.title, 200); if (!edits.title) return err('Judul tidak boleh kosong.'); }
        if (b.content !== undefined) { edits.content = cleanHtml(String(b.content || "")); edits.excerpt = textOnly(edits.content).slice(0, 220); }
        if (b.category !== undefined && GURU_CATS.includes(b.category)) edits.category = b.category;
        if (b.cover !== undefined) edits.cover = str(b.cover, 300);
        if (b.video_url !== undefined) edits.video_url = await normalizeVideo(b.video_url);
        const who = user.name || user.username;
        if (b.revision) { // keputusan atas revisi tulisan yang sudah tayang
          if (!post.rev_data) return err('Tidak ada revisi untuk tulisan ini.');
          if (b.action === 'approve') Object.assign(edits, { rev_data: null, rev_state: null, rev_note: null, rev_at: null, reviewed_by: who, reviewed_at: now(), review_note: note || null });
          else if (b.action === 'reject') {
            if (!note) return err('Tuliskan catatan untuk penulis.');
            for (const k of ['title', 'content', 'excerpt', 'category', 'cover', 'video_url']) delete edits[k]; // versi tayang tidak diubah
            Object.assign(edits, { rev_state: 'ditolak', rev_note: note, reviewed_by: who, reviewed_at: now() });
          } else return err('Aksi tidak dikenal.');
          edits.updated_at = now();
          const k = Object.keys(edits);
          await db.prepare(`UPDATE posts SET ${k.map((x) => x + '=?').join(',')} WHERE id=?`).bind(...k.map((x) => edits[x]), id).run();
          if (b.action === 'approve') await notify(db, post.author_id, 'publish', `Revisi "${edits.title || post.title}" disetujui`, `Revisi Anda sudah tayang di website.${note ? ' Catatan WMM: ' + note : ''}`, `/berita/${post.slug}`);
          else await notify(db, post.author_id, 'ditolak', `Revisi "${post.title}" dikembalikan`, `Versi lama tetap tayang. Catatan WMM: ${note}`, `#/posts/${id}`);
          return json({ ok: true, slug: post.slug });
        }
        if (b.action === 'remind') {
          if (post.status !== 'ditolak') return err('Pengingat hanya untuk tulisan yang sedang dikembalikan.');
          if (post.reminded_at && Date.now() - Date.parse(post.reminded_at) < 864e5) return err('Penulis sudah diingatkan dalam 24 jam terakhir.');
          await db.prepare(`UPDATE posts SET reminded_at=? WHERE id=?`).bind(now(), id).run();
          await notify(db, post.author_id, 'pengingat', `Pengingat: tulisan "${post.title}" menunggu revisi Anda`, `Catatan WMM: ${post.review_note || '-'}`, `#/posts/${id}`);
          return json({ ok: true });
        }
        if (b.action === 'archive') {
          if (post.status === 'publish') return err('Tulisan yang tayang tidak dapat diarsipkan. Tarik dari website terlebih dahulu.');
          if (!note) return err('Tuliskan alasan pengarsipan untuk penulis.');
          await db.prepare(`UPDATE posts SET status='arsip', archived_at=?, archive_reason='wmm', review_note=?, reviewed_by=?, reviewed_at=?, updated_at=? WHERE id=?`).bind(now(), note, user.name || user.username, now(), now(), id).run();
          await notify(db, post.author_id, 'arsip', `Tulisan "${post.title}" diarsipkan WMM`, `Tulisan dinilai belum layak terbit. Catatan: ${note}. Anda tetap dapat memperbaikinya lalu mengirim ulang.`, `#/posts/${id}`);
          return json({ ok: true });
        }
        if (b.action === 'approve') Object.assign(edits, { status: 'publish', published_at: post.published_at || now(), reviewed_by: who, reviewed_at: now(), review_note: note || null });
        else if (b.action === 'reject') { if (!note) return err('Tuliskan catatan revisi untuk penulis.'); Object.assign(edits, { status: 'ditolak', reviewed_by: who, reviewed_at: now(), review_note: note }); }
        else if (b.action !== 'save') return err('Aksi tidak dikenal.');
        if (b.action === 'approve' && post.status !== 'publish') edits.published_at = now();
        edits.updated_at = now();
        const k = Object.keys(edits);
        await db.prepare(`UPDATE posts SET ${k.map((x) => x + '=?').join(',')} WHERE id=?`).bind(...k.map((x) => edits[x]), id).run();
        const t = edits.title || post.title;
        if (b.action === 'approve') await notify(db, post.author_id, 'publish', post.status === 'publish' ? `Tulisan "${t}" diperbarui WMM` : `Tulisan "${t}" disetujui & tayang`,
          post.status === 'publish' ? `WMM memperbaiki tulisan Anda yang sudah tayang.${note ? ' Catatan: ' + note : ''}` : `Selamat! Tulisan Anda kini tayang di website sekolah.${note ? ' Catatan WMM: ' + note : ''}`, `/berita/${post.slug}`);
        else if (b.action === 'reject') await notify(db, post.author_id, 'ditolak', post.status === 'publish' ? `Tulisan "${t}" ditarik dari website` : `Tulisan "${t}" perlu direvisi`, `Catatan WMM: ${note}`, `#/posts/${id}`);
        return json({ ok: true, slug: post.slug });
      }
    }

    // Notifikasi milik pengguna yang login
    if (area === 'notif') {
      if (method === 'GET') {
        const items = (await db.prepare(`SELECT id,kind,title,body,link,created_at,read_at FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 50`).bind(user.id).all()).results;
        const unread = (await db.prepare(`SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL`).bind(user.id).first('n')) || 0;
        return json({ items, unread });
      }
      if (method === 'POST') {
        const b = await body();
        if (b.all) await db.prepare(`UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL`).bind(now(), user.id).run();
        else if (b.id) await db.prepare(`UPDATE notifications SET read_at=? WHERE user_id=? AND id=?`).bind(now(), user.id, clampInt(b.id, 0, 0, 1e12)).run();
        return json({ ok: true });
      }
    }

    // Pesan masuk (admin, BKK, Waka Humas)
    if (area === 'messages') {
      if (!canMessages(user)) return err('Menu ini khusus admin, BKK, dan Waka Humas.', 403);
      const id = parts[2] ? clampInt(parts[2], 0, 0, 1e12) : null;
      if (method === 'GET') return json({ items: (await db.prepare(`SELECT * FROM messages ORDER BY id DESC LIMIT 200`).all()).results });
      if (method === 'PUT' && id) { await db.prepare(`UPDATE messages SET is_read=1 WHERE id=?`).bind(id).run(); return json({ ok: true }); }
      if (method === 'DELETE' && id) {
        if (!isAdmin) return err('Hanya admin yang dapat menghapus pesan.', 403);
        await db.prepare(`DELETE FROM messages WHERE id=?`).bind(id).run(); return json({ ok: true });
      }
    }

    // Impor fasilitas dari Excel (foto diisi manual sesudahnya). Baris dengan nama + pengelola yang sama diperbarui, fotonya tidak disentuh.
    if (area === 'facility' && parts[2] === 'import' && method === 'POST') {
      const res = RESOURCES.facility;
      if (!canUseResource(user, res)) return err('Anda tidak memiliki akses ke menu ini.', 403);
      const b = await body();
      const rows = Array.isArray(b.rows) ? b.rows.slice(0, 500) : [];
      if (!rows.length) return err('Tidak ada baris data untuk diimpor.');
      const all = fullScope(user, res);
      const units = new Set((await db.prepare(`SELECT slug FROM units`).all()).results.map((r) => r.slug));
      const exist = new Map((await db.prepare(`SELECT id, LOWER(TRIM(name)) n, unit_slug FROM facilities`).all()).results.map((r) => [`${r.n}|${r.unit_slug}`, r.id]));
      const t = now(); let inserted = 0, updated = 0, skipped = 0; const stmts = [];
      for (const raw of rows) {
        const d = pickFields(res, raw);
        delete d.image; delete d.images; delete d.featured;
        if (!d.name) { skipped++; continue; }
        d.unit_slug = all ? (d.unit_slug && (d.unit_slug === 'sekolah' || units.has(d.unit_slug)) ? d.unit_slug : 'sekolah') : user.unit_slug;
        if (!FAC_CATS.includes(d.category)) d.category = 'lainnya';
        if (d.condition && !['baik', 'cukup', 'perbaikan'].includes(d.condition)) d.condition = 'baik';
        const key = `${d.name.trim().toLowerCase()}|${d.unit_slug}`;
        const id = exist.get(key);
        if (id === -1) { skipped++; continue; } // nama sama muncul dua kali di file
        if (id) {
          if (b.mode === 'skip') { skipped++; continue; }
          const k = Object.keys(d).filter((x) => d[x] !== '' && d[x] != null);
          stmts.push(db.prepare(`UPDATE facilities SET ${k.map((x) => x + '=?').join(',')}, updated_at=? WHERE id=?`).bind(...k.map((x) => d[x]), t, id)); updated++;
        } else {
          d.created_by = user.id; d.created_at = t; d.updated_at = t;
          const k = Object.keys(d);
          stmts.push(db.prepare(`INSERT INTO facilities(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`).bind(...k.map((x) => d[x]))); inserted++;
          exist.set(key, -1); // cegah duplikat di dalam file yang sama
        }
      }
      for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
      return json({ ok: true, inserted, updated, skipped });
    }

    // CRUD umum: posts, agenda, gallery, lowongan, skema
    const res = RESOURCES[area];
    if (res) {
      if (!canUseResource(user, res)) return err('Anda tidak memiliki akses ke menu ini.', 403);
      const id = parts[2] ? clampInt(parts[2], 0, 0, 1e12) : null;

      if (method === 'GET' && !id) {
        const where = ['1=1'], args = [];
        if (isGuru(user)) { where.push('author_id=?'); args.push(user.id); }
        else if (!fullScope(user, res) && res.scope === 'unit') { where.push('unit_slug=?'); args.push(user.unit_slug); }
        else if (q.get('unit') && res.scope === 'unit') { where.push('unit_slug=?'); args.push(q.get('unit')); }
        if (res.scope === 'major') {
          if (!dudiAll(user)) { where.push('major=?'); args.push(user.unit_slug); }
          else if (q.get('unit')) { where.push('major=?'); args.push(q.get('unit')); }
        }
        if (q.get('q') && res.fields.title && area !== 'prestasi') { where.push('title LIKE ?'); args.push(`%${q.get('q')}%`); }
        if (q.get('q') && area === 'prestasi') { where.push('(title LIKE ? OR students LIKE ?)'); args.push(`%${q.get('q')}%`, `%${q.get('q')}%`); }
        if (q.get('q') && area === 'dudi') { where.push('(name LIKE ? OR address LIKE ?)'); args.push(`%${q.get('q')}%`, `%${q.get('q')}%`); }
        const limit = clampInt(q.get('limit'), 20, 1, 100), page = clampInt(q.get('page'), 1, 1, 9999);
        const cols = area === 'posts' ? 'id,slug,title,cover,video_url,category,unit_slug,status,featured,views,author_name,published_at,submitted_at,review_note,reviewed_by,reviewed_at,rev_state,rev_note,rev_at' : '*';
        const [rows, total] = await Promise.all([
          db.prepare(`SELECT ${cols} FROM ${res.table} WHERE ${where.join(' AND ')} ORDER BY ${res.order} LIMIT ? OFFSET ?`).bind(...args, limit, (page - 1) * limit).all(),
          db.prepare(`SELECT COUNT(*) n FROM ${res.table} WHERE ${where.join(' AND ')}`).bind(...args).first(),
        ]);
        return json({ items: rows.results, total: total.n, page, pages: Math.max(1, Math.ceil(total.n / limit)) });
      }

      const existing = id ? await db.prepare(`SELECT * FROM ${res.table} WHERE id=?`).bind(id).first() : null;
      if (id && !existing) return err('Data tidak ditemukan.', 404);
      if (existing && !canTouchRow(user, res, existing)) return err('Anda tidak memiliki akses ke data ini.', 403);

      if (method === 'GET') return json({ item: existing });

      if (method === 'DELETE') {
        if (isGuru(user) && existing.status === 'publish') return err('Tulisan yang sudah tayang tidak dapat dihapus. Hubungi WMM bila perlu ditarik.', 403);
        await db.prepare(`DELETE FROM ${res.table} WHERE id=?`).bind(id).run();
        if (area === 'gallery' && existing.image?.startsWith('/api/media/'))
          await db.prepare(`DELETE FROM media WHERE id=?`).bind(existing.image.split('/').pop()).run();
        return json({ ok: true });
      }

      if (method === 'POST' || method === 'PUT') {
        const b = await body();
        const data = pickFields(res, b);
        if (res.scope === 'unit') {
          if (!fullScope(user, res)) data.unit_slug = user.unit_slug;
          else if ('unit_slug' in data && data.unit_slug !== 'sekolah' &&
            !(await db.prepare(`SELECT slug FROM units WHERE slug=?`).bind(data.unit_slug).first())) data.unit_slug = 'sekolah';
        }
        if (res.scope === 'major' && !dudiAll(user)) data.major = user.unit_slug;
        if (res.scope === 'major' && 'major' in data && !JURUSAN.has(data.major)) return err('Pilih program keahlian.');
        if (area === 'dudi' && data.name) data.nkey = dudiKey(data.name);
        if (area === 'program' && data.status && !['rencana', 'berjalan', 'selesai'].includes(data.status)) data.status = 'berjalan';
        if (method === 'POST') for (const r of res.required) if (!data[r]) return err(`Kolom "${r}" wajib diisi.`);
        if (method === 'PUT') for (const r of res.required) if (r in data && !data[r]) return err(`Kolom "${r}" wajib diisi.`);

        if (area === 'facility') {
          if (data.category && !FAC_CATS.includes(data.category)) data.category = 'lainnya';
          if (data.condition && !['baik', 'cukup', 'perbaikan'].includes(data.condition)) data.condition = 'baik';
          if ('images' in data) data.images = String(data.images).split(/\n+/).map((x) => x.trim()).filter((x) => /^\/api\/media\/[a-f0-9]{24}$/.test(x)).slice(0, 8).join('\n');
          if (method === 'POST' && !data.unit_slug) data.unit_slug = 'sekolah';
        }
        if (area === 'product') {
          if (data.badge && !['terlaris', 'baru', 'preorder', 'promo'].includes(data.badge)) data.badge = '';
          if (data.price !== undefined && (data.price === null || data.price < 0)) data.price = null;
        }
        if (area === 'posts') {
          if ('video_url' in data) data.video_url = await normalizeVideo(data.video_url);
          if (data.content !== undefined && !data.excerpt) data.excerpt = textOnly(data.content).slice(0, 220);
          if (isGuru(user)) {
            // Guru: kategori terbatas, tidak bisa terbit sendiri — dikirim ke WMM untuk disetujui
            if (existing && existing.status === 'publish') {
              // Tulisan sudah tayang: perubahan disimpan sebagai REVISI. Versi yang tayang tidak berubah sampai WMM menyetujui.
              if (b.cancel_revision) {
                await db.prepare(`UPDATE posts SET rev_data=NULL, rev_state=NULL, rev_note=NULL, rev_at=NULL WHERE id=?`).bind(id).run();
                return json({ ok: true, id, slug: existing.slug, revision: 'cancelled' });
              }
              const cur = (() => { try { return JSON.parse(existing.rev_data || '{}'); } catch { return {}; } })();
              const rev = { ...cur };
              for (const k of ['title', 'content', 'excerpt', 'cover', 'video_url']) if (k in data) rev[k] = data[k];
              if (GURU_CATS.includes(data.category)) rev.category = data.category;
              if ('content' in data) rev.excerpt = textOnly(data.content).slice(0, 220);
              if ('title' in rev && !rev.title) return err('Judul tidak boleh kosong.');
              const state = b.status === 'draft' ? 'draft' : 'review';
              await db.prepare(`UPDATE posts SET rev_data=?, rev_state=?, rev_note=?, rev_at=? WHERE id=?`).bind(JSON.stringify(rev), state, state === 'review' ? null : existing.rev_note, now(), id).run();
              return json({ ok: true, id, slug: existing.slug, revision: state });
            }
            data.status = b.status === 'draft' ? 'draft' : 'review';
            if (!GURU_CATS.includes(data.category)) data.category = existing && GURU_CATS.includes(existing.category) ? existing.category : 'opini';
            data.unit_slug = 'sekolah';
            delete data.published_at; delete data.featured;
            if (data.status === 'review') { data.submitted_at = now(); data.review_note = null; }
            if (method === 'POST') data.published_at = null;
          }
          if (data.status && !['publish', 'draft', 'review'].includes(data.status)) data.status = 'draft';
          if (data.category && !POST_CATS.includes(data.category)) data.category = 'kegiatan';
          data.updated_at = now();
          if (method === 'POST') {
            let slug = slugify(data.title), n = 1;
            while (await db.prepare(`SELECT id FROM posts WHERE slug=?`).bind(slug).first()) slug = `${slugify(data.title)}-${++n}`;
            Object.assign(data, { slug, author_id: user.id, author_name: user.name || user.username, author_title: user.title || null, created_at: now() });
            if (!data.published_at && !isGuru(user)) data.published_at = now();
          }
          if (!isAdmin) delete data.featured; // hanya admin yang bisa menandai berita utama
        } else if (method === 'POST') {
          data.created_by = user.id; data.created_at = now();
        }

        if (method === 'POST') {
          const keys = Object.keys(data);
          const r = await db.prepare(`INSERT INTO ${res.table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`).bind(...keys.map((k) => data[k])).run();
          return json({ ok: true, id: r.meta.last_row_id, slug: data.slug });
        }
        const keys = Object.keys(data);
        if (!keys.length) return err('Tidak ada perubahan.');
        await db.prepare(`UPDATE ${res.table} SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`).bind(...keys.map((k) => data[k]), id).run();
        return json({ ok: true, id, slug: existing.slug });
      }
    }

    return err('Endpoint tidak ditemukan', 404);
  } catch (e) {
    console.error(e);
    if (/UNIQUE constraint failed: dudi/i.test(String(e && e.message))) return err('DUDI dengan nama yang sama sudah ada di jurusan tersebut.', 409);
    if (/^Link video/.test(String(e && e.message))) return err(e.message, 400);
    return err('Terjadi kesalahan server: ' + (e && e.message ? e.message : e), 500);
  }
}
