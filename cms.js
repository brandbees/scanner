// CMS / WordPress / technology detection (no external API).
//
// Returns:
//   {
//     cms: "wordpress" | "joomla" | ... | null,
//     cms_version: string|null,
//     wordpress: {
//       detected: bool,
//       version: string|null,
//       theme: { slug, name, name_source, version }|null,
//       plugins: [{ slug, name, name_source, version, source }],
//       rest_api_enabled: bool,
//       xmlrpc_enabled: bool,
//     },
//     technologies: [{ name, category, version }],
//   }

import { promises as fs } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { resolveWordPressDisplayNames } from "./wp-directory.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let _knownGoodCache = null;
async function loadKnownGood() {
  if (_knownGoodCache) return _knownGoodCache;
  try {
    const p = path.join(__dirname, "data", "cms-known-good.json");
    const raw = await fs.readFile(p, "utf8");
    _knownGoodCache = JSON.parse(raw);
  } catch {
    _knownGoodCache = { wordpress_core: null, wordpress_plugins: {}, wordpress_themes: {} };
  }
  return _knownGoodCache;
}

function compareVersions(a, b) {
  // Returns -1 if a < b, 0 if equal, +1 if a > b. Tolerant of suffixes.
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

function pushUnique(arr, predicate, value) {
  if (!arr.some(predicate)) arr.push(value);
}

async function tryFetch(url, opts = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeoutMs || 5000);
  try {
    const res = await fetch(url, {
      method: opts.method || "GET",
      redirect: "follow",
      signal: ctrl.signal,
      headers: {
        "user-agent": "BrandbeesScanner/1.0 (+https://scanner.brandbees.net)",
        ...(opts.headers || {}),
      },
    });
    let text = "";
    if (opts.method !== "HEAD") {
      try { text = await res.text(); } catch { text = ""; }
    }
    return { ok: res.ok, status: res.status, headers: res.headers, text };
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function probeIsDefinitive(probe) {
  if (!probe) return false;
  return [200, 401, 403, 404, 405, 410].includes(Number(probe.status));
}

async function probeWithFallback(url, timeoutMs) {
  const head = await tryFetch(url, { method: "HEAD", timeoutMs });
  if (probeIsDefinitive(head)) return head;
  const get = await tryFetch(url, { method: "GET", timeoutMs });
  return get || head;
}

function detectWordPressBasic({ html, $ }) {
  const generator = $('meta[name="generator"]').attr("content") || "";
  const wpHints = [
    /wp-content\//i.test(html),
    /wp-includes\//i.test(html),
    /wp-emoji-release/i.test(html),
    /\/wp-json/i.test(html),
    /wordpress/i.test(generator),
  ].filter(Boolean).length;
  let version = null;
  const genMatch = generator.match(/WordPress\s+([\d.]+)/i);
  if (genMatch) version = genMatch[1];

  // NOTE: Do NOT use ?ver= from wp-includes paths as a fallback — those paths
  // also load jQuery, lodash, and other bundled libraries whose version numbers
  // (e.g. "3.7.1" for jQuery) would be misread as the WordPress version.
  // Version is resolved via RSS feed / readme.html in detectCms() if not found here.

  return { detected: wpHints >= 2 || !!genMatch, version, hints: wpHints };
}

// Returns null for version strings that are clearly NOT real plugin versions:
// - Pure Unix timestamps (10-digit numbers ≥ 1000000000) used for cache-busting
// - Very long numbers (>10 digits) — also timestamp variants
// - Empty / whitespace strings
function sanitiseVer(ver) {
  if (!ver) return null;
  const s = String(ver).trim();
  if (!s) return null;
  // Reject pure-numeric strings that look like Unix timestamps (≥ 9 digits)
  if (/^\d{9,}$/.test(s)) return null;
  return s;
}

function extractWpAssets(html) {
  // Find all /wp-content/plugins/<slug>/... and /wp-content/themes/<slug>/...
  const pluginRe = /\/wp-content\/plugins\/([a-z0-9][a-z0-9_\-]*)\/[^"'?\s>]*(?:\?ver=([\w.\-]+))?/gi;
  const themeRe  = /\/wp-content\/themes\/([a-z0-9][a-z0-9_\-]*)\/[^"'?\s>]*(?:\?ver=([\w.\-]+))?/gi;
  const plugins = new Map();
  for (const m of html.matchAll(pluginRe)) {
    const slug = m[1].toLowerCase();
    const ver = sanitiseVer(m[2]);
    const cur = plugins.get(slug);
    if (!cur) { plugins.set(slug, { slug, version: ver, source: "asset_url" }); continue; }
    if (!cur.version && ver) cur.version = ver;
    else if (cur.version && ver && compareVersions(ver, cur.version) > 0) cur.version = ver;
  }
  const themes = new Map();
  for (const m of html.matchAll(themeRe)) {
    const slug = m[1].toLowerCase();
    const ver = sanitiseVer(m[2]);
    const cur = themes.get(slug);
    if (!cur) { themes.set(slug, { slug, version: ver }); continue; }
    if (!cur.version && ver) cur.version = ver;
  }
  return { plugins: [...plugins.values()], themes: [...themes.values()] };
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

function detectOtherCms({ html, $, headers }) {
  const generator = ($('meta[name="generator"]').attr("content") || "").toLowerCase();
  const xPoweredBy = String(headers.get("x-powered-by") || "").toLowerCase();

  if (/joomla/.test(generator) || /\/templates\/[a-z0-9_\-]+\/css\//i.test(html) || /Joomla\.JText/i.test(html)) {
    const m = generator.match(/joomla!?\s*([\d.]+)/);
    return { cms: "joomla", version: m ? m[1] : null };
  }
  if (/drupal/i.test(generator) || /sites\/(default|all)\/(modules|themes)\//i.test(html) || /Drupal\.settings/i.test(html)) {
    const m = generator.match(/drupal\s*([\d.]+)/);
    return { cms: "drupal", version: m ? m[1] : null };
  }
  if (/cdn\.shopify\.com/i.test(html) || /Shopify\.shop/i.test(html) || /\bShopify\b/.test(generator)) {
    return { cms: "shopify", version: null };
  }
  if (
    /static\.parastorage\.com/i.test(html) ||
    /wix\.com/i.test(generator) ||
    /<meta[^>]+wix-protocol/i.test(html) ||
    /X-Wix-Published-Version/i.test([...headers.entries()].map(([k]) => k).join(" ")) ||
    /\bwixsite\.com\b/i.test(html) ||
    /"X-Wix-Meta-Site-Id"/i.test(html)
  ) {
    return { cms: "wix", version: null };
  }
  if (/static1\.squarespace\.com/i.test(html) || /Static\.SQUARESPACE_CONTEXT/i.test(html) || /squarespace/i.test(generator)) {
    return { cms: "squarespace", version: null };
  }
  if (/data-wf-page=/i.test(html) || /assets-global\.website-files\.com/i.test(html) || /webflow/i.test(generator)) {
    return { cms: "webflow", version: null };
  }
  if (/Mage\.Cookies/i.test(html) || /static\/version\d+\/frontend\//i.test(html) || /magento/i.test(xPoweredBy)) {
    return { cms: "magento", version: null };
  }
  if (/ghost/i.test(generator) || /\/ghost\/api\//i.test(html)) {
    const m = generator.match(/ghost\s*([\d.]+)/);
    return { cms: "ghost", version: m ? m[1] : null };
  }
  if (/duda/i.test(generator) || /irp\.cdn-website\.com/i.test(html)) {
    return { cms: "duda", version: null };
  }
  return { cms: null, version: null };
}

/**
 * Detect front-end technologies from HTML + response headers.
 *
 * @param {object}  opts
 * @param {string}  opts.html          Raw HTML
 * @param {object}  opts.$             Cheerio instance
 * @param {Headers} opts.headers       HTTP response headers
 * @param {boolean} [opts.isWordPress] True only when WordPress was positively confirmed.
 *                                     WordPress-specific tools (Elementor, Divi, WooCommerce, …)
 *                                     are NOT reported unless this is set, preventing false
 *                                     positives on Wix/Squarespace/Webflow/custom sites whose
 *                                     HTML may incidentally contain these keywords.
 * @param {string}  [opts.detectedCms] Slug of the primary CMS already identified.
 */
function detectTechnologies({ html, $, headers, isWordPress = false, detectedCms = null }) {
  const tech = [];
  const server      = String(headers.get("server") || "");
  const xPoweredBy  = String(headers.get("x-powered-by") || "");
  const cfRay       = headers.get("cf-ray");

  // ── Infrastructure ───────────────────────────────────────────────
  if (cfRay || /cloudflare/i.test(server)) {
    pushUnique(tech, (t) => t.name === "Cloudflare", { name: "Cloudflare", category: "CDN / Security", version: null });
  }
  if (/nginx(\/[\d.]+)?/i.test(server)) {
    const m = server.match(/nginx\/([\d.]+)/i);
    pushUnique(tech, (t) => t.name === "nginx", { name: "nginx", category: "Web server", version: m ? m[1] : null });
  } else if (/apache/i.test(server)) {
    const m = server.match(/apache\/([\d.]+)/i);
    pushUnique(tech, (t) => t.name === "Apache", { name: "Apache", category: "Web server", version: m ? m[1] : null });
  } else if (/litespeed/i.test(server)) {
    pushUnique(tech, (t) => t.name === "LiteSpeed", { name: "LiteSpeed", category: "Web server", version: null });
  } else if (/iis/i.test(server)) {
    pushUnique(tech, (t) => t.name === "Microsoft IIS", { name: "Microsoft IIS", category: "Web server", version: null });
  }
  if (/php/i.test(xPoweredBy)) {
    const m = xPoweredBy.match(/php\/([\d.]+)/i);
    pushUnique(tech, (t) => t.name === "PHP", { name: "PHP", category: "Programming language", version: m ? m[1] : null });
  }

  // ── JS libraries / frameworks (generic — not CMS-specific) ───────
  // jQuery: require an actual .js file reference, not just the word "jquery"
  const jq = html.match(/jquery(?:[.-][\d.]+)?(?:\.min)?\.js(?:[^a-z]|$)/i);
  if (jq) {
    const ver = html.match(/jquery[.-]([\d.]+)(?:\.min)?\.js/i);
    pushUnique(tech, (t) => t.name === "jQuery", { name: "jQuery", category: "JavaScript library", version: ver ? ver[1] : null });
  }
  if (/_next\/static\//i.test(html) || /__NEXT_DATA__/.test(html)) {
    pushUnique(tech, (t) => t.name === "Next.js", { name: "Next.js", category: "JS framework", version: null });
  }
  // React: use concrete fingerprints, not the word "react" alone (Wix uses React internally)
  if (/__REACT_DEVTOOLS_GLOBAL_HOOK__|data-reactroot|react\.production\.min\.js|react-dom\.production/i.test(html)) {
    pushUnique(tech, (t) => t.name === "React", { name: "React", category: "JS framework", version: null });
  }
  if (/__nuxt/i.test(html) || /nuxt-link/i.test(html)) {
    pushUnique(tech, (t) => t.name === "Nuxt.js", { name: "Nuxt.js", category: "JS framework", version: null });
  }
  if (/\bvue(?:\.runtime)?(?:\.global)?(?:\.min)?\.js/i.test(html) || /data-v-app|__vue_app__/i.test(html)) {
    pushUnique(tech, (t) => t.name === "Vue.js", { name: "Vue.js", category: "JS framework", version: null });
  }
  if (/\bbootstrap[.-]?([\d.]+)?(?:\.min)?\.css/i.test(html)) {
    const m = html.match(/bootstrap[.-]?([\d.]+)(?:\.min)?\.css/i);
    pushUnique(tech, (t) => t.name === "Bootstrap", { name: "Bootstrap", category: "UI framework", version: m ? m[1] : null });
  }
  if (/tailwindcss/i.test(html)) {
    pushUnique(tech, (t) => t.name === "Tailwind CSS", { name: "Tailwind CSS", category: "CSS framework", version: null });
  }
  if (/google-tag-manager|googletagmanager\.com\/gtm\.js/i.test(html)) {
    pushUnique(tech, (t) => t.name === "Google Tag Manager", { name: "Google Tag Manager", category: "Analytics", version: null });
  }

  // ── WordPress-only tools — ONLY report when WordPress is confirmed ─
  // This prevents false positives on Wix, Squarespace, Webflow, etc.
  // whose HTML may incidentally contain words like "elementor" or "divi"
  // in page content, class names, or unrelated JS variables.
  if (isWordPress) {
    // Elementor: require plugin path or distinctive CSS class prefix
    if (
      /\/plugins\/elementor\//i.test(html) ||
      /class="[^"]*\belementor-(?:section|widget|column|container|kit|page)\b/i.test(html) ||
      /elementor-app-init/i.test(html)
    ) {
      pushUnique(tech, (t) => t.name === "Elementor", { name: "Elementor", category: "WordPress page builder", version: null });
    }
    // WPBakery: distinctive class/function names
    if (/wpb_wrapper|js_composer|vc_row_inner|wpb_column/i.test(html)) {
      pushUnique(tech, (t) => t.name === "WPBakery", { name: "WPBakery Page Builder", category: "WordPress page builder", version: null });
    }
    // Divi: require et_pb_ class prefix (unique to Divi) or theme/plugin path
    // Do NOT match on the plain word "divi" — it appears in common words like "individual"
    if (
      /\bet_pb_[a-z]/i.test(html) ||
      /\/themes\/Divi\//i.test(html) ||
      /\/plugins\/divi-/i.test(html) ||
      /et_theme_builder/i.test(html)
    ) {
      pushUnique(tech, (t) => t.name === "Divi", { name: "Divi", category: "WordPress page builder", version: null });
    }
    // Beaver Builder
    if (/fl-builder|fl-node-|\/plugins\/beaver-builder\//i.test(html)) {
      pushUnique(tech, (t) => t.name === "Beaver Builder", { name: "Beaver Builder", category: "WordPress page builder", version: null });
    }
    // Bricks Builder
    if (/brxe-|bricks-element|\/plugins\/bricks\//i.test(html)) {
      pushUnique(tech, (t) => t.name === "Bricks Builder", { name: "Bricks Builder", category: "WordPress page builder", version: null });
    }
    // WooCommerce: require plugin path or distinctive variable, not just the word
    if (/\/plugins\/woocommerce\//i.test(html) || /woocommerce_params|wc-cart-fragments/i.test(html)) {
      pushUnique(tech, (t) => t.name === "WooCommerce", { name: "WooCommerce", category: "eCommerce", version: null });
    }
    // Yoast SEO: plugin path, JS vars, or the public HTML comment Yoast injects
    if (/\/plugins\/wordpress-seo\//i.test(html) || /yoast_wpseo|wpseo_frontend|YoastSEO|Yoast SEO plugin/i.test(html)) {
      const yoastVer = (html.match(/Yoast SEO plugin v([\d.]+)/i) || [])[1] || null;
      pushUnique(tech, (t) => t.name === "Yoast SEO", { name: "Yoast SEO", category: "SEO plugin", version: yoastVer });
    }
    if (/window\.adthrive|adthrive\.com|["']implementation["']\s*:\s*["']raptive["']/i.test(html)) {
      pushUnique(tech, (t) => t.name === "Raptive", { name: "Raptive (AdThrive)", category: "Advertising", version: null });
    }
    // Rank Math
    if (/\/plugins\/seo-by-rank-math\//i.test(html) || /rankMath|rank-math-schema/i.test(html)) {
      pushUnique(tech, (t) => t.name === "Rank Math SEO", { name: "Rank Math SEO", category: "SEO plugin", version: null });
    }
    // ACF
    if (/\/plugins\/advanced-custom-fields\//i.test(html) || /acf-field-group|acf_form/i.test(html)) {
      pushUnique(tech, (t) => t.name === "ACF", { name: "Advanced Custom Fields", category: "WordPress plugin", version: null });
    }
  }

  // ── eCommerce (non-WP) ────────────────────────────────────────────
  if (detectedCms === "shopify" || /cdn\.shopify\.com|Shopify\.theme/i.test(html)) {
    pushUnique(tech, (t) => t.name === "Shopify", { name: "Shopify", category: "eCommerce platform", version: null });
  }

  return tech;
}

/**
 * Run CMS / technology detection.
 * @param {object} args
 * @param {string} args.html        Raw HTML body of the page.
 * @param {object} args.$           Cheerio root for the same HTML.
 * @param {Headers} args.headers    Response headers from the initial fetch.
 * @param {string} args.finalUrl    Final URL after redirects.
 * @returns {Promise<object>}
 */
export async function detectCms({ html, $, headers, finalUrl }) {
  const result = {
    cms: null,
    cms_version: null,
    wordpress: {
      detected: false,
      version: null,
      theme: null,
      plugins: [],
      rest_api_enabled: "unknown",
      xmlrpc_enabled: "unknown",
    },
    technologies: [],
    findings: [],   // soft findings to merge into the issue list
  };

  const wpBasic = detectWordPressBasic({ html, $ });
  if (wpBasic.detected) {
    result.cms = "wordpress";
    result.cms_version = wpBasic.version;
    result.wordpress.detected = true;
    result.wordpress.version = wpBasic.version;

    const { plugins, themes } = extractWpAssets(html);
    const sortedPlugins = plugins.sort((a, b) => a.slug.localeCompare(b.slug));
    const rawTheme = themes.length ? themes[0] : null;
    const { plugins: namedPlugins, theme: namedTheme } = await resolveWordPressDisplayNames(sortedPlugins, rawTheme, 5);
    result.wordpress.plugins = namedPlugins;
    if (namedTheme) result.wordpress.theme = namedTheme;
    if (/Yoast SEO plugin/i.test(html) && !result.wordpress.plugins.some((p) => p.slug === "wordpress-seo")) {
      const yoastVer = (html.match(/Yoast SEO plugin v([\d.]+)/i) || [])[1] || null;
      result.wordpress.plugins.push({
        slug: "wordpress-seo",
        version: yoastVer,
        source: "html_comment",
        name: "Yoast SEO",
        name_source: "html_comment",
      });
    }

    // Confirm version & probe REST/XMLRPC. Capped to keep scans snappy.
    let parsed = null;
    try { parsed = new URL(finalUrl); } catch { /* noop */ }
    if (parsed) {
      const installBases = inferWordPressBases({ html, finalUrl }).slice(0, 3);
      const primaryBase = installBases[0] || `${parsed.protocol}//${parsed.host}`;
      const needsVersion = !result.wordpress.version;
      const probeSets = await Promise.all(installBases.map(async (base) => {
        const [rss, readme, restRoot, xmlrpc] = await Promise.all([
        // RSS feed: most reliable remote WP version source — <generator>https://wordpress.org/?v=X.X.X</generator>
        needsVersion ? tryFetch(`${base}/?feed=rss2`, { timeoutMs: 5000 }) : null,
        // readme.html: only useful if not blocked (many security-conscious sites block it)
        needsVersion ? tryFetch(`${base}/readme.html`, { timeoutMs: 4000 }) : null,
        probeWithFallback(`${base}/wp-json/`, 4000),
        probeWithFallback(`${base}/xmlrpc.php`, 4000),
        ]);
        return { base, rss, readme, restRoot, xmlrpc };
      }));

      // RSS generator tag: <generator>https://wordpress.org/?v=6.5.5</generator>
      for (const probe of probeSets) {
        if (!result.wordpress.version && probe.rss && probe.rss.ok) {
          const m = probe.rss.text.match(/<generator>[^<]*wordpress\.org[^<]*[?&]v=([\d.]+)/i);
          if (m) {
            result.wordpress.version = m[1];
            result.cms_version = m[1];
          }
        }
      }
      // readme.html fallback: only trust if it's a plausible short document (not a 404 HTML page)
      for (const probe of probeSets) {
        if (!result.wordpress.version && probe.readme && probe.readme.ok && probe.readme.text.length < 30000) {
          const m = probe.readme.text.match(/Version\s+([\d.]+)/i);
          if (m && /^\d+\.\d/.test(m[1])) {
            result.wordpress.version = m[1];
            result.cms_version = m[1];
          }
        }
      }
      const restProbes = probeSets.map((p) => p.restRoot).filter(Boolean);
      if (restProbes.some((r) => r.status === 200 || r.headers.get("x-wp-total") !== null)) {
        result.wordpress.rest_api_enabled = true;
      } else if (restProbes.length && restProbes.every((r) => r.status === 404 || r.status === 410)) {
        result.wordpress.rest_api_enabled = false;
      } else {
        result.wordpress.rest_api_enabled = "unknown";
      }
      const xmlrpcProbe = probeSets.find((p) => p.xmlrpc && (p.xmlrpc.status === 200 || p.xmlrpc.status === 405));
      const xmlrpc = xmlrpcProbe ? xmlrpcProbe.xmlrpc : null;
      if (xmlrpc && (xmlrpc.status === 200 || xmlrpc.status === 405)) {
        result.wordpress.xmlrpc_enabled = true;
        result.findings.push({
          category: "security",
          severity: "medium",
          title: "WordPress XML-RPC endpoint exposed",
          evidence: `xmlrpc.php is reachable at ${(xmlrpcProbe && xmlrpcProbe.base) || primaryBase}/xmlrpc.php (HTTP ${xmlrpc.status}). XML-RPC is a common brute-force and amplification target.`,
          recommendation: "Disable XML-RPC if you do not need it (block via firewall, .htaccess, or a security plugin).",
        });
      } else {
        const xmlrpcProbes = probeSets.map((p) => p.xmlrpc).filter(Boolean);
        if (xmlrpcProbes.length && xmlrpcProbes.every((r) => r.status === 404 || r.status === 410)) {
          result.wordpress.xmlrpc_enabled = false;
        } else {
          result.wordpress.xmlrpc_enabled = "unknown";
        }
      }
    }

    // Outdated-version checks against bundled known-good versions.
    const known = await loadKnownGood();
    if (result.wordpress.version && known.wordpress_core && compareVersions(result.wordpress.version, known.wordpress_core) < 0) {
      result.findings.push({
        category: "security",
        severity: "medium",
        title: "WordPress core appears outdated",
        evidence: `Detected version ${result.wordpress.version}; latest known stable in our database is ${known.wordpress_core}.`,
        recommendation: "Update WordPress core to the latest stable release after a full backup.",
      });
    }
    for (const plugin of result.wordpress.plugins) {
      const knownVer = known.wordpress_plugins ? known.wordpress_plugins[plugin.slug] : null;
      if (knownVer && plugin.version && compareVersions(plugin.version, knownVer) < 0) {
        const label = plugin.name || plugin.slug;
        result.findings.push({
          category: "security",
          severity: "medium",
          title: `Outdated WordPress plugin: ${label}`,
          evidence: `${label} (${plugin.slug}) — detected version ${plugin.version}; latest known stable in our database is ${knownVer}.`,
          recommendation: `Update ${label} to the latest version after backing up the site.`,
        });
      }
    }
  } else {
    const other = detectOtherCms({ html, $, headers });
    if (other.cms) {
      result.cms = other.cms;
      result.cms_version = other.version;
    }
  }

  result.technologies = detectTechnologies({
    html, $, headers,
    isWordPress: result.wordpress.detected,
    detectedCms: result.cms,
  });
  return result;
}
