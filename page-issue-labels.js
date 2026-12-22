/** Human-readable labels for per-page crawl issue codes. */

export const PAGE_ISSUE_META = {
  missing_title: {
    label: "Missing page title",
    severity: "high",
    fix: "Add a unique <title> tag — aim for 45–60 characters with your primary keyword.",
  },
  title_too_long: {
    label: "Title too long",
    severity: "medium",
    fix: "Shorten the title to under 65 characters so it displays fully in search results.",
  },
  title_too_short: {
    label: "Title too short",
    severity: "low",
    fix: "Expand the title to 45–60 characters with descriptive keywords.",
  },
  missing_meta_description: {
    label: "Missing meta description",
    severity: "high",
    fix: "Add a meta description (130–150 characters) that summarizes the page for search snippets.",
  },
  meta_desc_too_long: {
    label: "Meta description too long",
    severity: "medium",
    fix: "Trim the meta description to under 170 characters to avoid truncation.",
  },
  meta_desc_too_short: {
    label: "Meta description too short",
    severity: "low",
    fix: "Expand the meta description to 130–150 characters so the snippet can carry a clear value proposition.",
  },
  missing_h1: {
    label: "Missing H1 heading",
    severity: "high",
    fix: "Add exactly one H1 that clearly states the page topic.",
  },
  multiple_h1: {
    label: "Multiple H1 headings",
    severity: "medium",
    fix: "Use a single H1 per page; demote extra headings to H2 or below.",
  },
  missing_canonical: {
    label: "Missing canonical URL",
    severity: "medium",
    fix: "Add <link rel=\"canonical\"> pointing to the preferred URL for this page.",
  },
  cross_origin_canonical: {
    label: "Canonical points off-site",
    severity: "high",
    fix: "Canonical should reference a URL on your own domain unless this is intentional.",
  },
  canonical_mismatch: {
    label: "Canonical URL mismatch",
    severity: "medium",
    fix: "Align the canonical tag with the actual page URL or set up a 301 redirect.",
  },
  noindex: {
    label: "Page blocked from indexing",
    severity: "high",
    fix: "Remove noindex from robots meta if this page should appear in Google.",
  },
  thin_content: {
    label: "Thin content",
    severity: "medium",
    fix: "Add more useful, unique text (aim for 300+ words on key landing pages).",
  },
  heading_hierarchy_skip: {
    label: "Heading hierarchy skip",
    severity: "low",
    fix: "Don't jump heading levels (e.g. H2 → H4); keep a logical outline.",
  },
  parse_error: {
    label: "Page could not be parsed",
    severity: "high",
    fix: "Check that the URL returns valid HTML.",
  },
  body_unverified: {
    label: "Page body could not be verified",
    severity: "low",
    fix: "Re-check this URL manually. The HTML was too large to confirm H1, word count, or links.",
  },
};

export function enrichPageIssues(codes) {
  return (codes || []).map((code) => ({
    code,
    label: PAGE_ISSUE_META[code]?.label || code.replace(/_/g, " "),
    severity: PAGE_ISSUE_META[code]?.severity || "medium",
    fix: PAGE_ISSUE_META[code]?.fix || "Review and fix this on-page SEO signal.",
  }));
}
