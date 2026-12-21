import { esc, pageAnchorId, pageDisplayPath } from "../helpers.js";

function schemaViewer(blocks, rowId) {
  if (!blocks?.length) return "";
  const items = blocks.map((b, i) => {
    const types = (b.types || []).map((t) => `<span class="schema-type-pill">${esc(t)}</span>`).join("");
    const err = b.parse_error ? `<span class="tag tag--warn">Parse error</span>` : "";
    return `
    <details class="schema-block">
      <summary>Block ${i + 1}${types ? ` — ${types}` : ""} ${err}</summary>
      <pre class="schema-json">${esc(b.preview || "")}</pre>
    </details>`;
  }).join("");
  return `<details class="schema-viewer"><summary class="schema-viewer__toggle">View ${blocks.length} JSON-LD block${blocks.length > 1 ? "s" : ""}</summary><div class="schema-viewer__body">${items}</div></details>`;
}

export function renderSchemaByUrlSection(schemaByUrl) {
  if (!schemaByUrl?.pages?.length) {
    return `<div class="card card--muted"><p class="card-lead">Per-URL schema mapping requires a multi-page crawl (balanced/deep profile).</p></div>`;
  }

  const rows = schemaByUrl.pages.map((p) => {
    const anchor = p.anchor_id || pageAnchorId(p.url);
    const types = (p.schema_types || []).length
      ? `<div class="schema-type-list">${p.schema_types.map((t) => `<span class="schema-type-pill">${esc(t)}</span>`).join("")}</div>`
      : `<span class="tag tag--warn">None detected</span>`;
    const formats = (p.schema_formats || []).length
      ? p.schema_formats.map((f) => `<span class="tag tag--format">${esc(f)}</span>`).join(" ")
      : "—";
    const blockNote = p.schema_block_count
      ? `<div class="schema-block-note">${p.schema_block_count} structured-data block${p.schema_block_count > 1 ? "s" : ""} on page</div>`
      : "";
    const viewer = schemaViewer(p.schema_blocks, anchor);
    const issues = p.issue_count > 0
      ? `<a class="tag tag--bad tag--link" href="#${esc(anchor)}">${p.issue_count} SEO issue${p.issue_count > 1 ? "s" : ""}</a>`
      : `<span class="tag tag--ok">Clean</span>`;
    const path = pageDisplayPath(p.url);

    return `
    <tr>
      <td>
        <a href="${esc(p.url)}" target="_blank" rel="noopener" class="url-link">${esc(path)}</a>
        <div class="url-full">${esc(p.url)}</div>
        ${p.title ? `<div class="url-title">${esc(p.title.slice(0, 80))}</div>` : ""}
      </td>
      <td>${types}${blockNote}${viewer}</td>
      <td class="td-format">${formats}</td>
      <td class="td-status">${issues}</td>
    </tr>`;
  }).join("");

  return `
  <div class="card" id="sec-schema-url">
    <div class="card-stat-row">
      <div class="mini-stat"><div class="mini-stat__n">${schemaByUrl.total_pages_crawled}</div><div class="mini-stat__l">Pages crawled</div></div>
      <div class="mini-stat"><div class="mini-stat__n">${schemaByUrl.total_pages_with_schema}</div><div class="mini-stat__l">With schema</div></div>
      <div class="mini-stat"><div class="mini-stat__n">${schemaByUrl.homepage_json_ld_blocks}</div><div class="mini-stat__l">Home JSON-LD blocks</div></div>
    </div>
    <h3>Schema by URL</h3>
    <p class="card-lead">Top-level @types per JSON-LD block — expand any row to verify the raw markup.</p>
    <div class="table-scroll">
      <table class="data data--schema">
        <thead><tr><th>Page URL</th><th>Schema @types</th><th>Format</th><th>Status</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  </div>`;
}
