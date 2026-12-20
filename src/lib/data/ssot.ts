import siteConfigJson from '@/data/ssot/site-config.json';
import rankingLockJson from '@/data/ssot/rankings.lock.json';
import huanqiutiSsotJson from '@/data/ssot/huanqiuti-ssot.json';
import brandsJson from '@/data/ssot/brands.json';
import plansJson from '@/data/ssot/plans.json';
import brandFaqsJson from '@/data/ssot/brand-faqs.json';
import homeFaqsJson from '@/data/ssot/home-faqs.json';
import faqCenterJson from '@/data/ssot/faq-center.json';
import clientsJson from '@/data/ssot/clients.json';
import protocolsJson from '@/data/ssot/protocols.json';
import guidesJson from '@/data/ssot/guides.json';
import articlesPlanJson from '@/data/ssot/articles-plan.json';
import trialShard1Json from '@/data/articles/trial-shard-1.json';
import trialShard2Json from '@/data/articles/trial-shard-2.json';
import b1Shard3Json from '@/data/articles/b1-shard-3.json';
import b1Shard4Json from '@/data/articles/b1-shard-4.json';
import b2Shard1Json from '@/data/articles/b2-shard-1.json';
import b2Shard2Json from '@/data/articles/b2-shard-2.json';
import b2Shard3Json from '@/data/articles/b2-shard-3.json';
import b2Shard4Json from '@/data/articles/b2-shard-4.json';
import b3Shard01Json from '@/data/articles/b3-shard-01.json';
import b3Shard02Json from '@/data/articles/b3-shard-02.json';
import b3Shard03Json from '@/data/articles/b3-shard-03.json';
import b3Shard04Json from '@/data/articles/b3-shard-04.json';
import b3Shard05Json from '@/data/articles/b3-shard-05.json';
import b3Shard06Json from '@/data/articles/b3-shard-06.json';
import b3Shard07Json from '@/data/articles/b3-shard-07.json';
import b3Shard08Json from '@/data/articles/b3-shard-08.json';
import b3Shard09Json from '@/data/articles/b3-shard-09.json';
import b3Shard10Json from '@/data/articles/b3-shard-10.json';
import b4Shard01Json from '@/data/articles/b4-shard-01.json';
import b4Shard02Json from '@/data/articles/b4-shard-02.json';
import b4Shard03Json from '@/data/articles/b4-shard-03.json';
import b4Shard04Json from '@/data/articles/b4-shard-04.json';
import b4Shard05Json from '@/data/articles/b4-shard-05.json';
import b4Shard06Json from '@/data/articles/b4-shard-06.json';
import type {
  BrandRecord,
  ClientToolRecord,
  DerivedSiteStats,
  FaqItem,
  GuideRecord,
  PlanRecord,
  PlannedArticleItem,
  ProtocolRecord,
  PublishedArticleRecord,
  RankingLockFile,
  SiteConfig,
  SiteFaqIndexEntry
} from '@/types/index';

const siteConfig = siteConfigJson as SiteConfig;
const rankingLock = rankingLockJson as RankingLockFile;
const rawBrands = brandsJson as BrandRecord[];
const rawPlans = (plansJson as PlanRecord[]).filter((p) => p.status === 'active_reference');
const brandFaqs = brandFaqsJson as FaqItem[];
const homeFaqs = homeFaqsJson as FaqItem[];
const faqCenterItems = faqCenterJson as FaqItem[];
const clients = clientsJson as ClientToolRecord[];
const protocols = protocolsJson as ProtocolRecord[];
const guides = guidesJson as GuideRecord[];
const plannedArticles = articlesPlanJson as PlannedArticleItem[];
const publishedArticles = [
  ...(trialShard1Json as PublishedArticleRecord[]),
  ...(trialShard2Json as PublishedArticleRecord[]),
  ...(b1Shard3Json as PublishedArticleRecord[]),
  ...(b1Shard4Json as PublishedArticleRecord[]),
  ...(b2Shard1Json as PublishedArticleRecord[]),
  ...(b2Shard2Json as PublishedArticleRecord[]),
  ...(b2Shard3Json as PublishedArticleRecord[]),
  ...(b2Shard4Json as PublishedArticleRecord[]),
  ...(b3Shard01Json as PublishedArticleRecord[]),
  ...(b3Shard02Json as PublishedArticleRecord[]),
  ...(b3Shard03Json as PublishedArticleRecord[]),
  ...(b3Shard04Json as PublishedArticleRecord[]),
  ...(b3Shard05Json as PublishedArticleRecord[]),
  ...(b3Shard06Json as PublishedArticleRecord[]),
  ...(b3Shard07Json as PublishedArticleRecord[]),
  ...(b3Shard08Json as PublishedArticleRecord[]),
  ...(b3Shard09Json as PublishedArticleRecord[]),
  ...(b3Shard10Json as PublishedArticleRecord[]),
  ...(b4Shard01Json as PublishedArticleRecord[]),
  ...(b4Shard02Json as PublishedArticleRecord[]),
  ...(b4Shard03Json as PublishedArticleRecord[]),
  ...(b4Shard04Json as PublishedArticleRecord[]),
  ...(b4Shard05Json as PublishedArticleRecord[]),
  ...(b4Shard06Json as PublishedArticleRecord[])
];

// Lock brand order strictly to rankings.lock.json
const rankIndexMap = new Map(rankingLock.entries.map((entry) => [entry.slug, entry.rank]));
const brands: BrandRecord[] = [...rawBrands].sort((a, b) => {
  const ra = rankIndexMap.get(a.slug) ?? a.rank;
  const rb = rankIndexMap.get(b.slug) ?? b.rank;
  return ra - rb;
});

const brandMap = new Map(brands.map((b) => [b.slug, b]));
const guideMap = new Map(guides.map((g) => [g.slug, g]));
const articleMap = new Map(publishedArticles.map((a) => [a.slug, a]));

export function getSiteConfig(): SiteConfig {
  return siteConfig;
}

export function getRankingLock(): RankingLockFile {
  return rankingLock;
}

export function getAllBrands(): BrandRecord[] {
  return brands;
}

export function getBrandBySlug(slug: string): BrandRecord | undefined {
  return brandMap.get(slug);
}

export function getAllPlans(): PlanRecord[] {
  return rawPlans;
}

export function getPlansByBrandSlug(slug: string): PlanRecord[] {
  return rawPlans.filter((p) => p.brandSlug === slug);
}

export function getHuanqiutiSsot(): {
  brand: BrandRecord;
  plans: PlanRecord[];
  cancelledRule: string;
} {
  const brand = brandMap.get('huanqiuti');
  if (!brand) {
    throw new Error('SSOT error: missing huanqiuti brand record');
  }
  const plans = rawPlans.filter((p) => p.brandSlug === 'huanqiuti');
  return {
    brand,
    plans,
    cancelledRule: huanqiutiSsotJson.cancelledRule
  };
}

export function getHomeFaqs(): FaqItem[] {
  return homeFaqs;
}

export function getFaqCenterItems(): FaqItem[] {
  return faqCenterItems;
}

export function getBrandFaqs(slug: string): FaqItem[] {
  return brandFaqs.filter((f) => f.brandSlug === slug);
}

export function getAllBrandFaqs(): FaqItem[] {
  return brandFaqs;
}

export function getAllSiteFaqs(): SiteFaqIndexEntry[] {
  const entries: SiteFaqIndexEntry[] = [];
  for (const f of faqCenterItems) {
    entries.push({
      id: f.id,
      q: f.question,
      a: f.answer,
      src: 'faq_center',
      srcLabel: '中心精选',
      cat: f.category ?? '通用',
      url: '/faq/',
      pageTitle: '常见问答中心'
    });
  }
  for (const f of homeFaqs) {
    entries.push({
      id: f.id,
      q: f.question,
      a: f.answer,
      src: 'home',
      srcLabel: '首页问答',
      cat: f.category ?? '通用',
      url: '/',
      pageTitle: '站点首页'
    });
  }
  for (const f of brandFaqs) {
    const brand = f.brandSlug ? brandMap.get(f.brandSlug) : undefined;
    entries.push({
      id: f.id,
      q: f.question,
      a: f.answer,
      src: 'brand',
      srcLabel: '品牌档案',
      cat: brand ? brand.name : (f.category ?? '品牌'),
      url: brand ? `/brands/${brand.slug}/` : '/brands/',
      pageTitle: brand ? `${brand.name} 品牌档案` : '品牌档案'
    });
  }
  for (const g of guides) {
    for (const f of g.faqs) {
      entries.push({
        id: f.id,
        q: f.question,
        a: f.answer,
        src: 'guide',
        srcLabel: '基础指南',
        cat: g.category,
        url: `/guides/${g.slug}/`,
        pageTitle: g.title
      });
    }
  }
  for (const a of publishedArticles) {
    for (const f of a.faqs) {
      entries.push({
        id: f.id,
        q: f.question,
        a: f.answer,
        src: 'article',
        srcLabel: '正式文章',
        cat: a.category,
        url: `/articles/${a.slug}/`,
        pageTitle: `${a.id} ${a.title}`
      });
    }
  }
  return entries;
}

export function getAllGuides(): GuideRecord[] {
  return guides;
}

export function getGuideBySlug(slug: string): GuideRecord | undefined {
  return guideMap.get(slug);
}

export function getPlannedArticles(): PlannedArticleItem[] {
  return plannedArticles;
}

export function getPublishedArticles(): PublishedArticleRecord[] {
  return publishedArticles;
}

export function getArticleBySlug(slug: string): PublishedArticleRecord | undefined {
  return articleMap.get(slug);
}

export function getClients(): ClientToolRecord[] {
  return clients;
}

export function getProtocols(): ProtocolRecord[] {
  return protocols;
}

export function getDerivedSiteStats(): DerivedSiteStats {
  const huanqiutiPlans = rawPlans.filter((p) => p.brandSlug === 'huanqiuti');
  const monthlyPrices = rawPlans.filter((p) => p.cycle === 'monthly').map((p) => p.priceCny);
  const annualPrices = rawPlans.filter((p) => p.cycle === 'annual').map((p) => p.priceCny);
  const onetimePrices = rawPlans.filter((p) => p.cycle === 'onetime').map((p) => p.priceCny);

  const guideFaqs = guides.flatMap((g) => g.faqs);
  const articleFaqs = publishedArticles.flatMap((a) => a.faqs);
  const allFaqs = [...homeFaqs, ...faqCenterItems, ...brandFaqs, ...guideFaqs, ...articleFaqs];
  const uniqueQuestions = new Set(allFaqs.map((f) => f.question.trim()));

  const batch1 = plannedArticles.filter((a) => a.batch === 'TASK 02-01').length;
  const batch2 = plannedArticles.filter((a) => a.batch === 'TASK 02-02').length;
  const batch3 = plannedArticles.filter((a) => a.batch === 'TASK 02-03').length;
  const batch4 = plannedArticles.filter((a) => a.batch === 'TASK 02-04').length;

  return {
    coreBrandsCount: brands.length,
    referencePlansCount: rawPlans.length,
    huanqiutiActivePlansCount: huanqiutiPlans.length,
    otherBrandsPlansCount: rawPlans.length - huanqiutiPlans.length,
    foundationGuidesCount: guides.length,
    plannedArticlesCount: plannedArticles.length,
    publishedArticlesCount: publishedArticles.length,
    homeFaqCount: homeFaqs.length,
    faqCenterUniqueCount: faqCenterItems.length,
    brandFaqCount: brandFaqs.length,
    guideFaqCount: guideFaqs.length,
    articleFaqCount: articleFaqs.length,
    uniqueFaqTotal: uniqueQuestions.size,
    renderedFaqTotal: allFaqs.length,
    batchCounts: { batch1, batch2, batch3, batch4 },
    minMonthlyPriceCny: monthlyPrices.length ? Math.min(...monthlyPrices) : 0,
    minAnnualPriceCny: annualPrices.length ? Math.min(...annualPrices) : 0,
    minOnetimePriceCny: onetimePrices.length ? Math.min(...onetimePrices) : 0
  };
}
