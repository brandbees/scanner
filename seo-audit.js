/**
 * On-page SEO audit from the page HTML + response headers (single URL).
 * Covers meta tags, headings, links, images, structured data hints, and
 * social preview tags — the same kind of signals many basic SEO checkers use.
 *
 * Optional future upgrade (heavier): Lighthouse in headless Chromium for
 * Core Web Vitals — larger image and slower scans; not enabled here.
 */

function emptyAltNote(empty, emptyLinked) {
  if (emptyLinked > 0) return "All images have alt attributes.";
  if (empty > 0) return `All images have alt attributes (${empty} use decorative alt="").`;
  return "All images have alt attributes.";
}

function statusRank(s) {
  if (s === "fail") return 0;
  if (s === "warn") return 1;
  return 2;
}

function stripTags(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function visibleWordCount($, html) {
  try {
    const clone = $("body").clone();
    clone.find("script, style, noscript").remove();
    return countWords(clone.text());
  } catch {
    return countWords(stripTags(html));
  }
}

function countWords(text) {
  const t = String(text || "").trim();
  if (!t) return 0;
  return t.split(/\s+/).filter(Boolean).length;
}

/**
 * @param {object} opts
 * @param {string} opts.html
 * @param {import("cheerio").CheerioAPI} opts.$
 * @param {Headers} opts.headers
 * @param {string} opts.finalUrl
 * @param {string|null} opts.title
 * @param {string|null} opts.metaDescription
 * @param {boolean} opts.hasH1
 * @param {number} opts.h1Count
 * @param {number} opts.imagesWithoutAlt
 * @param {number} [opts.imagesEmptyAlt]
 * @param {number} [opts.imagesEmptyAltLinked]
 * @param {number} opts.scriptCount
 * @param {boolean} opts.hasRobots
 * @param {boolean} opts.hasSitemap
 * @param {object} [opts.robotsTxt]
 */
export function runSeoAudit(opts) {
  const {
    html,
    $,
    headers,
    finalUrl,
    title,
    metaDescription,
    hasH1,
    h1Count,
    imagesWithoutAlt,
    imagesEmptyAlt = 0,
    imagesEmptyAltLinked = 0,
    scriptCount,
    hasRobots,
    hasSitemap,
    robotsTxt = null,
  } = opts;

  const checks = [];
  const extraIssues = [];

  const push = (group, id, label, status, detail, fix) => {
    checks.push({ group, id, label, status, detail, fix: fix || null });
  };

  let host = "";
  try {
    host = new URL(finalUrl).hostname;
  } catch { /* noop */ }

  const titleLen = (title || "").trim().length;
  const descLen = (metaDescription || "").trim().length;

  // ── Document & meta ─────────────────────────────────────────────────────
  if (!title || !titleLen) {
    push("document", "title", "Page title (<title>)", "fail", "Missing or empty title tag.", "Add a unique, descriptive title (roughly 30–60 characters).");
  } else if (titleLen < 25) {
    push("document", "title_len", "Title length", "warn", `Title is only ${titleLen} characters — may be too short for competitive SERPs.`, "Expand the title with a clear benefit or primary keyword (aim for ~30–60 characters).");
  } else if (titleLen > 65) {
    push("document", "title_len", "Title length", "warn", `Title is ${titleLen} characters — Google may truncate in search results.`, "Shorten to ~60 characters while keeping the primary keyword near the start.");
  } else {
    push("document", "title_len", "Title length", "pass", `Title is ${titleLen} characters — a healthy length.`, null);
  }

  if (!metaDescription || !descLen) {
    push("document", "meta_desc", "Meta description", "fail", "Missing or empty meta description.", "Add a compelling meta description (~140–160 characters) aligned with search intent.");
  } else if (descLen < 100) {
    push("document", "meta_desc", "Meta description length", "warn", `Description is ${descLen} characters — a bit short for rich snippets.`, "Aim for ~140–160 characters with a clear value proposition.");
  } else if (descLen > 170) {
    push("document", "meta_desc", "Meta description length", "warn", `Description is ${descLen} characters — likely truncated in SERPs.`, "Trim to ~155 characters.");
  } else {
    push("document", "meta_desc", "Meta description length", "pass", `Description is ${descLen} characters.`, null);
  }

  const viewport = $('meta[name="viewport"]').attr("content") || "";
  if (!viewport.trim()) {
    push("document", "viewport", "Mobile viewport meta", "fail", "No <meta name=\"viewport\"> — mobile usability and mobile-first indexing suffer.", "Add: <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">");
    extraIssues.push({
      category: "seo",
      severity: "high",
      title: "Missing viewport meta tag",
      evidence: "No viewport meta tag detected on the scanned page.",
      recommendation: "Add a responsive viewport meta tag so mobile browsers scale the layout correctly (critical for mobile SEO).",
    });
  } else {
    push("document", "viewport", "Mobile viewport meta", "pass", "Viewport meta is present.", null);
  }

  const lang = $("html").attr("lang") || "";
  if (!lang.trim()) {
    push("document", "html_lang", "HTML lang attribute", "warn", "Missing <html lang=\"...\"> — helps accessibility and language targeting.", "Set lang to your primary audience language (e.g. en-US).");
  } else {
    push("document", "html_lang", "HTML lang attribute", "pass", `lang="${lang.trim()}"`, null);
  }

  const charsetMeta = $('meta[charset]').attr("charset") || $('meta[http-equiv="Content-Type"]').attr("content") || "";
  const ct = String(headers.get("content-type") || "").toLowerCase();
  if (!charsetMeta && !ct.includes("utf-8")) {
    push("document", "charset", "Character encoding", "warn", "Could not confirm UTF-8 from meta or Content-Type.", "Serve pages as UTF-8 and declare charset explicitly.");
  } else {
    push("document", "charset", "Character encoding", "pass", "UTF-8 appears declared.", null);
  }

  const canonical = $('link[rel="canonical"]').attr("href") || "";
  if (!canonical.trim()) {
    push("document", "canonical", "Canonical URL", "warn", "No <link rel=\"canonical\"> — duplicate URL variants may dilute rankings.", "Add a canonical link pointing to the preferred URL for this content.");
    extraIssues.push({
      category: "seo",
      severity: "medium",
      title: "Canonical link missing",
      evidence: "No rel=canonical link was found in the document head.",
      recommendation: "Add a canonical tag to consolidate signals when the same content is reachable via multiple URLs.",
    });
  } else {
    push("document", "canonical", "Canonical URL", "pass", `Canonical: ${canonical.trim()}`, null);
  }

  const robotsMeta = ($('meta[name="robots"]').attr("content") || "").toLowerCase();
  if (/\bnoindex\b/.test(robotsMeta)) {
    push("document", "robots_meta", "Robots meta (noindex)", "warn", `meta robots contains "noindex": ${robotsMeta}`, "If this page should rank, remove noindex. If intentional (staging, thank-you page), ignore.");
  } else {
    push("document", "robots_meta", "Robots meta (noindex)", "pass", robotsMeta ? `meta robots: ${robotsMeta}` : "No blocking robots meta detected.", null);
  }

  // ── Open Graph & Twitter (social / SERP enrichment) ───────────────────────
  const ogTitle = $('meta[property="og:title"]').attr("content") || "";
  const ogDesc = $('meta[property="og:description"]').attr("content") || "";
  const ogImage = $('meta[property="og:image"]').attr("content") || "";
  const ogUrl = $('meta[property="og:url"]').attr("content") || "";
  if (!ogTitle) push("social", "og_title", "Open Graph: og:title", "warn", "Missing og:title — link previews on social platforms may be weak.", "Add og:title matching or refining your page title.");
  else push("social", "og_title", "Open Graph: og:title", "pass", "og:title is set.", null);
  if (!ogDesc) push("social", "og_desc", "Open Graph: og:description", "warn", "Missing og:description.", "Add og:description (can mirror meta description).");
  else push("social", "og_desc", "Open Graph: og:description", "pass", "og:description is set.", null);
  if (!ogImage) push("social", "og_image", "Open Graph: og:image", "warn", "Missing og:image — shares may show no preview image.", "Add a 1200×630 (approx.) og:image URL.");
  else push("social", "og_image", "Open Graph: og:image", "pass", "og:image is set.", null);
  if (!ogUrl) push("social", "og_url", "Open Graph: og:url", "warn", "Missing og:url — some platforms prefer an explicit canonical URL.", "Set og:url to the canonical page URL.");
  else push("social", "og_url", "Open Graph: og:url", "pass", "og:url is set.", null);

  const twCard = $('meta[name="twitter:card"]').attr("content") || "";
  if (!twCard) push("social", "twitter_card", "Twitter Card", "warn", "No twitter:card meta — Twitter/X may use a generic preview.", "Add twitter:card (e.g. summary_large_image) and matching tags.");
  else push("social", "twitter_card", "Twitter Card", "pass", `twitter:card=${twCard}`, null);

  // ── Structured data ───────────────────────────────────────────────────────
  const ldJsonScripts = $("script[type=\"application/ld+json\"]").toArray();
  let ldParseFailures = 0;
  if (ldJsonScripts.length === 0) {
    push("structured", "json_ld", "JSON-LD structured data", "warn", "No application/ld+json blocks found — you may miss rich-result eligibility.", "Add valid JSON-LD for Organization, WebSite, Article, Product, etc. as appropriate.");
  } else {
    let types = [];
    for (const el of ldJsonScripts.slice(0, 5)) {
      const raw = $(el).html() || "";
      try {
        const j = JSON.parse(raw.trim());
        const collect = (node) => {
          if (!node) return;
          if (Array.isArray(node)) return node.forEach(collect);
          if (typeof node !== "object") return;
          if (node["@graph"]) collect(node["@graph"]);
          if (node["@type"]) {
            const t = node["@type"];
            types = types.concat(Array.isArray(t) ? t : [t]);
          }
        };
        collect(j);
      } catch {
        ldParseFailures++;
      }
    }
    types = [...new Set(types)].slice(0, 8);
    if (ldParseFailures > 0) {
      push("structured", "json_ld", "JSON-LD structured data", "warn", `${ldJsonScripts.length} JSON-LD block(s) found, but ${ldParseFailures} failed to parse.`, "Validate JSON-LD syntax to improve rich result eligibility.");
    } else {
      push("structured", "json_ld", "JSON-LD structured data", "pass", `${ldJsonScripts.length} JSON-LD block(s)${types.length ? ` (@type: ${types.join(", ")})` : ""}.`, null);
    }
  }

  // ── Headings ──────────────────────────────────────────────────────────────
  if (!hasH1) {
    push("headings", "h1", "Primary H1 heading", "fail", "No H1 detected.", "Use exactly one descriptive H1 aligned with the page topic.");
  } else if (h1Count > 1) {
    push("headings", "h1", "Primary H1 heading", "warn", `${h1Count} H1 elements — search engines prefer a single primary heading.`, "Keep one H1; demote others to H2.");
  } else {
    push("headings", "h1", "Primary H1 heading", "pass", "Exactly one H1.", null);
  }

  const headingOrder = $("h1,h2,h3,h4,h5,h6").toArray().map((el) => {
    const tag = (el.tagName || "").toLowerCase();
    const level = Number(tag.replace("h", "")) || 0;
    const txt = $(el).text().replace(/\s+/g, " ").trim().slice(0, 80);
    return { level, text: txt };
  }).filter((h) => h.level >= 1 && h.level <= 6);
  let skipWarn = false;
  for (let i = 1; i < headingOrder.length; i++) {
    if (headingOrder[i].level - headingOrder[i - 1].level > 1) {
      skipWarn = true;
      break;
    }
  }
  if (headingOrder.length && skipWarn) {
    push("headings", "hierarchy", "Heading hierarchy", "warn", "Heading levels may skip (e.g. H2 → H4) — can confuse outline and accessibility.", "Use a logical H1 → H2 → H3 cascade without skipping levels.");
  } else if (headingOrder.length) {
    push("headings", "hierarchy", "Heading hierarchy", "pass", `${headingOrder.length} heading(s) in document order look reasonable.`, null);
  } else {
    push("headings", "hierarchy", "Heading hierarchy", "warn", "No H2–H6 headings detected — long-form content usually needs subheadings.", "Add H2/H3 sections for scannability and featured snippets.");
  }

  if (/\bnoindex\b/.test(robotsMeta) && /\bindex\b/.test(robotsMeta)) {
    push("document", "robots_conflict", "Robots meta consistency", "warn", `Conflicting robots directives detected: ${robotsMeta}`, "Use a single clear indexability directive (index OR noindex).");
  }

  // ── Images ────────────────────────────────────────────────────────────────
  const imgTotal = $("img").length;
  if (imgTotal > 0) {
    const ratio = imagesWithoutAlt / imgTotal;
    if (imagesWithoutAlt === 0) {
      push("images", "alt", "Image alt text", "pass", emptyAltNote(imagesEmptyAlt, imagesEmptyAltLinked), null);
    } else if (ratio > 0.25) {
      push("images", "alt", "Image alt text", "fail", `${imagesWithoutAlt} of ${imgTotal} images have no alt attribute (${Math.round(ratio * 100)}%).`, "Add an alt attribute to every image. Use alt=\"\" only for decorative images.");
    } else {
      push("images", "alt", "Image alt text", "warn", `${imagesWithoutAlt} of ${imgTotal} images have no alt attribute.`, "Fill in missing alt attributes.");
    }
    if (imagesEmptyAltLinked > 0) {
      push("images", "alt_linked", "Linked images with empty alt", "fail", `${imagesEmptyAltLinked} image(s) use alt="" inside a link or button with no accessible name.`, "Give linked images descriptive alt text, or add visible/aria text to the link.");
    }
  } else {
    push("images", "alt", "Image alt text", "pass", "No <img> elements on this page.", null);
  }

  // ── Links ─────────────────────────────────────────────────────────────────
  const origin = (() => {
    try {
      return new URL(finalUrl).origin;
    } catch {
      return "";
    }
  })();
  let internal = 0;
  let external = 0;
  $("a[href]").each((_, el) => {
    const href = ($(el).attr("href") || "").trim();
    if (!href || href.startsWith("#") || href.toLowerCase().startsWith("javascript:")) return;
    try {
      const u = new URL(href, finalUrl);
      if (u.origin === origin) internal++;
      else if (/^https?:/i.test(href)) external++;
    } catch { /* noop */ }
  });
  if (internal + external > 0) {
    push("links", "internal_external", "Internal vs outbound links", "pass", `${internal} same-site / ${external} external http(s) links (approximate, homepage only).`, null);
  }

  // ── Content depth (very rough) ───────────────────────────────────────────
  const words = visibleWordCount($, html);
  const bodyText = (() => {
    try {
      const clone = $("body").clone();
      clone.find("script, style, noscript").remove();
      return clone.text();
    } catch {
      return stripTags($("body").html() || html);
    }
  })();
  if (words >= 300) {
    push("content", "word_count", "Visible text depth", "pass", `~${words} words of visible text (rough estimate).`, null);
  } else if (words >= 150) {
    push("content", "word_count", "Visible text depth", "warn", `~${words} words — service pages often need 300+ words to compete in search.`, "Expand with FAQs, trust signals, and clear service descriptions.");
  } else if (words > 0) {
    push("content", "word_count", "Visible text depth", "warn", `Only ~${words} words of visible text — thin content may struggle to rank for competitive queries.`, "Add substantive copy, FAQs, or structured sections where appropriate.");
  } else {
    push("content", "word_count", "Visible text depth", "warn", "Very little extractable text — may be JS-rendered or empty shell.", "Ensure critical content exists in the initial HTML for crawlers.");
  }

  const stopWords = new Set(["the", "and", "for", "with", "your", "from", "this", "that", "are", "was", "our", "you", "all", "has", "have", "not", "but", "can", "will", "its", "about"]);
  const tokens = bodyText.toLowerCase().split(/\s+/).filter((w) => w.length > 3 && !stopWords.has(w));
  const freq = new Map();
  for (const t of tokens) freq.set(t, (freq.get(t) || 0) + 1);
  const dense = [...freq.entries()]
    .map(([keyword, count]) => ({ keyword, density: tokens.length ? (count / tokens.length) * 100 : 0 }))
    .filter((x) => x.density > 2.5)
    .slice(0, 3);
  if (dense.length) {
    push("content", "keyword_density", "Keyword density", "warn",
      `High repetition: ${dense.map((d) => `"${d.keyword}" (${d.density.toFixed(1)}%)`).join(", ")}.`,
      "Vary phrasing naturally — over-optimization can hurt readability and rankings.");
  }

  if (internal + external > 0 && internal < 10) {
    push("links", "internal_count", "Internal linking depth", "warn",
      `Only ~${internal} internal links on the homepage — thin site structure limits SEO flow.`,
      "Add navigation and contextual links to key service pages.");
  }

  const nonWebpImg = $("img[src]").toArray().find((el) => {
    const src = ($(el).attr("src") || "").toLowerCase();
    return src && !src.includes(".webp") && !src.includes(".avif") && !src.startsWith("data:");
  });
  if (nonWebpImg) {
    push("performance", "webp", "Modern image formats", "warn", "Some images are not WebP/AVIF — modern formats load faster.", "Serve WebP or AVIF with fallbacks for older browsers.");
  }

  const blockingScript = $("script[src]").toArray().find((el) => {
    const src = $(el).attr("src");
    return src && !$(el).attr("defer") && !$(el).attr("async");
  });
  if (blockingScript) {
    push("performance", "defer_js", "Render-blocking scripts", "warn", "External scripts without defer/async can block rendering.", "Add defer or async to non-critical third-party scripts.");
  }

  // ── Technical / crawl hints ───────────────────────────────────────────────
  push("crawl", "robots_txt", "robots.txt reachability", hasRobots ? "pass" : "warn", hasRobots ? "robots.txt responded successfully." : "robots.txt was not reachable from the site root.", "Publish a robots.txt at /robots.txt with sensible directives.");
  if (robotsTxt?.exists) {
    const googleBlocked = robotsTxt.crawl_health?.googlebot_home === false;
    push(
      "crawl",
      "robots_googlebot",
      "Googlebot homepage access",
      googleBlocked ? "fail" : "pass",
      googleBlocked
        ? `Googlebot cannot fetch ${robotsTxt.homepage_path || "/"}${robotsTxt.bots?.find((b) => b.id === "googlebot")?.winning_rule ? ` (${robotsTxt.bots.find((b) => b.id === "googlebot").winning_rule.text})` : ""}.`
        : "Googlebot is allowed to fetch the scanned URL.",
      googleBlocked ? "Allow Googlebot to crawl the homepage. Disallow is not noindex." : null,
    );
    const assetsBlocked = !!robotsTxt.crawl_health?.assets_blocked;
    push(
      "crawl",
      "robots_assets",
      "CSS / JavaScript crawl access",
      assetsBlocked ? "fail" : "pass",
      assetsBlocked
        ? "Googlebot is blocked from one or more CSS/JS paths, which can break rendering."
        : "Googlebot can fetch common CSS and JavaScript paths.",
      assetsBlocked ? "Allow Googlebot to crawl CSS and JS files." : null,
    );
    const aiBlocked = (robotsTxt.bots || []).filter((b) => b.family === "ai_search" && b.allowed_home === false);
    push(
      "crawl",
      "robots_ai_search",
      "AI search crawler access",
      aiBlocked.length ? "warn" : "pass",
      aiBlocked.length
        ? `${aiBlocked.map((b) => b.name).join(", ")} cannot fetch the homepage.`
        : "ChatGPT, Perplexity, and Claude search crawlers are allowed, or no robots rule blocks them.",
      aiBlocked.length ? "Allow AI search crawlers if you want citations in answer engines. Training-bot blocks are separate." : null,
    );
    if (hasSitemap) {
      push(
        "crawl",
        "robots_sitemap_line",
        "Sitemap declared in robots.txt",
        robotsTxt.sitemap_declared ? "pass" : "warn",
        robotsTxt.sitemap_declared
          ? `robots.txt lists ${robotsTxt.sitemaps.length} sitemap URL(s).`
          : "sitemap.xml is reachable, but robots.txt has no Sitemap: line.",
        robotsTxt.sitemap_declared ? null : "Add Sitemap: with the full sitemap URL.",
      );
    }
  }
  push("crawl", "sitemap", "XML sitemap reachability", hasSitemap ? "pass" : "warn", hasSitemap ? "sitemap.xml responded successfully." : "sitemap.xml was not reachable from the site root.", "Publish /sitemap.xml and submit in Google Search Console.");

  const hreflangs = $('link[rel="alternate"][hreflang]').toArray().length;
  if (hreflangs > 0) {
    push("international", "hreflang", "hreflang annotations", "pass", `${hreflangs} hreflang alternate link(s).`, null);
  } else {
    push("international", "hreflang", "hreflang annotations", "pass", "No hreflang links (normal for single-language sites).", null);
  }

  const favicon = $('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]').length;
  push("brand", "favicon", "Favicon / app icon", favicon ? "pass" : "warn", favicon ? "Favicon or touch icon link present." : "No favicon or apple-touch-icon link detected in HTML.", "Add link rel=\"icon\" for brand recognition in tabs and bookmarks.");

  // ── Performance hint that affects SEO (already in main metrics) ────────────
  if (scriptCount > 40) {
    push("performance", "scripts", "Script tags vs SEO", "warn", `${scriptCount} script tags — heavy JS can delay LCP and hurt Core Web Vitals.`, "Defer non-critical scripts and remove unused third-party tags.");
  } else if (scriptCount > 20) {
    push("performance", "scripts", "Script tags vs SEO", "pass", `${scriptCount} script tags — moderate; watch Core Web Vitals.`, null);
  } else {
    push("performance", "scripts", "Script tags vs SEO", "pass", `${scriptCount} script tags — reasonable for most sites.`, null);
  }

  // Score: start at 100, penalize fail/warn
  let score = 100;
  for (const c of checks) {
    if (c.status === "fail") score -= 12;
    else if (c.status === "warn") score -= 4;
  }
  score = Math.max(0, Math.min(100, Math.round(score)));

  const failN = checks.filter((c) => c.status === "fail").length;
  const warnN = checks.filter((c) => c.status === "warn").length;
  const summary = failN
    ? `${failN} critical SEO check(s) failed, ${warnN} warning(s). Focus on failures first.`
    : warnN
      ? `No critical failures; ${warnN} improvement opportunity(ies). Solid baseline with room to optimize.`
      : "All automated on-page SEO checks passed. Keep monitoring rankings and Core Web Vitals.";

  const groups = {};
  for (const c of checks) {
    if (!groups[c.group]) groups[c.group] = [];
    groups[c.group].push(c);
  }

  return {
    engine: "brandbees-html-seo/1.0",
    scanned_url: finalUrl,
    host,
    score,
    summary,
    checks,
    groups,
    stats: {
      title_length: titleLen,
      meta_description_length: descLen,
      h1_count: h1Count || 0,
      approximate_word_count: words,
      internal_links: internal,
      external_links: external,
      images_total: imgTotal,
      images_missing_alt: imagesWithoutAlt,
      images_empty_alt: imagesEmptyAlt,
      images_empty_alt_linked: imagesEmptyAltLinked,
      json_ld_blocks: ldJsonScripts.length,
      json_ld_parse_failures: ldParseFailures,
    },
    extra_issues: extraIssues,
  };
}

function esc(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Developer-oriented labels (logs / JSON); report HTML uses REPORT_SECTION. */
const GROUP_LABEL = {
  document: "Document & meta",
  social: "Social previews (Open Graph / Twitter)",
  structured: "Structured data",
  headings: "Headings",
  images: "Images",
  links: "Links",
  content: "Content",
  crawl: "Crawl & discovery",
  international: "International",
  brand: "Brand & UX signals",
  performance: "Performance vs SEO",
};

const REPORT_SECTION = {
  document: {
    title: "Page title & basics",
    blurb: "What shows in the browser tab, Google’s snippet, and on phones.",
  },
  social: {
    title: "Social sharing previews",
    blurb: "What people see when your link is shared on Facebook, LinkedIn, X, and similar.",
  },
  structured: {
    title: "Structured data",
    blurb: "Extra machine-readable hints that can unlock rich results in search.",
  },
  headings: {
    title: "Headings & outline",
    blurb: "How the page is organized for readers and search engines.",
  },
  images: {
    title: "Images",
    blurb: "Accessibility and image search rely on clear descriptions.",
  },
  links: {
    title: "Links",
    blurb: "How this page connects to the rest of your site and the web.",
  },
  content: {
    title: "Visible text",
    blurb: "Rough idea of how much readable text is on the page.",
  },
  crawl: {
    title: "Crawl & discovery files",
    blurb: "robots.txt and sitemap help search engines find your content.",
  },
  international: {
    title: "Language & regions",
    blurb: "Relevant when you serve multiple languages or countries.",
  },
  brand: {
    title: "Brand & polish",
    blurb: "Small signals visitors and tools notice (icons, etc.).",
  },
  performance: {
    title: "Scripts & speed (light check)",
    blurb: "Heavy scripts can slow the page; a deeper speed test is separate.",
  },
};

const GROUP_ORDER = [
  "document",
  "social",
  "structured",
  "headings",
  "images",
  "links",
  "content",
  "crawl",
  "international",
  "brand",
  "performance",
];

function statusLabelForReport(status) {
  if (status === "pass") return { text: "Looks good", cls: "seo-badge--ok" };
  if (status === "warn") return { text: "Could be better", cls: "seo-badge--warn" };
  return { text: "Worth fixing soon", cls: "seo-badge--bad" };
}

/**
 * Standalone printable SEO report HTML (also written as scanId.seo.html).
 * @param {object} result full scan result JSON shape
 */
export function buildSeoReportHtml(result) {
  const seo = result.seo_audit;
  if (!seo) {
    return `<!doctype html><html><head><meta charset="utf-8"/><title>SEO Report</title></head><body><p>No SEO audit data.</p></body></html>`;
  }

  const stats = seo.stats || {};
  const statPairs = [
    { k: "Title (characters)", v: stats.title_length },
    { k: "Meta description (characters)", v: stats.meta_description_length },
    { k: "Approx. words on page", v: stats.approximate_word_count },
    { k: "Main heading (H1) count", v: stats.h1_count },
    { k: "Images missing alt text", v: stats.images_total ? `${stats.images_missing_alt ?? 0} of ${stats.images_total}` : stats.images_missing_alt },
    { k: "Structured-data blocks (JSON-LD)", v: stats.json_ld_blocks },
    { k: "Same-site / external links (estimate)", v: `${stats.internal_links ?? "—"} / ${stats.external_links ?? "—"}` },
  ];
  const statCards = statPairs
    .map(
      ({ k, v }) => `
    <div class="stat-card">
      <div class="stat-card__k">${esc(k)}</div>
      <div class="stat-card__v">${v === undefined || v === null ? "—" : esc(String(v))}</div>
    </div>`,
    )
    .join("");

  const groups = seo.groups || {};
  const orderedKeys = GROUP_ORDER.filter((k) => groups[k] && groups[k].length);
  for (const k of Object.keys(groups)) {
    if (!orderedKeys.includes(k)) orderedKeys.push(k);
  }

  const sectionHtml = orderedKeys
    .map((g) => {
      const meta = REPORT_SECTION[g] || { title: GROUP_LABEL[g] || g, blurb: "" };
      const title = esc(meta.title);
      const blurb = meta.blurb ? `<p class="section-blurb">${esc(meta.blurb)}</p>` : "";
      const cards = (groups[g] || [])
        .map((c) => {
          const { text, cls } = statusLabelForReport(c.status);
          const tip = c.fix
            ? `<p class="card-tip"><span class="card-tip-label">Suggestion:</span> ${esc(c.fix)}</p>`
            : "";
          return `
        <article class="check-card check-card--${esc(c.status)}">
          <div class="check-card__top">
            <span class="seo-badge ${cls}">${esc(text)}</span>
            <h3 class="check-card__title">${esc(c.label)}</h3>
          </div>
          <p class="card-what"><span class="card-what-label">What we noticed:</span> ${esc(c.detail)}</p>
          ${tip}
        </article>`;
        })
        .join("");
      return `
    <section class="topic-section">
      <h2 class="topic-h">${title}</h2>
      ${blurb}
      <div class="check-grid">${cards}</div>
    </section>`;
    })
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>SEO report — ${esc(result.page_title || result.url || "your page")}</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet"/>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Inter, system-ui, "Segoe UI", sans-serif; background: #f1f5f9; color: #0f172a; margin: 0; padding: 28px 16px 48px; line-height: 1.55; font-size: 16px; }
    .wrap { max-width: 900px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 18px; padding: 32px 28px 40px; box-shadow: 0 1px 3px rgba(15,23,42,.06); }
    h1 { font-size: clamp(1.35rem, 4vw, 1.75rem); font-weight: 800; margin: 0 0 12px; letter-spacing: -0.02em; color: #0f172a; }
    .lead { font-size: 1.05rem; color: #475569; margin: 0 0 20px; max-width: 62ch; }
    .meta { font-size: 0.9rem; color: #64748b; margin-bottom: 22px; padding-bottom: 18px; border-bottom: 1px solid #e2e8f0; }
    .meta a { color: #1d4ed8; font-weight: 600; }
    .intro { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px 18px; margin-bottom: 24px; font-size: 0.95rem; color: #334155; }
    .intro strong { color: #0f172a; }
    .score-row { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; margin-bottom: 24px; }
    .score-pill { display: inline-flex; align-items: baseline; gap: 6px; background: #eff6ff; border: 1px solid #bfdbfe; color: #1e3a8a; padding: 12px 18px; border-radius: 12px; font-weight: 800; font-size: 1.35rem; }
    .score-pill span { font-size: 0.95rem; font-weight: 700; color: #64748b; }
    .summary { margin: 0; font-size: 1.05rem; color: #1e293b; font-weight: 600; flex: 1; min-width: 200px; }
    .stat-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; margin-bottom: 32px; }
    .stat-card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; }
    .stat-card__k { font-size: 0.72rem; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: #64748b; margin-bottom: 6px; }
    .stat-card__v { font-size: 1.1rem; font-weight: 700; color: #0f172a; }
    .topic-section { margin-bottom: 36px; }
    .topic-h { font-size: 1.2rem; font-weight: 800; color: #0f172a; margin: 0 0 8px; letter-spacing: -0.015em; }
    .section-blurb { margin: 0 0 16px; font-size: 0.92rem; color: #64748b; max-width: 65ch; }
    .check-grid { display: grid; gap: 14px; }
    .check-card { border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px 18px; background: #fff; }
    .check-card--pass { border-left: 4px solid #22c55e; }
    .check-card--warn { border-left: 4px solid #eab308; }
    .check-card--fail { border-left: 4px solid #ef4444; }
    .check-card__top { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 10px 14px; margin-bottom: 10px; }
    .check-card__title { margin: 0; font-size: 1rem; font-weight: 700; color: #0f172a; flex: 1; min-width: 0; line-height: 1.35; }
    .seo-badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 0.72rem; font-weight: 800; letter-spacing: .02em; white-space: nowrap; }
    .seo-badge--ok { background: #ecfdf5; color: #166534; border: 1px solid #86efac; }
    .seo-badge--warn { background: #fffbeb; color: #92400e; border: 1px solid #fde047; }
    .seo-badge--bad { background: #fef2f2; color: #b91c1c; border: 1px solid #fca5a5; }
    .card-what { margin: 0; font-size: 0.95rem; color: #475569; }
    .card-what-label { font-weight: 700; color: #334155; }
    .card-tip { margin: 12px 0 0; font-size: 0.92rem; color: #1e40af; background: #eff6ff; border-radius: 8px; padding: 10px 12px; border: 1px solid #bfdbfe; }
    .card-tip-label { font-weight: 800; }
    .footer { margin-top: 36px; padding-top: 18px; border-top: 1px solid #e2e8f0; font-size: 0.82rem; color: #94a3b8; }
    .footer a { color: #64748b; font-weight: 600; }
    @media print {
      body { background: #fff; padding: 0; font-size: 11pt; }
      .wrap { border: none; box-shadow: none; max-width: none; padding: 0.4in; }
      .check-card { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>SEO report (easy read)</h1>
    <p class="lead">Plain-language checklist for one page. Each item says what we saw and what to consider next — no account or paid tool required.</p>
    <div class="meta">
      <strong>Page:</strong> <a href="${esc(result.url)}">${esc(result.url)}</a><br/>
      <strong>Scanned:</strong> ${esc(result.scanned_at || "")}
    </div>
    <div class="intro">
      <strong>How to use this:</strong> Green items are fine for this automated check. Yellow is optional polish. Red deserves attention first. This report only sees the HTML loaded for this URL — it does not replace a full-site crawl, Search Console, or a dedicated speed test.
    </div>
    <div class="score-row">
      <div class="score-pill">${seo.score}<span>out of 100</span></div>
      <p class="summary">${esc(seo.summary)}</p>
    </div>
    <h2 class="topic-h" style="margin-bottom:14px">Numbers at a glance</h2>
    <div class="stat-grid">${statCards}</div>
    <h2 class="topic-h" style="margin-bottom:20px">Checklist by topic</h2>
    ${sectionHtml}
    <div class="footer">
      BrandBees Website Scanner &middot; <a href="https://brandbees.net/">brandbees.net</a>
    </div>
  </div>
</body>
</html>`;
}

