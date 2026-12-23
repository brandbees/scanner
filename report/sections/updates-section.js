import { displayPluginName, esc } from "../helpers.js";

function statusTag(status) {
  if (status === "current") return "tag--ok";
  if (status === "outdated" || status === "unsupported") return "tag--warn";
  return "";
}

function rowHtml(row) {
  if (!row) return "";
  const label = row.type === "plugin" ? displayPluginName(row.slug, row.name) : (row.name || row.slug || "—");
  return `
    <tr>
      <td><strong>${esc(label)}</strong><br/><span style="font-size:12px;color:#94a3b8">${esc(row.type || "")}</span></td>
      <td>${row.installed ? esc(row.installed) : "—"}</td>
      <td>${row.latest ? esc(row.latest) : "—"}</td>
      <td><span class="tag ${statusTag(row.status)}">${esc(row.status || "unknown")}</span></td>
    </tr>`;
}

function tableHtml(rows) {
  return `
    <div class="table-scroll">
      <table class="data">
        <thead><tr><th>Component</th><th>Installed</th><th>Latest</th><th>Status</th></tr></thead>
        <tbody>${rows.map(rowHtml).join("") || `<tr><td colspan="4">No update rows were available.</td></tr>`}</tbody>
      </table>
    </div>`;
}

export function renderUpdatesSection(result) {
  const data = result.updates;
  if (!data) {
    return `<div class="card"><p class="card-lead">Updates check was not available for this scan.</p></div>`;
  }

  const coreRows = [data.wordpress_core, data.php].filter(Boolean);
  const stackRows = [data.theme, ...(data.plugins || [])].filter(Boolean);
  const outdated = (data.summary?.outdated || 0) + (data.summary?.unsupported || 0);
  const status = outdated ? "Needs a look" : data.status === "ok" ? "Checked" : "Check limited";
  const checked = coreRows.length + stackRows.length;

  return `
  <div class="card forms-board" id="sec-updates">
    <div class="forms-board__head">
      <div>
        <p class="forms-board__lead">${esc(data.note || "")}</p>
      </div>
      <span class="tag ${outdated ? "tag--warn" : "tag--ok"}">${esc(status)}</span>
    </div>
    <div class="robots-meters">
      <div class="robots-meter"><div class="robots-meter__k">Outdated</div><div class="robots-meter__n">${data.summary?.outdated || 0}</div><div class="robots-meter__h">${data.summary?.unsupported || 0} unsupported · ${data.summary?.unknown || 0} unknown</div></div>
      <div class="robots-meter"><div class="robots-meter__k">Current</div><div class="robots-meter__n">${data.summary?.current || 0}</div><div class="robots-meter__h">${checked} components checked</div></div>
    </div>
    <div class="inner-tabs" role="tablist" aria-label="Update groups">
      <button type="button" class="inner-tab is-active" role="tab" data-inner-tab="core" aria-selected="true">WordPress &amp; PHP</button>
      <button type="button" class="inner-tab" role="tab" data-inner-tab="stack" aria-selected="false">Themes &amp; plugins</button>
    </div>
    <div class="inner-panel" data-inner-panel="core">
      ${tableHtml(coreRows)}
    </div>
    <div class="inner-panel" data-inner-panel="stack" hidden>
      ${tableHtml(stackRows)}
    </div>
  </div>`;
}
