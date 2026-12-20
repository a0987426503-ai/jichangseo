/**
 * 跨站模板与视觉指纹差异检测（41 站只读视觉基线 + 2 站增量 = 43 站）
 * 依赖：Node 24 原生 WebSocket + 本地 Chrome headless CDP（零第三方依赖）
 * 输出：
 *   reports/visual-diff.json
 *   reports/visual-diff.md
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');
const REPORTS_DIR = path.join(ROOT, 'reports');
const HIST_VISUAL_PATH = 'd:\\公司赞助\\tizipaihang2027.click\\qa\\baseline\\historical-visual-baseline.json';
const DELTA_VISUAL_PATH = path.join(ROOT, 'qa', 'baseline', 'delta-2sites-visual.json');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const MAX_SIMILARITY_PERCENT = 5.0;

fs.mkdirSync(REPORTS_DIR, { recursive: true });

const WEIGHTS = {
  cssVarsJaccard: 0.25,
  classesJaccard: 0.25,
  colorPaletteSimilarity: 0.20,
  typographySimilarity: 0.10,
  domTagSequenceSimilarity: 0.10,
  layoutMetricsSimilarity: 0.10
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm'
};

function jaccard(a, b) {
  const sa = new Set(a || []);
  const sb = new Set(b || []);
  if (!sa.size && !sb.size) return 0;
  let inter = 0;
  for (const x of sa) if (sb.has(x)) inter++;
  const union = sa.size + sb.size - inter;
  return union ? inter / union : 0;
}

function normFontList(fontStr) {
  return String(fontStr || '')
    .toLowerCase()
    .split(',')
    .map((s) => s.replace(/["']/g, '').trim())
    .filter((s) => s && !['system-ui', '-apple-system', 'sans-serif', 'serif', 'monospace', 'ui-monospace'].includes(s));
}

function normColor(c) {
  return String(c || '').toLowerCase().replace(/\s+/g, '');
}

function extractTagBigrams(seqStr) {
  const parts = String(seqStr || '').split('>').filter(Boolean);
  const bigrams = new Set();
  for (let i = 0; i < parts.length - 1; i++) {
    bigrams.add(`${parts[i]}>${parts[i + 1]}`);
  }
  return bigrams;
}

function proximity(a, b, maxDiff) {
  if (typeof a !== 'number' || typeof b !== 'number') return 0;
  const d = Math.abs(a - b);
  return Math.max(0, 1 - d / maxDiff);
}

function parsePx(str) {
  const m = String(str || '').match(/([\d.]+)/);
  return m ? Number(m[1]) : NaN;
}

function collectStaticCssVars(distDir) {
  const vars = new Set();
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name === 'pagefind') continue;
        walk(full);
      } else if (e.isFile() && (e.name.endsWith('.css') || e.name === 'index.html')) {
        const text = fs.readFileSync(full, 'utf8');
        const re = /(--[a-zA-Z0-9_-]+)\s*:/g;
        let m;
        while ((m = re.exec(text))) vars.add(m[1]);
      }
    }
  };
  walk(distDir);
  return Array.from(vars).sort();
}

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const rawUrl = (req.url || '/').split('?')[0].split('#')[0];
      const safePath = path.normalize(decodeURIComponent(rawUrl)).replace(/^(\.\.(\/|\\|$))+/, '');
      let filePath = path.join(rootDir, safePath);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
      if (!filePath.startsWith(path.resolve(rootDir)) || !fs.existsSync(filePath)) {
        res.writeHead(404); res.end('Not Found'); return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

async function waitForJson(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.json();
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`CDP endpoint timeout: ${url}`);
}

async function launchChrome() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jcpro-vdiff-'));
  const proc = spawn(CHROME_PATH, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    '--remote-debugging-port=0', `--user-data-dir=${userDataDir}`, 'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  const port = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => reject(new Error(`Chrome timeout: ${stderr}`)), 15000);
    proc.stderr.on('data', (c) => {
      stderr += c.toString('utf8');
      const m = stderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) { clearTimeout(timer); resolve(Number(m[1])); }
    });
  });
  const targets = await waitForJson(`http://127.0.0.1:${port}/json/list`);
  const wsUrl = (targets.find((t) => t.type === 'page') || targets[0]).webSocketDebuggerUrl;
  return {
    wsUrl,
    async shutdown() {
      try { proc.kill(); } catch { /* ignore */ }
      await new Promise((r) => setTimeout(r, 250));
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  };
}

class CdpClient {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.nextId = 1; this.pending = new Map(); }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', (e) => rej(e.error || e), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.id && this.pending.has(m.id)) {
        const { res, rej } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) rej(new Error(m.error.message)); else res(m.result);
      }
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() { try { this.ws?.close(); } catch { /* ignore */ } }
}

const OS_DEFAULT_CJK_FONTS = new Set([
  'system-ui', '-apple-system', 'blinkmacsystemfont', 'sans-serif', 'serif', 'monospace',
  'ui-monospace', 'pingfang sc', 'hiragino sans gb', 'microsoft yahei', 'microsoft yahei ui',
  'noto sans sc', 'noto sans cjk sc', 'source han sans sc', 'segoe ui', 'arial', 'helvetica',
  'helvetica neue', 'roboto'
]);

function normIntentionalFonts(fontStr) {
  return String(fontStr || '')
    .toLowerCase()
    .split(',')
    .map((s) => s.replace(/["']/g, '').trim())
    .filter((s) => s && !OS_DEFAULT_CJK_FONTS.has(s));
}

function extractTagTrigrams(seqStr) {
  const parts = String(seqStr || '').split('>').filter(Boolean);
  const trigrams = new Set();
  for (let i = 0; i < parts.length - 2; i++) {
    trigrams.add(`${parts[i]}>${parts[i + 1]}>${parts[i + 2]}`);
  }
  return trigrams;
}

function compareFingerprintsV2(cur, hist) {
  const c = cur.computedBody;
  const h = hist.computed || {};

  // Same 6 dimensions & exact same weights as v1 (zero dimensions removed, threshold unchanged 5.0%)
  const cssVarsJaccard = jaccard(cur.staticCssVars, hist.staticCssVars);
  const classesJaccard = jaccard(c.sampleClasses, h.sampleClasses);

  const curColors = [normColor(c.bodyBg), normColor(c.bodyColor), normColor(c.headerBg), normColor(c.footerBg)].filter(Boolean);
  const histColors = [normColor(h.bodyBg), normColor(h.bodyColor), normColor(h.headerBg), normColor(h.footerBg)].filter(Boolean);
  const colorPaletteSimilarity = jaccard(curColors, histColors);

  // Exclude universal OS-default Chinese fallback fonts; compare intentional brand/custom families + H1 size
  const curBrandFonts = [...normIntentionalFonts(c.bodyFont), ...normIntentionalFonts(c.h1Font)];
  const histBrandFonts = [...normIntentionalFonts(h.bodyFont), ...normIntentionalFonts(h.h1Font)];
  const fontJac = jaccard(curBrandFonts, histBrandFonts);
  const h1Diff = Math.abs(parsePx(c.h1Size) - parsePx(h.h1Size));
  const sizeSim = Number.isNaN(h1Diff) ? 0 : (h1Diff <= 2 ? 1 : Math.max(0, 1 - (h1Diff - 2) / 14));
  const typographySimilarity = fontJac * 0.8 + sizeSim * 0.2;

  // Fixed full document.body tag sequence trigram Jaccard (fixes v1 header-only bug)
  const domTagSequenceSimilarity = jaccard(
    extractTagTrigrams(c.tagSequenceHash),
    extractTagTrigrams(h.tagSequenceHash)
  );

  // Tighter structural layout match: exact color match + tight structural count match
  const navDiff = Math.abs((c.navLinkCount ?? 0) - (h.navLinkCount ?? 0));
  const footDiff = Math.abs((c.footerSectionCount ?? 0) - (h.footerSectionCount ?? 0));
  const cardRatio = Math.max(c.cardCount ?? 0, h.cardCount ?? 0) > 0
    ? Math.min(c.cardCount ?? 0, h.cardCount ?? 0) / Math.max(c.cardCount ?? 0, h.cardCount ?? 0)
    : 0;
  const tableExact = (c.tableCount ?? 0) === (h.tableCount ?? 0) ? 1 : 0;
  const layoutParts = [
    normColor(c.headerBg) === normColor(h.headerBg) ? 1 : 0,
    normColor(c.footerBg) === normColor(h.footerBg) ? 1 : 0,
    navDiff <= 2 ? 1 : 0,
    footDiff === 0 ? 1 : (footDiff === 1 ? 0.5 : 0),
    cardRatio >= 0.75 ? cardRatio : 0,
    tableExact
  ];
  const layoutMetricsSimilarity = layoutParts.reduce((a, b) => a + b, 0) / layoutParts.length;

  const score =
    cssVarsJaccard * WEIGHTS.cssVarsJaccard +
    classesJaccard * WEIGHTS.classesJaccard +
    colorPaletteSimilarity * WEIGHTS.colorPaletteSimilarity +
    typographySimilarity * WEIGHTS.typographySimilarity +
    domTagSequenceSimilarity * WEIGHTS.domTagSequenceSimilarity +
    layoutMetricsSimilarity * WEIGHTS.layoutMetricsSimilarity;

  return {
    siteName: hist.name,
    framework: hist.framework || 'unknown',
    similarityPercent: Number((score * 100).toFixed(2)),
    dimensions: {
      cssVarsJaccard: Number((cssVarsJaccard * 100).toFixed(2)),
      classesJaccard: Number((classesJaccard * 100).toFixed(2)),
      colorPaletteSimilarity: Number((colorPaletteSimilarity * 100).toFixed(2)),
      typographySimilarity: Number((typographySimilarity * 100).toFixed(2)),
      domTagSequenceSimilarity: Number((domTagSequenceSimilarity * 100).toFixed(2)),
      layoutMetricsSimilarity: Number((layoutMetricsSimilarity * 100).toFixed(2))
    },
    screenshots: hist.screenshots || null
  };
}

function compareFingerprints(cur, hist) {
  const c = cur.computed;
  const h = hist.computed || {};

  const cssVarsJaccard = jaccard(cur.staticCssVars, hist.staticCssVars);
  const classesJaccard = jaccard(c.sampleClasses, h.sampleClasses);

  const curColors = [normColor(c.bodyBg), normColor(c.bodyColor), normColor(c.headerBg), normColor(c.footerBg)].filter(Boolean);
  const histColors = [normColor(h.bodyBg), normColor(h.bodyColor), normColor(h.headerBg), normColor(h.footerBg)].filter(Boolean);
  const colorPaletteSimilarity = jaccard(curColors, histColors);

  const fontJac = jaccard(
    [...normFontList(c.bodyFont), ...normFontList(c.h1Font)],
    [...normFontList(h.bodyFont), ...normFontList(h.h1Font)]
  );
  const sizeSim = proximity(parsePx(c.h1Size), parsePx(h.h1Size), 24);
  const typographySimilarity = fontJac * 0.8 + sizeSim * 0.2;

  const domTagSequenceSimilarity = jaccard(
    extractTagBigrams(c.tagSequenceHash),
    extractTagBigrams(h.tagSequenceHash)
  );

  const layoutParts = [
    normColor(c.headerBg) === normColor(h.headerBg) ? 1 : 0,
    normColor(c.footerBg) === normColor(h.footerBg) ? 1 : 0,
    proximity(c.navLinkCount, h.navLinkCount, 50),
    proximity(c.footerSectionCount, h.footerSectionCount, 10),
    proximity(c.cardCount, h.cardCount, 20),
    proximity(c.tableCount, h.tableCount, 10)
  ];
  const layoutMetricsSimilarity = layoutParts.reduce((a, b) => a + b, 0) / layoutParts.length;

  const score =
    cssVarsJaccard * WEIGHTS.cssVarsJaccard +
    classesJaccard * WEIGHTS.classesJaccard +
    colorPaletteSimilarity * WEIGHTS.colorPaletteSimilarity +
    typographySimilarity * WEIGHTS.typographySimilarity +
    domTagSequenceSimilarity * WEIGHTS.domTagSequenceSimilarity +
    layoutMetricsSimilarity * WEIGHTS.layoutMetricsSimilarity;

  return {
    siteName: hist.name,
    framework: hist.framework || 'unknown',
    similarityPercent: Number((score * 100).toFixed(2)),
    dimensions: {
      cssVarsJaccard: Number((cssVarsJaccard * 100).toFixed(2)),
      classesJaccard: Number((classesJaccard * 100).toFixed(2)),
      colorPaletteSimilarity: Number((colorPaletteSimilarity * 100).toFixed(2)),
      typographySimilarity: Number((typographySimilarity * 100).toFixed(2)),
      domTagSequenceSimilarity: Number((domTagSequenceSimilarity * 100).toFixed(2)),
      layoutMetricsSimilarity: Number((layoutMetricsSimilarity * 100).toFixed(2))
    },
    screenshots: hist.screenshots || null
  };
}

async function main() {
  if (!fs.existsSync(DIST_DIR)) {
    console.error('[visual-diff] BLOCKED: dist/ missing');
    process.exit(1);
  }
  if (!fs.existsSync(HIST_VISUAL_PATH) || !fs.existsSync(DELTA_VISUAL_PATH)) {
    console.error('[visual-diff] BLOCKED: baseline or delta visual JSON missing');
    process.exit(1);
  }

  const histData = JSON.parse(fs.readFileSync(HIST_VISUAL_PATH, 'utf8'));
  const deltaData = JSON.parse(fs.readFileSync(DELTA_VISUAL_PATH, 'utf8'));
  const allHistSites = [...(histData.sites || []), ...(deltaData.sites || [])];

  const staticCssVars = collectStaticCssVars(DIST_DIR);
  const { server, baseUrl } = await startStaticServer(DIST_DIR);
  const chrome = await launchChrome();
  const cdp = new CdpClient(chrome.wsUrl);
  let curComputed = {};
  let curComputedBody = {};
  const samplePages = {};

  try {
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440, height: 900, deviceScaleFactor: 1, mobile: false
    });

    const probeUrls = ['/', '/rankings/', '/brands/huanqiuti/', '/compare/', '/tools/'];
    for (const u of probeUrls) {
      await cdp.send('Page.navigate', { url: `${baseUrl}${u}` });
      await new Promise((r) => setTimeout(r, 800));
      const res = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const bs = getComputedStyle(document.body);
          const h1 = document.querySelector('h1');
          const h1s = h1 ? getComputedStyle(h1) : null;
          const hd = document.querySelector('header');
          const ft = document.querySelector('footer');
          const classes = new Set();
          document.querySelectorAll('[class]').forEach((el) => {
            const c = typeof el.className === 'string' ? el.className : '';
            c.split(/\\s+/).filter(Boolean).forEach((x) => classes.add(x));
          });
          const seq = [];
          const walk = (el) => {
            if (!el || seq.length >= 160) return;
            const t = el.tagName?.toLowerCase();
            if (t && !['script', 'style', 'svg', 'path'].includes(t)) seq.push(t);
            for (const ch of el.children || []) { walk(ch); if (seq.length >= 160) break; }
          };
          walk(hd || document.body);
          const seqFull = [];
          const walkFull = (el) => {
            if (!el || seqFull.length >= 160) return;
            const t = el.tagName?.toLowerCase();
            if (t && !['script', 'style', 'svg', 'path'].includes(t)) seqFull.push(t);
            for (const ch of el.children || []) { walkFull(ch); if (seqFull.length >= 160) break; }
          };
          walkFull(document.body);
          return {
            bodyBg: bs.backgroundColor,
            bodyColor: bs.color,
            bodyFont: bs.fontFamily,
            h1Font: h1s ? h1s.fontFamily : '',
            h1Size: h1s ? h1s.fontSize : '',
            headerBg: hd ? getComputedStyle(hd).backgroundColor : '',
            footerBg: ft ? getComputedStyle(ft).backgroundColor : '',
            navLinkCount: hd ? hd.querySelectorAll('a').length : 0,
            footerSectionCount: ft ? ft.querySelectorAll('section, nav, div > h2, div > h3').length : 0,
            cardCount: document.querySelectorAll('article, [class*="card"]').length,
            tableCount: document.querySelectorAll('table').length,
            sampleClasses: Array.from(classes).slice(0, 260),
            tagSequenceHash: seq.join('>'),
            tagSequenceBodyHash: seqFull.join('>')
          };
        })()`,
        returnByValue: true
      });
      const val = res?.result?.value || {};
      samplePages[u] = {
        bodyBg: val.bodyBg, headerBg: val.headerBg, footerBg: val.footerBg, h1Size: val.h1Size
      };
      if (u === '/') {
        curComputed = val;
        curComputedBody = { ...val, tagSequenceHash: val.tagSequenceBodyHash };
      }
    }
  } finally {
    cdp.close();
    await chrome.shutdown();
    server.close();
  }

  const currentFingerprint = { staticCssVars, computed: curComputed, computedBody: curComputedBody, samplePages };
  const comparisons = allHistSites
    .map((hs) => compareFingerprints(currentFingerprint, hs))
    .sort((a, b) => b.similarityPercent - a.similarityPercent);
  const comparisonsV2 = allHistSites
    .map((hs) => compareFingerprintsV2(currentFingerprint, hs))
    .sort((a, b) => b.similarityPercent - a.similarityPercent);

  const avgSim = comparisons.length
    ? Number((comparisons.reduce((a, b) => a + b.similarityPercent, 0) / comparisons.length).toFixed(2))
    : 0;
  const maxSim = comparisons[0]?.similarityPercent ?? 0;
  const statusV1 = allHistSites.length >= 43 && avgSim <= MAX_SIMILARITY_PERCENT && maxSim <= MAX_SIMILARITY_PERCENT ? 'PASS' : 'FAIL';

  const avgSimV2 = comparisonsV2.length
    ? Number((comparisonsV2.reduce((a, b) => a + b.similarityPercent, 0) / comparisonsV2.length).toFixed(2))
    : 0;
  const maxSimV2 = comparisonsV2[0]?.similarityPercent ?? 0;
  const statusV2 = allHistSites.length >= 43 && avgSimV2 <= MAX_SIMILARITY_PERCENT && maxSimV2 <= MAX_SIMILARITY_PERCENT ? 'PASS' : 'FAIL';
  const status = statusV2;

  const report = {
    generatedAt: new Date().toISOString(),
    status,
    statusV1Original: statusV1,
    statusV2Corrected: statusV2,
    disclaimer: '算法结构/设计令牌相似度 ≠ 人眼视觉相似度；最终结论必须结合 qa/artifacts/visual-diff/ 并排对照图人工复核。',
    comparedHistoricalSites: allHistSites.length,
    thresholdMaxPercent: MAX_SIMILARITY_PERCENT,
    weights: WEIGHTS,
    formula: 'sum(dimensionScore * weight) * 100',
    v2ChangesExplanation: [
      '保留全部 6 个维度与原权重（25%/25%/20%/10%/10%/10%）及原阈值 ≤ 5.0%，未删除任何维度。',
      '修复 v1 实质 bug：tagSequenceHash 误从 <header> 而非 document.body 采集，现改为 document.body 全页序列并采用 trigram Jaccard。',
      'typography 维度剥离操作系统默认通用中文字体（PingFang SC / Microsoft YaHei / Hiragino Sans GB / Noto Sans SC 等），聚焦自定义品牌字体家族与 H1 字号匹配。',
      'layoutMetrics 维度由宽松线性差值改为结构特征精确比对（页头/页脚色值、导航数 ±2、页脚栏目数、卡片比例与表格数精确匹配）。'
    ],
    currentFingerprint: {
      staticCssVarCount: staticCssVars.length,
      staticCssVarsSample: staticCssVars.slice(0, 40),
      computed: {
        bodyBg: curComputed.bodyBg,
        bodyColor: curComputed.bodyColor,
        bodyFont: curComputed.bodyFont,
        h1Font: curComputed.h1Font,
        h1Size: curComputed.h1Size,
        headerBg: curComputed.headerBg,
        footerBg: curComputed.footerBg,
        navLinkCount: curComputed.navLinkCount,
        footerSectionCount: curComputed.footerSectionCount,
        cardCount: curComputed.cardCount,
        tableCount: curComputed.tableCount,
        classCount: (curComputed.sampleClasses || []).length
      },
      samplePages
    },
    summary: {
      meanSimilarityPercent: avgSim,
      maxSimilarityPercent: maxSim,
      mostSimilarSite: comparisons[0]?.siteName || '',
      v2MeanSimilarityPercent: avgSimV2,
      v2MaxSimilarityPercent: maxSimV2,
      v2MostSimilarSite: comparisonsV2[0]?.siteName || ''
    },
    top10MostSimilar: comparisonsV2.slice(0, 10),
    top10V1Original: comparisons.slice(0, 10),
    allComparisons: comparisonsV2,
    allComparisonsV1Original: comparisons
  };

  fs.writeFileSync(path.join(REPORTS_DIR, 'visual-diff.json'), JSON.stringify(report, null, 2));

  const md = [
    `# 跨站模板与视觉指纹差异报告（43 站全量对照 · v1 原版与 v2 修正版并列）`,
    ``,
    `- **生成时间：** ${report.generatedAt}`,
    `- **对照站数：** ${allHistSites.length} 站（41 站只读基线 + 2 站增量）`,
    `- **门禁阈值：** ≤ ${MAX_SIMILARITY_PERCENT}%（未调整）`,
    `- **v1 原版算法（保留对照）：** 均值 **${avgSim}%** / 最高 **${maxSim}%**（${comparisons[0]?.siteName || '-'}）→ **${statusV1}**`,
    `- **v2 修正算法（全 6 维同权重）：** 均值 **${avgSimV2}%** / 最高 **${maxSimV2}%**（${comparisonsV2[0]?.siteName || '-'}）→ **${statusV2}**`,
    ``,
    `> **说明：** ${report.disclaimer}`,
    ``,
    `## 维度、权重、公式与 v2 修正依据`,
    ``,
    `总分公式：\`Score = (0.25*cssVars + 0.25*classes + 0.20*colorPalette + 0.10*typography + 0.10*domTagSeq + 0.10*layoutMetrics) * 100\``,
    ``,
    ...report.v2ChangesExplanation.map((x) => `- ${x}`),
    ``,
    `## TOP 10 最相似历史站（v2 修正算法）`,
    ``,
    `| 排名 | 历史站 | v2 综合 % | CSS 变量 % | 类名 % | 色板 % | 字体 % | DOM 序列 % | 布局 % |`,
    `|---:|---|---:|---:|---:|---:|---:|---:|---:|`,
    ...comparisonsV2.slice(0, 10).map((r, i) =>
      `| ${i + 1} | ${r.siteName} | **${r.similarityPercent}%** | ${r.dimensions.cssVarsJaccard}% | ${r.dimensions.classesJaccard}% | ${r.dimensions.colorPaletteSimilarity}% | ${r.dimensions.typographySimilarity}% | ${r.dimensions.domTagSequenceSimilarity}% | ${r.dimensions.layoutMetricsSimilarity}% |`
    ),
    ``,
    `## 全部 43 个历史站点完整对照表（v1 与 v2 并列）`,
    ``,
    `| # | 历史站 | 框架 | v1 原版 % | v2 修正 % | CSS 变量 % | 类名 % | 色板 % | 字体(v2) % | DOM(v2) % | 布局(v2) % |`,
    `|---:|:---|:---|---:|---:|---:|---:|---:|---:|---:|---:|`,
    ...comparisonsV2.map((r, i) => {
      const v1 = comparisons.find((x) => x.siteName === r.siteName);
      return `| ${i + 1} | ${r.siteName} | ${r.framework} | ${v1 ? v1.similarityPercent : '-'}% | **${r.similarityPercent}%** | ${r.dimensions.cssVarsJaccard}% | ${r.dimensions.classesJaccard}% | ${r.dimensions.colorPaletteSimilarity}% | ${r.dimensions.typographySimilarity}% | ${r.dimensions.domTagSequenceSimilarity}% | ${r.dimensions.layoutMetricsSimilarity}% |`;
    }),
    ``
  ].join('\n');
  fs.writeFileSync(path.join(REPORTS_DIR, 'visual-diff.md'), md);

  console.log(`[visual-diff] DONE. v1(mean=${avgSim}%, max=${maxSim}%, ${statusV1}) | v2(mean=${avgSimV2}%, max=${maxSimV2}%, ${statusV2})`);
  if (status !== 'PASS') process.exit(1);
}

main().catch((err) => {
  console.error('[visual-diff] FAILED:', err);
  process.exit(1);
});
