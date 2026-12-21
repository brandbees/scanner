import { esc, sevPill, ISSUE_KB, humanizeTimings } from "../helpers.js";

export function renderMajorIssuesSection(result) {
  const combined = [];
  const seen = new Set();

  for (const a of (result.action_plan || []).slice(0, 8)) {
    if (seen.has(a.title)) continue;
    seen.add(a.title);
    const issue = (result.issues || []).find((i) => i.title === a.title) || {};
    combined.push({
      title: a.title,
      category: a.category,
      severity: a.severity,
      evidence: issue.evidence || a.finding,
      recommendation: a.recommendation || issue.recommendation,
    });
  }

  if (combined.length < 6) {
    for (const i of (result.issues || []).filter((x) => ["critical", "high", "medium"].includes(x.severity))) {
      if (seen.has(i.title)) continue;
      seen.add(i.title);
      combined.push(i);
      if (combined.length >= 6) break;
    }
  }

  const cards = combined.slice(0, 6).map((item, idx) => {
    const kb = ISSUE_KB[item.title] || {};
    const accent = kb.accent || (item.severity === "critical" ? "#b91c1c" : item.severity === "high" ? "#ea580c" : "#1a5fb4");
    const cta = kb.cta
      ? `<a class="cta-btn" style="background:${accent}" href="${esc(kb.url || "https://brandbees.net/contact-us/")}" target="_blank" rel="noopener">${esc(kb.cta)} →</a>`
      : `<a class="cta-btn cta-btn--blue" href="https://brandbees.net/contact-us/" target="_blank" rel="noopener">Get this fixed →</a>`;

    return `
    <article class="major-card" style="border-left-color:${accent}">
      <div class="major-card__top">
        <span class="major-num" style="background:${accent}">${idx + 1}</span>
        <div class="major-card__body">
          <div class="major-card__head">${sevPill(item.severity)}<h3>${esc(item.title)}</h3></div>
          <p class="major-evidence">${esc(humanizeTimings(item.evidence || item.recommendation || "Detected during automated scan."))}</p>
          <p class="major-fix"><strong>BrandBees fix:</strong> ${esc(humanizeTimings(kb.fix || item.recommendation || "Our WordPress team resolves this within 48–72 hours."))}</p>
          ${cta}
        </div>
      </div>
    </article>`;
  }).join("");

  if (!cards) {
    return `<div class="card card--success"><p class="card-lead">No major issues detected — your site is in good shape. We still recommend monthly monitoring.</p></div>`;
  }

  return `
  <div class="major-grid" id="sec-action">
    ${cards}
  </div>
  <div class="cta-strip">
    <div>
      <strong>Ready to fix everything at once?</strong>
      <p>Book a free consultation — we'll prioritize the highest-impact fixes for your business.</p>
    </div>
    <a class="cta-btn cta-btn--lg" href="https://brandbees.net/contact-us/" target="_blank" rel="noopener">Book free consultation</a>
  </div>`;
}

export function renderExecutiveSummary(result) {
  const scores = result.scores || {};
  const lh = result.lighthouse?.mobile?.scores;
  const site = result.site_seo?.summary;
  const schema = result.schema_by_url;
  const tech = result.tech_detected;

  const lines = [];
  lines.push(`<strong>${esc(result.grade || "—")} overall</strong> (${scores.overall ?? "—"}/100) — ${esc(result.urgency?.label || "review recommended")}.`);

  if (lh?.performance != null) {
    lines.push(`Lighthouse performance: <strong>${lh.performance}/100</strong> (mobile).`);
  }
  if (site?.pages_crawled) {
    lines.push(`Crawled <strong>${site.pages_crawled} pages</strong>${site.pages_noindex ? ` — ${site.pages_noindex} blocked from Google` : ""}.`);
  }
  if (schema?.total_pages_with_schema) {
    lines.push(`Schema found on <strong>${schema.total_pages_with_schema}</strong> of ${schema.total_pages_crawled} pages.`);
  }
  if (tech?.cms) {
    lines.push(`Platform: <strong>${esc(tech.cms)}</strong>${tech.wordpress?.plugins?.length ? ` · ${tech.wordpress.plugins.length} plugins` : ""}.`);
  }

  const top = result.priority_actions?.[0];
  if (top) {
    lines.push(`Fix first: <strong>${esc(top.title)}</strong>.`);
  }

  return `<ul class="exec-list">${lines.map((l) => `<li>${l}</li>`).join("")}</ul>`;
}
