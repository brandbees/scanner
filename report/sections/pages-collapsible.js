import { esc, pageAnchorId, pageDisplayPath } from "../helpers.js";

function sevTag(severity) {
  const cls = severity === "high" || severity === "critical" ? "tag--bad" : severity === "medium" ? "tag--warn" : "tag";
  return `<span class="tag ${cls}">${esc(String(severity).toUpperCase())}</span>`;
}

function pageHighlightBadges(page) {
  const badges = [];
  if ((page.issues || []).includes("noindex")) badges.push('<span class="hl hl--bad">NOINDEX</span>');
  if ((page.issues || []).includes("missing_title")) badges.push('<span class="hl hl--bad">No title</span>');
  if ((page.issues || []).includes("title_too_short")) badges.push('<span class="hl hl--warn">Short title</span>');
  if ((page.issues || []).includes("missing_meta_description")) badges.push('<span class="hl hl--warn">No meta</span>');
  if ((page.issues || []).includes("meta_desc_too_short")) badges.push('<span class="hl hl--warn">Short meta</span>');
  if ((page.issues || []).includes("missing_h1")) badges.push('<span class="hl hl--warn">No H1</span>');
  if ((page.issues || []).includes("thin_content")) badges.push('<span class="hl hl--warn">Thin</span>');
  if ((page.schema_types || []).length) {
    badges.push(`<span class="hl hl--ok">${page.schema_types.length} schema</span>`);
  }
  if (!badges.length) badges.push('<span class="hl hl--ok">OK</span>');
  return badges.join("");
}

export function renderPagesCollapsibleSection(siteSeo) {
  if (!siteSeo?.pages?.length) {
    return `<div class="card card--muted"><p class="card-lead">Multi-page SEO report requires balanced or deep scan profile.</p></div>`;
  }

  const s = siteSeo.summary || {};
  const pages = [...siteSeo.pages].sort((a, b) => (b.issues?.length || 0) - (a.issues?.length || 0));

  const summaryBar = `
  <div class="crawl-summary">
    <div class="mini-stat"><div class="mini-stat__n">${s.pages_crawled ?? pages.length}</div><div class="mini-stat__l">Pages</div></div>
    <div class="mini-stat"><div class="mini-stat__n">${s.broken_link_count ?? 0}</div><div class="mini-stat__l">Broken links</div></div>
    <div class="mini-stat"><div class="mini-stat__n">${s.duplicate_title_count ?? 0}</div><div class="mini-stat__l">Dup. titles</div></div>
    <div class="mini-stat"><div class="mini-stat__n">${s.pages_noindex ?? 0}</div><div class="mini-stat__l">Noindex</div></div>
    <div class="mini-stat"><div class="mini-stat__n">${s.pages_missing_meta ?? 0}</div><div class="mini-stat__l">No meta</div></div>
    <div class="mini-stat"><div class="mini-stat__n">${s.pages_missing_h1 ?? 0}</div><div class="mini-stat__l">No H1</div></div>
  </div>`;

  const folds = pages.map((p, idx) => {
    const issueCount = (p.issues || []).length;
    const open = idx === 0 && issueCount > 0 ? " open" : "";
    const path = pageDisplayPath(p.url);
    const anchor = pageAnchorId(p.url);

    const issueRows = (p.issue_details || []).map((d) => `
      <div class="page-issue">
        <div class="page-issue__top">${sevTag(d.severity)}<strong>${esc(d.label)}</strong></div>
        <p class="page-issue__fix">${esc(d.fix)}</p>
      </div>`).join("");

    const schemaLine = (p.schema_types || []).length
      ? `<div class="page-meta-row"><span class="page-meta-k">Schema types</span><span>${p.schema_types.map((t) => `<span class="tag tag--ok">${esc(t)}</span>`).join(" ")}</span></div>`
      : `<div class="page-meta-row"><span class="page-meta-k">Schema types</span><span class="tag tag--warn">None</span></div>`;

    const stats = `
    <div class="page-stats">
      <div><span class="page-meta-k">Title</span>${esc((p.title || "—").slice(0, 70))} <span class="muted">(${p.title_length ?? 0} chars)</span></div>
      <div><span class="page-meta-k">Meta desc</span>${p.meta_description_length ?? 0} chars</div>
      <div><span class="page-meta-k">Words</span>${p.word_count ?? "—"}</div>
      <div><span class="page-meta-k">H1</span>${p.has_h1 ? `Yes (${p.h1_count})` : "Missing"}</div>
      <div><span class="page-meta-k">Links</span>${p.internal_links ?? 0} internal / ${p.external_links ?? 0} external</div>
      <div><span class="page-meta-k">Depth</span>${p.depth ?? 0}</div>
    </div>`;

    return `
    <details class="page-fold" id="${esc(anchor)}"${open}>
      <summary class="page-fold__sum">
        <div class="page-fold__left">
          <span class="page-fold__path">${esc(path)}</span>
          <span class="page-fold__url">${esc(p.url)}</span>
        </div>
        <div class="page-fold__right">
          <span class="page-fold__highlights">${pageHighlightBadges(p)}</span>
          ${issueCount ? `<span class="issue-count">${issueCount} issue${issueCount > 1 ? "s" : ""}</span>` : ""}
          <span class="fold-chevron" aria-hidden="true">▼</span>
        </div>
      </summary>
      <div class="page-fold__body">
        ${stats}
        ${schemaLine}
        ${issueRows || '<p class="muted">No issues on this page.</p>'}
      </div>
    </details>`;
  }).join("");

  return `
  <div class="card card--pages" id="sec-page-seo">
    <h3>Page-by-page SEO report</h3>
    <p class="card-lead">Expand any URL to see title, meta, schema, word count, and every issue with a fix suggestion.</p>
    ${summaryBar}
    <div class="page-folds">${folds}</div>
  </div>`;
}
