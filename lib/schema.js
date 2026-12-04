// =============================================================
//  Struktur database (Cloudflare D1) + data awal
//  Tabel dibuat OTOMATIS saat API pertama kali dipanggil,
//  jadi Anda tidak perlu menjalankan SQL manual.
// =============================================================

export const SCHEMA_VERSION = '32';

export const TABLES = [
  // Fasilitas sekolah: ruang kelas, lab praktik, TEFA, aula, toilet, taman, dll. Diisi Sarpras (semua) atau unit pemiliknya.
  `CREATE TABLE IF NOT EXISTS facilities (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT, unit_slug TEXT DEFAULT 'sekolah',
    location TEXT, quantity INTEGER, capacity INTEGER, area REAL, condition TEXT, description TEXT, features TEXT, image TEXT, images TEXT,
    featured INTEGER DEFAULT 0, sort INTEGER DEFAULT 0, created_by INTEGER, created_at TEXT, updated_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_fac_unit ON facilities(unit_slug, category)`,
  // Notifikasi di panel (mis. keputusan WMM untuk guru penulis)
  `CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, kind TEXT, title TEXT, body TEXT, link TEXT, created_at TEXT, read_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, read_at)`,
  // Profil / CV guru (diisi sendiri oleh tiap akun guru; publik atau privat)
  `CREATE TABLE IF NOT EXISTS teacher_profiles (user_id INTEGER PRIMARY KEY, slug TEXT UNIQUE, visibility TEXT DEFAULT 'private', hidden INTEGER DEFAULT 0,
    photo TEXT, full_name TEXT, position TEXT, unit_slug TEXT, subjects TEXT, bio TEXT, skills TEXT, email TEXT, links TEXT, data TEXT,
    created_at TEXT, updated_at TEXT, published_at TEXT)`,
  // Katalog produk & layanan TEFA (toko sekolah)
  `CREATE TABLE IF NOT EXISTS tefa_products (id INTEGER PRIMARY KEY AUTOINCREMENT, unit_slug TEXT NOT NULL, name TEXT NOT NULL, category TEXT, price INTEGER, price_note TEXT,
    description TEXT, image TEXT, duration TEXT, badge TEXT, active INTEGER DEFAULT 1, sort INTEGER DEFAULT 0, created_by INTEGER, created_at TEXT, updated_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_tefa_products_unit ON tefa_products(unit_slug, active, sort)`,
  // SI-SARPRAS (inventaris Waka Sarpras)
  `CREATE TABLE IF NOT EXISTS sarpras_assets (id TEXT PRIMARY KEY, code TEXT, kode_tu TEXT, name TEXT NOT NULL, specs TEXT, location TEXT, condition TEXT DEFAULT 'Baik', quantity INTEGER DEFAULT 1, procurement_date TEXT, handover_date TEXT, photo TEXT, photo_link TEXT, updated_at TEXT, created_by INTEGER)`,
  `CREATE TABLE IF NOT EXISTS sarpras_bast (id TEXT PRIMARY KEY, type TEXT DEFAULT 'BAST', no_surat TEXT, pihak1 TEXT, pihak2 TEXT, asset_name TEXT, qty INTEGER DEFAULT 1, date TEXT, file TEXT, file_link TEXT, updated_at TEXT, created_by INTEGER)`,
  `CREATE TABLE IF NOT EXISTS sarpras_meta (key TEXT PRIMARY KEY, value TEXT)`,
  // Riwayat backup & pemulihan (menu Backup admin)
  `CREATE TABLE IF NOT EXISTS backup_log (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, note TEXT, size INTEGER, tables INTEGER, rows INTEGER, user_name TEXT, created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`,
  `CREATE TABLE IF NOT EXISTS units (
    slug TEXT PRIMARY KEY, type TEXT NOT NULL, name TEXT NOT NULL, short TEXT, tagline TEXT,
    color TEXT, icon TEXT, logo TEXT, cover TEXT, description TEXT, visi TEXT, misi TEXT,
    kompetensi TEXT, prospek TEXT, head_name TEXT, head_title TEXT, head_photo TEXT,
    phone TEXT, email TEXT, instagram TEXT, parent TEXT, sort INTEGER DEFAULT 0, updated_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, name TEXT,
    password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'unit', unit_slug TEXT,
    active INTEGER DEFAULT 1, created_at TEXT, last_login TEXT)`,
  `CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS login_attempts (username TEXT, ts INTEGER)`,
  `CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT UNIQUE, title TEXT NOT NULL, excerpt TEXT,
    content TEXT, cover TEXT, category TEXT DEFAULT 'kegiatan', unit_slug TEXT DEFAULT 'sekolah',
    status TEXT DEFAULT 'publish', featured INTEGER DEFAULT 0, views INTEGER DEFAULT 0,
    author_id INTEGER, author_name TEXT, published_at TEXT, created_at TEXT, updated_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_posts_unit ON posts(unit_slug, status, published_at)`,
  `CREATE TABLE IF NOT EXISTS agenda (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT, date TEXT NOT NULL,
    end_date TEXT, time TEXT, location TEXT, unit_slug TEXT DEFAULT 'sekolah', created_by INTEGER, created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS gallery (
    id INTEGER PRIMARY KEY AUTOINCREMENT, image TEXT NOT NULL, caption TEXT,
    unit_slug TEXT DEFAULT 'sekolah', created_by INTEGER, created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS lowongan (
    id INTEGER PRIMARY KEY AUTOINCREMENT, company TEXT NOT NULL, position TEXT NOT NULL, location TEXT,
    job_type TEXT DEFAULT 'Penuh waktu', majors TEXT, deadline TEXT, description TEXT, apply_link TEXT,
    logo TEXT, status TEXT DEFAULT 'buka', created_by INTEGER, created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS skema (
    id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT, name TEXT NOT NULL, major TEXT, level TEXT,
    units_count INTEGER, description TEXT, sort INTEGER DEFAULT 0, created_by INTEGER, created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, email TEXT, phone TEXT, subject TEXT,
    message TEXT, is_read INTEGER DEFAULT 0, created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY, mime TEXT, data BLOB, size INTEGER, unit_slug TEXT, created_by INTEGER, created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT, updated_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS dudi (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, address TEXT, major TEXT, field TEXT,
    website TEXT, logo TEXT, description TEXT, sort INTEGER DEFAULT 0, created_by INTEGER, created_at TEXT, nkey TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_dudi_major ON dudi(major, name)`,
  `CREATE TABLE IF NOT EXISTS prestasi (
    id INTEGER PRIMARY KEY AUTOINCREMENT, skey TEXT UNIQUE, title TEXT NOT NULL, field TEXT, rank TEXT, level TEXT,
    level_detail TEXT, date_text TEXT, year INTEGER, students TEXT, unit_slug TEXT DEFAULT 'sekolah', category TEXT,
    image TEXT, images TEXT, description TEXT, featured INTEGER DEFAULT 0, sort INTEGER DEFAULT 0, created_by INTEGER, created_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_prestasi_unit ON prestasi(unit_slug, year)`,
  `CREATE TABLE IF NOT EXISTS programs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, summary TEXT, description TEXT, period TEXT,
    status TEXT DEFAULT 'berjalan', image TEXT, unit_slug TEXT DEFAULT 'sekolah', sort INTEGER DEFAULT 0,
    created_by INTEGER, created_at TEXT, updated_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_programs_unit ON programs(unit_slug, sort)`,
];

// ---------- Pengaturan awal situs (semua bisa diubah di Admin > Pengaturan) ----------
export const DEFAULT_SETTINGS = {
  show_pengaduan: '1', // tombol Layanan Pengaduan WhatsApp melayang di pojok kanan bawah
  pengaduan_wa: '628113410120', // nomor WA Humas penerima pengaduan
  pengaduan_nama: 'Bu Ita (Humas)',
  review_archive_days: '30', // tulisan guru yang dikembalikan & tidak direvisi sekian hari otomatis masuk Arsip (0 = nonaktif)
  guru_profiles: '1', // halaman Profil Guru di website: 1 tampil, 0 disembunyikan admin
  guru_share: '1', // guru boleh membagikan tautan khusus profil privat
  school_name: 'SMK Negeri 8 Surabaya',
  school_short: 'SMKN 8 Surabaya',
  tagline: 'Sekolah vokasi di jantung Kota Pahlawan',
  hero_title: 'Belajar di kota, siap berkarya di industri.',
  hero_subtitle: 'Lima program keahlian kreatif dan layanan — Kecantikan, Perhotelan, Kuliner, DKV, dan Tata Busana — dengan Teaching Factory di setiap keahlian, layanan pendidikan inklusi bagi peserta didik berkebutuhan khusus, didukung LSP P1 dan Bursa Kerja Khusus.',
  hero_image: '',
  running_text: 'Selamat datang di website resmi SMK Negeri 8 Surabaya • Ikuti kegiatan terbaru kami di Instagram @skadela_sby',
  address: 'Jl. Kamboja No. 18, Surabaya, Jawa Timur',
  phone: '',
  whatsapp: '',
  email: 'email@smkn8-sby.sch.id',
  // Notifikasi email setiap ada pesan masuk dari formulir kontak
  notif_email: 'email@smkn8-sby.sch.id',
  notif_from: 'noreply@smkn8-sby.sch.id',
  instagram: 'skadela_sby',
  facebook: 'smekdels',
  youtube: 'https://www.youtube.com/channel/UCX2sYNy6UZ77yifIu7dr-TQ', // URL kanal lengkap (atau handle tanpa @)
  youtube_name: 'SMK NEGERI 8 SURABAYA OFFICIAL',
  show_youtube: '1',   // tampilkan video YouTube otomatis di beranda & galeri
  show_instagram: '1', // tampilkan feed Instagram di beranda
  ig_posts: '',        // cadangan: link postingan IG (satu per baris) bila token belum diisi
  ig_feed_url: '',     // alternatif tanpa token: URL feed JSON (mis. dari Behold.so)
  ig_token: '',        // RAHASIA: access token Instagram API (tidak pernah dikirim ke pengunjung)
  maps_query: 'SMK Negeri 8 Surabaya Jl. Kamboja No. 18',
  npsn: '',
  akreditasi: '',
  principal_name: '',
  principal_title: 'Kepala SMK Negeri 8 Surabaya',
  principal_photo: '',
  principal_message: 'Assalamu’alaikum warahmatullahi wabarakatuh, salam sejahtera bagi kita semua.\n\nSelamat datang di website resmi SMK Negeri 8 Surabaya. Website ini kami hadirkan sebagai ruang informasi dan etalase karya warga sekolah — dari kegiatan program keahlian, layanan sertifikasi profesi, hingga informasi lowongan kerja bagi lulusan.\n\nSemoga website ini bermanfaat bagi siswa, orang tua, alumni, dunia usaha dan dunia industri, serta masyarakat luas.',
  visi: 'Silakan isi visi sekolah melalui menu Admin > Pengaturan.',
  misi: 'Silakan isi misi sekolah (satu baris satu poin) melalui menu Admin > Pengaturan.',
  sejarah: 'Silakan isi sejarah singkat sekolah melalui menu Admin > Pengaturan.',
  stat_siswa: '',
  stat_guru: '',
  stat_mitra: '',
  stat_alumni: '',
  spmb_link: '',
  alumni_link: 'https://alumni.smkn8-sby.sch.id', // portal alumni (menu Alumni di website & panel)
  seo_guru: '0', // izinkan Google mengindeks profil guru yang dipublikasikan (0 = tidak, default aman)
  google_verify: '', // kode verifikasi Google Search Console (meta tag)
  elearning_link: 'https://elearning.smkn8-sby.sch.id', // E-Learning sekolah (menu E-Learning di website & panel)
  profile_video: 'https://www.youtube.com/watch?v=b2GbzixBQ48', // video profil sekolah (halaman Profil)
  library_name: 'Perpustakaan SMKN 8 Surabaya',
  library_url: 'https://perpustakaan.smkn8-sby.sch.id',
  library_video: 'https://www.youtube.com/watch?v=tHdBKD72q5I',
  library_desc: 'Perpustakaan SMK Negeri 8 Surabaya menjadi pusat sumber belajar warga sekolah: koleksi buku pelajaran dan referensi keahlian, bacaan umum, serta ruang baca yang nyaman. Layanan perpustakaan digital dapat diakses melalui tautan di halaman ini.',
  library_hours: '',
};

// ---------- Program Keahlian (+ Inklusi) + 2 Lembaga ----------
export const DEFAULT_UNITS = [
  {
    slug: 'kecantikan', type: 'jurusan', sort: 1, name: 'Kecantikan', short: 'KCT', color: '#D6457E', icon: 'kecantikan',
    tagline: 'Tata kecantikan kulit & rambut, spa, dan perawatan profesional.',
    description: 'Program Keahlian Kecantikan membekali siswa dengan keterampilan perawatan kulit wajah dan badan, tata rias, perawatan rambut, serta layanan spa sesuai standar industri kecantikan. Pembelajaran dilaksanakan di laboratorium salon dan spa sekolah serta praktik kerja lapangan di mitra industri.',
    kompetensi: 'Perawatan kulit wajah & badan\nTata rias wajah (make-up) sehari-hari, pengantin, dan karakter\nPerawatan, pewarnaan, dan penataan rambut\nPerawatan tangan, kaki, dan kuku (manicure-pedicure)\nLayanan spa & body treatment\nKewirausahaan salon kecantikan',
    prospek: 'Beautician / terapis kecantikan\nMake-up artist (MUA)\nHair stylist\nTerapis spa\nBeauty advisor\nWirausaha salon & bridal',
  },
  {
    slug: 'perhotelan', type: 'jurusan', sort: 2, name: 'Perhotelan', short: 'PH', color: '#C08A1E', icon: 'perhotelan',
    tagline: 'Layanan akomodasi hotel berstandar hospitality internasional.',
    description: 'Program Keahlian Perhotelan menyiapkan tenaga profesional bidang akomodasi dan layanan tamu: front office, housekeeping, laundry, hingga food & beverage service. Siswa berlatih di mock-up hotel sekolah dan menjalani praktik kerja di hotel mitra di Surabaya dan sekitarnya.',
    kompetensi: 'Front office & reservasi\nHousekeeping & room division\nLaundry dan linen\nFood & beverage service\nKomunikasi & bahasa Inggris pelayanan tamu\nEtika dan standar layanan hospitality',
    prospek: 'Front office agent / receptionist\nRoom attendant & housekeeper\nWaiter / waitress & bartender\nStaf kapal pesiar (cruise)\nStaf event & MICE\nWirausaha homestay / guest house',
  },
  {
    slug: 'kuliner', type: 'jurusan', sort: 3, name: 'Kuliner / Tata Boga', short: 'KUL', color: '#D9481F', icon: 'kuliner',
    tagline: 'Dari dapur sekolah ke dapur profesional dan usaha kuliner.',
    description: 'Program Keahlian Kuliner (Tata Boga) membentuk juru masak dan pelaku usaha kuliner yang menguasai pengolahan makanan Indonesia dan kontinental, pastry & bakery, sanitasi dan higiene, serta manajemen usaha boga.',
    kompetensi: 'Pengolahan makanan Indonesia & kontinental\nPastry dan bakery\nHigiene dan sanitasi pangan (HACCP dasar)\nPenataan dan penyajian hidangan (plating)\nPengelolaan dapur profesional\nKewirausahaan kuliner',
    prospek: 'Cook / commis di hotel & restoran\nPastry chef / baker\nStaf katering\nFood stylist\nCrew kapal pesiar\nWirausaha kuliner & UMKM pangan',
  },
  {
    slug: 'dkv', type: 'jurusan', sort: 4, name: 'Desain Komunikasi Visual', short: 'DKV', color: '#1594C4', icon: 'dkv',
    tagline: 'Desain grafis, fotografi, videografi, dan animasi untuk industri kreatif.',
    description: 'Program Keahlian Desain Komunikasi Visual (DKV) mengembangkan kreativitas siswa dalam menyampaikan pesan secara visual melalui desain grafis, ilustrasi, fotografi, videografi, animasi, dan konten digital. Siswa terbiasa mengerjakan proyek nyata untuk sekolah, mitra industri, dan media sosial.',
    kompetensi: 'Dasar-dasar desain, nirmana & tipografi\nDesain grafis & identitas visual (branding)\nIlustrasi digital\nFotografi produk dan dokumentasi\nVideografi, editing video & motion graphic\nDesain konten media sosial & UI dasar',
    prospek: 'Desainer grafis\nIlustrator\nFotografer / videografer\nVideo editor & motion designer\nContent creator / social media designer\nFreelancer & wirausaha studio kreatif',
  },
  {
    slug: 'tata-busana', type: 'jurusan', sort: 5, name: 'Tata Busana', short: 'TB', color: '#7C4BC4', icon: 'busana',
    tagline: 'Merancang, membuat, dan memasarkan busana bernilai jual.',
    description: 'Program Keahlian Tata Busana membekali siswa dengan keterampilan desain busana, pembuatan pola, menjahit, menghias kain, hingga manajemen produksi dan pemasaran produk fashion.',
    kompetensi: 'Menggambar & mendesain busana\nPembuatan pola (konstruksi & draping)\nMenjahit busana wanita, pria, dan anak\nHiasan busana & kain (bordir, payet, ecoprint)\nProduksi busana industri\nPemasaran produk fashion',
    prospek: 'Fashion designer\nPattern maker\nPenjahit / tailor profesional\nQuality control garmen\nFashion stylist\nWirausaha butik & konveksi',
  },
  {
    slug: 'inklusi', type: 'jurusan', sort: 6, name: 'Inklusi', short: 'INK', color: '#16A085', icon: 'inklusi',
    tagline: 'Pendidikan vokasi yang ramah dan setara bagi peserta didik berkebutuhan khusus.',
    description: 'Layanan Pendidikan Inklusi SMK Negeri 8 Surabaya memberi kesempatan yang sama bagi peserta didik berkebutuhan khusus (PDBK) untuk belajar bersama di kelas reguler pada program keahlian yang sesuai minat dan potensinya. Pembelajaran disesuaikan melalui asesmen awal, Program Pembelajaran Individual (PPI), dan pendampingan Guru Pembimbing Khusus (GPK), sehingga setiap siswa dapat mengembangkan keterampilan vokasi dan kemandirian untuk bekerja maupun berwirausaha.',
    kompetensi: 'Keterampilan vokasi sesuai program keahlian pilihan\nBina diri & keterampilan hidup mandiri\nKomunikasi dan interaksi sosial\nKeterampilan kerja dasar & etos kerja\nLiterasi, numerasi, dan literasi digital fungsional\nKewirausahaan sederhana & pemasaran produk karya siswa',
    prospek: 'Bekerja di industri mitra yang ramah disabilitas\nAsisten produksi kuliner & bakery\nPenjahit & produksi garmen\nAsisten salon & spa\nOperator desain grafis & digital printing\nWirausaha mandiri',
  },
  {
    slug: 'lsp', type: 'lembaga', sort: 6, name: 'LSP P1 SMKN 8 Surabaya', short: 'LSP', color: '#E3262B', icon: 'lsp', logo: '/assets/img/logo-lsp.png',
    tagline: 'Lembaga Sertifikasi Profesi Pihak Pertama — sertifikasi kompetensi siswa.',
    description: 'LSP P1 SMK Negeri 8 Surabaya melaksanakan uji kompetensi dan sertifikasi profesi bagi peserta didik sesuai skema yang ditetapkan, sehingga lulusan memiliki pengakuan kompetensi yang diakui dunia industri.',
    kompetensi: 'Asesmen dan uji kompetensi siswa\nPenerbitan sertifikat kompetensi\nPengembangan skema sertifikasi\nPembinaan asesor kompetensi\nPengelolaan Tempat Uji Kompetensi (TUK)',
    prospek: '',
  },
  {
    slug: 'bkk', type: 'lembaga', sort: 7, name: 'Bursa Kerja Khusus (BKK)', short: 'BKK', color: '#16966A', icon: 'bkk',
    tagline: 'Menghubungkan lulusan dengan dunia usaha dan dunia industri.',
    description: 'Bursa Kerja Khusus SMK Negeri 8 Surabaya memberikan layanan informasi lowongan kerja, rekrutmen bersama mitra industri, bimbingan karier, serta penelusuran alumni (tracer study).',
    kompetensi: 'Informasi lowongan kerja\nRekrutmen & seleksi bersama mitra industri\nBimbingan karier dan persiapan kerja\nPenelusuran alumni (tracer study)\nKerja sama penempatan magang/PKL',
    prospek: '',
  },
];

// ---------- 5 Teaching Factory (TEFA) — setara lembaga, terhubung ke jurusan induknya ----------
const TEFA = [
  ['tefa-kecantikan', 'kecantikan', 'TEFA Kecantikan', '#D6457E', 'kecantikan', 'Salon & spa sekolah — layanan kecantikan oleh siswa terlatih.',
    'Teaching Factory Kecantikan adalah unit produksi/jasa Program Keahlian Kecantikan yang melayani masyarakat dengan standar salon profesional. Siswa belajar langsung melayani pelanggan di bawah bimbingan guru.',
    'Perawatan wajah (facial)\nCreambath & perawatan rambut\nPotong & penataan rambut\nTata rias (make-up) acara & wisuda\nManicure & pedicure\nBody spa & lulur'],
  ['tefa-perhotelan', 'perhotelan', 'TEFA Perhotelan', '#C08A1E', 'perhotelan', 'Layanan hospitality sekolah dengan standar hotel.',
    'Teaching Factory Perhotelan adalah unit layanan hospitality Program Keahlian Perhotelan. Siswa mempraktikkan standar pelayanan hotel secara nyata kepada tamu dan pelanggan.',
    'Layanan laundry & linen\nPenataan kamar / ruang & housekeeping\nLayanan tamu & penyelenggaraan acara\nFood & beverage service\nCoffee & mocktail service'],
  ['tefa-kuliner', 'kuliner', 'TEFA Kuliner', '#D9481F', 'kuliner', 'Produksi kue, roti, dan katering hasil olahan siswa.',
    'Teaching Factory Kuliner adalah unit produksi Program Keahlian Kuliner/Tata Boga yang memproduksi dan memasarkan produk makanan dengan standar higiene dan kualitas industri.',
    'Pesanan kue & roti\nSnack box & nasi kotak\nKatering acara\nPastry & dessert\nProduk kuliner kemasan'],
  ['tefa-dkv', 'dkv', 'TEFA DKV', '#1594C4', 'dkv', 'Studio kreatif sekolah — desain, foto, dan video.',
    'Teaching Factory DKV adalah studio kreatif Program Keahlian Desain Komunikasi Visual yang menerima proyek desain dan produksi konten dari sekolah, UMKM, dan masyarakat.',
    'Desain logo & identitas visual\nDesain banner, poster & media cetak\nFoto produk & dokumentasi acara\nVideo profil & konten media sosial\nDesain kemasan produk'],
  ['tefa-busana', 'tata-busana', 'TEFA Busana', '#7C4BC4', 'busana', 'Jasa jahit dan produk fashion karya siswa.',
    'Teaching Factory Busana adalah unit produksi Program Keahlian Tata Busana yang menerima pesanan jahitan dan memproduksi produk fashion dengan standar industri garmen.',
    'Jahit seragam & busana custom\nPermak & alterasi pakaian\nBusana muslim & kebaya\nProduk ecoprint & aksesoris\nSouvenir dan merchandise kain'],
].map(([slug, parent, name, color, icon, tagline, description, kompetensi], i) => ({
  slug, parent, name, color, icon, tagline, description, kompetensi, type: 'tefa', short: name, prospek: '', sort: 8 + i,
}));
DEFAULT_UNITS.push(...TEFA);

// ---------- 6 Wakil Kepala Sekolah (Waka) — menginput program sekolah, berita, agenda & foto kegiatan ----------
const WAKA = [
  ['waka-wmm', 'Waka Manajemen Mutu', 'WMM', '#0F766E', 'wmm', 'Menjamin mutu layanan pendidikan secara berkelanjutan.',
    'Wakil Kepala Sekolah Bidang Manajemen Mutu (WMM) mengoordinasikan sistem penjaminan mutu internal sekolah: penyusunan standar dan dokumen mutu, evaluasi diri sekolah, monitoring dan audit internal, serta persiapan akreditasi.',
    'Sistem penjaminan mutu internal (SPMI)\nPenyusunan dokumen & standar mutu\nEvaluasi diri sekolah\nMonitoring, evaluasi & audit internal\nPersiapan akreditasi sekolah'],
  ['waka-kurikulum', 'Waka Kurikulum', 'Kurikulum', '#1D4ED8', 'kurikulum', 'Merancang dan mengawal pembelajaran yang relevan dengan industri.',
    'Wakil Kepala Sekolah Bidang Kurikulum mengelola perencanaan dan pelaksanaan pembelajaran: kurikulum operasional sekolah, jadwal pelajaran, asesmen dan penilaian, serta penyelarasan kurikulum dengan dunia kerja.',
    'Kurikulum operasional satuan pendidikan\nJadwal pelajaran & pembagian tugas mengajar\nAsesmen, penilaian & rapor\nPenyelarasan kurikulum dengan industri\nSupervisi pembelajaran'],
  ['waka-kesiswaan', 'Waka Kesiswaan', 'Kesiswaan', '#D97706', 'kesiswaan', 'Membina karakter, minat, bakat, dan prestasi peserta didik.',
    'Wakil Kepala Sekolah Bidang Kesiswaan membina peserta didik melalui OSIS, ekstrakurikuler, pembinaan karakter dan tata tertib, serta pendampingan lomba dan prestasi siswa.',
    'Pembinaan OSIS & MPK\nKegiatan ekstrakurikuler\nPembinaan karakter & tata tertib\nPendampingan lomba & prestasi siswa\nLayanan kesejahteraan peserta didik'],
  ['waka-sarpras', 'Waka Sarana Prasarana', 'Sarpras', '#475569', 'sarpras', 'Menyediakan fasilitas belajar dan praktik yang layak dan aman.',
    'Wakil Kepala Sekolah Bidang Sarana dan Prasarana mengelola perencanaan, pengadaan, inventarisasi, pemeliharaan, dan pemanfaatan fasilitas sekolah termasuk ruang kelas, laboratorium, dan bengkel praktik.',
    'Perencanaan & pengadaan sarana prasarana\nInventarisasi aset sekolah\nPemeliharaan gedung, laboratorium & bengkel\nKebersihan, keamanan & keselamatan lingkungan\nPemanfaatan fasilitas sekolah'],
  ['waka-humas', 'Waka Hubungan Masyarakat', 'Humas', '#BE185D', 'humas', 'Menjalin kemitraan dengan masyarakat dan dunia industri.',
    'Wakil Kepala Sekolah Bidang Hubungan Masyarakat menjalin hubungan sekolah dengan orang tua, masyarakat, dan dunia usaha/dunia industri, termasuk kemitraan PKL serta publikasi informasi sekolah.',
    'Kemitraan dunia usaha & dunia industri\nKoordinasi praktik kerja lapangan (PKL)\nHubungan dengan orang tua & komite\nPublikasi & informasi sekolah\nKerja sama dengan instansi'],
].map(([slug, name, short, color, icon, tagline, description, kompetensi], i) => ({
  slug, name, short, color, icon, tagline, description, kompetensi, type: 'waka', prospek: '', sort: 20 + i,
}));
DEFAULT_UNITS.push(...WAKA);

// ---------- Migrasi untuk database yang sudah terpasang ----------
// Dijalankan sekali saat versi skema naik. Setiap perintah boleh gagal (mis. kolom sudah ada).
export const MIGRATIONS = [
  // v26: arsip tulisan guru yang tidak direvisi / tidak layak
  `ALTER TABLE posts ADD COLUMN archived_at TEXT`,
  `ALTER TABLE posts ADD COLUMN archive_reason TEXT`,
  `ALTER TABLE posts ADD COLUMN reminded_at TEXT`,
  // v24: revisi tulisan guru yang sudah tayang (versi lama tetap tayang sampai WMM menyetujui)
  `ALTER TABLE posts ADD COLUMN rev_data TEXT`,
  `ALTER TABLE posts ADD COLUMN rev_state TEXT`,
  `ALTER TABLE posts ADD COLUMN rev_note TEXT`,
  `ALTER TABLE posts ADD COLUMN rev_at TEXT`,
  // v23: tautan khusus untuk membagikan profil guru yang privat
  `ALTER TABLE teacher_profiles ADD COLUMN share_token TEXT`,
  `ALTER TABLE teacher_profiles ADD COLUMN share_expires TEXT`,
  `ALTER TABLE teacher_profiles ADD COLUMN share_created TEXT`,
  // v21: info layanan TEFA (jam buka, lokasi, catatan pemesanan)
  `ALTER TABLE units ADD COLUMN hours TEXT`,
  `ALTER TABLE units ADD COLUMN address TEXT`,
  `ALTER TABLE units ADD COLUMN order_note TEXT`,
  // v20: video (YouTube / TikTok / Instagram) di berita
  `ALTER TABLE posts ADD COLUMN video_url TEXT`,
  // v19: tulisan guru (opini, tips & tutorial, artikel praktis) + persetujuan WMM
  `ALTER TABLE users ADD COLUMN title TEXT`,
  `ALTER TABLE posts ADD COLUMN author_title TEXT`,
  `ALTER TABLE posts ADD COLUMN submitted_at TEXT`,
  `ALTER TABLE posts ADD COLUMN review_note TEXT`,
  `ALTER TABLE posts ADD COLUMN reviewed_by TEXT`,
  `ALTER TABLE posts ADD COLUMN reviewed_at TEXT`,
  `CREATE INDEX IF NOT EXISTS idx_posts_author ON posts(author_id, status)`,
  // v17: sinkronisasi SI-SARPRAS dengan aplikasi lama
  `ALTER TABLE sarpras_assets ADD COLUMN src_updated TEXT`,
  `ALTER TABLE sarpras_assets ADD COLUMN src_photo TEXT`,
  // v12: pamflet lowongan
  `ALTER TABLE lowongan ADD COLUMN poster TEXT`,
  `ALTER TABLE lowongan ADD COLUMN skey TEXT`,
  // v10: kunci nama DUDI untuk mencegah data ganda
  `ALTER TABLE dudi ADD COLUMN nkey TEXT`,
  // v9: video profil per unit
  `ALTER TABLE units ADD COLUMN video TEXT`,
  `UPDATE units SET video='https://www.youtube.com/watch?v=bDJ8VKRJwB8' WHERE slug='kuliner' AND (video IS NULL OR video='')`,
  `UPDATE units SET video='https://www.youtube.com/watch?v=B4fujDcNUfo' WHERE slug='perhotelan' AND (video IS NULL OR video='')`,
  `UPDATE units SET video='https://www.youtube.com/watch?v=MxgaMkUuK7c' WHERE slug='tata-busana' AND (video IS NULL OR video='')`,
  `UPDATE units SET video='https://www.youtube.com/watch?v=fvjZJHT3_pc' WHERE slug='dkv' AND (video IS NULL OR video='')`,
  `ALTER TABLE units ADD COLUMN parent TEXT`,
  // Multimedia -> DKV (hanya jika data lama masih ada)
  `UPDATE units SET slug='dkv', name='Desain Komunikasi Visual', short='DKV', icon='dkv',
     logo=CASE WHEN logo='/assets/img/logo-mm.png' THEN '' ELSE logo END,
     tagline='Desain grafis, fotografi, videografi, dan animasi untuk industri kreatif.'
   WHERE slug='multimedia' AND NOT EXISTS (SELECT 1 FROM units WHERE slug='dkv')`,
  `UPDATE posts SET unit_slug='dkv' WHERE unit_slug='multimedia'`,
  `UPDATE agenda SET unit_slug='dkv' WHERE unit_slug='multimedia'`,
  `UPDATE gallery SET unit_slug='dkv' WHERE unit_slug='multimedia'`,
  `UPDATE media SET unit_slug='dkv' WHERE unit_slug='multimedia'`,
  `UPDATE users SET unit_slug='dkv' WHERE unit_slug='multimedia'`,
  `UPDATE skema SET major='dkv' WHERE major='multimedia'`,
  `UPDATE lowongan SET majors=trim(replace(','||majors||',', ',multimedia,', ',dkv,'), ',') WHERE ','||majors||',' LIKE '%,multimedia,%'`,
  `UPDATE settings SET value=replace(value, 'Kuliner, Multimedia, dan Tata Busana — didukung', 'Kuliner, DKV, dan Tata Busana — dengan Teaching Factory di setiap keahlian, didukung') WHERE key='hero_subtitle'`,
  // v8: nama kanal yang sempat diisi manual -> link kanal resmi (ID pasti)
  `UPDATE settings SET value='https://www.youtube.com/channel/UCX2sYNy6UZ77yifIu7dr-TQ' WHERE key='youtube' AND lower(value) IN ('smknegeri8surabayaofficial32','@smknegeri8surabayaofficial32','https://www.youtube.com/@smknegeri8surabayaofficial32')`,
  `DELETE FROM cache WHERE key LIKE 'yt:%'`,
  // v5: akun Instagram resmi @skadela_sby (Facebook tetap @smekdels)
  `UPDATE settings SET value='skadela_sby' WHERE key='instagram' AND value='smekdels'`,
  `UPDATE settings SET value=replace(value, 'Instagram @smekdels', 'Instagram @skadela_sby') WHERE key='running_text'`,
  `UPDATE posts SET content=replace(content, 'Instagram dan Facebook <strong>@smekdels</strong>', 'Instagram <strong>@skadela_sby</strong>, Facebook <strong>@smekdels</strong>,') WHERE id=1`,
  `DELETE FROM cache WHERE key='ig'`,
  // v4: link kanal YouTube resmi
  `UPDATE settings SET value='https://www.youtube.com/channel/UCX2sYNy6UZ77yifIu7dr-TQ' WHERE key='youtube' AND value='smkn8sbyofficial'`,
  // v3: email resmi & nama kanal YouTube (hanya bila masih nilai bawaan lama)
  `UPDATE settings SET value='email@smkn8-sby.sch.id' WHERE key='email' AND value='admin@smkn8-sby.sch.id'`,
  `UPDATE posts SET content=replace(content, 'kanal YouTube <strong>smkn8sbyofficial</strong>', 'kanal YouTube <strong>SMK NEGERI 8 SURABAYA OFFICIAL</strong>') WHERE id=1`,
  `UPDATE posts SET content=replace(content, 'Multimedia, dan Tata Busana', 'Desain Komunikasi Visual (DKV), dan Tata Busana — serta Teaching Factory (TEFA) di setiap keahlian') WHERE id=1`,
  // v14: Waka SDM dihapus (tidak ada di struktur sekolah). Isinya dipindah ke "Sekolah (umum)", akunnya dihapus.
  `UPDATE posts SET unit_slug='sekolah' WHERE unit_slug='waka-sdm'`,
  `UPDATE agenda SET unit_slug='sekolah' WHERE unit_slug='waka-sdm'`,
  `UPDATE gallery SET unit_slug='sekolah' WHERE unit_slug='waka-sdm'`,
  `UPDATE prestasi SET unit_slug='sekolah' WHERE unit_slug='waka-sdm'`,
  `UPDATE programs SET unit_slug='sekolah' WHERE unit_slug='waka-sdm'`,
  `DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE unit_slug='waka-sdm')`,
  `DELETE FROM users WHERE unit_slug='waka-sdm'`,
  `DELETE FROM units WHERE slug='waka-sdm'`,
];
