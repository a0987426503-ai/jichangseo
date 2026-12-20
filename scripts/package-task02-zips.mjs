/**
 * 打包 TASK 02 独立交付 ZIP（绝不覆盖 TASK 01 r2 归档 ZIP）：
 *   1. deliverables/2027jichangseo.pro-TASK02-source.zip
 *   2. deliverables/2027jichangseo.pro-TASK02-evidence.zip
 * 输出：deliverables/task02-zip-receipts.json
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const DELIVERABLES_DIR = path.join(ROOT, 'deliverables');
fs.mkdirSync(DELIVERABLES_DIR, { recursive: true });

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').toUpperCase();
}

function copyIfExists(srcRel, stageDir, destRel = srcRel) {
  const src = path.join(ROOT, srcRel);
  if (!fs.existsSync(src)) return 0;
  const st = fs.statSync(src);
  if (st.isFile()) {
    const dst = path.join(stageDir, destRel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    return 1;
  }
  let c = 0;
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    c += copyIfExists(path.posix.join(srcRel.replace(/\\/g, '/'), e.name), stageDir, path.posix.join(destRel.replace(/\\/g, '/'), e.name));
  }
  return c;
}

function listFiles(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(full, base, out);
    else if (e.isFile()) out.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return out.sort();
}

function writeMeta(stageDir, title, desc) {
  const files = listFiles(stageDir);
  const manifest = [`# ${title}`, `# Generated: ${new Date().toISOString()}`, `# gitInitialized: false`, `# Payload: ${files.length}`, ''];
  const sums = [];
  for (const rel of files) {
    const full = path.join(stageDir, rel);
    manifest.push(`${fs.statSync(full).size}\t${rel}`);
    sums.push(`${sha256File(full)}  ${rel}`);
  }
  fs.writeFileSync(path.join(stageDir, 'MANIFEST.txt'), manifest.join('\n') + '\n');
  fs.writeFileSync(path.join(stageDir, 'SHA256SUMS.txt'), sums.join('\n') + '\n');
  fs.writeFileSync(path.join(stageDir, 'README.md'), `# ${title}\n\n${desc}\n\n- 域名：https://2027jichangseo.pro/\n- gitInitialized: false\n- 载荷文件数：${files.length}\n`);
}

function zipStage(stageDir, zipPath) {
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  const ps = `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('${stageDir.replace(/'/g, "''")}', '${zipPath.replace(/'/g, "''")}', [System.IO.Compression.CompressionLevel]::Optimal, $false)`;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { stdio: 'pipe' });
}

function verifyZip(zipPath) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jcpro-t02-verify-'));
  try {
    const ps = `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${zipPath.replace(/'/g, "''")}', '${tmp.replace(/'/g, "''")}')`;
    execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { stdio: 'pipe' });
    const files = listFiles(tmp);
    const totalBytes = files.reduce((s, rel) => s + fs.statSync(path.join(tmp, rel)).size, 0);
    let okCount = 0;
    const mismatches = [];
    for (const line of fs.readFileSync(path.join(tmp, 'SHA256SUMS.txt'), 'utf8').split(/\r?\n/)) {
      const m = line.match(/^([0-9A-Fa-f]{64})\s+(.+)$/);
      if (!m) continue;
      const target = path.join(tmp, m[2]);
      if (!fs.existsSync(target) || sha256File(target) !== m[1].toUpperCase()) mismatches.push(m[2]);
      else okCount++;
    }
    return { ok: mismatches.length === 0 && okCount > 0, entryCount: files.length, extractedTotalBytes: totalBytes, verifiedHashes: okCount, hashMismatches: mismatches };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function main() {
  const specs = [
    {
      name: '2027jichangseo.pro-TASK02-source.zip',
      title: '2027机场精选 Pro — TASK 02 更新后完整源码包',
      desc: '含 TASK 01 r2 全部源码及 TASK 02 新增 10 篇正式试生产文章（100 条 FAQ）、动态文章路由与更新后的索引/站点地图/RSS/LLMs。',
      populate(stage) {
        for (const f of ['package.json', 'package-lock.json', 'astro.config.mjs', 'tsconfig.json', '.gitignore']) copyIfExists(f, stage);
        copyIfExists('src', stage);
        copyIfExists('public', stage);
        copyIfExists('scripts', stage);
      }
    },
    {
      name: '2027jichangseo.pro-TASK02-evidence.zip',
      title: '2027机场精选 Pro — TASK 02 试生产验收证据包',
      desc: '包含 TASK 02 原创性报告、100 条 FAQ 清单、文章元数据清单、全站 QA/SSOT/构建/安全/浏览器日志与专项截图。',
      populate(stage) {
        for (const f of [
          'reports/task02-build.log',
          'reports/task02-originality.json',
          'reports/task02-originality.md',
          'reports/task02-articles-manifest.csv',
          'reports/task02-faqs.md',
          'reports/task02-browser-qa.json',
          'reports/ssot-verify.json',
          'reports/qa-verify.json',
          'reports/sitemap-audit.md',
          'reports/faq-audit.md',
          'reports/url-h1-mapping.csv',
          'reports/secret-scan.json'
        ]) copyIfExists(f, stage);
        copyIfExists('qa/artifacts/task02-screenshots', stage);
      }
    }
  ];

  const packages = [];
  for (const sp of specs) {
    const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'jcpro-t02-stage-'));
    try {
      sp.populate(stage);
      writeMeta(stage, sp.title, sp.desc);
      const zp = path.join(DELIVERABLES_DIR, sp.name);
      zipStage(stage, zp);
      const v = verifyZip(zp);
      const sha = sha256File(zp);
      const bytes = fs.statSync(zp).size;
      packages.push({ file: `deliverables/${sp.name}`, bytes, sha256: sha, ...v, independentExtractVerify: v.ok ? 'PASS' : 'FAIL' });
      console.log(`[t02-zip] ${sp.name}: ${bytes}B, entries=${v.entryCount}, verified=${v.verifiedHashes}, verify=${v.ok ? 'PASS' : 'FAIL'}`);
    } finally {
      fs.rmSync(stage, { recursive: true, force: true });
    }
  }

  const allPass = packages.every((p) => p.independentExtractVerify === 'PASS');
  fs.writeFileSync(path.join(DELIVERABLES_DIR, 'task02-zip-receipts.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    gitInitialized: fs.existsSync(path.join(ROOT, '.git')),
    status: allPass ? 'PASS' : 'FAIL',
    packages
  }, null, 2));
  if (!allPass) process.exit(1);
}

main();
