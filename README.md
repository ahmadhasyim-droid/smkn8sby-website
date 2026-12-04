# Website SMK Negeri 8 Surabaya

Website resmi SMKN 8 Surabaya dengan **5 Program Keahlian** (Kecantikan, Perhotelan, Kuliner/Tata Boga, Desain Komunikasi Visual/DKV, Tata Busana), **1 Program Layanan Pendidikan Inklusi**, **2 Lembaga** (LSP P1 & Bursa Kerja Khusus), dan **5 Teaching Factory (TEFA)** — masing-masing punya halaman, kegiatan, agenda, galeri, dan akun pengelola sendiri.

Teknologi: **GitHub** (penyimpanan kode) → **Cloudflare Pages** (hosting gratis) + **Cloudflare D1** (database gratis). Tidak perlu hosting berbayar.

---

## 1. Struktur website

```
Beranda
├── Profil Sekolah (sambutan, sejarah, visi-misi)
├── Program Keahlian
│   ├── Kecantikan        → /jurusan/kecantikan
│   ├── Perhotelan        → /jurusan/perhotelan
│   ├── Kuliner/Tata Boga → /jurusan/kuliner
│   ├── DKV               → /jurusan/dkv
│   └── Tata Busana       → /jurusan/tata-busana
├── Lembaga
│   ├── LSP P1            → /lembaga/lsp   (+ daftar skema sertifikasi)
│   └── BKK               → /lembaga/bkk   (+ daftar lowongan kerja)
├── TEFA (Teaching Factory) — setara lembaga, terhubung ke jurusan induknya
│   ├── TEFA Kecantikan   → /tefa/kecantikan
│   ├── TEFA Perhotelan   → /tefa/perhotelan
│   ├── TEFA Kuliner      → /tefa/kuliner
│   ├── TEFA DKV          → /tefa/dkv
│   └── TEFA Busana       → /tefa/busana
├── Berita & Kegiatan (bisa difilter per jurusan/lembaga)
├── Agenda
├── Galeri
├── Kontak (formulir pesan + peta)
└── Panel Admin           → /admin
```

Setiap halaman jurusan berisi: profil, visi-misi, kompetensi, prospek karier, **skema LSP untuk jurusan itu**, **lowongan BKK yang relevan**, **tautan ke TEFA-nya**, kegiatan, agenda, galeri, dan kontak Kaprog.

Setiap halaman TEFA berisi: profil, **produk & layanan**, tombol **Pesan via WhatsApp** (muncul setelah nomor WA diisi), kegiatan, agenda, galeri, dan tautan ke program keahlian induknya.

## 2. Tingkatan akses (user)

| Peran | Bisa mengelola |
|---|---|
| **Administrator** | Semua: berita semua unit, agenda, galeri, profil semua jurusan/lembaga, lowongan, skema, pengaturan situs, pengguna, pesan masuk |
| **Pengelola Jurusan** (mis. akun Kuliner) | Berita/kegiatan, agenda, galeri, dan profil **jurusannya sendiri saja** |
| **Pengelola Lembaga LSP** | Seperti di atas + **Skema Sertifikasi** |
| **Pengelola Lembaga BKK** | Seperti di atas + **Lowongan Kerja** |
| **Pengelola TEFA** (mis. akun TEFA Kuliner) | Berita/kegiatan, agenda, galeri, dan profil + produk/layanan **TEFA-nya sendiri** |
| **Wakil Kepala Sekolah (Waka)** — WMM, Kurikulum, Kesiswaan, Sarpras, Humas | **Program Sekolah**, berita/kegiatan, agenda, foto kegiatan (galeri), prestasi, dan profil bidangnya sendiri |
| **Waka Humas** (tambahan) | Seperti Waka lain, **plus Lowongan Kerja (BKK) dan DUDI semua jurusan** — setara pengelola BKK |

Saran nama akun (dibuat oleh admin di menu **Pengguna & Akses**):

| Unit | Username contoh |
|---|---|
| Kecantikan | `kecantikan` |
| Perhotelan | `perhotelan` |
| Kuliner/Tata Boga | `kuliner` |
| DKV | `dkv` |
| Tata Busana | `tatabusana` |
| LSP P1 | `lsp` |
| BKK | `bkk` |
| TEFA Kecantikan | `tefa.kecantikan` |
| TEFA Perhotelan | `tefa.perhotelan` |
| TEFA Kuliner | `tefa.kuliner` |
| TEFA DKV | `tefa.dkv` |
| TEFA Busana | `tefa.busana` |
| Waka Manajemen Mutu | `waka.wmm` |
| Waka Kurikulum | `waka.kurikulum` |
| Waka Kesiswaan | `waka.kesiswaan` |
| Waka Sarana Prasarana | `waka.sarpras` |
| Waka Humas | `waka.humas` |

---

## 3. Cara memasang (sekali saja)

> Siapkan: akun **GitHub** dan akun **Cloudflare** (gratis). Tampilan dasbor Cloudflare bisa sedikit berbeda dari panduan ini, tetapi nama menunya sama.

### Langkah A — Unggah kode ke GitHub
1. Masuk ke github.com → klik **New repository** → beri nama `smkn8sby-website` → **Create repository**.
2. Klik **uploading an existing file**, lalu seret **seluruh isi folder** proyek ini (folder `public`, `functions`, `lib`, dan file `wrangler.toml`, `package.json`, `README.md`, `.gitignore`).
   > Penting: yang diunggah adalah *isi* folder, sehingga di halaman repo langsung terlihat folder `public` dan `functions`.
3. Klik **Commit changes**.

### Langkah B — Buat database D1
1. Masuk ke dash.cloudflare.com → menu **Storage & Databases → D1 SQL Database** → **Create**.
2. Nama database: `smkn8sby-db` → **Create**.
3. Salin **Database ID** (deretan huruf-angka panjang).
4. Kembali ke GitHub, buka file `wrangler.toml` → klik ikon pensil (Edit) → ganti
   `GANTI-DENGAN-DATABASE-ID-ANDA` dengan Database ID tadi → **Commit changes**.

### Langkah C — Hubungkan ke Cloudflare Pages
1. Di Cloudflare: **Workers & Pages → Create → Pages → Import an existing Git repository**.
2. Hubungkan akun GitHub, pilih repo `smkn8sby-website` → **Begin setup**.
3. Pengaturan build:
   - Framework preset: **None**
   - Build command: *(kosongkan)*
   - Build output directory: **`public`**
4. Klik **Save and Deploy**. Tunggu 1–2 menit hingga selesai.
5. Website sudah bisa dibuka di alamat `https://smkn8sby.pages.dev` (atau nama serupa).

> Tabel database dibuat **otomatis** saat website pertama kali dibuka — tidak perlu menjalankan SQL apa pun.

### Langkah D — Buat akun admin (SEGERA setelah deploy)
1. Buka `https://alamat-website-anda/admin`
2. Karena belum ada akun, akan muncul formulir **Buat akun admin**. Isi nama, username, dan password (min. 8 karakter).
3. Selesai — Anda langsung masuk ke panel.

> ⚠️ Lakukan langkah ini segera, karena formulir pembuatan admin pertama hanya muncul sekali dan dapat diisi siapa pun yang lebih dulu membukanya.

### Langkah E — Pasang domain sekolah (opsional)
1. Di proyek Pages → tab **Custom domains** → **Set up a custom domain**.
2. Masukkan mis. `smkn8-sby.sch.id` atau `www.smkn8-sby.sch.id`.
3. Ikuti petunjuk Cloudflare. Jika DNS domain `.sch.id` belum dikelola Cloudflare, tambahkan **CNAME** di pengelola DNS domain sekolah yang mengarah ke `smkn8sby.pages.dev` sesuai yang ditampilkan Cloudflare.

---

## 4. Yang perlu diisi admin setelah login

Menu **Pengaturan Situs**:
- Nama & foto kepala sekolah, kata sambutan
- NPSN, akreditasi, nomor telepon/WhatsApp
- Sejarah, visi, misi sekolah
- Angka statistik (jumlah siswa, guru, mitra industri, % lulusan terserap) — kosongkan bila tidak ingin ditampilkan
- Foto latar beranda (opsional) dan tautan SPMB/PPDB

Menu **Profil Jurusan & Lembaga** (atau oleh masing-masing pengelola):
- Logo jurusan/TEFA (logo LSP sudah terpasang; yang lain memakai ikon sementara)
- Untuk TEFA: daftar produk & layanan serta nomor WhatsApp pemesanan
- Foto sampul, nama Kaprog, kontak, visi-misi
- Periksa kembali daftar kompetensi, prospek karier, serta produk & layanan TEFA (sudah terisi contoh umum, silakan disesuaikan dengan kondisi nyata)

Alamat awal: *Jl. Kamboja No. 18, Surabaya* — mohon dicek dan dilengkapi.

## 5. Cara memperbarui tampilan/kode

Ubah file di GitHub (atau unggah ulang) → Cloudflare Pages otomatis men-deploy ulang dalam 1–2 menit. **Isi website (berita, foto, dll.) tidak hilang** karena tersimpan di database D1.

## 5a. Video YouTube & feed Instagram otomatis

**YouTube** — beranda (bagian *SMKN 8 TV*) dan halaman Galeri otomatis menampilkan video terbaru dari kanal
**SMK NEGERI 8 SURABAYA OFFICIAL** (`https://www.youtube.com/channel/UCX2sYNy6UZ77yifIu7dr-TQ`).
Tidak perlu API key. Daftar video diperbarui tiap 1 jam. Video baru diputar saat diklik, sehingga halaman tetap ringan.
Link kanal bisa diganti di *Admin → Pengaturan Situs → Kontak & media sosial* (gunakan link berbentuk `/channel/UC…`).

**Instagram** — ada 3 kemungkinan tampilan di beranda:
1. **Feed otomatis** (12 postingan terbaru, diperbarui tiap jam) — pilih salah satu sumber:
   - **Cara mudah — Behold.so:** daftar di behold.so → *Connect Instagram* (login @skadela_sby) → buat feed tipe **JSON** →
     salin URL feed (`https://feeds.behold.so/…`) → tempel di *Admin → Pengaturan Situs → URL feed Instagram (JSON)* → Simpan.
   - **Tanpa layanan pihak ketiga — access token Meta** (langkah di bawah).
2. **Postingan pilihan** — bila token belum ada, tempel link postingan IG (satu per baris) di
   *Admin → Pengaturan Situs → Video & Instagram otomatis*.
3. Bila keduanya kosong, tampil tombol **Ikuti @skadela_sby**.

### Cara mendapatkan token Instagram (sekali saja)
> Tampilan situs Meta sering berubah; nama menu bisa sedikit berbeda.
1. Pastikan akun **@skadela_sby** adalah akun **Profesional** (Bisnis/Kreator):
   aplikasi Instagram → Pengaturan → *Jenis akun dan alat* → *Beralih ke akun profesional*.
2. Buka **developers.facebook.com** → login → **My Apps → Create App**.
   Pilih use case **Instagram** (mis. *Manage messaging & content on Instagram*), beri nama aplikasi mis. "Website SMKN 8".
3. Di dasbor aplikasi: **Instagram → API setup with Instagram login** → bagian **Generate access tokens** → **Add account** → login sebagai @skadela_sby → izinkan.
   - Bila diminta, tambahkan @skadela_sby sebagai **Instagram Tester** di *App roles*, lalu terima undangannya di aplikasi Instagram
     (Pengaturan → *Aplikasi dan situs web* → *Undangan penguji*).
4. Klik **Generate token**, salin token yang muncul.
5. Tempel di **Admin → Pengaturan Situs → Instagram access token** → **Simpan**.

Token berlaku 60 hari dan **diperpanjang otomatis** oleh website setiap ±7 hari selama website dikunjungi.
Token tersimpan di database dan tidak pernah dikirim ke pengunjung. Bila feed berhenti (mis. token kedaluwarsa), ulangi langkah 4–5.

## 5b. Video profil, Perpustakaan & DUDI

- **Video profil sekolah** tampil di halaman *Profil Sekolah* (ubah di *Admin → Pengaturan Situs → Profil*).
- **Video profil jurusan** tampil di atas profil tiap jurusan (ubah di *Admin → Profil Jurusan, Lembaga & TEFA* → kolom *Link video profil YouTube*).
- **Perpustakaan** (`/perpustakaan`): video profil, deskripsi, dan tombol menuju perpustakaan digital
  (`perpustakaan.smkn8-sby.sch.id`). Atur di *Admin → Pengaturan Situs → Perpustakaan*.
- **DUDI / Mitra Industri** (`/dudi`): daftar industri mitra per jurusan, bisa dicari & difilter, dengan tautan peta.
  Data awal (130 entri) diambil dari data penempatan PKL/magang 2026–2027 — **hanya nama & alamat industri, tanpa data siswa**.
  Kelola di menu *Admin → DUDI / Mitra Industri*: admin & BKK untuk semua jurusan; pengelola jurusan untuk DUDI jurusannya sendiri.
  Halaman tiap jurusan juga menampilkan bagian *Mitra Industri (DUDI)*.

## 6. Catatan teknis

- **Pembaruan versi:** bila website versi lama (dengan jurusan *Multimedia*) sudah terlanjur dipasang, cukup unggah kode baru ke GitHub. Database otomatis diperbarui: Multimedia berganti menjadi DKV beserta berita, agenda, galeri, akun, skema, dan lowongannya, serta 5 TEFA ditambahkan. Tidak ada data yang hilang.

- Foto otomatis diperkecil di browser (maks. 1600 px) sebelum diunggah, lalu disimpan di D1.
  Paket gratis D1 menampung ±500 MB per database (kira-kira 1.500–2.500 foto). Bila suatu saat penuh, foto bisa dipindahkan ke Cloudflare R2.
- Password disimpan terenkripsi (PBKDF2), sesi login 7 hari, percobaan login dibatasi (8× per 15 menit).
- Cadangan database: Cloudflare D1 → `smkn8sby-db` → menu **Time Travel** (pemulihan hingga 30 hari ke belakang).

### Struktur folder
```
public/            → halaman website (HTML, CSS, JS, logo)
  admin/           → panel admin
  assets/css       → tampilan
  assets/js        → app.js (situs publik), admin.js (panel)
  _redirects       → alamat cantik /jurusan/..., /lembaga/..., /tefa/..., /berita/...
functions/api/     → API (backend) yang berjalan di Cloudflare
lib/schema.js      → struktur database + data awal 5 jurusan, 2 lembaga, 5 TEFA
lib/dudi-seed.js   → data awal DUDI (nama & alamat industri)
wrangler.toml      → konfigurasi Cloudflare (isi Database ID di sini)
```

### Menjalankan di komputer sendiri (opsional, untuk pengembang)
```bash
npm install
npx wrangler d1 create smkn8sby-db     # sekali saja, salin ID ke wrangler.toml
npm run dev                            # buka http://localhost:8788
```

---
Media sosial: Instagram **@skadela_sby** · Facebook **@smekdels** · YouTube **[SMK NEGERI 8 SURABAYA OFFICIAL](https://www.youtube.com/channel/UCX2sYNy6UZ77yifIu7dr-TQ)** · Email **email@smkn8-sby.sch.id**

## SI-SARPRAS (Sistem Informasi Sarana & Prasarana)

Halaman **/sarpras** menggantikan aplikasi lama `sarprassmkn8sby.web.app`. Seluruh datanya (61 aset, 46 lokasi, pengumuman, kop surat & template laporan) sudah dipindahkan otomatis saat website pertama kali diperbarui ke versi ini.

| Menu | Fungsi |
|---|---|
| Beranda | Pengumuman + banner, statistik (total aset, baik, rusak ringan, rusak berat, dokumen BAST), grafik sebaran per lokasi & proporsi kondisi, riwayat BAST/BAPB terbaru |
| Inventaris Aset | Cari & filter (lokasi, kondisi), QR per barang, rincian + foto. Pengelola: tambah/edit/hapus aset, unggah foto, **Impor Excel** (+ unduh template), **Kelola Lokasi** |
| Serah Terima (BAST/BAPB) | Arsip berita acara + filter jenis. Pengelola: buat/edit/hapus, unggah berkas PDF/gambar |
| Scan QR | Pindai stiker QR dengan kamera HP/laptop, atau cari manual dengan kode barang / kode TU |
| Laporan & Cetak | Laporan rekapitulasi berkop surat (bisa per lokasi), **Cetak**, **Export CSV**. Pengelola: edit template & kop surat |

**Siapa yang bisa mengelola:** akun **admin** dan akun **Waka Sarpras** (`waka.sarpras`, unit *Waka Sarana Prasarana*). Pengunjung lain hanya bisa melihat (sama seperti "Mode Publik" di aplikasi lama). Tombol **Login Admin** di SI-SARPRAS membuka halaman login lalu kembali otomatis ke /sarpras.

**Sinkron dari aplikasi lama** (tombol di menu Inventaris, mode pengelola): menarik aset baru, perubahan data, foto, BAST/BAPB, dan lokasi terbaru dari `sarprassmkn8sby.web.app`, lalu menyalin foto Google Drive ke database website. Aset yang sudah diubah di website baru tidak ditimpa; aset yang dihapus di aplikasi lama tidak ikut dihapus. Bisa diklik berulang kali selama masa peralihan.

Catatan: foto yang gagal disalin tetap ditampilkan langsung dari Google Drive aplikasi lama; foto & berkas baru disimpan di database website. Stiker QR baru mengarah ke `smkn8-sby.sch.id/sarpras?asset=KODE`; kode barang lama tetap sama sehingga dapat dicari lewat menu Scan QR → cari manual.

## Backup & Pemulihan (menu admin)

Menu **Backup & Pemulihan** (khusus admin, di grup *Sekolah*) melindungi data website dari terhapus/rusak.

- **Unduh backup** — seluruh isi website (pengaturan, unit, akun, berita, agenda, galeri, program, prestasi, lowongan, skema, DUDI, pesan, SI-SARPRAS, serta gambar & berkas unggahan) diunduh menjadi satu file `.json`. Simpan di 2 tempat berbeda (mis. Google Drive sekolah & flashdisk). File berisi akun pengguna (password dalam bentuk hash) dan pesan masuk — **jangan dibagikan**.
- **Pengingat berkala** — dasbor admin menampilkan peringatan merah bila backup terakhir sudah lewat batas (default 7 hari; bisa diubah 1/3/7/14/30 hari).
- **Pulihkan** — pilih file backup, centang jenis data yang ingin dipulihkan, pilih **Ganti** (isi persis seperti file) atau **Gabungkan**, ketik `PULIHKAN`. Secara bawaan sistem otomatis mengunduh backup kondisi saat ini sebelum memulihkan. Akun admin yang sedang dipakai tidak ikut terhapus.
- **Riwayat** — setiap unduh & pemulihan tercatat (waktu, oleh siapa, jumlah data).

Lapisan pengaman tambahan: Cloudflare D1 memiliki fitur **Time Travel** yang dapat mengembalikan seluruh database ke titik waktu tertentu (beberapa hari terakhir, tergantung paket akun Cloudflare). Caranya lewat terminal:
`npx wrangler d1 time-travel info smkn8sby-db` lalu `npx wrangler d1 time-travel restore smkn8sby-db --timestamp=<waktu>`.

## Pesan Masuk & Notifikasi email

**Siapa yang bisa membaca Pesan Masuk:** admin, akun **BKK**, dan akun **Waka Humas** (menu *Pesan Masuk* di grup unitnya, lengkap dengan jumlah pesan belum dibaca). Ketiganya bisa membalas lewat email/WhatsApp dan menandai dibaca; **menghapus pesan hanya bisa oleh admin**. Akun lain (jurusan, LSP, TEFA, Waka lain) tidak bisa membuka pesan.

**Notifikasi email:** setiap pesan baru dari formulir kontak otomatis dikirim juga ke email yang diatur di *Pengaturan Situs → Notifikasi email pesan masuk* (bawaan: `email@smkn8-sby.sch.id`, boleh beberapa alamat dipisah koma). Tombol **Balas** di email langsung membalas ke pengirim. Pengiriman memakai layanan **Resend** (gratis 100 email/hari, 3.000/bulan).

Cara mengaktifkan (sekali saja):
1. Daftar gratis di **resend.com** → menu **Domains → Add Domain** → isi `smkn8-sby.sch.id`.
2. Resend menampilkan beberapa catatan DNS (DKIM, SPF/MX untuk subdomain `send`). Tambahkan di **Cloudflare → smkn8-sby.sch.id → DNS → Records** persis seperti yang diminta, lalu klik **Verify** di Resend. Catatan ini memakai subdomain khusus, sehingga **tidak mengganggu email sekolah yang sudah ada**.
3. Di Resend buka **API Keys → Create API Key** (izin *Sending access*), salin kuncinya (`re_…`).
4. Di Cloudflare buka **Workers & Pages → smkn8sby-website → Settings → Variables and Secrets → Add**: Type **Secret**, Name `RESEND_API_KEY`, Value kunci tadi, untuk **Production** → Save.
5. Lakukan deploy ulang (Deployments → ⋯ → Retry deployment) agar kunci terbaca.
6. Panel admin → Pengaturan Situs → *Notifikasi email pesan masuk* → **Kirim email uji coba**. Status berubah menjadi **Aktif** bila berhasil.

Selama kunci belum dipasang, pesan tetap tersimpan di panel seperti biasa (hanya tidak dikirim ke email).

## Tulisan Guru (Opini, Tips & Tutorial, Artikel Praktis) + persetujuan WMM

**Peran Guru Penulis** — setiap guru mendapat akun sendiri. Menu yang tampil hanya *Dasbor* dan *Tulisan Saya*. Guru hanya dapat memilih jenis tulisan **Opini**, **Tips & Tutorial**, atau **Artikel Praktis**, dan **tidak dapat menerbitkan sendiri**: tombolnya *Simpan draf* atau *Kirim ke WMM*. Tulisan yang sudah tayang tidak bisa diubah/dihapus oleh guru.

**Membuat akun guru:** Admin → *Pengguna & Akses* → **Tambah guru sekaligus** → tempel daftar guru, satu per baris (`Nama & gelar ; Jabatan/Mapel`, bisa disalin dari Excel). Username & password dibuat otomatis; setelah dibuat, **unduh daftar (CSV)** atau **cetak kartu login** untuk dibagikan — password hanya ditampilkan sekali. Satu per satu juga bisa lewat *Tambah pengguna* → peran *Guru Penulis*.

**Persetujuan WMM:** akun **Waka Manajemen Mutu** (dan admin) mendapat menu **Persetujuan Tulisan** dengan angka antrean. Tab *Menunggu / Dikembalikan / Sudah tayang*. Pada *Periksa*, WMM bisa memperbaiki salah ketik, lalu **Setujui & tayangkan** atau **Kembalikan untuk revisi** (wajib menulis catatan; catatan tampil di akun guru). Tulisan yang sudah tayang juga bisa ditarik kembali.

**Di website:** tulisan yang disetujui tampil di *Berita* (filter **Tulisan Guru**, Opini, Tips & Tutorial, Artikel Praktis) dan di menu *Informasi → Opini & Artikel Guru*, lengkap dengan **nama penulis**, jabatan, dan kotak *Tentang penulis*.

## Video di berita (YouTube, TikTok, Reels Instagram)

Di formulir **Berita & Kegiatan** (dan tulisan guru) ada kolom **Link video (opsional)**. Tempel link video, lalu pratinjau langsung tampil di bawah kolom. Setelah disimpan, video **bisa diputar langsung di halaman berita** (di bawah isi berita), lengkap dengan tautan "Buka di YouTube/TikTok/Instagram ↗". Kartu berita di daftar mendapat label **▶ YouTube / TikTok / Instagram**; bila berita tidak punya gambar sampul, thumbnail YouTube dipakai otomatis.

Link yang dikenali:
- YouTube: `youtube.com/watch?v=…`, `youtu.be/…`, `youtube.com/shorts/…` (Shorts tampil tegak)
- TikTok: `tiktok.com/@akun/video/…`. Link pendek `vt.tiktok.com/…` otomatis dicari alamat lengkapnya saat disimpan.
- Instagram: `instagram.com/reel/…` atau `instagram.com/p/…`

Video/akun harus **publik** agar bisa diputar di website.

## Toko TEFA & Katalog Produk/Layanan

**Untuk pengunjung**
- Halaman tiap TEFA (mis. `/tefa/kuliner`) → tab **Produk & Pemesanan**: info jam layanan, lokasi, WhatsApp, catatan pemesanan, langkah cara memesan, lalu **katalog** (foto, kategori, harga, estimasi waktu, label Terlaris/Baru/Promo/Pre-order) dengan **pencarian** dan **filter kategori**.
- Halaman gabungan **Toko TEFA** di **/tefa** (menu *TEFA → Toko TEFA*, tombol *Belanja di Toko TEFA* di beranda, tautan di footer): produk kelima TEFA sekaligus dengan filter per TEFA & kategori. Bisa langsung membuka TEFA tertentu: `/tefa?tefa=kuliner`.
- Tombol **Pesan** membuka formulir singkat (nama, jumlah, tanggal, catatan) lalu meneruskan ke **WhatsApp TEFA** dengan pesan pesanan yang sudah tersusun. Tidak ada pembayaran online; harga & jadwal dikonfirmasi petugas TEFA lewat WhatsApp.

**Untuk pengelola TEFA** (akun unit TEFA; admin juga bisa untuk semua TEFA)
- Menu **Katalog Produk & Layanan**: tambah/ubah/hapus produk, foto, kategori (ada saran), harga + keterangan harga (mis. *mulai*, *per porsi*), estimasi waktu, label, urutan, dan tampil/sembunyikan.
- **Profil Unit**: isi **No. WhatsApp pemesanan** (bila kosong memakai WhatsApp sekolah), **Jam layanan**, **Lokasi layanan**, dan **Catatan pemesanan**.
- Daftar "Produk & layanan" lama otomatis dijadikan item katalog awal (tanpa foto & harga); tinggal dilengkapi.

## SEO & Google Search Console (v40)
- `/sitemap.xml` dibuat otomatis dari database (halaman utama, jurusan, lembaga, TEFA, berita, artikel guru).
- Setiap halaman mendapat judul, deskripsi, tautan kanonik, Open Graph, dan data terstruktur (School, NewsArticle/Article, Breadcrumb) lewat `functions/_middleware.js` + `lib/seo.js`.
- Salinan di `*.pages.dev` otomatis `noindex` agar tidak bersaing dengan domain resmi.
- Daftarkan domain di https://search.google.com/search-console (properti **Domain**, verifikasi lewat record TXT di DNS Cloudflare), lalu kirim sitemap `https://smkn8-sby.sch.id/sitemap.xml`.
- Pengaturan Situs → "Google & mesin pencari": kode verifikasi tag HTML (opsional) dan izin profil guru diindeks (default: tidak).
