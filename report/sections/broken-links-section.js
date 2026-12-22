import { esc } from "../helpers.js";

function linkCards(rows, bad) {
  return (rows || []).map((row) => {
    const found = (row.found_on || []).slice(0, 3).map((u) => esc(u)).join(" · ");
    return `
    <article class="form-card ${bad ? "form-card--bad" : ""}">
      <div class="form-card__top">
        <strong>${esc(row.kind || "link")}</strong>
        <span>${esc(row.status ? `HTTP ${row.status}` : "unverified")}</span>
      </div>
      <div class="form-card__url"><a href="${esc(row.url)}" target="_blank" rel="noopener">${esc(row.url)}</a></div>
      <div class="form-card__meta">${esc(row.evidence || row.reason || "")}${found ? ` · found on ${found}` : ""}</div>
    </article>`;
  }).join("");
}

export function renderBrokenLinksSection(result) {
  const data = result.broken_links;
  if (!data) {
    return `<div class="card"><p class="card-lead">Broken link check was not available for this scan.</p></div>`;
  }

  const broken = data.broken || [];
  const unverified = data.unverified || [];
  const skipped = data.skipped || [];
  const status = broken.length ? "Needs a look" : data.status === "ok" ? "No confirmed broken links" : "Check limited";

  return `
  <div class="card forms-board" id="sec-links">
    <div class="forms-board__head">
      <div>
        <p class="forms-board__lead">${esc(data.note || "")}</p>
      </div>
      <span class="tag ${broken.length ? "tag--warn" : "tag--ok"}">${esc(status)}</span>
    </div>
    <div class="robots-meters">
      <div class="robots-meter"><div class="robots-meter__k">Checked</div><div class="robots-meter__n">${data.checked || 0}</div><div class="robots-meter__h">Capped sample, not a full-site crawl</div></div>
      <div class="robots-meter"><div class="robots-meter__k">Confirmed broken</div><div class="robots-meter__n">${broken.length}</div><div class="robots-meter__h">${unverified.length} unverified · ${skipped.length} skipped</div></div>
    </div>
    ${broken.length ? `<div class="form-grid">${linkCards(broken, true)}</div>` : `<p class="robots-note">No link was confirmed broken on two live GETs.</p>`}
    ${unverified.length ? `<div class="robots-lane"><div class="robots-lane__title">Unverified links</div><div class="form-grid">${linkCards(unverified.slice(0, 12), false)}</div></div>` : ""}
  </div>`;
}
