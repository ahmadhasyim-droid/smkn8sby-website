// =============================================================
//  SEO: judul, deskripsi, tautan kanonik, data terstruktur & sitemap
//  Dipakai oleh functions/_middleware.js dan functions/sitemap.xml.js
// =============================================================

export const SITE_URL = 'https://smkn8-sby.sch.id';

// Halaman statis yang boleh diindeks (path -> judul & deskripsi)
export const STATIC_PAGES = {
  '/': null, // beranda memakai nama & deskripsi sekolah
  '/profil': ['Profil Sekolah', 'Profil SMK Negeri 8 Surabaya: sejarah, visi & misi, struktur, program keahlian, dan layanan sekolah vokasi di Surabaya.'],
  '/program': ['Program Sekolah', 'Program kerja dan kegiatan unggulan SMK Negeri 8 Surabaya.'],
  '/berita': ['Berita & Kegiatan', 'Berita dan kegiatan terbaru SMK Negeri 8 Surabaya serta program keahliannya.'],
  '/agenda': ['Agenda', 'Jadwal kegiatan dan agenda SMK Negeri 8 Surabaya.'],
  '/galeri': ['Galeri', 'Foto dan video kegiatan siswa dan guru SMK Negeri 8 Surabaya.'],
  '/prestasi': ['Prestasi Siswa', 'Prestasi dan juara lomba siswa SMK Negeri 8 Surabaya dari tingkat kota hingga internasional.'],
  '/dudi': ['DUDI / Mitra Industri', 'Mitra dunia usaha dan dunia industri (DUDI) tempat praktik kerja lapangan siswa SMK Negeri 8 Surabaya.'],
  '/fasilitas': ['Fasilitas', 'Fasilitas SMK Negeri 8 Surabaya: ruang kelas, laboratorium & bengkel praktik, Teaching Factory, aula, dan sarana pendukung.'],
  '/kontak': ['Kontak', 'Alamat, telepon, email, dan media sosial SMK Negeri 8 Surabaya.'],
  '/perpustakaan': ['Perpustakaan', 'Perpustakaan SMK Negeri 8 Surabaya.'],
  '/tefa': ['Toko TEFA', 'Produk dan layanan karya siswa Teaching Factory SMK Negeri 8 Surabaya: kue & katering, salon & spa, desain & foto, busana, dan perhotelan.'],
  '/guru': ['Profil Guru', 'Direktori guru SMK Negeri 8 Surabaya.'],
};
const ALIAS = { '/toko': '/tefa', '/index': '/', '/index.html': '/' };
const NOINDEX = /^\/(admin|sarpras|login|api)(\/|$)/;

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const text = (html, max) => {
  const t = String(html || '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ').trim();
  return max && t.length > max ? t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : t;
};
const abs = (u) => (!u ? '' : /^https?:\/\//i.test(u) ? u : SITE_URL + (u.startsWith('/') ? u : '/' + u));
const ldJson = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

export const unitPath = (u) => (u.type === 'lembaga' ? `/lembaga/${u.slug}` : u.type === 'waka' ? `/waka/${u.slug.replace(/^waka-/, '')}`
  : u.type === 'tefa' ? `/tefa/${u.slug.replace(/^tefa-/, '')}` : u.type === 'jurusan' ? `/jurusan/${u.slug}` : '');

async function settings(db) {
  const r = (await db.prepare(`SELECT key,value FROM settings WHERE key IN ('school_name','school_short','tagline','hero_subtitle','address','phone','email','instagram','facebook','youtube','hero_image','guru_profiles','seo_guru','google_verify')`).all()).results;
  const s = Object.fromEntries(r.map((x) => [x.key, x.value]));
  return { school_name: 'SMK Negeri 8 Surabaya', school_short: 'SMKN 8 Surabaya', tagline: 'Sekolah vokasi di jantung Kota Pahlawan', ...Object.fromEntries(Object.entries(s).filter(([, v]) => v != null)) };
}
const guruIndexable = (s) => s.guru_profiles !== '0' && s.seo_guru === '1';

function schoolLd(s) {
  const social = (v, base) => (!v ? '' : /^https?:\/\//i.test(v) ? v : base + String(v).replace(/^@/, ''));
  const o = {
    '@context': 'https://schema.org', '@type': ['School', 'EducationalOrganization'], '@id': SITE_URL + '/#sekolah',
    name: s.school_name, alternateName: [s.school_short, 'SMKN 8 SBY', 'SMK Negeri 8 Surabaya'].filter((v, i, a) => v && v !== s.school_name && a.indexOf(v) === i),
    url: SITE_URL + '/', logo: SITE_URL + '/assets/img/emblem-smkn8.png', image: SITE_URL + '/assets/img/og-image.jpg',
    description: s.hero_subtitle || s.tagline,
    address: { '@type': 'PostalAddress', streetAddress: (s.address || '').replace(/,?\s*Surabaya.*$/i, '') || undefined, addressLocality: 'Surabaya', addressRegion: 'Jawa Timur', addressCountry: 'ID' },
    sameAs: [social(s.instagram, 'https://www.instagram.com/'), social(s.facebook, 'https://www.facebook.com/'), social(s.youtube, 'https://www.youtube.com/@')].filter(Boolean),
  };
  if (s.email) o.email = s.email;
  if (s.phone) o.telephone = s.phone;
  return o;
}
const crumbsLd = (items) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE_URL + path })) });

// Menghasilkan data SEO untuk satu URL. null = biarkan halaman apa adanya.
export async function pageSeo(db, url) {
  let path = url.pathname.replace(/\/+$/, '') || '/';
  path = ALIAS[path] || path.replace(/\.html$/, '') || '/';
  const s = await settings(db);
  const site = s.school_short;
  const out = { robots: 'index,follow', canonical: SITE_URL + (path === '/' ? '/' : path), image: SITE_URL + '/assets/img/og-image.jpg', type: 'website', ld: [], body: '', verify: s.google_verify || '' };
  const homeLinks = async () => {
    const u = (await db.prepare(`SELECT slug,type,name,tagline FROM units WHERE type IN ('jurusan','lembaga','tefa') ORDER BY sort`).all()).results;
    return `<ul>${u.map((x) => `<li><a href="${unitPath(x)}">${esc(x.name)}</a>${x.tagline ? ` — ${esc(x.tagline)}` : ''}</li>`).join('')}</ul>`;
  };

  if (NOINDEX.test(path)) return { ...out, robots: 'noindex,nofollow', canonical: '' };

  if (path === '/') {
    out.title = `${s.school_name} — ${s.tagline}`;
    out.description = text(s.hero_subtitle, 300) || out.title;
    if (s.hero_image) out.image = abs(s.hero_image);
    out.ld.push(schoolLd(s), { '@context': 'https://schema.org', '@type': 'WebSite', name: s.school_name, url: SITE_URL + '/', publisher: { '@id': SITE_URL + '/#sekolah' } });
    out.body = `<h1>${esc(s.school_name)}</h1><p>${esc(s.tagline)}. ${esc(text(s.hero_subtitle))}</p><h2>Program keahlian, layanan &amp; lembaga</h2>${await homeLinks()}`;
    return out;
  }

  if (STATIC_PAGES[path]) {
    const [t, d] = STATIC_PAGES[path];
    if (path === '/guru' && s.guru_profiles === '0') return { ...out, robots: 'noindex,follow', canonical: '' };
    const kat = url.searchParams.get('kategori');
    if (path === '/berita' && kat === 'tulisan-guru') {
      out.title = `Opini & Artikel Guru — ${site}`;
      out.description = 'Opini, tips, tutorial, dan artikel praktis karya guru SMK Negeri 8 Surabaya.';
      out.canonical = SITE_URL + '/berita?kategori=tulisan-guru';
    } else {
      out.title = `${t} — ${site}`; out.description = d;
    }
    out.ld.push(crumbsLd([['Beranda', '/'], [out.title.split(' — ')[0], path]]));
    out.body = `<h1>${esc(out.title.split(' — ')[0])}</h1><p>${esc(out.description)}</p>`;
    return out;
  }

  let m = path.match(/^\/(jurusan|lembaga|tefa|waka)\/([\w-]+)$/);
  if (m) {
    const slug = m[2]; const alt = m[1] === 'tefa' ? 'tefa-' + slug : m[1] === 'waka' ? 'waka-' + slug : slug;
    const u = await db.prepare(`SELECT slug,type,name,short,tagline,description,cover,logo,kompetensi,prospek FROM units WHERE slug IN (?,?) LIMIT 1`).bind(alt, slug).first();
    if (!u) return { ...out, robots: 'noindex,follow', canonical: '' };
    out.canonical = SITE_URL + (unitPath(u) || path);
    const kind = u.type === 'jurusan' ? (u.slug === 'inklusi' ? 'Program Layanan' : 'Program Keahlian') : u.type === 'tefa' ? 'Teaching Factory' : u.type === 'waka' ? 'Bidang' : 'Lembaga';
    out.title = `${u.name} — ${kind} ${site}`;
    out.description = text(u.description, 300) || `${u.name}: ${u.tagline || ''} — ${s.school_name}.`;
    if (u.cover || u.logo) out.image = abs(u.cover || u.logo);
    const parentName = { jurusan: ['Program Keahlian', '/#program'], lembaga: ['Lembaga', '/profil'], tefa: ['Toko TEFA', '/tefa'], waka: ['Profil', '/profil'] }[u.type] || ['Profil', '/profil'];
    out.ld.push(crumbsLd([['Beranda', '/'], parentName, [u.name, unitPath(u) || path]]));
    out.body = `<h1>${esc(u.name)}</h1><p><strong>${esc(kind)} ${esc(s.school_name)}</strong>${u.tagline ? ` — ${esc(u.tagline)}` : ''}</p>`
      + (u.description ? `<p>${esc(text(u.description, 1200))}</p>` : '')
      + (u.kompetensi ? `<h2>Kompetensi</h2><p>${esc(text(u.kompetensi, 600))}</p>` : '')
      + (u.prospek ? `<h2>Prospek kerja</h2><p>${esc(text(u.prospek, 600))}</p>` : '');
    return out;
  }

  m = path.match(/^\/berita\/([^/]+)$/);
  if (m) {
    const slug = decodeURIComponent(m[1]);
    const p = await db.prepare(`SELECT p.slug,p.title,p.excerpt,p.content,p.cover,p.category,p.author_name,p.published_at,p.updated_at,u.name unit_name
      FROM posts p LEFT JOIN units u ON u.slug=p.unit_slug WHERE p.slug=? AND p.status='publish'`).bind(slug).first();
    if (!p) return { ...out, robots: 'noindex,follow', canonical: '' };
    const guru = p.category === 'tulisan-guru';
    out.canonical = SITE_URL + '/berita/' + encodeURIComponent(p.slug);
    out.title = `${p.title} — ${site}`;
    out.description = text(p.excerpt, 300) || text(p.content, 160);
    out.type = 'article';
    if (p.cover) out.image = abs(p.cover);
    out.published = p.published_at || '';
    out.ld.push({
      '@context': 'https://schema.org', '@type': guru ? 'Article' : 'NewsArticle', headline: text(p.title, 110), description: out.description,
      image: [out.image], datePublished: p.published_at || undefined, dateModified: p.updated_at || p.published_at || undefined,
      author: guru && p.author_name ? { '@type': 'Person', name: p.author_name } : { '@type': 'Organization', name: p.unit_name || s.school_name, url: SITE_URL + '/' },
      publisher: { '@id': SITE_URL + '/#sekolah', '@type': 'EducationalOrganization', name: s.school_name, logo: { '@type': 'ImageObject', url: SITE_URL + '/assets/img/emblem-smkn8.png' } },
      mainEntityOfPage: out.canonical,
    }, crumbsLd([['Beranda', '/'], guru ? ['Opini & Artikel Guru', '/berita?kategori=tulisan-guru'] : ['Berita & Kegiatan', '/berita'], [text(p.title, 80), '/berita/' + encodeURIComponent(p.slug)]]));
    out.body = `<article><h1>${esc(p.title)}</h1><p><small>${esc([p.unit_name, p.author_name, (p.published_at || '').slice(0, 10)].filter(Boolean).join(' · '))}</small></p><p>${esc(text(p.content, 1500))}</p></article>`;
    return out;
  }

  m = path.match(/^\/guru\/([^/]+)$/);
  if (m) {
    // profil guru: hanya bila admin mengizinkan, profil publik, dan bukan tautan khusus (?k=)
    if (!guruIndexable(s) || url.searchParams.has('k')) return { ...out, robots: 'noindex,nofollow', canonical: '' };
    const g = await db.prepare(`SELECT slug,full_name,position,subjects,bio,photo FROM teacher_profiles WHERE slug=? AND visibility='public' AND hidden=0`).bind(decodeURIComponent(m[1])).first();
    if (!g) return { ...out, robots: 'noindex,nofollow', canonical: '' };
    out.canonical = SITE_URL + '/guru/' + encodeURIComponent(g.slug);
    out.title = `${g.full_name} — ${g.position || 'Guru'} ${site}`;
    out.description = text(g.bio, 250) || `${g.full_name}, ${g.position || 'guru'} di ${s.school_name}${g.subjects ? ` (${g.subjects})` : ''}.`;
    if (g.photo) out.image = abs(g.photo);
    out.type = 'profile';
    out.ld.push({ '@context': 'https://schema.org', '@type': 'ProfilePage', mainEntity: { '@type': 'Person', name: g.full_name, jobTitle: g.position || undefined, worksFor: { '@id': SITE_URL + '/#sekolah', '@type': 'School', name: s.school_name } } });
    out.body = `<h1>${esc(g.full_name)}</h1><p>${esc(g.position || '')} — ${esc(s.school_name)}</p>${g.bio ? `<p>${esc(text(g.bio, 800))}</p>` : ''}`;
    return out;
  }
  return null; // halaman lain (404 dsb.) tidak diubah
}

// Sisipkan data SEO ke HTML halaman
export function applySeo(html, seo, host) {
  const onMain = host === 'smkn8-sby.sch.id' || host === 'www.smkn8-sby.sch.id';
  const robots = onMain ? seo.robots : 'noindex,nofollow'; // salinan di *.pages.dev / localhost tidak diindeks
  if (seo.title) html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(seo.title)}</title>`);
  if (seo.description) html = html.replace(/<meta name="description"[^>]*>/, '');
  html = html.replace(/<meta property="og:[^>]*>\s*/g, '');
  const head = [
    seo.description && `<meta name="description" content="${esc(seo.description)}">`,
    `<meta name="robots" content="${robots}">`,
    seo.canonical && `<link rel="canonical" href="${esc(seo.canonical)}">`,
    seo.verify && `<meta name="google-site-verification" content="${esc(seo.verify.replace(/^.*content=["']?([\w-]+).*$/s, '$1'))}">`,
    seo.title && `<meta property="og:title" content="${esc(seo.title)}">`,
    seo.description && `<meta property="og:description" content="${esc(seo.description)}">`,
    `<meta property="og:image" content="${esc(seo.image)}">`,
    `<meta property="og:type" content="${seo.type}">`,
    seo.canonical && `<meta property="og:url" content="${esc(seo.canonical)}">`,
    `<meta property="og:site_name" content="SMK Negeri 8 Surabaya">`, `<meta property="og:locale" content="id_ID">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    seo.published && `<meta property="article:published_time" content="${esc(seo.published)}">`,
    ...seo.ld.map(ldJson),
  ].filter(Boolean).join('\n');
  html = html.replace('</head>', head + '\n</head>');
  // Ringkasan isi halaman untuk mesin pencari; langsung diganti tampilan lengkap begitu JavaScript berjalan
  if (seo.body) html = html.replace(/<main id="main">[\s\S]*?<\/main>/, `<main id="main"><div class="seo-pre wrap">${seo.body}</div></main>`);
  return html;
}

// sitemap.xml
export async function sitemapXml(db) {
  const s = await settings(db);
  const day = (d) => (d ? String(d).slice(0, 10) : '');
  const urls = [];
  const add = (path, lastmod, pri) => urls.push(`<url><loc>${esc(SITE_URL + path)}</loc>${lastmod ? `<lastmod>${esc(day(lastmod))}</lastmod>` : ''}${pri ? `<priority>${pri}</priority>` : ''}</url>`);
  const latest = await db.prepare(`SELECT MAX(COALESCE(updated_at,published_at)) d FROM posts WHERE status='publish'`).first('d').catch(() => '');
  for (const p of Object.keys(STATIC_PAGES)) {
    if (p === '/guru' && s.guru_profiles === '0') continue;
    add(p, p === '/' || p === '/berita' ? latest : '', p === '/' ? '1.0' : '0.7');
  }
  add('/berita?kategori=tulisan-guru', latest, '0.6');
  const units = (await db.prepare(`SELECT slug,type,updated_at FROM units ORDER BY sort`).all()).results;
  for (const u of units) { const p = unitPath(u); if (p) add(p, u.updated_at, u.type === 'jurusan' ? '0.9' : '0.8'); }
  const posts = (await db.prepare(`SELECT slug,published_at,updated_at FROM posts WHERE status='publish' ORDER BY published_at DESC LIMIT 5000`).all()).results;
  for (const p of posts) add('/berita/' + encodeURIComponent(p.slug), p.updated_at || p.published_at, '0.6');
  if (guruIndexable(s)) {
    const g = (await db.prepare(`SELECT slug,updated_at FROM teacher_profiles WHERE visibility='public' AND hidden=0 AND slug IS NOT NULL`).all().catch(() => ({ results: [] }))).results;
    for (const x of g) add('/guru/' + encodeURIComponent(x.slug), x.updated_at, '0.4');
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}
