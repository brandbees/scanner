/**
 * Phase 3A Sprint 1 — SnapshotAI WordPress helper file processing.
 * Content-based php_in_uploads (blank / patterns), core checksums, world_writable only.
 * recently_modified is informational only — never emitted as threats.
 */

import { URL } from "url";
import { SCANNER_FETCH_HEADERS, scanLog } from "./scanner-http.js";

const HELPER_MAX_BYTES = 2 * 1024 * 1024;
const HELPER_TIMEOUT_MS = 15_000;
const CHECKSUMS_TIMEOUT_MS = 10_000;
const CHECKSUMS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const HELPER_PATH_PREFIX = "/wp-content/brandbees-temp/";
const WP_CHECKSUMS_LOCALE = "en_US";
const ALLOW_HTTP_HELPER = /^(1|true|yes)$/i.test(String(process.env.HELPER_ALLOW_HTTP || ""));

/** Cloud storage hosts for plugin-uploaded helper JSON (R2, S3). */
const TRUSTED_HELPER_HOSTS = [
  /\.r2\.dev$/, // Cloudflare R2 public buckets
  /\.r2\.cloudflarestorage\.com$/, // Cloudflare R2 direct endpoint
  /\.s3\.amazonaws\.com$/, // AWS S3
  /\.amazonaws\.com$/, // AWS S3 regional
];

function isTrustedCloudHelperHost(hostname) {
  const h = String(hostname || "").toLowerCase();
  return TRUSTED_HELPER_HOSTS.some((re) => re.test(h));
}

/**
 * @param {string} helperUrl
 * @param {string} siteUrl
 */
export function isHelperHostAllowed(helperUrl, siteUrl) {
  let helperHost;
  let siteHost;
  try {
    helperHost = new URL(normalizeUrlForCompare(String(helperUrl).trim())).hostname.toLowerCase();
    siteHost = new URL(normalizeUrlForCompare(siteUrl)).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return false;
  }

  if (helperHost === siteHost || helperHost.endsWith(`.${siteHost}`)) return true;
  if (isTrustedCloudHelperHost(helperHost)) return true;
  return false;
}

/** Same-host helper JSON is a static artifact; browser-like UA avoids WAF false blocks (e.g. Imunify360). */
const HELPER_FETCH_HEADERS = {
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  accept: "application/json, text/plain, */*",
  "accept-language": "en-US,en;q=0.9",
};

/** @type {Map<string, { at: number, available: boolean, checksums: Record<string, string> }>} */
const checksumsCache = new Map();

const PATTERN_DESCRIPTIONS = {
  eval_base64: "Eval + base64_decode obfuscation detected",
  eval_gzinflate: "Eval + gzinflate decompression chain detected",
  eval_rot13: "Eval + str_rot13 obfuscation detected",
  preg_replace_eval: "preg_replace with /e modifier (code execution via regex)",
  string_split_obf: "String split obfuscation pattern",
  assert_input: "assert() executing user-supplied superglobal input",
  post_callback: "Dynamic callback via POST data (remote code execution pattern)",
  create_function: "create_function() obfuscation",
  known_webshell: "Known webshell signature detected (WSO/c99/r57/FilesMan/b374k)",
};

/** CDN / analytics hosts — external script src here is not flagged */
const KNOWN_SCRIPT_HOST_SUFFIXES = [
  "googleapis.com",
  "gstatic.com",
  "google.com",
  "googletagmanager.com",
  "google-analytics.com",
  "cloudflare.com",
  "cloudflareinsights.com",
  "jquery.com",
  "jsdelivr.net",
  "unpkg.com",
  "cdnjs.cloudflare.com",
  "bootstrapcdn.com",
  "fontawesome.com",
  "facebook.net",
  "facebook.com",
  "doubleclick.net",
  "hotjar.com",
  "clarity.ms",
  "stripe.com",
  "paypal.com",
  "wordpress.com",
  "wp.com",
  "gravatar.com",
];

const THEME_PLUGIN_PATTERN_SEVERITY = {
  known_webshell: "critical",
  eval_base64: "high",
  gzinflate_base64: "high",
  assert_input: "high",
  shell_exec_call: "high",
  system_call: "high",
  passthru_call: "high",
  exec_call: "high",
  popen_call: "high",
  proc_open_call: "high",
  request_exec: "high",
  post_exec: "high",
  create_function: "medium",
  preg_replace_eval: "medium",
  str_rot13: "medium",
  reflection_func: "medium",
  call_user_func_arr: "medium",
  external_script: "medium",
  hidden_iframe: "medium",
};

const SEVERITY_RANK = { critical: 4, high: 3, medium: 2, low: 1 };

const PHARMA_SPAM_KEYWORDS = ["viagra", "cialis", "casino", "poker", "loan", "bitcoin"];

const MALWARE_SCORE_DEDUCTIONS = { critical: 25, high: 15, medium: 8, low: 3 };

export const EMPTY_HELPER_RESULT = {
  file_threats: [],
  db_threats: [],
  recently_modified_files: [],
  recently_modified: [],
  helper_file_processed: false,
  checksums_available: null,
  checksums_reason: null,
};

/**
 * @param {string} scanUrl
 * @param {string|undefined|null} helperFileUrl
 */
export async function processHelperFile({ scanUrl, helperFileUrl }) {
  try {
    return await processHelperFileInner({ scanUrl, helperFileUrl });
  } catch (err) {
    console.warn(
      "[helper] unexpected error — continuing without helper data:",
      err instanceof Error ? err.message : String(err),
    );
    return { ...EMPTY_HELPER_RESULT };
  }
}

async function processHelperFileInner({ scanUrl, helperFileUrl }) {
  if (!helperFileUrl || !String(helperFileUrl).trim()) {
    return { ...EMPTY_HELPER_RESULT };
  }

  let scanParsed;
  let helperParsed;
  try {
    scanParsed = new URL(normalizeUrlForCompare(scanUrl));
    helperParsed = new URL(normalizeUrlForCompare(String(helperFileUrl).trim()));
  } catch {
    scanLog("[helper] invalid scan or helper URL");
    return { ...EMPTY_HELPER_RESULT };
  }

  if (!ALLOW_HTTP_HELPER && helperParsed.protocol !== "https:") {
    scanLog("[helper] rejected non-HTTPS helper URL");
    return { ...EMPTY_HELPER_RESULT };
  }

  const helperHost = helperParsed.hostname.toLowerCase();
  const scanHost = scanParsed.hostname.toLowerCase();
  if (!isHelperHostAllowed(helperParsed.toString(), scanParsed.toString())) {
    scanLog("[helper] host not allowed", helperHost, scanHost);
    return { ...EMPTY_HELPER_RESULT };
  }
  if (isTrustedCloudHelperHost(helperHost)) {
    console.warn(
      "[helper] helper file on trusted cloud storage",
      helperHost,
      "for site",
      scanHost.replace(/^www\./, ""),
    );
  }

  const helperPath = helperParsed.pathname.toLowerCase();
  const trustedCloud = isTrustedCloudHelperHost(helperHost);
  const pathAllowed =
    helperPath.endsWith(".json") &&
    (trustedCloud || helperPath.includes(HELPER_PATH_PREFIX));
  if (!pathAllowed) {
    scanLog("[helper] path not allowed", helperParsed.pathname);
    return { ...EMPTY_HELPER_RESULT };
  }

  const helperFileUrlStr = helperParsed.toString();
  let fetchResult;
  try {
    fetchResult = await fetchHelperJson(helperFileUrlStr);
  } catch (err) {
    console.warn(
      "[helper] fetch threw — continuing without helper data:",
      err instanceof Error ? err.message : String(err),
      helperFileUrlStr,
    );
    return { ...EMPTY_HELPER_RESULT };
  }

  if (!fetchResult.ok) {
    if (fetchResult.error) {
      console.log(
        "[helper] fetch error —",
        fetchResult.error.message || fetchResult.reason || "unknown",
        helperFileUrlStr,
      );
    } else if (fetchResult.status != null) {
      console.log("[helper] fetch failed — HTTP", fetchResult.status, helperFileUrlStr);
    } else {
      console.log("[helper] fetch error —", fetchResult.reason || "unknown", helperFileUrlStr);
    }
    return { ...EMPTY_HELPER_RESULT };
  }

  const helperData = normalizeHelperPayload(fetchResult.data);
  if (!helperData) {
    const reason = describeInvalidPayload(fetchResult.data);
    console.log("[helper] invalid payload —", reason, helperFileUrlStr);
    if (isWafBlockedHelperBody(fetchResult.data)) {
      console.warn(
        "[helper] host WAF/bot protection returned a block page instead of helper JSON — whitelist the scanner IP or allow this URL for automation",
      );
    }
    return { ...EMPTY_HELPER_RESULT };
  }

  const recently_modified_files = normalizeRecentlyModifiedList(helperData.recently_modified);
  const built = await buildFileThreatsFromHelper(helperData);
  processThemePluginScan(helperData.theme_plugin_scan, built.file_threats);
  const db_threats = buildDbThreatsFromDatabaseScan(helperData.database_scan, scanUrl);

  scanLog("[helper] processed", {
    threats: built.file_threats.length,
    db_threats: db_threats.length,
    wp_version: helperData.wp_version,
    checksums_available: built.checksums_available,
  });

  return {
    file_threats: built.file_threats,
    db_threats,
    recently_modified_files,
    recently_modified: recently_modified_files,
    helper_file_processed: true,
    checksums_available: built.checksums_available,
    checksums_reason: built.checksums_reason,
    _helper_raw: helperData,
  };
}

/**
 * Sprint 1 page-level threats (HTML + optional .htaccess), merged into file_threats in server.js.
 * @param {{ html: string, finalUrl: string, htaccessText?: string|null }} opts
 */
export function detectSprint1PageThreats({ html, finalUrl, htaccessText = null }) {
  const threats = [];
  let hostname = "";
  try {
    hostname = new URL(finalUrl).hostname.toLowerCase();
  } catch {
    return threats;
  }

  threats.push(...detectInjectedJavascript(html, hostname));

  const htaccess = htaccessText != null ? String(htaccessText) : "";
  if (htaccess.trim()) {
    threats.push(...detectMaliciousRedirectFromHtaccess(htaccess, hostname));
  }

  return threats;
}

/**
 * @param {object[]} fileThreats
 */
export function issuesFromFileThreats(fileThreats) {
  const out = [];
  for (const t of fileThreats || []) {
    const threat_type = t.threat_type || t.type || "";
    const file_path = t.file_path || t.path || "";
    const severity = t.severity || "medium";
    const description = t.description || `${threat_type}: ${file_path}`;

    if (severity === "low" && threat_type === "php_in_uploads") continue;

    const recByType = {
      modified_core_file: "Restore the file from a clean WordPress core package or reinstall core for this version.",
      malicious_php_in_uploads: "Remove the file immediately and investigate how it was placed in uploads.",
      malicious_php_in_theme_or_plugin:
        "Inspect and remove malicious code from the theme or plugin file; restore from a clean source if needed.",
      php_in_uploads: "Review the PHP file in uploads; remove if not intentionally placed.",
      world_writable_path: "Fix directory permissions (avoid 777); restrict write access to required paths only.",
      injected_javascript: "Audit external and inline scripts; remove injected JavaScript.",
      malicious_redirect: "Remove malicious redirect rules from .htaccess and scan for compromise.",
    };

    const titleByType = {
      modified_core_file: "WordPress core file modified",
      malicious_php_in_uploads: "Malicious PHP in uploads",
      malicious_php_in_theme_or_plugin: "Malicious PHP in theme or plugin",
      php_in_uploads: "PHP file in uploads (review)",
      world_writable_path: "World-writable path detected",
      injected_javascript: "Injected JavaScript detected",
      malicious_redirect: "Malicious redirect detected",
    };

    const category =
      severity === "critical" ||
      threat_type === "malicious_php_in_uploads" ||
      threat_type === "malicious_php_in_theme_or_plugin" ||
      threat_type === "malicious_redirect"
        ? "malware"
        : "security";

    out.push({
      category,
      severity,
      title: titleByType[threat_type] || "Filesystem threat",
      evidence: description,
      recommendation: recByType[threat_type] || "Review this finding on the server.",
    });
  }
  return out;
}

function makeThreat({ file_path, threat_type, severity, description, patterns, signature_id }) {
  const row = {
    file_path,
    threat_type,
    severity,
    description,
    signature_id,
    patterns: patterns && patterns.length ? patterns : [],
  };
  return row;
}

async function buildFileThreatsFromHelper(helperData) {
  const {
    wp_version,
    file_hashes = {},
    php_in_uploads = [],
    world_writable = [],
  } = helperData;

  const version = String(wp_version).trim();
  const checksumsResult = await fetchWpCoreChecksums(version);
  const checksums_available = checksumsResult.available;
  const officialChecksums = checksums_available ? checksumsResult.checksums : {};
  const checksums_reason = checksums_available
    ? null
    : `WP checksums API unavailable for version ${version}`;

  if (!checksums_available) {
    console.log("[helper] checksums unavailable for version", version, "— skipping hash compare");
  }

  const file_threats = [];

  const hashEntries = Object.entries(file_hashes);
  if (checksums_available && Object.keys(officialChecksums).length > 0 && hashEntries.length > 0) {
    for (const [rawPath, actualHash] of hashEntries) {
      const file_path = normalizeRelPath(rawPath);
      if (!file_path || actualHash == null) continue;

      const expectedHash = officialChecksums[file_path];
      if (expectedHash == null) continue;

      const actual = String(actualHash).trim().toLowerCase();
      const expected = String(expectedHash).trim().toLowerCase();
      if (actual === expected) continue;

      file_threats.push(
        makeThreat({
          file_path,
          threat_type: "modified_core_file",
          severity: "critical",
          description: `WordPress core file modified: ${file_path}`,
          signature_id: "CORE_HASH_001",
        }),
      );
    }
  }

  processPhpInUploads(php_in_uploads, file_threats);
  processWorldWritable(world_writable, file_threats);

  return {
    file_threats,
    checksums_available,
    checksums_reason,
  };
}

function highestSeverityForPatterns(patterns) {
  let best = "low";
  for (const p of patterns || []) {
    const sev = THEME_PLUGIN_PATTERN_SEVERITY[String(p)] || "medium";
    if ((SEVERITY_RANK[sev] || 0) > (SEVERITY_RANK[best] || 0)) best = sev;
  }
  return best;
}

function processThemePluginScan(theme_plugin_scan, file_threats) {
  if (!Array.isArray(theme_plugin_scan)) return;
  for (const entry of theme_plugin_scan) {
    if (!entry || typeof entry !== "object") continue;
    const file_path = normalizeRelPath(entry.path);
    const patterns = Array.isArray(entry.patterns)
      ? entry.patterns.filter((p) => typeof p === "string" && p)
      : [];
    if (!file_path || patterns.length === 0) continue;

    const severity = highestSeverityForPatterns(patterns);
    const descParts = patterns.map((p) => PATTERN_DESCRIPTIONS[p] || p);
    file_threats.push({
      file_path,
      threat_type: "malicious_php_in_theme_or_plugin",
      severity,
      matched_patterns: patterns,
      excerpt: entry.snippet != null ? String(entry.snippet).slice(0, 500) : "",
      source: "theme_plugin_scan",
      description: `Malicious PHP in theme/plugin (${patterns.join(", ")}): ${descParts.slice(0, 2).join("; ")}`,
      patterns,
    });
  }
}

/**
 * @param {object|null|undefined} database_scan
 * @param {string} scanUrl
 * @returns {object[]}
 */
export function buildDbThreatsFromDatabaseScan(database_scan, scanUrl) {
  const db_threats = [];
  if (!database_scan || typeof database_scan !== "object" || Array.isArray(database_scan)) {
    return db_threats;
  }

  const siteHost = hostnameFromScanUrl(scanUrl);

  checkDatabaseUrlOption(database_scan.siteurl, "database/siteurl", siteHost, db_threats);
  checkDatabaseUrlOption(database_scan.home, "database/home", siteHost, db_threats);
  checkDatabaseWidgets(database_scan.widgets, siteHost, db_threats);
  checkDatabaseRecentPosts(database_scan.recent_posts, siteHost, db_threats);
  checkDatabaseSuspiciousOptions(database_scan.suspicious_options, db_threats);
  checkDatabaseRecentComments(database_scan.recent_comments, db_threats);
  checkDatabaseFlaggedTransients(database_scan.flagged_transient_names, db_threats);

  return db_threats;
}

function pushDbThreat(db_threats, { location, threat_type, severity, excerpt }) {
  db_threats.push({
    location,
    threat_type,
    severity,
    excerpt: excerpt != null ? String(excerpt).slice(0, 500) : "",
  });
}

function hostnameFromScanUrl(scanUrl) {
  try {
    return new URL(normalizeUrlForCompare(scanUrl)).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function hostnameFromOptionUrl(value) {
  if (value == null || value === "") return "";
  try {
    const u = new URL(String(value).trim());
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function hostLooksLikeIp(host) {
  if (!host) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  if (host.includes(":") && /^[\da-f:.]+$/i.test(host)) return true;
  return false;
}

function checkDatabaseUrlOption(value, location, siteHost, db_threats) {
  if (value == null || value === "") return;
  const raw = String(value).trim();
  const host = hostnameFromOptionUrl(raw);
  const reasons = [];
  if (host && hostLooksLikeIp(host)) reasons.push("URL uses an IP address instead of a hostname");
  if (siteHost && host && host !== siteHost) {
    reasons.push(`domain "${host}" differs from scanned site "${siteHost}"`);
  }
  if (reasons.length === 0) return;
  pushDbThreat(db_threats, {
    location,
    threat_type: "suspicious_redirect",
    severity: "high",
    excerpt: `${raw} — ${reasons.join("; ")}`,
  });
}

function checkDatabaseWidgets(widgets, siteHost, db_threats) {
  if (!widgets || typeof widgets !== "object" || Array.isArray(widgets)) return;
  for (const [option_name, widgetData] of Object.entries(widgets)) {
    walkWidgetValues(widgetData, option_name, siteHost, db_threats);
  }
}

function walkWidgetValues(node, option_name, siteHost, db_threats) {
  if (node == null) return;
  if (typeof node === "string") {
    checkWidgetString(node, option_name, siteHost, db_threats);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) walkWidgetValues(item, option_name, siteHost, db_threats);
    return;
  }
  if (typeof node === "object") {
    for (const v of Object.values(node)) walkWidgetValues(v, option_name, siteHost, db_threats);
  }
}

function checkWidgetString(text, option_name, siteHost, db_threats) {
  const s = String(text);
  const reasons = [];
  if (snippetHasExternalScriptSrc(s, siteHost)) reasons.push("external <script src>");
  if (/\beval\s*\(/i.test(s)) reasons.push("eval()");
  if (/document\.write\s*\(/i.test(s)) reasons.push("document.write()");
  if (reasons.length === 0) return;
  pushDbThreat(db_threats, {
    location: `database/widgets/${option_name}`,
    threat_type: "suspicious_widget_content",
    severity: "medium",
    excerpt: s.slice(0, 500),
  });
}

function checkDatabaseRecentPosts(recent_posts, siteHost, db_threats) {
  if (!Array.isArray(recent_posts)) return;
  for (const post of recent_posts) {
    if (!post || typeof post !== "object") continue;
    const id = post.ID != null ? post.ID : post.id;
    if (id == null) continue;
    const snippet = String(post.content_snippet || "");
    if (!snippet) continue;
    const location = `database/posts/${id}`;

    if (snippetHasExternalScriptSrc(snippet, siteHost)) {
      pushDbThreat(db_threats, {
        location,
        threat_type: "injected_script",
        severity: "high",
        excerpt: snippet.slice(0, 500),
      });
    }
    if (snippetHasHiddenDisplayLinks(snippet)) {
      pushDbThreat(db_threats, {
        location,
        threat_type: "hidden_spam_links",
        severity: "medium",
        excerpt: snippet.slice(0, 500),
      });
    }
    if (pharmaSpamCount(snippet) > 3) {
      pushDbThreat(db_threats, {
        location,
        threat_type: "pharma_spam",
        severity: "medium",
        excerpt: snippet.slice(0, 500),
      });
    }
    if (/base64_decode\s*\(/i.test(snippet)) {
      pushDbThreat(db_threats, {
        location,
        threat_type: "obfuscated_php",
        severity: "high",
        excerpt: snippet.slice(0, 500),
      });
    }
  }
}

function checkDatabaseSuspiciousOptions(suspicious_options, db_threats) {
  if (!Array.isArray(suspicious_options)) return;
  for (const opt of suspicious_options) {
    if (!opt || typeof opt !== "object") continue;
    const option_name = opt.option_name != null ? String(opt.option_name) : "unknown";
    const snippet = String(opt.snippet || "");
    if (!snippet) continue;
    const hits = [];
    if (/\beval\s*\(/i.test(snippet)) hits.push("eval()");
    if (/base64_decode\s*\(/i.test(snippet)) hits.push("base64_decode()");
    if (/<script/i.test(snippet)) hits.push("<script");
    if (/document\.write\s*\(/i.test(snippet)) hits.push("document.write()");
    if (hits.length === 0) continue;
    pushDbThreat(db_threats, {
      location: `database/options/${option_name}`,
      threat_type: "suspicious_option_value",
      severity: "high",
      excerpt: snippet.slice(0, 500),
    });
  }
}

function checkDatabaseRecentComments(recent_comments, db_threats) {
  if (!Array.isArray(recent_comments)) return;
  for (const comment of recent_comments) {
    if (!comment || typeof comment !== "object") continue;
    const id = comment.comment_ID != null ? comment.comment_ID : comment.comment_id;
    if (id == null) continue;
    const snippet = String(comment.content_snippet || "");
    if (!snippet) continue;
    const location = `database/comments/${id}`;
    const reasons = [];
    if (/<script/i.test(snippet)) reasons.push("injected <script>");
    if (countExternalLinksInSnippet(snippet) > 3) reasons.push("more than 3 external links");
    if (reasons.length === 0) continue;
    pushDbThreat(db_threats, {
      location,
      threat_type: "suspicious_comment",
      severity: "medium",
      excerpt: snippet.slice(0, 500),
    });
  }
}

function checkDatabaseFlaggedTransients(flagged_transient_names, db_threats) {
  if (!Array.isArray(flagged_transient_names)) return;
  for (const name of flagged_transient_names) {
    if (name == null || name === "") continue;
    const n = String(name);
    pushDbThreat(db_threats, {
      location: `database/transients/${n}`,
      threat_type: "suspicious_transient",
      severity: "low",
      excerpt: n,
    });
  }
}

function snippetHasExternalScriptSrc(snippet, siteHost) {
  const re = /<script[^>]+src\s*=\s*['"]([^'"]+)['"]/gi;
  for (const m of String(snippet).matchAll(re)) {
    try {
      const u = new URL(m[1], "https://placeholder.local");
      const h = u.hostname.toLowerCase().replace(/^www\./, "");
      if (!h) continue;
      if (!siteHost || h !== siteHost) return true;
    } catch {
      return true;
    }
  }
  return false;
}

function snippetHasHiddenDisplayLinks(snippet) {
  const s = String(snippet);
  return /display\s*:\s*none/i.test(s) && /<a\s+[^>]*href\s*=/i.test(s);
}

function pharmaSpamCount(snippet) {
  const lower = String(snippet).toLowerCase();
  let total = 0;
  for (const kw of PHARMA_SPAM_KEYWORDS) {
    const re = new RegExp(kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    for (const _m of lower.matchAll(re)) total += 1;
  }
  return total;
}

function countExternalLinksInSnippet(snippet) {
  let count = 0;
  const re = /<a\s+[^>]*href\s*=\s*['"]([^'"]+)['"]/gi;
  for (const m of String(snippet).matchAll(re)) {
    try {
      const u = new URL(m[1], "https://placeholder.local");
      if (/^https?:$/i.test(u.protocol)) count += 1;
    } catch {
      count += 1;
    }
  }
  return count;
}

/** @param {object[]} file_threats @param {object[]} db_threats */
export function buildFileThreatsSummary(file_threats, db_threats) {
  const uploads_threats_count = (file_threats || []).filter((t) =>
    t.threat_type === "malicious_php_in_uploads" || t.threat_type === "php_in_uploads",
  ).length;
  const theme_plugin_threats_count = (file_threats || []).filter(
    (t) =>
      t.source === "theme_plugin_scan" || t.threat_type === "malicious_php_in_theme_or_plugin",
  ).length;
  const db_threats_count = (db_threats || []).length;
  return {
    uploads_threats_count,
    theme_plugin_threats_count,
    db_threats_count,
    total_threats_count: uploads_threats_count + theme_plugin_threats_count + db_threats_count,
  };
}

/** Malware score 0–100 from file + database helper threats (100 = clean). */
export function computeMalwareScore(file_threats, db_threats) {
  let score = 100;
  for (const t of [...(file_threats || []), ...(db_threats || [])]) {
    const sev = t.severity || "medium";
    score -= MALWARE_SCORE_DEDUCTIONS[sev] ?? MALWARE_SCORE_DEDUCTIONS.medium;
  }
  return Math.max(0, Math.min(100, score));
}

/**
 * @param {object[]} file_threats
 * @param {object[]} db_threats
 */
export function buildHelperMalwareFields(file_threats, db_threats) {
  const fileThreats = file_threats || [];
  const dbThreats = db_threats || [];
  return {
    db_threats: dbThreats,
    file_threats_summary: buildFileThreatsSummary(fileThreats, dbThreats),
    is_clean: fileThreats.length === 0 && dbThreats.length === 0,
    malware_score: computeMalwareScore(fileThreats, dbThreats),
  };
}

function processPhpInUploads(php_in_uploads, file_threats) {
  for (const entry of php_in_uploads) {
    const item = normalizePhpUploadEntry(entry);
    if (!item.path) continue;

    if (item.blank) continue;

    // Empty stub files (0 bytes, no patterns) — same as blank index.php protectors
    if (item.patterns.length === 0 && item.size === 0) continue;

    if (isBrandbeesUploadPath(item.path) && item.patterns.length === 0) continue;

    const patterns = item.patterns.filter((p) => typeof p === "string" && p);

    if (patterns.length > 0) {
      const descParts = patterns.map((p) => PATTERN_DESCRIPTIONS[p] || p);
      file_threats.push(
        makeThreat({
          file_path: item.path,
          threat_type: "malicious_php_in_uploads",
          severity: "critical",
          description: `PHP file in uploads with obfuscation patterns: ${patterns.join(", ")} (${descParts.slice(0, 2).join("; ")})`,
          patterns,
          signature_id: "PHP_UPL_002",
        }),
      );
      continue;
    }

    file_threats.push(
      makeThreat({
        file_path: item.path,
        threat_type: "php_in_uploads",
        severity: "low",
        description: "PHP file in uploads directory — no suspicious patterns detected",
        signature_id: "PHP_UPL_001",
      }),
    );
  }
}

/** Benign writable paths reported by some hosts/plugins (TimThumb cache, etc.) */
const BENIGN_WORLD_WRITABLE = new Set([".tmb", "wp-content/.tmb"]);

function processWorldWritable(world_writable, file_threats) {
  for (const raw of world_writable) {
    const file_path = normalizeRelPath(typeof raw === "string" ? raw : raw && raw.path);
    if (!file_path) continue;
    if (BENIGN_WORLD_WRITABLE.has(file_path)) continue;
    file_threats.push(
      makeThreat({
        file_path,
        threat_type: "world_writable_path",
        severity: "medium",
        description: `World-writable file or directory: ${file_path}`,
        signature_id: "WW_001",
      }),
    );
  }
}

function normalizePhpUploadEntry(entry) {
  if (typeof entry === "string") {
    return { path: normalizeRelPath(entry), blank: false, patterns: [], size: null };
  }
  if (!entry || typeof entry !== "object") {
    return { path: "", blank: false, patterns: [], size: null };
  }
  const size =
    entry.size != null && typeof entry.size === "number" && Number.isFinite(entry.size)
      ? entry.size
      : null;
  return {
    path: normalizeRelPath(entry.path),
    blank: Boolean(entry.blank),
    patterns: Array.isArray(entry.patterns) ? entry.patterns.map(String) : [],
    size,
  };
}

function isBrandbeesUploadPath(file_path) {
  return /wp-content\/uploads\/brandbees-/i.test(file_path);
}

/**
 * @param {string} html
 * @param {string} siteHostname
 */
export function detectInjectedJavascript(html, siteHostname) {
  const threats = [];
  const text = String(html || "");
  if (!text) return threats;

  const siteHost = String(siteHostname || "").toLowerCase().replace(/^www\./, "");

  const srcRe = /<script[^>]+src=["']([^"']+)["'][^>]*>/gi;
  const externalHosts = new Set();
  for (const m of text.matchAll(srcRe)) {
    try {
      const u = new URL(m[1], "https://placeholder.local");
      const h = u.hostname.toLowerCase().replace(/^www\./, "");
      if (!h || h === siteHost) continue;
      if (isKnownScriptHost(h)) continue;
      externalHosts.add(h);
    } catch {
      /* skip malformed src */
    }
  }
  for (const h of externalHosts) {
    threats.push(
      makeThreat({
        file_path: `(html) script src → ${h}`,
        threat_type: "injected_javascript",
        severity: "high",
        description: `External script source from non-site domain: ${h}`,
        signature_id: "JS_INJ_001",
      }),
    );
  }

  const inlineBlocks = text.match(/<script[^>]*>[\s\S]*?<\/script>/gi) || [];
  const inlinePatterns = [
    { re: /\beval\s*\(/i, label: "eval()" },
    { re: /document\.write\s*\(/i, label: "document.write()" },
    { re: /String\.fromCharCode\s*\(/i, label: "String.fromCharCode()" },
  ];
  const hits = new Set();
  for (const block of inlineBlocks) {
    for (const { re, label } of inlinePatterns) {
      if (re.test(block)) hits.add(label);
    }
  }
  if (hits.size) {
    threats.push(
      makeThreat({
        file_path: "(html) inline script",
        threat_type: "injected_javascript",
        severity: "high",
        description: `Suspicious inline script pattern(s): ${[...hits].join(", ")}`,
        signature_id: "JS_INJ_002",
      }),
    );
  }

  return threats;
}

/**
 * @param {string} htaccessText
 * @param {string} [siteHostname]
 */
export function detectMaliciousRedirectFromHtaccess(htaccessText, siteHostname = "") {
  const threats = [];
  const lines = String(htaccessText || "").split(/\r?\n/);
  const siteHost = String(siteHostname || "").toLowerCase().replace(/^www\./, "");

  const isExternalUrl = (urlStr) => {
    try {
      const h = new URL(urlStr).hostname.toLowerCase().replace(/^www\./, "");
      if (!siteHost) return true;
      return h !== siteHost;
    } catch {
      return false;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const rewrite = trimmed.match(/^\s*RewriteRule\s+.+\s+(https?:\/\/[^\s]+)/i);
    if (rewrite && isExternalUrl(rewrite[1])) {
      threats.push(
        makeThreat({
          file_path: ".htaccess",
          threat_type: "malicious_redirect",
          severity: "critical",
          description: `RewriteRule redirect to external URL: ${rewrite[1]}`,
          signature_id: "REDIR_001",
        }),
      );
      continue;
    }

    const redirect = trimmed.match(/^\s*Redirect\s+(?:\d{3}\s+)?(https?:\/\/\S+)/i);
    if (redirect && isExternalUrl(redirect[1])) {
      threats.push(
        makeThreat({
          file_path: ".htaccess",
          threat_type: "malicious_redirect",
          severity: "critical",
          description: `Redirect directive to external URL: ${redirect[1]}`,
          signature_id: "REDIR_002",
        }),
      );
    }
  }

  return threats;
}

function isKnownScriptHost(hostname) {
  const h = hostname.toLowerCase();
  return KNOWN_SCRIPT_HOST_SUFFIXES.some((suffix) => h === suffix || h.endsWith(`.${suffix}`));
}

function normalizeRecentlyModifiedList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => ({
      path: normalizeRelPath(entry && entry.path) || "",
      size: entry && typeof entry.size === "number" ? entry.size : null,
      modified: entry && entry.modified != null ? entry.modified : null,
    }))
    .filter((e) => e.path);
}

function stripHelperJsonWrapper(text) {
  let s = String(text || "");
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  s = s.trim();
  if (s.startsWith(")]}'")) s = s.slice(4).trim();
  return s;
}

function normalizeUrlForCompare(raw) {
  let val = String(raw || "").trim();
  if (!/^https?:\/\//i.test(val)) val = `https://${val}`;
  return val;
}

function normalizeRelPath(raw) {
  if (raw == null) return "";
  let p = String(raw).trim().replace(/\\/g, "/");
  if (!p) return "";
  p = p.replace(/^\/+/, "");
  if (p.includes("..")) return "";
  return p;
}

function coerceWpVersion(raw) {
  if (raw == null || raw === "") return null;
  if (typeof raw === "string") return raw.trim() || null;
  if (typeof raw === "number" && Number.isFinite(raw)) return String(raw);
  return null;
}

/** Normalize payload after parse; returns null if structurally invalid. */
function normalizeHelperPayload(payload) {
  if (payload == null || typeof payload !== "object" || Array.isArray(payload)) return null;

  const wp_version = coerceWpVersion(payload.wp_version);
  if (!wp_version) return null;

  const rawHashes = payload.file_hashes;
  if (rawHashes == null || typeof rawHashes !== "object" || Array.isArray(rawHashes)) return null;

  return { ...payload, wp_version, file_hashes: rawHashes };
}

function validateHelperPayload(payload) {
  return normalizeHelperPayload(payload) != null;
}

function isWafBlockedHelperBody(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  const msg = String(payload.message || payload.error || "").toLowerCase();
  return /imunify|bot-protection|access denied|cloudflare|forbidden/.test(msg);
}

function describeInvalidPayload(payload) {
  if (payload == null) return "empty body";
  if (typeof payload !== "object" || Array.isArray(payload)) return "not a JSON object";
  if (isWafBlockedHelperBody(payload)) {
    return `WAF/bot block response (not helper JSON): ${String(payload.message || payload.error).slice(0, 120)}`;
  }
  const missing = [];
  if (!coerceWpVersion(payload.wp_version)) missing.push("wp_version");
  const fh = payload.file_hashes;
  if (fh == null || typeof fh !== "object" || Array.isArray(fh)) missing.push("file_hashes");
  return missing.length ? `missing or invalid: ${missing.join(", ")}` : "unknown validation failure";
}

async function fetchHelperJson(url) {
  try {
    const signal = AbortSignal.timeout(HELPER_TIMEOUT_MS);
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal,
      headers: HELPER_FETCH_HEADERS,
    });

    if (!res.ok) {
      return { ok: false, status: res.status, url, error: null };
    }

    const buf = await res.arrayBuffer();
    if (buf.byteLength > HELPER_MAX_BYTES) {
      return { ok: false, status: res.status, url, error: null, reason: `response too large (${buf.byteLength} bytes)` };
    }

    const text = new TextDecoder("utf-8").decode(buf);
    console.log("[helper-debug] status:", res.status, "body preview:", text.slice(0, 200));
    let data;
    try {
      data = JSON.parse(stripHelperJsonWrapper(text));
    } catch (parseErr) {
      return {
        ok: false,
        status: res.status,
        url,
        error: parseErr instanceof Error ? parseErr : new Error(String(parseErr)),
        reason: "invalid JSON",
      };
    }

    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      status: null,
      url,
      error: err instanceof Error ? err : new Error(String(err)),
    };
  }
}

async function fetchWpCoreChecksums(version) {
  const ver = String(version || "").trim();
  if (!ver) {
    return { available: false, checksums: {} };
  }

  const cacheKey = `${ver}:${WP_CHECKSUMS_LOCALE}`;
  const cached = checksumsCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CHECKSUMS_CACHE_TTL_MS) {
    return { available: cached.available, checksums: cached.checksums };
  }

  const apiUrl =
    `https://api.wordpress.org/core/checksums/1.0/?version=${encodeURIComponent(ver)}&locale=${encodeURIComponent(WP_CHECKSUMS_LOCALE)}`;

  try {
    const signal = AbortSignal.timeout(CHECKSUMS_TIMEOUT_MS);
    const res = await fetch(apiUrl, {
      method: "GET",
      signal,
      headers: {
        accept: "application/json",
        "user-agent": SCANNER_FETCH_HEADERS["user-agent"],
      },
    });

    if (!res.ok) {
      scanLog("[helper] checksums HTTP", res.status, ver, apiUrl);
      const miss = { at: Date.now(), available: false, checksums: {} };
      checksumsCache.set(cacheKey, miss);
      return { available: false, checksums: {} };
    }

    const data = await res.json();
    const checksums =
      data && data.checksums && typeof data.checksums === "object" && !Array.isArray(data.checksums)
        ? data.checksums
        : null;

    if (!checksums || Object.keys(checksums).length === 0) {
      scanLog("[helper] checksums missing or empty in API response", ver);
      const miss = { at: Date.now(), available: false, checksums: {} };
      checksumsCache.set(cacheKey, miss);
      return { available: false, checksums: {} };
    }

    const hit = { at: Date.now(), available: true, checksums };
    checksumsCache.set(cacheKey, hit);
    return { available: true, checksums };
  } catch (e) {
    scanLog("[helper] checksums fetch error", ver, e && e.message);
    const miss = { at: Date.now(), available: false, checksums: {} };
    checksumsCache.set(cacheKey, miss);
    return { available: false, checksums: {} };
  }
}
