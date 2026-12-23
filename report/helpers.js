export const BRANDBEES_LOGO = "https://brandbees.net/wp-content/uploads/2026/02/Blue-Black-BrandBees-1-768x174.png";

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

const SLUG_WORDS = { wp: "WP", seo: "SEO", ai: "AI", smtp: "SMTP", cdn: "CDN", amp: "AMP" };

export function displayPluginName(slug, name) {
  const key = String(slug || "").toLowerCase();
  if (KNOWN_PLUGIN_NAMES[key]) return KNOWN_PLUGIN_NAMES[key];
  const value = String(name || "").replace(/\s+/g, " ").trim();
  if (value && !/^(plugin name|plugin|wordpress plugin|untitled(?: plugin)?|name|plugin title)$/i.test(value) && value.toLowerCase() !== key) {
    return value;
  }
  return key
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => SLUG_WORDS[part] || (part.charAt(0).toUpperCase() + part.slice(1)))
    .join(" ") || key || "Plugin";
}

export function esc(v) {
  return String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Stable anchor id for a crawled page URL (used in schema table + page report). */
export function pageAnchorId(url) {
  try {
    const p = new URL(url).pathname.replace(/\/$/, "") || "home";
    const slug = p.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60);
    return `page-${slug || "home"}`;
  } catch {
    return "page-home";
  }
}

/** Human label for a page path in tables (homepage → "Home"). */
export function pageDisplayPath(url) {
  try {
    const p = new URL(url).pathname.replace(/\/$/, "") || "";
    if (!p) return "Home";
    return p.startsWith("/") ? p : `/${p}`;
  } catch {
    return url;
  }
}

export function scoreColor(n) {
  if (n >= 90) return "#16a34a";
  if (n >= 50) return "#d97706";
  return "#dc2626";
}

export function scoreRing(score, color, size = 80) {
  const s = Math.min(100, Math.max(0, score || 0));
  const circ = 2 * Math.PI * 28;
  const offset = (circ * (1 - s / 100)).toFixed(1);
  const fontSize = size >= 110 ? 16 : 14;
  const stroke = size >= 110 ? 4.5 : 3.5;
  return `<svg class="score-ring" viewBox="0 0 64 64" width="${size}" height="${size}" role="img" aria-label="${s}/100">
    <circle cx="32" cy="32" r="28" fill="none" stroke="#eef2f7" stroke-width="${stroke}"/>
    <circle cx="32" cy="32" r="28" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-opacity="0.82"
      stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${offset}"
      stroke-linecap="round" transform="rotate(-90 32 32)"/>
    <text x="32" y="37" text-anchor="middle" font-size="${fontSize}" font-weight="600" fill="${color}" fill-opacity="0.92" font-family="system-ui,sans-serif">${s}</text>
  </svg>`;
}

export function sevPill(severity) {
  const map = {
    critical: { bg: "#fef2f2", border: "#fca5a5", color: "#b91c1c" },
    high: { bg: "#fff7ed", border: "#fdba74", color: "#c2410c" },
    medium: { bg: "#fefce8", border: "#fde047", color: "#92400e" },
    low: { bg: "#eff6ff", border: "#93c5fd", color: "#1d4ed8" },
  };
  const s = map[severity] || { bg: "#f3f4f6", border: "#d1d5db", color: "#374151" };
  return `<span class="sev-pill" style="color:${s.color};background:${s.bg};border-color:${s.border}">${esc(String(severity || "info").toUpperCase())}</span>`;
}

export function screenshotUrl(pageUrl) {
  try {
    return `https://s.wordpress.com/mshots/v1/${encodeURIComponent(pageUrl)}?w=900`;
  } catch {
    return "";
  }
}

/** Format milliseconds as seconds for display (e.g. 6324 → "6.3 s"). */
export function formatSeconds(ms) {
  if (ms == null || ms === "" || Number.isNaN(Number(ms))) return "—";
  const n = Number(ms);
  if (n < 1000) return `${(n / 1000).toFixed(2)} s`;
  if (n < 10_000) return `${(n / 1000).toFixed(1)} s`;
  return `${Math.round(n / 1000)} s`;
}

/** Replace any "1234ms" / "1234 ms" fragments in user-facing copy with seconds. */
export function humanizeTimings(text) {
  return String(text || "").replace(/(\d+(?:\.\d+)?)\s*ms\b/gi, (_, n) => formatSeconds(Number(n)));
}

/** Fire-and-forget warm-up so mShots has a real image ready when the report opens. */
export function warmScreenshot(pageUrl) {
  const url = screenshotUrl(pageUrl);
  if (!url) return;
  fetch(url, { method: "GET", redirect: "follow" }).catch(() => {});
}

export const ISSUE_KB = {
  "Heavy script usage": {
    why: "Extra scripts slow your site and increase the chance of errors.",
    fix: "We'll audit all 65+ scripts, remove bloat, and defer non-critical JS.",
    cta: "Optimize Site Speed",
    url: "https://brandbees.net/wordpress-services/performance-optimization/",
    accent: "#ea580c",
  },
  "Security headers missing": {
    why: "Missing headers leave your site vulnerable to attacks and data leaks.",
    fix: "We'll configure CSP, HSTS, X-Frame-Options, and Permissions-Policy at server level.",
    cta: "Secure My Website",
    url: "https://brandbees.net/wordpress-services/malware-removal/",
    accent: "#0f766e",
  },
  "Large HTML payload": {
    why: "Large pages take longer to load, increasing visitor bounce rates.",
    fix: "We'll reduce DOM bloat, optimize Elementor output, and strip inline payload.",
    cta: "Optimize Site Speed",
    url: "https://brandbees.net/wordpress-services/performance-optimization/",
    accent: "#ea580c",
  },
  "Noindex pages detected in crawl": {
    why: "Pages with noindex won't appear in Google — you may be hiding valuable content.",
    fix: "We'll audit which pages should be indexed and fix robots meta or canonicals.",
    cta: "Fix SEO Indexing",
    url: "https://brandbees.net/wordpress-services/seo-services/",
    accent: "#1a5fb4",
  },
  "DMARC policy is \"quarantine\" (not enforced)": {
    why: "Spoofed emails using your domain may still reach inboxes.",
    fix: "We'll strengthen DMARC to p=reject and configure reporting.",
    cta: "Secure Email DNS",
    url: "https://brandbees.net/contact-us/",
    accent: "#0f766e",
  },
};
