/**
 * Confirm broken links with live GET. A link is broken only when two GETs
 * agree on 404, 410, 500, 502, or 504. Blocks, challenges, and timeouts stay unverified.
 */

import { load as cheerioLoad } from "cheerio";
import { looksBlocked } from "./scanner-http.js";

const BROKEN_STATUSES = new Set([404, 410, 500, 502, 504]);
const TRANSIENT_STATUSES = new Set([500, 502, 504]);
const FETCH_TIMEOUT_MS = 10000;
const TRANSIENT_RETRY_MS = 1500;
const SKIP_HREF = /^(mailto:|tel:|javascript:|data:|blob:|sms:|whatsapp:)/i;

function hostKey(hostname) {
  return String(hostname || "").toLowerCase().replace(/^www\./, "");
}

function capsFor(profile) {
  if (profile === "deep") return { internal: 150, external: 50, budgetMs: 50000, concurrency: 6 };
  if (profile === "fast") return { internal: 40, external: 15, budgetMs: 20000, concurrency: 4 };
  return { internal: 80, external: 30, budgetMs: 35000, concurrency: 5 };
}

function isEmailProtection(url) {
  try {
    const path = new URL(url).pathname.toLowerCase();
    return path === "/cdn-cgi/l/email-protection" || path.startsWith("/cdn-cgi/l/email-protection/");
  } catch {
    return false;
  }
}

function isCartAction(url) {
  try {
    return new URL(url).searchParams.has("add-to-cart");
  } catch {
    return false;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeLink(raw, base) {
  const href = String(raw || "").trim();
  if (!href || href.startsWith("#") || SKIP_HREF.test(href)) return null;
  try {
    const abs = new URL(href, base);
    if (!/^https?:$/i.test(abs.protocol)) return null;
    abs.hash = "";
    const url = abs.toString();
    if (isEmailProtection(url) || isCartAction(url)) return null;
    return url;
  } catch {
    return null;
  }
}

function isInternal(url, siteHost) {
  try {
    return hostKey(new URL(url).hostname) === siteHost;
  } catch {
    return false;
  }
}

function addFound(map, url, foundOn, kind) {
  if (!url) return;
  const key = url;
  const row = map.get(key) || { url: key, kind, found_on: [] };
  if (foundOn && !row.found_on.includes(foundOn)) row.found_on.push(foundOn);
  map.set(key, row);
}

function collectFromHtml(html, pageUrl, siteHost, anchors, assets) {
  if (!html || !pageUrl) return;
  let $;
  try {
    $ = cheerioLoad(html);
  } catch {
    return;
  }

  $("a[href]").each((_, el) => {
    const url = normalizeLink($(el).attr("href"), pageUrl);
    if (!url) return;
    addFound(anchors, url, pageUrl, isInternal(url, siteHost) ? "internal" : "external");
  });

  const assetUrls = [];
  $("img[src]").each((_, el) => assetUrls.push($(el).attr("src")));
  $("script[src]").each((_, el) => assetUrls.push($(el).attr("src")));
  $("link[href]").each((_, el) => {
    const rel = String($(el).attr("rel") || "").toLowerCase();
    if (rel.split(/\s+/).includes("stylesheet")) assetUrls.push($(el).attr("href"));
  });
  for (const raw of assetUrls) {
    const url = normalizeLink(raw, pageUrl);
    if (!url) continue;
    addFound(assets, url, pageUrl, isInternal(url, siteHost) ? "internal" : "external");
  }
}

async function getOnce(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: ctrl.signal,
      headers: {
        "user-agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    });
    const text = await res.text();
    return {
      status: res.status,
      finalUrl: res.url || url,
      text,
      error: null,
    };
  } catch (e) {
    const timeout = e && (e.name === "AbortError" || ctrl.signal.aborted);
    return { status: 0, finalUrl: url, text: "", error: timeout ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
  }
}

function classify(got) {
  if (!got || got.error || !got.status) return "unverified";
  if (looksBlocked(got.status, got.text)) return "unverified";
  if (BROKEN_STATUSES.has(got.status)) return "broken";
  if (got.status >= 200 && got.status < 400) return "ok";
  return "unverified";
}

async function confirmLink(url) {
  const first = await getOnce(url);
  const firstClass = classify(first);
  if (firstClass === "ok") {
    return { state: "ok", status: first.status, finalUrl: first.finalUrl, reason: null };
  }

  const second = await getOnce(url);
  const secondClass = classify(second);
  if (firstClass === "broken" && secondClass === "broken") {
    const transient = TRANSIENT_STATUSES.has(first.status) || TRANSIENT_STATUSES.has(second.status);
    if (transient) {
      await sleep(TRANSIENT_RETRY_MS);
      const third = await getOnce(url);
      const thirdClass = classify(third);
      if (thirdClass === "ok") {
        return { state: "ok", status: third.status, finalUrl: third.finalUrl, reason: null };
      }
      if (thirdClass !== "broken") {
        const reason = third.error || `HTTP ${third.status || 0}`;
        return {
          state: "unverified",
          status: third.status || second.status || first.status || 0,
          finalUrl: third.finalUrl || second.finalUrl || first.finalUrl || url,
          reason: `Could not confirm this link (${reason}).`,
        };
      }
      return {
        state: "broken",
        status: third.status,
        finalUrl: third.finalUrl,
        reason: `Three live GETs returned HTTP ${third.status}.`,
      };
    }
    return {
      state: "broken",
      status: second.status,
      finalUrl: second.finalUrl,
      reason: `Two live GETs returned HTTP ${second.status}.`,
    };
  }
  if (secondClass === "ok") {
    return { state: "ok", status: second.status, finalUrl: second.finalUrl, reason: null };
  }
  const reason = second.error || first.error || `HTTP ${second.status || first.status || 0}`;
  return {
    state: "unverified",
    status: second.status || first.status || 0,
    finalUrl: second.finalUrl || first.finalUrl || url,
    reason: `Could not confirm this link (${reason}).`,
  };
}

async function runPool(items, concurrency, worker) {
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

/**
 * @param {object} opts
 */
export async function analyzeBrokenLinks(opts = {}) {
  const finalUrl = opts.finalUrl || "";
  const homepageHtml = opts.homepageHtml || "";
  const crawlPages = Array.isArray(opts.crawlPages) ? opts.crawlPages : [];
  const profile = String(opts.profile || "balanced").toLowerCase();
  const caps = capsFor(profile);

  let siteHost = "";
  try {
    siteHost = hostKey(new URL(finalUrl).hostname);
  } catch {
    siteHost = "";
  }

  const result = {
    note: "A link is broken only after live GETs confirm 404, 410, 500, 502, or 504. 404 and 410 need two matching GETs. 500, 502, and 504 need a delayed third GET. Blocks, challenges, and timeouts stay unverified. Cart add-to-cart actions are skipped. This check is capped and is not a full-site crawl.",
    checked: 0,
    broken: [],
    unverified: [],
    skipped: [],
    status: "ok",
    issues: [],
  };

  if (!siteHost) {
    result.status = "skipped";
    result.note = "Broken-link check skipped because the scan URL was invalid.";
    return result;
  }

  const anchors = new Map();
  const assets = new Map();
  collectFromHtml(homepageHtml, finalUrl, siteHost, anchors, assets);
  for (const page of crawlPages) {
    collectFromHtml(page?._html || "", page?.url || finalUrl, siteHost, anchors, assets);
  }

  const anchorRows = [...anchors.values()];
  const assetRows = [...assets.values()].filter((row) => !anchors.has(row.url));
  const ordered = [...anchorRows, ...assetRows];
  const internal = ordered.filter((row) => row.kind === "internal");
  const external = ordered.filter((row) => row.kind === "external");

  const queue = [
    ...internal.slice(0, caps.internal),
    ...external.slice(0, caps.external),
  ];
  for (const row of internal.slice(caps.internal)) {
    result.skipped.push({ url: row.url, kind: row.kind, found_on: row.found_on, reason: "internal_cap" });
  }
  for (const row of external.slice(caps.external)) {
    result.skipped.push({ url: row.url, kind: row.kind, found_on: row.found_on, reason: "external_cap" });
  }

  const started = Date.now();
  const checkedRows = await runPool(queue, caps.concurrency, async (row) => {
    if (Date.now() - started >= caps.budgetMs) {
      return { ...row, state: "skipped", status: 0, reason: "time_budget" };
    }
    const confirmed = await confirmLink(row.url);
    return { ...row, ...confirmed };
  });

  for (const row of checkedRows) {
    if (!row) continue;
    if (row.state === "skipped") {
      result.skipped.push({ url: row.url, kind: row.kind, found_on: row.found_on, reason: row.reason });
      continue;
    }
    result.checked += 1;
    if (row.state === "broken") {
      result.broken.push({
        url: row.url,
        kind: row.kind,
        status: row.status,
        final_url: row.finalUrl || row.url,
        found_on: row.found_on,
        evidence: row.reason,
      });
    } else if (row.state === "unverified") {
      result.unverified.push({
        url: row.url,
        kind: row.kind,
        status: row.status,
        found_on: row.found_on,
        reason: row.reason,
      });
    }
  }

  if (result.skipped.length) result.status = "partial";

  if (result.broken.length) {
    result.issues.push({
      category: "seo",
      severity: "low",
      title: "Confirmed broken links found",
      evidence: `${result.broken.length} link(s) returned a confirmed error on two live GETs.`,
      recommendation: "Fix or redirect the confirmed broken URLs. Unverified links were blocked or timed out and are not counted as broken.",
      affected_urls: result.broken.map((row) => row.url),
    });
  }

  return result;
}
