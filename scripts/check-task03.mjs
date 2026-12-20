/**
 * TASK 03 第二批（ART-021 至 ART-040）验收脚本（新 10% 门禁）
 * - 复用只读 43 站 / 6,698 页历史语料对新增 20 篇做局部原创性检测
 * - 检查新增 20 篇两两互重、与第一批 ART-001..ART-020 互重、与 6 篇基础指南互重
 * - 检查新增 200 条 FAQ 零重复、零 <50 汉字
 * 输出：reports/task03-originality.{json,md}、reports/task03-articles-manifest.csv、reports/task03-faqs.md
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
const NGRAM_N = 8, COPY_CHUNK_LEN = 40, MAX_OVERLAP = 10.0;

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

const decode = (s) => String(s || '').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
const stripHtml = (h) => decode(String(h || '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const norm = (t) => String(t || '').toLowerCase().replace(/[^\u4e00-\u9fa5a-z0-9]/g, '');
const cjk = (s) => (String(s || '').match(/[\u4e00-\u9fa5]/g) || []).length;
const stripObj = (raw) => {
  let out = raw.replace(/https?:\/\/[^\s"'<>]+/gi, '').replace(/202\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])?/g, '').replace(/\d+(?:gb|tb|mb|元|月|年|天|次|ms|mbps|kbps)/gi, '');
  for (const term of OBJECTIVE_EXCLUSIONS) { const t = norm(term); if (t.length >= 2) out = out.split(t).join(''); }
  return out;
};
const synNorm = (s) => { let o = s; for (const [a, b] of SYNONYM_MAP) o = o.split(b).join(a); return o; };
const grams = (s, n = NGRAM_N) => { const g = new Set(); for (let i = 0; i <= s.length - n; i++) g.add(s.slice(i, i + n)); return g; };
const loadJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const bodyOf = (a) => [a.tldr, ...a.sections.flatMap((s) => [s.heading, s.answerFirst, ...(s.paragraphs || []), ...(s.bullets || [])])].join(' ');
const mainOf = (html) => { const m = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i); return stripHtml(m ? m[1] : html); };

function main() {
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const prevArts = ['trial-shard-1.json', 'trial-shard-2.json', 'b1-shard-3.json', 'b1-shard-4.json'].flatMap((f) => loadJson(path.join(ARTICLES_DIR, f)));
  const newArts = ['b2-shard-1.json', 'b2-shard-2.json', 'b2-shard-3.json', 'b2-shard-4.json'].flatMap((f) => loadJson(path.join(ARTICLES_DIR, f)));
  const guides = loadJson(GUIDES_PATH);

  const pages = newArts.map((art) => {
    const hp = path.join(DIST_DIR, 'articles', art.slug, 'index.html');
    const html = fs.existsSync(hp) ? fs.readFileSync(hp, 'utf8') : '';
    const text = html ? mainOf(html) : [art.title, bodyOf(art), ...art.faqs.flatMap((f) => [f.question, f.answer])].join(' ');
    const nr = norm(text), ns = stripObj(nr), ny = synNorm(ns), bt = bodyOf(art);
    const p40 = new Set(); for (let i = 0; i <= ns.length - COPY_CHUNK_LEN; i += 10) p40.add(ns.slice(i, i + COPY_CHUNK_LEN));
    return {
      art, url: `/articles/${art.slug}/`, tNorm: norm(art.title),
      faqs: art.faqs.map((f) => ({ id: f.id, q: f.question, qNorm: norm(f.question) })),
      bodyChars: cjk(bt), bodyGrams: grams(stripObj(norm(bt)), NGRAM_N),
      rawGrams: grams(nr, NGRAM_N), strictGrams: grams(ns, NGRAM_N), synGrams: grams(ny, 12),
      p40, rm: new Set(), sm: new Set(), ym: new Set(), siteHits: new Map(), snip: new Map()
    };
  });

  const ri = new Map(), si = new Map(), yi = new Map(), pi = new Map(), ti = new Map(), fi = new Map();
  const add = (m, k, v) => { let a = m.get(k); if (!a) { a = []; m.set(k, a); } a.push(v); };
  pages.forEach((p, idx) => {
    p.rawGrams.forEach((g) => add(ri, g, idx));
    p.strictGrams.forEach((g) => add(si, g, idx));
    p.synGrams.forEach((g) => add(yi, g, idx));
    p.p40.forEach((c) => add(pi, c, idx));
    if (p.tNorm.length >= 6) add(ti, p.tNorm, idx);
    p.faqs.forEach((f) => { if (f.qNorm.length >= 8) add(fi, f.qNorm, { idx, id: f.id, q: f.q }); });
  });

  const dupT = [], dupF = [], c40 = [];
  const sT = new Set(), sF = new Set(), sC = new Set();
  let sitesCnt = 0, pagesCnt = 0;

  function scan(sites) {
    for (const s of sites) {
      sitesCnt++; const sn = s.name || 'unknown';
      for (const hp of s.pages || []) {
        pagesCnt++;
        const tn = norm(hp.title || '');
        if (tn.length >= 6 && ti.has(tn)) for (const i of ti.get(tn)) { const k = `${pages[i].art.id}|${sn}|${tn}`; if (!sT.has(k)) { sT.add(k); dupT.push({ id: pages[i].art.id, site: sn, title: pages[i].art.title }); } }
        for (const hf of hp.faqs || []) { const qn = norm(hf.question || ''); if (qn.length >= 8 && fi.has(qn)) for (const h of fi.get(qn)) { const k = `${h.id}|${sn}|${qn}`; if (!sF.has(k)) { sF.add(k); dupF.push({ id: h.id, site: sn, question: h.q }); } } }
        const hr = norm(hp.mainText || ''); if (hr.length < NGRAM_N) continue;
        for (let i = 0; i <= hr.length - NGRAM_N; i++) { const hits = ri.get(hr.slice(i, i + NGRAM_N)); if (hits) for (const idx of hits) pages[idx].rm.add(hr.slice(i, i + NGRAM_N)); }
        const hs = stripObj(hr);
        for (let i = 0; i <= hs.length - NGRAM_N; i++) { const g = hs.slice(i, i + NGRAM_N); const hits = si.get(g); if (hits) for (const idx of hits) { const p = pages[idx]; p.sm.add(g); p.siteHits.set(sn, (p.siteHits.get(sn) || 0) + 1); if (!p.snip.has(sn)) p.snip.set(sn, g); } }
        for (let i = 0; i <= hs.length - COPY_CHUNK_LEN; i++) { const c = hs.slice(i, i + COPY_CHUNK_LEN); const hits = pi.get(c); if (hits) for (const idx of hits) { const k = `${pages[idx].art.id}|${sn}|${c}`; if (!sC.has(k) && c40.length < 50) { sC.add(k); c40.push({ id: pages[idx].art.id, site: sn, snippet: c }); } } }
        const hy = synNorm(hs);
        for (let i = 0; i <= hy.length - 12; i++) { const g = hy.slice(i, i + 12); const hits = yi.get(g); if (hits) for (const idx of hits) pages[idx].ym.add(g); }
      }
    }
  }
  let hc = loadJson(HIST_CORPUS_PATH); scan(hc.sites || []); hc = null;
  let dc = loadJson(DELTA_CORPUS_PATH); scan(dc.sites || []); dc = null;

  const synAlerts = [];
  const results = pages.map((p) => {
    const rawPct = Number(((p.rm.size / (p.rawGrams.size || 1)) * 100).toFixed(2));
    const strictPct = Number(((p.sm.size / (p.strictGrams.size || 1)) * 100).toFixed(2));
    const synPct = Number(((p.ym.size / (p.synGrams.size || 1)) * 100).toFixed(2));
    if (synPct > 3.0) synAlerts.push({ id: p.art.id, synPct });
    let topSite = '', topC = 0; for (const [k, v] of p.siteHits) if (v > topC) { topC = v; topSite = k; }
    return {
      id: p.art.id, slug: p.art.slug, url: p.url, articleType: p.art.articleType, category: p.art.category,
      primaryKeyword: p.art.primaryKeyword, title: p.art.title, seoTitle: p.art.seoTitle, description: p.art.description,
      bodyChars: p.bodyChars, faqCount: p.art.faqs.length, minFaqChars: Math.min(...p.art.faqs.map((f) => cjk(f.answer))),
      rawOverlapPercent: rawPct, strictOverlapPercent: strictPct, synonym12GramPercent: synPct,
      topMatchSite: topSite, sampleSnippet: p.snip.get(topSite) || '', pass10: strictPct <= MAX_OVERLAP
    };
  });

  let maxPair = 0;
  for (let i = 0; i < pages.length; i++) for (let j = i + 1; j < pages.length; j++) {
    let it = 0; for (const g of pages[i].bodyGrams) if (pages[j].bodyGrams.has(g)) it++;
    const pct = Number(((it / (Math.min(pages[i].bodyGrams.size, pages[j].bodyGrams.size) || 1)) * 100).toFixed(2));
    if (pct > maxPair) maxPair = pct;
  }
  let maxPrev = 0;
  const vsPrev = pages.map((p) => {
    let best = 0, bid = '';
    for (const pa of prevArts) {
      const pg = grams(stripObj(norm(bodyOf(pa))), NGRAM_N);
      let it = 0; for (const g of p.bodyGrams) if (pg.has(g)) it++;
      const pct = Number(((it / (Math.min(p.bodyGrams.size, pg.size) || 1)) * 100).toFixed(2));
      if (pct > best) { best = pct; bid = pa.id; }
    }
    if (best > maxPrev) maxPrev = best;
    return { id: p.art.id, bestPrevId: bid, pct: best };
  });
  let maxG = 0;
  for (const p of pages) for (const g of guides) {
    const gg = grams(stripObj(norm(g.sections.flatMap((s) => [s.heading, s.answerFirst, ...(s.paragraphs || []), ...(s.bullets || [])]).join(' '))), NGRAM_N);
    let it = 0; for (const gr of p.bodyGrams) if (gg.has(gr)) it++;
    const pct = Number(((it / (Math.min(p.bodyGrams.size, gg.size) || 1)) * 100).toFixed(2));
    if (pct > maxG) maxG = pct;
  }

  const allNewFaqs = newArts.flatMap((a) => a.faqs);
  const shortFaqs = allNewFaqs.filter((f) => cjk(f.answer) < 50);
  const priorQs = new Set([
    ...loadJson(path.join(ROOT, 'src/data/ssot/brand-faqs.json')),
    ...loadJson(path.join(ROOT, 'src/data/ssot/home-faqs.json')),
    ...loadJson(path.join(ROOT, 'src/data/ssot/faq-center.json')),
    ...guides.flatMap((g) => g.faqs),
    ...prevArts.flatMap((a) => a.faqs)
  ].map((f) => norm(f.question)));
  const faqDupes = [], seenNew = new Set();
  for (const f of allNewFaqs) { const qn = norm(f.question); if (priorQs.has(qn) || seenNew.has(qn)) faqDupes.push({ id: f.id, question: f.question }); seenNew.add(qn); }

  const avgRaw = Number((results.reduce((s, r) => s + r.rawOverlapPercent, 0) / results.length).toFixed(2));
  const avgStrict = Number((results.reduce((s, r) => s + r.strictOverlapPercent, 0) / results.length).toFixed(2));
  const maxStrict = Math.max(...results.map((r) => r.strictOverlapPercent));
  const over10 = results.filter((r) => r.strictOverlapPercent > MAX_OVERLAP);
  const status = (over10.length === 0 && maxPair <= 10 && maxPrev <= 10 && dupT.length === 0 && dupF.length === 0 && c40.length === 0 && synAlerts.length === 0 && shortFaqs.length === 0 && faqDupes.length === 0) ? 'PASS' : 'FAIL';

  const report = {
    generatedAt: new Date().toISOString(), thresholdPercent: MAX_OVERLAP, histSitesCompared: sitesCnt, histPagesCompared: pagesCnt, status,
    summary: { articlesCount: newArts.length, distinctTypes: new Set(newArts.map((a) => a.articleType)).size, totalNewFaqs: allNewFaqs.length, shortFaqsBelow50: shortFaqs.length, internalFaqDupes: faqDupes.length, avgRawPercent: avgRaw, avgStrictPercent: avgStrict, maxStrictPercent: maxStrict, over10Count: over10.length, duplicateTitles: dupT.length, duplicateFaqs: dupF.length, copyChunks40Char: c40.length, synonymSwapAlerts: synAlerts.length, maxNewPairwisePercent: maxPair, maxVsPrev20Percent: maxPrev, maxVsGuidesPercent: maxG },
    results, vsPrev, dupT, dupF, c40, synAlerts, faqDupes
  };
  fs.writeFileSync(path.join(REPORTS_DIR, 'task03-originality.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(REPORTS_DIR, 'task03-originality.md'), [
    `# TASK 03 — 第二批 20 篇（ART-021 至 ART-040）原创性与互重检测报告`, ``,
    `- **生成时间：** ${report.generatedAt}`,
    `- **对照范围：** 43 站历史语料（${pagesCnt} 页，局部检测）+ 20 篇两两互重 + 与前 20 篇互重 + 与 6 篇基础指南互重`,
    `- **阈值：** ≤ 10.00% | **综合判定：** **${status}**`, ``,
    `- **文章数量：** ${newArts.length} 篇（覆盖 ${report.summary.distinctTypes} 种文章类型）`,
    `- **新增 FAQ：** ${allNewFaqs.length} 条（<50 汉字：${shortFaqs.length}，站内重复：${faqDupes.length}）`,
    `- **均值 Raw / Strict：** ${avgRaw}% / **${avgStrict}%** | **单篇最高 Strict：** **${maxStrict}%**（>10%：${over10.length}/20）`,
    `- **两两互重峰值：** ${maxPair}% | **与前 20 篇峰值：** ${maxPrev}% | **与 6 篇指南峰值：** ${maxG}%`,
    `- **零容忍项：** 标题直重 ${dupT.length} / FAQ 直重 ${dupF.length} / ≥40 字复制 ${c40.length} / 12-gram 告警 ${synAlerts.length}`, ``,
    `| 编号 | URL | 类型 | 正文汉字 | FAQ 最短 | Raw % | Strict % | 与前20峰值 | 最高匹配站 | 状态 |`,
    `|---|---|---|---:|---:|---:|---:|---:|---|:---:|`,
    ...results.map((r, i) => `| ${r.id} | \`${r.url}\` | ${r.articleType} | ${r.bodyChars} | ${r.minFaqChars} | ${r.rawOverlapPercent}% | **${r.strictOverlapPercent}%** | ${vsPrev[i].pct}% | ${r.topMatchSite} | ${r.pass10 ? 'PASS' : 'FAIL'} |`),
    ``
  ].join('\n'));
  const csvHead = 'id,url,articleType,category,primaryKeyword,title,seoTitle,description,bodyChars,faqCount,minFaqChars,rawPct,strictPct,topMatchSite\n';
  fs.writeFileSync(path.join(REPORTS_DIR, 'task03-articles-manifest.csv'), csvHead + results.map((r) => [r.id, r.url, r.articleType, r.category, r.primaryKeyword, r.title, r.seoTitle, r.description, r.bodyChars, r.faqCount, r.minFaqChars, r.rawOverlapPercent, r.strictOverlapPercent, r.topMatchSite].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n') + '\n');
  const fq = [`# TASK 03 — ART-021 至 ART-040 新增 200 条 FAQ 完整清单`, ``, `- 总计：${allNewFaqs.length} 条 | <50 汉字：${shortFaqs.length} | 站内重复：${faqDupes.length}`, ``];
  for (const a of newArts) { fq.push(`## ${a.id} ${a.title}`, ``); a.faqs.forEach((f, idx) => fq.push(`${idx + 1}. **${f.question}**（${cjk(f.answer)} 汉字）`, `   ${f.answer}`)); fq.push(''); }
  fs.writeFileSync(path.join(REPORTS_DIR, 'task03-faqs.md'), fq.join('\n'));
  console.log(`[task03] status=${status}, arts=${newArts.length}, types=${report.summary.distinctTypes}, faqs=${allNewFaqs.length}, short=${shortFaqs.length}, faqDup=${faqDupes.length}, avgRaw=${avgRaw}%, avgStrict=${avgStrict}%, maxStrict=${maxStrict}%, over10=${over10.length}, pair=${maxPair}%, vsPrev=${maxPrev}%, vsG=${maxG}%, dupT=${dupT.length}, dupF=${dupF.length}, c40=${c40.length}, syn=${synAlerts.length}`);
  if (status !== 'PASS') process.exit(1);
}
main();
