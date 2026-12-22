/**
 * Multi-page site SEO crawler for BrandBees Scanner.
 *
 * Performs a BFS crawl of same-origin pages starting from startUrl.
 * Per-page: title, meta description, H1, canonical, robots meta, word count,
 *           link counts, status code, redirect chain.
 * Cross-page: duplicate titles, duplicate meta descriptions, broken links,
 *             noindex pages, pages missing H1, redirect chains.
 *
 * Hard limits:
 *   maxPages    — max URLs crawled (default 20)
 *   maxDepth    — max link depth from start (default 3)
 *   concurrency — parallel fetches (default 5)
 *   hardTimeout — wall-clock budget in ms (default 30 000 ms)
 *
 * No external dependencies — uses built-in fetch + cheerio (already in package.json).
 */

import { load as cheerioLoad } from "cheerio";
import { quickSchemaForPage } from "./schema-detect.js";
import { enrichPageIssues } from "./page-issue-labels.js";
import { randomBrowserHeaders, looksBlocked } from "./scanner-http.js";

const DEFAULT_MAX_PAGES    = 20;
const DEFAULT_MAX_DEPTH    = 3;
const DEFAULT_CONCURRENCY  = 5;
const DEFAULT_HARD_TIMEOUT = 30_000; // 30 s wall-clock hard stop
const PAGE_FETCH_TIMEOUT   = 10_000; // per-page fetch timeout

function normOrigin(url) {
  try {
    const u = new URL(url);
    return u.origin;
  } catch {
    return "";
  }
}

function resolveUrl(rawUrl, base) {
  try {
    const u = new URL(rawUrl, base);
    u.hash = "";
    for (const p of ["utm_source","utm_medium","utm_campaign","utm_content","utm_term","fbclid","gclid","ref","_ga"]) {
      u.searchParams.delete(p);
    }
    return u.toString();
  } catch {
    return null;
  }
}

/** Dedupe key only — keep the fetched href (including trailing slash) intact. */
function normUrl(rawUrl, base) {
  const s = resolveUrl(rawUrl, base);
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.search === "" && u.pathname !== "/" && u.pathname.endsWith("/")) {
      u.pathname = u.pathname.replace(/\/+$/, "") || "/";
    }
    return u.toString();
  } catch {
    return s;
  }
}

function countWords(text) {
  return String(text || "").trim().split(/\s+/).filter(Boolean).length;
}

function visibleWordCount($, html) {
  try {
    const clone = $("body").clone();
    clone.find("script, style, noscript").remove();
    return countWords(clone.text());
  } catch {
    return countWords(String(html || "").replace(/<[^>]+>/g, " "));
  }
}

function isUnverifiedPage(statusCode, html) {
  if (looksBlocked(statusCode, html)) return true;
  if (statusCode >= 200 && statusCode < 300 && statusCode !== 200 && statusCode !== 203) return true;
  if (!html || String(html).trim().length < 120) return true;
  return false;
}

function normalizeTextForHash(text) {
  return String(text || "").toLowerCase().replace(/\s+/g, " ").trim();
}

// Keep enough HTML for <head> SEO tags and the start of <body> (H1/links/words).
// A hard prefix cap used to drop <body> on large WP pages whose CSS/JS filled the first 600 KB.
const MAX_HTML_CHARS = 2_500_000;
const BODY_KEEP_CHARS = 800_000;
const HARD_HTML_CHARS = 8_000_000;

function clipHtmlForParse(raw) {
  const s = String(raw || "");
  if (s.length <= MAX_HTML_CHARS) return { html: s, truncated: false };

  const bodyMatch = s.match(/<body(\s|>)/i);
  const bodyAt = bodyMatch ? bodyMatch.index : -1;

  if (bodyAt >= 0 && bodyAt < MAX_HTML_CHARS) {
    return { html: s.slice(0, MAX_HTML_CHARS), truncated: true };
  }

  if (bodyAt >= 0) {
    const head = s.slice(0, Math.min(bodyAt, HARD_HTML_CHARS));
    const body = s.slice(bodyAt, bodyAt + BODY_KEEP_CHARS);
    return { html: head + body, truncated: true };
  }

  return { html: s.slice(0, MAX_HTML_CHARS), truncated: true };
}

function htmlHasBody(html) {
  return /<body(\s|>)/i.test(String(html || ""));
}

async function fetchPage(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PAGE_FETCH_TIMEOUT);
  const redirectChain = [];
  let finalUrl = url;
  let statusCode = 0;
  let html = "";
  let htmlTruncated = false;
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: randomBrowserHeaders(),
    });
    statusCode = res.status;
    finalUrl = res.url || url;
    // Track redirect if final URL differs from requested
    if (finalUrl !== url) redirectChain.push(finalUrl);
    if (statusCode >= 200 && statusCode < 300) {
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (ct.includes("html")) {
        const raw = await res.text();
        const clipped = clipHtmlForParse(raw);
        html = clipped.html;
        htmlTruncated = clipped.truncated;
      }
    }
  } catch {
    statusCode = 0;
  } finally {
    clearTimeout(timer);
  }
  return { url, finalUrl, statusCode, html, htmlTruncated, redirectChain };
}

function extractPageData(url, html, depth, htmlTruncated = false) {
  let $ = null;
  try {
    $ = cheerioLoad(html);
  } catch {
    return { url, depth, status_code: 200, is_broken: false, redirect_chain: [], issues: ["parse_error"] };
  }

  const title = ($("title").first().text() || "").trim();
  const metaDesc = ($('meta[name="description"]').attr("content") || "").trim();
  const canonical = ($('link[rel="canonical"]').attr("href") || "").trim();
  const robotsMeta = ($('meta[name="robots"]').attr("content") || "").toLowerCase().trim();
  const h1Count = $("h1").length;
  const hasH1 = h1Count > 0;
  const wordCount = visibleWordCount($, html);
  const metaNorm = normalizeTextForHash(metaDesc);

  const origin = normOrigin(url);
  let internalLinks = 0;
  let externalLinks = 0;
  const outboundInternalUrls = [];
  $("a[href]").each((_, el) => {
    const href = ($( el).attr("href") || "").trim();
    if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:") || href.toLowerCase().startsWith("javascript:")) return;
    try {
      const abs = new URL(href, url);
      if (abs.origin === origin) {
        internalLinks++;
        outboundInternalUrls.push(abs.toString());
      } else if (/^https?:/i.test(href)) {
        externalLinks++;
      }
    } catch { /* skip */ }
  });

  const pageIssues = [];
  const bodyUnverified = Boolean(htmlTruncated) && !htmlHasBody(html);
  if (!title) pageIssues.push("missing_title");
  else if (title.length > 65) pageIssues.push("title_too_long");
  else if (title.length < 45) pageIssues.push("title_too_short");

  if (!metaDesc) pageIssues.push("missing_meta_description");
  else if (metaDesc.length > 170) pageIssues.push("meta_desc_too_long");
  else if (metaDesc.length < 130) pageIssues.push("meta_desc_too_short");

  if (bodyUnverified) {
    pageIssues.push("body_unverified");
  } else if (!hasH1) pageIssues.push("missing_h1");
  else if (h1Count > 1) pageIssues.push("multiple_h1");

  if (!canonical) pageIssues.push("missing_canonical");
  else {
    try {
      const c = new URL(canonical, url);
      if (c.origin !== origin) pageIssues.push("cross_origin_canonical");
      const nUrl = normUrl(url, url);
      const nCan = normUrl(c.toString(), c.toString());
      if (nUrl && nCan && nUrl !== nCan) pageIssues.push("canonical_mismatch");
    } catch {
      pageIssues.push("invalid_canonical");
    }
  }
  if (/noindex/.test(robotsMeta)) pageIssues.push("noindex");
  if (!bodyUnverified && wordCount < 100 && wordCount > 0) pageIssues.push("thin_content");

  // True DOM-order heading hierarchy check.
  const headingOrder = $("h1,h2,h3,h4,h5,h6").toArray().map((el) => {
    const tag = (el.tagName || "").toLowerCase();
    const level = Number(tag.replace("h", "")) || 0;
    return { level, text: $(el).text().replace(/\s+/g, " ").trim().slice(0, 80) };
  }).filter((h) => h.level >= 1 && h.level <= 6);
  if (!bodyUnverified) {
    for (let i = 1; i < headingOrder.length; i++) {
      if (headingOrder[i].level - headingOrder[i - 1].level > 1) {
        pageIssues.push("heading_hierarchy_skip");
        break;
      }
    }
  }

  const schema = quickSchemaForPage($);

  return {
    url,
    depth,
    status_code: 200,
    title,
    title_length: title.length,
    meta_description_length: metaDesc.length,
    has_h1: hasH1,
    h1_count: h1Count,
    canonical,
    robots_meta: robotsMeta,
    meta_description_hash: metaNorm || null,
    word_count: wordCount,
    internal_links: internalLinks,
    external_links: externalLinks,
    is_broken: false,
    redirect_chain: [],
    issues: pageIssues,
    issue_details: enrichPageIssues(pageIssues),
    schema_types: schema.types,
    schema_formats: schema.formats,
    schema_blocks: schema.blocks,
    schema_block_count: schema.block_count,
    _outbound: outboundInternalUrls, // internal — stripped from final output
  };
}

async function runBatch(items, concurrency, fn) {
  const results = [];
  let i = 0;
  while (i < items.length) {
    const batch = items.slice(i, i + concurrency);
    const batchResults = await Promise.all(batch.map(fn));
    results.push(...batchResults);
    i += concurrency;
  }
  return results;
}

/**
 * Crawl a site starting from startUrl and return SEO data.
 * @param {string} startUrl
 * @param {object} [opts]
 * @param {number} [opts.maxPages=20]
 * @param {number} [opts.maxDepth=3]
 * @param {number} [opts.concurrency=5]
 * @param {number} [opts.hardTimeout=30000]
 * @returns {Promise<object>} site_seo result
 */
export async function crawlSite(startUrl, opts = {}) {
  const maxPages    = opts.maxPages    ?? DEFAULT_MAX_PAGES;
  const maxDepth    = opts.maxDepth    ?? DEFAULT_MAX_DEPTH;
  const concurrency = opts.concurrency ?? DEFAULT_CONCURRENCY;
  const hardTimeout = opts.hardTimeout ?? DEFAULT_HARD_TIMEOUT;

  const startTime = Date.now();
  const origin = normOrigin(startUrl);
  if (!origin) return null;

  const visited   = new Set();    // normalised URLs we've fetched
  const queued    = new Set();    // normalised URLs we plan to fetch
  const brokenLinks = [];         // { found_on, broken_url, status_code }
  const blockedPages = [];        // challenge / 202 / empty HTML — not SEO-audited
  const redirectChains = [];
  const pages = [];               // final page data objects (no _outbound)

  // BFS queue: [{url, depth}]
  const queue = [{ url: startUrl, depth: 0, from: null }];
  queued.add(normUrl(startUrl, startUrl) || startUrl);

  while (queue.length > 0 && visited.size < maxPages && (Date.now() - startTime) < hardTimeout) {
    // Take up to `concurrency` items from the front of the queue
    const batch = [];
    while (batch.length < concurrency && queue.length > 0) {
      batch.push(queue.shift());
    }

    const fetched = await Promise.all(
      batch.map(({ url, depth, from }) =>
        fetchPage(url).then((r) => ({ ...r, depth, foundOn: from })),
      ),
    );

    for (const { url, finalUrl, statusCode, html, htmlTruncated, redirectChain, depth, foundOn } of fetched) {
      const normKey = normUrl(url, url) || url;
      const finalKey = normUrl(finalUrl || url, finalUrl || url) || finalUrl || url;
      if (visited.has(normKey) || visited.has(finalKey)) continue;
      visited.add(normKey);
      visited.add(finalKey);

      if (statusCode === 0 || statusCode >= 400) {
        brokenLinks.push({ broken_url: url, status_code: statusCode, found_on: foundOn || null });
        continue;
      }

      if (redirectChain.length > 0) {
        redirectChains.push({ from: url, to: finalUrl, chain: redirectChain });
      }

      if (isUnverifiedPage(statusCode, html)) {
        blockedPages.push({
          url: finalUrl || url,
          status_code: statusCode,
          found_on: foundOn || null,
        });
        continue;
      }

      // Prefer the canonical final URL; skip if we already stored this page.
      const pageUrl = finalUrl || url;
      if (pages.some((p) => (normUrl(p.url, p.url) || p.url) === finalKey)) continue;

      const pageData = extractPageData(pageUrl, html, depth, htmlTruncated);
      pageData.status_code = statusCode;
      pageData._html = html;
      if (redirectChain.length > 0) pageData.redirect_chain = redirectChain;

      const outbound = pageData._outbound || [];
      delete pageData._outbound;
      pages.push(pageData);

      // Enqueue newly discovered internal links
      if (depth < maxDepth && visited.size + queue.length < maxPages * 2) {
        for (const href of outbound) {
          const fetchUrl = resolveUrl(href, finalUrl || url);
          const n = normUrl(href, finalUrl || url);
          if (!fetchUrl || !n) continue;
          if (!fetchUrl.startsWith(origin)) continue;
          // Skip common non-page paths
          if (/\.(jpg|jpeg|png|gif|svg|webp|ico|css|js|woff|woff2|ttf|otf|pdf|zip|xml|json)(\?|$)/i.test(n)) continue;
          if (!queued.has(n) && !visited.has(n)) {
            queued.add(n);
            queue.push({ url: fetchUrl, depth: depth + 1, from: finalUrl || url });
          }
        }
      }
    }
  }

  // ── Cross-page analysis ──────────────────────────────────────────────────────
  const titleMap   = new Map(); // title -> Map(normUrl -> displayUrl)
  const metaMap    = new Map(); // meta hash -> Map(normUrl -> {url, len})
  const noindexPages    = [];
  const missingH1Pages  = [];
  const missingMetaPages = [];
  const seenNoindex = new Set();
  const seenMissingH1 = new Set();
  const seenMissingMeta = new Set();

  for (const p of pages) {
    const key = normUrl(p.url, p.url) || p.url;
    if (p.title) {
      const map = titleMap.get(p.title) || new Map();
      if (!map.has(key)) map.set(key, p.url);
      titleMap.set(p.title, map);
    }
    if (p.meta_description_hash) {
      const map = metaMap.get(p.meta_description_hash) || new Map();
      if (!map.has(key)) map.set(key, { url: p.url, len: p.meta_description_length });
      metaMap.set(p.meta_description_hash, map);
    }
    if (p.meta_description_length === 0 && !seenMissingMeta.has(key)) {
      seenMissingMeta.add(key);
      missingMetaPages.push(p.url);
    }
    if (p.issues && p.issues.includes("noindex") && !seenNoindex.has(key)) {
      seenNoindex.add(key);
      noindexPages.push(p.url);
    }
    if (p.issues && p.issues.includes("missing_h1") && !seenMissingH1.has(key)) {
      seenMissingH1.add(key);
      missingH1Pages.push(p.url);
    }
  }

  // Only real duplicates: same title/meta on 2+ distinct pages (not the same URL twice).
  const duplicateTitles = [...titleMap.entries()]
    .filter(([, map]) => map.size > 1)
    .map(([title, map]) => ({ title, urls: [...map.values()] }));
  const duplicateMetaDescriptions = [...metaMap.entries()]
    .filter(([, map]) => map.size > 1)
    .map(([, map]) => {
      const rows = [...map.values()];
      return { urls: rows.map((r) => r.url), length: rows[0].len };
    });

  const summary = {
    pages_crawled:          pages.length,
    broken_link_count:      brokenLinks.length,
    redirect_chain_count:   redirectChains.length,
    duplicate_title_count:  duplicateTitles.length,
    duplicate_meta_count:   duplicateMetaDescriptions.length,
    pages_missing_meta:     missingMetaPages.length,
    pages_noindex:          noindexPages.length,
    pages_missing_h1:       missingH1Pages.length,
    pages_blocked:          blockedPages.length,
    crawl_time_ms:          Date.now() - startTime,
    timed_out:              (Date.now() - startTime) >= hardTimeout,
  };

  return {
    pages_crawled:    pages.length,
    pages_with_issues: pages.filter((p) => p.issues && p.issues.length > 0).length,
    pages,
    cross_page: {
      duplicate_titles:  duplicateTitles,
      duplicate_meta_descriptions: duplicateMetaDescriptions,
      broken_links:      brokenLinks,
      redirect_chains:   redirectChains,
      noindex_pages:     noindexPages,
      missing_h1_pages:  missingH1Pages,
      missing_meta_pages: missingMetaPages,
      blocked_pages:     blockedPages,
    },
    summary,
  };
}

/**
 * Generate scanner issues from a site_seo result to merge into the main issues array.
 * @param {object} siteSeo  Result of crawlSite()
 * @returns {Array<{category,severity,title,evidence,recommendation}>}
 */
export function siteIssuesFromCrawl(siteSeo) {
  if (!siteSeo) return [];
  const issues = [];
  const { summary, cross_page } = siteSeo;

  if (cross_page.broken_links.length > 0) {
    const urls = [...new Set(cross_page.broken_links.map((b) => b.broken_url || b.found_on).filter(Boolean))];
    issues.push({
      category: "seo",
      severity: "medium",
      title: "Broken internal links detected",
      evidence: `${cross_page.broken_links.length} internal URL(s) returned an error (404/timeout).`,
      recommendation: "Fix or redirect broken URLs. Broken links hurt user experience and crawl efficiency.",
      affected_urls: urls,
    });
  }

  if (cross_page.duplicate_titles.length > 0) {
    const urls = [...new Set(cross_page.duplicate_titles.flatMap((d) => d.urls || []))];
    issues.push({
      category: "seo",
      severity: "medium",
      title: "Duplicate page titles across multiple pages",
      evidence: `${cross_page.duplicate_titles.length} title(s) shared by more than one page.`,
      recommendation: "Give each page a unique, descriptive title that reflects its specific content.",
      affected_urls: urls,
      affected_groups: cross_page.duplicate_titles.map((d) => ({ label: d.title, urls: d.urls || [] })),
    });
  }

  if ((cross_page.duplicate_meta_descriptions || []).length > 0) {
    const urls = [...new Set(cross_page.duplicate_meta_descriptions.flatMap((d) => d.urls || []))];
    issues.push({
      category: "seo",
      severity: "medium",
      title: "Duplicate meta descriptions across multiple pages",
      evidence: `${cross_page.duplicate_meta_descriptions.length} meta description pattern(s) reused across pages.`,
      recommendation: "Give each indexable page a unique meta description aligned to that page intent.",
      affected_urls: urls,
      affected_groups: cross_page.duplicate_meta_descriptions.map((d, i) => ({
        label: `Shared meta pattern ${i + 1}`,
        urls: d.urls || [],
      })),
    });
  }

  if ((summary.pages_blocked || 0) >= 3) {
    issues.push({
      category: "seo",
      severity: "low",
      title: "Several crawled pages were blocked or unverified",
      evidence: `${summary.pages_blocked} URL(s) returned a bot challenge, HTTP 202, or empty HTML and were excluded from SEO tag checks.`,
      recommendation: "Allow-list the scanner or re-check those URLs manually. Blocked responses are not treated as missing titles, meta, or H1s.",
      affected_urls: (cross_page.blocked_pages || []).map((p) => p.url).filter(Boolean),
    });
  }

  if (summary.pages_missing_meta >= 3) {
    issues.push({
      category: "seo",
      severity: "low",
      title: "Multiple pages missing meta descriptions",
      evidence: `${summary.pages_missing_meta} of ${summary.pages_crawled} crawled pages have no meta description.`,
      recommendation: "Add unique meta descriptions to help search engines and users understand each page's content.",
      affected_urls: cross_page.missing_meta_pages || [],
    });
  }

  if (cross_page.noindex_pages.length > 0) {
    issues.push({
      category: "seo",
      severity: "low",
      title: "Noindex pages detected in crawl",
      evidence: `${cross_page.noindex_pages.length} page(s) have noindex in robots meta.`,
      recommendation: "Review noindex directives. Remove from any pages that should appear in search results.",
      affected_urls: cross_page.noindex_pages,
    });
  }

  if (cross_page.missing_h1_pages.length >= 2) {
    issues.push({
      category: "seo",
      severity: "low",
      title: "Multiple pages missing H1 headings",
      evidence: `${cross_page.missing_h1_pages.length} crawled pages have no H1.`,
      recommendation: "Add a clear, keyword-relevant H1 to every page.",
      affected_urls: cross_page.missing_h1_pages,
    });
  }

  const canonicalProblemPages = (siteSeo.pages || []).filter((p) =>
    (p.issues || []).includes("cross_origin_canonical") ||
    (p.issues || []).includes("canonical_mismatch") ||
    (p.issues || []).includes("invalid_canonical"),
  );
  if (canonicalProblemPages.length > 0) {
    issues.push({
      category: "seo",
      severity: "medium",
      title: "Canonical URL inconsistencies found",
      evidence: `${canonicalProblemPages.length} page(s) have cross-origin, invalid, or mismatched canonical URLs.`,
      recommendation: "Use one clean self-canonical URL per page unless there is a deliberate canonical consolidation strategy.",
      affected_urls: canonicalProblemPages.map((p) => p.url),
    });
  }

  return issues;
}
