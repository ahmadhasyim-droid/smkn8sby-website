// Menyisipkan judul, deskripsi, tautan kanonik, data terstruktur & ringkasan isi ke setiap halaman publik
// agar mudah dibaca Google dan tampil rapi saat dibagikan ke WhatsApp/Facebook.
import { pageSeo, applySeo } from '../lib/seo.js';

export async function onRequest(ctx) {
  const { request, env } = ctx;
  const url = new URL(request.url);
  // 1) www.smkn8-sby.sch.id -> smkn8-sby.sch.id (satu alamat resmi agar peringkat Google tidak terbagi dua)
  if (url.hostname === 'www.smkn8-sby.sch.id') {
    url.hostname = 'smkn8-sby.sch.id';
    return Response.redirect(url.toString(), 301);
  }
  // 2) Alamat lama website WordPress (sebelum 2026) yang masih tersimpan di Google -> halaman baru yang sesuai
  if (request.method === 'GET' && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/assets/')) {
    const to = await legacyTarget(env, url).catch(() => '');
    if (to) return Response.redirect(new URL(to, url.origin).toString(), 301);
  }
  const res = await ctx.next();
  try {
    if (!['GET', 'HEAD'].includes(request.method) || url.pathname.startsWith('/api/') || url.pathname.startsWith('/assets/')) return res;
    if (url.pathname === '/sitemap.xml' || url.pathname === '/robots.txt') return res;
    if (res.status !== 200 || !(res.headers.get('Content-Type') || '').includes('text/html') || !env.DB) return res;
    const seo = await pageSeo(env.DB, url);
    if (!seo) return res;
    const html = applySeo(await res.text(), seo, url.hostname);
    const headers = new Headers(res.headers);
    headers.delete('Content-Length'); headers.delete('ETag');
    headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
    return new Response(request.method === 'HEAD' ? null : html, { status: 200, headers });
  } catch (e) {
    return res; // bila ada kendala, halaman tetap tampil seperti biasa
  }
}

// Pola alamat WordPress lama: /2021/01/29/judul/, /category/.., /tag/.., /page/3/, /?p=psb, /wp-content/..
async function legacyTarget(env, url) {
  const p = url.pathname;
  const m = p.match(/^\/\d{4}\/\d{2}(?:\/\d{2})?\/([^/]+)\/?$/);
  if (m) {
    const slug = decodeURIComponent(m[1]).toLowerCase();
    const row = env.DB ? await env.DB.prepare(`SELECT slug FROM posts WHERE slug=? AND status='publish'`).bind(slug).first() : null;
    return row ? '/berita/' + encodeURIComponent(row.slug) : '/berita';
  }
  if (/^\/\d{4}(\/\d{2})?\/?$/.test(p)) return '/berita';
  if (/^\/(category|tag|author)\//.test(p)) return /pengumuman|berita|kegiatan|news/i.test(p) ? '/berita' : '/';
  if (/^\/page\/\d+\/?$/.test(p)) return '/';
  if (p === '/' && (url.searchParams.has('p') || url.searchParams.has('page_id') || url.searchParams.has('cat'))) return '/';
  if (/^\/(feed|comments\/feed)\/?$/.test(p)) return '/berita';
  return '';
}
