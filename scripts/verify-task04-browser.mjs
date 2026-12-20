/**
 * TASK 04 专项 Chrome CDP 验收（/articles/ + 跨 10 分片抽检 5 篇新文章 + Pagefind 检索 + 320px/1440px）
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
const SHOTS_DIR = path.join(ROOT, 'qa', 'artifacts', 'task04-screenshots');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
fs.mkdirSync(REPORTS_DIR, { recursive: true });
fs.mkdirSync(SHOTS_DIR, { recursive: true });
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.xml': 'application/xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm', '.pf_meta': 'application/octet-stream', '.pf_index': 'application/octet-stream', '.pf_fragment': 'application/octet-stream', '.pagefind': 'application/octet-stream' };

function parseHeaders(fp) { const r = []; if (!fs.existsSync(fp)) return r; let c = null; for (const l of fs.readFileSync(fp, 'utf8').split(/\r?\n/)) { const t = l.trim(); if (!t || t.startsWith('#')) continue; if (!/^\s+/.test(l)) { c = { p: t, h: {} }; r.push(c); } else if (c) { const i = t.indexOf(':'); if (i > 0) c.h[t.slice(0, i).trim()] = t.slice(i + 1).trim(); } } return r; }
function startServer() {
  const rules = parseHeaders(HEADERS_FILE);
  return new Promise((res) => {
    const server = http.createServer((req, resp) => {
      const u = (req.url || '/').split('?')[0].split('#')[0];
      let fp = path.join(DIST_DIR, decodeURIComponent(u));
      if (fs.existsSync(fp) && fs.statSync(fp).isDirectory()) fp = path.join(fp, 'index.html');
      if (!fs.existsSync(fp) && !path.extname(u)) fp = path.join(DIST_DIR, decodeURIComponent(u), 'index.html');
      if (!fs.existsSync(fp)) { resp.writeHead(404); resp.end('Not Found'); return; }
      for (const r of rules) { const re = new RegExp('^' + r.p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'); if (re.test(u)) for (const [k, v] of Object.entries(r.h)) resp.setHeader(k, v); }
      resp.setHeader('Content-Type', MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream');
      fs.createReadStream(fp).pipe(resp);
    });
    server.listen(0, '127.0.0.1', () => res({ server, baseUrl: `http://127.0.0.1:${server.address().port}` }));
  });
}
async function waitJson(url) { for (let i = 0; i < 100; i++) { try { const r = await fetch(url); if (r.ok) return await r.json(); } catch {} await new Promise((r) => setTimeout(r, 150)); } throw new Error('timeout'); }
class CDP {
  constructor(ws) { this.ws = ws; this.seq = 0; this.p = new Map(); ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && this.p.has(m.id)) { const x = this.p.get(m.id); this.p.delete(m.id); if (m.error) x.rej(new Error(m.error.message)); else x.res(m.result); } }); }
  send(m, params = {}) { const id = ++this.seq; return new Promise((res, rej) => { this.p.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method: m, params })); }); }
}

async function main() {
  const { server, baseUrl } = await startServer();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jcpro-t04-chrome-'));
  const chrome = spawn(CHROME_PATH, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=0', `--user-data-dir=${profileDir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let port = null;
  await new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timeout')), 15000); chrome.stderr.on('data', (d) => { const m = d.toString().match(/ws:\/\/127\.0\.0\.1:(\d+)\//); if (m) { port = Number(m[1]); clearTimeout(t); res(); } }); });
  let ws; const errs = [], n404 = [], checks = [];
  try {
    const list = await waitJson(`http://127.0.0.1:${port}/json/list`);
    ws = new WebSocket((list.find((t) => t.type === 'page') || list[0]).webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const cdp = new CDP(ws);
    await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Network.enable');
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errs.push(m.params.args.map((a) => a.value || a.description).join(' '));
      else if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails?.text || 'exception');
      else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) n404.push(`${m.params.response.status} ${m.params.response.url}`);
    });
    const pages = [
      { path: '/articles/', label: 'articles-140', shot: true },
      { path: '/articles/huanqiuti-vs-dalaoyun-analysis/', label: 'art-041', expectFaq: 10 },
      { path: '/articles/openclash-router-deployment-notes/', label: 'art-069', expectFaq: 10 },
      { path: '/articles/traffic-multiplier-billing-math/', label: 'art-085', expectFaq: 10, shot: true },
      { path: '/articles/coupon-code-rules-13-brands-audit/', label: 'art-113', expectFaq: 10 },
      { path: '/articles/redact-sensitive-proxy-debug-log/', label: 'art-140', expectFaq: 10 }
    ];
    for (const vp of [{ name: '1440x900', width: 1440, height: 900, mobile: false }, { name: '320x640', width: 320, height: 640, mobile: true }]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: 1, mobile: vp.mobile });
      for (const p of pages) {
        await cdp.send('Page.navigate', { url: `${baseUrl}${p.path}` });
        await new Promise((r) => setTimeout(r, 350));
        const res = (await cdp.send('Runtime.evaluate', { expression: `(() => { const overflow = document.documentElement.scrollWidth > window.innerWidth + 1; const faqs = document.querySelectorAll('#sec-article-faq details').length; const h1 = document.querySelector('h1')?.innerText?.trim() || ''; let toggleOk = true; const d = document.querySelector('#sec-article-faq details'); if (d) { d.querySelector('summary')?.click(); toggleOk = d.open === true; d.querySelector('summary')?.click(); } return { overflow, sw: document.documentElement.scrollWidth, iw: window.innerWidth, faqs, h1, toggleOk }; })()`, returnByValue: true })).result.value;
        checks.push({ vp: vp.name, page: p.path, ok: !res.overflow && res.h1.length > 0 && (!p.expectFaq || (res.faqs === p.expectFaq && res.toggleOk)), ...res });
        if (p.shot) { const cap = await cdp.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(SHOTS_DIR, `${p.label}-${vp.name}.png`), Buffer.from(cap.data, 'base64')); }
      }
    }
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `${baseUrl}/search/` });
    await new Promise((r) => setTimeout(r, 700));
    const searchRes = (await cdp.send('Runtime.evaluate', { expression: `(async () => { const input = document.querySelector('#jcpro-search-input, input[type="search"]'); const form = document.querySelector('#jcpro-search-form'); input.value = 'OpenClash软路由'; form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await new Promise(r => setTimeout(r, 1200)); const links = [...new Set(Array.from(document.querySelectorAll('a[href*="/articles/"]')).map(a => a.getAttribute('href')))]; return { ok: links.some(l => l.includes('openclash-router-deployment-notes')), links, hitCount: links.length }; })()`, awaitPromise: true, returnByValue: true })).result.value;

    const ok = checks.every((c) => c.ok) && searchRes.ok && errs.length === 0 && n404.length === 0;
    const report = { generatedAt: new Date().toISOString(), environment: 'local_simulated_headers_environment', status: ok ? 'PASS' : 'FAIL', checksCount: checks.length, failedChecks: checks.filter((c) => !c.ok), searchPagefind: searchRes, consoleErrors: errs, network404s: n404, checks };
    fs.writeFileSync(path.join(REPORTS_DIR, 'task04-browser-qa.json'), JSON.stringify(report, null, 2));
    console.log(`[t04-browser] status=${report.status}, checks=${checks.length}, fail=${report.failedChecks.length}, searchOk=${searchRes.ok}(${searchRes.hitCount}), consoleErr=${errs.length}, net404=${n404.length}`);
    if (!ok) process.exitCode = 1;
  } finally {
    if (ws) ws.close(); chrome.kill('SIGKILL'); server.close();
    await new Promise((r) => setTimeout(r, 250)); try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
