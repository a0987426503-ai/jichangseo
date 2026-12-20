import { z } from 'zod';

export const BillingCycleSchema = z.enum(['monthly', 'annual', 'onetime', 'custom']);

export const RankingRuleSchema = z.enum([
  'fixed_rank_1',
  'fixed_rank_2',
  'fixed_rank_3',
  'persisted_random_4_to_6',
  'fixed_rank_7',
  'fixed_rank_8',
  'fixed_rank_9',
  'persisted_random_10_to_20'
]);

export const RankingLockSchema = z.object({
  version: z.string().min(1),
  lockedAt: z.string().min(1),
  basis: z.string().min(1),
  entries: z.array(
    z.object({
      rank: z.number().int().min(1).max(20),
      name: z.string().min(1),
      slug: z.string().min(1),
      rule: RankingRuleSchema,
      lockNote: z.string().min(1)
    })
  ).length(20)
});

export const PlanRecordSchema = z.object({
  id: z.string().min(1),
  brandSlug: z.string().min(1),
  brandName: z.string().min(1),
  name: z.string().min(1),
  cycle: BillingCycleSchema,
  priceCny: z.number().positive(),
  quotaGb: z.number().positive(),
  resetRule: z.string().min(1),
  status: z.enum(['active_reference', 'cancelled_history']),
  sourceNote: z.string().min(1),
  verifiedPeriod: z.string().min(1),
  highlight: z.string().optional()
});

export const BrandRecordSchema = z.object({
  rank: z.number().int().min(1).max(20),
  name: z.string().min(1),
  slug: z.string().min(1),
  rankingRule: RankingRuleSchema,
  officialUrl: z.string().url().nullable(),
  affiliateUrl: z.string().url(),
  inviteCode: z.string().min(1),
  couponCode: z.string().min(1).nullable(),
  couponNote: z.string().min(1),
  lineType: z.string().min(1),
  protocols: z.array(z.string().min(1)).min(1),
  protocolSummary: z.string().min(1),
  summary: z.string().min(1),
  positioning: z.string().min(1),
  bestFor: z.array(z.string().min(1)).min(1),
  strengths: z.array(z.string().min(1)).min(1),
  considerations: z.array(z.string().min(1)).min(1),
  supportedClients: z.array(z.string().min(1)).min(1),
  publicDisclosure: z.string().min(1),
  evidenceLevel: z.literal('archive_snapshot_2026_12'),
  dataSnapshotDate: z.string().min(1),
  urlUpdatedDate: z.string().optional(),
  startingMonthlyCny: z.number().positive().nullable(),
  startingAnnualCny: z.number().positive().nullable(),
  startingOnetimeCny: z.number().positive().nullable(),
  planCount: z.number().int().positive()
});

export const FaqItemSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(4),
  answer: z.string().min(50),
  category: z.string().optional(),
  scope: z.enum(['home', 'faq_center', 'brand', 'guide', 'article']).optional(),
  brandSlug: z.string().optional()
});

export const GuideSchema = z.object({
  slug: z.string().min(1),
  title: z.string().min(1),
  seoTitle: z.string().min(1),
  description: z.string().min(1),
  h1: z.string().min(1),
  category: z.string().min(1),
  categorySlug: z.string().min(1),
  primaryKeyword: z.string().min(1),
  searchIntent: z.string().min(1),
  readingMinutes: z.number().int().positive(),
  datePublished: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dateModified: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  tldr: z.string().min(20),
  relatedBrandSlugs: z.array(z.string()),
  sections: z.array(
    z.object({
      id: z.string().min(1),
      heading: z.string().min(1),
      answerFirst: z.string().min(10),
      paragraphs: z.array(z.string().min(10)).min(1),
      bullets: z.array(z.string()).optional(),
      table: z.object({
        headers: z.array(z.string()).min(2),
        rows: z.array(z.array(z.string())).min(1)
      }).optional()
    })
  ).min(3),
  faqs: z.array(FaqItemSchema).min(6)
});
