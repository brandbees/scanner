/**
 * Compare detected WordPress core, PHP, plugin, and theme versions
 * against live official latest versions. Unknown versions never create a flag.
 */

import { SCANNER_FETCH_HEADERS } from "./scanner-http.js";

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CORE_URL = "https://api.wordpress.org/core/version-check/1.7/";
const PLUGIN_URL = "https://api.wordpress.org/plugins/info/1.2/";
const THEME_URL = "https://api.wordpress.org/themes/info/1.2/";
const PHP_RELEASES_URL = "https://www.php.net/releases/?json";
const PHP_EOL_URL = "https://endoflife.date/api/php.json";
const UA = "BrandbeesScanner/1.0 (+https://scanner.brandbees.net) updates-check";

const cache = new Map();

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value) {
  cache.set(key, { at: Date.now(), value });
}

function compareVersions(a, b) {
  const pa = String(a || "").split(/[^\d]+/).filter(Boolean).map((n) => parseInt(n, 10));
  const pb = String(b || "").split(/[^\d]+/).filter(Boolean).map((n) => parseInt(n, 10));
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

function cleanVersion(ver) {
  const s = String(ver || "").trim();
  if (!s || /^\d{9,}$/.test(s)) return null;
  if (!/^\d+(?:\.\d+){0,5}(?:[-+._][0-9A-Za-z]+)*$/.test(s)) return null;
  return s;
}

function pluginCap(profile) {
  if (profile === "deep") return 120;
  if (profile === "fast") return 40;
  return 80;
}

async function fetchJson(url, timeoutMs = 8000) {
  const cached = cacheGet(url);
  if (cached) return cached;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "user-agent": UA, accept: "application/json" },
    });
    if (!res.ok) return null;
    const data = await res.json();
    cacheSet(url, data);
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchText(url, timeoutMs = 6000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { ...SCANNER_FETCH_HEADERS, accept: "text/plain,text/css,*/*" },
    });
    const text = await res.text();
    if (!res.ok || !text) return "";
    return text;
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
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

function siteBase(finalUrl) {
  try {
    const u = new URL(finalUrl);
    return `${u.protocol}//${u.host}`;
  } catch {
    return "";
  }
}

function phpFromHeaders(headers) {
  const raw = String(headers?.get?.("x-powered-by") || "");
  const m = raw.match(/php\/([\d.]+)/i);
  return m ? m[1] : null;
}

function statusFor(installed, latest) {
  if (!installed || !latest) return "unknown";
  return compareVersions(installed, latest) < 0 ? "outdated" : "current";
}

function readmeStableTag(text) {
  const m = String(text || "").match(/^\s*Stable tag:\s*([^\s]+)/im);
  return cleanVersion(m ? m[1] : "");
}

function themeCssVersion(text) {
  const m = String(text || "").match(/^\s*Version:\s*([^\s]+)/im);
  return cleanVersion(m ? m[1] : "");
}

async function latestCore() {
  const data = await fetchJson(CORE_URL);
  const offer = Array.isArray(data?.offers) ? data.offers[0] : null;
  return cleanVersion(offer?.current || offer?.version || "");
}

async function latestPlugin(slug) {
  const url = `${PLUGIN_URL}?action=plugin_information&request[slug]=${encodeURIComponent(slug)}`;
  const data = await fetchJson(url);
  if (!data || data.error) return null;
  return cleanVersion(data.version || "");
}

async function latestTheme(slug) {
  const params = new URLSearchParams({
    action: "theme_information",
    "request[slug]": slug,
  });
  const data = await fetchJson(`${THEME_URL}?${params.toString()}`);
  if (!data || data.error) return null;
  return cleanVersion(data.version || "");
}

async function phpCatalog() {
  const [eol, releases] = await Promise.all([
    fetchJson(PHP_EOL_URL),
    fetchJson(PHP_RELEASES_URL),
  ]);
  const cycles = Array.isArray(eol) ? eol : [];
  let latestStable = cycles[0]?.latest || null;
  if (!latestStable && releases && typeof releases === "object") {
    const versions = Object.values(releases)
      .filter((row) => row && !row.museum && Array.isArray(row.supported_versions) && row.supported_versions.length)
      .flatMap((row) => row.supported_versions)
      .map(cleanVersion)
      .filter(Boolean)
      .sort(compareVersions);
    latestStable = versions[versions.length - 1] || null;
  }
  return { cycles, latestStable: cleanVersion(latestStable) };
}

function phpStatus(installed, catalog) {
  if (!installed) return { status: "unknown", latest: catalog.latestStable, branch_latest: null, eol: null };
  const cycle = String(installed).split(".").slice(0, 2).join(".");
  const row = (catalog.cycles || []).find((item) => String(item.cycle) === cycle) || null;
  const branchLatest = cleanVersion(row?.latest || "");
  const eol = row?.eol || null;
  const eolPassed = eol && eol !== false && new Date(eol).getTime() < Date.now();
  if (eolPassed) {
    return { status: "unsupported", latest: catalog.latestStable, branch_latest: branchLatest, eol };
  }
  if (!branchLatest && !catalog.latestStable) {
    return { status: "unknown", latest: null, branch_latest: null, eol };
  }
  const target = branchLatest || catalog.latestStable;
  return {
    status: compareVersions(installed, target) < 0 ? "outdated" : "current",
    latest: catalog.latestStable,
    branch_latest: branchLatest,
    eol,
  };
}

function helperPlugins(pluginData) {
  const list = pluginData?.active_plugins;
  if (!Array.isArray(list)) return [];
  return list
    .filter((p) => p && p.slug)
    .map((p) => ({
      slug: String(p.slug).toLowerCase().trim(),
      name: p.name || null,
      version: cleanVersion(p.version),
      source: "helper_plugin",
    }));
}

function mergePlugins(detected, helper) {
  const map = new Map();
  for (const plugin of detected || []) {
    if (!plugin?.slug) continue;
    map.set(plugin.slug, {
      slug: plugin.slug,
      name: plugin.name || plugin.slug,
      version: cleanVersion(plugin.version),
      source: plugin.source || "asset_url",
    });
  }
  for (const plugin of helper) {
    const cur = map.get(plugin.slug) || { slug: plugin.slug, name: plugin.name || plugin.slug, version: null, source: "helper_plugin" };
    map.set(plugin.slug, {
      ...cur,
      name: plugin.name || cur.name,
      version: plugin.version || cur.version,
      source: plugin.version ? "helper_plugin" : cur.source,
    });
  }
  return [...map.values()].sort((a, b) => a.slug.localeCompare(b.slug));
}

function changelogVersion(text) {
  const s = String(text || "");
  if (!s || /<html[\s>]/i.test(s)) return null;
  const m = s.match(/^\s*(?:###|==|=|\*)?\s*v?(\d+\.\d+(?:\.\d+){0,3})\b/m);
  return cleanVersion(m ? m[1] : "");
}

async function resolvePluginInstalled(base, plugin, coreVersion) {
  if (plugin.source === "helper_plugin" && plugin.version) return plugin;
  if (plugin.source === "readme_stable_tag" && plugin.version) return plugin;
  if (base && plugin.slug) {
    let readme = await fetchText(`${base}/wp-content/plugins/${encodeURIComponent(plugin.slug)}/readme.txt`);
    let stable = readmeStableTag(readme);
    if (!stable) {
      readme = await fetchText(`${base}/wp-content/plugins/${encodeURIComponent(plugin.slug)}/readme.txt`);
      stable = readmeStableTag(readme);
    }
    if (stable && stable.toLowerCase() !== "trunk") {
      return { ...plugin, version: stable, source: "readme_stable_tag" };
    }
    if (!plugin.version) {
      for (const file of ["change_log.txt", "changelog.txt"]) {
        const log = await fetchText(`${base}/wp-content/plugins/${encodeURIComponent(plugin.slug)}/${file}`);
        const logged = changelogVersion(log);
        if (logged) return { ...plugin, version: logged, source: "changelog" };
      }
    }
  }
  const assetVer = cleanVersion(plugin.version);
  if (assetVer && coreVersion && compareVersions(assetVer, coreVersion) === 0) {
    return { ...plugin, version: null, source: "asset_url_untrusted" };
  }
  return { ...plugin, version: assetVer, source: assetVer ? plugin.source : plugin.source };
}

export async function resolveThemeInstalled(base, theme) {
  if (!theme?.slug) return theme;
  if (base) {
    let css = await fetchText(`${base}/wp-content/themes/${encodeURIComponent(theme.slug)}/style.css`);
    let ver = themeCssVersion(css);
    if (!ver) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      css = await fetchText(`${base}/wp-content/themes/${encodeURIComponent(theme.slug)}/style.css`);
      ver = themeCssVersion(css);
    }
    if (ver) return { ...theme, version: ver, source: "style_css" };
  }
  return { ...theme, version: cleanVersion(theme.version) };
}

function issueFor(row) {
  if (row.status !== "outdated" && row.status !== "unsupported") return null;
  const installed = row.installed || "unknown";
  const latest = row.latest || "unknown";
  if (row.type === "php" && row.status === "unsupported") {
    return {
      category: "security",
      severity: "high",
      title: "PHP version is unsupported",
      evidence: `Detected PHP ${installed}. This branch is past official end of life${row.eol ? ` (${row.eol})` : ""}. Latest stable PHP is ${latest}.`,
      recommendation: "Upgrade PHP to a currently supported release after checking plugin and theme compatibility.",
    };
  }
  const label = row.type === "wordpress_core"
    ? "WordPress core"
    : row.type === "php"
      ? "PHP"
      : row.name || row.slug;
  return {
    category: "security",
    severity: row.type === "wordpress_core" || row.type === "php" ? "medium" : "low",
    title: `${label} is outdated`,
    evidence: `Detected ${installed}; latest available is ${latest}.`,
    recommendation: `Update ${label} to ${latest} after a full backup.`,
  };
}

/**
 * @param {object} opts
 */
export async function checkUpdates(opts = {}) {
  const profile = String(opts.profile || "balanced").toLowerCase();
  const tech = opts.tech || {};
  const wp = tech.wordpress || {};
  const headers = opts.headers;
  const base = siteBase(opts.finalUrl);
  const coreInstalled = cleanVersion(wp.version || tech.cms_version);
  const phpInstalled = phpFromHeaders(headers);

  const result = {
    status: "ok",
    note: "Installed versions come from the live site. Latest versions come from WordPress.org, php.net, and endoflife.date. A component is flagged only when both versions are confirmed.",
    wordpress_core: null,
    php: null,
    theme: null,
    plugins: [],
    summary: { current: 0, outdated: 0, unknown: 0, unsupported: 0 },
    issues: [],
  };

  const [coreLatest, phpInfo] = await Promise.all([
    wp.detected ? latestCore() : Promise.resolve(null),
    phpCatalog(),
  ]);

  if (wp.detected) {
    result.wordpress_core = {
      type: "wordpress_core",
      slug: "wordpress",
      name: "WordPress",
      installed: coreInstalled,
      latest: coreLatest,
      status: statusFor(coreInstalled, coreLatest),
      source: coreInstalled ? "live_site" : "undetected",
      latest_source: coreLatest ? "api.wordpress.org" : "unavailable",
    };
  }

  const phpMeta = phpStatus(phpInstalled, phpInfo);
  result.php = {
    type: "php",
    slug: "php",
    name: "PHP",
    installed: phpInstalled,
    latest: phpMeta.latest,
    branch_latest: phpMeta.branch_latest,
    eol: phpMeta.eol,
    status: phpMeta.status,
    source: phpInstalled ? "x-powered-by" : "hidden",
    latest_source: phpMeta.latest ? "endoflife.date" : "unavailable",
  };

  if (wp.theme?.slug) {
    const themeInstalled = await resolveThemeInstalled(base, wp.theme);
    const latest = await latestTheme(themeInstalled.slug);
    result.theme = {
      type: "theme",
      slug: themeInstalled.slug,
      name: themeInstalled.name || themeInstalled.slug,
      installed: themeInstalled.version,
      latest,
      status: statusFor(themeInstalled.version, latest),
      source: themeInstalled.source || "asset_url",
      latest_source: latest ? "api.wordpress.org" : "unavailable",
    };
  }

  const helper = helperPlugins(opts.pluginData);
  let plugins = mergePlugins(wp.plugins || [], helper).slice(0, pluginCap(profile));
  plugins = await mapPool(plugins, 4, (plugin) => resolvePluginInstalled(base, plugin, coreInstalled));

  const pluginRows = await mapPool(plugins, 4, async (plugin) => {
    const latest = await latestPlugin(plugin.slug);
    return {
      type: "plugin",
      slug: plugin.slug,
      name: plugin.name || plugin.slug,
      installed: plugin.version,
      latest,
      status: statusFor(plugin.version, latest),
      source: plugin.source,
      latest_source: latest ? "api.wordpress.org" : "unavailable",
    };
  });
  result.plugins = pluginRows;

  const rows = [result.wordpress_core, result.php, result.theme, ...result.plugins].filter(Boolean);
  for (const row of rows) {
    result.summary[row.status] = (result.summary[row.status] || 0) + 1;
    const issue = issueFor(row);
    if (issue) result.issues.push(issue);
  }
  if (!coreLatest && wp.detected) result.status = "partial";
  return result;
}
