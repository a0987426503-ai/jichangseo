import type { APIRoute } from 'astro';
import { getAllGuides, getPublishedArticles, getSiteConfig } from '@/lib/data/ssot';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toRfc822(dateStr: string): string {
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? new Date('2026-12-20T00:00:00Z').toUTCString() : parsed.toUTCString();
}

export const GET: APIRoute = () => {
  const site = getSiteConfig();
  const guides = [...getAllGuides()].sort((a, b) => (a.dateModified < b.dateModified ? 1 : -1));
  const articles = [...getPublishedArticles()].sort((a, b) => (a.dateModified < b.dateModified ? 1 : -1));
  const lastBuildDate = articles[0] ? toRfc822(articles[0].dateModified) : (guides[0] ? toRfc822(guides[0].dateModified) : toRfc822('2026-12-20'));

  const articleItems = articles
    .map((article) => {
      const link = `${site.origin}/articles/${article.slug}/`;
      return `    <item>
      <title>${escapeXml(article.title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <category>${escapeXml(article.category)}</category>
      <pubDate>${escapeXml(toRfc822(article.datePublished))}</pubDate>
      <description>${escapeXml(article.tldr || article.description)}</description>
    </item>`;
    })
    .join('\n');

  const items = [articleItems, guides
    .map((guide) => {
      const link = `${site.origin}/guides/${guide.slug}/`;
      return `    <item>
      <title>${escapeXml(guide.title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <category>${escapeXml(guide.category)}</category>
      <pubDate>${escapeXml(toRfc822(guide.datePublished))}</pubDate>
      <description>${escapeXml(guide.tldr || guide.description)}</description>
    </item>`;
    })
    .join('\n')].filter(Boolean).join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(site.name)}</title>
    <link>${escapeXml(`${site.origin}/`)}</link>
    <description>${escapeXml(site.description)}</description>
    <language>zh-CN</language>
    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>
    <atom:link href="${escapeXml(`${site.origin}/rss.xml`)}" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8'
    }
  });
};
