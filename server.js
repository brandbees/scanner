// Loads project-root `.env` when present (no-op if missing). Production: set env via host/Docker — never deploy `.env`.
import "./load-env.js";
import express from "express";
import rateLimit from "express-rate-limit";
import { load } from "cheerio";
import { promises as fs } from "fs";
import path from "path";
import tls from "tls";
import net from "net";
import dns from "dns/promises";
import { URL } from "url";
import crypto from "crypto";
import { startFeeds, lookupThreat, feedsStatus } from "./feeds.js";
import { detectCms } from "./cms.js";
import { detectSiteReadiness } from "./site-readiness.js";
import { runSeoAudit, buildSeoReportHtml } from "./seo-audit.js";
import { runSignatures, detectDocumentWriteInjection, NEW_SEVERITY_MAP, detectExposedEnvFiles } from "./malware-signatures.js";
import { checkDns } from "./dns-check.js";
import { crawlSite, siteIssuesFromCrawl } from "./site-crawler.js";
import { detectHosting } from "./hosting-detect.js";
import {
  processHelperFile,
  issuesFromFileThreats,
  detectSprint1PageThreats,
  buildHelperMalwareFields,
  EMPTY_HELPER_RESULT,
} from "./helper-file-scan.js";
import {
  checkPluginVulnerabilities,
  issuesFromPluginVulnerabilities,
} from "./vuln-check.js";
import { buildSecuritySignals, sslExpiryDateFromValidTo } from "./security-signals.js";
import {
  resolveScanProfile,
  getScanProfileConfig,
  getExternalScriptCap,
  getExternalScriptTimeoutMs,
  getProbePaths,
} from "./scan-profiles.js";
import { detectStructuredData } from "./schema-detect.js";
import { fetchLighthouseScores } from "./page-speed.js";
import { buildSchemaByUrl } from "./schema-by-url.js";
import { fetchHtmlResilient, SCANNER_FETCH_HEADERS, getSetCookies } from "./scanner-http.js";
import { buildActionPlan, buildExecutiveSummary, sortIssuesForPriority } from "./action-plan.js";
import { buildSeoToolsBundle } from "./seo-tools-bundle.js";
import { buildReportHtml } from "./report/report-builder.js";
import { warmScreenshot } from "./report/helpers.js";
import { fetchRobotsTxt, analyzeRobotsTxt } from "./robots-txt.js";
import { analyzeContactForms } from "./contact-forms.js";
import { analyzeIndexedPages } from "./indexed-pages.js";
import { analyzeBrokenLinks } from "./broken-links.js";
import { checkUpdates, resolveThemeInstalled } from "./updates-check.js";
import { discoverInstalledPlugins } from "./plugin-inventory.js";
import { resolveWordPressDisplayNames } from "./wp-directory.js";
import { readModuleCache, writeModuleCache, withCacheMeta } from "./module-cache.js";

const PORT = Number(process.env.PORT || 9001);
const HOST = String(process.env.HOST || "0.0.0.0");
const REPORT_DIR = process.env.REPORT_DIR || "/data/reports";
const BASE_REPORT_URL = process.env.BASE_REPORT_URL || "https://scanner.brandbees.net/api/report";
const INTERNAL_TOKEN = process.env.SCANNER_TOKEN || "";
const SCAN_PROFILE = String(process.env.SCAN_PROFILE || "balanced").toLowerCase();
const MALWARE_STRICTNESS = String(process.env.MALWARE_STRICTNESS || "medium").toLowerCase();
const HOSTING_DETECTION_MODE = String(process.env.HOSTING_DETECTION_MODE || "enhanced").toLowerCase();
const REPORT_RETENTION_DAYS = Math.max(1, Number(process.env.REPORT_RETENTION_DAYS || 45));
const REPORT_CLEANUP_INTERVAL_HOURS = Math.max(1, Number(process.env.REPORT_CLEANUP_INTERVAL_HOURS || 24));

function getScannerHomeUrl() {
  const explicit = String(process.env.SCANNER_HOME_URL || "").trim().replace(/\/$/, "");
  if (explicit) return explicit;
  try {
    return new URL(BASE_REPORT_URL).origin;
  } catch {
    return "https://scanner.brandbees.net";
  }
}

function getApiDocsUrl() {
  try {
    return `${new URL(BASE_REPORT_URL).origin}/api/docs/api.html`;
  } catch {
    return "https://scanner.brandbees.net/api/docs/api.html";
  }
}

const API_VERSION = "2.1.33";
const API_DOCS_FILE = path.join(process.cwd(), "docs", "api-reference.html");

function reportNotFoundRedirectUrl() {
  const msg = "Report not found or expired. Please run a new scanner test.";
  return `${getScannerHomeUrl()}/?scan_error=${encodeURIComponent(msg)}`;
}

// Keep the service alive no matter what a single scan/fetch does. Some remote
// servers trigger a known undici socket assertion (`assert(!this.paused)`) that
// throws from a socket 'end' handler — an async throw no try/catch can capture.
// We log it and stay up so the scanner never halts for other users.
process.on("uncaughtException", (err) => {
  console.error("[uncaughtException]", err && err.stack ? err.stack : err);
});
process.on("unhandledRejection", (reason) => {
  console.error("[unhandledRejection]", reason && reason.stack ? reason.stack : reason);
});

const app = express();
app.use(express.json({ limit: "1mb" }));

/* [local dev only — do not enable on production]
// CORS for front/index.html opened via file:// or served on localhost.
// Production UI is same-origin behind nginx; uncomment for local UI testing.
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const localOrigin =
    !origin ||
    origin === "null" ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
  if (localOrigin) {
    res.setHeader("Access-Control-Allow-Origin", origin || "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Accept, Content-Type, x-scanner-token");
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});
*/

const limiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  // Internal token requests bypass the rate limit entirely
  skip: (req) => {
    const hdr = req.headers["x-scanner-token"];
    return Boolean(INTERNAL_TOKEN && hdr === INTERNAL_TOKEN);
  },
  keyGenerator: (req) => req.ip || "unknown",
  handler: (req, res) => {
    res.status(429).json({
      error: "rate_limited",
      message: "Too many scan requests from your IP. You can run up to 100 scans per hour. Please wait and try again.",
      retry_after_minutes: 60,
    });
  },
});
app.use("/scan", limiter);

function normalizeUrl(rawUrl) {
  let val = (rawUrl || "").trim();
  if (!val) throw new Error("missing_url");
  if (!/^https?:\/\//i.test(val)) val = `https://${val}`;
  const parsed = new URL(val);
  if (!parsed.hostname) throw new Error("invalid_url");
  return parsed.toString();
}

function normalizeBaseUrl(base) {
  try {
    const u = new URL(base);
    u.hash = "";
    u.search = "";
    u.pathname = u.pathname.replace(/\/+$/, "");
    return u.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

function inferWordPressBases({ html, finalUrl }) {
  const bases = [];
  const add = (base) => {
    const normalized = normalizeBaseUrl(base);
    if (normalized && !bases.includes(normalized)) bases.push(normalized);
  };

  let parsed = null;
  try { parsed = new URL(finalUrl); } catch { /* noop */ }
  if (!parsed) return bases;

  const pathParts = parsed.pathname.split("/").filter(Boolean);
  if (pathParts.length > 0) {
    add(`${parsed.protocol}//${parsed.host}/${pathParts.join("/")}`);
  }

  const assetRe = /(?:https?:\/\/[^"'\s<>]+)?\/([^"'\s<>?]*?)(?:wp-content|wp-includes|wp-json)(?:\/|\b)/gi;
  for (const m of String(html || "").matchAll(assetRe)) {
    const prefix = String(m[1] || "").replace(/^\/+|\/+$/g, "");
    add(prefix ? `${parsed.protocol}//${parsed.host}/${prefix}` : `${parsed.protocol}//${parsed.host}`);
  }

  add(`${parsed.protocol}//${parsed.host}`);
  return bases;
}

async function firstReachableUrl(urls) {
  for (const url of urls) {
    if (await checkUrlExists(url)) return { url, exists: true };
  }
  return { url: urls[0] || null, exists: false };
}

function pushIssue(issues, { category, severity, title, evidence, recommendation, affected_urls, affected_groups }) {
  const item = { category, severity, title, evidence, recommendation };
  if (affected_urls?.length) item.affected_urls = affected_urls;
  if (affected_groups?.length) item.affected_groups = affected_groups;
  issues.push(item);
}

function classifyRiskClass(issue) {
  const t = String(issue && issue.title ? issue.title : "");
  const c = String(issue && issue.category ? issue.category : "");
  if (c === "malware") return "hard_risk";
  if (/backdoor|malware|phishing|exposed|obfuscated|redirect injection|card skimmer|not served over https|TLS certificate close to expiry|outdated wordpress/i.test(t)) {
    return "hard_risk";
  }
  if (c === "security") return "hardening_gap";
  return null;
}

function dedupeIssues(issues) {
  const seen = new Set();
  return (issues || []).filter((i) => {
    const key = `${i.category}|${i.severity}|${String(i.title || "").toLowerCase()}|${String(i.evidence || "").slice(0, 120).toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function lookupThreatByUrlAndHost(urlOrHost) {
  const direct = lookupThreat(urlOrHost);
  if (direct && direct.listed) return { ...direct, matched_input: urlOrHost };
  try {
    const u = new URL(urlOrHost);
    for (const candidate of threatLookupCandidates(u.hostname)) {
      const hostHit = lookupThreat(candidate);
      if (hostHit && hostHit.listed) return { ...hostHit, matched_input: candidate };
    }
  } catch {
    for (const candidate of threatLookupCandidates(urlOrHost)) {
      const hostHit = lookupThreat(candidate);
      if (hostHit && hostHit.listed) return { ...hostHit, matched_input: candidate };
    }
  }
  return direct || { listed: false, source: null, sourceLabel: null, threat: null, dateAdded: null, homepage: null };
}

function threatLookupCandidates(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  if (!host) return [];
  const labels = host.split(".").filter(Boolean);
  const candidates = [host];
  if (labels.length > 2) {
    candidates.push(labels.slice(-2).join("."));
  }
  return [...new Set(candidates)];
}

function testTcpConnect(hostname, port, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: hostname, port });
    const started = Date.now();
    const finish = (status, error = null) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve({ port, reachable: status, elapsed_ms: Date.now() - started, error });
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false, "timeout"));
    socket.once("error", (err) => finish(false, err && (err.code || err.message) || "connection_error"));
  });
}

async function getNetworkDiagnostics(targetUrl) {
  const diagnostics = {
    hostname: null,
    dns: { addresses: [], cname: [], error: null },
    tcp: { https: null, http: null },
    tls: { days_left: null, valid_to: null },
  };
  try {
    const parsed = new URL(targetUrl);
    diagnostics.hostname = parsed.hostname;
    try {
      diagnostics.dns.addresses = await dns.lookup(parsed.hostname, { all: true });
    } catch (err) {
      diagnostics.dns.error = err && (err.code || err.message) || "dns_lookup_failed";
    }
    try {
      diagnostics.dns.cname = await dns.resolveCname(parsed.hostname);
    } catch {
      diagnostics.dns.cname = [];
    }
    const [httpsTcp, httpTcp] = await Promise.all([
      testTcpConnect(parsed.hostname, 443, 5000),
      testTcpConnect(parsed.hostname, 80, 5000),
    ]);
    diagnostics.tcp.https = httpsTcp;
    diagnostics.tcp.http = httpTcp;
    if (httpsTcp.reachable) {
      const tlsInfo = await getTlsDays(parsed.hostname);
      diagnostics.tls = { days_left: tlsInfo.daysLeft, valid_to: tlsInfo.validTo };
    }
  } catch (err) {
    diagnostics.error = err && (err.message || String(err));
  }
  return diagnostics;
}

async function cleanupOldReports() {
  const cutoffMs = Date.now() - REPORT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  let deleted = 0;
  let scanned = 0;
  try {
    await fs.mkdir(REPORT_DIR, { recursive: true });
    const entries = await fs.readdir(REPORT_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!/^[a-zA-Z0-9-]+\.(json|html|seo\.html)$/.test(entry.name)) continue;
      scanned += 1;
      const fullPath = path.join(REPORT_DIR, entry.name);
      try {
        const st = await fs.stat(fullPath);
        if (st.mtimeMs < cutoffMs) {
          await fs.unlink(fullPath);
          deleted += 1;
        }
      } catch (err) {
        console.warn("[reports] cleanup file failed:", entry.name, err && err.message);
      }
    }
    if (deleted > 0) {
      console.log(`[reports] cleanup removed ${deleted}/${scanned} report file(s) older than ${REPORT_RETENTION_DAYS} day(s)`);
    }
  } catch (err) {
    console.warn("[reports] cleanup failed:", err && err.message);
  }
  return { deleted, scanned, retention_days: REPORT_RETENTION_DAYS };
}

function startReportCleanupJob() {
  cleanupOldReports().catch(() => {});
  const intervalMs = REPORT_CLEANUP_INTERVAL_HOURS * 60 * 60 * 1000;
  setInterval(() => { cleanupOldReports().catch(() => {}); }, intervalMs).unref();
}

async function fetchTextWithTiming(targetUrl) {
  const start = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const { response, text, attempts, headers_used, ttfbMs, totalMs } = await fetchHtmlResilient(targetUrl, {
      signal: controller.signal,
    });
    return {
      response,
      text,
      ttfbMs: ttfbMs ?? (Date.now() - start),
      totalMs: totalMs ?? (Date.now() - start),
      fetch_attempts: attempts,
      headers_used,
    };
  } finally {
    clearTimeout(timeout);
  }
}

const EXISTS_HEADER_SETS = [
  SCANNER_FETCH_HEADERS,
  { "user-agent": "BrandbeesScanner/1.0 (+https://scanner.brandbees.net)", accept: "*/*" },
  { "user-agent": "Mozilla/5.0", accept: "*/*" },
];

async function checkUrlExists(targetUrl) {
  // CDN/origin flakes (HTTP 520/5xx/202) should not mark robots/sitemap missing
  // after a single failed try. Some WAF rules also 520 Chrome UAs on sitemap URLs.
  for (let attempt = 1; attempt <= 3; attempt++) {
    let sawNotFound = false;
    for (const headers of EXISTS_HEADER_SETS) {
      try {
        const r = await fetch(targetUrl, {
          method: "GET",
          redirect: "follow",
          headers,
        });
        if (r.status >= 200 && r.status < 400 && r.status !== 202) return true;
        if (r.status === 404 || r.status === 410) sawNotFound = true;
      } catch {
        // try the next header set / retry
      }
    }
    if (sawNotFound && attempt === 3) return false;
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
  }
  return false;
}

function detectScanValidity({ response, text, finalUrl }) {
  const status = Number(response && response.status ? response.status : 0);
  const ct = String(response && response.headers ? response.headers.get("content-type") || "" : "").toLowerCase();
  const body = String(text || "");
  const bodyTrim = body.trim();
  const bodyLen = bodyTrim.length;
  const lower = bodyTrim.slice(0, 6000).toLowerCase();

  const reasons = [];
  const blockers = [];

  if (!status || status >= 500) blockers.push("upstream_unreachable");
  if ([202, 401, 403, 429].includes(status)) blockers.push("access_blocked");
  if (status === 503) blockers.push("temporary_protection_or_maintenance");
  if (ct && !ct.includes("html")) blockers.push("non_html_response");
  if (bodyLen < 120) reasons.push("very_low_html_content");
  if (!/<html[\s>]|<!doctype\s+html/i.test(bodyTrim)) reasons.push("missing_html_shell");
  if (!/<title[\s>]/i.test(bodyTrim) && bodyLen < 1200) reasons.push("missing_title_in_short_html");

  // Common anti-bot / challenge markers.
  const challengeMarkers = [
    "cf-chl",
    "cloudflare ray id",
    "attention required",
    "just a moment",
    "captcha",
    "/cdn-cgi/challenge-platform/",
    "access denied",
    "ddos protection",
    "checking your browser",
    "security check to access",
  ];
  const matchedChallenges = challengeMarkers.filter((m) => lower.includes(m));
  if (matchedChallenges.length > 0) blockers.push("challenge_or_bot_protection");

  const isValid = blockers.length === 0 && bodyLen >= 120;
  const confidence = isValid ? 0.9 : (blockers.length > 0 ? 0.3 : 0.5);

  return {
    is_valid: isValid,
    blockers,
    reasons,
    challenge_markers: matchedChallenges,
    response_status: status,
    response_content_type: ct || null,
    final_url: finalUrl,
    confidence,
  };
}

function getTlsDays(hostname) {
  return new Promise((resolve) => {
    const socket = tls.connect(
      443,
      hostname,
      { servername: hostname, rejectUnauthorized: false, timeout: 10000 },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          if (!cert || !cert.valid_to) {
            socket.end();
            return resolve({ daysLeft: null, validTo: null });
          }
          const validTo = new Date(cert.valid_to);
          const daysLeft = Math.floor((validTo.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
          socket.end();
          resolve({ daysLeft, validTo: validTo.toISOString() });
        } catch {
          socket.end();
          resolve({ daysLeft: null, validTo: null });
        }
      },
    );
    socket.on("error", () => resolve({ daysLeft: null, validTo: null }));
    socket.on("timeout", () => {
      socket.destroy();
      resolve({ daysLeft: null, validTo: null });
    });
  });
}

function gradeFromScore(score) {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "F";
}

function computeScores(metrics, issueCountBySeverity, issues = []) {
  let perf = 100;
  if (metrics.ttfbMs > 2500) perf -= 30;
  else if (metrics.ttfbMs > 1500) perf -= 20;
  else if (metrics.ttfbMs > 800) perf -= 10;
  if (metrics.totalMs > 5000) perf -= 25;
  else if (metrics.totalMs > 3000) perf -= 15;
  if (metrics.htmlBytes > 1_000_000) perf -= 20;
  else if (metrics.htmlBytes > 500_000) perf -= 10;
  if (metrics.scriptCount > 40) perf -= 15;
  else if (metrics.scriptCount > 20) perf -= 8;

  let seo = 100;
  if (!metrics.hasTitle) seo -= 20;
  if (!metrics.hasMetaDescription) seo -= 20;
  if (!metrics.hasH1) seo -= 20;
  if (metrics.h1Count > 1) seo -= 8;
  if (metrics.imagesWithoutAlt > 0) seo -= Math.min(20, metrics.imagesWithoutAlt * 2);
  if (metrics.imagesEmptyAltLinked > 0) seo -= Math.min(8, metrics.imagesEmptyAltLinked * 2);
  if (!metrics.hasRobots) seo -= 10;
  if (metrics.robotsGooglebotBlocked) seo -= 25;
  else if (metrics.robotsAssetsBlocked) seo -= 8;
  if (!metrics.hasSitemap) seo -= 10;

  // Security score is computed from security/malware-focused findings only.
  // This avoids over-penalizing sites for non-security issues and keeps
  // "missing headers" from dominating the entire security posture.
  let security = 100;
  const secIssues = (issues || []).filter((i) => i.category === "security" || i.category === "malware");
  const secCounts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const i of secIssues) secCounts[i.severity] = (secCounts[i.severity] || 0) + 1;
  security -= secCounts.critical * 24;
  security -= secCounts.high * 12;
  security -= secCounts.medium * 6;
  security -= secCounts.low * 2;

  const headerOnlyIssues = secIssues.filter((i) =>
    /security headers missing|Missing SPF Record|Weak \/ Missing DMARC Policy|DMARC policy is/i.test(String(i.title || "")),
  ).length;
  // Reduce penalty when all security findings are hardening gaps only.
  if (secIssues.length > 0 && headerOnlyIssues === secIssues.length) {
    security += 10;
  }

  const hardRiskSignals = secIssues.filter((i) =>
    /malware|backdoor|phishing|exposed|obfuscated|redirect|card skimmer|not served over https|TLS certificate close to expiry/i.test(String(i.title || "")),
  ).length;
  if (hardRiskSignals > 0) security -= Math.min(18, hardRiskSignals * 3);

  if (!metrics.isHttps) security -= 25;
  if (metrics.tlsDaysLeft !== null && metrics.tlsDaysLeft < 15) security -= 20;
  else if (metrics.tlsDaysLeft !== null && metrics.tlsDaysLeft < 30) security -= 10;

  perf = Math.max(0, Math.min(100, perf));
  seo = Math.max(0, Math.min(100, seo));
  security = Math.max(0, Math.min(100, security));
  const overall = Math.round(perf * 0.35 + seo * 0.30 + security * 0.35);
  return { performance: Math.round(perf), seo: Math.round(seo), security: Math.round(security), overall };
}

function getUrgencyProfile(scores, sevCount) {
  if ((sevCount.critical || 0) > 0) {
    return {
      level: "Immediate",
      label: "Immediate action recommended",
      reason: "Critical issues detected that can harm trust, ranking, or security posture.",
      eta: "Start within 24 hours",
    };
  }
  if ((sevCount.high || 0) >= 2 || scores.overall < 65) {
    return {
      level: "High",
      label: "Action needed this week",
      reason: "Multiple high-impact issues are likely reducing lead conversion and visibility.",
      eta: "Start within 3-5 days",
    };
  }
  if ((sevCount.high || 0) === 1 || scores.overall < 80) {
    return {
      level: "Moderate",
      label: "Improve in the next sprint",
      reason: "No severe outage-level issue, but clear optimization opportunities exist.",
      eta: "Start within 2 weeks",
    };
  }
  return {
    level: "Low",
    label: "Maintain and monitor",
    reason: "Baseline is stable. Focus on ongoing improvements and regression prevention.",
    eta: "Monthly check cadence",
  };
}

function topActions(issues) {
  return sortIssuesForPriority(issues)
    .slice(0, 3)
    .map((i, idx) => ({
      priority: idx + 1,
      severity: i.severity,
      title: i.title,
      category: i.category,
      recommendation: i.recommendation,
    }));
}

// ── Malware / Suspicious Content Detection ──────────────────────────────────

const SUSPICIOUS_SCRIPT_DOMAINS = [
  // Typosquatted analytics/CDN domains commonly used in malware campaigns
  /gtag-manager\./i,
  /googie-analytics\./i,
  /google-tag-manager\.(org|net|co|info)/i,
  /analytics-google\./i,
  /cdn-jquery\./i,
  /jquery-cdn\./i,
  /cloudflare-cdn\./i,
  /bootstrapcdn\.org/i,
  /fontawesome-cdn\./i,
  /ajax-googleapis\./i,
  /statcounter\.online/i,
  /pixel-track\./i,
  /track-pixel\./i,
  /webtrack\.(pw|xyz|top|club)/i,
  /counter\.(icu|dev|buzz)/i,
  /seorank\.(pw|xyz)/i,
];

const TRUSTED_REDIRECT_DOMAINS = [
  /(^|\.)google\.com$/i,
  /(^|\.)googletagmanager\.com$/i,
  /(^|\.)google-analytics\.com$/i,
  /(^|\.)doubleclick\.net$/i,
  /(^|\.)linkedin\.com$/i,
  /(^|\.)licdn\.com$/i,
  /(^|\.)facebook\.com$/i,
  /(^|\.)meta\.com$/i,
  /(^|\.)bing\.com$/i,
  /(^|\.)techtarget\.com$/i,
  /(^|\.)cloudflare\.com$/i,
  /(^|\.)jsdelivr\.net$/i,
  /(^|\.)unpkg\.com$/i,
];

function detectMalware(pageText, inlineScriptText, allScriptSrc, $, parsedUrl) {
  const flags = [];
  const hostname = parsedUrl.hostname;

  // 1. Obfuscated eval — hallmark of injected malware payloads
  const evalObfPatterns = [
    { re: /eval\s*\(\s*atob\s*\(/i,                         label: "eval(atob(...))" },
    { re: /eval\s*\(\s*String\.fromCharCode\s*\(/i,          label: "eval(String.fromCharCode(...))" },
    { re: /eval\s*\(\s*unescape\s*\(/i,                      label: "eval(unescape(...))" },
    { re: /eval\s*\(\s*decodeURIComponent\s*\(/i,            label: "eval(decodeURIComponent(...))" },
    { re: /eval\s*\(\s*\w+\s*\(\s*['"][A-Za-z0-9+/]{40,}/i, label: "eval(encoded_payload)" },
  ];
  for (const { re, label } of evalObfPatterns) {
    const m = inlineScriptText.match(re);
    if (m) {
      const ctx = inlineScriptText.slice(Math.max(0, m.index - 10), m.index + 80).replace(/\s+/g, " ").trim();
      flags.push({ type: "obfuscated_eval", detail: `${label} — matched: "${ctx}"` });
    }
  }

  // 2. Large base64 blobs in inline scripts (>200 chars of base64 is suspicious)
  const b64Matches = inlineScriptText.match(/(?:atob|base64[_-]?decode)\s*\(\s*['"][A-Za-z0-9+/]{200,}={0,2}['"]\s*\)/gi) || [];
  if (b64Matches.length > 0) {
    const preview = b64Matches[0].slice(0, 80).trim();
    flags.push({ type: "base64_payload", detail: `${b64Matches.length} large base64 blob(s) in script — e.g. "${preview}…"` });
  }

  // 3. Hidden / zero-size iframes pointing to external domains
  const hiddenIframes = $("iframe").toArray().filter((el) => {
    const style  = ($(el).attr("style") || "").replace(/\s/g, "").toLowerCase();
    const width  = parseInt($(el).attr("width")  || "100", 10);
    const height = parseInt($(el).attr("height") || "100", 10);
    const src    = $(el).attr("src") || "";
    const isHidden =
      style.includes("display:none") || style.includes("visibility:hidden") ||
      style.includes("opacity:0") || width === 0 || height === 0 ||
      $(el).attr("hidden") !== undefined;
    const isExternal = /^https?:\/\//i.test(src) && !src.includes(hostname);
    return isHidden && isExternal && src.length > 0;
  });
  if (hiddenIframes.length > 0) {
    flags.push({
      type: "hidden_iframe",
      detail: `${hiddenIframes.length} hidden iframe(s) pointing to external domain(s): ` +
        hiddenIframes.map((el) => $(el).attr("src") || "").slice(0, 3).join(", "),
    });
  }

  // 4. Suspicious external script domains (typosquatting, malware CDNs)
  const suspiciousSrcs = allScriptSrc.filter((src) =>
    SUSPICIOUS_SCRIPT_DOMAINS.some((re) => re.test(src)) &&
    !src.includes(hostname),
  );
  if (suspiciousSrcs.length > 0) {
    flags.push({
      type: "suspicious_script_domain",
      detail: `Script loaded from suspicious domain: ${suspiciousSrcs.slice(0, 3).join(", ")}`,
    });
  }

  // 5. Credit card skimmer pattern — keylogger or form-intercept on checkout/payment pages
  const skimmerPatterns = [
    { re: /document\.addEventListener\s*\(\s*['"]keyup['"]/i,              label: "keyup listener on document" },
    { re: /document\.addEventListener\s*\(\s*['"]keydown['"]/i,            label: "keydown listener on document" },
    { re: /window\.addEventListener\s*\(\s*['"]message['"]/i,              label: "cross-frame message listener" },
    { re: /\.value\s*[+,;]\s*(?:fetch|XMLHttpRequest|navigator\.sendBeacon)/i, label: "form value exfiltration" },
    { re: /document\.querySelector\s*\(['"]\[name=['"]\s*(?:card|cvv|cc_|credit)/i, label: "card field selector" },
    { re: /(?:fetch|XMLHttpRequest)\s*.*\b(?:card|cvv|pan|cc_num|credit.card)/i,    label: "card data in network request" },
  ];
  const skimmerHits = skimmerPatterns.filter(({ re }) => re.test(inlineScriptText));
  if (skimmerHits.length >= 2) {
    // Get a snippet from the first hit for context
    const firstHit = skimmerPatterns.find(({ re }) => re.test(inlineScriptText));
    const snipM = firstHit && inlineScriptText.match(firstHit.re);
    const snip = snipM ? inlineScriptText.slice(Math.max(0, snipM.index - 5), snipM.index + 70).replace(/\s+/g, " ").trim() : null;
    flags.push({
      type: "card_skimmer_pattern",
      detail: `Possible card skimmer — ${skimmerHits.length} indicators: ${skimmerHits.map((h) => h.label).join("; ")}${snip ? `. Near: "${snip}"` : ""}`,
    });
  }

  // 6. Suspicious meta refresh redirect to external domain
  const metaRefreshContent = $('meta[http-equiv="refresh"]').attr("content") || "";
  if (metaRefreshContent) {
    const urlMatch = metaRefreshContent.match(/url\s*=\s*(.+)/i);
    if (urlMatch) {
      const refreshTarget = urlMatch[1].replace(/['";]/g, "").trim();
      if (/^https?:\/\//i.test(refreshTarget) && !refreshTarget.includes(hostname)) {
        flags.push({ type: "redirect_injection", detail: `meta refresh redirects to external URL: ${refreshTarget}` });
      }
    }
  }

  // 7. Spam link injection — large count of external links to unrelated domains
  const allLinks = $("a[href]").toArray().map((el) => $(el).attr("href") || "");
  const externalLinks = allLinks.filter((h) => /^https?:\/\//i.test(h) && !h.includes(hostname));
  const uniqueExternalDomains = new Set(
    externalLinks.map((h) => { try { return new URL(h).hostname; } catch { return ""; } }).filter(Boolean),
  );
  if (uniqueExternalDomains.size > 50) {
    flags.push({
      type: "link_injection",
      detail: `Unusually high number of outbound links to ${uniqueExternalDomains.size} external domains (possible SEO spam injection)`,
    });
  }

  // 8. document.write usage with external resource (robust rewrite)
  const docWriteFlag = detectDocumentWriteInjection(inlineScriptText, hostname);
  if (docWriteFlag) {
    flags.push({ type: "document_write_injection", detail: docWriteFlag.detail });
  }

  // 9. Fake admin / phishing login forms pointing to external endpoints
  const forms = $("form").toArray();
  for (const form of forms) {
    const action = $(form).attr("action") || "";
    const hasPasswordField = $(form).find('input[type="password"]').length > 0;
    if (hasPasswordField && /^https?:\/\//i.test(action) && !action.includes(hostname)) {
      flags.push({ type: "phishing_form", detail: `Login form submits to external URL: ${action}` });
    }
  }

  return flags;
}

function enrichMalwareFlag(flag) {
  const base = flag || {};
  if (base.confidence && base.reason && base.detector) return base;

  const detail = String(base.detail || "");
  const t = String(base.type || "");

  let confidence = "medium";
  let reason = "heuristic_match";
  let detector = "legacy-malware";

  if (/target_listed|external_resource|wp_backdoor|exposed_env_file|exposed_git_config|exposed_config_file|card_skimmer_pattern|phishing_form|obfuscated_eval|base64_payload|hidden_iframe|redirect_injection/.test(t)) {
    confidence = "high";
  }
  if (/delayed_js_redirect_potential|link_injection|suspicious_redirect_domain|document_write_injection/.test(t)) {
    confidence = "medium";
  }
  if (/packed_obfuscated_js|hidden_content_injection/.test(t)) {
    confidence = "medium";
  }
  if (/detected:|listed on|HTTP 200|matched:/.test(detail)) {
    reason = "evidence_snippet_present";
  }
  if (/runSignatures|crypto_miner|pharma_spam|eval_chain|hidden_content/.test(t)) {
    detector = "signature-engine";
  }
  if (/target_listed|external_resource/.test(t)) {
    detector = "threat-feed";
    reason = "threat_feed_match";
  }

  const snippetMatch = detail.match(/(?:matched|code|Near):\s*["']([^"']{12,260})["']/i);
  const matchedSnippet = snippetMatch ? snippetMatch[1] : null;

  return {
    ...base,
    confidence,
    reason,
    detector,
    matched_snippet: matchedSnippet,
  };
}

function normalizeHost(host) {
  return String(host || "").toLowerCase().replace(/^www\./, "");
}

function isSameSite(targetUrl, hostname) {
  try {
    const h1 = normalizeHost(new URL(targetUrl).hostname);
    const h2 = normalizeHost(hostname);
    return h1 === h2 || h1.endsWith(`.${h2}`) || h2.endsWith(`.${h1}`);
  } catch {
    return false;
  }
}

function extractHttpUrls(text) {
  const re = /https?:\/\/[^\s"'`)<>\]]+/gi;
  return [...new Set((String(text || "").match(re) || []).map((u) => u.trim()))];
}

function isTrustedRedirectDomain(url) {
  try {
    const host = normalizeHost(new URL(url).hostname);
    return TRUSTED_REDIRECT_DOMAINS.some((re) => re.test(host));
  } catch {
    return false;
  }
}

async function fetchExternalScripts(allScriptSrc, baseUrl, profile = "balanced") {
  const cap = getExternalScriptCap(profile);
  const controllerTimeoutMs = getExternalScriptTimeoutMs(profile);
  const KNOWN_CDN = /googleapis\.com|gstatic\.com|cloudflare\.com|jquery\.com|bootstrapcdn\.com|jsdelivr\.net|unpkg\.com/i;

  const scriptUrls = [...new Set((allScriptSrc || [])
    .map((src) => {
      try {
        if (!src || src.startsWith("data:") || src.startsWith("javascript:")) return null;
        const abs = new URL(src, baseUrl).toString();
        if (KNOWN_CDN.test(abs)) return null;
        return abs;
      } catch {
        return null;
      }
    })
    .filter(Boolean))]
    .slice(0, cap);

  const maxBytesPerScript = 400_000;

  const fetched = await Promise.all(
    scriptUrls.map(async (url) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), controllerTimeoutMs);
      try {
        const res = await fetch(url, {
          redirect: "follow",
          signal: controller.signal,
          headers: SCANNER_FETCH_HEADERS,
        });
        if (!res.ok) return { url, text: "" };
        const contentType = (res.headers.get("content-type") || "").toLowerCase();
        if (!contentType.includes("javascript") && !contentType.includes("text/plain") && !contentType.includes("application/octet-stream")) {
          return { url, text: "" };
        }
        let txt = await res.text();
        if (txt.length > maxBytesPerScript) txt = txt.slice(0, maxBytesPerScript);
        return { url, text: txt };
      } catch {
        return { url, text: "" };
      } finally {
        clearTimeout(timeout);
      }
    }),
  );

  return fetched.filter((s) => s.text);
}

// Allowlist of legitimate "setTimeout + location" patterns frequently seen in
// real WordPress/marketing sites. None of these are malware indicators.
const LEGIT_REDIRECT_CONTEXTS = [
  /borlabs[-_]?cookie/i,
  /cookieyes/i,
  /iubenda/i,
  /onetrust/i,
  /cookiebot/i,
  /complianz/i,
  /termly/i,
  /usercentrics/i,
  /didomi/i,
  /klaro/i,
  /\bdataLayer\.push/i,
  /\bgtag\(/i,
  /wp\.i18n/i,
  /wp\.hooks/i,
  /_wpUtilSettings/i,
  /async-hide/i,            // Google Optimize anti-flicker
  /antiflicker/i,
];

function detectDelayedRedirects(inlineScriptText, externalScripts, hostname) {
  const findings = [];
  const externalCombined = (externalScripts || []).map((s) => `\n/* ${s.url} */\n${s.text}`).join("\n");
  const scriptCorpus = `${inlineScriptText || ""}\n${externalCombined}`;

  // Tightened delayed-redirect patterns. Each must capture an EXPLICIT
  // assignment of `(window|document|top).location(.href|.replace|.assign)` to
  // a string literal that starts with http(s):// — i.e. a real navigation, not
  // just any code that mentions "location".
  // Capture group 1 = the destination URL; capture group 2 = the delay in ms.
  const navLiteralUrl = `['"\`](https?:\\/\\/[^'"\`]+)['"\`]`;
  const navTargetRe = new RegExp(
    `(?:window\\.|document\\.|top\\.)?location(?:\\.href|\\.replace|\\.assign)?\\s*(?:=|\\()\\s*${navLiteralUrl}`,
    "i",
  );

  const delayedPatterns = [
    // setTimeout(() => { ... location.href = "https://..."; }, 1234)
    new RegExp(
      `setTimeout\\s*\\(\\s*(?:function\\s*\\([^)]*\\)\\s*\\{|\\([^)]*\\)\\s*=>\\s*\\{?)[\\s\\S]{0,500}?` +
        `(?:window\\.|document\\.|top\\.)?location(?:\\.href|\\.replace|\\.assign)?\\s*(?:=|\\()\\s*` +
        navLiteralUrl +
        `[\\s\\S]{0,200}?,\\s*(\\d{3,7})\\s*\\)`,
      "gi",
    ),
    // setTimeout("location.href='https://...'", 1234) – rarer, but possible
    new RegExp(
      `setTimeout\\s*\\(\\s*['"\`][\\s\\S]{0,200}?location[\\s\\S]{0,200}?` +
        `(https?:\\/\\/[^'"\`\\s]+)[\\s\\S]{0,80}?['"\`]\\s*,\\s*(\\d{3,7})\\s*\\)`,
      "gi",
    ),
  ];

  const delayedRedirectTargets = []; // [{url, delayMs}]
  for (const re of delayedPatterns) {
    for (const m of scriptCorpus.matchAll(re)) {
      const url = m[1];
      const delayMs = Number(m[2] || 0);
      if (url && !isSameSite(url, hostname)) {
        delayedRedirectTargets.push({ url, delayMs: Number.isFinite(delayMs) ? delayMs : null });
      }
    }
  }

  if (delayedRedirectTargets.length === 0) return findings;

  // Skip when ALL captured targets are inside known legitimate consent /
  // analytics / WordPress core code (and not on a suspicious TLD).
  const suspiciousTldRe = /\.(xyz|top|click|buzz|icu|shop|monster|rest|fit|gq|tk|pw|cf|ml|ga)(\/|$)/i;
  const filteredTargets = delayedRedirectTargets.filter(({ url }) => {
    if (suspiciousTldRe.test(url)) return true; // never allowlist if TLD is sus
    if (isTrustedRedirectDomain(url)) return false; // google.com, GTM, etc.
    // If a redirect lives inside a clearly legit consent/analytics block, drop it.
    const surroundingMatch = scriptCorpus.match(
      new RegExp(`.{0,400}${url.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&")}.{0,400}`),
    );
    const surrounding = surroundingMatch ? surroundingMatch[0] : "";
    if (LEGIT_REDIRECT_CONTEXTS.some((re) => re.test(surrounding))) return false;
    return true;
  });

  if (filteredTargets.length === 0) return findings;

  const targetUrls = [...new Set(filteredTargets.map((t) => t.url))];
  const maxDelay = filteredTargets.reduce((acc, t) => (t.delayMs && t.delayMs > acc ? t.delayMs : acc), 0);

  const suspiciousTldHits = targetUrls.filter((u) => suspiciousTldRe.test(u));
  const trustedHits = targetUrls.filter((u) => isTrustedRedirectDomain(u));
  const untrustedHits = targetUrls.filter((u) => !isTrustedRedirectDomain(u) && !suspiciousTldRe.test(u));

  if (suspiciousTldHits.length > 0) {
    findings.push({
      type: "delayed_js_redirect_high_confidence",
      detail: `Delayed JavaScript redirect to suspicious external URL(s): ${suspiciousTldHits.slice(0, 3).join(", ")} (max delay ${maxDelay || "unknown"}ms).`,
      targets: suspiciousTldHits,
    });
  } else if (untrustedHits.length > 0) {
    findings.push({
      type: "delayed_js_redirect_potential",
      detail: `Delayed redirect to non-allowlisted external URL(s): ${untrustedHits.slice(0, 3).join(", ")} (max delay ${maxDelay || "unknown"}ms). Verify this is intentional.`,
      targets: untrustedHits,
    });
  }
  // Trusted-domain redirects (Google, GTM, LinkedIn, etc.) intentionally do
  // not produce a finding – they are benign analytics / consent flows.

  return findings;
}

function toBranchKey(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function analyzeImageAlts($) {
  let missing = 0;
  let empty = 0;
  let emptyLinked = 0;
  $("img").each((_, el) => {
    const alt = $(el).attr("alt");
    if (alt === undefined) {
      missing += 1;
      return;
    }
    if (String(alt).trim()) return;
    empty += 1;
    const parent = $(el).parent();
    const tag = String(parent.get(0)?.tagName || "").toLowerCase();
    const parentText = parent.text().replace(/\s+/g, " ").trim();
    if ((tag === "a" || tag === "button") && !parentText) emptyLinked += 1;
  });
  return { missing, empty, emptyLinked };
}

function extractUniqueMatches(text, regex) {
  const out = new Set();
  for (const match of String(text || "").matchAll(regex)) {
    const val = match && (match[1] || match[0]);
    if (val) out.add(String(val).trim());
  }
  return [...out];
}

function buildOutreachInsights({ issues, tracking, scores, urgency }) {
  const hasSecurity = (issues || []).some((i) => i.category === "security");
  const hasPerformance = (issues || []).some((i) => i.category === "performance");
  const hasSeo = (issues || []).some((i) => i.category === "seo");
  const topIssue = (issues || [])[0] || null;
  const trackingMissing = [];
  if (!tracking.ga4?.detected && !tracking.gtag?.detected) trackingMissing.push("Google Analytics");
  if (!tracking.gtm?.detected) trackingMissing.push("Google Tag Manager");
  if (!tracking.meta_pixel?.detected) trackingMissing.push("Meta Pixel");

  const serviceAngles = [];
  if (hasPerformance) serviceAngles.push("Performance Optimization");
  if (hasSecurity) serviceAngles.push("Security Hardening");
  if (hasSeo) serviceAngles.push("Technical SEO Audit");
  if (trackingMissing.length > 0) serviceAngles.push("Tracking Setup and Attribution");

  const hooks = [];
  if (topIssue) hooks.push(`We noticed: ${topIssue.title} (${topIssue.severity}).`);
  if (trackingMissing.length > 0) hooks.push(`Tracking gaps detected: ${trackingMissing.join(", ")}.`);
  hooks.push(`Overall health score is ${scores.overall}/100 with ${urgency.label.toLowerCase()}.`);

  return {
    top_problem: topIssue
      ? {
          title: topIssue.title,
          category: topIssue.category,
          severity: topIssue.severity,
          evidence: topIssue.evidence,
        }
      : null,
    tracking_gaps: trackingMissing,
    recommended_service_angles: serviceAngles,
    cold_email_hooks: hooks,
  };
}

function buildActionableTree({ issues, scores, issueCounts, urgency, metrics, finalUrl, missingHeaders, tracking }) {
  const byCategory = { security: [], seo: [], performance: [], other: [] };
  for (const issue of issues || []) {
    const category = byCategory[issue.category] ? issue.category : "other";
    byCategory[category].push({
      branch_key: toBranchKey(issue.title),
      severity: issue.severity,
      title: issue.title,
      evidence: issue.evidence,
      recommendation: issue.recommendation,
    });
  }

  const securityIssueByKey = Object.fromEntries(byCategory.security.map((i) => [i.branch_key, i]));

  return {
    summary: {
      overall_score: scores.overall,
      urgency_level: urgency.level,
      total_issues: (issues || []).length,
      critical_count: issueCounts.critical || 0,
      high_count: issueCounts.high || 0,
      medium_count: issueCounts.medium || 0,
      low_count: issueCounts.low || 0,
    },
    branches: {
      security: {
        score: scores.security,
        issue_count: byCategory.security.length,
        issues: byCategory.security,
        sub_branches: {
          headers_missing: {
            active: missingHeaders.length > 0,
            missing_headers: missingHeaders,
            issue: securityIssueByKey.security_headers_missing || null,
          },
          tls_expiry: {
            active: metrics.tls_days_left !== null && metrics.tls_days_left < 30,
            days_left: metrics.tls_days_left,
            valid_to: metrics.tls_valid_to,
            issue: securityIssueByKey.tls_certificate_close_to_expiry || null,
          },
          https_enforcement: {
            active: String(finalUrl || "").startsWith("https://") === false,
            issue: securityIssueByKey.site_not_served_over_https || null,
          },
        },
      },
      seo: {
        score: scores.seo,
        issue_count: byCategory.seo.length,
        issues: byCategory.seo,
        sub_branches: {
          title_tag: { active: !!byCategory.seo.find((i) => i.branch_key === "missing_page_title") },
          meta_description: { active: !!byCategory.seo.find((i) => i.branch_key === "missing_meta_description") },
          h1_structure: {
            active: !!byCategory.seo.find((i) => i.branch_key === "no_h1_heading_detected" || i.branch_key === "multiple_h1_headings"),
          },
          robots: { active: !metrics.has_robots || !!metrics.robots_googlebot_blocked || !!metrics.robots_assets_blocked },
          sitemap: { active: !metrics.has_sitemap },
        },
      },
      performance: {
        score: scores.performance,
        issue_count: byCategory.performance.length,
        issues: byCategory.performance,
        sub_branches: {
          slow_ttfb: { active: !!byCategory.performance.find((i) => i.branch_key === "slow_server_response_ttfb"), ttfb_ms: metrics.ttfb_ms },
          heavy_scripts: { active: !!byCategory.performance.find((i) => i.branch_key === "heavy_script_usage"), script_count: metrics.script_count },
          large_html: { active: !!byCategory.performance.find((i) => i.branch_key === "large_html_payload"), html_kb: metrics.html_kb },
        },
      },
      other: {
        issue_count: byCategory.other.length,
        issues: byCategory.other,
      },
      analytics: {
        issue_count: byCategory.other.filter((i) => i.branch_key.includes("analytics") || i.branch_key.includes("tracking")).length,
        providers: {
          ga4: tracking.ga4,
          gtag: tracking.gtag,
          gtm: tracking.gtm,
          meta_pixel: tracking.meta_pixel,
          hotjar: tracking.hotjar,
        },
        sub_branches: {
          google_analytics: {
            active: tracking.ga4.detected || tracking.gtag.detected,
            ids: [...(tracking.ga4.measurement_ids || []), ...(tracking.gtag.measurement_ids || [])],
          },
          google_tag_manager: {
            active: tracking.gtm.detected,
            container_ids: tracking.gtm.container_ids || [],
          },
          meta_pixel: {
            active: tracking.meta_pixel.detected,
            pixel_ids: tracking.meta_pixel.pixel_ids || [],
          },
          hotjar: {
            active: tracking.hotjar.detected,
            site_ids: tracking.hotjar.site_ids || [],
          },
        },
      },
    },
  };
}

async function fetchSiteHtaccess(finalUrl) {
  try {
    const origin = new URL(finalUrl).origin;
    const signal = AbortSignal.timeout(8000);
    const res = await fetch(`${origin}/.htaccess`, {
      method: "GET",
      redirect: "follow",
      signal,
      headers: {
        "user-agent": "BrandbeesScanner/1.0 (+https://scanner.brandbees.net)",
        accept: "text/plain,*/*",
      },
    });
    if (!res.ok) return null;
    const text = await res.text();
    return text.length > 512000 ? null : text;
  } catch {
    return null;
  }
}

function helperFileUrlRequested(helperFileUrl) {
  return Boolean(helperFileUrl && String(helperFileUrl).trim());
}

/** Top-level malware fields when the client sent helper_file_url (always, even if fetch failed). */
function helperMalwareResponseFields(helperRequested, helperResult) {
  if (!helperRequested) return {};
  const file_threats = (helperResult && helperResult.file_threats) || [];
  const db_threats = (helperResult && helperResult.db_threats) || [];
  return buildHelperMalwareFields(file_threats, db_threats);
}

/** Download + parse helper JSON — independent of page validity or skipped_modules. */
async function awaitHelperFileCore(helperPromise, issues) {
  let helperResult;
  try {
    helperResult = await helperPromise;
  } catch (err) {
    console.warn(
      "[helper] scan integration error — continuing without helper data:",
      err instanceof Error ? err.message : String(err),
    );
    helperResult = { ...EMPTY_HELPER_RESULT };
  }

  for (const issue of issuesFromFileThreats(helperResult.file_threats)) {
    pushIssue(issues, issue);
  }
  return helperResult;
}

/** Optional HTML/.htaccess threats merged into helper file_threats (full page scan only). */
async function mergeHelperPageThreats(helperResult, issues, pageContext) {
  if (!pageContext || !pageContext.runFullAnalysis) {
    delete helperResult._helper_raw;
    return helperResult;
  }

  const beforeLen = helperResult.file_threats.length;
  const raw = helperResult._helper_raw;
  const htaccessText =
    (raw && (raw.htaccess || raw.htaccess_content)) ||
    (await fetchSiteHtaccess(pageContext.finalUrl));
  const pageThreats = detectSprint1PageThreats({
    html: pageContext.html || "",
    finalUrl: pageContext.finalUrl,
    htaccessText,
  });
  helperResult.file_threats = [...helperResult.file_threats, ...pageThreats];
  delete helperResult._helper_raw;

  for (const issue of issuesFromFileThreats(helperResult.file_threats.slice(beforeLen))) {
    pushIssue(issues, issue);
  }
  return helperResult;
}

async function applyPluginVulnScan(vulnPromise, issues) {
  let plugin_vulnerabilities = [];
  try {
    plugin_vulnerabilities = await vulnPromise;
  } catch (err) {
    console.warn(
      "[vuln] plugin vulnerability check failed — continuing without vuln data:",
      err instanceof Error ? err.message : String(err),
    );
  }
  for (const issue of issuesFromPluginVulnerabilities(plugin_vulnerabilities)) {
    pushIssue(issues, issue);
  }
  return plugin_vulnerabilities;
}

function parseRequestedModules(options = {}) {
  if (!Object.prototype.hasOwnProperty.call(options, "modules") || options.modules == null) return null;
  const raw = Array.isArray(options.modules) ? options.modules.join(",") : String(options.modules);
  return new Set(raw.split(",").map((item) => item.trim().toLowerCase()).filter(Boolean));
}

function wantsModule(requested, name) {
  return !requested || requested.has(name);
}

function skippedIndexedPages() {
  return {
    mode: "sample_and_confirm",
    source: "skipped",
    status: "skipped",
    note: "Indexed pages were not requested. Tick Indexed pages on the scan form to fetch a fresh Google sample. A saved result is reused when one exists.",
    query: null,
    indexed_sample: [],
    flagged: [],
    checked_urls: 0,
    serper_queries: 0,
    issues: [],
  };
}

async function runScan(url, options = {}) {
  const scanProfile = resolveScanProfile(options, SCAN_PROFILE);
  const requestedModules = parseRequestedModules(options);
  const profileConfig = getScanProfileConfig(scanProfile);
  const helperFileUrl = options.helper_file_url ?? options.helperFileUrl;
  const pluginData = options.plugin_data ?? options.pluginData ?? null;
  const hasHelperFileUrl = helperFileUrlRequested(helperFileUrl);

  const normalizedUrl = normalizeUrl(url);
  const parsed = new URL(normalizedUrl);
  const issues = [];

  // Helper JSON is collected by the WP plugin — run in parallel, not gated on page validity.
  const helperPromise = hasHelperFileUrl
    ? processHelperFile({ scanUrl: normalizedUrl, helperFileUrl })
    : null;
  const vulnPromise = checkPluginVulnerabilities(pluginData);

  let fetchBundle;
  try {
    fetchBundle = await fetchTextWithTiming(normalizedUrl);
  } catch (e) {
    const classified = classifyScanError(e);
    const networkDiagnostics = await getNetworkDiagnostics(normalizedUrl);
    const scannedAt = new Date().toISOString();
    const scanId = crypto.randomUUID();
    const targetThreat = lookupThreatByUrlAndHost(normalizedUrl);
    if (targetThreat && targetThreat.listed) {
      pushIssue(issues, {
        category: "malware",
        severity: "critical",
        title: `Scanned URL is listed on ${targetThreat.sourceLabel || targetThreat.source}`,
        evidence: `Scanned URL/host is listed` +
          (targetThreat.threat ? ` as ${targetThreat.threat}` : "") +
          (targetThreat.dateAdded ? ` (added ${targetThreat.dateAdded})` : "") + ".",
        recommendation: "Investigate immediately before retrying outreach or remediation scans.",
      });
    }
    pushIssue(issues, {
      category: "other",
      severity: "medium",
      title: "Website could not be reached by scanner",
      evidence: `${classified.detail}. DNS addresses: ${
        (networkDiagnostics.dns && networkDiagnostics.dns.addresses || [])
          .map((a) => `${a.address}/${a.family}`)
          .join(", ") || "none"
      }. TCP 443: ${
        networkDiagnostics.tcp && networkDiagnostics.tcp.https
          ? (networkDiagnostics.tcp.https.reachable ? "reachable" : `failed (${networkDiagnostics.tcp.https.error || "unknown"})`)
          : "not checked"
      }.`,
      recommendation: "Verify the site is publicly reachable from the production VPS, check firewall/CDN rules, and whitelist the scanner IP or user-agent if needed.",
    });

    const helperResult = helperPromise
      ? await awaitHelperFileCore(helperPromise, issues)
      : { ...EMPTY_HELPER_RESULT };
    const plugin_vulnerabilities = await applyPluginVulnScan(vulnPromise, issues);

    const security_signals = buildSecuritySignals(pluginData);
    let tlsInfoNet = { daysLeft: null, validTo: null };
    try {
      tlsInfoNet = await getTlsDays(parsed.hostname);
    } catch {
      /* optional TLS probe */
    }
    const ssl_expiry_date = sslExpiryDateFromValidTo(tlsInfoNet.validTo);

    const sevCount = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const i of issues) sevCount[i.severity] = (sevCount[i.severity] || 0) + 1;
    const scores = { performance: 0, seo: 0, security: targetThreat && targetThreat.listed ? 0 : 50, overall: 0 };
    const result = {
      scan_id: scanId,
      scanned_at: scannedAt,
      url: normalizedUrl,
      page_title: null,
      grade: "F",
      scores,
      security_signals,
      ssl_expiry_date,
      plugin_vulnerabilities,
      file_threats: helperResult.file_threats,
      ...helperMalwareResponseFields(hasHelperFileUrl, helperResult),
      recently_modified_files: helperResult.recently_modified_files,
      recently_modified: helperResult.recently_modified,
      helper_file_processed: helperResult.helper_file_processed,
      checksums_available: helperResult.checksums_available,
      checksums_reason: helperResult.checksums_reason,
      wordpress_detected: false,
      malware_flags: [],
      technology_detection: { cms: null, cms_version: null, wordpress: null, technologies: [] },
      threat_intel: {
        checked: true,
        hits: targetThreat && targetThreat.listed ? [{ kind: "target", url: normalizedUrl, ...targetThreat }] : [],
        lookup_candidates: threatLookupCandidates(parsed.hostname),
        feeds: feedsStatus(),
      },
      metrics: {
        ttfb_ms: null,
        total_ms: null,
        html_kb: 0,
        script_count: 0,
        images_without_alt: 0,
        tls_days_left: tlsInfoNet.daysLeft,
        tls_valid_to: tlsInfoNet.validTo,
        has_robots: false,
        has_sitemap: false,
        robots_googlebot_blocked: false,
        robots_assets_blocked: false,
      },
      tracking: {},
      outreach_insights: {
        summary: "The website could not be reached by the scanner, so only network and blacklist checks were completed.",
        talking_points: [],
      },
      issue_counts: sevCount,
      urgency: {
        level: targetThreat && targetThreat.listed ? "Immediate" : "High",
        label: "Scan blocked or timed out",
        reason: classified.user_message,
        eta: "Verify reachability before rerunning",
      },
      priority_actions: topActions(issues),
      issues,
      actionable_tree: null,
      seo_audit: null,
      robots_txt: null,
      contact_forms: null,
      site_seo: null,
      dns_checks: null,
      hosting_detection: null,
      network_diagnostics: networkDiagnostics,
      scan_quality: {
        partial: true,
        validity_status: "network_failure",
        confidence_overall: 0.2,
        response_status: null,
        response_content_type: null,
        blockers: ["network_failure"],
        reasons: [classified.user_message],
        challenge_markers: [],
        skipped_modules: ["html_analysis", "malware_html_signatures", "cms", "seo_audit", "site_crawler"],
        scan_profile: SCAN_PROFILE,
        malware_strictness: MALWARE_STRICTNESS,
        hosting_detection_mode: HOSTING_DETECTION_MODE,
      },
      report_url: `${BASE_REPORT_URL}/${scanId}.html`,
      report_json_url: `${BASE_REPORT_URL}/${scanId}.json`,
      report_seo_url: `${BASE_REPORT_URL}/${scanId}.seo.html`,
    };

    result.scan_status = "unreachable";
    result.action_plan = buildActionPlan(result);
    result.all_fixes = result.action_plan;
    result.top_fixes = result.action_plan.slice(0, 3);
    result.executive_summary = buildExecutiveSummary(result, result.action_plan);
    result.seo_tools = buildSeoToolsBundle(result);
    result.api_version = API_VERSION;
    result.api_docs_url = getApiDocsUrl();

    await fs.mkdir(REPORT_DIR, { recursive: true });
    await fs.writeFile(path.join(REPORT_DIR, `${scanId}.json`), JSON.stringify(result, null, 2), "utf8");
    await fs.writeFile(path.join(REPORT_DIR, `${scanId}.html`), buildReportHtml(result, { scannerHomeUrl: getScannerHomeUrl() }), "utf8");
    return result;
  }

  const { response, text, ttfbMs, totalMs } = fetchBundle;
  const htmlBytes = Buffer.byteLength(text, "utf8");
  const headers = response.headers;
  const finalUrl = response.url || normalizedUrl;
  const isHttps = finalUrl.startsWith("https://");
  warmScreenshot(finalUrl);

  let helperResult = { ...EMPTY_HELPER_RESULT };
  if (helperPromise) {
    helperResult = await awaitHelperFileCore(helperPromise, issues);
  }

  const validity = detectScanValidity({ response, text, finalUrl });
  const scanQuality = {
    partial: !validity.is_valid,
    validity_status: validity.is_valid ? "valid" : "invalid_context",
    confidence_overall: validity.confidence,
    response_status: validity.response_status,
    response_content_type: validity.response_content_type,
    blockers: validity.blockers,
    reasons: validity.reasons,
    challenge_markers: validity.challenge_markers,
    skipped_modules: [],
    scan_profile: SCAN_PROFILE,
    malware_strictness: MALWARE_STRICTNESS,
    hosting_detection_mode: HOSTING_DETECTION_MODE,
  };
  let runFullAnalysis = validity.is_valid;
  if (!runFullAnalysis) {
    scanQuality.skipped_modules.push("malware", "cms", "seo_audit", "site_crawler", "dns_checks", "threat_intel");
    pushIssue(issues, {
      category: "other",
      severity: "medium",
      title: "Scan context invalid or blocked",
      evidence: `Scanner could not verify a full page response (status ${validity.response_status || "unknown"}). Blockers: ${validity.blockers.join(", ") || "none"}.`,
      recommendation: "Re-run scan when the site is publicly reachable without anti-bot challenge, or whitelist the scanner user-agent/IP.",
    });
  }

  const $ = load(text || "");
  const title = $("title").first().text().trim();
  const metaDescription = $('meta[name="description"]').attr("content") || "";

  const siteReadiness = detectSiteReadiness({ text, $, title, metaDescription, finalUrl });
  scanQuality.site_readiness = siteReadiness;
  if (siteReadiness.ready === false && validity.is_valid) {
    validity.is_valid = false;
    validity.blockers.push("placeholder_page");
    validity.reasons.push(`site_readiness:${siteReadiness.kind}`);
    scanQuality.partial = true;
    scanQuality.validity_status = "placeholder";
    scanQuality.blockers.push("placeholder_page");
    if (!scanQuality.skipped_modules.length) {
      scanQuality.skipped_modules.push("malware", "cms", "seo_audit", "site_crawler", "dns_checks", "threat_intel");
    }
    runFullAnalysis = false;
    pushIssue(issues, {
      category: "other",
      severity: "medium",
      title: "No live website detected",
      evidence: siteReadiness.message,
      recommendation: "Publish a real homepage before running SEO or outreach audits. Placeholder, parking, and unpublished builder pages are excluded from graded scans.",
    });
  }
  const h1Count = $("h1").length;
  const hasH1 = h1Count > 0;
  const scriptCount = $("script").length;
  const imgAltStats = analyzeImageAlts($);
  const imagesWithoutAlt = imgAltStats.missing;
  const imagesEmptyAltLinked = imgAltStats.emptyLinked;
  const wpDetected =
    /wp-content|wp-includes|wordpress/i.test(text) ||
    !!$('meta[name="generator"][content*="WordPress"]').length;
  const wpInstallBases = wpDetected ? inferWordPressBases({ html: text, finalUrl }) : [`${parsed.protocol}//${parsed.host}`];
  const allScriptSrc = $("script[src]").toArray().map((s) => ($(s).attr("src") || "").trim()).filter(Boolean);
  const inlineScriptText = $("script").toArray().map((s) => $(s).html() || "").join("\n");
  const pageText = `${text}\n${inlineScriptText}`;

  const gaMeasurementIds = extractUniqueMatches(
    pageText,
    /\b(G-[A-Z0-9]{6,})\b/g,
  );
  const gtmContainerIds = extractUniqueMatches(
    pageText,
    /\b(GTM-[A-Z0-9]{4,})\b/g,
  );
  const metaPixelIds = extractUniqueMatches(
    pageText,
    /\bfbq\(["']init["']\s*,\s*["'](\d{6,})["']\)/g,
  );
  const hotjarIds = extractUniqueMatches(
    pageText,
    /\bhjid\s*[:=]\s*(\d{4,})/g,
  );

  const hasGtagScript = allScriptSrc.some((src) => /googletagmanager\.com\/gtag\/js/i.test(src));
  const hasGtagCalls = /gtag\(/i.test(pageText);
  const hasGaLegacy = /google-analytics\.com\/analytics\.js/i.test(pageText) || /ga\(/i.test(pageText);
  const hasGtmScript = allScriptSrc.some((src) => /googletagmanager\.com\/gtm\.js/i.test(src))
    || /googletagmanager\.com\/gtm\.js/i.test(pageText)
    || /google_tag_manager/i.test(pageText);
  const hasMetaPixel = /connect\.facebook\.net\/.*fbevents\.js/i.test(pageText) || /fbq\(/i.test(pageText);
  const hasHotjar = /static\.hotjar\.com/i.test(pageText) || /hotjar/i.test(pageText);

  // ── Malware detection ────────────────────────────────────────────────────
  const externalScripts = runFullAnalysis ? await fetchExternalScripts(allScriptSrc, finalUrl, scanProfile) : [];
  const redirectFindings = runFullAnalysis ? detectDelayedRedirects(inlineScriptText, externalScripts, parsed.hostname) : [];

  // New centralised signatures (crypto miners, pharma, packed JS, eval chain, hidden content, etc.)
  const newSigFlags = runFullAnalysis ? runSignatures({
    inlineScriptText,
    pageText,
    allScriptSrc,
    hostname: parsed.hostname,
    $,
  }) : [];

  const pathsToProbe = runFullAnalysis ? getProbePaths(scanProfile, wpDetected) : [];
  const rootProbePaths = new Set(["/.git/config", "/.env", "/.env.local", "/.env.production"]);
  const wpProbeBase = wpInstallBases[0] || `${parsed.protocol}//${parsed.host}`;

  // Probe each path with a GET request (not HEAD) so we can inspect the response body
  // and detect soft-404 pages that return HTTP 200 but serve an error HTML page.
  const probeResults = runFullAnalysis ? await Promise.all(
    pathsToProbe.map(async (p) => {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), scanProfile === "fast" ? 4000 : 6000);
        const baseForPath = rootProbePaths.has(p) ? `${parsed.protocol}//${parsed.host}` : wpProbeBase;
        const r = await fetch(`${baseForPath}${p}`, {
          method: "GET",
          redirect: "follow",
          signal: ctrl.signal,
          headers: { "user-agent": "BrandbeesScanner/1.0 (+https://scanner.brandbees.net)" },
        });
        clearTimeout(t);
        if (r.status !== 200) return { path: p, status: r.status };

        // Read first 2 KB to detect soft-404 HTML pages vs real exposed content
        const raw = await r.text();
        const snippet = raw.slice(0, 2048).toLowerCase();
        const ct = (r.headers.get("content-type") || "").toLowerCase();

        // Soft-404 detection: servers that return 200 for every URL often serve a full HTML page.
        // A real exposed config / git / env file will be plain-text or very short.
        const isSoftHtml =
          ct.includes("text/html") &&
          (snippet.includes("<!doctype") || snippet.includes("<html")) &&
          (snippet.includes("not found") ||
           snippet.includes("404") ||
           snippet.includes("error") ||
           snippet.includes("wp-login") ||
           snippet.includes("wp-content/themes") ||
           // If the response is a full WP page (has wp-content links) it's not the real file
           snippet.includes("wp-content") ||
           snippet.includes("page not found") ||
           raw.length > 5000); // Real .env / .git/config files are small; large = HTML page

        if (isSoftHtml) return { path: p, status: 404 }; // treat as not found

        return { path: p, status: 200, snippet: raw.slice(0, 300) };
      } catch {
        return { path: p, status: 0 };
      }
    }),
  ) : [];
  const backdoorFlags = detectExposedEnvFiles(probeResults);

  const malwareFlagsRaw = [
    ...(runFullAnalysis ? detectMalware(pageText, inlineScriptText, allScriptSrc, $, parsed) : []),
    ...redirectFindings,
    ...newSigFlags,
    ...backdoorFlags,
  ];
  const malwareFlags = malwareFlagsRaw.map(enrichMalwareFlag);

  // ── Open-source threat-intel feeds (5 feeds) ──────────────────────────────
  const threatHits = [];

  // Normalised map of feed source → { target_flag, external_flag }
  const FEED_FLAG_NAMES = {
    urlhaus:   { target: "urlhaus_target_listed",   external: "urlhaus_external_resource" },
    openphish: { target: "openphish_target_listed", external: "openphish_external_resource" },
    threatfox: { target: "threatfox_target_listed", external: "threatfox_external_resource" },
    botvrij:   { target: "botvrij_target_listed",   external: "botvrij_external_resource" },
    maldomain: { target: "maldomain_target_listed", external: "maldomain_external_resource" },
  };

  const targetThreat = lookupThreatByUrlAndHost(finalUrl);
  if (targetThreat && targetThreat.listed) {
    const flagNames = FEED_FLAG_NAMES[targetThreat.source] || { target: `${targetThreat.source}_target_listed` };
    malwareFlags.push({
      type: flagNames.target,
      detail: `Scanned URL/host is listed on ${targetThreat.sourceLabel}` +
        (targetThreat.threat ? ` as ${targetThreat.threat}` : "") +
        (targetThreat.dateAdded ? ` (added ${targetThreat.dateAdded})` : "") + ".",
      source: targetThreat.source,
      homepage: targetThreat.homepage,
    });
    threatHits.push({ kind: "target", url: finalUrl, ...targetThreat });
  }

  // Check every external script + iframe + redirect target against all feeds.
  const externalResources = new Set();
  for (const src of (runFullAnalysis ? allScriptSrc : [])) {
    try {
      const u = new URL(src, finalUrl).toString();
      if (!isSameSite(u, parsed.hostname)) externalResources.add(u);
    } catch { /* noop */ }
  }
  $(runFullAnalysis ? "iframe[src]" : "iframe[data-scan-skip=true]").each((_, el) => {
    const src = ($(el).attr("src") || "").trim();
    if (!src) return;
    try {
      const u = new URL(src, finalUrl).toString();
      if (!isSameSite(u, parsed.hostname)) externalResources.add(u);
    } catch { /* noop */ }
  });
  for (const finding of (runFullAnalysis ? redirectFindings : [])) {
    if (Array.isArray(finding.targets)) {
      for (const t of finding.targets) externalResources.add(t);
    }
  }
  // Per-source dedup by host
  const seenExternalSources = {};
  for (const resourceUrl of externalResources) {
    const hit = lookupThreatByUrlAndHost(resourceUrl);
    if (!hit || !hit.listed) continue;
    let host = "";
    try { host = new URL(resourceUrl).hostname; } catch { host = resourceUrl; }
    if (!seenExternalSources[hit.source]) seenExternalSources[hit.source] = new Set();
    if (seenExternalSources[hit.source].has(host)) continue;
    seenExternalSources[hit.source].add(host);
    const flagNames = FEED_FLAG_NAMES[hit.source] || { external: `${hit.source}_external_resource` };
    malwareFlags.push({
      type: flagNames.external,
      detail: `External resource ${resourceUrl} is hosted on a ${hit.sourceLabel}-listed domain` +
        (hit.threat ? ` (${hit.threat})` : "") + ".",
      source: hit.source,
      homepage: hit.homepage,
    });
    threatHits.push({ kind: "external", url: resourceUrl, ...hit });
  }

  // Convert malware flags into scored issues (original + new from NEW_SEVERITY_MAP)
  const malwareSeverityMap = {
    obfuscated_eval:          { severity: "critical", title: "Obfuscated JavaScript detected",                         recommendation: "Identify and remove obfuscated scripts. Perform a full server-side file integrity check." },
    base64_payload:           { severity: "critical", title: "Base64 encoded payload in script",                       recommendation: "Identify and remove obfuscated scripts. Perform a full server-side file integrity check." },
    hidden_iframe:            { severity: "critical", title: "Hidden iframe to external domain",                       recommendation: "Remove hidden iframes. Check theme/plugin files for unauthorized additions." },
    suspicious_script_domain: { severity: "critical", title: "Script loaded from suspicious domain",                  recommendation: "Remove the script immediately and audit how it was introduced (compromised plugin, theme, or hosting)." },
    card_skimmer_pattern:     { severity: "critical", title: "Possible card skimmer detected",                         recommendation: "Immediately audit all inline scripts on checkout pages. Remove unauthorized scripts and scan server files for injected code." },
    redirect_injection:       { severity: "critical", title: "Malicious redirect injection",                           recommendation: "Audit site files for unauthorized modifications and restore from a clean backup." },
    document_write_injection: { severity: "high",     title: "document.write() external resource injection",          recommendation: "Audit and remove document.write() calls loading external resources. Restore clean files if injected." },
    link_injection:           { severity: "high",     title: "Suspicious link spam injection",                        recommendation: "Remove injected outbound links. Audit theme and plugin files for unauthorized changes." },
    phishing_form:            { severity: "critical", title: "Phishing form — submits to external domain",            recommendation: "Remove the form immediately. Credentials may already be at risk — notify affected users." },
    delayed_js_redirect_high_confidence:{ severity: "critical", title: "Delayed JavaScript redirect to suspicious URL", recommendation: "Audit site files for unauthorized modifications and restore from a clean backup." },
    delayed_js_redirect_potential: { severity: "medium", title: "Potential delayed JavaScript redirect behavior",     recommendation: "Review JavaScript redirects. Verify any setTimeout-based redirects are intentional." },
    suspicious_redirect_domain:{ severity: "high",    title: "Suspicious redirect domain referenced in scripts",      recommendation: "Review JavaScript redirects. Remove any redirect to suspicious or unrecognised external domains." },
    urlhaus_target_listed:    { severity: "critical", title: "Scanned URL is listed on URLhaus malware feed",          recommendation: "The scanned URL is flagged as active malware. Investigate immediately and clean the site." },
    openphish_target_listed:  { severity: "critical", title: "Scanned URL is listed on OpenPhish phishing feed",      recommendation: "The scanned URL is flagged as a phishing site. Investigate immediately and clean the site." },
    urlhaus_external_resource:{ severity: "high",     title: "External resource hosted on URLhaus-listed domain",     recommendation: "Remove or block the flagged external resource." },
    openphish_external_resource:{ severity: "high",   title: "External resource hosted on OpenPhish-listed domain",   recommendation: "Remove or block the flagged external resource." },
    // New severity entries from malware-signatures.js
    ...Object.fromEntries(Object.entries(NEW_SEVERITY_MAP).map(([k, v]) => [k, v])),
  };
  let normalizedMalwareFlags = malwareFlags.map(enrichMalwareFlag);
  if (MALWARE_STRICTNESS === "high") {
    normalizedMalwareFlags = normalizedMalwareFlags.filter((f) => f.confidence === "high");
  } else if (MALWARE_STRICTNESS === "medium") {
    normalizedMalwareFlags = normalizedMalwareFlags.filter((f) => f.confidence !== "low");
  }
  for (const flag of normalizedMalwareFlags) {
    const mapped = malwareSeverityMap[flag.type] || { severity: "high", title: `Suspicious content: ${flag.type}`, recommendation: "Audit site files for unauthorized modifications and restore from a clean backup." };
    pushIssue(issues, {
      category: "malware",
      severity: mapped.severity,
      title: mapped.title,
      evidence: flag.detail,
      recommendation: mapped.recommendation || "Audit site files for unauthorized modifications and restore from a clean backup.",
    });
  }

  const tracking = {
    ga4: {
      detected: gaMeasurementIds.length > 0 || hasGtagScript,
      measurement_ids: gaMeasurementIds,
    },
    gtag: {
      detected: hasGtagScript || hasGtagCalls,
      measurement_ids: gaMeasurementIds,
    },
    google_analytics_legacy: {
      detected: hasGaLegacy,
    },
    gtm: {
      detected: hasGtmScript || gtmContainerIds.length > 0,
      container_ids: gtmContainerIds,
    },
    meta_pixel: {
      detected: hasMetaPixel || metaPixelIds.length > 0,
      pixel_ids: metaPixelIds,
    },
    hotjar: {
      detected: hasHotjar || hotjarIds.length > 0,
      site_ids: hotjarIds,
    },
  };

  if (!title) {
    pushIssue(issues, {
      category: "seo",
      severity: "high",
      title: "Missing page title",
      evidence: "No <title> tag detected on the scanned page.",
      recommendation: "Add a keyword-relevant title tag of 45–60 characters.",
    });
  }
  if (!metaDescription) {
    pushIssue(issues, {
      category: "seo",
      severity: "high",
      title: "Missing meta description",
      evidence: "No meta description found.",
      recommendation: "Add a compelling 130–150 character meta description.",
    });
  }
  if (!hasH1) {
    pushIssue(issues, {
      category: "seo",
      severity: "medium",
      title: "No H1 heading detected",
      evidence: "The page does not contain an H1 element.",
      recommendation: "Add one clear H1 aligned with search intent.",
      affected_urls: [finalUrl],
    });
  } else if (h1Count > 1) {
    pushIssue(issues, {
      category: "seo",
      severity: "low",
      title: "Multiple H1 headings",
      evidence: `Detected ${h1Count} H1 tags.`,
      recommendation: "Use a single primary H1 and demote others to H2/H3.",
      affected_urls: [finalUrl],
    });
  }
  if (imagesWithoutAlt > 0) {
    pushIssue(issues, {
      category: "seo",
      severity: imagesWithoutAlt > 5 ? "medium" : "low",
      title: "Images missing alt text",
      evidence: `${imagesWithoutAlt} image(s) without alt attributes.`,
      recommendation: "Add descriptive alt text for accessibility and image SEO.",
      affected_urls: [finalUrl],
    });
  }
  if (imagesEmptyAltLinked > 0) {
    pushIssue(issues, {
      category: "seo",
      severity: "medium",
      title: "Linked images with empty alt text",
      evidence: `${imagesEmptyAltLinked} image(s) use alt="" inside a link or button with no accessible name.`,
      recommendation: "Give linked images descriptive alt text, or add visible/aria text to the link.",
      affected_urls: [finalUrl],
    });
  }

  if (ttfbMs > 1500) {
    pushIssue(issues, {
      category: "performance",
      severity: ttfbMs > 2500 ? "high" : "medium",
      title: "Slow server response (TTFB)",
      evidence: `Time to first byte measured at ${(ttfbMs / 1000).toFixed(1)} s.`,
      recommendation: "Optimize hosting stack, caching, and backend query performance.",
      affected_urls: [finalUrl],
    });
  }
  if (htmlBytes > 500_000) {
    pushIssue(issues, {
      category: "performance",
      severity: htmlBytes > 1_000_000 ? "high" : "medium",
      title: "Large HTML payload",
      evidence: `HTML response size is ${(htmlBytes / 1024).toFixed(1)} KB.`,
      recommendation: "Reduce DOM size and remove unnecessary inline payload.",
    });
  }
  if (scriptCount > 20) {
    pushIssue(issues, {
      category: "performance",
      severity: scriptCount > 40 ? "high" : "medium",
      title: "Heavy script usage",
      evidence: `${scriptCount} script tags detected.`,
      recommendation: "Defer non-critical JS and remove unused third-party scripts.",
      affected_urls: [finalUrl],
    });
  }

  const securityHeaders = [
    ["content-security-policy", "CSP"],
    ["strict-transport-security", "HSTS"],
    ["x-frame-options", "X-Frame-Options"],
    ["x-content-type-options", "X-Content-Type-Options"],
    ["referrer-policy", "Referrer-Policy"],
    ["permissions-policy", "Permissions-Policy"],
  ];
  const missingHeaders = securityHeaders.filter(([h]) => !headers.get(h)).map(([, label]) => label);
  if (missingHeaders.length) {
    pushIssue(issues, {
      category: "security",
      severity: missingHeaders.length >= 3 ? "high" : "medium",
      title: "Security headers missing",
      evidence: `Missing: ${missingHeaders.join(", ")}.`,
      recommendation: "Add standard HTTP security headers at server or CDN level.",
    });
  }
  if (!isHttps) {
    pushIssue(issues, {
      category: "security",
      severity: "critical",
      title: "Site not served over HTTPS",
      evidence: `Final scanned URL is ${finalUrl}.`,
      recommendation: "Force HTTPS and install a valid TLS certificate.",
    });
  }

  const siteRoot = `${parsed.protocol}//${parsed.host}`;
  const robotsUrl = `${siteRoot}/robots.txt`;
  const sitemapCandidates = [
    `${siteRoot}/sitemap.xml`,
    ...(wpInstallBases || [])
      .filter((base) => base !== siteRoot)
      .map((base) => `${base}/sitemap.xml`),
  ];

  const [tlsInfo, robotsData, moduleBundle] = await Promise.all([
    parsed.protocol === "https:" ? getTlsDays(parsed.hostname) : Promise.resolve({ daysLeft: null, validTo: null }),
    (async () => {
      const robotsFetch = await fetchRobotsTxt(robotsUrl);
      const sitemapCheck = await firstReachableUrl(sitemapCandidates);
      return {
        robotsFetch,
        hasRobots: !!robotsFetch.exists,
        hasSitemap: sitemapCheck.exists,
        sitemapUrl: sitemapCheck.url || `${siteRoot}/sitemap.xml`,
      };
    })(),
    runFullAnalysis
      ? (async () => {
          const [techDetected, siteSeo, dnsResult, hostingDetection, structured_data, lighthouse] = await Promise.all([
            detectCms({ html: text, $, headers, finalUrl }).catch((e) => {
              console.warn("[cms] detection failed:", e && e.message);
              return null;
            }),
            crawlSite(finalUrl, profileConfig).catch((e) => {
              console.warn("[site-crawler] failed:", e && e.message);
              return null;
            }),
            checkDns(parsed.hostname).catch((e) => {
              console.warn("[dns-check] failed:", e && e.message);
              return null;
            }),
            detectHosting(finalUrl, headers, { mode: HOSTING_DETECTION_MODE, cookies: getSetCookies(headers) }).catch((e) => {
              console.warn("[hosting-detect] failed:", e && e.message);
              return null;
            }),
            Promise.resolve(detectStructuredData({
              $,
              title: title || null,
              metaDescription: metaDescription || null,
            })),
            wantsModule(requestedModules, "lighthouse")
              ? fetchLighthouseScores(finalUrl, { profile: scanProfile }).catch((e) => {
                  console.warn("[page-speed] failed:", e && e.message);
                  return null;
                })
              : Promise.resolve(null),
          ]);
          return { techDetected, siteSeo, dnsResult, hostingDetection, structured_data, lighthouse };
        })()
      : Promise.resolve({
          techDetected: null,
          siteSeo: null,
          dnsResult: null,
          hostingDetection: null,
          structured_data: null,
          lighthouse: null,
        }),
  ]);

  const { robotsFetch, hasSitemap, sitemapUrl } = robotsData;
  let scannedPath = "/";
  try {
    const scanned = new URL(finalUrl);
    scannedPath = `${scanned.pathname || "/"}${scanned.search || ""}`;
  } catch {
    scannedPath = "/";
  }
  const homepageNoindex = /\bnoindex\b/.test(String($('meta[name="robots"]').attr("content") || "").toLowerCase());
  const robotsTxt = analyzeRobotsTxt({
    fetchResult: robotsFetch,
    siteRoot,
    homepagePath: scannedPath,
    homepageNoindex,
    hasSitemap,
    sitemapUrl,
  });
  const hasRobots = !!robotsTxt.exists;

  if (tlsInfo.daysLeft !== null && tlsInfo.daysLeft < 30) {
    pushIssue(issues, {
      category: "security",
      severity: tlsInfo.daysLeft < 15 ? "critical" : "high",
      title: "TLS certificate close to expiry",
      evidence: `Certificate expires in ${tlsInfo.daysLeft} day(s).`,
      recommendation: "Renew TLS certificate and verify auto-renewal is configured.",
    });
  }
  for (const extra of robotsTxt.issues || []) pushIssue(issues, extra);
  if (!hasSitemap) {
    pushIssue(issues, {
      category: "seo",
      severity: "medium",
      title: "sitemap.xml not detected",
      evidence: `${sitemapUrl} was not reachable.`,
      recommendation: "Publish XML sitemap and submit it in Search Console.",
    });
  }

  let techDetected = moduleBundle.techDetected;
  if (techDetected) {
    for (const f of (techDetected.findings || [])) pushIssue(issues, f);
  }

  if (runFullAnalysis && techDetected?.wordpress?.theme?.slug) {
    try {
      const themeBase = new URL(finalUrl).origin;
      techDetected.wordpress.theme = await resolveThemeInstalled(themeBase, techDetected.wordpress.theme);
    } catch (e) {
      console.warn("[theme] version lookup failed:", e && e.message);
    }
  }

  if (runFullAnalysis && techDetected?.wordpress?.detected) {
    try {
      const htmlPages = [text, ...((moduleBundle.siteSeo?.pages || []).map((page) => page._html).filter(Boolean))];
      try {
        const loginUrl = new URL("/wp-login.php", finalUrl).toString();
        const loginRes = await fetch(loginUrl, { headers: SCANNER_FETCH_HEADERS, redirect: "follow" });
        const loginHtml = await loginRes.text();
        if (loginRes.ok && /wp-content\/plugins\//i.test(loginHtml)) htmlPages.push(loginHtml);
      } catch {
        /* login page is optional */
      }
      const discovered = await discoverInstalledPlugins({
        finalUrl,
        htmlPages,
        knownPlugins: techDetected.wordpress.plugins || [],
        profile: scanProfile,
      });
      const named = await resolveWordPressDisplayNames(discovered, techDetected.wordpress.theme, 5);
      techDetected.wordpress.plugins = named.plugins.map((plugin) => {
        const found = discovered.find((row) => row.slug === plugin.slug);
        if (plugin.name_source !== "wordpress.org" && found?.name_source === "readme" && found.name && !/^(plugin name|plugin|wordpress plugin|untitled(?: plugin)?|name|plugin title)$/i.test(found.name)) {
          return { ...plugin, name: found.name, name_source: "readme", version: found.version || plugin.version, source: found.source || plugin.source };
        }
        return { ...plugin, version: found?.version || plugin.version, source: found?.source || plugin.source };
      });
    } catch (e) {
      console.warn("[plugins] inventory failed:", e && e.message);
    }
  }

  let updates = null;
  if (runFullAnalysis) {
    try {
      updates = await checkUpdates({
        finalUrl,
        headers,
        tech: techDetected,
        pluginData,
        profile: scanProfile,
      });
      for (const extra of updates.issues || []) pushIssue(issues, extra);
    } catch (e) {
      console.warn("[updates] failed:", e && e.message);
    }
  }

  let seoAudit = null;
  if (runFullAnalysis) {
    try {
      seoAudit = runSeoAudit({
        html: text,
        $,
        headers,
        finalUrl,
        title: title || null,
        metaDescription: metaDescription || null,
        hasH1,
        h1Count,
        imagesWithoutAlt,
        imagesEmptyAlt: imgAltStats.empty,
        imagesEmptyAltLinked,
        scriptCount,
        hasRobots,
        hasSitemap,
        robotsTxt,
      });
      for (const extra of seoAudit.extra_issues || []) pushIssue(issues, extra);
    } catch (e) {
      console.warn("[seo-audit] failed:", e && e.message);
    }
  }

  const siteSeo = moduleBundle.siteSeo;
  if (siteSeo) {
    for (const iss of siteIssuesFromCrawl(siteSeo)) pushIssue(issues, iss);
  }

  let contactForms = null;
  try {
    contactForms = await analyzeContactForms({
      html: text,
      $,
      pageUrl: finalUrl,
      crawlPages: siteSeo?.pages || [],
    });
    for (const extra of contactForms.issues || []) pushIssue(issues, extra);
  } catch (e) {
    console.warn("[contact-forms] failed:", e && e.message);
  }

  let indexedPages = null;
  if (runFullAnalysis) {
    try {
      if (wantsModule(requestedModules, "indexed_pages")) {
        indexedPages = await analyzeIndexedPages({
          finalUrl,
          homepageHtml: text,
          homepageTitle: title || null,
          sitemapUrl: hasSitemap ? sitemapUrl : "",
          profile: scanProfile,
        });
        if (indexedPages && indexedPages.status !== "skipped") {
          await writeModuleCache(finalUrl, "indexed_pages", scanProfile, indexedPages);
        }
      } else {
        const cached = await readModuleCache(finalUrl, "indexed_pages", scanProfile);
        indexedPages = cached
          ? {
              ...withCacheMeta(cached.value, cached.at),
              note: "Cached indexed-page result. Tick Indexed pages to fetch a fresh Google sample.",
            }
          : skippedIndexedPages();
      }
      for (const extra of indexedPages.issues || []) pushIssue(issues, extra);
    } catch (e) {
      console.warn("[indexed-pages] failed:", e && e.message);
    }
  }

  let brokenLinks = null;
  if (runFullAnalysis) {
    try {
      brokenLinks = await analyzeBrokenLinks({
        finalUrl,
        homepageHtml: text,
        crawlPages: siteSeo?.pages || [],
        profile: scanProfile,
      });
      for (const extra of brokenLinks.issues || []) pushIssue(issues, extra);
      if (siteSeo?.cross_page && siteSeo?.summary) {
        const confirmedInternal = (brokenLinks.broken || [])
          .filter((row) => row.kind === "internal")
          .map((row) => ({
            broken_url: row.url,
            status_code: row.status,
            found_on: (row.found_on || [])[0] || null,
          }));
        siteSeo.cross_page.broken_links = confirmedInternal;
        siteSeo.summary.broken_link_count = confirmedInternal.length;
      }
    } catch (e) {
      console.warn("[broken-links] failed:", e && e.message);
    }
  }
  if (siteSeo?.pages) {
    for (const page of siteSeo.pages) delete page._html;
  }

  const dnsChecks = moduleBundle.dnsResult?.dnsChecks ?? null;
  if (moduleBundle.dnsResult?.issues) {
    for (const iss of moduleBundle.dnsResult.issues) pushIssue(issues, iss);
  }

  const hostingDetection = moduleBundle.hostingDetection;
  const structured_data = moduleBundle.structured_data;
  let lighthouse = moduleBundle.lighthouse;
  if (runFullAnalysis) {
    if (wantsModule(requestedModules, "lighthouse")) {
      if (lighthouse?.mobile || lighthouse?.desktop) {
        await writeModuleCache(finalUrl, "lighthouse", scanProfile, lighthouse);
      }
    } else {
      const cached = await readModuleCache(finalUrl, "lighthouse", scanProfile);
      lighthouse = cached ? withCacheMeta(cached.value, cached.at) : null;
    }
  }
  const schema_by_url = runFullAnalysis ? buildSchemaByUrl(siteSeo, finalUrl, structured_data) : null;
  if (structured_data?.issues?.length) {
    for (const iss of structured_data.issues) {
      pushIssue(issues, { ...iss, affected_urls: iss.affected_urls || [finalUrl] });
    }
  }

  if (helperPromise) {
    helperResult = await mergeHelperPageThreats(helperResult, issues, {
      runFullAnalysis,
      html: text,
      finalUrl,
    });
  }
  const plugin_vulnerabilities = await applyPluginVulnScan(vulnPromise, issues);

  const normalizedIssues = dedupeIssues(issues).map((i) => {
    const riskClass = classifyRiskClass(i);
    return riskClass ? { ...i, risk_class: riskClass } : i;
  });

  const sevCount = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const i of normalizedIssues) sevCount[i.severity] = (sevCount[i.severity] || 0) + 1;

  const scores = computeScores(
    {
      ttfbMs,
      totalMs,
      htmlBytes,
      scriptCount,
      hasTitle: !!title,
      hasMetaDescription: !!metaDescription,
      hasH1,
      h1Count,
      imagesWithoutAlt,
      imagesEmptyAltLinked,
      hasRobots,
      hasSitemap,
      robotsGooglebotBlocked: robotsTxt.crawl_health?.googlebot_home === false,
      robotsAssetsBlocked: !!robotsTxt.crawl_health?.assets_blocked,
      isHttps,
      tlsDaysLeft: tlsInfo.daysLeft,
    },
    sevCount,
    normalizedIssues,
  );

  const scanId = crypto.randomUUID();
  const scannedAt = new Date().toISOString();
  const urgency = getUrgencyProfile(scores, sevCount);
  const priorityActions = topActions(normalizedIssues);
  const seoForJson = seoAudit
    ? (() => {
        const { extra_issues: _extra, ...rest } = seoAudit;
        return rest;
      })()
    : null;
  const security_signals = buildSecuritySignals(pluginData);
  const ssl_expiry_date = sslExpiryDateFromValidTo(tlsInfo.validTo);
  const result = {
    scan_id: scanId,
    scanned_at: scannedAt,
    url: finalUrl,
    page_title: title || null,
    grade: gradeFromScore(scores.overall),
    scores,
    security_signals,
    ssl_expiry_date,
    wordpress_detected: wpDetected,
    tech_detected: techDetected ? {
      cms: techDetected.cms,
      cms_version: techDetected.cms_version,
      wordpress: techDetected.wordpress,
      technologies: techDetected.technologies,
    } : null,
    threat_intel: {
      hits: runFullAnalysis ? threatHits : [],
      lookup_candidates: threatLookupCandidates(parsed.hostname),
      sources_used: ["URLhaus (abuse.ch)", "OpenPhish", "ThreatFox (abuse.ch)", "botvrij.eu", "Phishing Army"],
    },
    malware_flags: runFullAnalysis ? normalizedMalwareFlags : [],
    metrics: {
      ttfb_ms: ttfbMs,
      total_ms: totalMs,
      html_kb: Number((htmlBytes / 1024).toFixed(1)),
      script_count: scriptCount,
      images_without_alt: imagesWithoutAlt,
      images_empty_alt: imgAltStats.empty,
      images_empty_alt_linked: imagesEmptyAltLinked,
      tls_days_left: tlsInfo.daysLeft,
      tls_valid_to: tlsInfo.validTo,
      has_robots: hasRobots,
      has_sitemap: hasSitemap,
      robots_googlebot_blocked: robotsTxt.crawl_health?.googlebot_home === false,
      robots_assets_blocked: !!robotsTxt.crawl_health?.assets_blocked,
    },
    tracking,
    outreach_insights: buildOutreachInsights({
      issues: [...normalizedIssues].sort((a, b) => ({ critical: 0, high: 1, medium: 2, low: 3 }[a.severity] - { critical: 0, high: 1, medium: 2, low: 3 }[b.severity])),
      tracking,
      scores,
      urgency,
    }),
    issue_counts: sevCount,
    urgency,
    priority_actions: priorityActions,
    issues: normalizedIssues,
    actionable_tree: buildActionableTree({
      issues: normalizedIssues,
      scores,
      issueCounts: sevCount,
      urgency,
      metrics: {
        ttfb_ms: ttfbMs,
        total_ms: totalMs,
        html_kb: Number((htmlBytes / 1024).toFixed(1)),
        script_count: scriptCount,
        tls_days_left: tlsInfo.daysLeft,
        tls_valid_to: tlsInfo.validTo,
        has_robots: hasRobots,
        has_sitemap: hasSitemap,
        robots_googlebot_blocked: robotsTxt.crawl_health?.googlebot_home === false,
        robots_assets_blocked: !!robotsTxt.crawl_health?.assets_blocked,
      },
      finalUrl,
      missingHeaders,
      tracking,
    }),
    seo_audit: seoForJson,
    robots_txt: robotsTxt,
    contact_forms: contactForms,
    indexed_pages: indexedPages,
    broken_links: brokenLinks,
    updates,
    site_seo: runFullAnalysis ? siteSeo : null,
    dns_checks: runFullAnalysis ? dnsChecks : null,
    hosting_detection: runFullAnalysis ? hostingDetection : null,
    network_diagnostics: null,
    scan_quality: scanQuality,
    plugin_vulnerabilities,
    file_threats: helperResult.file_threats,
    ...helperMalwareResponseFields(hasHelperFileUrl, helperResult),
    recently_modified_files: helperResult.recently_modified_files,
    recently_modified: helperResult.recently_modified,
    helper_file_processed: helperResult.helper_file_processed,
    checksums_available: helperResult.checksums_available,
    checksums_reason: helperResult.checksums_reason,
    scan_profile: scanProfile,
    scan_modules: requestedModules ? [...requestedModules] : ["indexed_pages", "lighthouse"],
    structured_data: structured_data || null,
    schema_by_url: schema_by_url || null,
    lighthouse: lighthouse || null,
    report_url: `${BASE_REPORT_URL}/${scanId}.html`,
    report_json_url: `${BASE_REPORT_URL}/${scanId}.json`,
    report_seo_url: `${BASE_REPORT_URL}/${scanId}.seo.html`,
  };

  // Scan status: honest signal for blocked / partial / placeholder scans (avoids misleading grades).
  result.site_readiness = scanQuality.site_readiness || null;
  const blockers = validity.blockers || [];
  result.scan_status = validity.is_valid
    ? "complete"
    : scanQuality.validity_status === "placeholder" || blockers.includes("placeholder_page")
      ? "placeholder"
      : blockers.some((b) => b === "challenge_or_bot_protection" || b === "access_blocked")
        ? "blocked"
        : "partial";
  if (result.scan_status !== "complete") {
    // Do not publish computed scores/grade from an incomplete fetch — misleading.
    result.grade = null;
    result.scores = { overall: null, security: null, seo: null, performance: null };
  }
  result.action_plan = buildActionPlan(result);
  result.all_fixes = result.action_plan;
  result.top_fixes = result.action_plan.slice(0, 3);
  result.executive_summary = buildExecutiveSummary(result, result.action_plan);
  result.seo_tools = buildSeoToolsBundle(result);
  result.api_version = API_VERSION;
  result.api_docs_url = getApiDocsUrl();

  await fs.mkdir(REPORT_DIR, { recursive: true });
  const jsonPath = path.join(REPORT_DIR, `${scanId}.json`);
  const htmlPath = path.join(REPORT_DIR, `${scanId}.html`);
  const seoPath = path.join(REPORT_DIR, `${scanId}.seo.html`);
  warmScreenshot(result.url);
  const reportHtml = buildReportHtml(result, { scannerHomeUrl: getScannerHomeUrl() });
  await Promise.all([
    fs.writeFile(jsonPath, JSON.stringify(result, null, 2), "utf8"),
    fs.writeFile(htmlPath, reportHtml, "utf8"),
    seoForJson ? fs.writeFile(seoPath, buildSeoReportHtml(result), "utf8") : Promise.resolve(),
  ]);

  return {
    ...result,
  };
}

app.get("/", async (_req, res) => {
  try {
    const html = await fs.readFile(path.join(process.cwd(), "front", "index.html"), "utf8");
    res.type("text/html; charset=utf-8").send(html);
  } catch {
    res.status(404).type("text/plain").send("Scanner homepage not found.");
  }
});
app.get("/health", (_req, res) => res.json({ ok: true, feeds: feedsStatus(), api_version: API_VERSION, api_docs_url: getApiDocsUrl() }));
app.get("/feeds/status", (_req, res) => res.json(feedsStatus()));
app.get("/docs/api.html", async (_req, res) => {
  try {
    const html = await fs.readFile(API_DOCS_FILE, "utf8");
    res.type("text/html; charset=utf-8").send(html);
  } catch {
    res.status(404).type("text/plain").send("API documentation not found.");
  }
});
app.post("/admin/reports/cleanup", async (req, res) => {
  const hdr = req.headers["x-scanner-token"];
  if (!INTERNAL_TOKEN || hdr !== INTERNAL_TOKEN) {
    return res.status(403).json({ error: "forbidden" });
  }
  const result = await cleanupOldReports();
  return res.json({ ok: true, ...result });
});

/**
 * Maps raw error messages to { code, detail, user_message }.
 * user_message is human-readable and safe to show directly in the UI.
 */
function classifyScanError(e) {
  const raw = String(e && e.message ? e.message : e);
  if (raw.includes("missing_url")) {
    return { code: 400, detail: raw, user_message: "Please enter a website URL." };
  }
  if (raw.includes("invalid_url")) {
    return { code: 400, detail: raw, user_message: "That doesn't look like a valid URL. Please enter a full address like https://example.com" };
  }
  if (raw.includes("ENOTFOUND") || raw.includes("getaddrinfo")) {
    return { code: 422, detail: raw, user_message: "Could not find that website. Please double-check the URL and try again." };
  }
  if (raw.includes("ECONNREFUSED")) {
    return { code: 422, detail: raw, user_message: "The website refused our connection. It may be offline or blocking scanners." };
  }
  if (raw.includes("ECONNRESET") || raw.includes("ECONNABORTED")) {
    return { code: 422, detail: raw, user_message: "The connection was dropped mid-scan. Please try again." };
  }
  if (raw.includes("AbortError") || raw.includes("aborted") || raw.includes("ETIMEDOUT") || raw.includes("UND_ERR_CONNECT_TIMEOUT")) {
    return { code: 422, detail: raw, user_message: "The website took too long to respond. Please try again or check if the site is accessible." };
  }
  if (raw.includes("fetch failed") || raw.includes("network") || raw.includes("EHOSTUNREACH")) {
    return { code: 422, detail: raw, user_message: "Could not reach that website. Please verify the URL is correct and the site is publicly accessible." };
  }
  if (raw.includes("ERR_SSL") || raw.includes("CERT_") || raw.includes("SSL")) {
    return { code: 422, detail: raw, user_message: "The website has an SSL/TLS certificate issue that prevented the scan." };
  }
  return { code: 500, detail: raw, user_message: "Something went wrong during the scan. Please try again in a moment." };
}

function buildFailureThreatIntel(url) {
  try {
    const normalizedUrl = normalizeUrl(url);
    const hit = lookupThreatByUrlAndHost(normalizedUrl);
    return {
      checked: true,
      hits: hit && hit.listed ? [{ kind: "target", url: normalizedUrl, ...hit }] : [],
      lookup_candidates: (() => {
        try { return threatLookupCandidates(new URL(normalizedUrl).hostname); } catch { return []; }
      })(),
      feeds: feedsStatus(),
    };
  } catch {
    return { checked: false, hits: [], feeds: feedsStatus() };
  }
}

app.post("/scan", async (req, res) => {
  try {
    const payload = req.body || {};
    const url = payload.url;
    const result = await runScan(url, {
      helper_file_url: payload.helper_file_url,
      plugin_data: payload.plugin_data,
      profile: payload.profile || payload.scan_profile,
      ...(Object.prototype.hasOwnProperty.call(payload, "modules") ? { modules: payload.modules } : {}),
    });
    res.json(result);
  } catch (e) {
    const { code, detail, user_message } = classifyScanError(e);
    res.status(code).json({ error: "scan_failed", detail, user_message, threat_intel: buildFailureThreatIntel(req.body && req.body.url) });
  }
});

app.get("/scan", async (req, res) => {
  try {
    const url = req.query.url;
    const mode = String(req.query.mode || "json").toLowerCase();
    const result = await runScan(url, {
      profile: req.query.profile || req.query.scan_profile,
      ...(Object.prototype.hasOwnProperty.call(req.query, "modules") ? { modules: req.query.modules } : {}),
    });
    if (mode === "redirect") {
      return res.redirect(result.report_url);
    }
    return res.json(result);
  } catch (e) {
    const { code, detail, user_message } = classifyScanError(e);
    if (req.query.mode === "redirect") {
      // For browser form submissions, redirect to home with error query param
      const home = getScannerHomeUrl();
      return res.redirect(`${home}/?scan_error=${encodeURIComponent(user_message)}`);
    }
    return res.status(code).json({ error: "scan_failed", detail, user_message, threat_intel: buildFailureThreatIntel(req.query.url) });
  }
});

app.get("/report/:file", async (req, res) => {
  try {
    const file = req.params.file || "";
    if (!/^[a-zA-Z0-9-]+\.(json|html|seo\.html)$/.test(file)) {
      return res.redirect(302, reportNotFoundRedirectUrl());
    }
    const p = path.join(REPORT_DIR, file);
    const content = await fs.readFile(p);
    if (file.endsWith(".json")) {
      res.type("application/json").send(content);
    } else {
      res.type("text/html; charset=utf-8").send(content);
    }
  } catch {
    res.redirect(302, reportNotFoundRedirectUrl());
  }
});

app.listen(PORT, HOST, async () => {
  await fs.mkdir(REPORT_DIR, { recursive: true });
  console.log(`scanner-engine listening on ${HOST}:${PORT}`);
  startFeeds().catch((err) => console.warn("[feeds] startFeeds failed:", err && err.message));
  startReportCleanupJob();
});
