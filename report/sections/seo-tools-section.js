import { esc, formatSeconds, scoreColor } from "../helpers.js";

const MODULE_LABELS = {
  seo_audit: "On-page SEO audit",
  page_speed_analyzer: "Page speed analyzer",
  sitemap_generator: "Sitemap & crawl map",
  internal_linking: "Internal linking",
  content_optimization: "Content optimization",
  social_media_integration: "Social media integration",
};

// Modules that need external API keys — omitted from the visible report.
const HIDDEN_REPORT_MODULES = new Set([
  "backlink_checker",
  "rank_checker",
  "competitor_analysis",
]);

function statusPill(status) {
  if (!status || status === "estimated") return "";
  const ok = ["complete", "found", "pass"].includes(status);
  const warn = ["partial", "missing"].includes(status);
  const cls = ok ? "tag--ok" : warn ? "tag--warn" : "tag--bad";
  const label = String(status).replace(/_/g, " ");
  return `<span class="tag ${cls}">${esc(label)}</span>`;
}

function card(key, title, body) {
  return `
  <article class="seo-tool-card" id="seo-tool-${esc(key)}">
    <div class="seo-tool-card__head">
      <h4>${esc(title)}</h4>
      ${body.status ? statusPill(body.status) : ""}
    </div>
    ${body.html}
  </article>`;
}

export function renderSeoToolsSection(bundle) {
  if (!bundle?.modules) {
    return `<div class="card card--muted"><p class="card-lead">SEO analysis unavailable for this scan.</p></div>`;
  }

  const m = bundle.modules;
  const cards = [];

  if (m.seo_audit) {
    const score = m.seo_audit.score;
    const color = score == null ? "#64748b" : scoreColor(score);
    cards.push(card("seo_audit", "On-page SEO audit", {
      status: m.seo_audit.status,
      html: `
        <div class="seo-score-line" style="color:${color}">
          <span class="seo-score-line__n">${score ?? "—"}</span>
          <span class="seo-score-line__s">/100 BrandBees on-page score</span>
        </div>
        <div class="seo-check-lines">
          <div class="seo-check-line seo-check-line--fail"><span>Failed checks</span><strong>${m.seo_audit.checks_fail ?? 0}</strong></div>
          <div class="seo-check-line seo-check-line--warn"><span>Warnings</span><strong>${m.seo_audit.checks_warn ?? 0}</strong></div>
          <div class="seo-check-line seo-check-line--pass"><span>Passed checks</span><strong>${m.seo_audit.checks_passed ?? 0}</strong></div>
        </div>
        ${m.seo_audit.summary ? `<p class="muted" style="margin-top:12px">${esc(m.seo_audit.summary)}</p>` : ""}`,
    }));
  }

  if (m.page_speed_analyzer) {
    const perf = m.page_speed_analyzer.mobile?.performance;
    const ttfb = m.page_speed_analyzer.ttfb_ms;
    const load = m.page_speed_analyzer.load_ms;
    const ttfbLabel = ttfb == null ? "—" : ttfb > 1500 ? "Slow server response" : ttfb > 800 ? "Acceptable" : "Quick";
    const loadLabel = load == null ? "—" : load > 3000 ? "Visitors wait too long" : load > 1500 ? "Could be faster" : "Feels responsive";
    const rows = [];
    if (perf != null) {
      const perfLabel = perf >= 90 ? "Fast" : perf >= 50 ? "Needs work" : "Slow";
      rows.push(`<div class="seo-tool-metric"><span class="seo-tool-metric__l">Mobile speed score</span><strong>${perf}/100</strong><em>${esc(perfLabel)}</em></div>`);
    }
    rows.push(`<div class="seo-tool-metric"><span class="seo-tool-metric__l">Time to first byte</span><strong>${formatSeconds(ttfb)}</strong><em>${esc(ttfbLabel)}</em></div>`);
    rows.push(`<div class="seo-tool-metric"><span class="seo-tool-metric__l">Full page load</span><strong>${formatSeconds(load)}</strong><em>${esc(loadLabel)}</em></div>`);
    cards.push(card("page_speed", "How fast the site loads", {
      status: m.page_speed_analyzer.status,
      html: `<div class="seo-tool-metrics">${rows.join("")}</div>`,
    }));
  }

  if (m.sitemap_generator) {
    cards.push(card("sitemap", MODULE_LABELS.sitemap_generator, {
      status: m.sitemap_generator.status,
      html: `<p class="seo-tool-stat">We found <strong>${m.sitemap_generator.url_count ?? 0}</strong> pages in the crawl. Sitemap is <strong>${esc(m.sitemap_generator.status)}</strong>; robots.txt is <strong>${esc(m.sitemap_generator.robots_txt)}</strong>${m.sitemap_generator.robots_crawl_score != null ? `. Crawl access <strong>${m.sitemap_generator.robots_crawl_score}/100</strong>, AI visibility <strong>${m.sitemap_generator.robots_ai_score ?? "—"}/100</strong>` : ""}.</p>`,
    }));
  }

  if (m.internal_linking) {
    cards.push(card("internal", MODULE_LABELS.internal_linking, {
      status: m.internal_linking.status,
      html: `<p class="seo-tool-stat"><strong>${m.internal_linking.broken_internal_links ?? 0}</strong> broken internal links · about <strong>${m.internal_linking.avg_internal_links ?? 0}</strong> internal links per page</p>`,
    }));
  }

  if (m.content_optimization) {
    cards.push(card("content", MODULE_LABELS.content_optimization, {
      status: m.content_optimization.status,
      html: `<p class="seo-tool-stat">Homepage has about <strong>${m.content_optimization.word_count ?? "—"}</strong> words · <strong>${m.content_optimization.thin_pages ?? 0}</strong> thin pages · <strong>${m.content_optimization.pages_missing_meta ?? 0}</strong> pages missing a meta description</p>`,
    }));
  }

  if (m.social_media_integration) {
    const tags = [
      m.social_media_integration.google_analytics && "GA4",
      m.social_media_integration.google_tag_manager && "GTM",
      m.social_media_integration.meta_pixel && "Meta Pixel",
      m.social_media_integration.open_graph && "Open Graph",
      m.social_media_integration.twitter_cards && "Twitter",
    ].filter(Boolean).map((t) => `<span class="tag tag--ok">${esc(t)}</span>`).join(" ") || `<span class="tag tag--warn">Limited tags</span>`;
    cards.push(card("social", MODULE_LABELS.social_media_integration, {
      status: m.social_media_integration.status,
      html: `<div class="schema-type-list">${tags}</div>`,
    }));
  }

  const hiddenKeys = Object.keys(m).filter((k) => HIDDEN_REPORT_MODULES.has(k));
  const hiddenPayload = hiddenKeys.length
    ? `<div hidden data-seo-modules-internal="1">${hiddenKeys.map((k) => esc(k)).join(",")}</div>`
    : "";

  return `
  <div class="card" id="sec-seo-tools">
    <h3>SEO analysis</h3>
    <p class="card-lead">On-page SEO, speed, crawl coverage, internal links, content quality, and social tags from this audit.</p>
    <div class="seo-tools-grid">${cards.join("")}</div>
    ${hiddenPayload}
  </div>`;
}
