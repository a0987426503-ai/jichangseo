/**
 * 生成并独立解压验证 3 个 TASK 01 交付 ZIP 包：
 *   1. deliverables/2027jichangseo.pro-TASK01-source.zip
 *   2. deliverables/2027jichangseo.pro-TASK01-visual-evidence.zip
 *   3. deliverables/2027jichangseo.pro-TASK01-qa-evidence.zip
 * 每个 ZIP 均内置 README.md、MANIFEST.txt、SHA256SUMS.txt，
 * 并在独立临时目录解压逐文件校验 SHA-256 与字节数，结果写入 deliverables/zip-receipts.json。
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
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex').toUpperCase();
}

function copyIfExists(srcRel, stageDir, destRel = srcRel, excludeFn = null) {
  const src = path.join(ROOT, srcRel);
  if (!fs.existsSync(src)) return 0;
  const stat = fs.statSync(src);
  if (stat.isFile()) {
    if (excludeFn && excludeFn(srcRel)) return 0;
    const dst = path.join(stageDir, destRel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    return 1;
  }
  let count = 0;
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const childRel = path.posix.join(srcRel.replace(/\\/g, '/'), e.name);
    if (excludeFn && excludeFn(childRel)) continue;
    count += copyIfExists(childRel, stageDir, path.posix.join(destRel.replace(/\\/g, '/'), e.name), excludeFn);
  }
  return count;
}

function listFilesRecursive(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) listFilesRecursive(full, base, out);
    else if (e.isFile()) out.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return out.sort();
}

function writeMetadataFiles(stageDir, title, description, extraLines = []) {
  const files = listFilesRecursive(stageDir);
  const manifestLines = [
    `# ${title}`,
    `# Generated: ${new Date().toISOString()}`,
    `# gitInitialized: false`,
    `# commitSha: null (NOT_AUTHORIZED)`,
    `# Total Payload Files: ${files.length}`,
    ''
  ];
  const shaLines = [];
  for (const rel of files) {
    const full = path.join(stageDir, rel);
    const bytes = fs.statSync(full).size;
    const sha = sha256File(full);
    manifestLines.push(`${bytes}\t${rel}`);
    shaLines.push(`${sha}  ${rel}`);
  }
  fs.writeFileSync(path.join(stageDir, 'MANIFEST.txt'), manifestLines.join('\n') + '\n');
  fs.writeFileSync(path.join(stageDir, 'SHA256SUMS.txt'), shaLines.join('\n') + '\n');
  fs.writeFileSync(
    path.join(stageDir, 'README.md'),
    [
      `# ${title}`,
      ``,
      description,
      ``,
      `- **站点域名：** https://2027jichangseo.pro/`,
      `- **Git 状态：** \`gitInitialized: false\`（未授权 Git init/commit）`,
      `- **commitSha：** \`null (NOT_AUTHORIZED)\``,
      `- **载荷文件数：** ${files.length}（另附 README.md、MANIFEST.txt、SHA256SUMS.txt）`,
      ...extraLines.map((l) => `- ${l}`),
      ``
    ].join('\n')
  );
}

function createZipFromStage(stageDir, zipPath) {
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  const psScript = [
    'Add-Type -AssemblyName System.IO.Compression.FileSystem;',
    `[System.IO.Compression.ZipFile]::CreateFromDirectory('${stageDir.replace(/'/g, "''")}', '${zipPath.replace(/'/g, "''")}', [System.IO.Compression.CompressionLevel]::Optimal, $false)`
  ].join(' ');
  execFileSync('powershell.exe', ['-NoProfile', '-Command', psScript], { stdio: 'pipe' });
  return { command: `ZipFile::CreateFromDirectory -> ${path.basename(zipPath)}`, exitCode: 0 };
}

function verifyZipExtraction(zipPath) {
  const verifyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jcpro-zip-verify-'));
  try {
    const psScript = [
      'Add-Type -AssemblyName System.IO.Compression.FileSystem;',
      `[System.IO.Compression.ZipFile]::ExtractToDirectory('${zipPath.replace(/'/g, "''")}', '${verifyDir.replace(/'/g, "''")}')`
    ].join(' ');
    execFileSync('powershell.exe', ['-NoProfile', '-Command', psScript], { stdio: 'pipe' });

    const extractedFiles = listFilesRecursive(verifyDir);
    let extractedTotalBytes = 0;
    for (const rel of extractedFiles) {
      extractedTotalBytes += fs.statSync(path.join(verifyDir, rel)).size;
    }

    const shaFile = path.join(verifyDir, 'SHA256SUMS.txt');
    let verifiedHashes = 0;
    const hashMismatches = [];
    if (fs.existsSync(shaFile)) {
      for (const line of fs.readFileSync(shaFile, 'utf8').split(/\r?\n/)) {
        const m = line.match(/^([0-9A-Fa-f]{64})\s+(.+)$/);
        if (!m) continue;
        const expected = m[1].toUpperCase();
        const rel = m[2];
        const target = path.join(verifyDir, rel);
        if (!fs.existsSync(target)) {
          hashMismatches.push({ rel, reason: 'missing_after_extract' });
          continue;
        }
        const actual = sha256File(target);
        if (actual !== expected) hashMismatches.push({ rel, reason: 'sha256_mismatch' });
        else verifiedHashes++;
      }
    }

    return {
      ok: hashMismatches.length === 0 && verifiedHashes > 0,
      entryCount: extractedFiles.length,
      extractedTotalBytes,
      verifiedHashes,
      hashMismatches
    };
  } finally {
    fs.rmSync(verifyDir, { recursive: true, force: true });
  }
}

function main() {
  const manifestPath = path.join(ROOT, 'project-manifest.json');
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
  const gitInitialized = fs.existsSync(path.join(ROOT, '.git'));
  if (gitInitialized) {
    console.warn('[zip] WARNING: .git directory exists unexpectedly!');
  }

  const packages = [
    {
      name: '2027jichangseo.pro-TASK01-source.zip',
      title: '2027机场精选 Pro — TASK 01 源码交付包',
      description: '包含完整可复现源码、配置、公共资源、SSOT 数据与 QA 脚本（排除 node_modules、dist、.astro、qa/artifacts 与内部治理母版）。',
      populate(stage) {
        for (const f of ['package.json', 'package-lock.json', 'astro.config.mjs', 'tsconfig.json', '.gitignore']) {
          copyIfExists(f, stage);
        }
        copyIfExists('src', stage);
        copyIfExists('public', stage);
        copyIfExists('scripts', stage);
      },
      extra: ['复现步骤：npm.cmd ci && npm.cmd run build']
    },
    {
      name: '2027jichangseo.pro-TASK01-visual-evidence.zip',
      title: '2027机场精选 Pro — TASK 01 视觉证据包',
      description: '包含当前站桌面/移动/320px 截图、2 站增量基线截图、TOP 10 并排对照图、视觉差异报告与检测脚本。',
      populate(stage) {
        copyIfExists('qa/artifacts/screenshots', stage);
        copyIfExists('qa/artifacts/visual-diff', stage);
        copyIfExists('qa/baseline/delta-screenshots', stage);
        copyIfExists('reports/visual-diff.json', stage);
        copyIfExists('reports/visual-diff.md', stage);
        copyIfExists('scripts/check-template-diff.mjs', stage);
        copyIfExists('scripts/build-side-by-side.mjs', stage);
      },
      extra: ['算法结构/令牌相似度 ≠ 人眼视觉相似度，需配合并排图复核。']
    },
    {
      name: '2027jichangseo.pro-TASK01-qa-evidence.zip',
      title: '2027机场精选 Pro — TASK 01 QA 验收证据包',
      description: '包含全部 QA 报告 JSON/MD/CSV、基线对账记录与全部 QA/安全/原创性/浏览器自动化脚本。',
      populate(stage) {
        copyIfExists('reports', stage);
        copyIfExists('qa/baseline/baseline-reconciliation.json', stage);
        copyIfExists('qa/baseline/delta-2sites-visual.json', stage);
        copyIfExists('scripts', stage);
      },
      extra: ['浏览器 QA 环境标注：local_simulated_headers_environment']
    }
  ];

  const receipts = [];
  for (const pkg of packages) {
    const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jcpro-stage-'));
    try {
      pkg.populate(stageDir);
      writeMetadataFiles(stageDir, pkg.title, pkg.description, pkg.extra);
      const zipPath = path.join(DELIVERABLES_DIR, pkg.name);
      const cmdResult = createZipFromStage(stageDir, zipPath);
      const stat = fs.statSync(zipPath);
      const zipSha256 = sha256File(zipPath);
      const verify = verifyZipExtraction(zipPath);
      receipts.push({
        file: `deliverables/${pkg.name}`,
        bytes: stat.size,
        sha256: zipSha256,
        entryCount: verify.entryCount,
        extractedTotalBytes: verify.extractedTotalBytes,
        verifiedHashes: verify.verifiedHashes,
        hashMismatches: verify.hashMismatches,
        packCommand: cmdResult.command,
        packExitCode: cmdResult.exitCode,
        independentExtractVerify: verify.ok ? 'PASS' : 'FAIL'
      });
      console.log(`[zip] ${pkg.name}: ${stat.size} bytes, entries=${verify.entryCount}, sha=${zipSha256.slice(0, 12)}..., verify=${verify.ok ? 'PASS' : 'FAIL'}`);
    } finally {
      fs.rmSync(stageDir, { recursive: true, force: true });
    }
  }

  const allPass = receipts.every((r) => r.independentExtractVerify === 'PASS');
  const receiptDoc = {
    generatedAt: new Date().toISOString(),
    project: manifest.project?.name || '2027机场精选 Pro',
    gitInitialized,
    commitSha: gitInitialized ? null : null,
    commitShaNote: gitInitialized ? 'UNEXPECTED_GIT_DIR' : 'NOT_AUTHORIZED',
    status: allPass ? 'PASS' : 'FAIL',
    packages: receipts
  };

  fs.writeFileSync(path.join(DELIVERABLES_DIR, 'zip-receipts.json'), JSON.stringify(receiptDoc, null, 2));
  if (!allPass) process.exit(1);
}

main();
