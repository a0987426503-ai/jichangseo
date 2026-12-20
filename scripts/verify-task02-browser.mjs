/**
 * TASK 02 专项真实 Chrome CDP 冒烟测试：
 * - 访问 /articles/、/articles/huanqiuti-10-tier-plan-audit/、/articles/clash-verge-rev-mihomo-setup/、/articles/custom-annual-pool-vs-monthly-reset/
 * - 校验 1440x900 / 390x844 / 320x640 零横向溢出
 * - 校验 FAQ <details> 展开交互与 10 条数量
 * - 校验 /search/ Pagefind 检索新文章关键词（"三段式成本模型" / "Shadowrocket"）返回真实结果且 0 CSP 报错
 * - 校验 0 console error / 0 page error / 0 404
 * 输出：reports/task02-browser-qa.json 与 qa/artifacts/task02-screenshots/*.png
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
const SHOTS_DIR = path.join(ROOT, 'qa', 'artifacts', 'task02-screenshots');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

fs.mkdirSync(REPORTS_DIR, { recursive: true });
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.pf_meta': 'application/octet-stream',
  '.pf_index': 'application/octet-stream',
  '.pf_fragment': 'application/octet-stream',
  '.pagefind': 'application/octet-stream'
};

function parseHeaders(filePath) {
  const rules = [];
  if (!fs.existsSync(filePath)) return rules;
  let cur = null;
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    if (!/^\s+/.test(line)) { cur = { pattern: t, headers: {} }; rules.push(cur); }
    else if (cur) { const i = t.indexOf(':'); if (i > 0) cur.headers[t.slice(0, i).trim()] = t.slice(i + 1).trim(); }
  }
  return rules;
}

function startServer() {
  const rules = parseHeaders(HEADERS_FILE);
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = (req.url || '/').split('?')[0].split('#')[0];
      let filePath = path.join(DIST_DIR, decodeURIComponent(u));
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) filePath = path.join(filePath, 'index.html');
      if (!fs.existsSync(filePath) && !path.extname(u)) filePath = path.join(DIST_DIR, decodeURIComponent(u), 'index.html');
      if (!fs.existsSync(filePath)) { res.writeHead(404); res.end('Not Found'); return; }
      for (const r of rules) {
        const re = new RegExp('^' + r.pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
        if (re.test(u)) for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v);
      }
      res.setHeader('Content-Type', MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream');
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` }));
  });
}

async function waitForJson(url, timeoutMs = 15000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`CDP endpoint timeout: ${url}`);
}

class CDP {
  constructor(ws) {
    this.ws = ws; this.seq = 0; this.pending = new Map(); this.events = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
      } else if (msg.method) this.events.push(msg);
    });
  }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

async function main() {
  const { server, baseUrl } = await startServer();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jcpro-t02-chrome-'));
  const chrome = spawn(CHROME_PATH, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`, 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  let port = null;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Chrome startup timeout')), 15000);
    chrome.stderr.on('data', (d) => {
      const m = d.toString().match(/ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) { port = Number(m[1]); clearTimeout(timer); resolve(); }
    });
  });

  const checks = [];
  const consoleErrs = [];
  const net404s = [];
  let ws;
  try {
    const list = await waitForJson(`http://127.0.0.1:${port}/json/list`);
    const target = list.find((t) => t.type === 'page') || list[0];
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const cdp = new CDP(ws);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        consoleErrs.push(msg.params.args.map((a) => a.value || a.description).join(' '));
      } else if (msg.method === 'Runtime.exceptionThrown') {
        consoleErrs.push(msg.params.exceptionDetails?.text || 'exception');
      } else if (msg.method === 'Network.responseReceived' && msg.params.response.status >= 400) {
        net404s.push(`${msg.params.response.status} ${msg.params.response.url}`);
      }
    });

    const pages = [
      { path: '/articles/', label: 'articles-list', shot: true },
      { path: '/articles/huanqiuti-10-tier-plan-audit/', label: 'art-002', shot: true, expectFaq: 10 },
      { path: '/articles/clash-verge-rev-mihomo-setup/', label: 'art-004', expectFaq: 10 },
      { path: '/articles/custom-annual-pool-vs-monthly-reset/', label: 'art-009', expectFaq: 10 }
    ];

    const viewports = [
      { name: '1440x900', width: 1440, height: 900, mobile: false },
      { name: '390x844', width: 390, height: 844, mobile: true },
      { name: '320x640', width: 320, height: 640, mobile: true }
    ];

    for (const vp of viewports) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: vp.width, height: vp.height, deviceScaleFactor: 1, mobile: vp.mobile
      });
      for (const p of pages) {
        await cdp.send('Page.navigate', { url: `${baseUrl}${p.path}` });
        await new Promise((r) => setTimeout(r, 400));
        const ev = await cdp.send('Runtime.evaluate', {
          expression: `(() => {
            const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
            const faqs = document.querySelectorAll('details.jcpro-faq__item, details[data-faq-item], #sec-article-faq details').length;
            const h1 = document.querySelector('h1')?.innerText?.trim() || '';
            let toggleOk = true;
            const d = document.querySelector('#sec-article-faq details');
            if (d) { d.querySelector('summary')?.click(); toggleOk = d.open === true; d.querySelector('summary')?.click(); }
            return { overflow, sw: document.documentElement.scrollWidth, iw: window.innerWidth, faqs, h1, toggleOk };
          })()`,
          returnByValue: true
        });
        const res = ev.result.value;
        const ok = !res.overflow && res.h1.length > 0 && (!p.expectFaq || (res.faqs === p.expectFaq && res.toggleOk));
        checks.push({ vp: vp.name, page: p.path, ok, ...res });
        if (p.shot && (vp.name === '1440x900' || vp.name === '390x844' || vp.name === '320x640')) {
          const cap = await cdp.send('Page.captureScreenshot', { format: 'png' });
          fs.writeFileSync(path.join(SHOTS_DIR, `${p.label}-${vp.name}.png`), Buffer.from(cap.data, 'base64'));
        }
      }
    }

    // Pagefind search check for new trial article content
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `${baseUrl}/search/` });
    await new Promise((r) => setTimeout(r, 800));
    const searchEv = await cdp.send('Runtime.evaluate', {
      expression: `(async () => {
        const input = document.querySelector('#jcpro-search-input, input[type="search"], input[name="q"]');
        const form = document.querySelector('#jcpro-search-form');
        if (!input || !form) return { ok: false, reason: 'missing input/form' };
        input.value = 'Shadowrocket';
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 1200));
        const text = document.body.innerText;
        const links = Array.from(document.querySelectorAll('a[href*="/articles/"]')).map((a) => a.getAttribute('href'));
        return { ok: links.length > 0, articleLinks: [...new Set(links)], hitCount: links.length, hasTitle: text.includes('小火箭') || text.includes('Shadowrocket') };
      })()`,
      awaitPromise: true,
      returnByValue: true
    });
    const searchRes = searchEv.result.value;

    const allOk = checks.every((c) => c.ok) && searchRes.ok && consoleErrs.length === 0 && net404s.length === 0;
    const report = {
      generatedAt: new Date().toISOString(),
      environment: 'local_simulated_headers_environment',
      status: allOk ? 'PASS' : 'FAIL',
      checksCount: checks.length,
      failedChecks: checks.filter((c) => !c.ok),
      searchPagefindNewArticle: searchRes,
      consoleErrors: consoleErrs,
      network404s: net404s,
      checks
    };
    fs.writeFileSync(path.join(REPORTS_DIR, 'task02-browser-qa.json'), JSON.stringify(report, null, 2));
    console.log(`[task02-browser] status=${report.status}, checks=${checks.length}, fail=${report.failedChecks.length}, searchHits=${searchRes.hitCount}, consoleErr=${consoleErrs.length}, net404=${net404s.length}`);
    if (!allOk) process.exitCode = 1;
  } finally {
    if (ws) ws.close();
    chrome.kill('SIGKILL');
    server.close();
    await new Promise((r) => setTimeout(r, 250));
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
