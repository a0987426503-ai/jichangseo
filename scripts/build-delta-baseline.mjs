/**
 * 增量构建历史基线（严格只读复用 41 站基线 + 增量采集 2 个新增站点）
 * 依赖：Node 24 原生 WebSocket + 本地 Chrome headless CDP（零第三方依赖）
 *
 * 输出：
 *   qa/baseline/delta-2sites-corpus.json
 *   qa/baseline/delta-2sites-visual.json
 *   qa/baseline/baseline-reconciliation.json
 *   qa/baseline/delta-screenshots/<site>/desktop-1440.png
 *   qa/baseline/delta-screenshots/<site>/mobile-390.png
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const READONLY_BASELINE_DIR = 'd:\\公司赞助\\tizipaihang2027.click\\qa\\baseline';
const DELTA_SITES = [
  { name: 'tizipaihang2027.click', distDir: 'd:\\公司赞助\\tizipaihang2027.click\\dist' },
  { name: 'jichangss2027.top', distDir: 'd:\\公司赞助\\jichangss2027.top\\dist' }
];
const OUT_DIR = path.join(ROOT, 'qa', 'baseline');
const SHOT_DIR = path.join(OUT_DIR, 'delta-screenshots');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm'
};

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(1024 * 1024);
  try {
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex').toUpperCase();
}

function decodeHtmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      const code = parseInt(h, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function stripTags(html) {
  return decodeHtmlEntities(
    html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function collectFiles(dir, ext, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, ext, results);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(ext)) {
      results.push(full);
    }
  }
  return results;
}

function extractFaqsFromJsonLd(html) {
  const faqs = [];
  const seen = new Set();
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
            const q = String(item?.name || '').trim();
            const a = stripTags(String(item?.acceptedAnswer?.text || ''));
            if (q && a) {
              const key = `${q}|||${a}`;
              if (!seen.has(key)) {
                seen.add(key);
                faqs.push({ question: q, answer: a });
              }
            }
          }
        }
      }
    } catch {
      // ignore invalid json-ld blocks in historical sites
    }
  }
  return faqs;
}

function fileToUrl(distDir, filePath) {
  const rel = path.relative(distDir, filePath).replace(/\\/g, '/');
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) return '/' + rel.slice(0, -'index.html'.length);
  return '/' + rel;
}

function parseHtmlPage(distDir, filePath) {
  const html = fs.readFileSync(filePath, 'utf8');
  const url = fileToUrl(distDir, filePath);

  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]) : '';

  let description = '';
  const metaDescRe = /<meta\b[^>]*>/gi;
  let mm;
  while ((mm = metaDescRe.exec(html))) {
    const tag = mm[0];
    if (/name=["']description["']/i.test(tag)) {
      const c = tag.match(/content=["']([\s\S]*?)["']/i);
      if (c) {
        description = decodeHtmlEntities(c[1]).trim();
        break;
      }
    }
  }

  const headings = [];
  const hRe = /<(h[1-3])\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let hm;
  while ((hm = hRe.exec(html))) {
    const text = stripTags(hm[2]);
    if (text) headings.push({ level: hm[1].toLowerCase(), text });
  }
  const h1 = headings.find((h) => h.level === 'h1')?.text || '';

  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const mainText = stripTags(mainMatch ? mainMatch[1] : bodyMatch ? bodyMatch[1] : html);

  const faqs = extractFaqsFromJsonLd(html);

  return { url, title, description, h1, headings, faqs, mainText };
}

function extractStaticCssVars(distDir) {
  const vars = new Set();
  const cssFiles = collectFiles(distDir, '.css').filter((f) => !f.replace(/\\/g, '/').includes('/pagefind/'));
  for (const f of cssFiles) {
    const css = fs.readFileSync(f, 'utf8');
    const re = /(--[a-zA-Z0-9_-]+)\s*:/g;
    let m;
    while ((m = re.exec(css))) vars.add(m[1]);
  }
  for (const f of collectFiles(distDir, '.html').slice(0, 10)) {
    const html = fs.readFileSync(f, 'utf8');
    const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
    let sm;
    while ((sm = styleRe.exec(html))) {
      const re = /(--[a-zA-Z0-9_-]+)\s*:/g;
      let m;
      while ((m = re.exec(sm[1]))) vars.add(m[1]);
    }
  }
  return Array.from(vars).sort();
}

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const rawUrl = (req.url || '/').split('?')[0].split('#')[0];
      let decoded = '/';
      try {
        decoded = decodeURIComponent(rawUrl);
      } catch {
        res.writeHead(400);
        res.end('Bad Request');
        return;
      }
      const safePath = path.normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, '');
      let filePath = path.join(rootDir, safePath);
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      } else if (!fs.existsSync(filePath) && !path.extname(filePath)) {
        const candidate = path.join(filePath, 'index.html');
        if (fs.existsSync(candidate)) filePath = candidate;
      }
      if (!filePath.startsWith(path.resolve(rootDir)) || !fs.existsSync(filePath)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function waitForJson(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timeout waiting for Chrome DevTools endpoint: ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (err) => reject(err.error || err), { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function launchChrome() {
  if (!fs.existsSync(CHROME_PATH)) {
    throw new Error(`Chrome executable not found at: ${CHROME_PATH}`);
  }
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jcpro-delta-chrome-'));
  const port = 0;
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-extensions',
    '--hide-scrollbars',
    '--remote-debugging-port=' + port,
    `--user-data-dir=${userDataDir}`,
    'about:blank'
  ];
  const proc = spawn(CHROME_PATH, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const debugPort = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => reject(new Error(`Chrome debugging port timeout. stderr=${stderr}`)), 15000);
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
      const m = stderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) {
        clearTimeout(timer);
        resolve(Number(m[1]));
      }
    });
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited early with code ${code}. stderr=${stderr}`));
    });
  });

  const version = await waitForJson(`http://127.0.0.1:${debugPort}/json/version`);
  const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`);
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  return {
    proc,
    userDataDir,
    wsUrl: pageTarget?.webSocketDebuggerUrl || version.webSocketDebuggerUrl,
    async shutdown() {
      try {
        proc.kill();
      } catch {
        // ignore
      }
      await new Promise((r) => setTimeout(r, 300));
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  };
}

async function captureVisualForSite(site) {
  const siteShotDir = path.join(SHOT_DIR, site.name);
  ensureDir(siteShotDir);
  const { server, baseUrl } = await startStaticServer(site.distDir);
  const chrome = await launchChrome();
  const cdp = new CdpClient(chrome.wsUrl);
  try {
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    // Desktop 1440x900
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false
    });
    await cdp.send('Page.navigate', { url: `${baseUrl}/` });
    await new Promise((r) => setTimeout(r, 1200));
    await cdp.send('Runtime.evaluate', {
      expression: 'document.fonts ? document.fonts.ready.then(() => true) : true',
      awaitPromise: true
    });

    const evalRes = await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const bodyStyle = getComputedStyle(document.body);
        const h1 = document.querySelector('h1');
        const h1Style = h1 ? getComputedStyle(h1) : null;
        const header = document.querySelector('header');
        const headerStyle = header ? getComputedStyle(header) : null;
        const footer = document.querySelector('footer');
        const footerStyle = footer ? getComputedStyle(footer) : null;
        const classes = new Set();
        document.querySelectorAll('[class]').forEach((el) => {
          const cls = typeof el.className === 'string' ? el.className : '';
          cls.split(/\\s+/).filter(Boolean).forEach((c) => classes.add(c));
        });
        const tagSeq = [];
        const walk = (el) => {
          if (!el || tagSeq.length >= 160) return;
          const t = el.tagName?.toLowerCase();
          if (t && !['script', 'style', 'svg', 'path'].includes(t)) tagSeq.push(t);
          for (const child of el.children || []) {
            walk(child);
            if (tagSeq.length >= 160) break;
          }
        };
        walk(header || document.body);
        const colors = new Set();
        document.querySelectorAll('body,header,footer,main,h1,h2,a,button').forEach((el) => {
          const cs = getComputedStyle(el);
          if (cs.backgroundColor) colors.add(cs.backgroundColor);
          if (cs.color) colors.add(cs.color);
        });
        const fonts = new Set();
        if (bodyStyle.fontFamily) fonts.add(bodyStyle.fontFamily);
        if (h1Style?.fontFamily) fonts.add(h1Style.fontFamily);
        return {
          bodyBg: bodyStyle.backgroundColor,
          bodyColor: bodyStyle.color,
          bodyFont: bodyStyle.fontFamily,
          h1Font: h1Style ? h1Style.fontFamily : '',
          h1Size: h1Style ? h1Style.fontSize : '',
          headerBg: headerStyle ? headerStyle.backgroundColor : '',
          footerBg: footerStyle ? footerStyle.backgroundColor : '',
          navLinkCount: header ? header.querySelectorAll('a').length : 0,
          footerSectionCount: footer ? footer.querySelectorAll('section, nav, div > h2, div > h3').length : 0,
          cardCount: document.querySelectorAll('article, [class*="card"]').length,
          tableCount: document.querySelectorAll('table').length,
          sampleClasses: Array.from(classes).slice(0, 260),
          tagSequenceHash: tagSeq.join('>'),
          colors: Array.from(colors).slice(0, 40),
          fonts: Array.from(fonts)
        };
      })()`,
      returnByValue: true
    });
    const computed = evalRes?.result?.value || {};

    const desktopShot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    const desktopPath = path.join(siteShotDir, 'desktop-1440.png');
    fs.writeFileSync(desktopPath, Buffer.from(desktopShot.data, 'base64'));

    // Mobile 390x844
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true
    });
    await cdp.send('Page.navigate', { url: `${baseUrl}/` });
    await new Promise((r) => setTimeout(r, 900));
    const mobileShot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    const mobilePath = path.join(siteShotDir, 'mobile-390.png');
    fs.writeFileSync(mobilePath, Buffer.from(mobileShot.data, 'base64'));

    return {
      computed,
      screenshots: {
        desktop: `qa/baseline/delta-screenshots/${site.name}/desktop-1440.png`,
        mobile: `qa/baseline/delta-screenshots/${site.name}/mobile-390.png`,
        desktopBytes: fs.statSync(desktopPath).size,
        mobileBytes: fs.statSync(mobilePath).size
      }
    };
  } finally {
    cdp.close();
    await chrome.shutdown();
    server.close();
  }
}

async function main() {
  const startedAt = new Date().toISOString();
  ensureDir(OUT_DIR);
  ensureDir(SHOT_DIR);

  // 1. Verify read-only 41-site baseline files (SHA-256)
  const baselineFiles = [
    'historical-inventory.json',
    'historical-visual-baseline.json',
    'historical-corpus.json'
  ];
  const reusedChecksums = {};
  for (const name of baselineFiles) {
    const full = path.join(READONLY_BASELINE_DIR, name);
    if (!fs.existsSync(full)) {
      throw new Error(`Read-only baseline file missing: ${full}`);
    }
    const stat = fs.statSync(full);
    reusedChecksums[name] = {
      bytes: stat.size,
      sha256: sha256File(full)
    };
  }
  const inventory = JSON.parse(fs.readFileSync(path.join(READONLY_BASELINE_DIR, 'historical-inventory.json'), 'utf8'));
  const reusedSiteCount = inventory.totalSites || inventory.inventory?.length || 0;
  const reusedHtmlCount = (inventory.inventory || []).reduce((acc, s) => acc + (s.totalHtmlFiles || 0), 0);

  // 2. Incrementally scan ONLY the 2 delta sites
  const corpusSites = [];
  const visualSites = [];
  const deltaSummary = [];

  for (const site of DELTA_SITES) {
    if (!fs.existsSync(site.distDir)) {
      throw new Error(`Delta site dist directory missing: ${site.distDir}`);
    }
    const htmlFiles = collectFiles(site.distDir, '.html').sort();
    const pages = [];
    let failedHtmlCount = 0;
    let totalFaqPairsRendered = 0;
    const uniqueFaqSet = new Set();

    for (const f of htmlFiles) {
      try {
        const page = parseHtmlPage(site.distDir, f);
        pages.push(page);
        totalFaqPairsRendered += page.faqs.length;
        for (const faq of page.faqs) uniqueFaqSet.add(faq.question);
      } catch {
        failedHtmlCount++;
      }
    }

    const staticCssVars = extractStaticCssVars(site.distDir);
    console.log(`[delta] ${site.name}: parsed ${pages.length}/${htmlFiles.length} HTML, ${staticCssVars.length} CSS vars, capturing screenshots...`);
    const { computed, screenshots } = await captureVisualForSite(site);

    corpusSites.push({
      name: site.name,
      framework: 'astro',
      pageCount: pages.length,
      pages
    });

    visualSites.push({
      name: site.name,
      framework: 'astro',
      staticCssVarCount: staticCssVars.length,
      staticCssVars,
      computed,
      screenshots: {
        desktop: screenshots.desktop,
        mobile: screenshots.mobile
      }
    });

    deltaSummary.push({
      name: site.name,
      framework: 'astro',
      totalHtmlFiles: htmlFiles.length,
      parsedPages: pages.length,
      failedHtmlCount,
      totalFaqPairsRendered,
      uniqueFaqQuestions: uniqueFaqSet.size,
      staticCssVarCount: staticCssVars.length,
      capturedScreenshots: {
        status: 'PASS',
        desktopBytes: screenshots.desktopBytes,
        mobileBytes: screenshots.mobileBytes
      }
    });
  }

  const finishedAt = new Date().toISOString();
  const deltaCorpus = {
    startedAt,
    finishedAt,
    totalSites: corpusSites.length,
    sites: corpusSites
  };
  const deltaVisual = {
    startedAt,
    finishedAt,
    totalSites: visualSites.length,
    sites: visualSites
  };
  const deltaHtmlTotal = deltaSummary.reduce((a, b) => a + b.totalHtmlFiles, 0);

  const corpusPath = path.join(OUT_DIR, 'delta-2sites-corpus.json');
  const visualPath = path.join(OUT_DIR, 'delta-2sites-visual.json');
  const reconPath = path.join(OUT_DIR, 'baseline-reconciliation.json');

  fs.writeFileSync(corpusPath, JSON.stringify(deltaCorpus));
  fs.writeFileSync(visualPath, JSON.stringify(deltaVisual, null, 2));

  const reconciliation = {
    schemaVersion: '1.0.0',
    startedAt,
    finishedAt,
    readOnlySource: READONLY_BASELINE_DIR,
    reusedBaseline: {
      siteCount: reusedSiteCount,
      totalHtmlFiles: reusedHtmlCount,
      files: reusedChecksums
    },
    deltaSites: {
      siteCount: deltaSummary.length,
      totalHtmlFiles: deltaHtmlTotal,
      sites: deltaSummary,
      outputs: {
        'delta-2sites-corpus.json': {
          bytes: fs.statSync(corpusPath).size,
          sha256: sha256File(corpusPath)
        },
        'delta-2sites-visual.json': {
          bytes: fs.statSync(visualPath).size,
          sha256: sha256File(visualPath)
        }
      }
    },
    combinedTotal: {
      siteCount: reusedSiteCount + deltaSummary.length,
      totalHtmlFiles: reusedHtmlCount + deltaHtmlTotal,
      screenshotsCount: reusedSiteCount * 2 + deltaSummary.length * 2
    },
    status: reusedSiteCount + deltaSummary.length === 43 ? 'PASS' : 'WARN'
  };

  fs.writeFileSync(reconPath, JSON.stringify(reconciliation, null, 2));
  console.log(`[delta] DONE. Combined sites=${reconciliation.combinedTotal.siteCount}, HTML=${reconciliation.combinedTotal.totalHtmlFiles}`);
}

main().catch((err) => {
  console.error('[delta] FAILED:', err);
  process.exit(1);
});
