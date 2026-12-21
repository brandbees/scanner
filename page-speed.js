/**
 * Google PageSpeed Insights (Lighthouse) scores — mirrors seo-tools-api page-speed-analyzer.
 * Uses the public PSI v5 API; optional PAGESPEED_API_KEY for higher quota.
 */

import { formatSeconds } from "./report/helpers.js";

const PSI_URL = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";
const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"];

function scoreFromCategory(cat) {
  const raw = cat?.score;
  if (raw == null) return null;
  return Math.round(Number(raw) * 100);
}

function pickOpportunities(audits) {
  if (!audits) return [];
  const out = [];
  for (const [id, audit] of Object.entries(audits)) {
    if (!audit || audit.score === null || audit.score === undefined) continue;
    if (audit.score >= 0.9) continue;
    if (audit.scoreDisplayMode === "informative" || audit.scoreDisplayMode === "manual") continue;
    const savings = audit.details?.overallSavingsMs;
    out.push({
      id,
      title: audit.title || id,
      description: (audit.description || "").replace(/<[^>]+>/g, "").slice(0, 280),
      score: Math.round(audit.score * 100),
      savings_ms: savings ?? null,
    });
  }
  return out.sort((a, b) => (a.score ?? 100) - (b.score ?? 100)).slice(0, 8);
}

async function runStrategy(url, strategy, timeoutMs) {
  const params = new URLSearchParams({ url, strategy });
  for (const c of CATEGORIES) params.append("category", c);
  const apiKey = process.env.PAGESPEED_API_KEY || "";
  if (apiKey) params.set("key", apiKey);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${PSI_URL}?${params}`, {
      signal: ctrl.signal,
      headers: { "user-agent": "BrandbeesScanner/2.1 (+https://scanner.brandbees.net)" },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`PSI HTTP ${res.status}: ${body.slice(0, 120)}`);
    }
    const data = await res.json();
    const lr = data.lighthouseResult || {};
    const cats = lr.categories || {};
    const audits = lr.audits || {};
    return {
      strategy,
      scores: {
        performance: scoreFromCategory(cats.performance),
        accessibility: scoreFromCategory(cats.accessibility),
        best_practices: scoreFromCategory(cats["best-practices"]),
        seo: scoreFromCategory(cats.seo),
      },
      core_web_vitals: {
        fcp: audits["first-contentful-paint"]?.displayValue || null,
        lcp: audits["largest-contentful-paint"]?.displayValue || null,
        tbt: audits["total-blocking-time"]?.displayValue || null,
        cls: audits["cumulative-layout-shift"]?.displayValue || null,
        speed_index: audits["speed-index"]?.displayValue || null,
      },
      opportunities: pickOpportunities(audits),
      lighthouse_version: lr.lighthouseVersion || null,
      fetched_at: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {string} url
 * @param {{ profile?: string, timeoutMs?: number }} [opts]
 */
export async function fetchLighthouseScores(url, opts = {}) {
  const profile = String(opts.profile || "balanced").toLowerCase();
  if (profile === "fast") return null;

  const timeoutMs = opts.timeoutMs ?? (profile === "deep" ? 35000 : 28000);
  const mobile = await runStrategy(url, "mobile", timeoutMs).catch((e) => {
    console.warn("[page-speed] mobile PSI failed:", e.message);
    return null;
  });

  let desktop = null;
  if (profile === "deep" && mobile) {
    desktop = await runStrategy(url, "desktop", timeoutMs).catch((e) => {
      console.warn("[page-speed] desktop PSI failed:", e.message);
      return null;
    });
  }

  if (!mobile && !desktop) return null;
  return { mobile, desktop, source: "Google PageSpeed Insights (Lighthouse)" };
}

/** Fallback when PSI is unavailable (rate limit / no API key). */
export function buildLighthouseFallback(result) {
  const perf = result.scores?.performance ?? null;
  const m = result.metrics || {};
  if (perf == null && m.ttfb_ms == null && m.total_ms == null) return null;

  return {
    mobile: {
      strategy: "mobile",
      scores: {
        // Only estimate load speed here — do not copy BrandBees on-page SEO into Lighthouse SEO.
        performance: perf,
        accessibility: null,
        best_practices: null,
        seo: null,
      },
      core_web_vitals: {
        fcp: m.ttfb_ms != null ? `First byte ${formatSeconds(m.ttfb_ms)}` : null,
        lcp: m.total_ms != null ? `Full load ${formatSeconds(m.total_ms)}` : null,
        tbt: m.script_count != null ? `${m.script_count} scripts` : null,
        cls: null,
        speed_index: m.html_kb != null ? `${m.html_kb} KB HTML` : null,
      },
      opportunities: [],
      estimated: true,
    },
    desktop: null,
    source: "BrandBees scanner estimate",
    note: "Live Lighthouse unavailable (Google PSI rate limit). Set PAGESPEED_API_KEY on the server for real scores.",
  };
}
