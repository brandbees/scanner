import { esc, scoreColor, scoreRing, humanizeTimings } from "../helpers.js";

export function renderLighthouseSection(lighthouse) {
  if (!lighthouse?.mobile && !lighthouse?.desktop) {
    const note = lighthouse?.note || "Lighthouse scores unavailable. Use ?profile=balanced and set PAGESPEED_API_KEY on the scanner for live Google PSI data.";
    return `<div class="card card--muted"><p class="card-lead">${esc(note)}</p></div>`;
  }

  // Internal-only note (PSI rate limit / API key). Kept in DOM but hidden from users.
  const cacheBadge = lighthouse.from_cache
    ? `<span class="tag tag--cache">Cached${lighthouse.cached_at ? ` · ${esc(String(lighthouse.cached_at).slice(0, 10))}` : ""}</span>`
    : "";
  const noteText = lighthouse.note || (lighthouse.mobile?.estimated ? "Scanner estimate — set PAGESPEED_API_KEY for live Lighthouse." : "");
  const banner = `${cacheBadge}${noteText ? `<div class="lh-note" hidden data-note="psi">${esc(noteText)}</div>` : ""}`;

  const renderRun = (run, label) => {
    if (!run?.scores) return "";
    const cats = [
      ["performance", "Load speed"],
      ["accessibility", "Accessibility"],
      ["best_practices", "Best practices"],
      ["seo", "Google SEO checks"],
    ];
    const rings = cats.map(([key, name]) => {
      const val = run.scores[key];
      if (val == null) return "";
      const color = scoreColor(val);
      return `<div class="lh-ring"><div class="lh-ring__label">${esc(name)}</div>${scoreRing(val, color)}<div class="lh-ring__score" style="color:${color}">${val}/100</div></div>`;
    }).join("");

    const cwv = run.core_web_vitals || {};
    const cwvItems = [
      ["LCP", cwv.lcp],
      ["FCP", cwv.fcp],
      ["TBT", cwv.tbt],
      ["CLS", cwv.cls],
      ["Speed Index", cwv.speed_index],
    ].filter(([, v]) => v).map(([k, v]) => `<div class="cwv-pill"><span>${esc(k)}</span><strong>${esc(humanizeTimings(String(v)))}</strong></div>`).join("");

    const opps = (run.opportunities || []).slice(0, 6).map((o) => `
      <div class="lh-opp">
        <div class="lh-opp__head"><strong>${esc(o.title)}</strong><span class="tag tag--warn">${o.score ?? "—"}/100</span></div>
        <p>${esc(o.description || "")}</p>
      </div>`).join("");

    return `
    <div class="lh-run">
      <h4 class="lh-run__title">${esc(label)} <span class="tag">${esc(run.strategy || "")}</span>${run.estimated ? '<span class="tag tag--warn">Estimated</span>' : ""}</h4>
      <div class="lh-rings">${rings}</div>
      ${cwvItems ? `<div class="cwv-row">${cwvItems}</div>` : ""}
      ${opps ? `<div class="lh-opps"><h5>Top opportunities</h5>${opps}</div>` : ""}
    </div>`;
  };

  return `
  <div class="card card--lh">
    <h3>Google Lighthouse scores</h3>
    <p class="card-lead">Google’s automated checks for load speed, accessibility, and technical SEO. This is not the same as our On-page SEO meter (titles, meta, crawl, and content).</p>
    ${banner}
    ${renderRun(lighthouse.mobile, "Mobile")}
    ${lighthouse.desktop ? renderRun(lighthouse.desktop, "Desktop") : ""}
    <p class="card-foot">${esc(lighthouse.source || "Google PageSpeed Insights")}</p>
  </div>`;
}
