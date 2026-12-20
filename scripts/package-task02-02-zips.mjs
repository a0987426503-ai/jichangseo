/**
 * 打包 TASK 02-02 独立交付 ZIP（绝不覆盖 TASK 01 r2 或 TASK 02 交付包）：
 *   1. deliverables/2027jichangseo.pro-TASK02-02-source.zip
 *   2. deliverables/2027jichangseo.pro-TASK02-02-qa-evidence.zip
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const DELIVERABLES_DIR = path.join(ROOT, 'deliverables');
fs.mkdirSync(DELIVERABLES_DIR, { recursive: true });

function sha256File(fp) { return crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex').toUpperCase(); }
function copy(srcRel, stage, destRel = srcRel) {
  const src = path.join(ROOT, srcRel); if (!fs.existsSync(src)) return;
  const st = fs.statSync(src);
  if (st.isFile()) { const d = path.join(stage, destRel); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(src, d); return; }
  for (const e of fs.readdirSync(src, { withFileTypes: true })) copy(path.posix.join(srcRel.replace(/\\/g, '/'), e.name), stage, path.posix.join(destRel.replace(/\\/g, '/'), e.name));
}
function listFiles(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(f, base, out); else if (e.isFile()) out.push(path.relative(base, f).replace(/\\/g, '/'));
  }
  return out.sort();
}
function writeMeta(stage, title, desc) {
  const files = listFiles(stage);
  const mf = [`# ${title}`, `# Generated: ${new Date().toISOString()}`, `# gitInitialized: false`, `# Payload: ${files.length}`, ''];
  const sm = [];
  for (const rel of files) { const f = path.join(stage, rel); mf.push(`${fs.statSync(f).size}\t${rel}`); sm.push(`${sha256File(f)}  ${rel}`); }
  fs.writeFileSync(path.join(stage, 'MANIFEST.txt'), mf.join('\n') + '\n');
  fs.writeFileSync(path.join(stage, 'SHA256SUMS.txt'), sm.join('\n') + '\n');
  fs.writeFileSync(path.join(stage, 'README.md'), `# ${title}\n\n${desc}\n\n- 域名：https://2027jichangseo.pro/\n- gitInitialized: false\n- 载荷文件数：${files.length}\n`);
}
function zipAndVerify(stage, zipPath) {
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('${stage.replace(/'/g, "''")}', '${zipPath.replace(/'/g, "''")}', [System.IO.Compression.CompressionLevel]::Optimal, $false)`], { stdio: 'pipe' });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jcpro-t022-v-'));
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${zipPath.replace(/'/g, "''")}', '${tmp.replace(/'/g, "''")}')`], { stdio: 'pipe' });
    const files = listFiles(tmp);
    const totalBytes = files.reduce((s, r) => s + fs.statSync(path.join(tmp, r)).size, 0);
    let okCount = 0; const mismatches = [];
    for (const line of fs.readFileSync(path.join(tmp, 'SHA256SUMS.txt'), 'utf8').split(/\r?\n/)) {
      const m = line.match(/^([0-9A-Fa-f]{64})\s+(.+)$/); if (!m) continue;
      const t = path.join(tmp, m[2]);
      if (!fs.existsSync(t) || sha256File(t) !== m[1].toUpperCase()) mismatches.push(m[2]); else okCount++;
    }
    return { ok: mismatches.length === 0 && okCount > 0, entryCount: files.length, extractedTotalBytes: totalBytes, verifiedHashes: okCount, hashMismatches: mismatches };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

function main() {
  const specs = [
    {
      name: '2027jichangseo.pro-TASK02-02-source.zip',
      title: '2027机场精选 Pro — TASK 02-02 完整源码交付包（第一批 20/20）',
      desc: '含全部既有源码及第一批全部 20 篇正式文章（ART-001 至 ART-020，共 200 条文章 FAQ / 480 条全站 FAQ）。',
      pop(s) { ['package.json', 'package-lock.json', 'astro.config.mjs', 'tsconfig.json', '.gitignore', 'src', 'public', 'scripts'].forEach((f) => copy(f, s)); }
    },
    {
      name: '2027jichangseo.pro-TASK02-02-qa-evidence.zip',
      title: '2027机场精选 Pro — TASK 02-02 独立 QA 证据包',
      desc: '包含 TASK 02-02 构建日志、原创性与互重报告、100 条 FAQ 清单、清单 CSV、全站 QA/SSOT/Sitemap/FAQ/安全/浏览器证据与截图。',
      pop(s) {
        [
          'reports/task02-02-build.log', 'reports/task02-02-originality.json', 'reports/task02-02-originality.md',
          'reports/task02-02-articles-manifest.csv', 'reports/task02-02-faqs.md', 'reports/task02-02-browser-qa.json',
          'reports/ssot-verify.json', 'reports/qa-verify.json', 'reports/sitemap-audit.md', 'reports/faq-audit.md',
          'reports/url-h1-mapping.csv', 'reports/secret-scan.json'
        ].forEach((f) => copy(f, s));
        copy('qa/artifacts/task02-02-screenshots', s);
      }
    }
  ];
  const packages = [];
  for (const sp of specs) {
    const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'jcpro-t022-s-'));
    try {
      sp.pop(stage); writeMeta(stage, sp.title, sp.desc);
      const zp = path.join(DELIVERABLES_DIR, sp.name);
      const v = zipAndVerify(stage, zp);
      const bytes = fs.statSync(zp).size;
      const sha256 = sha256File(zp);
      packages.push({ file: `deliverables/${sp.name}`, bytes, sha256, ...v, independentExtractVerify: v.ok ? 'PASS' : 'FAIL' });
      console.log(`[t02-02-zip] ${sp.name}: ${bytes}B, entries=${v.entryCount}, verified=${v.verifiedHashes}, verify=${v.ok ? 'PASS' : 'FAIL'}`);
    } finally { fs.rmSync(stage, { recursive: true, force: true }); }
  }
  const allPass = packages.every((p) => p.independentExtractVerify === 'PASS');
  fs.writeFileSync(path.join(DELIVERABLES_DIR, 'task02-02-zip-receipts.json'), JSON.stringify({ generatedAt: new Date().toISOString(), gitInitialized: fs.existsSync(path.join(ROOT, '.git')), status: allPass ? 'PASS' : 'FAIL', packages }, null, 2));
  if (!allPass) process.exit(1);
}
main();
