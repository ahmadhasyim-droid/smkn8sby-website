// /sitemap.xml — daftar semua halaman publik untuk Google Search Console (dibuat otomatis dari database)
import { sitemapXml } from '../lib/seo.js';

export async function onRequestGet({ env }) {
  if (!env.DB) return new Response('Database belum terhubung', { status: 500 });
  return new Response(await sitemapXml(env.DB), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}
