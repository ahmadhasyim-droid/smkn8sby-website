// Menyisipkan judul, deskripsi, tautan kanonik, data terstruktur & ringkasan isi ke setiap halaman publik
// agar mudah dibaca Google dan tampil rapi saat dibagikan ke WhatsApp/Facebook.
import { pageSeo, applySeo } from '../lib/seo.js';

export async function onRequest(ctx) {
  const { request, env } = ctx;
  const url = new URL(request.url);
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
