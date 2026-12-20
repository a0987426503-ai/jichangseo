import type { APIRoute } from 'astro';
import { getAllBrands, getAllGuides, getPublishedArticles, getSiteConfig } from '@/lib/data/ssot';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeDate(raw: string | undefined, fallback = '2026-12-20'): string {
  if (!raw) return fallback;
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : fallback;
}

interface SitemapEntry {
  path: string;
  lastmod: string;
  changefreq: 'weekly' | 'monthly';
  priority: string;
}

export const GET: APIRoute = () => {
  const site = getSiteConfig();
  const brands = getAllBrands();
  const guides = getAllGuides();
  const articles = getPublishedArticles();
  const defaultMod = '2026-12-20';
  const latestGuideMod = guides.reduce((latest, g) => (g.dateModified > latest ? g.dateModified : latest), defaultMod);
  const latestArticleMod = articles.reduce((latest, a) => (a.dateModified > latest ? a.dateModified : latest), latestGuideMod);

  const staticEntries: SitemapEntry[] = [
    { path: '/', lastmod: latestGuideMod, changefreq: 'weekly', priority: '1.0' },
    { path: '/rankings/', lastmod: defaultMod, changefreq: 'weekly', priority: '0.9' },
    { path: '/brands/', lastmod: defaultMod, changefreq: 'weekly', priority: '0.9' },
    { path: '/compare/', lastmod: defaultMod, changefreq: 'weekly', priority: '0.8' },
    { path: '/tools/', lastmod: defaultMod, changefreq: 'monthly', priority: '0.8' },
    { path: '/guides/', lastmod: latestGuideMod, changefreq: 'weekly', priority: '0.9' },
    { path: '/articles/', lastmod: latestArticleMod, changefreq: 'weekly', priority: '0.8' },
    { path: '/faq/', lastmod: defaultMod, changefreq: 'monthly', priority: '0.7' },
    { path: '/about/', lastmod: defaultMod, changefreq: 'monthly', priority: '0.5' },
    { path: '/methodology/', lastmod: defaultMod, changefreq: 'monthly', priority: '0.5' },
    { path: '/disclosure/', lastmod: defaultMod, changefreq: 'monthly', priority: '0.5' },
    { path: '/contact/', lastmod: defaultMod, changefreq: 'monthly', priority: '0.4' },
    { path: '/privacy/', lastmod: defaultMod, changefreq: 'monthly', priority: '0.3' },
    { path: '/terms/', lastmod: defaultMod, changefreq: 'monthly', priority: '0.3' }
  ];

  const brandEntries: SitemapEntry[] = brands.map((brand) => ({
    path: `/brands/${brand.slug}/`,
    lastmod: normalizeDate(brand.urlUpdatedDate ?? brand.dataSnapshotDate, defaultMod),
    changefreq: 'weekly',
    priority: '0.8'
  }));

  const guideEntries: SitemapEntry[] = guides.map((guide) => ({
    path: `/guides/${guide.slug}/`,
    lastmod: normalizeDate(guide.dateModified, defaultMod),
    changefreq: 'monthly',
    priority: '0.8'
  }));

  const articleEntries: SitemapEntry[] = articles.map((article) => ({
    path: `/articles/${article.slug}/`,
    lastmod: normalizeDate(article.dateModified, defaultMod),
    changefreq: 'monthly',
    priority: '0.8'
  }));

  const allEntries = [...staticEntries, ...brandEntries, ...guideEntries, ...articleEntries];

  const body = allEntries
    .map(
      (entry) => `  <url>
    <loc>${escapeXml(`${site.origin}${entry.path}`)}</loc>
    <lastmod>${escapeXml(entry.lastmod)}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`
    )
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>
`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8'
    }
  });
};
