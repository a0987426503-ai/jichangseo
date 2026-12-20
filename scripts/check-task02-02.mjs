/**
 * TASK 02-02 批次验收脚本（ART-011 至 ART-020，新 10% 跨站门禁）
 * - 严格只对 ART-011..ART-020 做 43 站历史语料局部检测（复用既有只读语料，不重跑视觉或全站扫描）
 * - 检查新增 10 篇两两互重、与已发布 ART-001..ART-010 互重、与 6 篇基础指南互重
 * - 检查全站 480 条 FAQ 零重复、新增 100 条每条 >=50 纯汉字
 * 输出：
 *   reports/task02-02-originality.json
 *   reports/task02-02-originality.md
 *   reports/task02-02-articles-manifest.csv
 *   reports/task02-02-faqs.md
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');
const REPORTS_DIR = path.join(ROOT, 'reports');
const ARTICLES_DIR = path.join(ROOT, 'src', 'data', 'articles');
const GUIDES_PATH = path.join(ROOT, 'src', 'data', 'ssot', 'guides.json');
const HIST_CORPUS_PATH = 'd:\\公司赞助\\tizipaihang2027.click\\qa\\baseline\\historical-corpus.json';
const DELTA_CORPUS_PATH = path.join(ROOT, 'qa', 'baseline', 'delta-2sites-corpus.json');

const NGRAM_N = 8;
const COPY_CHUNK_LEN = 40;
const MAX_OVERLAP_PERCENT = 10.0;

const OBJECTIVE_EXCLUSIONS = [
  '环球梯', '大佬云', '云界线', '榴莲云', '闪电鼠', '神行加速', '闪跃', '极连云',
  '光速云', '光年梯', '梯子云', '可信云', '浪网', '暮光加速', '快狸', '边缘节点',
  '飞v', '速界', '隐形人', '灵动云',
  'huanqiuti', 'dalaoyun', 'yunjiexian', 'liulianyun', 'shandianshu',
  'shenxingjiasu', 'shanyue', 'jilianyun', 'guangsuyun', 'guangnianti', 'tiziyun',
  'kexinyun', 'langwang', 'muguangjiasu', 'kuaili', 'bianyuanjiedian', 'feiv',
  'sujie', 'yinxingren', 'lingdongyun',
  'j5vbuvw0', 'iz1glcva', '6y9vsmcc', 'mszp3u7g', 'idckeukn', '6tq7zhuc', 'bxtk7wdp',
  'jwcmovqo', 'e0h6nk90', 'bb9oefva', 'sp0uivhb', 'sfkkfeys', 'ex0ew9fh', 'jseqkyiv',
  'e0camk7f', 'mlll6h6f', 'gpjpgynb', 'kcoensxg', 'eongb3g7', 'rpgcuodh',
  'hq66', 'dly88', 'yjx888', 'll88', 'sds88', 'sx0077', 'shanyue', 'jly888',
  'amm', 'gnt80', 'kxy80', 'kl888', 'xk808', 'sujie888',
  'clashvergerev', 'clashverge', 'mihomo', 'singbox', 'shadowrocket', 'v2rayn',
  'v2rayng', 'stash', 'surge', 'quantumultx', 'hiddify', 'flclash', 'nekoray',
  'openclash', 'clashmeta', 'clashmi', 'karing',
  'vless', 'trojan', 'vmess', 'shadowsocks', 'hysteria2', 'reality', 'iepl', 'iplc', 'bgp',
  'bordergatewayprotocol', 'internationalethernetprivateleasedline', 'quicudp',
  'windows', 'macos', 'linux', 'android', 'ipados', 'ios', 'applesilicon',
  '含推广链接通过链接注册可能为本站带来佣金',
  'nofollowsponsorednoopenernoreferrer', '2027jichangseopro', 'swbl1100',
  'telegram', 'tgme', 'https', 'http'
];

const SYNONYM_MAP = [
  ['推荐', '优选'], ['稳定', '稳健'], ['靠谱', '可靠'], ['评测', '测评'],
  ['购买', '选购'], ['套餐', '方案'], ['价格', '资费'], ['教程', '指南'],
  ['高速', '极速'], ['专线', '直连'], ['节点', '线路'], ['适合', '适用'],
  ['性价比', '划算度'], ['延迟', '时延'], ['配置', '设置'], ['常见问题', '高频问答']
];

function decodeEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}
function stripHtmlText(html) {
  return decodeEntities(String(html || '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}
function normalizeText(text) { return String(text || '').toLowerCase().replace(/[^\u4e00-\u9fa5a-z0-9]/g, ''); }
function countChineseChars(str) { return (String(str || '').match(/[\u4e00-\u9fa5]/g) || []).length; }
function stripObjectiveFacts(rawNorm) {
  let out = rawNorm.replace(/https?:\/\/[^\s"'<>]+/gi, '').replace(/202\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])?/g, '').replace(/\d+(?:gb|tb|mb|元|月|年|天|次|ms|mbps|kbps)/gi, '');
  for (const term of OBJECTIVE_EXCLUSIONS) { const t = normalizeText(term); if (t.length >= 2) out = out.split(t).join(''); }
  return out;
}
function normalizeSynonyms(norm) { let out = norm; for (const [a, b] of SYNONYM_MAP) out = out.split(b).join(a); return out; }
function extractNgrams(norm, n = NGRAM_N) { const s = new Set(); for (let i = 0; i <= norm.length - n; i++) s.add(norm.slice(i, i + n)); return s; }
function extractMainContent(html) {
  const m = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i) || html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  return stripHtmlText(m ? m[1] : html);
}
function loadJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }
function bodyOfArticle(a) {
  return [a.tldr, ...a.sections.flatMap((s) => [s.heading, s.answerFirst, ...(s.paragraphs || []), ...(s.bullets || [])])].join(' ');
}

function main() {
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const prevArts = [...loadJson(path.join(ARTICLES_DIR, 'trial-shard-1.json')), ...loadJson(path.join(ARTICLES_DIR, 'trial-shard-2.json'))];
  const newArts = [...loadJson(path.join(ARTICLES_DIR, 'b1-shard-3.json')), ...loadJson(path.join(ARTICLES_DIR, 'b1-shard-4.json'))];
  const guides = loadJson(GUIDES_PATH);

  const currentPages = newArts.map((art) => {
    const htmlPath = path.join(DIST_DIR, 'articles', art.slug, 'index.html');
    const html = fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, 'utf8') : '';
    const text = html ? extractMainContent(html) : [art.title, bodyOfArticle(art), ...art.faqs.flatMap((f) => [f.question, f.answer])].join(' ');
    const normRaw = normalizeText(text);
    const normStrict = stripObjectiveFacts(normRaw);
    const normSyn = normalizeSynonyms(normStrict);
    const bodyText = bodyOfArticle(art);
    const para40 = new Set();
    for (let i = 0; i <= normStrict.length - COPY_CHUNK_LEN; i += 10) para40.add(normStrict.slice(i, i + COPY_CHUNK_LEN));
    return {
      art, url: `/articles/${art.slug}/`, titleNorm: normalizeText(art.title),
      faqs: art.faqs.map((f) => ({ id: f.id, q: f.question, qNorm: normalizeText(f.question) })),
      bodyChars: countChineseChars(bodyText),
      bodyGrams: extractNgrams(stripObjectiveFacts(normalizeText(bodyText)), NGRAM_N),
      rawGrams: extractNgrams(normRaw, NGRAM_N),
      strictGrams: extractNgrams(normStrict, NGRAM_N),
      synGrams: extractNgrams(normSyn, 12),
      para40, rawMatched: new Set(), strictMatched: new Set(), synMatched: new Set(),
      siteStrictHits: new Map(), sampleSnippet: new Map()
    };
  });

  const rawIdx = new Map(), strictIdx = new Map(), synIdx = new Map(), paraIdx = new Map(), titleIdx = new Map(), faqIdx = new Map();
  currentPages.forEach((p, idx) => {
    for (const g of p.rawGrams) { let a = rawIdx.get(g); if (!a) { a = []; rawIdx.set(g, a); } a.push(idx); }
    for (const g of p.strictGrams) { let a = strictIdx.get(g); if (!a) { a = []; strictIdx.set(g, a); } a.push(idx); }
    for (const g of p.synGrams) { let a = synIdx.get(g); if (!a) { a = []; synIdx.set(g, a); } a.push(idx); }
    for (const c of p.para40) { let a = paraIdx.get(c); if (!a) { a = []; paraIdx.set(c, a); } a.push(idx); }
    if (p.titleNorm.length >= 6) { let a = titleIdx.get(p.titleNorm); if (!a) { a = []; titleIdx.set(p.titleNorm, a); } a.push(idx); }
    for (const f of p.faqs) if (f.qNorm.length >= 8) { let a = faqIdx.get(f.qNorm); if (!a) { a = []; faqIdx.set(f.qNorm, a); } a.push({ pageIdx: idx, id: f.id, q: f.q }); }
  });

  const dupTitles = [], dupFaqs = [], copy40Hits = [];
  const seenCopy = new Set(), seenTitle = new Set(), seenFaq = new Set();
  let histSitesCompared = 0, histPageCount = 0;

  function scanSites(sites) {
    for (const site of sites) {
      histSitesCompared++;
      const siteName = site.name || 'unknown';
      for (const hp of site.pages || []) {
        histPageCount++;
        const tNorm = normalizeText(hp.title || '');
        if (tNorm.length >= 6 && titleIdx.has(tNorm)) {
          for (const pIdx of titleIdx.get(tNorm)) {
            const key = `${currentPages[pIdx].art.id}|||${siteName}|||${tNorm}`;
            if (!seenTitle.has(key)) { seenTitle.add(key); dupTitles.push({ id: currentPages[pIdx].art.id, site: siteName, title: currentPages[pIdx].art.title }); }
          }
        }
        for (const hf of hp.faqs || []) {
          const qNorm = normalizeText(hf.question || '');
          if (qNorm.length >= 8 && faqIdx.has(qNorm)) {
            for (const hit of faqIdx.get(qNorm)) {
              const key = `${hit.id}|||${siteName}|||${qNorm}`;
              if (!seenFaq.has(key)) { seenFaq.add(key); dupFaqs.push({ id: hit.id, site: siteName, question: hit.q }); }
            }
          }
        }
        const hRaw = normalizeText(hp.mainText || '');
        if (hRaw.length < NGRAM_N) continue;
        for (let i = 0; i <= hRaw.length - NGRAM_N; i++) {
          const g = hRaw.slice(i, i + NGRAM_N);
          const hits = rawIdx.get(g);
          if (hits) for (const pIdx of hits) currentPages[pIdx].rawMatched.add(g);
        }
        const hStrict = stripObjectiveFacts(hRaw);
        for (let i = 0; i <= hStrict.length - NGRAM_N; i++) {
          const g = hStrict.slice(i, i + NGRAM_N);
          const hits = strictIdx.get(g);
          if (hits) {
            for (const pIdx of hits) {
              const cp = currentPages[pIdx];
              cp.strictMatched.add(g);
              cp.siteStrictHits.set(siteName, (cp.siteStrictHits.get(siteName) || 0) + 1);
              if (!cp.sampleSnippet.has(siteName)) cp.sampleSnippet.set(siteName, g);
            }
          }
        }
        for (let i = 0; i <= hStrict.length - COPY_CHUNK_LEN; i++) {
          const c = hStrict.slice(i, i + COPY_CHUNK_LEN);
          const hits = paraIdx.get(c);
          if (hits) for (const pIdx of hits) {
            const key = `${currentPages[pIdx].art.id}|||${siteName}|||${c}`;
            if (!seenCopy.has(key) && copy40Hits.length < 50) { seenCopy.add(key); copy40Hits.push({ id: currentPages[pIdx].art.id, site: siteName, snippet: c }); }
          }
        }
        const hSyn = normalizeSynonyms(hStrict);
        for (let i = 0; i <= hSyn.length - 12; i++) {
          const g = hSyn.slice(i, i + 12);
          const hits = synIdx.get(g);
          if (hits) for (const pIdx of hits) currentPages[pIdx].synMatched.add(g);
        }
      }
    }
  }

  let hc = loadJson(HIST_CORPUS_PATH); scanSites(hc.sites || []); hc = null;
  let dc = loadJson(DELTA_CORPUS_PATH); scanSites(dc.sites || []); dc = null;

  const synAlerts = [];
  const pageResults = currentPages.map((p) => {
    const rawPct = Number(((p.rawMatched.size / (p.rawGrams.size || 1)) * 100).toFixed(2));
    const strictPct = Number(((p.strictMatched.size / (p.strictGrams.size || 1)) * 100).toFixed(2));
    const synPct = Number(((p.synMatched.size / (p.synGrams.size || 1)) * 100).toFixed(2));
    if (synPct > 3.0) synAlerts.push({ id: p.art.id, synPct });
    let topSite = '', topCnt = 0;
    for (const [sn, c] of p.siteStrictHits.entries()) if (c > topCnt) { topCnt = c; topSite = sn; }
    return {
      id: p.art.id, slug: p.art.slug, url: p.url, articleType: p.art.articleType, category: p.art.category,
      title: p.art.title, seoTitle: p.art.seoTitle, description: p.art.description, primaryKeyword: p.art.primaryKeyword,
      bodyChars: p.bodyChars, faqCount: p.art.faqs.length,
      minFaqChars: Math.min(...p.art.faqs.map((f) => countChineseChars(f.answer))),
      rawOverlapPercent: rawPct, strictOverlapPercent: strictPct, synonym12GramPercent: synPct,
      topMatchSite: topSite, sampleSnippet: p.sampleSnippet.get(topSite) || '', pass10: strictPct <= MAX_OVERLAP_PERCENT
    };
  });

  // Pairwise among new 10
  let maxNewPair = 0;
  const newPairHigh = [];
  for (let i = 0; i < currentPages.length; i++) {
    for (let j = i + 1; j < currentPages.length; j++) {
      let inter = 0;
      for (const g of currentPages[i].bodyGrams) if (currentPages[j].bodyGrams.has(g)) inter++;
      const pct = Number(((inter / (Math.min(currentPages[i].bodyGrams.size, currentPages[j].bodyGrams.size) || 1)) * 100).toFixed(2));
      if (pct > maxNewPair) maxNewPair = pct;
      if (pct >= 3.0) newPairHigh.push({ a: currentPages[i].art.id, b: currentPages[j].art.id, pct });
    }
  }

  // vs prev 10 (ART-001..ART-010)
  let maxVsPrev = 0;
  const vsPrev = currentPages.map((p) => {
    let best = 0, bestId = '';
    for (const pa of prevArts) {
      const pg = extractNgrams(stripObjectiveFacts(normalizeText(bodyOfArticle(pa))), NGRAM_N);
      let inter = 0;
      for (const g of p.bodyGrams) if (pg.has(g)) inter++;
      const pct = Number(((inter / (Math.min(p.bodyGrams.size, pg.size) || 1)) * 100).toFixed(2));
      if (pct > best) { best = pct; bestId = pa.id; }
    }
    if (best > maxVsPrev) maxVsPrev = best;
    return { id: p.art.id, bestPrevId: bestId, overlapPercent: best };
  });

  // vs 6 foundation guides
  let maxVsGuides = 0;
  for (const p of currentPages) {
    for (const g of guides) {
      const gg = extractNgrams(stripObjectiveFacts(normalizeText(g.sections.flatMap((s) => [s.heading, s.answerFirst, ...(s.paragraphs || []), ...(s.bullets || [])]).join(' '))), NGRAM_N);
      let inter = 0;
      for (const gr of p.bodyGrams) if (gg.has(gr)) inter++;
      const pct = Number(((inter / (Math.min(p.bodyGrams.size, gg.size) || 1)) * 100).toFixed(2));
      if (pct > maxVsGuides) maxVsGuides = pct;
    }
  }

  // FAQ uniqueness vs all existing FAQs
  const allNewFaqs = newArts.flatMap((a) => a.faqs);
  const shortFaqs = allNewFaqs.filter((f) => countChineseChars(f.answer) < 50);
  const existingQs = new Set([
    ...loadJson(path.join(ROOT, 'src/data/ssot/brand-faqs.json')),
    ...loadJson(path.join(ROOT, 'src/data/ssot/home-faqs.json')),
    ...loadJson(path.join(ROOT, 'src/data/ssot/faq-center.json')),
    ...guides.flatMap((g) => g.faqs),
    ...prevArts.flatMap((a) => a.faqs)
  ].map((f) => normalizeText(f.question)));
  const internalFaqDupes = [];
  const seenNewQ = new Set();
  for (const f of allNewFaqs) {
    const qn = normalizeText(f.question);
    if (existingQs.has(qn) || seenNewQ.has(qn)) internalFaqDupes.push({ id: f.id, question: f.question });
    seenNewQ.add(qn);
  }

  const avgRaw = Number((pageResults.reduce((s, r) => s + r.rawOverlapPercent, 0) / pageResults.length).toFixed(2));
  const avgStrict = Number((pageResults.reduce((s, r) => s + r.strictOverlapPercent, 0) / pageResults.length).toFixed(2));
  const maxStrict = Math.max(...pageResults.map((r) => r.strictOverlapPercent));
  const over10 = pageResults.filter((r) => r.strictOverlapPercent > MAX_OVERLAP_PERCENT);
  const status = (over10.length === 0 && maxNewPair <= 10 && maxVsPrev <= 10 && dupTitles.length === 0 && dupFaqs.length === 0 && copy40Hits.length === 0 && synAlerts.length === 0 && shortFaqs.length === 0 && internalFaqDupes.length === 0) ? 'PASS' : 'FAIL';

  const report = {
    generatedAt: new Date().toISOString(), thresholdPercent: MAX_OVERLAP_PERCENT,
    histSitesCompared, histPagesCompared: histPageCount, status,
    summary: {
      articlesCount: newArts.length, distinctTypes: new Set(newArts.map((a) => a.articleType)).size,
      totalNewFaqs: allNewFaqs.length, shortFaqsBelow50: shortFaqs.length, internalFaqDupes: internalFaqDupes.length,
      avgRawPercent: avgRaw, avgStrictPercent: avgStrict, maxStrictPercent: maxStrict, over10Count: over10.length,
      duplicateTitles: dupTitles.length, duplicateFaqs: dupFaqs.length, copyChunks40Char: copy40Hits.length,
      synonymSwapAlerts: synAlerts.length, maxNewPairwisePercent: maxNewPair, maxVsPrev10Percent: maxVsPrev, maxVsGuidesPercent: maxVsGuides
    },
    pageResults, newPairHigh, vsPrev, dupTitles, dupFaqs, copy40Hits, synAlerts, internalFaqDupes
  };
  fs.writeFileSync(path.join(REPORTS_DIR, 'task02-02-originality.json'), JSON.stringify(report, null, 2));

  fs.writeFileSync(path.join(REPORTS_DIR, 'task02-02-originality.md'), [
    `# TASK 02-02 — 第一批剩余 10 篇（ART-011 至 ART-020）原创性与互重检测报告`, ``,
    `- **生成时间：** ${report.generatedAt}`,
    `- **对照范围：** 43 站历史语料（${histPageCount} 页，局部检测）+ 新增 10 篇两两互重 + 与前 10 篇互重 + 与 6 篇基础指南互重`,
    `- **跨站与互重阈值：** ≤ ${MAX_OVERLAP_PERCENT.toFixed(2)}%`,
    `- **综合判定：** **${status}**`, ``,
    `## 核心指标`,
    `- **文章数量：** ${newArts.length} 篇（覆盖 ${report.summary.distinctTypes} 种文章类型）`,
    `- **新增 FAQ：** ${allNewFaqs.length} 条（<50 汉字：${shortFaqs.length} 条，站内重复：${internalFaqDupes.length} 条）`,
    `- **均值 Raw / Strict：** ${avgRaw}% / **${avgStrict}%**`,
    `- **单篇最高 Strict：** **${maxStrict}%**（>10%：${over10.length}/10）`,
    `- **两两互重峰值：** ${maxNewPair}% | **与前 10 篇峰值：** ${maxVsPrev}% | **与 6 篇指南峰值：** ${maxVsGuides}%`,
    `- **零容忍项：** 标题直重 ${dupTitles.length} / FAQ 直重 ${dupFaqs.length} / ≥40 字复制 ${copy40Hits.length} / 12-gram 告警 ${synAlerts.length}`, ``,
    `| 编号 | URL | 类型 | 正文汉字 | FAQ 最短 | Raw % | Strict % | 与前10峰值 | 最高匹配站 | 状态 |`,
    `|---|---|---|---:|---:|---:|---:|---:|---|:---:|`,
    ...pageResults.map((r, i) => `| ${r.id} | \`${r.url}\` | ${r.articleType} | ${r.bodyChars} | ${r.minFaqChars} | ${r.rawOverlapPercent}% | **${r.strictOverlapPercent}%** | ${vsPrev[i].overlapPercent}% | ${r.topMatchSite} | ${r.pass10 ? 'PASS' : 'FAIL'} |`),
    ``
  ].join('\n'));

  const csvHead = 'id,url,articleType,category,primaryKeyword,title,seoTitle,description,bodyChars,faqCount,minFaqChars,rawPct,strictPct,topMatchSite\n';
  fs.writeFileSync(path.join(REPORTS_DIR, 'task02-02-articles-manifest.csv'), csvHead + pageResults.map((r) => [r.id, r.url, r.articleType, r.category, r.primaryKeyword, r.title, r.seoTitle, r.description, r.bodyChars, r.faqCount, r.minFaqChars, r.rawOverlapPercent, r.strictOverlapPercent, r.topMatchSite].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n') + '\n');

  const fqLines = [`# TASK 02-02 — ART-011 至 ART-020 新增 100 条 FAQ 清单`, ``, `- 总计：${allNewFaqs.length} 条 | <50 汉字：${shortFaqs.length} 条 | 站内重复：${internalFaqDupes.length} 条`, ``];
  for (const a of newArts) {
    fqLines.push(`## ${a.id} ${a.title}`, ``);
    a.faqs.forEach((f, idx) => fqLines.push(`${idx + 1}. **${f.question}**（${countChineseChars(f.answer)} 汉字）`, `   ${f.answer}`));
    fqLines.push('');
  }
  fs.writeFileSync(path.join(REPORTS_DIR, 'task02-02-faqs.md'), fqLines.join('\n'));

  console.log(`[task02-02] status=${status}, arts=${newArts.length}, types=${report.summary.distinctTypes}, faqs=${allNewFaqs.length}, short=${shortFaqs.length}, faqDup=${internalFaqDupes.length}, avgRaw=${avgRaw}%, avgStrict=${avgStrict}%, maxStrict=${maxStrict}%, over10=${over10.length}, pair=${maxNewPair}%, vsPrev=${maxVsPrev}%, vsG=${maxVsGuides}%, dupT=${dupTitles.length}, dupF=${dupFaqs.length}, c40=${copy40Hits.length}, syn=${synAlerts.length}`);
  if (status !== 'PASS') process.exit(1);
}
main();
