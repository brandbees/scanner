/**
 * Sample Google-indexed URLs via Serper, then confirm spam/unwanted pages
 * only after a live GET. SERP titles and snippets never create a flag.
 */

import { fetchHtmlResilient, looksBlocked } from "./scanner-http.js";

const SERPER_URL = "https://google.serper.dev/search";
const SERPER_RESOLVE_URL = "https://google.serper.dev/resolve";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const GOTO_RE = /^https?:\/\/(www\.)?google\.[a-z.]+\/goto\?/i;
const serperCache = new Map();

const PHARMA_PATTERNS = [
  /\b(?:buy|cheap|order|discount)\s+(?:viagra|cialis|levitra|xanax|valium|tramadol|ambien|adderall|phentermine)\b/i,
  /\b(?:viagra|cialis|levitra)\s+(?:online|pills?|tablets?|without\s+prescription)\b/i,
  /\bcanadian\s+pharmacy\b/i,
  /\bonline\s+pharmacy\s+no\s+prescription\b/i,
];

const CASINO_DOORWAY = /\b(?:online casino|casino bonus|free slots?|sports betting|poker online)\b/i;
const ADULT_DOORWAY = /\b(?:watch porn|free porn|xxx videos?|live sex cams?)\b/i;
const SPAM_ANCHOR = /\b(?:viagra|cialis|casino|porn|payday loan|replica watches)\b/i;
const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g;
const RISK_PATH_RE = /(?:viagra|cialis|levitra|casino|porn|xxx|replica|payday|tramadol|xanax)/i;
const SKIP_PATH_RE = /\/(?:tag|tags|category|author|page|search|feed|cart|checkout|login|my-account|wp-admin|wp-login)(?:\/|$)/i;

function hostKey(hostname) {
  return String(hostname || "").toLowerCase().replace(/^www\./, "");
}

function sameSite(url, hostname) {
  try {
    return hostKey(new URL(url).hostname) === hostKey(hostname);
  } catch {
    return false;
  }
}

function visibleText(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pageTitle(html) {
  const m = String(html || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? m[1].replace(/\s+/g, " ").trim() : "";
}

function cjkCount(text) {
  return (String(text || "").match(CJK_RE) || []).length;
}

function nicheHits(text) {
  const src = String(text || "");
  return {
    pharma: PHARMA_PATTERNS.filter((re) => re.test(src)).length,
    casino: CASINO_DOORWAY.test(src),
    adult: ADULT_DOORWAY.test(src),
  };
}

function hiddenSpam(html) {
  const re = /<(?:span|div|p)[^>]*style\s*=\s*['"][^'"]*(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0)[^'"]*['"][^>]*>[\s\S]{0,800}?(?:viagra|cialis|levitra|casino bonus|payday loan)[\s\S]{0,400}?<\/(?:span|div|p)>/i;
  return re.test(String(html || ""));
}

function spamAnchorLinks(html, hostname) {
  const links = [];
  const re = /<a\b[^>]*href\s*=\s*['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(String(html || "")))) {
    const href = m[1];
    const label = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!SPAM_ANCHOR.test(label)) continue;
    try {
      const abs = new URL(href, `https://${hostname}/`);
      if (!/^https?:$/i.test(abs.protocol)) continue;
      if (hostKey(abs.hostname) === hostKey(hostname)) continue;
      links.push(abs.hostname);
    } catch { /* skip */ }
  }
  return [...new Set(links)];
}

function robotsNoindex(html) {
  const tags = String(html || "").match(/<meta\b[^>]*name\s*=\s*['"](?:robots|googlebot)['"][^>]*>/gi) || [];
  return tags.some((tag) => /\bnoindex\b/i.test(tag));
}

function pageKey(url) {
  try {
    const parsed = new URL(url);
    const pathName = (parsed.pathname || "/").replace(/\/+$/, "") || "/";
    return `${hostKey(parsed.hostname)}${pathName}${parsed.search || ""}`;
  } catch {
    return String(url || "").split("#")[0];
  }
}

function intentionalNoindexUrl(url) {
  try {
    const pathName = new URL(url).pathname || "/";
    return SKIP_PATH_RE.test(pathName) || /\/page\/\d+\/?$/i.test(pathName);
  } catch {
    return false;
  }
}

/**
 * Confirm spam only from live HTML. Homepage niche blocks topic false positives.
 * @returns {{ flag: string, reasons: string[] } | null}
 */
export function confirmSpamFromLivePage({ url, html, homepageHtml, homepageText, homepageTitle, hostname }) {
  const title = pageTitle(html);
  const text = visibleText(html);
  const home = nicheHits(`${homepageTitle || ""} ${homepageText || ""}`);
  const page = nicheHits(`${title} ${text}`);
  const reasons = [];

  const cjkTitle = cjkCount(title);
  const cjkHome = cjkCount(homepageTitle || "");
  if (cjkTitle >= 8 && cjkHome < 3 && cjkCount(text) >= 20) {
    reasons.push("Live title and body are CJK keyword-stuffed while the homepage is not.");
  }

  if (hiddenSpam(html) && !hiddenSpam(homepageHtml || "") && home.pharma === 0 && !home.casino) {
    reasons.push("Hidden block contains commercial spam keywords that the homepage does not.");
  }

  const pharmaTitle = PHARMA_PATTERNS.some((re) => re.test(title));
  if (page.pharma >= 2 && home.pharma === 0 && (pharmaTitle || hiddenSpam(html))) {
    reasons.push("Live page matches multiple pharmacy-spam phrases absent from the homepage.");
  }

  const doorway = (page.casino && !home.casino) || (page.adult && !home.adult);
  const foreignSpamLinks = spamAnchorLinks(html, hostname);
  if (doorway && foreignSpamLinks.length >= 3) {
    reasons.push("Doorway title/topic is absent from the homepage and the page pushes spam anchors to other domains.");
  }

  if (!reasons.length) return null;
  // One unambiguous hack signal is enough. Topic words alone never flag.
  const strong = reasons.some((r) => /CJK|Hidden block|pharmacy-spam|Doorway/.test(r));
  if (!strong) return null;
  return { flag: "spam", reasons, title, url };
}

function isGotoLink(url) {
  return GOTO_RE.test(String(url || ""));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveBudgetMs(profile) {
  if (profile === "deep") return 180000;
  if (profile === "fast") return 90000;
  return 150000;
}

function liveCheckCap(profile) {
  if (profile === "deep") return 120;
  if (profile === "fast") return 20;
  return 80;
}

function pageBudget(profile) {
  if (profile === "fast") return 10;
  return 80;
}

function sitemapConfirmCap(profile) {
  if (profile === "deep") return 120;
  if (profile === "fast") return 15;
  return 60;
}

function cacheGet(key) {
  const hit = serperCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    serperCache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value) {
  serperCache.set(key, { at: Date.now(), value });
}

async function serperSearchOnce(query, apiKey, page = 1) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(SERPER_URL, {
      method: "POST",
      headers: {
        "X-API-KEY": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ q: query, num: 10, page }),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, status: res.status, error: `serper_http_${res.status}`, organic: [] };
    }
    const organic = Array.isArray(data.organic) ? data.organic : [];
    return {
      ok: true,
      status: res.status,
      organic: organic.map((row) => ({
        url: row.link || row.url || "",
        title: row.title || "",
        key: row.displayedLink || row.title || row.link || row.url || "",
      })).filter((row) => row.url),
    };
  } catch (e) {
    return { ok: false, status: 0, error: e && e.name === "AbortError" ? "serper_timeout" : "serper_failed", organic: [] };
  } finally {
    clearTimeout(timer);
  }
}

function serperRetryable(error) {
  return error === "serper_timeout" || error === "serper_failed" || /^serper_http_5\d\d$/.test(String(error || ""));
}

async function serperResolveOnce(links, apiKey) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  try {
    const res = await fetch(SERPER_RESOLVE_URL, {
      method: "POST",
      headers: {
        "X-API-KEY": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ links }),
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(data.links) || data.links.length !== links.length) {
      return { ok: false, links: [], retryAfter: 0 };
    }
    return {
      ok: true,
      links: data.links.map((link) => String(link || "")),
      retryAfter: Number(data.retryAfter || data.retry_after_seconds || 0) || 0,
    };
  } catch {
    return { ok: false, links: [], retryAfter: 0 };
  } finally {
    clearTimeout(timer);
  }
}

async function resolveOrganicLinks(organic, apiKey, budgetMs) {
  const rows = (organic || []).map((row) => ({ ...row }));
  const started = Date.now();
  while (Date.now() - started < budgetMs) {
    const pendingIdx = [];
    const pendingLinks = [];
    rows.forEach((row, idx) => {
      if (isGotoLink(row.url)) {
        pendingIdx.push(idx);
        pendingLinks.push(row.url);
      }
    });
    if (!pendingLinks.length) return { organic: rows, unresolved: 0 };

    let retryAfter = 0;
    let progressed = false;
    for (let i = 0; i < pendingLinks.length; i += 100) {
      const chunkIdx = pendingIdx.slice(i, i + 100);
      const chunkLinks = pendingLinks.slice(i, i + 100);
      const got = await serperResolveOnce(chunkLinks, apiKey);
      if (!got.ok) continue;
      retryAfter = Math.max(retryAfter, got.retryAfter || 0);
      chunkIdx.forEach((rowIdx, n) => {
        const next = got.links[n];
        if (next && !isGotoLink(next)) {
          rows[rowIdx].url = next;
          progressed = true;
        }
      });
    }
    if (!rows.some((row) => isGotoLink(row.url))) return { organic: rows, unresolved: 0 };
    if (!progressed && !retryAfter) break;

    const waitMs = Math.max(1000, (retryAfter || 30) * 1000);
    if (Date.now() - started + waitMs >= budgetMs) break;
    await sleep(waitMs);
  }
  return {
    organic: rows.filter((row) => row.url && !isGotoLink(row.url)),
    unresolved: rows.filter((row) => isGotoLink(row.url)).length,
  };
}

async function serperSearchPage(query, apiKey, page = 1) {
  const first = await serperSearchOnce(query, apiKey, page);
  if (first.ok) return { ...first, attempts: 1 };
  if (!serperRetryable(first.error)) return { ...first, attempts: 1 };
  const second = await serperSearchOnce(query, apiKey, page);
  return { ...second, attempts: 2 };
}

async function serperSearchPages(query, apiKey, maxPages, resolveMs) {
  const cacheKey = `${query}::pages:${maxPages}::resolved`;
  const cached = cacheGet(cacheKey);
  if (cached) return { ...cached, cached: true, attempts: 0 };

  const rows = [];
  const seenKeys = new Set();
  let attempts = 0;
  let failed = false;
  let error = "";
  for (let page = 1; page <= maxPages; ) {
    const batch = [];
    for (let p = page; p <= maxPages && batch.length < 3; p++) batch.push(p);
    const gotBatch = await mapPool(batch, 3, (p) => serperSearchPage(query, apiKey, p));
    let stop = false;
    for (const got of gotBatch) {
      attempts += got.attempts || 0;
      if (!got.ok) {
        failed = true;
        error = got.error || "serper_failed";
        stop = true;
        break;
      }
      if (!got.organic.length) {
        stop = true;
        break;
      }
      let fresh = 0;
      for (const row of got.organic) {
        const key = row.url || row.key;
        if (!key || seenKeys.has(key)) continue;
        seenKeys.add(key);
        rows.push(row);
        fresh += 1;
      }
      if (!fresh) {
        stop = true;
        break;
      }
    }
    if (stop) break;
    page += batch.length;
  }

  if (!rows.length && failed) {
    return { ok: false, status: 0, error, organic: [], unresolved: 0, attempts };
  }

  const resolved = await resolveOrganicLinks(rows, apiKey, resolveMs);
  const value = {
    ok: true,
    status: 200,
    organic: resolved.organic,
    unresolved: resolved.unresolved,
    partial: failed,
    error: failed ? error : "",
  };
  if (!resolved.unresolved && !failed) cacheSet(cacheKey, value);
  return { ...value, cached: false, attempts };
}

async function mapPool(items, concurrency, worker) {
  const out = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const i = next++;
      out[i] = await worker(items[i], i);
    }
  }
  const n = Math.max(1, Math.min(concurrency, items.length || 1));
  await Promise.all(Array.from({ length: items.length ? n : 0 }, run));
  return out;
}

async function fetchSitemapXml(sitemapUrl, signal) {
  const res = await fetch(sitemapUrl, { signal, redirect: "follow" });
  const xml = await res.text();
  if (!res.ok || !xml) return [];
  return [...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi)].map((m) => m[1].trim());
}

async function fetchSitemapUrls(sitemapUrl, hostname) {
  if (!sitemapUrl) return [];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const locs = await fetchSitemapXml(sitemapUrl, ctrl.signal);
    const pageUrls = [];
    const childMaps = [];
    for (const loc of locs) {
      if (!sameSite(loc, hostname)) continue;
      if (/\.xml(?:$|\?)/i.test(loc)) childMaps.push(loc);
      else pageUrls.push(loc);
    }
    const childLocs = await mapPool(childMaps.slice(0, 12), 3, async (childUrl) => {
      try {
        return await fetchSitemapXml(childUrl, ctrl.signal);
      } catch {
        return [];
      }
    });
    for (const group of childLocs) {
      for (const loc of group || []) {
        if (!sameSite(loc, hostname)) continue;
        if (/\.xml(?:$|\?)/i.test(loc)) continue;
        pageUrls.push(loc);
      }
    }
    return [...new Set(pageUrls)].slice(0, 300);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function serperConfirmUrl(url, apiKey, resolveMs) {
  const cacheKey = `exact:${pageKey(url)}`;
  const cached = cacheGet(cacheKey);
  if (cached) return { ...cached, cached: true, attempts: 0 };

  const got = await serperSearchPage(`site:${url}`, apiKey, 1);
  if (!got.ok) {
    return { ok: false, indexed: false, title: null, attempts: got.attempts || 1 };
  }
  const resolved = await resolveOrganicLinks(got.organic, apiKey, Math.min(resolveMs, 30000));
  const match = resolved.organic.find((row) => pageKey(row.url) === pageKey(url));
  const value = {
    ok: true,
    indexed: !!match,
    title: match?.title || null,
    unresolved: resolved.unresolved,
  };
  if (!resolved.unresolved) cacheSet(cacheKey, value);
  return { ...value, cached: false, attempts: got.attempts || 1 };
}

async function fetchLive(url) {
  const attempt = async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const got = await fetchHtmlResilient(url, { signal: ctrl.signal, maxAttempts: 2 });
      const status = got.response?.status || 0;
      const html = got.text || "";
      return {
        status,
        html,
        blocked: !!got.blocked || looksBlocked(status, html),
        finalUrl: got.response?.url || url,
      };
    } catch {
      return { status: 0, html: "", blocked: false, finalUrl: url, error: true };
    } finally {
      clearTimeout(timer);
    }
  };
  const first = await attempt();
  if (!first.error && !first.blocked && first.html) return first;
  await sleep(1200);
  return attempt();
}

function queryBudget(profile) {
  if (profile === "deep") return 3;
  if (profile === "fast") return 1;
  return 2;
}

/**
 * @param {object} opts
 */
export async function analyzeIndexedPages(opts = {}) {
  const finalUrl = opts.finalUrl;
  const homepageHtml = opts.homepageHtml || "";
  const homepageTitle = opts.homepageTitle || pageTitle(homepageHtml);
  const homepageText = visibleText(homepageHtml);
  const profile = String(opts.profile || "balanced").toLowerCase();
  const sitemapUrl = opts.sitemapUrl || "";
  const apiKey = String(process.env.SERPER_API_KEY || "").trim();

  let hostname = "";
  try { hostname = new URL(finalUrl).hostname; } catch { hostname = ""; }

  const result = {
    mode: "sample_and_confirm",
    source: apiKey ? "serper_google" : "unavailable",
    note: "Google site: results are a sample, not a full index. A page is flagged only after a live GET confirms it.",
    query: hostname ? `site:${hostKey(hostname)}` : null,
    indexed_sample: [],
    flagged: [],
    checked_urls: 0,
    serper_queries: 0,
    status: "ok",
    issues: [],
  };

  if (!hostname) {
    result.status = "skipped";
    result.note = "Indexed-page check skipped because the scan URL was invalid.";
    return result;
  }

  const sample = [];
  const seen = new Set();
  const addSample = (url, title, from) => {
    if (!url || !sameSite(url, hostname)) return;
    const clean = url.split("#")[0];
    const key = pageKey(clean);
    if (!key || seen.has(key)) return;
    seen.add(key);
    sample.push({ url: clean, serp_title: title || null, found_via: from });
  };

  let serperError = "";
  let serperFailed = false;
  let unresolvedLinks = 0;
  if (apiKey) {
    const host = hostKey(hostname);
    const queries = [{ q: `site:${host}`, pages: pageBudget(profile), from: "site_query" }];
    if (queryBudget(profile) >= 2) {
      queries.push({
        q: `site:${host} (viagra OR cialis OR casino OR porn OR "payday loan")`,
        pages: Math.min(3, pageBudget(profile)),
        from: "spam_query",
      });
    }
    const resolveMs = resolveBudgetMs(profile);

    for (const item of queries) {
      const got = await serperSearchPages(item.q, apiKey, item.pages, resolveMs);
      result.serper_queries += got.attempts || 0;
      unresolvedLinks += got.unresolved || 0;
      if (!got.ok) {
        serperFailed = true;
        serperError = got.error || "serper_failed";
        result.status = "partial";
        continue;
      }
      if (got.unresolved || got.partial) {
        result.status = "partial";
        if (got.partial) {
          serperFailed = true;
          serperError = got.error || "serper_failed";
        }
      }
      for (const row of got.organic) addSample(row.url, row.title, item.from);
    }
  } else {
    result.status = "no_key";
  }

  const sitemapUrls = await fetchSitemapUrls(sitemapUrl, hostname);
  if (apiKey && sitemapUrls.length) {
    const missing = sitemapUrls.filter((url) => !seen.has(pageKey(url))).slice(0, sitemapConfirmCap(profile));
    const confirmed = await mapPool(missing, 3, async (url) => ({
      url,
      got: await serperConfirmUrl(url, apiKey, resolveBudgetMs(profile)),
    }));
    for (const row of confirmed) {
      result.serper_queries += row?.got?.attempts || 0;
      if (row?.got?.indexed) addSample(row.url, row.got.title, "sitemap_confirm");
    }
  }
  result.indexed_sample = sample.map((row) => ({ url: row.url, title: row.serp_title, found_via: row.found_via }));
  const candidates = [];
  const queued = new Set();
  const queue = (url, meta) => {
    const key = String(url || "").split("#")[0];
    if (!key || queued.has(key) || !sameSite(key, hostname)) return;
    queued.add(key);
    candidates.push({ url: key, ...meta });
  };

  for (const row of sample) queue(row.url, { fromIndex: true, serp_title: row.serp_title });
  for (const url of sitemapUrls) {
    let pathName = "/";
    try { pathName = new URL(url).pathname || "/"; } catch { /* noop */ }
    if (RISK_PATH_RE.test(pathName) && !SKIP_PATH_RE.test(pathName)) {
      queue(url, { fromIndex: false, serp_title: null });
    }
  }
  candidates.sort((a, b) => Number(intentionalNoindexUrl(a.url)) - Number(intentionalNoindexUrl(b.url)));

  const flags = [];
  const liveRows = await mapPool(candidates.slice(0, liveCheckCap(profile)), 2, async (cand) => ({
    cand,
    live: await fetchLive(cand.url),
  }));
  for (const row of liveRows) {
    const cand = row?.cand;
    const live = row?.live;
    if (!cand || !live) continue;
    result.checked_urls += 1;
    if (live.error || live.blocked) continue;

    if (cand.fromIndex && (live.status === 404 || live.status === 410)) {
      flags.push({
        url: cand.url,
        kind: "unwanted",
        label: "Indexed URL now missing",
        evidence: `Google sample lists this URL and the live GET returned HTTP ${live.status}.`,
        reasons: ["Confirmed live 404/410 on an indexed sample URL."],
      });
      continue;
    }

    if (live.status < 200 || live.status >= 300 || !live.html) continue;

    if (cand.fromIndex && robotsNoindex(live.html) && !intentionalNoindexUrl(cand.url)) {
      flags.push({
        url: cand.url,
        kind: "unwanted",
        label: "Indexed page is noindex",
        evidence: "Google sample still lists this URL, and the live page sends noindex.",
        reasons: ["Live robots meta contains noindex."],
      });
    }

    const spam = confirmSpamFromLivePage({
      url: cand.url,
      html: live.html,
      homepageHtml,
      homepageText,
      homepageTitle,
      hostname,
    });
    if (spam) {
      flags.push({
        url: cand.url,
        kind: "spam",
        label: "Confirmed spam page",
        evidence: spam.reasons[0],
        reasons: spam.reasons,
        title: spam.title || null,
      });
    }
  }

  result.flagged = flags;
  if (!apiKey) {
    result.note = result.checked_urls
      ? "SERPER_API_KEY is not set, so Google indexed pages were not sampled. Sitemap URLs were still checked live."
      : "SERPER_API_KEY is not set, so Google indexed pages were not sampled. No sitemap risk URLs were available for a live check.";
  } else if (serperFailed && !sample.length) {
    result.note = result.checked_urls
      ? `Google index sample unavailable (${serperError}). Live page checks still ran on sitemap URLs.`
      : `Google index sample unavailable (${serperError}). No sitemap risk URLs were available for a live check.`;
  } else if (serperFailed) {
    result.note = "Google site: sample is partial because one index query failed. A page is flagged only after a live GET confirms it.";
  } else if (unresolvedLinks) {
    result.note = "Google site: sample is partial because some result links could not be resolved. A page is flagged only after a live GET confirms it.";
  } else if (sample.length > result.checked_urls) {
    result.note = "Google site: results are a sample, not a full index. The report lists the sampled URLs. A page is flagged only after a live GET confirms it.";
  }
  if (flags.some((f) => f.kind === "spam")) {
    result.issues.push({
      category: "seo",
      severity: "low",
      title: "Confirmed spam pages found",
      evidence: `${flags.filter((f) => f.kind === "spam").length} URL(s) were confirmed as spam after a live page check.`,
      recommendation: "Remove the hacked or injected pages, then request reindexing only after the live URLs are clean.",
      affected_urls: flags.filter((f) => f.kind === "spam").map((f) => f.url),
    });
  }
  const unwanted = flags.filter((f) => f.kind === "unwanted");
  if (unwanted.length) {
    result.issues.push({
      category: "seo",
      severity: "low",
      title: "Unwanted indexed URLs found",
      evidence: `${unwanted.length} sampled indexed URL(s) are missing or marked noindex on the live site.`,
      recommendation: "Fix or remove those URLs, keep noindex crawlable until Google drops them, and refresh the sitemap.",
      affected_urls: unwanted.map((f) => f.url),
    });
  }

  return result;
}
