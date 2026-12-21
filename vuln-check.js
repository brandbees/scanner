/**
 * Phase 3B — Plugin vulnerability lookup via WPVulnerability.net (free, no API key).
 */

import semver from "semver";

const VULN_API = "https://www.wpvulnerability.net/plugin";
const TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_PLUGINS_PER_SCAN = 20;
const FETCH_DELAY_MS = 150;

/** @type {Map<string, { data: object|null, expiresAt: number }>} */
const slugCache = new Map();

/**
 * @param {unknown} pluginData
 * @returns {{ slug: string, version: string|null, name: string|null, needs_update: boolean }[]}
 */
export function extractActivePlugins(pluginData) {
  if (!pluginData || typeof pluginData !== "object" || Array.isArray(pluginData)) return [];
  const list = pluginData.active_plugins;
  if (!Array.isArray(list)) return [];
  return list
    .filter((p) => p && typeof p === "object" && p.slug)
    .map((p) => ({
      slug: String(p.slug).trim(),
      version: p.version != null && String(p.version).trim() ? String(p.version).trim() : null,
      name: p.name != null && String(p.name).trim() ? String(p.name).trim() : null,
      needs_update: Boolean(p.needs_update),
    }))
    .filter((p) => p.slug);
}

/**
 * @param {unknown} pluginData
 */
export async function checkPluginVulnerabilities(pluginData) {
  const plugins = extractActivePlugins(pluginData);
  if (!plugins.length) return [];

  const toCheck = plugins
    .sort((a, b) => Number(b.needs_update) - Number(a.needs_update))
    .slice(0, MAX_PLUGINS_PER_SCAN);

  const results = [];

  for (let i = 0; i < toCheck.length; i++) {
    if (i > 0) await delay(FETCH_DELAY_MS);
    const plugin = toCheck[i];
    try {
      const payload = await lookupSlug(plugin.slug);
      if (!payload || payload.error !== 0 || !payload.data) continue;

      const vulns = payload.data.vulnerability;
      if (!Array.isArray(vulns) || !vulns.length) continue;

      for (const v of vulns) {
        if (!isVersionAffected(plugin.version, v.operator)) continue;

        const cveId = extractCveId(v.source);
        const cvssScore = parseCvssScore(v.impact);
        const fixVersion = fixVersionFromOperator(v.operator);

        results.push({
          plugin_name: plugin.name || plugin.slug,
          slug: plugin.slug,
          current_version: plugin.version,
          vulnerability_title: stripHtml(v.name) || "Unknown vulnerability",
          cve_id: cveId,
          severity: mapSeverity(cvssScore),
          fix_version: fixVersion,
          patched: false,
          source: "wpvulnerability.net",
        });
      }
    } catch {
      // Skip failed lookups silently
    }
  }

  return results;
}

/**
 * @param {object[]} vulnerabilities
 */
export function issuesFromPluginVulnerabilities(vulnerabilities) {
  const out = [];
  for (const v of vulnerabilities || []) {
    const name = v.plugin_name || v.slug || "plugin";
    const parts = [v.vulnerability_title || "Known vulnerability"];
    if (v.cve_id) parts.push(v.cve_id);
    if (v.current_version) parts.push(`installed: ${v.current_version}`);
    if (v.fix_version) parts.push(`fix: ${v.fix_version}+`);

    out.push({
      category: "security",
      severity: v.severity || "medium",
      title: `Known vulnerability in ${name}`,
      evidence: parts.join(" — "),
      recommendation: v.fix_version
        ? `Update ${name} to version ${v.fix_version} or later.`
        : `Update ${name} to the latest release and review the security advisory.`,
    });
  }
  return out;
}

async function lookupSlug(slug) {
  const key = String(slug).trim().toLowerCase();
  const now = Date.now();
  const hit = slugCache.get(key);
  if (hit && hit.expiresAt > now) return hit.data;

  const data = await fetchFromApi(key);
  slugCache.set(key, { data, expiresAt: now + CACHE_TTL_MS });
  return data;
}

async function fetchFromApi(slug) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${VULN_API}/${encodeURIComponent(slug)}`, {
      method: "GET",
      signal: controller.signal,
      headers: {
        "User-Agent": "BBSnapshotAI-Scanner/1.0",
        accept: "application/json",
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * WPVulnerability operator: min_version/min_operator + max_version/max_operator (not fixed_in).
 * @param {string|null|undefined} currentVersion
 * @param {object|null|undefined} operator
 */
export function isVersionAffected(currentVersion, operator) {
  if (!operator || typeof operator !== "object") return true;
  if (operator.unfixed === "1" || operator.unfixed === 1) return true;

  const current = currentVersion ? semver.coerce(currentVersion) : null;
  if (!current) return true;

  let minOk = true;
  let maxOk = true;

  if (operator.min_version && operator.min_operator) {
    const min = semver.coerce(String(operator.min_version));
    if (min) minOk = compareWithOperator(current, min, operator.min_operator);
  }

  if (operator.max_version && operator.max_operator) {
    const max = semver.coerce(String(operator.max_version));
    if (max) maxOk = compareWithOperator(current, max, operator.max_operator);
  }

  if (operator.min_version && operator.max_version) return minOk && maxOk;
  if (operator.max_version && operator.max_operator) return maxOk;
  if (operator.min_version && operator.min_operator) return minOk;

  return true;
}

function compareWithOperator(current, bound, op) {
  switch (String(op || "").toLowerCase()) {
    case "lt":
      return semver.lt(current, bound);
    case "le":
      return semver.lte(current, bound);
    case "gt":
      return semver.gt(current, bound);
    case "ge":
      return semver.gte(current, bound);
    case "eq":
      return semver.eq(current, bound);
    default:
      return true;
  }
}

function fixVersionFromOperator(operator) {
  if (!operator || typeof operator !== "object") return null;
  if (operator.max_version && (operator.max_operator === "lt" || operator.max_operator === "le")) {
    return String(operator.max_version);
  }
  return null;
}

function extractCveId(source) {
  if (!Array.isArray(source)) return null;
  for (const s of source) {
    const id = s && (s.id || s.name);
    if (id && /^CVE-\d{4}-\d+/i.test(String(id))) return String(id).toUpperCase();
  }
  return null;
}

function parseCvssScore(impact) {
  if (!impact || typeof impact !== "object") return null;
  const raw = impact.cvss?.score ?? impact.cvss3?.score ?? null;
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function mapSeverity(cvssScore) {
  if (cvssScore == null) return "medium";
  if (cvssScore >= 9.0) return "critical";
  if (cvssScore >= 7.0) return "high";
  if (cvssScore >= 4.0) return "medium";
  return "low";
}

function stripHtml(s) {
  return String(s || "")
    .replace(/<[^>]+>/g, "")
    .replace(/&#\d+;/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
