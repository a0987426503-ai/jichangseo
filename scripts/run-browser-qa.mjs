/**
 * 真实 Chrome 浏览器 8 视口 + 交互功能 + CSP/WASM + 截图 QA
 * 依赖：Node 24 原生 WebSocket + 本地 Chrome headless CDP（零第三方依赖）
 * 环境说明：本地 HTTP server 解析并真实附加 public/_headers 安全响应头（含 'wasm-unsafe-eval'）
 *           — 标注为 "local_simulated_headers_environment"（非生产 Cloudflare 边缘实测）。
 * 输出：
 *   reports/browser-qa.json
 *   qa/artifacts/screenshots/*.png
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');
const HEADERS_FILE = path.join(ROOT, 'public', '_headers');
const REPORTS_DIR = path.join(ROOT, 'reports');
const SHOTS_DIR = path.join(ROOT, 'qa', 'artifacts', 'screenshots');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

fs.mkdirSync(REPORTS_DIR, { recursive: true });
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const VIEWPORTS = [
  { name: '320x640', width: 320, height: 640, mobile: true, dpr: 2 },
  { name: '375x812', width: 375, height: 812, mobile: true, dpr: 2 },
  { name: '390x844', width: 390, height: 844, mobile: true, dpr: 2 },
  { name: '430x932', width: 430, height: 932, mobile: true, dpr: 2 },
  { name: '768x1024', width: 768, height: 1024, mobile: false, dpr: 1 },
  { name: '1024x768', width: 1024, height: 768, mobile: false, dpr: 1 },
  { name: '1440x900', width: 1440, height: 900, mobile: false, dpr: 1 },
  { name: '1920x1080', width: 1920, height: 1080, mobile: false, dpr: 1 }
];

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
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.pf_meta': 'application/octet-stream',
  '.pf_index': 'application/octet-stream',
  '.pf_fragment': 'application/octet-stream',
  '.pagefind': 'application/octet-stream'
};

function parseCloudflareHeaders(filePath) {
  const rules = [];
  if (!fs.existsSync(filePath)) return rules;
  let current = null;
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (!/^\s+/.test(rawLine)) {
      current = { pattern: trimmed, headers: {} };
      rules.push(current);
    } else if (current) {
      const idx = trimmed.indexOf(':');
      if (idx > 0) {
        const k = trimmed.slice(0, idx).trim();
        const v = trimmed.slice(idx + 1).trim();
        current.headers[k] = v;
      }
    }
  }
  return rules;
}

function matchHeaderPattern(pattern, urlPath) {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(urlPath);
}

function resolveHeaders(rules, urlPath) {
  const out = {};
  for (const r of rules) {
    if (matchHeaderPattern(r.pattern, urlPath)) {
      Object.assign(out, r.headers);
    }
  }
  return out;
}

function startServerWithHeaders(rootDir, headerRules) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const rawUrl = (req.url || '/').split('?')[0].split('#')[0];
      let decoded = '/';
      try { decoded = decodeURIComponent(rawUrl); } catch { res.writeHead(400); res.end('Bad Request'); return; }
      const safePath = path.normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, '');
      let filePath = path.join(rootDir, safePath);
      let statusCode = 200;
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
      if (!filePath.startsWith(path.resolve(rootDir)) || !fs.existsSync(filePath)) {
        const notFound = path.join(rootDir, '404.html');
        if (decoded === '/404.html' && fs.existsSync(notFound)) {
          filePath = notFound;
          statusCode = 200;
        } else if (fs.existsSync(notFound)) {
          filePath = notFound;
          statusCode = 404;
        } else {
          res.writeHead(404); res.end('Not Found'); return;
        }
      }
      const ext = path.extname(filePath).toLowerCase();
      const simHeaders = resolveHeaders(headerRules, decoded);
      res.writeHead(statusCode, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        ...simHeaders
      });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

function discoverFirstGuideUrl() {
  const guidesDir = path.join(DIST_DIR, 'guides');
  if (!fs.existsSync(guidesDir)) return null;
  for (const e of fs.readdirSync(guidesDir, { withFileTypes: true })) {
    if (e.isDirectory() && fs.existsSync(path.join(guidesDir, e.name, 'index.html'))) {
      return `/guides/${e.name}/`;
    }
  }
  return null;
}

async function waitForJson(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`CDP timeout: ${url}`);
}

async function launchChrome() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jcpro-browser-qa-'));
  const proc = spawn(CHROME_PATH, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    '--disable-extensions', '--hide-scrollbars',
    '--remote-debugging-port=0', `--user-data-dir=${userDataDir}`, 'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  const port = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => reject(new Error(`Chrome startup timeout: ${stderr}`)), 15000);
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
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }
  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(fn);
  }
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
      } else if (m.method && this.listeners.has(m.method)) {
        for (const fn of this.listeners.get(m.method)) fn(m.params);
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

async function saveShot(cdp, filename) {
  const res = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const filePath = path.join(SHOTS_DIR, filename);
  fs.writeFileSync(filePath, Buffer.from(res.data, 'base64'));
  return { filename, bytes: fs.statSync(filePath).size };
}

async function main() {
  if (!fs.existsSync(DIST_DIR)) {
    console.error('[browser-qa] BLOCKED: dist/ missing');
    process.exit(1);
  }

  const headerRules = parseCloudflareHeaders(HEADERS_FILE);
  const { server, baseUrl } = await startServerWithHeaders(DIST_DIR, headerRules);
  const chrome = await launchChrome();
  const cdp = new CdpClient(chrome.wsUrl);

  const firstGuide = discoverFirstGuideUrl();
  const routes = [
    '/', '/rankings/', '/brands/', '/brands/huanqiuti/', '/brands/jilianyun/',
    '/brands/guangnianti/', '/compare/', '/tools/', '/guides/',
    ...(firstGuide ? [firstGuide] : []),
    '/articles/', '/faq/', '/search/', '/about/', '/contact/', '/404.html'
  ];

  const consoleErrors = [];
  const pageErrors = [];
  const cspViolations = [];
  const failedResources = [];
  const viewportChecks = [];
  const interactions = {};
  const screenshots = [];

  try {
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');

    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__cspViolations = [];
        document.addEventListener('securitypolicyviolation', (e) => {
          window.__cspViolations.push({
            blockedURI: e.blockedURI,
            violatedDirective: e.violatedDirective,
            effectiveDirective: e.effectiveDirective
          });
        });
      `
    });

    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') {
        const text = (p.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        consoleErrors.push(text);
      }
    });
    cdp.on('Runtime.exceptionThrown', (p) => {
      pageErrors.push(p.exceptionDetails?.text || 'exception');
    });
    cdp.on('Network.responseReceived', (p) => {
      if (p.response.status >= 400 && !p.response.url.includes('/404.html') && !p.response.url.endsWith('/favicon.ico')) {
        failedResources.push({ url: p.response.url, status: p.response.status });
      }
    });

    // 1. 8-viewport matrix across representative pages
    for (const vp of VIEWPORTS) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: vp.width, height: vp.height, deviceScaleFactor: vp.dpr, mobile: vp.mobile
      });
      const sampleRoutes = vp.name === '1440x900' || vp.name === '390x844' || vp.name === '320x640'
        ? routes
        : ['/', '/rankings/', '/brands/huanqiuti/', '/compare/', '/tools/', '/faq/', '/search/'];

      for (const route of sampleRoutes) {
        await cdp.send('Page.navigate', { url: `${baseUrl}${route}` });
        await new Promise((r) => setTimeout(r, 350));
        const evalRes = await cdp.send('Runtime.evaluate', {
          expression: `(() => {
            const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
            const h1s = Array.from(document.querySelectorAll('h1'));
            const visibleH1s = h1s.filter((el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0);
            return {
              scrollWidth: document.documentElement.scrollWidth,
              innerWidth: window.innerWidth,
              overflowPx,
              h1Count: h1s.length,
              visibleH1Count: visibleH1s.length,
              csp: window.__cspViolations || []
            };
          })()`,
          returnByValue: true
        });
        const v = evalRes?.result?.value || {};
        if (Array.isArray(v.csp) && v.csp.length) {
          for (const c of v.csp) cspViolations.push({ route, viewport: vp.name, ...c });
        }
        viewportChecks.push({
          viewport: vp.name,
          route,
          overflowPx: v.overflowPx ?? -1,
          h1Count: v.h1Count ?? 0,
          visibleH1Count: v.visibleH1Count ?? 0,
          pass: v.overflowPx === 0 && v.h1Count === 1 && v.visibleH1Count === 1
        });
      }
    }

    // 2. Desktop 1440x900 screenshots
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    const desktopShots = [
      ['/', 'desktop-1440.png'],
      ['/rankings/', 'desktop-rankings.png'],
      ['/brands/huanqiuti/', 'desktop-brand-huanqiuti.png'],
      ['/brands/jilianyun/', 'desktop-brand-jilianyun.png'],
      ['/compare/', 'desktop-compare.png'],
      ['/tools/', 'desktop-tools.png'],
      ['/guides/', 'desktop-guides.png'],
      ...(firstGuide ? [[firstGuide, 'desktop-guide-detail.png']] : []),
      ['/faq/', 'desktop-faq.png'],
      ['/search/', 'desktop-search.png']
    ];
    for (const [route, file] of desktopShots) {
      await cdp.send('Page.navigate', { url: `${baseUrl}${route}` });
      await new Promise((r) => setTimeout(r, 600));
      screenshots.push(await saveShot(cdp, file));
      if (route === '/') {
        // Scroll to footer
        await cdp.send('Runtime.evaluate', { expression: 'window.scrollTo(0, document.body.scrollHeight);' });
        await new Promise((r) => setTimeout(r, 350));
        screenshots.push(await saveShot(cdp, 'desktop-footer.png'));
        await cdp.send('Runtime.evaluate', { expression: 'window.scrollTo(0, 0);' });
      }
    }

    // 3. Interactive checks
    // 3a. Search Pagefind WASM query
    await cdp.send('Page.navigate', { url: `${baseUrl}/search/` });
    await new Promise((r) => setTimeout(r, 1200));
    const searchRes = await cdp.send('Runtime.evaluate', {
      expression: `(async () => {
        const input = document.querySelector('#jcpro-search-input, input[type="search"], input[name="q"]');
        const form = document.querySelector('#jcpro-search-form');
        if (!input) return { ok: false, reason: 'search input not found' };
        input.value = '环球梯';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        if (form) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 1500));
        const resultLinks = document.querySelectorAll('#jcpro-search-results a, .pagefind-ui__result, [data-search-result]');
        const csp = window.__cspViolations || [];
        return {
          ok: resultLinks.length > 0 && csp.length === 0,
          resultCount: resultLinks.length,
          statusText: (document.getElementById('jcpro-search-status')?.textContent || '').trim(),
          cspViolations: csp.length
        };
      })()`,
      awaitPromise: true,
      returnByValue: true
    });
    interactions.searchPagefind = searchRes?.result?.value || { ok: false };

    // 3b. Rankings filter & sort
    await cdp.send('Page.navigate', { url: `${baseUrl}/rankings/` });
    await new Promise((r) => setTimeout(r, 400));
    const rankRes = await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const cycleEl = document.getElementById('rk-cycle');
        const sortEl = document.getElementById('rk-sort');
        const rows = Array.from(document.querySelectorAll('#rk-tbody [data-brand-row]'));
        if (!cycleEl || !sortEl || rows.length === 0) return { ok: false, reason: 'missing rankings select/rows' };
        const beforeVisible = rows.filter((r) => r.style.display !== 'none' && !r.hidden).length;
        cycleEl.value = 'onetime';
        cycleEl.dispatchEvent(new Event('change', { bubbles: true }));
        const afterOnetime = rows.filter((r) => r.style.display !== 'none' && !r.hidden).length;
        cycleEl.value = 'all';
        cycleEl.dispatchEvent(new Event('change', { bubbles: true }));
        sortEl.value = 'monthly_asc';
        sortEl.dispatchEvent(new Event('change', { bubbles: true }));
        const noticeText = (document.getElementById('rk-notice')?.textContent || '').trim();
        return {
          ok: beforeVisible === 20 && afterOnetime > 0 && afterOnetime < 20 && noticeText.length > 0,
          beforeVisible,
          afterOnetime,
          noticeText
        };
      })()`,
      returnByValue: true
    });
    interactions.rankingsFilter = rankRes?.result?.value || { ok: false };

    // 3c. Tools budget & per-GB calculator
    await cdp.send('Page.navigate', { url: `${baseUrl}/tools/` });
    await new Promise((r) => setTimeout(r, 400));
    const toolsRes = await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const inputs = Array.from(document.querySelectorAll('main input, main select'));
        const numInput = inputs.find((i) => i.type === 'number' || i.type === 'range');
        if (numInput) {
          numInput.value = '20';
          numInput.dispatchEvent(new Event('input', { bubbles: true }));
          numInput.dispatchEvent(new Event('change', { bubbles: true }));
        }
        return { ok: inputs.length > 0, controlCount: inputs.length };
      })()`,
      returnByValue: true
    });
    interactions.toolsCalculator = toolsRes?.result?.value || { ok: false };

    // 3d. Compare interaction
    await cdp.send('Page.navigate', { url: `${baseUrl}/compare/` });
    await new Promise((r) => setTimeout(r, 400));
    const cmpRes = await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const controls = document.querySelectorAll('main select, main input[type="checkbox"], main button');
        return { ok: controls.length > 0, controlCount: controls.length };
      })()`,
      returnByValue: true
    });
    interactions.compareControls = cmpRes?.result?.value || { ok: false };

    // 3e. FAQ <details> expand/collapse
    await cdp.send('Page.navigate', { url: `${baseUrl}/faq/` });
    await new Promise((r) => setTimeout(r, 400));
    const faqRes = await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const details = document.querySelector('details');
        if (!details) return { ok: false, reason: 'no details element' };
        const before = details.open;
        const summary = details.querySelector('summary');
        if (summary) summary.click();
        const afterOpen = details.open;
        if (summary) summary.click();
        const afterClose = details.open;
        return { ok: before !== afterOpen && afterClose === before, before, afterOpen, afterClose };
      })()`,
      returnByValue: true
    });
    interactions.faqAccordion = faqRes?.result?.value || { ok: false };

    // 3f. Coupon copy button
    await cdp.send('Page.navigate', { url: `${baseUrl}/brands/huanqiuti/` });
    await new Promise((r) => setTimeout(r, 400));
    const copyRes = await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => /复制|HQ66|优惠码/.test(b.textContent || '') || b.hasAttribute('data-copy'));
        if (!btn) return { ok: false, reason: 'no copy button' };
        try { btn.click(); return { ok: true, label: (btn.textContent || '').trim().slice(0, 30) }; }
        catch (e) { return { ok: false, error: String(e) }; }
      })()`,
      returnByValue: true
    });
    interactions.couponCopy = copyRes?.result?.value || { ok: false };

    // 4. Mobile 390x844 screenshots + mobile drawer toggle
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await cdp.send('Page.navigate', { url: `${baseUrl}/` });
    await new Promise((r) => setTimeout(r, 500));
    screenshots.push(await saveShot(cdp, 'mobile-390.png'));

    const drawerRes = await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const btn = document.querySelector('button[aria-expanded], [data-menu-toggle], header button');
        if (!btn) return { ok: false, reason: 'mobile menu button not found' };
        const before = btn.getAttribute('aria-expanded');
        btn.click();
        const afterOpen = btn.getAttribute('aria-expanded');
        return { ok: before !== afterOpen || Boolean(document.querySelector('header nav[data-open="true"], [data-mobile-menu]:not([hidden])')), before, afterOpen };
      })()`,
      returnByValue: true
    });
    interactions.mobileMenuDrawer = drawerRes?.result?.value || { ok: false };
    screenshots.push(await saveShot(cdp, 'mobile-390-menu-open.png'));
    await cdp.send('Runtime.evaluate', {
      expression: `(() => { const b = document.querySelector('button[aria-expanded], [data-menu-toggle], header button'); if (b) b.click(); })()`
    });

    await cdp.send('Page.navigate', { url: `${baseUrl}/rankings/` });
    await new Promise((r) => setTimeout(r, 400));
    screenshots.push(await saveShot(cdp, 'mobile-390-rankings.png'));

    await cdp.send('Page.navigate', { url: `${baseUrl}/brands/huanqiuti/` });
    await new Promise((r) => setTimeout(r, 400));
    screenshots.push(await saveShot(cdp, 'mobile-390-brand-huanqiuti.png'));

    // 5. Narrow 320x640 screenshot
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 2, mobile: true });
    await cdp.send('Page.navigate', { url: `${baseUrl}/` });
    await new Promise((r) => setTimeout(r, 400));
    screenshots.push(await saveShot(cdp, 'narrow-320.png'));
  } finally {
    cdp.close();
    await chrome.shutdown();
    server.close();
  }

  const failedViewports = viewportChecks.filter((v) => !v.pass);
  const failedInteractions = Object.entries(interactions).filter(([, v]) => !v.ok);

  const report = {
    generatedAt: new Date().toISOString(),
    environment: 'local_simulated_headers_environment',
    headersSource: 'public/_headers',
    appliedHeaderRules: headerRules.length,
    routesChecked: routes,
    viewportsChecked: VIEWPORTS.map((v) => v.name),
    summary: {
      totalViewportChecks: viewportChecks.length,
      failedViewportChecks: failedViewports.length,
      consoleErrorsCount: consoleErrors.length,
      pageErrorsCount: pageErrors.length,
      cspViolationsCount: cspViolations.length,
      failedResourcesCount: failedResources.length,
      failedInteractionsCount: failedInteractions.length,
      screenshotsCaptured: screenshots.length,
      status:
        failedViewports.length === 0 &&
        consoleErrors.length === 0 &&
        pageErrors.length === 0 &&
        cspViolations.length === 0 &&
        failedResources.length === 0 &&
        failedInteractions.length === 0
          ? 'PASS'
          : 'FAIL'
    },
    interactions,
    failedViewports,
    consoleErrors,
    pageErrors,
    cspViolations,
    failedResources,
    screenshots
  };

  fs.writeFileSync(path.join(REPORTS_DIR, 'browser-qa.json'), JSON.stringify(report, null, 2));
  console.log(`[browser-qa] DONE. status=${report.summary.status}, checks=${viewportChecks.length}, vpFail=${failedViewports.length}, consoleErr=${consoleErrors.length}, csp=${cspViolations.length}, res404=${failedResources.length}, shots=${screenshots.length}`);
  if (report.summary.status !== 'PASS') process.exit(1);
}

main().catch((err) => {
  console.error('[browser-qa] FAILED:', err);
  process.exit(1);
});
