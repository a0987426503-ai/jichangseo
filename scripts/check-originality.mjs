/**
 * 跨站原创性检测（41 站只读历史基线 + 2 站增量基线 = 43 站）
 * 算法：滑窗 n=8（规范化汉字/词字符流）精确匹配归因
 * 输出：
 *   reports/originality-baseline.json
 *   reports/originality-baseline.md
 *   reports/originality-pages.csv
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');
const REPORTS_DIR = path.join(ROOT, 'reports');
const HIST_CORPUS_PATH = 'd:\\公司赞助\\tizipaihang2027.click\\qa\\baseline\\historical-corpus.json';
const DELTA_CORPUS_PATH = path.join(ROOT, 'qa', 'baseline', 'delta-2sites-corpus.json');
const NGRAM_N = 8;
const COPY_CHUNK_LEN = 40;
const MAX_OVERLAP_PERCENT = 5.0;

fs.mkdirSync(REPORTS_DIR, { recursive: true });

// 最小客观事实排除白名单（严格仅限不可变专有名词、固定协议/客户端名、标准披露句）
const OBJECTIVE_EXCLUSIONS = [
  // 20 品牌名与固定 slug（客观实体）
  '环球梯', '大佬云', '云界线', '榴莲云', '闪电鼠', '神行加速', '闪跃', '极连云',
  '光速云', '光年梯', '梯子云', '可信云', '浪网', '暮光加速', '快狸', '边缘节点',
  '飞v', '速界', '隐形人', '灵动云',
  'huanqiuti', 'dalaoyun', 'yunjiexian', 'liulianyun', 'shandianshu',
  'shenxingjiasu', 'shanyue', 'jilianyun', 'guangsuyun', 'guangnianti', 'tiziyun',
  'kexinyun', 'langwang', 'muguangjiasu', 'kuaili', 'bianyuanjiedian', 'feiv',
  'sujie', 'yinxingren', 'lingdongyun',
  // 20 个固定邀请码（原始参数）
  'j5vbuvw0', 'iz1glcva', '6y9vsmcc', 'mszp3u7g', 'idckeukn', '6tq7zhuc', 'bxtk7wdp',
  'jwcmovqo', 'e0h6nk90', 'bb9oefva', 'sp0uivhb', 'sfkkfeys', 'ex0ew9fh', 'jseqkyiv',
  'e0camk7f', 'mlll6h6f', 'gpjpgynb', 'kcoensxg', 'eongb3g7', 'rpgcuodh',
  // 14 个归档优惠码（原始参数）
  'hq66', 'dly88', 'yjx888', 'll88', 'sds88', 'sx0077', 'shanyue', 'jly888',
  'amm', 'gnt80', 'kxy80', 'kl888', 'xk808', 'sujie888',
  // 通用协议、操作系统与客户端名（客观技术标识）
  'clashvergerev', 'clashverge', 'mihomo', 'singbox', 'shadowrocket', 'v2rayn',
  'v2rayng', 'stash', 'surge', 'quantumultx', 'hiddify', 'flclash', 'nekoray',
  'openclash', 'clashmeta', 'clashmi', 'karing',
  'vless', 'trojan', 'vmess', 'shadowsocks', 'hysteria2', 'reality', 'iepl', 'iplc', 'bgp',
  'bordergatewayprotocol', 'internationalethernetprivateleasedline', 'quicudp',
  'windows', 'macos', 'linux', 'android', 'ipados', 'ios', 'applesilicon',
  // 母版强制原文披露句与联系方式标识（最小必要范围）
  '含推广链接通过链接注册可能为本站带来佣金',
  'nofollowsponsorednoopenernoreferrer', '2027jichangseopro', 'swbl1100',
  'telegram', 'tgme', 'https', 'http'
];

// 常见机械换词归一化表（用于告警检测）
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
  return String(text || '')
    .toLowerCase()
    .replace(/[^\u4e00-\u9fa5a-z0-9]/g, '');
}

function stripObjectiveFacts(rawNorm) {
  let out = rawNorm;
  // 去除 URL 片段与标准日期戳
  out = out.replace(/https?:\/\/[^\s"'<>]+/gi, '');
  out = out.replace(/202\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])?/g, '');
  // 去除标准价格/流量数字表达（如 19元、110gb、0115元、202612）
  out = out.replace(/\d+(?:gb|tb|mb|元|月|年|天|次|ms|mbps|kbps)/gi, '');
  for (const term of OBJECTIVE_EXCLUSIONS) {
    const t = normalizeText(term);
    if (t.length >= 2) {
      out = out.split(t).join('');
    }
  }
  return out;
}

function normalizeSynonyms(norm) {
  let out = norm;
  for (const [a, b] of SYNONYM_MAP) {
    out = out.split(b).join(a);
  }
  return out;
}

function extractNgrams(norm, n = NGRAM_N) {
  const grams = new Set();
  if (norm.length < n) return grams;
  for (let i = 0; i <= norm.length - n; i++) {
    grams.add(norm.slice(i, i + n));
  }
  return grams;
}

function collectHtmlFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectHtmlFiles(full, out);
    else if (entry.isFile() && entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

function fileToUrl(filePath) {
  const rel = path.relative(DIST_DIR, filePath).replace(/\\/g, '/');
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) return '/' + rel.slice(0, -'index.html'.length);
  return '/' + rel;
}

function extractFaqs(html) {
  const faqs = [];
  const re = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    try {
      const parsed = JSON.parse(m[1]);
      const stack = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (stack.length) {
        const node = stack.pop();
        if (!node || typeof node !== 'object') continue;
        if (Array.isArray(node['@graph'])) stack.push(...node['@graph']);
        const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
        if (types.includes('FAQPage') && Array.isArray(node.mainEntity)) {
          for (const item of node.mainEntity) {
            const q = stripHtmlText(item?.name || '');
            if (q) faqs.push(q);
          }
        }
      }
    } catch {
      // ignore
    }
  }
  return faqs;
}

function parseCurrentPages() {
  const files = collectHtmlFiles(DIST_DIR).sort();
  const pages = [];
  for (const f of files) {
    const url = fileToUrl(f);
    if (url === '/404.html' || url === '/search/' || url.startsWith('/search/')) continue;
    const html = fs.readFileSync(f, 'utf8');
    const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? stripHtmlText(titleMatch[1]) : '';
    const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
    const mainText = stripHtmlText(mainMatch ? mainMatch[1] : html);
    const normRaw = normalizeText(mainText);
    const normStrict = stripObjectiveFacts(normRaw);
    const normSyn = normalizeSynonyms(normStrict);
    const rawGrams = extractNgrams(normRaw, NGRAM_N);
    const strictGrams = extractNgrams(normStrict, NGRAM_N);
    const synGrams = extractNgrams(normSyn, 12);
    const para40 = new Set();
    if (normStrict.length >= COPY_CHUNK_LEN) {
      for (let i = 0; i <= normStrict.length - COPY_CHUNK_LEN; i += 10) {
        para40.add(normStrict.slice(i, i + COPY_CHUNK_LEN));
      }
    }
    const faqs = extractFaqs(html);
    pages.push({
      url,
      title,
      titleNorm: normalizeText(title),
      faqs: faqs.map((q) => ({ q, qNorm: normalizeText(q) })),
      charCount: normRaw.length,
      rawGrams,
      strictGrams,
      synGrams,
      para40,
      rawMatched: new Set(),
      strictMatched: new Set(),
      synMatched: new Set(),
      siteStrictHits: new Map(),
      sampleSnippet: new Map()
    });
  }
  return pages;
}

function writeBlockedReport(reason) {
  const report = {
    generatedAt: new Date().toISOString(),
    status: 'BLOCKED',
    reason,
    expectedSites: 43
  };
  fs.writeFileSync(path.join(REPORTS_DIR, 'originality-baseline.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(
    path.join(REPORTS_DIR, 'originality-baseline.md'),
    `# 原创性基线检测报告\n\n**状态：BLOCKED**\n\n原因：${reason}\n`
  );
  console.error(`[originality] BLOCKED: ${reason}`);
  process.exit(1);
}

function main() {
  if (!fs.existsSync(DIST_DIR)) writeBlockedReport('dist/ 目录尚未构建，无法执行原创性检测');
  if (!fs.existsSync(HIST_CORPUS_PATH)) writeBlockedReport(`缺失 41 站只读历史语料：${HIST_CORPUS_PATH}`);
  if (!fs.existsSync(DELTA_CORPUS_PATH)) writeBlockedReport(`缺失 2 站增量语料：${DELTA_CORPUS_PATH}（请先运行 node scripts/build-delta-baseline.mjs）`);

  const currentPages = parseCurrentPages();
  console.log(`[originality] current indexable pages: ${currentPages.length}`);

  // Build inverted indexes from CURRENT site (tiny memory footprint!)
  const rawIdx = new Map();
  const strictIdx = new Map();
  const synIdx = new Map();
  const paraIdx = new Map();
  const titleIdx = new Map();
  const faqIdx = new Map();

  currentPages.forEach((p, idx) => {
    for (const g of p.rawGrams) {
      let arr = rawIdx.get(g);
      if (!arr) { arr = []; rawIdx.set(g, arr); }
      arr.push(idx);
    }
    for (const g of p.strictGrams) {
      let arr = strictIdx.get(g);
      if (!arr) { arr = []; strictIdx.set(g, arr); }
      arr.push(idx);
    }
    for (const g of p.synGrams) {
      let arr = synIdx.get(g);
      if (!arr) { arr = []; synIdx.set(g, arr); }
      arr.push(idx);
    }
    for (const c of p.para40) {
      let arr = paraIdx.get(c);
      if (!arr) { arr = []; paraIdx.set(c, arr); }
      arr.push(idx);
    }
    if (p.titleNorm.length >= 6) {
      let arr = titleIdx.get(p.titleNorm);
      if (!arr) { arr = []; titleIdx.set(p.titleNorm, arr); }
      arr.push(idx);
    }
    for (const f of p.faqs) {
      if (f.qNorm.length >= 8) {
        let arr = faqIdx.get(f.qNorm);
        if (!arr) { arr = []; faqIdx.set(f.qNorm, arr); }
        arr.push({ pageIdx: idx, question: f.q });
      }
    }
  });

  const duplicateTitles = [];
  const duplicateFaqs = [];
  const copyChunks = [];
  const seenCopy = new Set();
  const seenTitle = new Set();
  const seenFaq = new Set();

  let totalSitesScanned = 0;
  let totalHistPagesScanned = 0;

  function scanSites(sites) {
    for (const site of sites) {
      totalSitesScanned++;
      const siteName = site.name || 'unknown';
      const pages = site.pages || [];
      for (const hp of pages) {
        totalHistPagesScanned++;
        // 1. Title check
        const tNorm = normalizeText(hp.title || '');
        if (tNorm.length >= 6 && titleIdx.has(tNorm)) {
          for (const pIdx of titleIdx.get(tNorm)) {
            const key = `${currentPages[pIdx].url}|||${siteName}|||${tNorm}`;
            if (!seenTitle.has(key)) {
              seenTitle.add(key);
              duplicateTitles.push({
                currentUrl: currentPages[pIdx].url,
                title: currentPages[pIdx].title,
                historicalSite: siteName,
                historicalUrl: hp.url
              });
            }
          }
        }
        // 2. FAQ check
        for (const hf of hp.faqs || []) {
          const qNorm = normalizeText(hf.question || '');
          if (qNorm.length >= 8 && faqIdx.has(qNorm)) {
            for (const hit of faqIdx.get(qNorm)) {
              const key = `${currentPages[hit.pageIdx].url}|||${siteName}|||${qNorm}`;
              if (!seenFaq.has(key)) {
                seenFaq.add(key);
                duplicateFaqs.push({
                  currentUrl: currentPages[hit.pageIdx].url,
                  question: hit.question,
                  historicalSite: siteName,
                  historicalUrl: hp.url
                });
              }
            }
          }
        }
        // 3. Body n-gram + 40-char chunk checks
        const hRaw = normalizeText(hp.mainText || '');
        if (hRaw.length < NGRAM_N) continue;
        for (let i = 0; i <= hRaw.length - NGRAM_N; i++) {
          const g = hRaw.slice(i, i + NGRAM_N);
          const rHits = rawIdx.get(g);
          if (rHits) {
            for (const pIdx of rHits) currentPages[pIdx].rawMatched.add(g);
          }
        }
        const hStrict = stripObjectiveFacts(hRaw);
        if (hStrict.length >= NGRAM_N) {
          for (let i = 0; i <= hStrict.length - NGRAM_N; i++) {
            const g = hStrict.slice(i, i + NGRAM_N);
            const sHits = strictIdx.get(g);
            if (sHits) {
              for (const pIdx of sHits) {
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
            const pHits = paraIdx.get(c);
            if (pHits) {
              for (const pIdx of pHits) {
                const key = `${currentPages[pIdx].url}|||${siteName}|||${c}`;
                if (!seenCopy.has(key) && copyChunks.length < 100) {
                  seenCopy.add(key);
                  copyChunks.push({
                    currentUrl: currentPages[pIdx].url,
                    historicalSite: siteName,
                    historicalUrl: hp.url,
                    snippet: c
                  });
                }
              }
            }
          }
        }
        const hSyn = normalizeSynonyms(hStrict);
        if (hSyn.length >= 12) {
          for (let i = 0; i <= hSyn.length - 12; i++) {
            const g = hSyn.slice(i, i + 12);
            const syHits = synIdx.get(g);
            if (syHits) {
              for (const pIdx of syHits) currentPages[pIdx].synMatched.add(g);
            }
          }
        }
      }
    }
  }

  console.log('[originality] scanning 41-site read-only historical corpus...');
  let histCorpus = JSON.parse(fs.readFileSync(HIST_CORPUS_PATH, 'utf8'));
  scanSites(histCorpus.sites || []);
  histCorpus = null;

  console.log('[originality] scanning 2-site delta corpus...');
  let deltaCorpus = JSON.parse(fs.readFileSync(DELTA_CORPUS_PATH, 'utf8'));
  scanSites(deltaCorpus.sites || []);
  deltaCorpus = null;

  // Summarize per-page and site-wide metrics
  let totalRawGrams = 0;
  let totalRawMatched = 0;
  let totalStrictGrams = 0;
  let totalStrictMatched = 0;
  let maxPageStrict = { url: '', percent: 0, topSite: '' };
  let maxPageRaw = { url: '', percent: 0 };
  const synonymAlerts = [];

  const pageReports = currentPages.map((p) => {
    const rawDenom = p.rawGrams.size || 1;
    const strictDenom = p.strictGrams.size || 1;
    const rawPct = Number(((p.rawMatched.size / rawDenom) * 100).toFixed(2));
    const strictPct = Number(((p.strictMatched.size / strictDenom) * 100).toFixed(2));
    const synPct = p.synGrams.size ? Number(((p.synMatched.size / p.synGrams.size) * 100).toFixed(2)) : 0;

    totalRawGrams += p.rawGrams.size;
    totalRawMatched += p.rawMatched.size;
    totalStrictGrams += p.strictGrams.size;
    totalStrictMatched += p.strictMatched.size;

    let topSite = '';
    let topSiteHits = 0;
    for (const [s, cnt] of p.siteStrictHits.entries()) {
      if (cnt > topSiteHits) { topSite = s; topSiteHits = cnt; }
    }
    const sampleSnippet = topSite ? p.sampleSnippet.get(topSite) || '' : '';

    if (strictPct > maxPageStrict.percent) {
      maxPageStrict = { url: p.url, percent: strictPct, topSite };
    }
    if (rawPct > maxPageRaw.percent) {
      maxPageRaw = { url: p.url, percent: rawPct };
    }
    if (synPct > 3.0) {
      synonymAlerts.push({ url: p.url, synonym12GramPercent: synPct, topSite });
    }

    return {
      url: p.url,
      charCount: p.charCount,
      rawGrams: p.rawGrams.size,
      rawMatched: p.rawMatched.size,
      rawOverlapPercent: rawPct,
      strictGrams: p.strictGrams.size,
      strictMatched: p.strictMatched.size,
      strictOverlapPercent: strictPct,
      synonym12GramPercent: synPct,
      topMatchSite: topSite,
      sampleSnippet
    };
  });

  const overallRawPct = totalRawGrams ? Number(((totalRawMatched / totalRawGrams) * 100).toFixed(2)) : 0;
  const overallStrictPct = totalStrictGrams ? Number(((totalStrictMatched / totalStrictGrams) * 100).toFixed(2)) : 0;

  const zeroTolerancePassed =
    duplicateTitles.length === 0 &&
    duplicateFaqs.length === 0 &&
    copyChunks.length === 0 &&
    synonymAlerts.length === 0;
  const thresholdPassed = overallStrictPct <= MAX_OVERLAP_PERCENT && maxPageStrict.percent <= MAX_OVERLAP_PERCENT;
  const status = totalSitesScanned >= 43 && zeroTolerancePassed && thresholdPassed ? 'PASS' : 'FAIL';

  const report = {
    generatedAt: new Date().toISOString(),
    status,
    algorithm: {
      windowType: 'character-ngram-sliding-window',
      ngramSize: NGRAM_N,
      copyChunkLength: COPY_CHUNK_LEN,
      synonymNgramSize: 12,
      formula: 'overlapPercent = (matchedUniqueCurrentNgrams / totalUniqueCurrentNgrams) * 100',
      corpusScope: `${totalSitesScanned} 站 / ${totalHistPagesScanned} 历史页面（41 站只读基线 + 2 站增量）`,
      thresholdMaxPercent: MAX_OVERLAP_PERCENT,
      objectiveExclusionList: OBJECTIVE_EXCLUSIONS
    },
    summary: {
      totalHistoricalSites: totalSitesScanned,
      totalHistoricalPages: totalHistPagesScanned,
      totalCurrentPages: currentPages.length,
      overallRawOverlapPercent: overallRawPct,
      overallStrictOverlapPercent: overallStrictPct,
      maxPageRawOverlap: maxPageRaw,
      maxPageStrictOverlap: maxPageStrict,
      zeroTolerance: {
        duplicateTitlesCount: duplicateTitles.length,
        duplicateFaqsCount: duplicateFaqs.length,
        copyChunks40CharCount: copyChunks.length,
        synonymSwapAlertsCount: synonymAlerts.length
      }
    },
    zeroToleranceDetails: {
      duplicateTitles: duplicateTitles.slice(0, 50),
      duplicateFaqs: duplicateFaqs.slice(0, 50),
      copyChunks: copyChunks.slice(0, 50),
      synonymAlerts: synonymAlerts.slice(0, 50)
    },
    pages: pageReports.sort((a, b) => b.strictOverlapPercent - a.strictOverlapPercent)
  };

  fs.writeFileSync(path.join(REPORTS_DIR, 'originality-baseline.json'), JSON.stringify(report, null, 2));

  // CSV
  const csvHeader = 'url,charCount,rawOverlapPercent,strictOverlapPercent,synonym12GramPercent,topMatchSite,sampleSnippet\n';
  const csvRows = report.pages.map((p) =>
    [p.url, p.charCount, p.rawOverlapPercent, p.strictOverlapPercent, p.synonym12GramPercent, p.topMatchSite, p.sampleSnippet]
      .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
      .join(',')
  );
  fs.writeFileSync(path.join(REPORTS_DIR, 'originality-pages.csv'), csvHeader + csvRows.join('\n') + '\n');

  // Markdown
  const md = [
    `# 跨站原创性基线检测报告（43 站全量对照）`,
    ``,
    `- **生成时间：** ${report.generatedAt}`,
    `- **最终状态：** **${status}**`,
    `- **语料覆盖：** ${totalSitesScanned} 站 / ${totalHistPagesScanned} 历史页面（41 站只读基线 + 2 站增量）`,
    `- **当前站可索引页：** ${currentPages.length}`,
    `- **算法公式：** \`(当前页命中唯一 8-gram 数 / 当前页总唯一 8-gram 数) × 100%\``,
    `- **门禁阈值：** Strict ≤ ${MAX_OVERLAP_PERCENT}%，且零容忍重复项 = 0`,
    ``,
    `## 核心结果汇总`,
    ``,
    `| 指标 | 数值 |`,
    `|---|---:|`,
    `| 全站 Raw 未排除重合率 | ${overallRawPct}% |`,
    `| 全站 Strict 最小事实排除重合率 | ${overallStrictPct}% |`,
    `| 单页最高 Raw | ${maxPageRaw.percent}% (\`${maxPageRaw.url}\`) |`,
    `| 单页最高 Strict | ${maxPageStrict.percent}% (\`${maxPageStrict.url}\`, 最高相似站: ${maxPageStrict.topSite || '无'}) |`,
    `| 标题直重 | ${duplicateTitles.length} |`,
    `| FAQ 题干直重 | ${duplicateFaqs.length} |`,
    `| 连续 ≥40 字整段复制 | ${copyChunks.length} |`,
    `| 机械换词告警 (12-gram > 3%) | ${synonymAlerts.length} |`,
    ``,
    `## 重合率 Top 10 页面`,
    ``,
    `| URL | Raw % | Strict % | 最高相似历史站 | 示例片段 |`,
    `|---|---:|---:|---|---|`,
    ...report.pages.slice(0, 10).map((p) => `| \`${p.url}\` | ${p.rawOverlapPercent}% | ${p.strictOverlapPercent}% | ${p.topMatchSite || '-'} | ${p.sampleSnippet || '-'} |`),
    ``,
    `> 注：最小客观事实排除白名单仅包含 20 个固定品牌名、通用协议/客户端名、标准数字套餐表达与固定法律/联系方式词条，严禁大范围排除正文。`,
    ``
  ].join('\n');
  fs.writeFileSync(path.join(REPORTS_DIR, 'originality-baseline.md'), md);

  console.log(`[originality] DONE. status=${status}, raw=${overallRawPct}%, strict=${overallStrictPct}%, maxStrict=${maxPageStrict.percent}% (${maxPageStrict.url})`);
  if (status !== 'PASS') process.exit(1);
}

main();
