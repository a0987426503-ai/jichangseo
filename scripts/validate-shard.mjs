/**
 * 单分片快速校验脚本：node scripts/validate-shard.mjs b3-shard-01.json [expectedStartNum]
 */
import fs from 'node:fs';
import path from 'node:path';

const shardFile = process.argv[2];
const expectedCount = Number(process.argv[3] || 10);
if (!shardFile) { console.error('Usage: node scripts/validate-shard.mjs <file>'); process.exit(1); }

const ROOT = process.cwd();
const fullPath = path.join(ROOT, 'src', 'data', 'articles', shardFile);
const brands = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/ssot/brands.json'), 'utf8')).map((b) => b.slug));
const guides = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/ssot/guides.json'), 'utf8')).map((g) => g.slug));
const BANNED = ['待核实','尚未核实','资料缺失','证据不足','未知','不确定','尚未确认','信息不完整','无法确认','待验证','内部审核中','环球梯专题','环球梯核心专题','环球梯专区','环球梯专栏','环球梯精选','网站地图','站点地图','@ace668811'];
const BANNED_ASCII = [/\bRSS\b/i, /\bSitemap\b/i];

const cjk = (s) => (String(s || '').match(/[\u4e00-\u9fa5]/g) || []).length;
const norm = (s) => String(s || '').toLowerCase().replace(/[^\u4e00-\u9fa5a-z0-9]/g, '');

const priorQs = new Set();
const priorIds = new Set();
for (const fp of ['src/data/ssot/brand-faqs.json','src/data/ssot/home-faqs.json','src/data/ssot/faq-center.json']) {
  for (const f of JSON.parse(fs.readFileSync(path.join(ROOT, fp), 'utf8'))) { priorQs.add(norm(f.question)); if (f.id) priorIds.add(f.id); }
}
for (const g of JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/ssot/guides.json'), 'utf8'))) {
  for (const f of g.faqs || []) { priorQs.add(norm(f.question)); if (f.id) priorIds.add(f.id); }
}
for (const fn of fs.readdirSync(path.join(ROOT, 'src/data/articles')).sort()) {
  if (!fn.endsWith('.json') || fn === shardFile) continue;
  const arr = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/articles', fn), 'utf8'));
  for (const a of arr) for (const f of a.faqs || []) { priorQs.add(norm(f.question)); if (f.id) priorIds.add(f.id); }
}

const data = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
const errs = [];
if (!Array.isArray(data) || data.length !== expectedCount) errs.push(`expected ${expectedCount} articles, got ${Array.isArray(data) ? data.length : 'non-array'}`);

const seenQ = new Set(), seenFId = new Set();
let minBody = Infinity, minFaq = Infinity, maxFaq = 0, totalFaqs = 0;

for (const a of data || []) {
  for (const k of ['id','batch','shard','articleType','slug','title','seoTitle','description','h1','category','primaryKeyword','searchIntent','tldr','dataSourceNote','sections','faqs']) {
    if (!a[k]) errs.push(`${a.id}: missing ${k}`);
  }
  if (!Array.isArray(a.sections) || a.sections.length < 4) errs.push(`${a.id}: sections < 4`);
  if (!Array.isArray(a.faqs) || a.faqs.length !== 10) errs.push(`${a.id}: faqs !== 10`);
  for (const bs of a.relatedBrandSlugs || []) if (!brands.has(bs)) errs.push(`${a.id}: bad brand ${bs}`);
  for (const gs of a.relatedGuideSlugs || []) if (!guides.has(gs)) errs.push(`${a.id}: bad guide ${gs}`);
  const body = [a.tldr, ...(a.sections || []).flatMap((s) => [s.heading, s.answerFirst, ...(s.paragraphs || []), ...(s.bullets || [])])].join(' ');
  const bc = cjk(body);
  if (bc < minBody) minBody = bc;
  if (bc < 1100) errs.push(`${a.id}: body CJK ${bc} < 1100`);
  const fullStr = JSON.stringify(a);
  for (const w of BANNED) if (fullStr.includes(w)) errs.push(`${a.id}: banned "${w}"`);
  for (const re of BANNED_ASCII) if (re.test(fullStr)) errs.push(`${a.id}: banned ${re}`);
  if (fullStr.includes('`')) errs.push(`${a.id}: literal backtick`);
  for (const f of a.faqs || []) {
    totalFaqs++;
    const fc = cjk(f.answer);
    if (fc < minFaq) minFaq = fc;
    if (fc > maxFaq) maxFaq = fc;
    if (fc < 50) errs.push(`${f.id}: faq CJK ${fc} < 50`);
    const qn = norm(f.question);
    if (seenQ.has(qn) || priorQs.has(qn)) errs.push(`${f.id}: dup question`);
    if (seenFId.has(f.id) || priorIds.has(f.id)) errs.push(`${f.id}: dup faq id`);
    seenQ.add(qn); seenFId.add(f.id);
  }
}

console.log(`[validate-shard] ${shardFile}: arts=${data.length}, faqs=${totalFaqs}, minBody=${minBody}, faqCJK=${minFaq}-${maxFaq}, errs=${errs.length}`);
if (errs.length) { errs.slice(0, 20).forEach((e) => console.error('  -', e)); process.exit(1); }
