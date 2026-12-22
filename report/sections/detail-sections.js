import { esc, humanizeTimings } from "../helpers.js";

function sevPillInline(severity) {
  const map = {
    critical: { c: "#b91c1c", l: "Critical" },
    high: { c: "#c2410c", l: "High" },
    medium: { c: "#92400e", l: "Medium" },
    low: { c: "#1d4ed8", l: "Low" },
  };
  const s = map[severity] || { c: "#374151", l: String(severity || "Info") };
  return `<span class="finding-sev" style="color:${s.c};background:${s.c}14;border-color:${s.c}40">${esc(s.l)}</span>`;
}

export function renderSchemaSection(structured) {
  if (!structured) {
    return `<div class="card"><p class="card-lead">No structured data analysis for this scan.</p></div>`;
  }
  const types = (structured.rich_result_eligible || []).map((t) => `<span class="tag tag--ok">${esc(t)}</span>`).join(" ");
  const issues = (structured.issues || []).map((i) => `
    <div class="finding-card">
      ${sevPillInline(i.severity || "medium")}
      <div class="finding-card__body">
        <h4>${esc(i.title || i.message || "Schema issue")}</h4>
        <p>${esc(i.evidence || i.detail || i.recommendation || "")}</p>
      </div>
    </div>`).join("");

  return `
  <div class="card">
    <h3>Homepage schema (JSON-LD)</h3>
    <p class="card-lead">Field-level structured data analysis for the scanned URL.</p>
    ${types ? `<div class="schema-type-list" style="margin-bottom:12px">${types}</div>` : ""}
    ${issues || '<p class="muted">No schema issues on the homepage.</p>'}
  </div>`;
}

export function renderTrackingSection(tracking) {
  if (!tracking) return "";
  const rows = [
    ["Google Analytics 4", tracking.ga4 || tracking.ga_measurement_ids?.length, (tracking.ga_measurement_ids || []).join(", ")],
    ["gtag.js", tracking.gtag, ""],
    ["Google Tag Manager", tracking.gtm || tracking.gtm_container_ids?.length, (tracking.gtm_container_ids || []).join(", ")],
    ["Meta Pixel", tracking.meta_pixel || tracking.meta_pixel_ids?.length, (tracking.meta_pixel_ids || []).join(", ")],
    ["Hotjar", tracking.hotjar || tracking.hotjar_ids?.length, (tracking.hotjar_ids || []).join(", ")],
  ].map(([name, ok, ids]) => `
    <tr>
      <td>${esc(name)}</td>
      <td>${ok ? '<span class="tag tag--ok">Found</span>' : '<span class="tag">Not found</span>'}</td>
      <td>${esc(ids || "—")}</td>
    </tr>`).join("");

  return `
  <div class="card">
    <h3>Analytics &amp; tracking</h3>
    <p class="card-lead">Marketing tags detected in page source.</p>
    <div class="table-scroll">
    <table class="data">
      <thead><tr><th>Tool</th><th>Status</th><th>IDs</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    </div>
  </div>`;
}

export function renderSecurityExtras(result) {
  const malware = result.malware_flags || [];
  const threats = result.threat_intel?.hits || [];
  const vulns = result.plugin_vulnerabilities || [];
  if (!malware.length && !threats.length && !vulns.length) return "";

  const malRows = malware.map((m) => `
    <tr><td>${esc(m.title || m.signature || "Flag")}</td><td>${esc(m.severity || "—")}</td><td>${esc(m.evidence || m.detail || "")}</td></tr>`).join("");
  const threatRows = threats.map((t) => `
    <tr><td>${esc(t.source || t.kind || "Threat")}</td><td>${esc(t.url || t.host || "")}</td></tr>`).join("");
  const vulnRows = vulns.map((v) => `
    <tr><td>${esc(v.plugin || v.slug || "Plugin")}</td><td>${esc(v.severity || "—")}</td><td>${esc(v.title || v.detail || "")}</td></tr>`).join("");

  return `
  <div class="card">
    <h3>Security deep scan</h3>
    <p class="card-lead">Malware signals, threat intel hits, and known plugin vulnerabilities.</p>
    ${malRows ? `<h4 style="font-size:.9rem;font-weight:800;margin-bottom:8px">Malware flags (${malware.length})</h4><div class="table-scroll"><table class="data" style="margin-bottom:14px"><tbody>${malRows}</tbody></table></div>` : ""}
    ${threatRows ? `<h4 style="font-size:.9rem;font-weight:800;margin-bottom:8px">Threat intel (${threats.length})</h4><div class="table-scroll"><table class="data" style="margin-bottom:14px"><tbody>${threatRows}</tbody></table></div>` : ""}
    ${vulnRows ? `<h4 style="font-size:.9rem;font-weight:800;margin-bottom:8px">Plugin vulnerabilities (${vulns.length})</h4><div class="table-scroll"><table class="data"><thead><tr><th>Plugin</th><th>Severity</th><th>Detail</th></tr></thead><tbody>${vulnRows}</tbody></table></div>` : ""}
  </div>`;
}

export function renderFindingsByCategory(issues) {
  const list = issues || [];
  if (!list.length) {
    return `<div class="findings-board"><div class="findings-empty">No issues were recorded for this scan.</div></div>`;
  }

  const cats = [
    { key: "security", label: "Security", blurb: "Headers, TLS, malware, and trust signals that protect visitors and rankings.", filter: (i) => i.category === "security" || i.category === "malware" },
    { key: "seo", label: "SEO & visibility", blurb: "On-page and crawl issues that affect how Google finds and ranks your pages.", filter: (i) => i.category === "seo" },
    { key: "performance", label: "Performance", blurb: "Speed and payload problems that slow pages and increase bounce rates.", filter: (i) => i.category === "performance" },
    { key: "other", label: "Other", blurb: "Additional findings from this audit.", filter: (i) => !["security", "malware", "seo", "performance"].includes(i.category) },
  ];

  const sections = cats.map(({ key, label, blurb, filter }) => {
    const items = list.filter(filter);
    if (!items.length) return "";
    const cards = items.map((i) => `
      <article class="finding-card finding-card--${esc(i.severity || "medium")}">
        <div class="finding-card__top">
          ${sevPillInline(i.severity)}
          <h4>${esc(i.title)}</h4>
        </div>
        <p class="finding-card__evidence"><span>What we found</span>${esc(humanizeTimings(i.evidence || "Detected during automated scan."))}</p>
        ${i.recommendation ? `<p class="finding-card__fix"><span>How to fix it</span>${esc(humanizeTimings(i.recommendation))}</p>` : ""}
      </article>`).join("");

    return `
    <section class="findings-cat findings-cat--${esc(key)}" id="sec-findings-${esc(key)}">
      <header class="findings-cat__head">
        <div>
          <h3>${esc(label)}</h3>
          <p>${esc(blurb)}</p>
        </div>
        <div class="findings-cat__count">${items.length}</div>
      </header>
      <div class="findings-cat__grid">${cards}</div>
    </section>`;
  }).join("");

  return `<div class="findings-board" id="sec-findings-board">${sections}</div>`;
}
