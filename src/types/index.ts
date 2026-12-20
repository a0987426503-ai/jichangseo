export type BillingCycle = 'monthly' | 'annual' | 'onetime' | 'custom';

export type RankingRule =
  | 'fixed_rank_1'
  | 'fixed_rank_2'
  | 'fixed_rank_3'
  | 'persisted_random_4_to_6'
  | 'fixed_rank_7'
  | 'fixed_rank_8'
  | 'fixed_rank_9'
  | 'persisted_random_10_to_20';

export interface RankingLockEntry {
  rank: number;
  name: string;
  slug: string;
  rule: RankingRule;
  lockNote: string;
}

export interface RankingLockFile {
  version: string;
  lockedAt: string;
  basis: string;
  entries: RankingLockEntry[];
}

export interface PlanRecord {
  id: string;
  brandSlug: string;
  brandName: string;
  name: string;
  cycle: BillingCycle;
  priceCny: number;
  quotaGb: number;
  resetRule: string;
  status: 'active_reference' | 'cancelled_history';
  sourceNote: string;
  verifiedPeriod: string;
  highlight?: string;
}

export interface BrandRecord {
  rank: number;
  name: string;
  slug: string;
  rankingRule: RankingRule;
  officialUrl: string | null;
  affiliateUrl: string;
  inviteCode: string;
  couponCode: string | null;
  couponNote: string;
  lineType: string;
  protocols: string[];
  protocolSummary: string;
  summary: string;
  positioning: string;
  bestFor: string[];
  strengths: string[];
  considerations: string[];
  supportedClients: string[];
  publicDisclosure: string;
  evidenceLevel: 'archive_snapshot_2026_12';
  dataSnapshotDate: string;
  urlUpdatedDate?: string;
  startingMonthlyCny: number | null;
  startingAnnualCny: number | null;
  startingOnetimeCny: number | null;
  planCount: number;
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
  category?: string;
  scope?: 'home' | 'faq_center' | 'brand' | 'guide' | 'article';
  brandSlug?: string;
}

export interface SiteFaqIndexEntry {
  id: string;
  q: string;
  a: string;
  src: 'faq_center' | 'home' | 'brand' | 'guide' | 'article';
  srcLabel: string;
  cat: string;
  url: string;
  pageTitle: string;
}

export interface GuideSection {
  id: string;
  heading: string;
  answerFirst: string;
  paragraphs: string[];
  bullets?: string[];
  table?: {
    headers: string[];
    rows: string[][];
  };
}

export interface PublishedArticleRecord {
  id: string;
  batch: 'TASK 02-01' | 'TASK 02-02' | 'TASK 02-03' | 'TASK 02-04';
  shard: string;
  trial10: boolean;
  articleType: 'concept' | 'review' | 'comparison' | 'tutorial' | 'troubleshooting' | 'risk-decision' | 'scenario';
  slug: string;
  title: string;
  seoTitle: string;
  description: string;
  h1: string;
  category: string;
  primaryKeyword: string;
  searchIntent: string;
  readingMinutes: number;
  datePublished: string;
  dateModified: string;
  tldr: string;
  dataSourceNote: string;
  relatedBrandSlugs: string[];
  relatedGuideSlugs: string[];
  sections: GuideSection[];
  faqs: FaqItem[];
}

export interface GuideRecord {
  slug: string;
  title: string;
  seoTitle: string;
  description: string;
  h1: string;
  category: string;
  categorySlug: string;
  primaryKeyword: string;
  searchIntent: string;
  readingMinutes: number;
  datePublished: string;
  dateModified: string;
  tldr: string;
  relatedBrandSlugs: string[];
  sections: GuideSection[];
  faqs: FaqItem[];
}

export interface PlannedArticleItem {
  id: string;
  batch: 'TASK 02-01' | 'TASK 02-02' | 'TASK 02-03' | 'TASK 02-04';
  shard: string;
  trial10: boolean;
  articleType: string;
  title: string;
  slug: string;
  primaryKeyword: string;
  searchIntent: string;
  category: string;
  relatedBrandSlugs: string[];
  status: 'planned' | 'published';
}

export interface ClientToolRecord {
  id: string;
  name: string;
  platforms: string[];
  core: string;
  protocols: string[];
  configFormat: string;
  licenseNote: string;
  summary: string;
  setupTips: string[];
}

export interface ProtocolRecord {
  id: string;
  name: string;
  category: 'transport_protocol' | 'line_architecture';
  summary: string;
  keyTraits: string[];
  bestScenarios: string[];
  limitations: string[];
}

export interface SiteConfig {
  name: string;
  shortName: string;
  domain: string;
  origin: string;
  locale: string;
  tagline: string;
  description: string;
  telegramHandle: string;
  telegramUrl: string;
  snapshotPeriod: string;
  outboundRel: string;
  outboundTarget: string;
  affiliateDisclosure: string;
  rankingDisclosure: string;
}

export interface DerivedSiteStats {
  coreBrandsCount: number;
  referencePlansCount: number;
  huanqiutiActivePlansCount: number;
  otherBrandsPlansCount: number;
  foundationGuidesCount: number;
  plannedArticlesCount: number;
  publishedArticlesCount: number;
  homeFaqCount: number;
  faqCenterUniqueCount: number;
  brandFaqCount: number;
  guideFaqCount: number;
  articleFaqCount: number;
  uniqueFaqTotal: number;
  renderedFaqTotal: number;
  batchCounts: {
    batch1: number;
    batch2: number;
    batch3: number;
    batch4: number;
  };
  minMonthlyPriceCny: number;
  minAnnualPriceCny: number;
  minOnetimePriceCny: number;
}
