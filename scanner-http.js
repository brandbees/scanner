import "./load-env.js";
import dns from "dns";
import { networkInterfaces } from "os";
import { ProxyAgent } from "undici";

function hasGlobalIpv6() {
  return Object.values(networkInterfaces())
    .flat()
    .some((iface) => iface && iface.family === "IPv6" && !iface.internal);
}

// SiteGround challenges this VPS IPv4 on uncached paths (wp-json, sitemap, xmlrpc).
// Prefer IPv6 when the process actually has a global IPv6 address.
if (hasGlobalIpv6()) {
  dns.setDefaultResultOrder("ipv6first");
}

/** Shared HTTP client settings for all scanner outbound requests. */

// Optional egress proxy for sites that block our datacenter IP at the WAF
// (e.g. Cloudflare "Attention Required" 403). Set SCAN_PROXY_URL to a
// residential/clean proxy: http[s]://user:pass@host:port. No-op when unset.
const SCAN_PROXY_URL = String(process.env.SCAN_PROXY_URL || "").trim();
let _proxyAgent = null;
function proxyDispatcher() {
  if (!SCAN_PROXY_URL) return null;
  if (!_proxyAgent) {
    try { _proxyAgent = new ProxyAgent(SCAN_PROXY_URL); }
    catch { _proxyAgent = null; }
  }
  return _proxyAgent;
}
export const PROXY_ENABLED = !!SCAN_PROXY_URL;

// Pool of realistic, current browser identities. We rotate/escalate through
// these so anti-bot layers (Cloudflare, captcha walls) treat us like a real
// visitor. Each profile carries headers consistent with its User-Agent.
const BROWSER_PROFILES = [
  {
    name: "chrome-win",
    headers: {
      "user-agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      accept:
        "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
      "accept-language": "en-US,en;q=0.9",
      "sec-ch-ua": '"Google Chrome";v="126", "Chromium";v="126", "Not.A/Brand";v="24"',
      "sec-ch-ua-mobile": "?0",
      "sec-ch-ua-platform": '"Windows"',
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "none",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
    },
  },
  {
    name: "chrome-mac",
    headers: {
      "user-agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
      accept:
        "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
      "accept-language": "en-US,en;q=0.9",
      "sec-ch-ua": '"Google Chrome";v="125", "Chromium";v="125", "Not.A/Brand";v="24"',
      "sec-ch-ua-mobile": "?0",
      "sec-ch-ua-platform": '"macOS"',
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "none",
      "upgrade-insecure-requests": "1",
    },
  },
  {
    name: "firefox-win",
    headers: {
      "user-agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0",
      accept:
        "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
      "accept-language": "en-US,en;q=0.5",
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "none",
      "sec-fetch-user": "?1",
      "upgrade-insecure-requests": "1",
    },
  },
  {
    name: "safari-mac",
    headers: {
      "user-agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4.1 Safari/605.1.15",
      accept:
        "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "accept-language": "en-US,en;q=0.9",
      "upgrade-insecure-requests": "1",
    },
  },
  {
    name: "edge-win",
    headers: {
      "user-agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0",
      accept:
        "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
      "accept-language": "en-US,en;q=0.9",
      "sec-ch-ua": '"Microsoft Edge";v="126", "Chromium";v="126", "Not.A/Brand";v="24"',
      "sec-ch-ua-mobile": "?0",
      "sec-ch-ua-platform": '"Windows"',
      "sec-fetch-dest": "document",
      "sec-fetch-mode": "navigate",
      "sec-fetch-site": "none",
      "upgrade-insecure-requests": "1",
    },
  },
];

// Verified crawlers many sites explicitly allow through firewalls. Used only as
// a late fallback when browser identities are all challenged.
const CRAWLER_PROFILES = [
  {
    name: "googlebot",
    headers: {
      "user-agent":
        "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "accept-language": "en-US,en;q=0.9",
      from: "googlebot(at)googlebot.com",
    },
  },
  {
    name: "bingbot",
    headers: {
      "user-agent":
        "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "accept-language": "en-US,en;q=0.9",
    },
  },
];

// Default static headers for lightweight sub-requests (scripts, probes).
export const SCANNER_FETCH_HEADERS = BROWSER_PROFILES[0].headers;

let _rr = 0;
/** Round-robin a browser header set — used for per-page crawling. */
export function randomBrowserHeaders() {
  const p = BROWSER_PROFILES[_rr % BROWSER_PROFILES.length];
  _rr += 1;
  return { ...p.headers, referer: "https://www.google.com/" };
}

const CHALLENGE_MARKERS = [
  "cf-chl",
  "cloudflare ray id",
  "attention required",
  "just a moment",
  "/cdn-cgi/challenge-platform/",
  "checking your browser",
  "ddos protection by",
  "please enable javascript and cookies",
  "verifying you are human",
  "_incapsula_resource",
  "px-captcha",
  "captcha-delivery.com",
];

/** True when a response looks like an anti-bot challenge / block. */
export function looksBlocked(status, bodySample) {
  // 202 Accepted is used by some hosts (e.g. SiteGround) as an anti-bot interstitial.
  if ([202, 401, 403, 429, 503, 520, 521, 522, 523, 524].includes(Number(status))) return true;
  const body = String(bodySample || "");
  const lower = body.slice(0, 8000).toLowerCase();
  if (!CHALLENGE_MARKERS.some((m) => lower.includes(m))) return false;
  // Cloudflare injects /cdn-cgi/challenge-platform/ on many normal 200 pages.
  if (
    Number(status) === 200 &&
    body.length > 2000 &&
    /<title[\s>]/i.test(body) &&
    !/just a moment|checking your browser|attention required|verifying you are human/i.test(lower)
  ) {
    return false;
  }
  return true;
}

function scoreAttempt(status, text) {
  // Higher is better: successful status + more real content.
  const s = Number(status) || 0;
  let base = s >= 200 && s < 300 ? 1000 : s >= 300 && s < 400 ? 400 : 0;
  return base + Math.min(String(text || "").length, 500_000) / 1000;
}

/**
 * Fetch HTML with escalating anti-block strategy: rotate through browser
 * identities (with Referer + jitter), then verified-crawler UAs, backing off
 * between tries. Returns the best attempt so a scan never simply "halts".
 * @param {string} url
 * @param {{ signal?: AbortSignal, redirect?: string, maxAttempts?: number }} [opts]
 * @returns {Promise<{ response: Response, text: string, attempts: number, headers_used: string, blocked: boolean }>}
 */
export async function fetchHtmlResilient(url, opts = {}) {
  const base = { redirect: opts.redirect || "follow", signal: opts.signal };

  // Build an ordered attempt plan: browser identities direct, verified-crawler
  // UAs direct, then (if configured) browser identities through the proxy.
  const plan = [];
  for (const p of BROWSER_PROFILES.slice(0, 3)) plan.push({ profile: p, proxy: false });
  for (const p of CRAWLER_PROFILES) plan.push({ profile: p, proxy: false });
  if (proxyDispatcher()) {
    for (const p of BROWSER_PROFILES.slice(0, 2)) plan.push({ profile: p, proxy: true });
  }
  const maxAttempts = Math.min(opts.maxAttempts || plan.length, plan.length);

  let best = null;
  let attemptNo = 0;
  for (let i = 0; i < maxAttempts; i++) {
    const { profile, proxy } = plan[i];
    attemptNo += 1;
    const headers = i === 0 ? profile.headers : { ...profile.headers, referer: "https://www.google.com/" };
    const req = { ...base, headers };
    if (proxy) req.dispatcher = proxyDispatcher();
    try {
      const t0 = Date.now();
      const response = await fetch(url, req);
      const ttfbMs = Date.now() - t0;
      const text = await response.text();
      const totalMs = Date.now() - t0;
      const blocked = looksBlocked(response.status, text);
      const label = proxy ? `${profile.name}+proxy` : profile.name;
      const attempt = { response, text, attempts: attemptNo, headers_used: label, blocked, via_proxy: proxy, ttfbMs, totalMs };
      if (!blocked) return attempt;
      if (!best || scoreAttempt(response.status, text) > scoreAttempt(best.response.status, best.text)) {
        best = attempt;
      }
    } catch {
      if (opts.signal?.aborted) break;
      // network error — try next profile
    }
    if (i < maxAttempts - 1) {
      const wait = 600 + i * 700 + Math.floor(Math.random() * 400);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  if (best) return { ...best, attempts: attemptNo };
  throw new Error("fetch_failed_all_profiles");
}

/** Extract set-cookie values from a fetch Headers object across Node versions. */
export function getSetCookies(headers) {
  try {
    if (headers && typeof headers.getSetCookie === "function") return headers.getSetCookie();
  } catch { /* noop */ }
  const single = headers?.get?.("set-cookie");
  return single ? [single] : [];
}

export const SCAN_DEBUG = /^(1|true|yes)$/i.test(String(process.env.SCAN_DEBUG || ""));

export function scanLog(...args) {
  if (SCAN_DEBUG) console.log("[scan]", new Date().toISOString(), ...args);
}
