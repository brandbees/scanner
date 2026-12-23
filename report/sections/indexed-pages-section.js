import { esc } from "../helpers.js";

export function renderIndexedPagesSection(result) {
  const data = result.indexed_pages;
  if (!data) {
    return `<div class="card"><p class="card-lead">Indexed page check was not available for this scan.</p></div>`;
  }

  const sample = data.indexed_sample || [];
  const flagged = data.flagged || [];
  const spam = flagged.filter((f) => f.kind === "spam");
  const unwanted = flagged.filter((f) => f.kind === "unwanted");
  const status = data.status === "skipped"
    ? "Not requested"
    : spam.length || unwanted.length ? "Needs a look" : data.status === "ok" ? "No confirmed spam" : "Sample limited";
  const cacheBadge = data.from_cache
    ? `<span class="tag tag--cache">Cached${data.cached_at ? ` · ${esc(String(data.cached_at).slice(0, 10))}` : ""}</span>`
    : "";

  const sampleRows = sample.map((row) => `
    <li><a href="${esc(row.url)}" target="_blank" rel="noopener">${esc(row.url)}</a>${row.title ? ` <span>${esc(row.title)}</span>` : ""}</li>
  `).join("");

  const flagCards = flagged.map((f) => `
    <article class="form-card form-card--bad">
      <div class="form-card__top">
        <strong>${esc(f.label)}</strong>
        <span>${esc(f.kind)}</span>
      </div>
      <div class="form-card__url"><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.url)}</a></div>
      <div class="form-card__meta">${esc(f.evidence || "")}</div>
    </article>`).join("");

  return `
  <div class="card forms-board" id="sec-indexed">
    <div class="forms-board__head">
      <div>
        <p class="forms-board__lead">${esc(data.note || "")}</p>
      </div>
      <div>${cacheBadge}<span class="tag ${spam.length || unwanted.length ? "tag--warn" : "tag--ok"}">${esc(status)}</span></div>
    </div>
    <div class="robots-meters">
      <div class="robots-meter"><div class="robots-meter__k">Indexed sample</div><div class="robots-meter__n">${sample.length}</div><div class="robots-meter__h">${esc(data.query || "site:")}</div></div>
      <div class="robots-meter"><div class="robots-meter__k">Confirmed flags</div><div class="robots-meter__n">${flagged.length}</div><div class="robots-meter__h">${spam.length} spam · ${unwanted.length} unwanted · ${data.checked_urls || 0} live checks</div></div>
    </div>
    ${flagCards ? `<div class="form-grid">${flagCards}</div>` : `<p class="robots-note">No spam or unwanted indexed page was confirmed on a live fetch.</p>`}
    ${sampleRows ? `<div class="robots-lane"><div class="robots-lane__title">Google site: sample</div><ul class="robots-sitemaps">${sampleRows}</ul></div>` : `<p class="robots-note">No Google indexed sample was returned for this scan.</p>`}
  </div>`;
}
