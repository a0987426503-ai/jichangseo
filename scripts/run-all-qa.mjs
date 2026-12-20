/**
 * 全站静态构建产物 QA 验收（扫描实际 dist/ 全部 HTML 与机器端点）
 * 输出：
 *   reports/qa-verify.json
 *   reports/sitemap-audit.md
 *   reports/url-h1-mapping.csv
 *   reports/faq-audit.md
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');
const REPORTS_DIR = path.join(ROOT, 'reports');
const ORIGIN = 'https://2027jichangseo.pro';
const EXPECTED_TELEGRAM_HANDLE = '@swbl1100';
const EXPECTED_TELEGRAM_URL = 'https://t.me/swbl1100';
const EXPECTED_AFFILIATE_20261220 = {
  jilianyun: 'https://vipmjj01.jlyvipaff.com/#/?code=jwCMOvQO',
  guangnianti: 'https://gnt001.gntvipaff.cc/#/?code=bB9oEFva'
};

const BANNED_FRONTEND_MACHINE_ENTRIES = ['RSS Feed', 'RSS', 'Sitemap', '网站地图', '站点地图'];
const BANNED_BRAND_TOPIC_WORDS = ['环球梯专题', '环球梯核心专题', '环球梯专区', '环球梯专栏', '环球梯精选'];
const BANNED_COPY_WORDS = [
  '待核实', '尚未核实', '资料缺失', '证据不足', '未知', '不确定',
  '尚未确认', '信息不完整', '无法确认', '待验证', '内部审核中'
];

fs.mkdirSync(REPORTS_DIR, { recursive: true });

function loadHistoricalDomains() {
  const domains = new Set(['tizipaihang2027.click', 'jichangss2027.top']);
  try {
    const invPath = 'd:\\公司赞助\\tizipaihang2027.click\\qa\\baseline\\historical-inventory.json';
    if (fs.existsSync(invPath)) {
      const inv = JSON.parse(fs.readFileSync(invPath, 'utf8'));
      for (const s of inv.inventory || []) if (s.name) domains.add(String(s.name).toLowerCase());
    }
  } catch { /* ignore */ }
  return Array.from(domains);
}

function collectFiles(dir, ext, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) collectFiles(full, ext, out);
    else if (e.isFile() && (!ext || e.name.toLowerCase().endsWith(ext))) out.push(full);
  }
  return out;
}

function decodeEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

function stripTags(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function fileToUrl(filePath) {
  const rel = path.relative(DIST_DIR, filePath).replace(/\\/g, '/');
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) return '/' + rel.slice(0, -'index.html'.length);
  return '/' + rel;
}

function extractTagAttr(html, tagRegex, attrName) {
  const m = html.match(tagRegex);
  if (!m) return null;
  const re = new RegExp(`${attrName}=["']([^"']*)["']`, 'i');
  const am = m[0].match(re);
  return am ? decodeEntities(am[1]).trim() : null;
}

function extractFaqsFromJsonLd(html) {
  const faqs = [];
  const re = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    try {
      const parsed = JSON.parse(m[1]);
      const stack = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (stack.length) {
        const node = stack.pop();
        if (!node || typeof node !== 'object') continue;
        if (Array.isArray(node['@graph'])) stack.push(...node['@graph']);
        const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
        if (types.includes('FAQPage') && Array.isArray(node.mainEntity)) {
          for (const item of node.mainEntity) {
            const q = stripTags(item?.name || '');
            const a = stripTags(item?.acceptedAnswer?.text || '');
            if (q && a) faqs.push({ question: q, answer: a });
          }
        }
      }
    } catch {
      // handled elsewhere
    }
  }
  return faqs;
}

function extractDomFaqs(html) {
  const faqs = [];
  // Primary pattern: <details ... data-faq-item ...> or any <details> containing <summary> inside FAQ section
  const detailsRe = /<details\b[^>]*>([\s\S]*?)<\/details>/gi;
  let m;
  while ((m = detailsRe.exec(html))) {
    const inner = m[1];
    const sumMatch = inner.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/i);
    if (!sumMatch) continue;
    const textSpanMatch = sumMatch[1].match(/<span\b[^>]*class=["'][^"']*jcpro-faq__text[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
    const rawQSource = textSpanMatch ? textSpanMatch[1] : sumMatch[1];
    const rawQExact = stripTags(rawQSource).replace(/\s+/g, ' ').trim();
    const rawQ = rawQExact.replace(/^[Q\d.\s、：:-]+(?=.{4,})/i, '').trim();
    const rest = inner.slice(sumMatch.index + sumMatch[0].length);
    const a = stripTags(rest);
    if (rawQExact && a) faqs.push({ questionExact: rawQExact, questionNorm: rawQ, answer: a });
  }
  return faqs;
}

function normalizeFaqQ(q) {
  return String(q || '').replace(/\s+/g, '').replace(/[+−展开收起]/g, '').trim();
}

function extractXmlLocs(xml) {
  return Array.from(xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)).map((m) => decodeEntities(m[1].trim()));
}

function main() {
  if (!fs.existsSync(DIST_DIR)) {
    console.error('[qa-all] BLOCKED: dist/ directory missing');
    process.exit(1);
  }

  const errors = [];
  const warnings = [];
  const historicalDomains = loadHistoricalDomains();
  const brandsPath = path.join(ROOT, 'src', 'data', 'ssot', 'brands.json');
  const ssotBrands = fs.existsSync(brandsPath) ? JSON.parse(fs.readFileSync(brandsPath, 'utf8')) : [];
  const expectedBrandAffiliateSet = new Set(ssotBrands.map((b) => b.affiliateUrl));

  const htmlFiles = collectFiles(DIST_DIR, '.html').sort();
  const allUrls = new Set(htmlFiles.map(fileToUrl));
  const indexableUrls = new Set();

  const titlesMap = new Map();
  const urlH1Rows = [];
  const canonicalIssues = [];
  const h1Issues = [];
  const robotsIssues = [];
  const internalBrokenLinks = [];
  const incomingLinks = new Map();
  for (const u of allUrls) incomingLinks.set(u, 0);

  const frontendMachineHits = [];
  const bannedTopicHits = [];
  const bannedCopyHits = [];
  const bannedTelegramHits = [];
  let hasSwblHandle = false;
  let hasSwblUrl = false;
  const goRedirectHits = [];
  const affiliateAttrIssues = [];
  const affiliateUrlsFound = new Set();
  const hq15Residuals = [];
  const faqPageReports = [];
  let totalFaqRendered = 0;
  const uniqueFaqQuestions = new Set();
  const faqMismatches = [];

  for (const file of htmlFiles) {
    const url = fileToUrl(file);
    const html = fs.readFileSync(file, 'utf8');
    const isNoindexRoute = url === '/404.html' || url === '/search/' || url.startsWith('/search/');

    // Title
    const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? stripTags(titleMatch[1]) : '';
    if (!title) errors.push(`空 <title>: ${url}`);
    else {
      if (titlesMap.has(title)) errors.push(`重复 <title> "${title}": ${titlesMap.get(title)} 与 ${url}`);
      else titlesMap.set(title, url);
    }

    // H1
    const h1Matches = Array.from(html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi));
    const h1Text = h1Matches[0] ? stripTags(h1Matches[0][1]) : '';
    if (h1Matches.length !== 1 || !h1Text) {
      h1Issues.push({ url, count: h1Matches.length, h1: h1Text });
      errors.push(`H1 异常 (${h1Matches.length}个): ${url}`);
    }

    // Canonical
    const canonical = extractTagAttr(html, /<link\b[^>]*rel=["']canonical["'][^>]*>/i, 'href');
    const expectedCanonical = url === '/404.html' ? `${ORIGIN}/404.html` : `${ORIGIN}${url}`;
    if (!canonical) {
      if (!isNoindexRoute) {
        canonicalIssues.push({ url, canonical: null, expected: expectedCanonical });
        errors.push(`缺失 canonical: ${url}`);
      }
    } else if (!canonical.startsWith(`${ORIGIN}/`) || (url !== '/404.html' && canonical !== expectedCanonical)) {
      canonicalIssues.push({ url, canonical, expected: expectedCanonical });
      errors.push(`Canonical 不匹配: ${url} -> ${canonical} (期望 ${expectedCanonical})`);
    }

    // Meta robots
    const robots = extractTagAttr(html, /<meta\b[^>]*name=["']robots["'][^>]*>/i, 'content') || '';
    if (isNoindexRoute) {
      if (!/noindex/i.test(robots)) {
        robotsIssues.push({ url, robots, expected: 'noindex' });
        errors.push(`应为 noindex 但缺失: ${url} (actual="${robots}")`);
      }
    } else {
      indexableUrls.add(url);
      if (/noindex/i.test(robots)) {
        robotsIssues.push({ url, robots, expected: 'index' });
        errors.push(`可索引页误标 noindex: ${url}`);
      }
    }

    urlH1Rows.push({ url, title, h1: h1Text, canonical: canonical || '', robots: robots || 'index,follow' });

    // Body visible text (strip head, scripts, styles)
    const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
    const bodyHtml = bodyMatch ? bodyMatch[1] : html;
    const bodyText = stripTags(bodyHtml);

    // Telegram checks
    if (bodyText.includes(EXPECTED_TELEGRAM_HANDLE)) hasSwblHandle = true;
    if (bodyHtml.includes(EXPECTED_TELEGRAM_URL)) hasSwblUrl = true;
    if (/@ace668811|t\.me\/ace668811/i.test(html)) bannedTelegramHits.push(url);

    // Frontend RSS / Sitemap visible hits (check body only, excluding <head><link>)
    for (const kw of BANNED_FRONTEND_MACHINE_ENTRIES) {
      if (kw === 'RSS') {
        if (/\bRSS\b/.test(bodyText)) frontendMachineHits.push({ url, keyword: kw });
      } else if (bodyText.toLowerCase().includes(kw.toLowerCase())) {
        frontendMachineHits.push({ url, keyword: kw });
      }
    }

    // Banned brand topic words
    for (const w of BANNED_BRAND_TOPIC_WORDS) {
      if (bodyText.includes(w)) bannedTopicHits.push({ url, word: w });
    }

    // Banned copy words (visible body text)
    for (const w of BANNED_COPY_WORDS) {
      if (bodyText.includes(w)) bannedCopyHits.push({ url, word: w });
    }

    // Huanqiuti 15 CNY residual (exclude unit prices like ¥0.115/GB)
    if (url.includes('huanqiuti') || url === '/' || url === '/rankings/' || url === '/compare/') {
      const cleaned = bodyText.replace(/0\.\d+/g, '');
      const m = cleaned.match(/环球梯[^。；\n]{0,40}(?:¥\s*15(?!\d|\.)|15\s*元\/月)/);
      if (m) hq15Residuals.push({ url, snippet: m[0] });
    }

    // Links audit (internal + outbound affiliate + /go/ check)
    const aRe = /<a\b([^>]*)>/gi;
    let am;
    while ((am = aRe.exec(bodyHtml))) {
      const attrs = am[1];
      const hrefM = attrs.match(/href=["']([^"']*)["']/i);
      if (!hrefM) continue;
      const href = decodeEntities(hrefM[1].trim());
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('javascript:')) continue;

      if (href.startsWith('/go/') || href.includes(`${ORIGIN}/go/`)) {
        goRedirectHits.push({ url, href });
      }

      if (href.startsWith('http://') || href.startsWith('https://')) {
        if (href.startsWith(ORIGIN)) {
          const p = href.slice(ORIGIN.length).split('#')[0].split('?')[0] || '/';
          if (!allUrls.has(p) && !fs.existsSync(path.join(DIST_DIR, p))) {
            internalBrokenLinks.push({ from: url, href });
          } else if (incomingLinks.has(p) && p !== url) {
            incomingLinks.set(p, incomingLinks.get(p) + 1);
          }
        } else {
          // Check affiliate link attributes
          const isAff = expectedBrandAffiliateSet.has(href) || /aff\.com|vipaff|ttt\.|kosingaff|flashleapaff|edgenovaaff|speedworldaff|kuailiaff|dalaoyunaff|liulianyunaff|shandianshuaff|shenxingaff|huanqiutiaff/i.test(href);
          if (isAff) {
            affiliateUrlsFound.add(href);
            const relM = attrs.match(/rel=["']([^"']*)["']/i);
            const tgtM = attrs.match(/target=["']([^"']*)["']/i);
            const relTokens = (relM ? relM[1] : '').toLowerCase().split(/\s+/);
            const missingRel = ['nofollow', 'sponsored', 'noopener', 'noreferrer'].filter((t) => !relTokens.includes(t));
            if (missingRel.length || (tgtM ? tgtM[1] : '') !== '_blank') {
              affiliateAttrIssues.push({ url, href, missingRel, target: tgtM ? tgtM[1] : null });
            }
          }
        }
      } else if (href.startsWith('/')) {
        const cleanPath = href.split('#')[0].split('?')[0];
        if (!allUrls.has(cleanPath)) {
          const diskPath = path.join(DIST_DIR, cleanPath);
          if (!fs.existsSync(diskPath)) {
            internalBrokenLinks.push({ from: url, href });
          }
        } else if (incomingLinks.has(cleanPath) && cleanPath !== url) {
          incomingLinks.set(cleanPath, incomingLinks.get(cleanPath) + 1);
        }
      }
    }

    // FAQ 1:1 DOM vs JSON-LD check
    const ldFaqs = extractFaqsFromJsonLd(html);
    const domFaqs = extractDomFaqs(bodyHtml);
    if (ldFaqs.length > 0 || domFaqs.length > 0) {
      totalFaqRendered += ldFaqs.length;
      for (const f of ldFaqs) uniqueFaqQuestions.add(normalizeFaqQ(f.question));
      const ldSet = ldFaqs.map((f) => normalizeFaqQ(f.question));
      const domSet = domFaqs.map((f) => normalizeFaqQ(f.questionExact));
      const exactMatch =
        ldSet.length === domSet.length &&
        ldSet.every((q, i) => domSet[i] === q || domSet.includes(q));
      if (!exactMatch) {
        faqMismatches.push({ url, ldCount: ldFaqs.length, domCount: domFaqs.length });
      }
      faqPageReports.push({ url, ldCount: ldFaqs.length, domCount: domFaqs.length, aligned: exactMatch });
    }
  }

  // Orphan pages check (exclude / and /404.html and /search/)
  const orphanPages = [];
  for (const u of indexableUrls) {
    if (u === '/') continue;
    if ((incomingLinks.get(u) || 0) === 0) orphanPages.push(u);
  }

  // Sitemap reconciliation
  const sitemapIndexPath = path.join(DIST_DIR, 'sitemap-index.xml');
  const sitemapAudit = {
    exists: fs.existsSync(sitemapIndexPath),
    childSitemaps: [],
    totalUrls: 0,
    duplicates: 0,
    invalidDomain: 0,
    missingFromSitemap: [],
    extraInSitemap: []
  };
  if (sitemapAudit.exists) {
    const idxXml = fs.readFileSync(sitemapIndexPath, 'utf8');
    const childLocs = extractXmlLocs(idxXml);
    const seenLocs = new Set();
    const sitemapPaths = new Set();

    for (const cLoc of childLocs) {
      if (!cLoc.startsWith(`${ORIGIN}/`)) sitemapAudit.invalidDomain++;
      const rel = cLoc.replace(`${ORIGIN}/`, '');
      const childPath = path.join(DIST_DIR, rel);
      const exists = fs.existsSync(childPath);
      sitemapAudit.childSitemaps.push({ loc: cLoc, exists });
      if (exists) {
        const cXml = fs.readFileSync(childPath, 'utf8');
        const urls = extractXmlLocs(cXml);
        for (const u of urls) {
          sitemapAudit.totalUrls++;
          if (!u.startsWith(`${ORIGIN}/`)) {
            sitemapAudit.invalidDomain++;
            continue;
          }
          if (seenLocs.has(u)) sitemapAudit.duplicates++;
          seenLocs.add(u);
          sitemapPaths.add(u.slice(ORIGIN.length));
        }
      } else {
        errors.push(`子 Sitemap 不存在: ${cLoc}`);
      }
    }

    for (const u of indexableUrls) {
      if (!sitemapPaths.has(u)) sitemapAudit.missingFromSitemap.push(u);
    }
    for (const u of sitemapPaths) {
      if (!indexableUrls.has(u)) sitemapAudit.extraInSitemap.push(u);
    }
  } else {
    errors.push('缺失 dist/sitemap-index.xml');
  }

  // Machine endpoints & historical domain residual checks
  const requiredFiles = ['_headers', '_redirects', 'robots.txt', 'sitemap-index.xml', 'sitemap-0.xml', 'rss.xml', 'llms.txt', 'llms-full.txt'];
  const machineFilesStatus = {};
  const machineDomainResiduals = [];
  for (const name of requiredFiles) {
    const p = path.join(DIST_DIR, name);
    const exists = fs.existsSync(p);
    machineFilesStatus[name] = { exists, bytes: exists ? fs.statSync(p).size : 0 };
    if (!exists) errors.push(`缺失产物文件: dist/${name}`);
    else {
      const content = fs.readFileSync(p, 'utf8').toLowerCase();
      for (const d of historicalDomains) {
        if (content.includes(d)) machineDomainResiduals.push({ file: name, domain: d });
      }
      if (content.includes('ace668811')) bannedTelegramHits.push(`dist/${name}`);
    }
  }

  // Verify 20 affiliate URLs present and exact
  const missingAffiliates = [];
  for (const b of ssotBrands) {
    if (!affiliateUrlsFound.has(b.affiliateUrl)) {
      missingAffiliates.push(`${b.name}(${b.slug}): ${b.affiliateUrl}`);
    }
  }
  for (const [slug, expectedUrl] of Object.entries(EXPECTED_AFFILIATE_20261220)) {
    if (!affiliateUrlsFound.has(expectedUrl)) {
      errors.push(`构建产物未检出 2026-12-20 最新推广链接 ${slug}: ${expectedUrl}`);
    }
  }

  // Aggregate hard errors
  if (internalBrokenLinks.length) errors.push(`内部断链 ${internalBrokenLinks.length} 处`);
  if (orphanPages.length) errors.push(`孤岛页 ${orphanPages.length} 个`);
  if (frontendMachineHits.length) errors.push(`前台可见 RSS/Sitemap 入口命中 ${frontendMachineHits.length} 处`);
  if (!hasSwblHandle || !hasSwblUrl) errors.push(`缺失统一 Telegram 联系方式 ${EXPECTED_TELEGRAM_HANDLE} / ${EXPECTED_TELEGRAM_URL}`);
  if (bannedTelegramHits.length) errors.push(`命中旧 Telegram @ace668811: ${bannedTelegramHits.join(', ')}`);
  if (bannedTopicHits.length) errors.push(`命中禁用品牌专题导航词 ${bannedTopicHits.length} 处`);
  if (bannedCopyHits.length) errors.push(`命中禁用文案词 ${bannedCopyHits.length} 处`);
  if (goRedirectHits.length) errors.push(`发现禁止的 /go/ 跳转 ${goRedirectHits.length} 处`);
  if (affiliateAttrIssues.length) errors.push(`推广外链 rel/target 属性不完整 ${affiliateAttrIssues.length} 处`);
  if (missingAffiliates.length) errors.push(`缺失品牌推广链接 ${missingAffiliates.length} 家`);
  if (hq15Residuals.length) errors.push(`环球梯 15 元套餐残留 ${hq15Residuals.length} 处`);
  if (faqMismatches.length) errors.push(`FAQ DOM 与 JSON-LD 未 1:1 对齐 ${faqMismatches.length} 页`);
  if (sitemapAudit.missingFromSitemap.length || sitemapAudit.extraInSitemap.length || sitemapAudit.duplicates || sitemapAudit.invalidDomain) {
    errors.push(`Sitemap 双向对账异常: missing=${sitemapAudit.missingFromSitemap.length}, extra=${sitemapAudit.extraInSitemap.length}, dup=${sitemapAudit.duplicates}, invalidDomain=${sitemapAudit.invalidDomain}`);
  }
  // Hard assertion for final yunjiexian slug ruling (zero yunjixiexian anywhere in dist)
  const yunjiexianHtmlExists = fs.existsSync(path.join(DIST_DIR, 'brands', 'yunjiexian', 'index.html'));
  const oldYunjixHtmlExists = fs.existsSync(path.join(DIST_DIR, 'brands', 'yunjixiexian', 'index.html'));
  const oldSlugDistHits = [];
  for (const f of htmlFiles) {
    const content = fs.readFileSync(f, 'utf8');
    if (content.includes('yunjixiexian')) oldSlugDistHits.push(fileToUrl(f));
  }
  for (const name of ['sitemap-0.xml', 'sitemap-index.xml', 'rss.xml', 'llms.txt', 'llms-full.txt']) {
    const p = path.join(DIST_DIR, name);
    if (fs.existsSync(p) && fs.readFileSync(p, 'utf8').includes('yunjixiexian')) {
      oldSlugDistHits.push(`/${name}`);
    }
  }
  if (!yunjiexianHtmlExists) errors.push('缺失正式品牌路由 /brands/yunjiexian/index.html');
  if (oldYunjixHtmlExists) errors.push('旧路由 /brands/yunjixiexian/index.html 仍存在');
  if (oldSlugDistHits.length) errors.push(`dist/ 残留旧 slug yunjixiexian: ${oldSlugDistHits.join(', ')}`);

  if (machineDomainResiduals.length) errors.push(`机器端点存在历史域名残留 ${machineDomainResiduals.length} 处`);

  const status = errors.length === 0 ? 'PASS' : 'FAIL';

  // Write reports/url-h1-mapping.csv
  const csvHeader = 'url,title,h1,canonical,robots\n';
  const csvBody = urlH1Rows
    .map((r) => [r.url, r.title, r.h1, r.canonical, r.robots].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
    .join('\n');
  fs.writeFileSync(path.join(REPORTS_DIR, 'url-h1-mapping.csv'), csvHeader + csvBody + '\n');

  // Write reports/sitemap-audit.md
  fs.writeFileSync(
    path.join(REPORTS_DIR, 'sitemap-audit.md'),
    [
      `# Sitemap 双向对账报告`,
      ``,
      `- **生成时间：** ${new Date().toISOString()}`,
      `- **可索引 HTML 页数：** ${indexableUrls.size}`,
      `- **Sitemap URL 总数：** ${sitemapAudit.totalUrls}`,
      `- **Missing（漏收录）：** ${sitemapAudit.missingFromSitemap.length}`,
      `- **Extra（多收录/含 noindex）：** ${sitemapAudit.extraInSitemap.length}`,
      `- **Duplicates：** ${sitemapAudit.duplicates}`,
      `- **Invalid Domain：** ${sitemapAudit.invalidDomain}`,
      ``,
      `## 子 Sitemap`,
      ...sitemapAudit.childSitemaps.map((c) => `- \`${c.loc}\` (${c.exists ? '存在' : '缺失'})`),
      ...(sitemapAudit.missingFromSitemap.length ? ['', '## 漏收录 URL', ...sitemapAudit.missingFromSitemap.map((u) => `- \`${u}\``)] : []),
      ...(sitemapAudit.extraInSitemap.length ? ['', '## 多收录 URL', ...sitemapAudit.extraInSitemap.map((u) => `- \`${u}\``)] : []),
      ``
    ].join('\n')
  );

  // Write reports/faq-audit.md
  fs.writeFileSync(
    path.join(REPORTS_DIR, 'faq-audit.md'),
    [
      `# FAQ 逐页 DOM vs JSON-LD 核对报告`,
      ``,
      `- **生成时间：** ${new Date().toISOString()}`,
      `- **含 FAQ 页面数：** ${faqPageReports.length}`,
      `- **页面渲染 FAQ 总条数：** ${totalFaqRendered}`,
      `- **去重唯一题干数：** ${uniqueFaqQuestions.size}`,
      `- **未对齐页数：** ${faqMismatches.length}`,
      ``,
      `| 页面 URL | JSON-LD 条数 | DOM 条数 | 1:1 对齐 |`,
      `|---|---:|---:|:---:|`,
      ...faqPageReports.map((f) => `| \`${f.url}\` | ${f.ldCount} | ${f.domCount} | ${f.aligned ? 'PASS' : 'FAIL'} |`),
      ``
    ].join('\n')
  );

  // Write reports/qa-verify.json
  const report = {
    generatedAt: new Date().toISOString(),
    status,
    summary: {
      totalHtmlPages: htmlFiles.length,
      indexablePages: indexableUrls.size,
      uniqueTitles: titlesMap.size,
      h1Issues: h1Issues.length,
      canonicalIssues: canonicalIssues.length,
      robotsIssues: robotsIssues.length,
      internalBrokenLinks: internalBrokenLinks.length,
      orphanPages: orphanPages.length,
      frontendMachineEntriesHits: frontendMachineHits.length,
      telegramSwblOk: hasSwblHandle && hasSwblUrl,
      bannedTelegramHits: bannedTelegramHits.length,
      bannedTopicHits: bannedTopicHits.length,
      bannedCopyHits: bannedCopyHits.length,
      goRedirectHits: goRedirectHits.length,
      affiliateUrlsVerified: affiliateUrlsFound.size,
      affiliateAttrIssues: affiliateAttrIssues.length,
      missingAffiliates: missingAffiliates.length,
      huanqiuti15Residuals: hq15Residuals.length,
      faqPagesCount: faqPageReports.length,
      faqRenderedTotal: totalFaqRendered,
      faqUniqueTotal: uniqueFaqQuestions.size,
      faqMismatches: faqMismatches.length,
      sitemapMissing: sitemapAudit.missingFromSitemap.length,
      sitemapExtra: sitemapAudit.extraInSitemap.length,
      sitemapDuplicates: sitemapAudit.duplicates,
      sitemapInvalidDomain: sitemapAudit.invalidDomain,
      machineDomainResiduals: machineDomainResiduals.length
    },
    machineFilesStatus,
    errors,
    warnings,
    details: {
      h1Issues,
      canonicalIssues,
      robotsIssues,
      internalBrokenLinks: internalBrokenLinks.slice(0, 30),
      orphanPages,
      frontendMachineHits: frontendMachineHits.slice(0, 30),
      bannedTopicHits: bannedTopicHits.slice(0, 30),
      bannedCopyHits: bannedCopyHits.slice(0, 30),
      goRedirectHits,
      affiliateAttrIssues: affiliateAttrIssues.slice(0, 30),
      missingAffiliates,
      hq15Residuals,
      faqMismatches,
      machineDomainResiduals
    }
  };

  fs.writeFileSync(path.join(REPORTS_DIR, 'qa-verify.json'), JSON.stringify(report, null, 2));
  console.log(`[qa-all] status=${status}, html=${htmlFiles.length}, indexable=${indexableUrls.size}, faqRendered=${totalFaqRendered}, faqUnique=${uniqueFaqQuestions.size}, errors=${errors.length}`);
  if (status !== 'PASS') {
    for (const e of errors) console.error('  - ' + e);
    process.exit(1);
  }
}

main();
