/**
 * 打包 TASK 06-NAV 独立交付 ZIP（绝不覆盖历史 TASK 01–06 包）
 *   1. deliverables/2027jichangseo.pro-TASK06-NAV-source.zip
 *   2. deliverables/2027jichangseo.pro-TASK06-NAV-qa-evidence.zip
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const DELIVERABLES_DIR = path.join(ROOT, 'deliverables');
fs.mkdirSync(DELIVERABLES_DIR, { recursive: true });
const sha256 = (fp) => crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex').toUpperCase();

function copy(srcRel, stage, destRel = srcRel) {
  const src = path.join(ROOT, srcRel); if (!fs.existsSync(src)) return;
  const st = fs.statSync(src);
  if (st.isFile()) { const d = path.join(stage, destRel); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(src, d); return; }
  for (const e of fs.readdirSync(src, { withFileTypes: true })) copy(path.posix.join(srcRel.replace(/\\/g, '/'), e.name), stage, path.posix.join(destRel.replace(/\\/g, '/'), e.name));
}
function listFiles(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) listFiles(f, base, out); else if (e.isFile()) out.push(path.relative(base, f).replace(/\\/g, '/')); }
  return out.sort();
}
function writeMeta(stage, title, desc) {
  const files = listFiles(stage);
  const mf = [`# ${title}`, `# Generated: ${new Date().toISOString()}`, `# Payload: ${files.length}`, ''];
  const sm = [];
  for (const rel of files) { const f = path.join(stage, rel); mf.push(`${fs.statSync(f).size}\t${rel}`); sm.push(`${sha256(f)}  ${rel}`); }
  fs.writeFileSync(path.join(stage, 'MANIFEST.txt'), mf.join('\n') + '\n');
  fs.writeFileSync(path.join(stage, 'SHA256SUMS.txt'), sm.join('\n') + '\n');
  fs.writeFileSync(path.join(stage, 'README.md'), `# ${title}\n\n${desc}\n\n- 域名：https://2027jichangseo.pro/\n- 载荷文件数：${files.length}\n`);
}
function zipAndVerify(stage, zipPath) {
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('${stage.replace(/'/g, "''")}', '${zipPath.replace(/'/g, "''")}', [System.IO.Compression.CompressionLevel]::Optimal, $false)`], { stdio: 'pipe' });
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'jcpro-nav-v-'));
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${zipPath.replace(/'/g, "''")}', '${tmp.replace(/'/g, "''")}')`], { stdio: 'pipe' });
    const files = listFiles(tmp);
    const totalBytes = files.reduce((s, r) => s + fs.statSync(path.join(tmp, r)).size, 0);
    let okCount = 0; const mismatches = [];
    for (const line of fs.readFileSync(path.join(tmp, 'SHA256SUMS.txt'), 'utf8').split(/\r?\n/)) {
      const m = line.match(/^([0-9A-Fa-f]{64})\s+(.+)$/); if (!m) continue;
      const t = path.join(tmp, m[2]);
      if (!fs.existsSync(t) || sha256(t) !== m[1].toUpperCase()) mismatches.push(m[2]); else okCount++;
    }
    return { ok: mismatches.length === 0 && okCount > 0, entryCount: files.length, extractedTotalBytes: totalBytes, verifiedHashes: okCount, hashMismatches: mismatches };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

function main() {
  const specs = [
    {
      name: '2027jichangseo.pro-TASK06-NAV-source.zip',
      title: '2027机场精选 Pro — TASK 06-NAV 导航整改版完整源码包',
      desc: '新增「文章精选」(/articles/) 与「问答中心」(/faq/) 独立导航入口、200 篇分类与检索、全站 2,280 条 FAQ 实时检索库 (/faq-index.json)。',
      pop(s) { ['package.json', 'package-lock.json', 'astro.config.mjs', 'tsconfig.json', '.gitignore', 'src', 'public', 'scripts'].forEach((f) => copy(f, s)); }
    },
    {
      name: '2027jichangseo.pro-TASK06-NAV-qa-evidence.zip',
      title: '2027机场精选 Pro — TASK 06-NAV 整改 QA 与独立构建证据包',
      desc: '包含 TASK 06-NAV 构建日志、全站 QA/SSOT/安全/浏览器实测报告、独立干净目录复验报告与桌面/320px/390px 截图。',
      pop(s) {
        [
          'reports/task06-nav-build.log', 'reports/task06-nav-browser-qa.json',
          'reports/task06-nav-clean-build.json', 'reports/qa-verify.json',
          'reports/ssot-verify.json', 'reports/sitemap-audit.md',
          'reports/faq-audit.md', 'reports/secrets-scan.json'
        ].forEach((f) => copy(f, s));
        copy('qa/artifacts/task06-nav-screenshots', s);
      }
    }
  ];
  const packages = [];
  for (const sp of specs) {
    const stage = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'jcpro-nav-s-'));
    try {
      sp.pop(stage); writeMeta(stage, sp.title, sp.desc);
      const zp = path.join(DELIVERABLES_DIR, sp.name);
      const v = zipAndVerify(stage, zp); const bytes = fs.statSync(zp).size; const sha = sha256(zp);
      packages.push({ file: `deliverables/${sp.name}`, bytes, sha256: sha, ...v, independentExtractVerify: v.ok ? 'PASS' : 'FAIL' });
      console.log(`[t06-nav-zip] ${sp.name}: ${bytes}B, entries=${v.entryCount}, verified=${v.verifiedHashes}, verify=${v.ok ? 'PASS' : 'FAIL'}`);
    } finally { fs.rmSync(stage, { recursive: true, force: true }); }
  }
  const allPass = packages.every((p) => p.independentExtractVerify === 'PASS');
  fs.writeFileSync(path.join(DELIVERABLES_DIR, 'task06-nav-zip-receipts.json'), JSON.stringify({ generatedAt: new Date().toISOString(), status: allPass ? 'PASS' : 'FAIL', packages }, null, 2));
  if (!allPass) process.exit(1);
}
main();
