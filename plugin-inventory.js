/**
 * WordPress plugin inventory from public page assets and plugin files.
 * A readme or changelog is accepted only when the response looks like that file.
 */

import { SCANNER_FETCH_HEADERS } from "./scanner-http.js";

const POPULAR_TTL_MS = 6 * 60 * 60 * 1000;
const PREMIUM_SLUGS = [
  "advanced-custom-fields-pro",
  "elementor-pro",
  "gravityforms",
  "gravityformsstripe",
  "gravityformshubspot",
  "gravityformsmailchimp",
  "gravityformswebhooks",
  "gravityformszapier",
  "wp-rocket",
  "perfmatters",
  "seo-by-rank-math-pro",
  "wordpress-seo-premium",
  "woocommerce-subscriptions",
  "woocommerce-memberships",
  "woocommerce-bookings",
  "admin-columns-pro",
  "wp-migrate-db-pro",
  "searchwp",
  "facetwp",
  "acf-extended-pro",
  "secure-site-monitor",
  "updraftplus",
  "wordfence",
  "redirection",
  "imagify",
  "duplicate-post",
  "enable-media-replace",
  "code-snippets",
  "insert-headers-and-footers",
  "google-site-kit",
  "all-in-one-wp-migration",
  "better-search-replace",
  "loco-translate",
  "query-monitor",
  "wp-crontrol",
  "regenerate-thumbnails",
  "safe-svg",
  "hcaptcha-for-forms-and-more",
  "duracelltomi-google-tag-manager",
];

let popularCache = { at: 0, slugs: [] };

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

export function plausiblePluginVersion(ver) {
  const s = String(ver || "").trim();
  if (!s || /^\d{9,}$/.test(s)) return null;
  if (/^[a-f0-9]{8,}$/i.test(s)) return null;
  if (!/^\d+\.\d+/.test(s)) return null;
  if (!/^\d+(?:\.\d+){0,5}(?:[-+._][0-9A-Za-z]+)*$/.test(s)) return null;
  return s;
}

function chooseVersion(counts) {
  let best = null;
  let bestCount = 0;
  for (const [ver, count] of counts.entries()) {
    if (!best || count > bestCount || (count === bestCount && compareVersions(ver, best) > 0)) {
      best = ver;
      bestCount = count;
    }
  }
  return best;
}

export function extractWpAssets(html) {
  const pluginRe = /\/wp-content\/plugins\/([a-z0-9][a-z0-9_-]*)\/[^"'?\s>]*(?:\?ver=([\w.\-]+))?/gi;
  const themeRe = /\/wp-content\/themes\/([a-z0-9][a-z0-9_-]*)\/[^"'?\s>]*(?:\?ver=([\w.\-]+))?/gi;
  const plugins = new Map();
  for (const m of String(html || "").matchAll(pluginRe)) {
    const slug = m[1].toLowerCase();
    const ver = plausiblePluginVersion(m[2]);
    const cur = plugins.get(slug) || { slug, version: null, source: "asset_url", versions: new Map() };
    if (ver) cur.versions.set(ver, (cur.versions.get(ver) || 0) + 1);
    cur.version = chooseVersion(cur.versions);
    plugins.set(slug, cur);
  }
  const themes = new Map();
  for (const m of String(html || "").matchAll(themeRe)) {
    const slug = m[1].toLowerCase();
    const ver = plausiblePluginVersion(m[2]);
    const cur = themes.get(slug) || { slug, version: null, versions: new Map() };
    if (ver) cur.versions.set(ver, (cur.versions.get(ver) || 0) + 1);
    cur.version = chooseVersion(cur.versions);
    themes.set(slug, cur);
  }
  return {
    plugins: [...plugins.values()].map(({ versions, ...plugin }) => plugin),
    themes: [...themes.values()].map(({ versions, ...theme }) => theme),
  };
}

export function coreVersionFromHtml(html) {
  const text = String(html || "");
  const patterns = [
    /wp-emoji-release(?:\.min)?\.js\?ver=(\d+\.\d+(?:\.\d+)?)/i,
    /wp-embed(?:\.min)?\.js\?ver=(\d+\.\d+(?:\.\d+)?)/i,
    /wp-includes\/css\/dist\/block-library\/style(?:\.min)?\.css\?ver=(\d+\.\d+(?:\.\d+)?)/i,
    /wp-includes\/js\/dist\/[^"'?\s]+\?ver=(\d+\.\d+(?:\.\d+)?)/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m && Number(m[1].split(".")[0]) >= 3 && Number(m[1].split(".")[0]) < 20) return m[1];
  }
  return null;
}

const PRIORITY_SLUGS = [
  "wordpress-seo",
  "seo-by-rank-math",
  "advanced-custom-fields",
  "advanced-custom-fields-pro",
  "contact-form-7",
  "wpforms-lite",
  "wpforms",
  "elementor",
  "woocommerce",
  "litespeed-cache",
  "wordfence",
  "classic-editor",
  "wp-mail-smtp",
  "kadence-blocks",
  "google-site-kit",
  "redirection",
  "updraftplus",
  "really-simple-ssl",
  "akismet",
  "jetpack",
  "all-in-one-seo-pack",
  "wp-rocket",
  "autoptimize",
  "imagify",
  "duplicate-post",
  "code-snippets",
  "insert-headers-and-footers",
];

function probeCap(profile) {
  if (profile === "deep") return 140;
  if (profile === "fast") return 40;
  return 80;
}

function contentBase(finalUrl, html) {
  let origin = "";
  try {
    const u = new URL(finalUrl);
    origin = `${u.protocol}//${u.host}`;
  } catch {
    return "";
  }
  const counts = new Map();
  const re = /(?:https?:\/\/[^\/"'?\s]+)?(\/[^"'?\s]*wp-content\/[^"'?\s]*)/gi;
  for (const m of String(html || "").matchAll(re)) {
    const path = m[1] || "";
    const idx = path.toLowerCase().indexOf("/wp-content/");
    if (idx < 0) continue;
    const prefix = path.slice(0, idx).replace(/\/$/, "");
    counts.set(prefix, (counts.get(prefix) || 0) + 1);
  }
  let best = "";
  let bestCount = -1;
  for (const [prefix, count] of counts.entries()) {
    if (count > bestCount || (count === bestCount && prefix.length < best.length)) {
      best = prefix;
      bestCount = count;
    }
  }
  return `${origin}${best}`.replace(/\/$/, "") || origin;
}

function looksBlocked(status, text) {
  if ([429, 503].includes(Number(status))) return true;
  return /just a moment|attention required|checking your browser|cf-browser-verification/i.test(String(text || "").slice(0, 1500));
}

function looksReadme(text) {
  const s = String(text || "");
  if (s.length < 40 || s.length > 400000) return false;
  if (/<html[\s>]/i.test(s) && !/stable tag:/i.test(s)) return false;
  return /^\s*===\s+.+\s+===/m.test(s) || /^\s*Stable tag:\s*\S+/im.test(s);
}

function readmeName(text) {
  const m = String(text || "").match(/^\s*===\s+(.+?)\s+===/m);
  if (!m) return null;
  let name = m[1].replace(/\s+/g, " ").trim();
  const cut = name.search(/\s+[–—-]\s+/);
  if (cut > 8) name = name.slice(0, cut).trim();
  if (name.length > 72) name = `${name.slice(0, 70)}…`;
  return name || null;
}

function readmeStable(text) {
  const m = String(text || "").match(/^\s*Stable tag:\s*([^\s]+)/im);
  const stable = plausiblePluginVersion(m ? m[1] : "");
  if (!stable || stable.toLowerCase() === "trunk") return null;
  return stable;
}

function changelogVersion(text) {
  const s = String(text || "");
  if (s.length < 20 || /<html[\s>]/i.test(s)) return null;
  const m = s.match(/^\s*(?:###|==|=|\*)?\s*v?(\d+\.\d+(?:\.\d+){0,3})\b/m);
  return plausiblePluginVersion(m ? m[1] : "");
}

async function fetchText(url, timeoutMs = 5000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { ...SCANNER_FETCH_HEADERS, accept: "text/plain,text/css,*/*" },
    });
    const text = await res.text();
    return { status: res.status, text, blocked: looksBlocked(res.status, text) };
  } catch {
    return { status: 0, text: "", blocked: false };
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

async function popularSlugs(limit) {
  if (popularCache.slugs.length && Date.now() - popularCache.at < POPULAR_TTL_MS) {
    return popularCache.slugs.slice(0, limit);
  }
  const slugs = [];
  for (let page = 1; page <= 3; page++) {
    const url = `https://api.wordpress.org/plugins/info/1.2/?action=query_plugins&request[browse]=popular&request[per_page]=100&request[page]=${page}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: { "user-agent": "BrandbeesScanner/1.0 (+https://scanner.brandbees.net)", accept: "application/json" },
      });
      if (!res.ok) break;
      const data = await res.json();
      for (const plugin of data.plugins || []) {
        if (plugin?.slug) slugs.push(String(plugin.slug).toLowerCase());
      }
    } catch {
      break;
    } finally {
      clearTimeout(timer);
    }
  }
  popularCache = { at: Date.now(), slugs: [...new Set(slugs)] };
  return popularCache.slugs.slice(0, limit);
}

function mergePlugin(map, plugin) {
  if (!plugin?.slug) return;
  const slug = String(plugin.slug).toLowerCase();
  const cur = map.get(slug) || { slug, name: null, version: null, source: plugin.source || "asset_url" };
  map.set(slug, {
    slug,
    name: plugin.name || cur.name,
    version: plugin.version || cur.version,
    source: plugin.version && plugin.source ? plugin.source : cur.source,
    name_source: plugin.name_source || cur.name_source,
  });
}

/**
 * @param {object} opts
 * @param {string} opts.finalUrl
 * @param {string[]} opts.htmlPages
 * @param {object[]} [opts.knownPlugins]
 * @param {string} [opts.profile]
 */
export async function discoverInstalledPlugins(opts = {}) {
  const htmlPages = (opts.htmlPages || []).filter(Boolean);
  const found = new Map();
  for (const plugin of opts.knownPlugins || []) mergePlugin(found, plugin);
  for (const html of htmlPages) {
    for (const plugin of extractWpAssets(html).plugins) mergePlugin(found, plugin);
  }

  const base = contentBase(opts.finalUrl, htmlPages.join("\n"));
  if (!base) return [...found.values()];

  const limit = probeCap(String(opts.profile || "balanced").toLowerCase());
  const candidates = [];
  const seen = new Set();
  const add = (slug) => {
    const s = String(slug || "").toLowerCase().trim();
    if (!s || seen.has(s)) return;
    seen.add(s);
    candidates.push(s);
  };
  for (const slug of found.keys()) add(slug);
  for (const slug of PRIORITY_SLUGS) add(slug);
  for (const slug of PREMIUM_SLUGS) add(slug);
  for (const slug of await popularSlugs(limit)) add(slug);
  const probeList = candidates.slice(0, Math.max(limit, found.size + PRIORITY_SLUGS.length));

  let blocked = 0;
  await mapPool(probeList, 1, async (slug) => {
    if (blocked >= 5) return;
    await new Promise((resolve) => setTimeout(resolve, 120));
    let readme = await fetchText(`${base}/wp-content/plugins/${encodeURIComponent(slug)}/readme.txt`);
    if (readme.status === 429) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      readme = await fetchText(`${base}/wp-content/plugins/${encodeURIComponent(slug)}/readme.txt`);
    }
    if (readme.blocked) {
      blocked += 1;
      return;
    }
    if (readme.status === 200 && looksReadme(readme.text)) {
      blocked = 0;
      const version = readmeStable(readme.text);
      const name = readmeName(readme.text);
      mergePlugin(found, {
        slug,
        name,
        version,
        source: version ? "readme_stable_tag" : "plugin_files",
        name_source: name ? "readme" : undefined,
      });
      return;
    }
    if (!found.has(slug) || found.get(slug)?.version) return;
    for (const file of ["change_log.txt", "changelog.txt"]) {
      if (blocked >= 5) return;
      const log = await fetchText(`${base}/wp-content/plugins/${encodeURIComponent(slug)}/${file}`, 5000);
      if (log.blocked) {
        blocked += 1;
        return;
      }
      const version = log.status === 200 ? changelogVersion(log.text) : null;
      if (version) {
        mergePlugin(found, { slug, version, source: "changelog" });
        return;
      }
    }
  });

  return [...found.values()]
    .map((plugin) => ({
      slug: plugin.slug,
      name: plugin.name || plugin.slug,
      name_source: plugin.name_source || (plugin.name ? "inventory" : "slug"),
      version: plugin.version || null,
      source: plugin.source || "asset_url",
    }))
    .sort((a, b) => a.slug.localeCompare(b.slug));
}
