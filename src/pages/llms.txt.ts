import type { APIRoute } from 'astro';
import { getAllBrands, getAllGuides, getDerivedSiteStats, getPublishedArticles, getSiteConfig } from '@/lib/data/ssot';

export const GET: APIRoute = () => {
  const site = getSiteConfig();
  const stats = getDerivedSiteStats();
  const brands = getAllBrands();
  const guides = getAllGuides();
  const articles = getPublishedArticles();

  const lines: string[] = [
    `# ${site.name}`,
    '',
    `> ${site.description}`,
    '',
    `## 站点概览`,
    `- 正式域名：${site.origin}/`,
    `- 资料口径：${site.snapshotPeriod}`,
    `- 收录核心品牌：${stats.coreBrandsCount} 家`,
    `- 在售参考套餐：${stats.referencePlansCount} 档（其中月付低至 ¥${stats.minMonthlyPriceCny}、年付低至 ¥${stats.minAnnualPriceCny}、不限时低至 ¥${stats.minOnetimePriceCny}）`,
    `- 基础决策指南：${stats.foundationGuidesCount} 篇`,
    `- 已发布正式文章：${stats.publishedArticlesCount} 篇（规划总量 ${stats.plannedArticlesCount} 篇）`,
    `- 联系渠道：Telegram ${site.telegramHandle} (${site.telegramUrl})`,
    '',
    `## 核心导航`,
    `- [综合排行榜](${site.origin}/rankings/)`,
    `- [品牌档案大全](${site.origin}/brands/)`,
    `- [套餐横向对比](${site.origin}/compare/)`,
    `- [预算与成本工具箱](${site.origin}/tools/)`,
    `- [基础指南库](${site.origin}/guides/)`,
    `- [文章规划目录](${site.origin}/articles/)`,
    `- [常见问答中心](${site.origin}/faq/)`,
    '',
    `## 基础决策指南`,
    ...guides.map((g) => `- [${g.title}](${site.origin}/guides/${g.slug}/): ${g.description}`),
    '',
    ...(articles.length
      ? [
          `## 已发布正式文章（${articles.length} 篇）`,
          ...articles.map((a) => `- [${a.title}](${site.origin}/articles/${a.slug}/): ${a.description}`),
          ''
        ]
      : []),
    `## 品牌档案索引（按锁存顺位呈现）`,
    ...brands.map(
      (b) =>
        `- #${String(b.rank).padStart(2, '0')} [${b.name}](${site.origin}/brands/${b.slug}/) — ${b.lineType} · ${b.protocolSummary} · ${b.planCount} 档参考套餐`
    ),
    '',
    `## 透明披露与说明`,
    `- [关于本站](${site.origin}/about/)`,
    `- [资料整理方法](${site.origin}/methodology/)`,
    `- [商业推广披露](${site.origin}/disclosure/)`,
    `- [联系方式](${site.origin}/contact/)`,
    `- [隐私说明](${site.origin}/privacy/)`,
    `- [使用条款](${site.origin}/terms/)`,
    '',
    `> 完整结构化内容索引见 ${site.origin}/llms-full.txt`,
    ''
  ];

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8'
    }
  });
};
