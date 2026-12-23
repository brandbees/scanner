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
  "force-strong-passwords",
  "woocommerce-gateway-stripe",
  "woocommerce-paypal-payments",
  "webp-converter-for-media",
  "simple-cloudflare-turnstile",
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

function normalizeMarkup(html) {
  return String(html || "")
    .replace(/\\\//g, "/")
    .replace(/%2F/gi, "/")
    .replace(/%2D/gi, "-");
}

export function extractWpAssets(html) {
  const text = normalizeMarkup(html);
  const pluginRe = /\/wp-content\/(?:plugins|mu-plugins)\/([a-z0-9][a-z0-9_-]*)\/[^"'?\s>]*(?:\?ver=([\w.\-]+))?/gi;
  const themeRe = /\/wp-content\/themes\/([a-z0-9][a-z0-9_-]*)\/[^"'?\s>]*(?:\?ver=([\w.\-]+))?/gi;
  const plugins = new Map();
  for (const m of text.matchAll(pluginRe)) {
    const slug = m[1].toLowerCase();
    const ver = plausiblePluginVersion(m[2]);
    const cur = plugins.get(slug) || { slug, version: null, source: "asset_url", versions: new Map() };
    if (ver) cur.versions.set(ver, (cur.versions.get(ver) || 0) + 1);
    cur.version = chooseVersion(cur.versions);
    plugins.set(slug, cur);
  }
  const themes = new Map();
  for (const m of text.matchAll(themeRe)) {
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
  "safe-svg",
  "hcaptcha-for-forms-and-more",
  "perfmatters",
  "gravityforms",
  "elementor-pro",
  "advanced-custom-fields-pro",
  "woocommerce-subscriptions",
  "woocommerce-gateway-stripe",
  "woocommerce-paypal-payments",
  "webp-converter-for-media",
  "ewww-image-optimizer",
  "shortpixel-image-optimiser",
  "header-footer-elementor",
  "limit-login-attempts-reloaded",
  "force-strong-passwords",
  "simple-cloudflare-turnstile",
  "seo-by-rank-math",
  "wordpress-seo",
];

const EXTENDED_SLUGS = [
  "disable-gutenberg",
  "classic-editor",
  "post-smtp",
  "fluent-smtp",
  "easy-wp-smtp",
  "flamingo",
  "wpforms",
  "ninja-forms",
  "fluentform",
  "contact-form-7",
  "all-in-one-wp-security-and-firewall",
  "better-wp-security",
  "wps-hide-login",
  "two-factor",
  "user-role-editor",
  "wordfence",
  "sucuri-scanner",
  "updraftplus",
  "backwpup",
  "duplicator",
  "redirection",
  "broken-link-checker",
  "cookie-law-info",
  "complianz-gdpr",
  "cookieyes",
  "pixelyoursite",
  "official-facebook-pixel",
  "facebook-for-woocommerce",
  "google-listings-and-ads",
  "mailpoet",
  "mailchimp-for-wp",
  "click-to-chat-for-whatsapp",
  "joinchat",
  "custom-css-js",
  "header-footer-code-manager",
  "wpcode",
  "redis-cache",
  "wp-optimize",
  "autoptimize",
  "litespeed-cache",
  "flying-scripts",
  "perfmatters",
  "smush",
  "optimole-wp",
  "webp-express",
  "ewww-image-optimizer",
  "enable-media-replace",
  "regenerate-thumbnails",
  "svg-support",
  "loco-translate",
  "translatepress-multilingual",
  "polylang",
  "sitepress-multilingual-cms",
  "woocommerce-services",
  "woocommerce-payments",
  "woocommerce-legacy-rest-api",
  "jetpack",
  "akismet",
  "google-site-kit",
  "duracelltomi-google-tag-manager",
  "seo-by-rank-math-pro",
  "wordpress-seo-premium",
  "all-in-one-seo-pack",
  "autodescription",
  "wp-seopress",
  "elementskit-lite",
  "essential-addons-for-elementor-lite",
  "premium-addons-for-elementor",
  "royal-elementor-addons",
  "happy-elementor-addons",
  "unlimited-elements-for-elementor",
  "revslider",
  "gravityformsstripe",
  "gravityformsppcp",
  "query-monitor",
  "wp-crontrol",
  "user-switching",
  "duplicate-page",
  "classic-widgets",
  "widget-importer-exporter",
];

const FINGERPRINTS = [
  { slug: "wp-rocket", name: "WP Rocket", re: /Performance optimized by WP Rocket|content=["']WP Rocket\s+([\d.]+)/i, versionRe: /WP Rocket\s+([\d.]+)/i },
  { slug: "wordpress-seo", name: "Yoast SEO", re: /Yoast SEO plugin v([\d.]+)|<!--\s*\/?\s*Yoast SEO plugin/i, versionRe: /Yoast SEO plugin v([\d.]+)/i },
  { slug: "seo-by-rank-math", name: "Rank Math SEO", re: /Rank Math(?: SEO)?(?: plugin)?(?: v|\s+)([\d.]+)|<!--[^>]{0,80}Rank Math/i, versionRe: /Rank Math(?: SEO)?(?: plugin)?(?: v|\s+)([\d.]+)/i },
  { slug: "litespeed-cache", name: "LiteSpeed Cache", re: /LiteSpeed Cache\s+([\d.]+)|Page (?:optimized|cached) by LiteSpeed Cache/i, versionRe: /LiteSpeed Cache\s+([\d.]+)/i },
  { slug: "autoptimize", name: "Autoptimize", re: /<!--[^>]{0,40}Autoptimize/i },
  { slug: "w3-total-cache", name: "W3 Total Cache", re: /<!--[^>]{0,80}W3 Total Cache/i },
  { slug: "wp-super-cache", name: "WP Super Cache", re: /<!--[^>]{0,80}WP Super Cache/i },
  { slug: "elementor", name: "Elementor", re: /content=["']Elementor\s+([\d.]+)/i, versionRe: /Elementor\s+([\d.]+)/i },
  { slug: "woocommerce", name: "WooCommerce", re: /woocommerce_params|wc-cart-fragments|content=["']WooCommerce\s+([\d.]+)/i, versionRe: /WooCommerce\s+([\d.]+)/i },
  { slug: "contact-form-7", name: "Contact Form 7", re: /contact-form-7-js|wpcf7-form|content=["']Contact Form 7\s+([\d.]+)/i, versionRe: /Contact Form 7\s+([\d.]+)/i },
  { slug: "wpforms-lite", name: "WPForms", re: /wpforms-container|wpforms-js/i },
  { slug: "google-site-kit", name: "Site Kit", re: /googlesitekit|google-site-kit/i },
  { slug: "jetpack", name: "Jetpack", re: /jetpack-|content=["']Jetpack\s+([\d.]+)/i, versionRe: /Jetpack\s+([\d.]+)/i },
  { slug: "woocommerce-gateway-stripe", name: "WooCommerce Stripe Gateway", re: /wc-stripe|woocommerce-gateway-stripe/i },
  { slug: "gravityforms", name: "Gravity Forms", re: /gform_wrapper|gform_confirmation_wrapper|gravityforms\/(?:js|assets)\//i },
  { slug: "perfmatters", name: "Perfmatters", re: /perfmatters-|\/wp-content\/cache\/perfmatters\//i },
  { slug: "safe-svg", name: "Safe SVG", re: /safe-svg-/i },
  { slug: "hcaptcha-for-forms-and-more", name: "hCaptcha for WP", re: /hcaptcha-for-forms-and-more/i },
  { slug: "webp-converter-for-media", name: "Converter for Media", re: /uploads-webpc|webpc-passthru|webp-converter-for-media/i },
  { slug: "woocommerce-subscriptions", name: "WooCommerce Subscriptions", re: /woocommerce-subscriptions/i },
  { slug: "simple-cloudflare-turnstile", name: "Simple Cloudflare Turnstile", re: /simple-cloudflare-turnstile/i },
];

const NAMESPACE_SLUGS = {
  "yoast": "wordpress-seo",
  "rankmath": "seo-by-rank-math",
  "litespeed": "litespeed-cache",
  "contact-form-7": "contact-form-7",
  "wc": "woocommerce",
  "wc-admin": "woocommerce",
  "wc-analytics": "woocommerce",
  "wc-blocks": "woocommerce",
  "elementor": "elementor",
  "elementor-pro": "elementor-pro",
  "jetpack": "jetpack",
  "wpforms": "wpforms",
  "redirection": "redirection",
  "wordfence": "wordfence",
  "google-site-kit": "google-site-kit",
  "mailpoet": "mailpoet",
  "pretty-links": "pretty-links",
  "aios": "all-in-one-wp-security-and-firewall",
  "hostinger-reach": "hostinger-reach",
  "hostinger-tools-plugin": "hostinger",
  "kadence": "kadence-blocks",
  "kb-design-tokens": "kadence-blocks",
  "wp-rocket": "wp-rocket",
  "autoptimize": "autoptimize",
};

const SKIP_NAMESPACES = new Set([
  "wp", "oembed", "wp-site-health", "wp-block-editor", "wp-abilities", "mcp", "batch",
]);

export function fingerprintPlugins(html) {
  const text = normalizeMarkup(html);
  const found = [];
  for (const rule of FINGERPRINTS) {
    if (!rule.re.test(text)) continue;
    const versionMatch = rule.versionRe ? text.match(rule.versionRe) : null;
    found.push({
      slug: rule.slug,
      name: rule.name,
      version: plausiblePluginVersion(versionMatch ? versionMatch[1] : ""),
      source: "html_fingerprint",
      name_source: "fingerprint",
    });
  }
  return found;
}

function pluginsFromNamespaces(namespaces) {
  const mapped = [];
  const guesses = [];
  for (const raw of namespaces || []) {
    const root = String(raw || "").split("/")[0].toLowerCase().trim();
    if (!root || SKIP_NAMESPACES.has(root)) continue;
    if (NAMESPACE_SLUGS[root]) {
      mapped.push({ slug: NAMESPACE_SLUGS[root], source: "rest_namespace" });
      continue;
    }
    if (/^[a-z0-9][a-z0-9_-]{1,60}$/.test(root)) guesses.push(root);
  }
  return { mapped, guesses: [...new Set(guesses)] };
}

async function fetchJson(url) {
  const res = await fetchText(url, 6000);
  if (res.status !== 200 || !res.text) return null;
  try {
    return JSON.parse(res.text);
  } catch {
    return null;
  }
}

function probeCap(profile) {
  if (profile === "deep") return 200;
  if (profile === "fast") return 70;
  return 150;
}

function pluginsFromPublicPaths(html) {
  const text = normalizeMarkup(html);
  const found = [];
  if (/\/wp-content\/cache\/perfmatters\//i.test(text)) found.push({ slug: "perfmatters", source: "cache_path" });
  if (/\/wp-content\/cache\/wp-rocket\//i.test(text)) found.push({ slug: "wp-rocket", source: "cache_path" });
  if (/\/wp-content\/(?:litespeed|cache\/litespeed)\//i.test(text)) found.push({ slug: "litespeed-cache", source: "cache_path" });
  if (/\/wp-content\/cache\/autoptimize\//i.test(text)) found.push({ slug: "autoptimize", source: "cache_path" });
  if (/\/wp-content\/uploads-webpc\//i.test(text)) found.push({ slug: "webp-converter-for-media", source: "cache_path" });
  return found;
}

async function collectExtraPublicHtml(base) {
  const pages = [];
  const paths = [
    "/cart/",
    "/checkout/",
    "/my-account/",
    "/shop/",
    "/contact/",
    "/contact-us/",
    "/blog/",
    "/sitemap_index.xml",
    "/sitemap.xml",
  ];
  for (const path of paths) {
    const res = await fetchText(`${base}${path}`, 12000);
    if (res.blocked) break;
    if (res.status === 200 && res.text && res.text.length > 40) pages.push(res.text);
  }
  return pages;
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
  if (!name || /^(plugin name|plugin|wordpress plugin|untitled(?: plugin)?|name|plugin title)$/i.test(name)) return null;
  return name;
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
    version: plugin.source === "readme_stable_tag" && plugin.version ? plugin.version : (plugin.version || cur.version),
    source: plugin.source === "readme_stable_tag" && plugin.version ? plugin.source : (plugin.version && plugin.source ? plugin.source : cur.source),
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
    for (const plugin of fingerprintPlugins(html)) mergePlugin(found, plugin);
    for (const plugin of pluginsFromPublicPaths(html)) mergePlugin(found, plugin);
  }

  const base = contentBase(opts.finalUrl, htmlPages.join("\n"));
  if (!base) return [...found.values()];

  for (const html of await collectExtraPublicHtml(base)) {
    htmlPages.push(html);
    for (const plugin of extractWpAssets(html).plugins) mergePlugin(found, plugin);
    for (const plugin of fingerprintPlugins(html)) mergePlugin(found, plugin);
    for (const plugin of pluginsFromPublicPaths(html)) mergePlugin(found, plugin);
  }

  const restGuesses = [];
  for (const restUrl of [`${base}/wp-json/`, `${base}/?rest_route=/`]) {
    const data = await fetchJson(restUrl);
    if (!data?.namespaces) continue;
    const { mapped, guesses } = pluginsFromNamespaces(data.namespaces);
    for (const plugin of mapped) mergePlugin(found, plugin);
    restGuesses.push(...guesses);
    break;
  }

  try {
    const feed = await fetchText(`${base}/feed/`, 6000);
    if (feed.status === 200 && feed.text) {
      for (const plugin of extractWpAssets(feed.text).plugins) mergePlugin(found, plugin);
      for (const plugin of fingerprintPlugins(feed.text)) mergePlugin(found, plugin);
    }
  } catch {
    /* feed is optional */
  }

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
  for (const slug of restGuesses) add(slug);
  for (const slug of PRIORITY_SLUGS) add(slug);
  for (const slug of PREMIUM_SLUGS) add(slug);
  for (const slug of EXTENDED_SLUGS) add(slug);
  for (const slug of await popularSlugs(300)) add(slug);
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
    if (!found.has(slug)) return;
    const readmeMd = await fetchText(`${base}/wp-content/plugins/${encodeURIComponent(slug)}/readme.md`);
    if (readmeMd.status === 200 && looksReadme(readmeMd.text)) {
      const version = readmeStable(readmeMd.text);
      const name = readmeName(readmeMd.text);
      mergePlugin(found, {
        slug,
        name,
        version,
        source: version ? "readme_stable_tag" : "plugin_files",
        name_source: name ? "readme" : undefined,
      });
      return;
    }
    if (found.get(slug)?.version) return;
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
