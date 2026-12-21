/**
 * Detect parking pages, builder stubs, and unpublished sites so we do not
 * produce misleading SEO/security audits on non-live content.
 */

function visibleWordCount($) {
  if (!$) return 0;
  const clone = $.root().clone();
  clone.find("script, style, noscript").remove();
  const text = clone.text().replace(/\s+/g, " ").trim();
  if (!text) return 0;
  return text.split(/\s+/).filter(Boolean).length;
}

function detectCmsHint(text, $) {
  const html = String(text || "");
  const generator = ($('meta[name="generator"]').attr("content") || "").toLowerCase();
  if (/wix/i.test(generator) || /wixstatic\.com|wix\.com|x-wix-meta-site-id/i.test(html)) return "wix";
  if (/squarespace/i.test(generator) || /squarespace\.com|static1\.squarespace/i.test(html)) return "squarespace";
  if (/weebly/i.test(generator) || /weebly\.com/i.test(html)) return "weebly";
  if (/shopify/i.test(generator) || /cdn\.shopify\.com/i.test(html)) return "shopify";
  if (/webflow/i.test(generator) || /webflow\.io/i.test(html)) return "webflow";
  if (/godaddy/i.test(generator) || /godaddy\.com\/websites/i.test(html)) return "godaddy";
  if (/wordpress/i.test(generator) || /wp-content/i.test(html)) return "wordpress";
  return null;
}

function robotsNoindex($) {
  const robots = ($('meta[name="robots"]').attr("content") || "").toLowerCase();
  return robots.includes("noindex");
}

/** @typedef {{ ready: boolean, status: string, kind: string|null, label: string, message: string, signals: string[] }} SiteReadiness */

/**
 * @param {{ text?: string, $?: import('cheerio').CheerioAPI, title?: string, metaDescription?: string, finalUrl?: string }} input
 * @returns {SiteReadiness}
 */
export function detectSiteReadiness({ text = "", $, title = "", metaDescription = "", finalUrl = "" }) {
  const body = String(text || "");
  const lower = body.slice(0, 12000).toLowerCase();
  const wordCount = visibleWordCount($);
  const cms = detectCmsHint(body, $);
  const noindex = robotsNoindex($);
  const hasTitle = Boolean(String(title || "").trim());
  const hasMeta = Boolean(String(metaDescription || "").trim());
  const signals = [];

  const rules = [
    {
      kind: "wix_connect_domain",
      label: "Wix domain connection page",
      message: "The domain points to Wix but returns the default “connect your domain” page — no published website yet.",
      test: () =>
        /connect\s*your\s*domain|connectyourdomain/i.test(lower) &&
        (/wix/i.test(lower) || cms === "wix"),
    },
    {
      kind: "godaddy_parking",
      label: "Domain parking page",
      message: "This looks like a GoDaddy (or similar) parked domain page, not an active business website.",
      test: () =>
        /parked\s+(free|domain|page)|domain\s+is\s+parked|godaddy\s+parking|forsale\.landing\.godaddy/i.test(lower),
    },
    {
      kind: "namecheap_parking",
      label: "Domain parking page",
      message: "This looks like a registrar parking page — the domain is registered but has no live site.",
      test: () =>
        /registered\s+with\s+namecheap|namecheap\s+parking|parkingcrew\.net|sedoparking\.com/i.test(lower),
    },
    {
      kind: "domain_for_sale",
      label: "Domain for sale",
      message: "The page indicates this domain is for sale rather than an operating business website.",
      test: () =>
        /domain\s+(is\s+)?for\s+sale|buy\s+this\s+domain|make\s+an\s+offer|inquire\s+about\s+this\s+domain/i.test(lower),
    },
    {
      kind: "coming_soon",
      label: "Coming soon / under construction",
      message: "The site is not live yet — it shows a coming-soon or under-construction placeholder.",
      test: () =>
        /coming\s+soon|under\s+construction|launching\s+soon|website\s+is\s+being\s+built|site\s+not\s+live/i.test(lower) &&
        wordCount < 120,
    },
    {
      kind: "shopify_password",
      label: "Shopify password page",
      message: "The store exists on Shopify but is password-protected — not a public storefront yet.",
      test: () => /this\s+store\s+is\s+password\s+protected|shopify\s+password/i.test(lower),
    },
    {
      kind: "wordpress_default",
      label: "WordPress default install",
      message: "WordPress is installed but still shows the default “Hello world” placeholder — not a real business site.",
      test: () =>
        cms === "wordpress" &&
        /just\s+another\s+wordpress\s+site|hello\s+world!/i.test(lower) &&
        wordCount < 80,
    },
    {
      kind: "builder_stub",
      label: "Unpublished website builder page",
      message: "A website builder is detected but the page has almost no public content — likely unpublished or a platform stub.",
      test: () => {
        if (!cms || !["wix", "squarespace", "weebly", "godaddy", "webflow"].includes(cms)) return false;
        if (wordCount >= 80 && hasTitle) return false;
        return (!hasTitle && wordCount < 40) || (noindex && wordCount < 50 && !hasMeta);
      },
    },
  ];

  for (const rule of rules) {
    if (rule.test()) {
      if (cms) signals.push(`cms:${cms}`);
      if (noindex) signals.push("noindex");
      signals.push(`words:${wordCount}`);
      return {
        ready: false,
        status: "placeholder",
        kind: rule.kind,
        label: rule.label,
        message: rule.message,
        signals,
        word_count: wordCount,
        cms_hint: cms,
      };
    }
  }

  return {
    ready: true,
    status: "live",
    kind: null,
    label: "Live website",
    message: "Page appears to be a published website with usable content.",
    signals: [`words:${wordCount}`, cms ? `cms:${cms}` : "cms:unknown"].filter(Boolean),
    word_count: wordCount,
    cms_hint: cms,
  };
}
