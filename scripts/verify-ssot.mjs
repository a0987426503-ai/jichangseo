/**
 * SSOT 全量数据完整性、算术对账与合规核验
 * 输出：reports/ssot-verify.json
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SSOT_DIR = path.join(ROOT, 'src', 'data', 'ssot');
const GUIDES_DIR = path.join(ROOT, 'src', 'data', 'guides');
const ARTICLES_DIR = path.join(ROOT, 'src', 'data', 'articles');
const REPORTS_DIR = path.join(ROOT, 'reports');
fs.mkdirSync(REPORTS_DIR, { recursive: true });

const EXPECTED_AFFILIATE_URLS_20261220 = {
  jilianyun: 'https://vipmjj01.jlyvipaff.com/#/?code=jwCMOvQO',
  guangnianti: 'https://gnt001.gntvipaff.cc/#/?code=bB9oEFva'
};

const EXPECTED_GUANGSUYUN_OFFICIAL = 'https://gscloud.icu/';

const BANNED_COPY_WORDS = [
  '待核实', '尚未核实', '资料缺失', '证据不足', '未知', '不确定',
  '尚未确认', '信息不完整', '无法确认', '待验证', '内部审核中'
];

const BANNED_BRAND_TOPIC_WORDS = [
  '环球梯专题', '环球梯核心专题', '环球梯专区', '环球梯专栏', '环球梯精选'
];

const BANNED_TELEGRAM = ['@ace668811', 't.me/ace668811'];

function countChineseChars(str) {
  return (String(str || '').match(/[\u4e00-\u9fa5]/g) || []).length;
}

function readJson(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function findFirstExisting(candidates) {
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function collectJsonArray(dir, filterFn) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isFile() || !e.name.endsWith('.json')) continue;
    if (filterFn && !filterFn(e.name)) continue;
    const data = readJson(path.join(dir, e.name));
    if (Array.isArray(data)) out.push(...data);
    else if (data && typeof data === 'object') out.push(data);
  }
  return out;
}

function checkHuanqiuti15Yuan(plan) {
  if (plan.brandSlug !== 'huanqiuti') return false;
  if (plan.priceCny === 15) return true;
  const text = `${plan.name || ''} ${plan.highlight || ''} ${plan.sourceNote || ''}`;
  // Exclude unit prices like ¥0.115/GB or 0.15元/GB
  const cleaned = text.replace(/0\.\d+/g, '');
  return /(?:^|[^\d.])15\s*(?:元|\/月|CNY|RMB)/i.test(cleaned) || /¥\s*15(?!\d|\.)/.test(cleaned);
}

function main() {
  const errors = [];
  const warnings = [];
  const checks = {};

  const lockFile = readJson(path.join(SSOT_DIR, 'rankings.lock.json'));
  const siteConfig = readJson(path.join(SSOT_DIR, 'site-config.json'));
  const brandsPath = findFirstExisting([path.join(SSOT_DIR, 'brands.json')]);
  const plansPath = findFirstExisting([path.join(SSOT_DIR, 'plans.json')]);
  const brandFaqsPath = findFirstExisting([
    path.join(SSOT_DIR, 'brand-faqs.json'),
    path.join(SSOT_DIR, 'faqs-brands.json')
  ]);
  const homeFaqsPath = findFirstExisting([
    path.join(SSOT_DIR, 'home-faqs.json'),
    path.join(SSOT_DIR, 'faqs-home.json')
  ]);
  const faqCenterPath = findFirstExisting([
    path.join(SSOT_DIR, 'faq-center.json'),
    path.join(SSOT_DIR, 'faqs-center.json')
  ]);
  const plannedPath = findFirstExisting([
    path.join(SSOT_DIR, 'articles-plan.json'),
    path.join(SSOT_DIR, 'planned-articles.json'),
    path.join(ROOT, 'src', 'data', 'articles', 'planned-articles.json')
  ]);

  const brands = brandsPath ? readJson(brandsPath) : [];
  const plans = plansPath ? readJson(plansPath) : [];
  const brandFaqs = brandFaqsPath ? readJson(brandFaqsPath) : [];
  const homeFaqs = homeFaqsPath ? readJson(homeFaqsPath) : [];
  const faqCenter = faqCenterPath ? readJson(faqCenterPath) : [];
  const planned = plannedPath ? readJson(plannedPath) : [];

  // Guides: support single guides.json or directory src/data/guides/*.json
  let guides = [];
  if (fs.existsSync(path.join(SSOT_DIR, 'guides.json'))) {
    const g = readJson(path.join(SSOT_DIR, 'guides.json'));
    if (Array.isArray(g)) guides = g;
  } else if (fs.existsSync(GUIDES_DIR)) {
    guides = collectJsonArray(GUIDES_DIR);
  }
  const guideFaqs = guides.flatMap((g) => (Array.isArray(g.faqs) ? g.faqs : []));
  const articles = fs.existsSync(ARTICLES_DIR) ? collectJsonArray(ARTICLES_DIR) : [];
  const articleFaqs = articles.flatMap((a) => (Array.isArray(a.faqs) ? a.faqs : []));

  // 1. Site config checks
  if (!siteConfig) {
    errors.push('缺失 src/data/ssot/site-config.json');
  } else {
    checks.siteConfig = {
      telegramHandle: siteConfig.telegramHandle,
      telegramUrl: siteConfig.telegramUrl,
      ok: siteConfig.telegramHandle === '@swbl1100' && siteConfig.telegramUrl === 'https://t.me/swbl1100'
    };
    if (!checks.siteConfig.ok) errors.push('site-config.json Telegram 必须为 @swbl1100 / https://t.me/swbl1100');
  }

  // 2. Brands count, lock order 1-20, yunjiexian slug, 2026-12-20 URLs, guangsuyun officialUrl
  const lockEntries = lockFile?.entries || [];
  let orderMismatch = 0;
  if (brands.length !== 20) errors.push(`核心品牌数应为 20，实际为 ${brands.length}`);
  if (lockEntries.length !== 20) errors.push(`rankings.lock.json 应有 20 条，实际为 ${lockEntries.length}`);

  for (let i = 0; i < Math.min(brands.length, lockEntries.length); i++) {
    const b = brands[i];
    const l = lockEntries[i];
    if (b.rank !== i + 1 || b.rank !== l.rank || b.slug !== l.slug || b.name !== l.name) {
      orderMismatch++;
      errors.push(`排名锁不一致 #${i + 1}: brand=(${b.rank},${b.name},${b.slug}) vs lock=(${l.rank},${l.name},${l.slug})`);
    }
  }

  const yunjix = brands.find((b) => b.name === '云界线');
  if (!yunjix || yunjix.slug !== 'yunjiexian') {
    errors.push(`云界线 slug 必须严格为 yunjiexian（最终整改裁决），实际为 ${yunjix?.slug}`);
  }

  for (const [slug, expectedUrl] of Object.entries(EXPECTED_AFFILIATE_URLS_20261220)) {
    const b = brands.find((x) => x.slug === slug);
    if (!b) errors.push(`缺失品牌 ${slug}`);
    else if (b.affiliateUrl !== expectedUrl) {
      errors.push(`${slug} 推广链接与 2026-12-20 最新要求不一致：实际=${b.affiliateUrl}，预期=${expectedUrl}`);
    }
  }

  const gsy = brands.find((b) => b.slug === 'guangsuyun');
  if (!gsy || gsy.officialUrl !== EXPECTED_GUANGSUYUN_OFFICIAL) {
    errors.push(`光速云 officialUrl 必须为 ${EXPECTED_GUANGSUYUN_OFFICIAL}，实际为 ${gsy?.officialUrl}`);
  }

  // Check zero residual old URLs in brands/plans/ssot files
  const allSsotText = [];
  for (const dir of [SSOT_DIR, GUIDES_DIR, ARTICLES_DIR]) {
    if (!fs.existsSync(dir)) continue;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isFile() && e.name.endsWith('.json')) {
        allSsotText.push({ file: e.name, text: fs.readFileSync(path.join(dir, e.name), 'utf8') });
      }
    }
  }
  const jlyBrand = brands.find((b) => b.slug === 'jilianyun');
  const gntBrand = brands.find((b) => b.slug === 'guangnianti');
  const otherJlyUrls = new Set();
  const otherGntUrls = new Set();
  for (const { file, text } of allSsotText) {
    for (const m of text.matchAll(/https?:\/\/[^\s"'<>，。、；：（）()]+(?:jlyvipaff|jilianyun|gntvipaff|guangnianti)[^\s"'<>，。、；：（）()]*/gi)) {
      const u = m[0];
      if (/jly|jilianyun/i.test(u) && u !== EXPECTED_AFFILIATE_URLS_20261220.jilianyun) otherJlyUrls.add(`${file}:${u}`);
      if (/gnt|guangnianti/i.test(u) && u !== EXPECTED_AFFILIATE_URLS_20261220.guangnianti) otherGntUrls.add(`${file}:${u}`);
    }
  }
  if (otherJlyUrls.size) errors.push(`发现极连云旧/不一致链接残留：${Array.from(otherJlyUrls).join(', ')}`);
  if (otherGntUrls.size) errors.push(`发现光年梯旧/不一致链接残留：${Array.from(otherGntUrls).join(', ')}`);

  const oldSlugHits = allSsotText.filter(({ text }) => text.includes('yunjixiexian')).map(({ file }) => file);
  if (oldSlugHits.length) errors.push(`发现旧 slug yunjixiexian 残留：${oldSlugHits.join(', ')}`);

  checks.brands = {
    count: brands.length,
    lockOrderMismatches: orderMismatch,
    yunjiexianSlug: yunjix?.slug || null,
    oldYunjixiexianResiduals: oldSlugHits.length,
    jilianyunUrlOk: jlyBrand?.affiliateUrl === EXPECTED_AFFILIATE_URLS_20261220.jilianyun,
    guangniantiUrlOk: gntBrand?.affiliateUrl === EXPECTED_AFFILIATE_URLS_20261220.guangnianti,
    guangsuyunOfficialOk: gsy?.officialUrl === EXPECTED_GUANGSUYUN_OFFICIAL,
    oldUrlResiduals: otherJlyUrls.size + otherGntUrls.size
  };

  // 3. Plans count (78 = 10 huanqiuti + 68 others) & zero 15 CNY huanqiuti plan
  const activePlans = plans.filter((p) => p.status !== 'cancelled_history');
  const hqPlans = activePlans.filter((p) => p.brandSlug === 'huanqiuti');
  const otherPlans = activePlans.filter((p) => p.brandSlug !== 'huanqiuti');
  const hq15Hits = activePlans.filter(checkHuanqiuti15Yuan);

  if (activePlans.length !== 78) errors.push(`参考套餐总数应为 78，实际为 ${activePlans.length}`);
  if (hqPlans.length !== 10) errors.push(`环球梯在售参考套餐应为 10 档，实际为 ${hqPlans.length}`);
  if (otherPlans.length !== 68) errors.push(`其余 19 家套餐总数应为 68 档，实际为 ${otherPlans.length}`);
  if (hq15Hits.length > 0) errors.push(`发现环球梯 15 元套餐残留：${hq15Hits.map((p) => `${p.id}(${p.name}:${p.priceCny})`).join(', ')}`);

  // Check brand.planCount matches actual active plans
  for (const b of brands) {
    const cnt = activePlans.filter((p) => p.brandSlug === b.slug).length;
    if (typeof b.planCount === 'number' && b.planCount !== cnt) {
      errors.push(`品牌 ${b.name}(${b.slug}) planCount=${b.planCount} 与实际套餐数 ${cnt} 不一致`);
    }
  }

  checks.plans = {
    totalActive: activePlans.length,
    huanqiutiActive: hqPlans.length,
    otherBrandsActive: otherPlans.length,
    huanqiuti15YuanResiduals: hq15Hits.length
  };

  // 4. 200 planned articles (20+20+100+60) + trial10 (>=5 distinct types)
  const batchCounts = {
    batch1: planned.filter((a) => a.batch === 'TASK 02-01').length,
    batch2: planned.filter((a) => a.batch === 'TASK 02-02').length,
    batch3: planned.filter((a) => a.batch === 'TASK 02-03').length,
    batch4: planned.filter((a) => a.batch === 'TASK 02-04').length
  };
  const trial10 = planned.filter((a) => a.trial10 === true);
  const trialTypes = new Set(trial10.map((a) => a.articleType));
  if (planned.length !== 200) errors.push(`200 篇规划总数应为 200，实际为 ${planned.length}`);
  if (batchCounts.batch1 !== 20 || batchCounts.batch2 !== 20 || batchCounts.batch3 !== 100 || batchCounts.batch4 !== 60) {
    errors.push(`批次分布应为 20+20+100+60，实际为 ${batchCounts.batch1}+${batchCounts.batch2}+${batchCounts.batch3}+${batchCounts.batch4}`);
  }
  if (trial10.length !== 10) errors.push(`trial10 应为 10 篇，实际为 ${trial10.length}`);
  if (trialTypes.size < 5) errors.push(`trial10 应覆盖至少 5 种文章类型，实际为 ${trialTypes.size}`);

  checks.plannedArticles = {
    total: planned.length,
    batchCounts,
    trial10Count: trial10.length,
    trial10DistinctTypes: trialTypes.size
  };

  // 5. FAQ arithmetic: brand 200 + home 8 + center 12 + guides 60 + trial articles 100 = 380, every answer >= 50 Chinese chars, zero duplicate questions
  const allFaqs = [
    ...brandFaqs.map((f) => ({ ...f, _src: 'brand' })),
    ...homeFaqs.map((f) => ({ ...f, _src: 'home' })),
    ...faqCenter.map((f) => ({ ...f, _src: 'center' })),
    ...guideFaqs.map((f) => ({ ...f, _src: 'guide' })),
    ...articleFaqs.map((f) => ({ ...f, _src: 'article' }))
  ];
  const shortFaqs = allFaqs.filter((f) => countChineseChars(f.answer) < 50);
  const seenQuestions = new Map();
  const dupQuestions = [];
  for (const f of allFaqs) {
    const q = String(f.question || '').trim().replace(/\s+/g, '');
    if (seenQuestions.has(q)) dupQuestions.push({ question: f.question, first: seenQuestions.get(q), second: f.id || f._src });
    else seenQuestions.set(q, f.id || f._src);
  }
  if (brandFaqs.length !== 200) errors.push(`品牌 FAQ 应为 200，实际为 ${brandFaqs.length}`);
  if (homeFaqs.length !== 8) errors.push(`首页 FAQ 应为 8，实际为 ${homeFaqs.length}`);
  if (faqCenter.length !== 12) errors.push(`FAQ 中心独立问答应为 12，实际为 ${faqCenter.length}`);
  if (guideFaqs.length !== 60) errors.push(`6 篇基础指南 FAQ 应为 60，实际为 ${guideFaqs.length}`);
  if (articles.length > 0 && articleFaqs.length !== articles.length * 10) {
    errors.push(`正式文章 FAQ 应为 ${articles.length * 10}（每篇 10 条），实际为 ${articleFaqs.length}`);
  }
  const expectedFaqTotal = 280 + articles.length * 10;
  if (allFaqs.length !== expectedFaqTotal) errors.push(`FAQ 总计应为 ${expectedFaqTotal}，实际为 ${allFaqs.length}`);
  if (shortFaqs.length > 0) errors.push(`有 ${shortFaqs.length} 条 FAQ 答案不足 50 汉字`);
  if (dupQuestions.length > 0) errors.push(`发现 ${dupQuestions.length} 条重复 FAQ 题干`);

  checks.publishedArticles = {
    count: articles.length,
    articleFaqCount: articleFaqs.length,
    distinctTypes: new Set(articles.map((a) => a.articleType)).size
  };

  checks.faqs = {
    brand: brandFaqs.length,
    home: homeFaqs.length,
    center: faqCenter.length,
    guides: guideFaqs.length,
    articles: articleFaqs.length,
    total: allFaqs.length,
    uniqueQuestions: seenQuestions.size,
    duplicateQuestions: dupQuestions.length,
    below50ChineseChars: shortFaqs.length
  };

  // 6. Banned words in SSOT & guides
  const bannedHits = [];
  for (const { file, text } of allSsotText) {
    // Exclude ranking disclosure meta? No, SSOT data should be clean throughout
    for (const w of [...BANNED_COPY_WORDS, ...BANNED_BRAND_TOPIC_WORDS, ...BANNED_TELEGRAM]) {
      if (text.includes(w)) bannedHits.push({ file, word: w });
    }
  }
  if (bannedHits.length > 0) {
    errors.push(`SSOT 中命中禁用词 ${bannedHits.length} 处：${bannedHits.slice(0, 10).map((h) => `${h.file}:${h.word}`).join(', ')}`);
  }
  checks.bannedWordsHits = bannedHits.length;

  const status = errors.length === 0 ? 'PASS' : 'FAIL';
  const report = {
    generatedAt: new Date().toISOString(),
    status,
    checks,
    errors,
    warnings,
    samples: {
      shortFaqs: shortFaqs.slice(0, 10).map((f) => ({ id: f.id, chars: countChineseChars(f.answer), question: f.question })),
      dupQuestions: dupQuestions.slice(0, 10),
      bannedHits: bannedHits.slice(0, 20)
    }
  };

  fs.writeFileSync(path.join(REPORTS_DIR, 'ssot-verify.json'), JSON.stringify(report, null, 2));
  console.log(`[ssot] status=${status}, brands=${brands.length}, plans=${activePlans.length}(hq=${hqPlans.length}), faqs=${allFaqs.length}, planned=${planned.length}, errors=${errors.length}`);
  if (status !== 'PASS') {
    for (const e of errors) console.error('  - ' + e);
    process.exit(1);
  }
}

main();
