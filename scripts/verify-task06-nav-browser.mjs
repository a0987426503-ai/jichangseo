/**
 * TASK 06-NAV 专项 Chrome CDP 验收：
 * 1. 桌面端 1440x900 与 1040x800：确认 7 个独立导航入口（含「文章精选」「问答中心」）单行整齐呈现、无折行、无溢出
 * 2. 移动端 390x844 与 320x640：打开抽屉菜单，确认含「文章精选」「问答中心」且零横向溢出
 * 3. /articles/：200 篇文章全部可见、分类筛选（品牌对比=47）与关键词检索（OpenClash）正常工作
 * 4. /faq/：/faq-index.json 完整返回 2,280 条唯一问答、来源标签切换、分类下拉与关键词检索均正常、点击展开/收起答案正常
 * 5. /search/：Pagefind 检索正常、0 console error / 0 404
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
const SHOTS_DIR = path.join(ROOT, 'qa', 'artifacts', 'task06-nav-screenshots');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

fs.mkdirSync(REPORTS_DIR, { recursive: true });
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm',
  '.pf_meta': 'application/octet-stream', '.pf_index': 'application/octet-stream',
  '.pf_fragment': 'application/octet-stream', '.pagefind': 'application/octet-stream'
};

function parseHeaders(fp) {
  const r = []; if (!fs.existsSync(fp)) return r; let c = null;
  for (const l of fs.readFileSync(fp, 'utf8').split(/\r?\n/)) {
    const t = l.trim(); if (!t || t.startsWith('#')) continue;
    if (!/^\s+/.test(l)) { c = { p: t, h: {} }; r.push(c); }
    else if (c) { const i = t.indexOf(':'); if (i > 0) c.h[t.slice(0, i).trim()] = t.slice(i + 1).trim(); }
  }
  return r;
}

function startServer() {
  const rules = parseHeaders(HEADERS_FILE);
  return new Promise((res) => {
    const server = http.createServer((req, resp) => {
      const u = (req.url || '/').split('?')[0].split('#')[0];
      let fp = path.join(DIST_DIR, decodeURIComponent(u));
      if (fs.existsSync(fp) && fs.statSync(fp).isDirectory()) fp = path.join(fp, 'index.html');
      if (!fs.existsSync(fp) && !path.extname(u)) fp = path.join(DIST_DIR, decodeURIComponent(u), 'index.html');
      if (!fs.existsSync(fp)) { resp.writeHead(404); resp.end('Not Found'); return; }
      for (const r of rules) {
        const re = new RegExp('^' + r.p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
        if (re.test(u)) for (const [k, v] of Object.entries(r.h)) resp.setHeader(k, v);
      }
      resp.setHeader('Content-Type', MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream');
      fs.createReadStream(fp).pipe(resp);
    });
    server.listen(0, '127.0.0.1', () => res({ server, baseUrl: `http://127.0.0.1:${server.address().port}` }));
  });
}

async function waitJson(url) {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('CDP timeout');
}

class CDP {
  constructor(ws) {
    this.ws = ws; this.seq = 0; this.p = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.p.has(m.id)) {
        const x = this.p.get(m.id); this.p.delete(m.id);
        if (m.error) x.rej(new Error(m.error.message)); else x.res(m.result);
      }
    });
  }
  send(m, params = {}) {
    const id = ++this.seq;
    return new Promise((res, rej) => { this.p.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method: m, params })); });
  }
}

async function main() {
  const { server, baseUrl } = await startServer();
  const profileDir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'jcpro-nav-chrome-'));
  const chrome = spawn(CHROME_PATH, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`, 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let port = null;
  await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('Chrome timeout')), 15000);
    chrome.stderr.on('data', (d) => { const m = d.toString().match(/ws:\/\/127\.0\.0\.1:(\d+)\//); if (m) { port = Number(m[1]); clearTimeout(t); res(); } });
  });

  let ws;
  const consoleErrs = [], net404s = [];
  const results = {};
  try {
    const list = await waitJson(`http://127.0.0.1:${port}/json/list`);
    ws = new WebSocket((list.find((t) => t.type === 'page') || list[0]).webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const cdp = new CDP(ws);
    await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Network.enable');
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrs.push(m.params.args.map((a) => a.value || a.description).join(' '));
      else if (m.method === 'Runtime.exceptionThrown') consoleErrs.push(m.params.exceptionDetails?.text || 'exception');
      else if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) net404s.push(`${m.params.response.status} ${m.params.response.url}`);
    });

    // 1. Verify /faq-index.json direct HTTP
    const faqIdxResp = await fetch(`${baseUrl}/faq-index.json`);
    const faqIdxJson = await faqIdxResp.json();
    const faqSrcCounts = faqIdxJson.reduce((m, x) => { m[x.src] = (m[x.src] || 0) + 1; return m; }, {});
    results.faqIndexJson = {
      status: faqIdxResp.status,
      totalEntries: faqIdxJson.length,
      uniqueQuestions: new Set(faqIdxJson.map((x) => x.q.trim())).size,
      bySource: faqSrcCounts,
      ok: faqIdxResp.status === 200 && faqIdxJson.length === 2280 && new Set(faqIdxJson.map((x) => x.q.trim())).size === 2280
    };

    // 2. Desktop nav checks (1440x900 and 1040x800)
    results.desktopNav = [];
    for (const vp of [{ name: '1440x900', w: 1440, h: 900, shot: true }, { name: '1040x800', w: 1040, h: 800, shot: false }]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: 1, mobile: false });
      await cdp.send('Page.navigate', { url: `${baseUrl}/` });
      await new Promise((r) => setTimeout(r, 350));
      const r = (await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const links = Array.from(document.querySelectorAll('.jcpro-nav__link')).map(a => ({ text: a.textContent.trim(), href: a.getAttribute('href'), h: a.getBoundingClientRect().height, top: Math.round(a.getBoundingClientRect().top) }));
          const tops = new Set(links.map(l => l.top));
          const headerOverflow = document.querySelector('.jcpro-header').scrollWidth > window.innerWidth + 1;
          const docOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
          const hasArticles = links.some(l => l.text === '文章精选' && l.href === '/articles/');
          const hasFaq = links.some(l => l.text === '问答中心' && l.href === '/faq/');
          return { count: links.length, singleRow: tops.size === 1, headerOverflow, docOverflow, hasArticles, hasFaq, links };
        })()`,
        returnByValue: true
      })).result.value;
      results.desktopNav.push({ vp: vp.name, ok: r.count === 7 && r.singleRow && !r.headerOverflow && !r.docOverflow && r.hasArticles && r.hasFaq, ...r });
      if (vp.shot) {
        const cap = await cdp.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(SHOTS_DIR, 'home-1440x900.png'), Buffer.from(cap.data, 'base64'));
      }
    }

    // 3. Mobile nav drawer checks (390x844 and 320x640)
    results.mobileNav = [];
    for (const vp of [{ name: '390x844', w: 390, h: 844, shotDrawer: true }, { name: '320x640', w: 320, h: 640, shotDrawer: true }]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: 1, mobile: true });
      await cdp.send('Page.navigate', { url: `${baseUrl}/` });
      await new Promise((r) => setTimeout(r, 350));
      const r = (await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const btn = document.querySelector('[data-menu-toggle]');
          btn.click();
          const drawer = document.querySelector('#jcpro-mobile-drawer');
          const links = Array.from(drawer.querySelectorAll('a')).map(a => ({ text: a.textContent.trim(), href: a.getAttribute('href') }));
          const hasArticles = links.some(l => l.text === '文章精选' && l.href === '/articles/');
          const hasFaq = links.some(l => l.text === '问答中心' && l.href === '/faq/');
          const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
          return { open: !drawer.hidden, linkCount: links.length, hasArticles, hasFaq, overflow, sw: document.documentElement.scrollWidth, iw: window.innerWidth, links };
        })()`,
        returnByValue: true
      })).result.value;
      results.mobileNav.push({ vp: vp.name, ok: r.open && r.hasArticles && r.hasFaq && !r.overflow && r.linkCount === 8, ...r });
      if (vp.shotDrawer) {
        const cap = await cdp.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(SHOTS_DIR, `home-drawer-${vp.name}.png`), Buffer.from(cap.data, 'base64'));
      }
    }

    // 4. /articles/ directory check (200 cards, category filter, keyword search, 1440/390/320 overflow)
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `${baseUrl}/articles/` });
    await new Promise((r) => setTimeout(r, 400));
    const artCap = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS_DIR, 'articles-1440x900.png'), Buffer.from(artCap.data, 'base64'));
    const artRes = (await cdp.send('Runtime.evaluate', {
      expression: `(() => {
        const cards = document.querySelectorAll('[data-art-card]');
        const total = cards.length;
        const catBtn = Array.from(document.querySelectorAll('[data-art-cat]')).find(b => b.getAttribute('data-art-cat') === '品牌对比');
        catBtn.click();
        const afterCat = Array.from(cards).filter(c => !c.hidden).length;
        document.getElementById('jcpro-art-reset').click();
        const input = document.getElementById('jcpro-art-search');
        input.value = 'OpenClash';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const afterSearch = Array.from(cards).filter(c => !c.hidden).length;
        document.getElementById('jcpro-art-reset').click();
        const afterReset = Array.from(cards).filter(c => !c.hidden).length;
        const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
        return { total, afterCat, afterSearch, afterReset, overflow, ok: total === 200 && afterCat === 47 && afterSearch >= 1 && afterReset === 200 && !overflow };
      })()`,
      returnByValue: true
    })).result.value;
    results.articlesDirectory = artRes;

    // 5. /faq/ full 2280 interactive directory check + screenshots
    await cdp.send('Page.navigate', { url: `${baseUrl}/faq/` });
    await new Promise((r) => setTimeout(r, 900));
    const faqCap = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS_DIR, 'faq-1440x900.png'), Buffer.from(faqCap.data, 'base64'));
    const faqRes = (await cdp.send('Runtime.evaluate', {
      expression: `(async () => {
        const statusText = document.getElementById('jcpro-allfaq-status').textContent;
        const page1Count = document.querySelectorAll('#jcpro-allfaq-list details').length;
        const first = document.querySelector('#jcpro-allfaq-list details');
        first.querySelector('summary').click();
        const openOk = first.open === true;
        first.querySelector('summary').click();
        const closeOk = first.open === false;
        // Source tab: 品牌档案
        document.querySelector('[data-faq-src="brand"]').click();
        const brandStatus = document.getElementById('jcpro-allfaq-status').textContent;
        // Reset & keyword search across all 2280 FAQs
        document.getElementById('jcpro-allfaq-reset').click();
        const input = document.getElementById('jcpro-allfaq-search');
        input.value = 'HQ66';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise(r => setTimeout(r, 260));
        const searchStatus = document.getElementById('jcpro-allfaq-status').textContent;
        const searchHits = document.querySelectorAll('#jcpro-allfaq-list details').length;
        document.getElementById('jcpro-allfaq-reset').click();
        const overflow1440 = document.documentElement.scrollWidth > window.innerWidth + 1;
        return { statusText, page1Count, openOk, closeOk, brandStatus, searchStatus, searchHits, overflow1440,
          ok: statusText.includes('2280') && page1Count === 40 && openOk && closeOk && brandStatus.includes('200') && searchHits >= 1 && !overflow1440 };
      })()`,
      awaitPromise: true,
      returnByValue: true
    })).result.value;
    results.faqCenter1440 = faqRes;

    // 390px and 320px overflow check on /articles/ and /faq/
    results.mobilePagesOverflow = [];
    for (const vp of [{ name: '390x844', w: 390, h: 844 }, { name: '320x640', w: 320, h: 640 }]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: 1, mobile: true });
      for (const pg of ['/articles/', '/faq/']) {
        await cdp.send('Page.navigate', { url: `${baseUrl}${pg}` });
        await new Promise((r) => setTimeout(r, 500));
        const ov = (await cdp.send('Runtime.evaluate', {
          expression: `({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 })`,
          returnByValue: true
        })).result.value;
        results.mobilePagesOverflow.push({ vp: vp.name, page: pg, ...ov, ok: !ov.overflow });
        if (vp.name === '320x640') {
          const cap = await cdp.send('Page.captureScreenshot', { format: 'png' });
          fs.writeFileSync(path.join(SHOTS_DIR, `${pg === '/faq/' ? 'faq' : 'articles'}-320x640.png`), Buffer.from(cap.data, 'base64'));
        }
      }
    }

    // 6. Pagefind quick check
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `${baseUrl}/search/` });
    await new Promise((r) => setTimeout(r, 700));
    const pfRes = (await cdp.send('Runtime.evaluate', {
      expression: `(async () => {
        const input = document.querySelector('#jcpro-search-input, input[type="search"]');
        const form = document.querySelector('#jcpro-search-form');
        input.value = '问答中心';
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await new Promise(r => setTimeout(r, 1100));
        const links = [...new Set(Array.from(document.querySelectorAll('main a[href^="/"]')).map(a => a.getAttribute('href')))];
        return { hitCount: links.length, hasFaq: links.includes('/faq/'), ok: links.length > 0 };
      })()`,
      awaitPromise: true,
      returnByValue: true
    })).result.value;
    results.pagefind = pfRes;

    const allOk =
      results.faqIndexJson.ok &&
      results.desktopNav.every((x) => x.ok) &&
      results.mobileNav.every((x) => x.ok) &&
      results.articlesDirectory.ok &&
      results.faqCenter1440.ok &&
      results.mobilePagesOverflow.every((x) => x.ok) &&
      results.pagefind.ok &&
      consoleErrs.length === 0 &&
      net404s.length === 0;

    const report = {
      generatedAt: new Date().toISOString(),
      environment: 'local_simulated_headers_environment',
      status: allOk ? 'PASS' : 'FAIL',
      consoleErrors: consoleErrs,
      network404s: net404s,
      results
    };
    fs.writeFileSync(path.join(REPORTS_DIR, 'task06-nav-browser-qa.json'), JSON.stringify(report, null, 2));
    console.log(`[t06-nav-browser] status=${report.status}, desktop=${results.desktopNav.every(x=>x.ok)}, mobile=${results.mobileNav.every(x=>x.ok)}, articles=${results.articlesDirectory.ok}, faq2280=${results.faqCenter1440.ok}, mobileOv=${results.mobilePagesOverflow.every(x=>x.ok)}, pf=${results.pagefind.ok}, errs=${consoleErrs.length}, n404=${net404s.length}`);
    if (!allOk) process.exitCode = 1;
  } finally {
    if (ws) ws.close();
    chrome.kill('SIGKILL');
    server.close();
    await new Promise((r) => setTimeout(r, 250));
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
