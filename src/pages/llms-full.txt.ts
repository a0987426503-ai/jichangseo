import type { APIRoute } from 'astro';
import {
  getAllBrands,
  getAllGuides,
  getAllPlans,
  getDerivedSiteStats,
  getFaqCenterItems,
  getPublishedArticles,
  getSiteConfig
} from '@/lib/data/ssot';

const CYCLE_LABEL: Record<string, string> = {
  monthly: '月付',
  annual: '年付',
  onetime: '不限时流量包',
  custom: '自定义周期'
};

export const GET: APIRoute = () => {
  const site = getSiteConfig();
  const stats = getDerivedSiteStats();
  const brands = getAllBrands();
  const plans = getAllPlans().filter((p) => p.status !== 'cancelled_history');
  const guides = getAllGuides();
  const articles = getPublishedArticles();
  const centerFaqs = getFaqCenterItems();

  const lines: string[] = [
    `# ${site.name} — 完整参考索引（llms-full.txt）`,
    '',
    `> ${site.description}`,
    '',
    `- 正式域名：${site.origin}/`,
    `- 资料口径：${site.snapshotPeriod}`,
    `- 商业披露：${site.affiliateDisclosure}`,
    `- 排序说明：${site.rankingDisclosure}`,
    `- 联系渠道：Telegram ${site.telegramHandle} (${site.telegramUrl})`,
    '',
    `## 统计口径`,
    `- 核心品牌档案：${stats.coreBrandsCount} 家`,
    `- 参考套餐总数：${stats.referencePlansCount} 档`,
    `- 基础决策指南：${stats.foundationGuidesCount} 篇`,
    `- 规划文章总量：${stats.plannedArticlesCount} 篇（当前已发布 ${stats.publishedArticlesCount} 篇）`,
    `- 问答总计：去重唯一 ${stats.uniqueFaqTotal} 条（首页 ${stats.homeFaqCount} / FAQ 中心 ${stats.faqCenterUniqueCount} / 品牌 ${stats.brandFaqCount} / 指南 ${stats.guideFaqCount} / 文章 ${stats.articleFaqCount}）`,
    '',
    `## 品牌档案与套餐参考（${brands.length} 家）`,
    ''
  ];

  for (const brand of brands) {
    const brandPlans = plans.filter((p) => p.brandSlug === brand.slug);
    lines.push(`### #${String(brand.rank).padStart(2, '0')} ${brand.name} (${site.origin}/brands/${brand.slug}/)`);
    lines.push(`- 定位：${brand.positioning}`);
    lines.push(`- 线路架构：${brand.lineType}`);
    lines.push(`- 协议：${brand.protocolSummary}`);
    lines.push(`- 支持客户端：${brand.supportedClients.join('、')}`);
    if (brand.officialUrl) lines.push(`- 公开官网：${brand.officialUrl}`);
    lines.push(`- 推广直达链接：${brand.affiliateUrl}`);
    if (brand.couponCode) lines.push(`- 优惠码：${brand.couponCode}（${brand.couponNote}）`);
    lines.push(`- 适用场景：${brand.bestFor.join('、')}`);
    if (brandPlans.length) {
      lines.push(`- 参考套餐（${brandPlans.length} 档）：`);
      for (const p of brandPlans) {
        const cycle = CYCLE_LABEL[p.cycle] ?? p.cycle;
        lines.push(`  - ${p.name}（${cycle}）：¥${p.priceCny} / ${p.quotaGb}GB（${p.resetRule}）`);
      }
    }
    lines.push('');
  }

  lines.push(`## 基础决策指南（${guides.length} 篇）`);
  lines.push('');
  for (const g of guides) {
    lines.push(`### ${g.title}`);
    lines.push(`- URL：${site.origin}/guides/${g.slug}/`);
    lines.push(`- 分类：${g.category}`);
    lines.push(`- 更新日期：${g.dateModified}`);
    lines.push(`- 摘要：${g.tldr}`);
    lines.push('');
  }

  lines.push(`## 已发布正式文章（${articles.length} 篇）`);
  lines.push('');
  for (const a of articles) {
    lines.push(`### ${a.id} ${a.title}`);
    lines.push(`- URL：${site.origin}/articles/${a.slug}/`);
    lines.push(`- 分类：${a.category} · 类型：${a.articleType}`);
    lines.push(`- 更新日期：${a.dateModified}`);
    lines.push(`- 摘要：${a.tldr}`);
    lines.push('');
  }

  lines.push(`## 常见问答中心摘要（${centerFaqs.length} 条）`);
  lines.push('');
  for (const f of centerFaqs) {
    lines.push(`### ${f.question}`);
    lines.push(f.answer);
    lines.push('');
  }

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8'
    }
  });
};
