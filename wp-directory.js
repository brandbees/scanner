// Resolve WordPress plugin and theme *display names* from public WordPress.org
// directory APIs — no API key, no authentication (same data the WP admin uses).
//
// Plugin:  GET https://api.wordpress.org/plugins/info/1.0/{slug}.json
// Theme:   GET https://api.wordpress.org/themes/info/1.2/?action=theme_information&request[slug]={slug}

const PLUGIN_INFO = "https://api.wordpress.org/plugins/info/1.0";
const THEME_INFO = "https://api.wordpress.org/themes/info/1.2/";

/** In-process negative cache so we do not hammer wp.org on unknown slugs. */
const _pluginCache = new Map(); // slug -> { name, resolved }
const _themeCache = new Map();

function decodeWpEntities(s) {
  return String(s || "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number.parseInt(n, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(Number.parseInt(h, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

const KNOWN_PLUGIN_NAMES = {
  "gravityforms": "Gravity Forms",
  "wp-rocket": "WP Rocket",
  "elementor-pro": "Elementor Pro",
  "advanced-custom-fields-pro": "Advanced Custom Fields PRO",
  "hostinger-ai-assistant": "Hostinger AI Assistant",
  "hostinger-easy-onboarding": "Hostinger Hub",
  "hostinger-reach": "Hostinger Reach",
  "hostinger": "Hostinger Tools",
  "woocommerce-subscriptions": "WooCommerce Subscriptions",
  "perfmatters": "Perfmatters",
  "secure-site-monitor": "Secure Site Monitor",
};

const SLUG_WORDS = {
  wp: "WP",
  seo: "SEO",
  ai: "AI",
  smtp: "SMTP",
  cdn: "CDN",
  amp: "AMP",
};

export function usablePluginName(name) {
  const value = String(name || "").replace(/\s+/g, " ").trim();
  if (!value) return null;
  if (/^(plugin name|plugin|wordpress plugin|untitled(?: plugin)?|name|plugin title)$/i.test(value)) return null;
  return value;
}

export function knownPluginName(slug) {
  return KNOWN_PLUGIN_NAMES[String(slug || "").toLowerCase()] || null;
}

function humanizeSlug(slug) {
  return String(slug || "")
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => SLUG_WORDS[part.toLowerCase()] || (part.charAt(0).toUpperCase() + part.slice(1)))
    .join(" ")
    .trim() || slug;
}

async function fetchJson(url, timeoutMs = 4500) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "user-agent": "BrandbeesScanner/1.0 (+https://scanner.brandbees.net) wp-directory",
        accept: "application/json",
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

export async function resolvePluginName(slug) {
  const s = String(slug || "").toLowerCase().trim();
  if (!s) return { slug: s, name: null, resolved: false };
  if (_pluginCache.has(s)) return _pluginCache.get(s);

  const url = `${PLUGIN_INFO}/${encodeURIComponent(s)}.json`;
  const j = await fetchJson(url);
  let name = null;
  let resolved = false;
  if (j && typeof j.name === "string" && j.name.trim()) {
    let raw = decodeWpEntities(j.name.trim());
    const dash = raw.search(/\s[–—-]\s/);
    if (dash > 8) raw = raw.slice(0, dash).trim();
    if (raw.length > 72) raw = `${raw.slice(0, 70)}…`;
    name = raw;
    resolved = true;
  } else {
    name = humanizeSlug(s);
  }
  const out = { slug: s, name, resolved };
  _pluginCache.set(s, out);
  return out;
}

export async function resolveThemeName(slug) {
  const s = String(slug || "").toLowerCase().trim();
  if (!s) return { slug: s, name: null, resolved: false };
  if (_themeCache.has(s)) return _themeCache.get(s);

  const params = new URLSearchParams({
    action: "theme_information",
    "request[slug]": s,
  });
  const j = await fetchJson(`${THEME_INFO}?${params.toString()}`);
  let name = null;
  let resolved = false;
  if (j && typeof j.name === "string" && j.name.trim()) {
    name = decodeWpEntities(j.name.trim());
    resolved = true;
  } else {
    name = humanizeSlug(s);
  }
  const out = { slug: s, name, resolved };
  _themeCache.set(s, out);
  return out;
}

/**
 * Resolve display names for many plugins + one theme with bounded concurrency.
 * @param {{ slug: string, version?: string|null, source?: string }[]} plugins
 * @param {{ slug: string, version?: string|null }|null} theme
 */
export async function resolveWordPressDisplayNames(plugins, theme, concurrency = 5) {
  const pool = [];
  let active = 0;
  const queue = [];

  const run = (fn) => new Promise((resolve, reject) => {
    const exec = () => {
      active++;
      fn()
        .then(resolve, reject)
        .finally(() => {
          active--;
          const next = queue.shift();
          if (next) next();
        });
    };
    if (active < concurrency) exec();
    else queue.push(exec);
  });

  const enrichedPlugins = await Promise.all(
    (plugins || []).map((p) =>
      run(async () => {
        const r = await resolvePluginName(p.slug);
        const known = knownPluginName(r.slug);
        const fallback = usablePluginName(p.name);
        return {
          ...p,
          slug: r.slug,
          name: (r.resolved && usablePluginName(r.name)) || known || fallback || r.name,
          name_source: r.resolved ? "wordpress.org" : known ? "known" : fallback ? (p.name_source || "inventory") : "humanized_slug",
        };
      }),
    ),
  );

  let enrichedTheme = null;
  if (theme && theme.slug) {
    const r = await resolveThemeName(theme.slug);
    enrichedTheme = {
      ...theme,
      slug: r.slug,
      name: r.name,
      name_source: r.resolved ? "wordpress.org" : "humanized_slug",
    };
  }

  return { plugins: enrichedPlugins, theme: enrichedTheme };
}
