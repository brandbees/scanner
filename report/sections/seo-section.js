import { esc } from "../helpers.js";

const GROUP_META = {
  document: { title: "Page title & basics", blurb: "Browser tab, Google snippet, and mobile preview." },
  social: { title: "Social sharing previews", blurb: "Facebook, LinkedIn, X link previews." },
  structured: { title: "Structured data", blurb: "Machine-readable hints for rich results." },
  headings: { title: "Headings & outline", blurb: "Page organization for readers and search." },
  images: { title: "Images", blurb: "Alt text and image search signals." },
  links: { title: "Links", blurb: "Internal and external link patterns." },
  content: { title: "Visible text", blurb: "Word count and keyword density." },
  crawl: { title: "Crawl & discovery", blurb: "robots.txt and sitemap signals." },
  international: { title: "Language & regions", blurb: "hreflang and locale signals." },
  brand: { title: "Brand & polish", blurb: "Favicon and trust signals." },
  performance: { title: "Scripts & speed", blurb: "Lightweight performance vs SEO check." },
};

const GROUP_ORDER = [
  "document", "social", "structured", "headings", "images",
  "links", "content", "crawl", "international", "brand", "performance",
];

function badge(status) {
  if (status === "pass") return { text: "Looks good", cls: "seo-badge--ok" };
  if (status === "warn") return { text: "Could be better", cls: "seo-badge--warn" };
  return { text: "Worth fixing", cls: "seo-badge--bad" };
}

export function renderSeoSection(result) {
  const seo = result.seo_audit;
  if (!seo) {
    return `<div class="card"><p class="card-lead">SEO audit data not available for this scan profile.</p></div>`;
  }

  const stats = seo.stats || {};
  const statPairs = [
    { k: "Title length", v: stats.title_length },
    { k: "Meta description", v: stats.meta_description_length },
    { k: "Word count (approx.)", v: stats.approximate_word_count },
    { k: "H1 count", v: stats.h1_count },
    { k: "Images missing alt", v: stats.images_total ? `${stats.images_missing_alt ?? 0} / ${stats.images_total}` : stats.images_missing_alt },
    { k: "JSON-LD blocks", v: stats.json_ld_blocks },
    { k: "Internal / external links", v: `${stats.internal_links ?? "—"} / ${stats.external_links ?? "—"}` },
    { k: "Keyword density (top)", v: stats.top_keyword_density ? `${stats.top_keyword_density}%` : "—" },
  ];

  const statGrid = statPairs.map(({ k, v }) => `
    <div class="stat-box">
      <div class="stat-k">${esc(k)}</div>
      <div class="stat-v">${v === undefined || v === null ? "—" : esc(String(v))}</div>
    </div>`).join("");

  const groups = seo.groups || {};
  const orderedKeys = GROUP_ORDER.filter((k) => groups[k]?.length);
  for (const k of Object.keys(groups)) {
    if (!orderedKeys.includes(k)) orderedKeys.push(k);
  }

  const checkSections = orderedKeys.map((g) => {
    const meta = GROUP_META[g] || { title: g, blurb: "" };
    const checks = (groups[g] || []).map((c) => {
      const { text, cls } = badge(c.status);
      const fix = c.fix ? `<div class="check-fix"><strong>Suggestion:</strong> ${esc(c.fix)}</div>` : "";
      return `
      <article class="seo-check seo-check--${esc(c.status === "pass" ? "pass" : c.status === "warn" ? "warn" : "fail")}">
        <div class="seo-check-top">
          <h4>${esc(c.label)}</h4>
          <span class="seo-badge ${cls}">${esc(text)}</span>
        </div>
        <p class="check-detail">${esc(c.detail)}</p>
        ${fix}
      </article>`;
    }).join("");

    return `
    <div style="margin-bottom:24px">
      <h4 style="font-size:1.05rem;font-weight:800;margin-bottom:6px">${esc(meta.title)}</h4>
      <p class="card-lead" style="margin-bottom:12px">${esc(meta.blurb)}</p>
      <div class="seo-grid">${checks}</div>
    </div>`;
  }).join("");

  const seoLink = result.report_seo_url
    ? `<p style="margin-top:14px"><a href="${esc(result.report_seo_url)}" target="_blank" rel="noopener">Open printable SEO-only report →</a></p>`
    : "";

  return `
  <div class="card">
    <div style="display:flex;flex-wrap:wrap;gap:16px;align-items:center;margin-bottom:18px">
      <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:12px;padding:14px 20px;font-size:1.6rem;font-weight:900;color:#1e3a8a">
        ${seo.score ?? "—"}<span style="font-size:.55em;color:#64748b;font-weight:700"> /100</span>
      </div>
      <p style="flex:1;min-width:200px;font-weight:600;color:#334155;margin:0">${esc(seo.summary || "On-page SEO checklist for this URL.")}</p>
    </div>
    <h4 style="font-size:.85rem;text-transform:uppercase;letter-spacing:.06em;color:#94a3b8;margin-bottom:12px">Numbers at a glance</h4>
    <div class="grid-2" style="margin-bottom:24px">${statGrid}</div>
    <h4 style="font-size:.85rem;text-transform:uppercase;letter-spacing:.06em;color:#94a3b8;margin-bottom:12px">Full checklist</h4>
    ${checkSections}
    ${seoLink}
  </div>`;
}
