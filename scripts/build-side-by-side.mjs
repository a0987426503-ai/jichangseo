/**
 * 合成 TOP 10 最相似历史站与当前站的并排视觉对照图（桌面 + 移动）
 * 依赖：Node 24 原生 WebSocket + 本地 Chrome headless <canvas>（零第三方依赖）
 * 输出：
 *   qa/artifacts/visual-diff/top1-5-side-by-side.png
 *   qa/artifacts/visual-diff/top6-10-side-by-side.png
 *   qa/artifacts/visual-diff/top1-5-mobile-side-by-side.png
 *   qa/artifacts/visual-diff/top6-10-mobile-side-by-side.png
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const VDIFF_JSON = path.join(ROOT, 'reports', 'visual-diff.json');
const OUT_DIR = path.join(ROOT, 'qa', 'artifacts', 'visual-diff');
const CUR_SHOT_DIR = path.join(ROOT, 'qa', 'artifacts', 'screenshots');
const HIST_SHOT_ROOT = 'd:\\公司赞助\\tizipaihang2027.click\\qa\\artifacts\\historical-screenshots';
const DELTA_SHOT_ROOT = path.join(ROOT, 'qa', 'baseline', 'delta-screenshots');
const CHROME_PATH = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

fs.mkdirSync(OUT_DIR, { recursive: true });

function findHistScreenshot(siteName, filename) {
  const deltaPath = path.join(DELTA_SHOT_ROOT, siteName, filename);
  if (fs.existsSync(deltaPath)) return deltaPath;
  const histPath = path.join(HIST_SHOT_ROOT, siteName, filename);
  if (fs.existsSync(histPath)) return histPath;
  return null;
}

function toDataUrl(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const buf = fs.readFileSync(filePath);
  return `data:image/png;base64,${buf.toString('base64')}`;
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jcpro-sbs-'));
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

function buildCompositeHtml(title, rows, mode) {
  const isMobile = mode === 'mobile';
  const imgW = isMobile ? 280 : 620;
  const imgH = isMobile ? 606 : 388;
  const cards = rows
    .map(
      (r) => `
      <div class="row">
        <div class="row-head">
          <span class="rank">#${r.rank}</span>
          <span class="site">${r.siteName}</span>
          <span class="score">算法相似度 ${r.similarityPercent}%</span>
        </div>
        <div class="pair">
          <figure>
            <figcaption>当前站 · 2027jichangseo.pro</figcaption>
            ${r.currentSrc ? `<img src="${r.currentSrc}" width="${imgW}" height="${imgH}" />` : '<div class="missing">缺失当前截图</div>'}
          </figure>
          <figure>
            <figcaption>对照历史站 · ${r.siteName}</figcaption>
            ${r.histSrc ? `<img src="${r.histSrc}" width="${imgW}" height="${imgH}" />` : '<div class="missing">缺失历史截图</div>'}
          </figure>
        </div>
      </div>`
    )
    .join('\n');

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #E3E8EA; color: #161B20; font-family: "PingFang SC", "Microsoft YaHei", sans-serif; padding: 20px; width: ${isMobile ? 660 : 1340}px; }
  h1 { font-size: 20px; margin-bottom: 14px; border-bottom: 2px solid #161B20; padding-bottom: 8px; }
  .row { background: #FAFBFC; border: 1px solid #C9D1D6; margin-bottom: 16px; padding: 12px; }
  .row-head { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; font-weight: 700; font-size: 14px; }
  .rank { background: #B83A2D; color: #fff; padding: 2px 8px; font-family: monospace; }
  .score { margin-left: auto; color: #1E5C6B; font-family: monospace; }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  figure figcaption { font-size: 12px; color: #4A5560; margin-bottom: 4px; font-weight: 600; }
  img { display: block; width: 100%; height: auto; border: 1px solid #C9D1D6; object-fit: cover; object-position: top; }
  .missing { width: 100%; height: ${imgH}px; background: #DDE3E6; display: flex; align-items: center; justify-content: center; color: #4A5560; }
</style></head>
<body>
  <h1>${title}</h1>
  ${cards}
</body></html>`;
}

async function renderComposite(cdp, html, outFile, width) {
  const srv = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  try {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url });
    await new Promise((r) => setTimeout(r, 800));
    const hRes = await cdp.send('Runtime.evaluate', {
      expression: 'Math.ceil(document.body.getBoundingClientRect().height) + 40',
      returnByValue: true
    });
    const height = Math.max(800, Number(hRes?.result?.value || 1000));
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await new Promise((r) => setTimeout(r, 300));
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: true });
    const outPath = path.join(OUT_DIR, outFile);
    fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
    return { outFile, width, height, bytes: fs.statSync(outPath).size };
  } finally {
    srv.close();
  }
}

async function main() {
  if (!fs.existsSync(VDIFF_JSON)) {
    console.error('[side-by-side] BLOCKED: reports/visual-diff.json missing');
    process.exit(1);
  }
  const vdiff = JSON.parse(fs.readFileSync(VDIFF_JSON, 'utf8'));
  const top10 = (vdiff.top10MostSimilar || []).slice(0, 10);
  if (!top10.length) {
    console.error('[side-by-side] BLOCKED: top10MostSimilar empty');
    process.exit(1);
  }

  const curDesktopSrc = toDataUrl(path.join(CUR_SHOT_DIR, 'desktop-1440.png'));
  const curMobileSrc = toDataUrl(path.join(CUR_SHOT_DIR, 'mobile-390.png'));

  const makeRows = (slice, startRank, mode) =>
    slice.map((item, i) => ({
      rank: startRank + i,
      siteName: item.siteName,
      similarityPercent: item.similarityPercent,
      currentSrc: mode === 'mobile' ? curMobileSrc : curDesktopSrc,
      histSrc: toDataUrl(findHistScreenshot(item.siteName, mode === 'mobile' ? 'mobile-390.png' : 'desktop-1440.png'))
    }));

  const chrome = await launchChrome();
  const cdp = new CdpClient(chrome.wsUrl);
  const outputs = [];
  try {
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    outputs.push(await renderComposite(
      cdp,
      buildCompositeHtml('2027jichangseo.pro — 桌面端 TOP 1–5 最相似历史站并排对照', makeRows(top10.slice(0, 5), 1, 'desktop'), 'desktop'),
      'top1-5-side-by-side.png',
      1340
    ));
    outputs.push(await renderComposite(
      cdp,
      buildCompositeHtml('2027jichangseo.pro — 桌面端 TOP 6–10 最相似历史站并排对照', makeRows(top10.slice(5, 10), 6, 'desktop'), 'desktop'),
      'top6-10-side-by-side.png',
      1340
    ));
    outputs.push(await renderComposite(
      cdp,
      buildCompositeHtml('2027jichangseo.pro — 移动端 TOP 1–5 最相似历史站并排对照', makeRows(top10.slice(0, 5), 1, 'mobile'), 'mobile'),
      'top1-5-mobile-side-by-side.png',
      660
    ));
    outputs.push(await renderComposite(
      cdp,
      buildCompositeHtml('2027jichangseo.pro — 移动端 TOP 6–10 最相似历史站并排对照', makeRows(top10.slice(5, 10), 6, 'mobile'), 'mobile'),
      'top6-10-mobile-side-by-side.png',
      660
    ));
  } finally {
    cdp.close();
    await chrome.shutdown();
  }

  console.log('[side-by-side] DONE:', JSON.stringify(outputs));
}

main().catch((err) => {
  console.error('[side-by-side] FAILED:', err);
  process.exit(1);
});
