/**
 * 打包 TASK 06 最终交付 ZIP（保留 TASK 01–05 全部历史包不覆盖）：
 *   1. deliverables/2027jichangseo.pro-TASK06-source.zip（原样复核后重封独立交付）
 *   2. deliverables/2027jichangseo.pro-TASK06-qa-evidence.zip
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd(), DELIVERABLES_DIR = path.join(ROOT, 'deliverables');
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
  const mf = [`# ${title}`, `# Generated: ${new Date().toISOString()}`, `# gitInitialized: false`, `# Payload: ${files.length}`, ''];
  const sm = [];
  for (const rel of files) { const f = path.join(stage, rel); mf.push(`${fs.statSync(f).size}\t${rel}`); sm.push(`${sha256(f)}  ${rel}`); }
  fs.writeFileSync(path.join(stage, 'MANIFEST.txt'), mf.join('\n') + '\n');
  fs.writeFileSync(path.join(stage, 'SHA256SUMS.txt'), sm.join('\n') + '\n');
  fs.writeFileSync(path.join(stage, 'README.md'), `# ${title}\n\n${desc}\n\n- 域名：https://2027jichangseo.pro/\n- gitInitialized: false\n- 载荷文件数：${files.length}\n`);
}
function zipAndVerify(stage, zipPath) {
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('${stage.replace(/'/g, "''")}', '${zipPath.replace(/'/g, "''")}', [System.IO.Compression.CompressionLevel]::Optimal, $false)`], { stdio: 'pipe' });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jcpro-t06-v-'));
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
    { name: '2027jichangseo.pro-TASK06-source.zip', title: '2027机场精选 Pro — TASK 06 最终独立构建复验源码包', desc: '通过独立干净目录 npm ci + check + typecheck + build 全量复验的完整源码包（与 TASK 05 基线一致）。', pop(s) { ['package.json', 'package-lock.json', 'astro.config.mjs', 'tsconfig.json', '.gitignore', 'src', 'public', 'scripts'].forEach((f) => copy(f, s)); } },
    { name: '2027jichangseo.pro-TASK06-qa-evidence.zip', title: '2027机场精选 Pro — TASK 06 独立构建 QA 与部署准备证据包', desc: '含全部 9 份 TASK 06 报告、独立构建日志、Cloudflare Pages 配置说明与真实浏览器截图。', pop(s) { ['reports/task06-independent-build-report.md', 'reports/task06-build.log', 'reports/task06-file-integrity.json', 'reports/task06-page-inventory.json', 'reports/task06-sitemap-audit.md', 'reports/task06-pagefind-audit.md', 'reports/task06-browser-qa.json', 'reports/task06-cloudflare-deployment-guide.md', 'reports/task06-final-acceptance.json', 'reports/task06-secrets-scan.json'].forEach((f) => copy(f, s)); copy('qa/artifacts/task06-screenshots', s); } }
  ];
  const packages = [];
  for (const sp of specs) {
    const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'jcpro-t06-s-'));
    try {
      sp.pop(stage); writeMeta(stage, sp.title, sp.desc);
      const zp = path.join(DELIVERABLES_DIR, sp.name);
      const v = zipAndVerify(stage, zp); const bytes = fs.statSync(zp).size; const sha = sha256(zp);
      packages.push({ file: `deliverables/${sp.name}`, bytes, sha256: sha, ...v, independentExtractVerify: v.ok ? 'PASS' : 'FAIL' });
      console.log(`[t06-zip] ${sp.name}: ${bytes}B, entries=${v.entryCount}, verified=${v.verifiedHashes}, verify=${v.ok ? 'PASS' : 'FAIL'}`);
    } finally { fs.rmSync(stage, { recursive: true, force: true }); }
  }
  const allPass = packages.every((p) => p.independentExtractVerify === 'PASS');
  fs.writeFileSync(path.join(DELIVERABLES_DIR, 'task06-zip-receipts.json'), JSON.stringify({ generatedAt: new Date().toISOString(), gitInitialized: fs.existsSync(path.join(ROOT, '.git')), status: allPass ? 'PASS' : 'FAIL', packages }, null, 2));
  if (!allPass) process.exit(1);
}
main();
