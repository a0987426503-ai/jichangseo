/**
 * TASK 02 轻量局部原创性、互重与 FAQ/清单验收脚本（新 10% 门禁）
 * 仅扫描本次 10 篇正式试生产文章（/articles/<slug>/），不重跑未变化的历史全量或视觉扫描。
 * 输出：
 *   reports/task02-originality.json
 *   reports/task02-originality.md
 *   reports/task02-articles-manifest.csv
 *   reports/task02-faqs.md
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
const MAX_OVERLAP_PERCENT = 10.0; // 最新最高指令：跨站重合度统一调整为 <= 10%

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
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

function stripHtmlText(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeText(text) {
  return String(text || '').toLowerCase().replace(/[^\u4e00-\u9fa5a-z0-9]/g, '');
}

function countChineseChars(str) {
  return (String(str || '').match(/[\u4e00-\u9fa5]/g) || []).length;
}

function stripObjectiveFacts(rawNorm) {
  let out = rawNorm;
  out = out.replace(/https?:\/\/[^\s"'<>]+/gi, '');
  out = out.replace(/202\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])?/g, '');
  out = out.replace(/\d+(?:gb|tb|mb|元|月|年|天|次|ms|mbps|kbps)/gi, '');
  for (const term of OBJECTIVE_EXCLUSIONS) {
    const t = normalizeText(term);
    if (t.length >= 2) out = out.split(t).join('');
  }
  return out;
}

function normalizeSynonyms(norm) {
  let out = norm;
  for (const [a, b] of SYNONYM_MAP) out = out.split(b).join(a);
  return out;
}

function extractNgrams(norm, n = NGRAM_N) {
  const grams = new Set();
  if (norm.length < n) return grams;
  for (let i = 0; i <= norm.length - n; i++) grams.add(norm.slice(i, i + n));
  return grams;
}

function extractMainContent(html) {
  const m = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i) || html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  return stripHtmlText(m ? m[1] : html);
}

function loadArticles() {
  const out = [];
  for (const name of fs.readdirSync(ARTICLES_DIR).sort()) {
    if (!name.endsWith('.json')) continue;
    const arr = JSON.parse(fs.readFileSync(path.join(ARTICLES_DIR, name), 'utf8'));
    if (Array.isArray(arr)) out.push(...arr);
  }
  return out;
}

function loadHistoricalSites() {
  const sites = [];
  if (fs.existsSync(HIST_CORPUS_PATH)) {
    const h = JSON.parse(fs.readFileSync(HIST_CORPUS_PATH, 'utf8'));
    const list = Array.isArray(h) ? h : (h.sites || h.corpus || Object.values(h.bySite || {}));
    for (const s of list) {
      if (s && s.site && Array.isArray(s.pages)) sites.push(s);
    }
  }
  if (fs.existsSync(DELTA_CORPUS_PATH)) {
    const d = JSON.parse(fs.readFileSync(DELTA_CORPUS_PATH, 'utf8'));
    const list = Array.isArray(d) ? d : (d.sites || []);
    for (const s of list) {
      if (s && s.site && Array.isArray(s.pages)) sites.push(s);
    }
  }
  return sites;
}

function main() {
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const articles = loadArticles();
  const guides = JSON.parse(fs.readFileSync(GUIDES_PATH, 'utf8'));

  // 1. Parse the 10 rendered trial articles and build lightweight inverted indexes
  const currentPages = articles.map((art) => {
    const htmlPath = path.join(DIST_DIR, 'articles', art.slug, 'index.html');
    const html = fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, 'utf8') : '';
    const text = html ? extractMainContent(html) : [
      art.title, art.tldr,
      ...art.sections.flatMap((s) => [s.heading, s.answerFirst, ...(s.paragraphs || []), ...(s.bullets || [])]),
      ...art.faqs.flatMap((f) => [f.question, f.answer])
    ].join(' ');
    const normRaw = normalizeText(text);
    const normStrict = stripObjectiveFacts(normRaw);
    const normSyn = normalizeSynonyms(normStrict);
    const bodyTextOnly = [
      art.tldr,
      ...art.sections.flatMap((s) => [s.heading, s.answerFirst, ...(s.paragraphs || []), ...(s.bullets || [])])
    ].join(' ');
    const para40 = new Set();
    if (normStrict.length >= COPY_CHUNK_LEN) {
      for (let i = 0; i <= normStrict.length - COPY_CHUNK_LEN; i += 10) {
        para40.add(normStrict.slice(i, i + COPY_CHUNK_LEN));
      }
    }
    return {
      art,
      url: `/articles/${art.slug}/`,
      titleNorm: normalizeText(art.title),
      faqs: art.faqs.map((f) => ({ id: f.id, q: f.question, qNorm: normalizeText(f.question) })),
      bodyChars: countChineseChars(bodyTextOnly),
      bodyGrams: extractNgrams(stripObjectiveFacts(normalizeText(bodyTextOnly)), NGRAM_N),
      rawGrams: extractNgrams(normRaw, NGRAM_N),
      strictGrams: extractNgrams(normStrict, NGRAM_N),
      synGrams: extractNgrams(normSyn, 12),
      para40,
      rawMatched: new Set(),
      strictMatched: new Set(),
      synMatched: new Set(),
      siteStrictHits: new Map(),
      sampleSnippet: new Map()
    };
  });

  const rawIdx = new Map();
  const strictIdx = new Map();
  const synIdx = new Map();
  const paraIdx = new Map();
  const titleIdx = new Map();
  const faqIdx = new Map();

  currentPages.forEach((p, idx) => {
    for (const g of p.rawGrams) { let a = rawIdx.get(g); if (!a) { a = []; rawIdx.set(g, a); } a.push(idx); }
    for (const g of p.strictGrams) { let a = strictIdx.get(g); if (!a) { a = []; strictIdx.set(g, a); } a.push(idx); }
    for (const g of p.synGrams) { let a = synIdx.get(g); if (!a) { a = []; synIdx.set(g, a); } a.push(idx); }
    for (const c of p.para40) { let a = paraIdx.get(c); if (!a) { a = []; paraIdx.set(c, a); } a.push(idx); }
    if (p.titleNorm.length >= 6) { let a = titleIdx.get(p.titleNorm); if (!a) { a = []; titleIdx.set(p.titleNorm, a); } a.push(idx); }
    for (const f of p.faqs) {
      if (f.qNorm.length >= 8) { let a = faqIdx.get(f.qNorm); if (!a) { a = []; faqIdx.set(f.qNorm, a); } a.push({ pageIdx: idx, id: f.id, q: f.q }); }
    }
  });

  const dupTitles = [];
  const dupFaqs = [];
  const copy40Hits = [];
  const seenCopy = new Set();
  const seenTitle = new Set();
  const seenFaq = new Set();
  let histSitesCompared = 0;
  let histPageCount = 0;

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
            if (!seenTitle.has(key)) {
              seenTitle.add(key);
              dupTitles.push({ id: currentPages[pIdx].art.id, title: currentPages[pIdx].art.title, site: siteName, histUrl: hp.url });
            }
          }
        }
        for (const hf of hp.faqs || []) {
          const qNorm = normalizeText(hf.question || '');
          if (qNorm.length >= 8 && faqIdx.has(qNorm)) {
            for (const hit of faqIdx.get(qNorm)) {
              const key = `${hit.id}|||${siteName}|||${qNorm}`;
              if (!seenFaq.has(key)) {
                seenFaq.add(key);
                dupFaqs.push({ id: hit.id, question: hit.q, site: siteName, histUrl: hp.url });
              }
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
        if (hStrict.length >= NGRAM_N) {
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
        }
        if (hStrict.length >= COPY_CHUNK_LEN) {
          for (let i = 0; i <= hStrict.length - COPY_CHUNK_LEN; i++) {
            const c = hStrict.slice(i, i + COPY_CHUNK_LEN);
            const hits = paraIdx.get(c);
            if (hits) {
              for (const pIdx of hits) {
                const key = `${currentPages[pIdx].art.id}|||${siteName}|||${c}`;
                if (!seenCopy.has(key) && copy40Hits.length < 50) {
                  seenCopy.add(key);
                  copy40Hits.push({ id: currentPages[pIdx].art.id, site: siteName, histUrl: hp.url, snippet: c });
                }
              }
            }
          }
        }
        const hSyn = normalizeSynonyms(hStrict);
        if (hSyn.length >= 12) {
          for (let i = 0; i <= hSyn.length - 12; i++) {
            const g = hSyn.slice(i, i + 12);
            const hits = synIdx.get(g);
            if (hits) for (const pIdx of hits) currentPages[pIdx].synMatched.add(g);
          }
        }
      }
    }
  }

  if (!fs.existsSync(HIST_CORPUS_PATH) || !fs.existsSync(DELTA_CORPUS_PATH)) {
    throw new Error('Historical corpus file missing!');
  }
  let histCorpus = JSON.parse(fs.readFileSync(HIST_CORPUS_PATH, 'utf8'));
  scanSites(histCorpus.sites || []);
  histCorpus = null;
  let deltaCorpus = JSON.parse(fs.readFileSync(DELTA_CORPUS_PATH, 'utf8'));
  scanSites(deltaCorpus.sites || []);
  deltaCorpus = null;

  const synAlerts = [];
  const pageResults = currentPages.map((p) => {
    const rawPct = p.rawGrams.size ? Number(((p.rawMatched.size / p.rawGrams.size) * 100).toFixed(2)) : 0;
    const strictPct = p.strictGrams.size ? Number(((p.strictMatched.size / p.strictGrams.size) * 100).toFixed(2)) : 0;
    const synPct = p.synGrams.size ? Number(((p.synMatched.size / p.synGrams.size) * 100).toFixed(2)) : 0;
    if (synPct > 3.0) synAlerts.push({ id: p.art.id, synPct });
    let topSite = '';
    let topCnt = 0;
    for (const [sn, c] of p.siteStrictHits.entries()) {
      if (c > topCnt) { topCnt = c; topSite = sn; }
    }
    return {
      id: p.art.id,
      slug: p.art.slug,
      url: p.url,
      articleType: p.art.articleType,
      category: p.art.category,
      title: p.art.title,
      seoTitle: p.art.seoTitle,
      description: p.art.description,
      bodyChars: p.bodyChars,
      faqCount: p.art.faqs.length,
      minFaqChars: Math.min(...p.art.faqs.map((f) => countChineseChars(f.answer))),
      rawOverlapPercent: rawPct,
      strictOverlapPercent: strictPct,
      synonym12GramPercent: synPct,
      topMatchSite: topSite,
      sampleSnippet: p.sampleSnippet.get(topSite) || '',
      pass10: strictPct <= MAX_OVERLAP_PERCENT
    };
  });
  const articleBodySets = currentPages.map((p) => ({ id: p.art.id, slug: p.art.slug, grams: p.bodyGrams }));
  const histSites = { length: histSitesCompared };

  // Pairwise internal overlap among the 10 articles
  const pairwise = [];
  let maxPairPct = 0;
  for (let i = 0; i < articleBodySets.length; i++) {
    for (let j = i + 1; j < articleBodySets.length; j++) {
      const a = articleBodySets[i];
      const b = articleBodySets[j];
      let inter = 0;
      for (const g of a.grams) if (b.grams.has(g)) inter++;
      const denom = Math.min(a.grams.size, b.grams.size) || 1;
      const pct = Number(((inter / denom) * 100).toFixed(2));
      if (pct > maxPairPct) maxPairPct = pct;
      if (pct >= 3.0) pairwise.push({ a: a.id, b: b.id, overlapPercent: pct });
    }
  }

  // Overlap vs existing 6 foundation guides
  const guideOverlap = [];
  let maxGuideOverlapPct = 0;
  for (const a of articleBodySets) {
    let bestPct = 0;
    let bestSlug = '';
    for (const g of guides) {
      const gText = g.sections.flatMap((s) => [s.heading, s.answerFirst, ...(s.paragraphs || []), ...(s.bullets || [])]).join(' ');
      const gGrams = extractNgrams(stripObjectiveFacts(normalizeText(gText)), NGRAM_N);
      let inter = 0;
      for (const gr of a.grams) if (gGrams.has(gr)) inter++;
      const pct = Number(((inter / (Math.min(a.grams.size, gGrams.size) || 1)) * 100).toFixed(2));
      if (pct > bestPct) { bestPct = pct; bestSlug = g.slug; }
    }
    if (bestPct > maxGuideOverlapPct) maxGuideOverlapPct = bestPct;
    guideOverlap.push({ id: a.id, bestGuideSlug: bestSlug, overlapPercent: bestPct });
  }

  const avgRaw = Number((pageResults.reduce((s, r) => s + r.rawOverlapPercent, 0) / pageResults.length).toFixed(2));
  const avgStrict = Number((pageResults.reduce((s, r) => s + r.strictOverlapPercent, 0) / pageResults.length).toFixed(2));
  const maxStrict = Math.max(...pageResults.map((r) => r.strictOverlapPercent));
  const over10 = pageResults.filter((r) => r.strictOverlapPercent > MAX_OVERLAP_PERCENT);
  const allShortFaqs = articles.flatMap((a) => a.faqs).filter((f) => countChineseChars(f.answer) < 50);

  const status =
    over10.length === 0 &&
    avgStrict <= MAX_OVERLAP_PERCENT &&
    dupTitles.length === 0 &&
    dupFaqs.length === 0 &&
    copy40Hits.length === 0 &&
    synAlerts.length === 0 &&
    allShortFaqs.length === 0
      ? 'PASS'
      : 'FAIL';

  // Outputs
  const jsonOut = {
    generatedAt: new Date().toISOString(),
    thresholdPercent: MAX_OVERLAP_PERCENT,
    histSitesCompared: histSites.length,
    histPagesCompared: histPageCount,
    status,
    summary: {
      articlesCount: articles.length,
      distinctTypes: new Set(articles.map((a) => a.articleType)).size,
      totalFaqs: articles.reduce((s, a) => s + a.faqs.length, 0),
      shortFaqsBelow50: allShortFaqs.length,
      avgRawPercent: avgRaw,
      avgStrictPercent: avgStrict,
      maxStrictPercent: maxStrict,
      over10Count: over10.length,
      duplicateTitles: dupTitles.length,
      duplicateFaqs: dupFaqs.length,
      copyChunks40Char: copy40Hits.length,
      synonymSwapAlerts: synAlerts.length,
      maxPairwiseOverlapPercent: maxPairPct,
      maxGuideOverlapPercent: maxGuideOverlapPct
    },
    pageResults,
    pairwiseHigh: pairwise,
    guideOverlap,
    dupTitles,
    dupFaqs,
    copy40Hits,
    synAlerts
  };
  fs.writeFileSync(path.join(REPORTS_DIR, 'task02-originality.json'), JSON.stringify(jsonOut, null, 2));

  // Markdown report
  fs.writeFileSync(
    path.join(REPORTS_DIR, 'task02-originality.md'),
    [
      `# TASK 02 — 10 篇原创试生产轻量局部检测报告（新 10% 门禁）`,
      ``,
      `- **生成时间：** ${jsonOut.generatedAt}`,
      `- **对照范围：** 已缓存 43 站历史语料库（${histPageCount} 页，未重跑视觉或全站扫描）+ 10 篇内部互重 + 6 篇基础指南对照`,
      `- **最新门禁阈值：** ≤ ${MAX_OVERLAP_PERCENT.toFixed(2)}%（跨站重合度）`,
      `- **综合判定：** **${status}**`,
      ``,
      `## 汇总指标`,
      `- **文章数量：** ${articles.length} 篇（覆盖 ${jsonOut.summary.distinctTypes} 种文章类型）`,
      `- **新增 FAQ：** ${jsonOut.summary.totalFaqs} 条（不足 50 汉字：${allShortFaqs.length} 条）`,
      `- **10 篇均值 Raw / Strict：** ${avgRaw}% / **${avgStrict}%**`,
      `- **单篇最高 Strict：** **${maxStrict}%**（超 10% 篇数：${over10.length}/10）`,
      `- **零容忍项：** 标题直重 ${dupTitles.length} / FAQ 直重 ${dupFaqs.length} / ≥40 字复制 ${copy40Hits.length} / 12-gram 告警 ${synAlerts.length}`,
      `- **内部互重峰值（10 篇两两）：** ${maxPairPct}%`,
      `- **与 6 篇基础指南最高重合：** ${maxGuideOverlapPct}%`,
      ``,
      `## 10 篇逐篇明细`,
      ``,
      `| 编号 | URL | 类型 | 正文汉字 | FAQ 最短汉字 | Raw % | Strict % | 12-gram % | 最高匹配站 | 状态 |`,
      `|---|---|---|---:|---:|---:|---:|---:|---|:---:|`,
      ...pageResults.map(
        (r) => `| ${r.id} | \`${r.url}\` | ${r.articleType} | ${r.bodyChars} | ${r.minFaqChars} | ${r.rawOverlapPercent}% | **${r.strictOverlapPercent}%** | ${r.synonym12GramPercent}% | ${r.topMatchSite} | ${r.pass10 ? 'PASS' : 'FAIL'} |`
      ),
      ``
    ].join('\n')
  );

  // Articles manifest CSV
  const csvHead = 'id,url,articleType,category,primaryKeyword,title,seoTitle,description,bodyChars,faqCount,minFaqChars,rawPct,strictPct,topMatchSite\n';
  const csvRows = pageResults.map((r) => {
    const src = articles.find((a) => a.id === r.id);
    return [r.id, r.url, r.articleType, r.category, src.primaryKeyword, r.title, r.seoTitle, r.description, r.bodyChars, r.faqCount, r.minFaqChars, r.rawOverlapPercent, r.strictOverlapPercent, r.topMatchSite]
      .map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',');
  }).join('\n');
  fs.writeFileSync(path.join(REPORTS_DIR, 'task02-articles-manifest.csv'), csvHead + csvRows + '\n');

  // 100 FAQs complete list MD
  const faqLines = [
    `# TASK 02 — 100 条新增 FAQ 完整清单`,
    ``,
    `- **总计：** ${jsonOut.summary.totalFaqs} 条（10 篇 × 10 条）`,
    `- **不足 50 汉字条数：** ${allShortFaqs.length}`,
    ``
  ];
  for (const art of articles) {
    faqLines.push(`## ${art.id} ${art.title}`);
    faqLines.push('');
    for (let i = 0; i < art.faqs.length; i++) {
      const f = art.faqs[i];
      faqLines.push(`${i + 1}. **${f.question}**（${countChineseChars(f.answer)} 汉字）`);
      faqLines.push(`   ${f.answer}`);
    }
    faqLines.push('');
  }
  fs.writeFileSync(path.join(REPORTS_DIR, 'task02-faqs.md'), faqLines.join('\n'));

  console.log(`[task02] status=${status}, articles=${articles.length}, faqs=${jsonOut.summary.totalFaqs}, avgRaw=${avgRaw}%, avgStrict=${avgStrict}%, maxStrict=${maxStrict}%, over10=${over10.length}, dupT=${dupTitles.length}, dupF=${dupFaqs.length}, copy40=${copy40Hits.length}, syn=${synAlerts.length}, maxPair=${maxPairPct}%, maxGuide=${maxGuideOverlapPct}%`);
  if (status !== 'PASS') process.exit(1);
}

main();
