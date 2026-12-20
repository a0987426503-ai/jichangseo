/**
 * 敏感信息、私钥、本地绝对路径与历史域名残留扫描
 * 扫描范围：src/、public/、dist/（若存在）、scripts/（合理排除历史基线对比配置）
 * 输出：reports/secrets-scan.json
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const REPORTS_DIR = path.join(ROOT, 'reports');
fs.mkdirSync(REPORTS_DIR, { recursive: true });

const TEXT_EXTS = new Set([
  '.ts', '.tsx', '.js', '.mjs', '.cjs', '.astro', '.css', '.html', '.xml',
  '.txt', '.json', '.md', '.csv', '.svg', '.yaml', '.yml'
]);

const SKIP_DIRS = new Set(['node_modules', '.astro', 'deliverables', '.git']);

// Dynamically collect historical domain names (read-only) without hardcoding them in production checks
function loadHistoricalDomains() {
  const domains = [];
  try {
    const invPath = 'd:\\公司赞助\\tizipaihang2027.click\\qa\\baseline\\historical-inventory.json';
    if (fs.existsSync(invPath)) {
      const inv = JSON.parse(fs.readFileSync(invPath, 'utf8'));
      for (const s of inv.inventory || []) {
        if (s.name) domains.push(String(s.name).toLowerCase());
      }
    }
  } catch {
    // ignore
  }
  for (const d of ['tizipaihang2027.click', 'jichangss2027.top']) {
    if (!domains.includes(d)) domains.push(d);
  }
  return Array.from(new Set(domains));
}

const SECRET_RULES = [
  { id: 'private_key', severity: 'CRITICAL', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g },
  { id: 'aws_access_key', severity: 'CRITICAL', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { id: 'github_token', severity: 'CRITICAL', re: /\bgh[pousr]_[A-Za-z0-9_]{36,}\b/g },
  { id: 'openai_like_key', severity: 'CRITICAL', re: /\bsk-[A-Za-z0-9_-]{24,}\b/g },
  { id: 'cloudflare_token_assign', severity: 'CRITICAL', re: /CLOUDFLARE_API_TOKEN\s*[:=]\s*["']?[A-Za-z0-9_-]{20,}/g },
  { id: 'env_file_exists', severity: 'HIGH', re: null },
  { id: 'banned_telegram', severity: 'CRITICAL', re: /@ace668811|t\.me\/ace668811/gi }
];

const HYGIENE_RULES = [
  { id: 'local_win_path_d', severity: 'HIGH', re: /[dD]:[\\/]+公司赞助/g },
  { id: 'local_win_users', severity: 'HIGH', re: /[cC]:[\\/]+Users[\\/]+[A-Za-z0-9._-]+/g },
  { id: 'localhost_url', severity: 'HIGH', re: /https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/gi }
];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function scanDirectory(relDir, options = {}) {
  const fullDir = path.join(ROOT, relDir);
  if (!fs.existsSync(fullDir)) return { scannedFiles: 0, findings: [] };
  const files = walk(fullDir);
  const findings = [];
  let scannedFiles = 0;

  for (const f of files) {
    const rel = path.relative(ROOT, f).replace(/\\/g, '/');
    const base = path.basename(f);
    if (base === '.env' || (base.startsWith('.env.') && !base.endsWith('.example'))) {
      findings.push({ file: rel, rule: 'env_file_exists', severity: 'CRITICAL', match: base });
      continue;
    }
    const ext = path.extname(f).toLowerCase();
    if (!TEXT_EXTS.has(ext) && base !== '_headers' && base !== '_redirects') continue;
    const stat = fs.statSync(f);
    if (stat.size > 5 * 1024 * 1024) continue;
    scannedFiles++;
    const content = fs.readFileSync(f, 'utf8');

    for (const rule of SECRET_RULES) {
      if (!rule.re) continue;
      // Do not flag the banned handle pattern inside QA scripts themselves
      if (rel.startsWith('scripts/') && rule.id === 'banned_telegram') continue;
      rule.re.lastIndex = 0;
      const m = rule.re.exec(content);
      if (m) {
        findings.push({ file: rel, rule: rule.id, severity: rule.severity, match: m[0].slice(0, 60) });
      }
    }

    if (options.checkHygiene) {
      for (const rule of HYGIENE_RULES) {
        rule.re.lastIndex = 0;
        const m = rule.re.exec(content);
        if (m) {
          findings.push({ file: rel, rule: rule.id, severity: rule.severity, match: m[0].slice(0, 80) });
        }
      }
    }

    if (options.checkHistoricalDomains) {
      const lower = content.toLowerCase();
      for (const domain of options.historicalDomains) {
        if (lower.includes(domain)) {
          findings.push({ file: rel, rule: 'historical_domain_residual', severity: 'CRITICAL', match: domain });
        }
      }
    }
  }
  return { scannedFiles, findings };
}

const historicalDomains = loadHistoricalDomains();

const scans = {
  src: scanDirectory('src', { checkHygiene: true, checkHistoricalDomains: true, historicalDomains }),
  public: scanDirectory('public', { checkHygiene: true, checkHistoricalDomains: true, historicalDomains }),
  dist: scanDirectory('dist', { checkHygiene: true, checkHistoricalDomains: true, historicalDomains }),
  scripts: scanDirectory('scripts', { checkHygiene: false, checkHistoricalDomains: false, historicalDomains })
};

// Also check root .env files
const rootEnvFiles = fs.readdirSync(ROOT).filter((n) => n === '.env' || (n.startsWith('.env.') && !n.endsWith('.example')));
const rootFindings = rootEnvFiles.map((n) => ({ file: n, rule: 'env_file_exists', severity: 'CRITICAL', match: n }));

const allFindings = [
  ...rootFindings,
  ...scans.src.findings,
  ...scans.public.findings,
  ...scans.dist.findings,
  ...scans.scripts.findings
];

const criticalCount = allFindings.filter((f) => f.severity === 'CRITICAL').length;
const highCount = allFindings.filter((f) => f.severity === 'HIGH').length;
const totalScanned = scans.src.scannedFiles + scans.public.scannedFiles + scans.dist.scannedFiles + scans.scripts.scannedFiles;

const report = {
  generatedAt: new Date().toISOString(),
  historicalDomainsChecked: historicalDomains.length,
  totalScannedFiles: totalScanned,
  byScope: {
    src: { scannedFiles: scans.src.scannedFiles, findings: scans.src.findings.length },
    public: { scannedFiles: scans.public.scannedFiles, findings: scans.public.findings.length },
    dist: { scannedFiles: scans.dist.scannedFiles, findings: scans.dist.findings.length },
    scripts: { scannedFiles: scans.scripts.scannedFiles, findings: scans.scripts.findings.length }
  },
  summary: {
    totalFindings: allFindings.length,
    criticalCount,
    highCount,
    status: criticalCount === 0 && highCount === 0 ? 'PASS' : 'FAIL'
  },
  findings: allFindings
};

fs.writeFileSync(path.join(REPORTS_DIR, 'secrets-scan.json'), JSON.stringify(report, null, 2));
console.log(`[secrets] scanned=${totalScanned}, critical=${criticalCount}, high=${highCount}, status=${report.summary.status}`);
if (report.summary.status !== 'PASS') {
  for (const f of allFindings.slice(0, 20)) {
    console.error(`  [${f.severity}] ${f.rule} in ${f.file}: ${f.match}`);
  }
  process.exit(1);
}
