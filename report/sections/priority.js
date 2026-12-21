import { esc, sevPill, ISSUE_KB } from "../helpers.js";

export function renderPrioritySection(actions, issues) {
  const byTitle = Object.fromEntries((issues || []).map((i) => [i.title, i]));

  const cards = (actions || []).slice(0, 6).map((a, idx) => {
    const issue = byTitle[a.title] || {};
    const sev = a.severity || issue.severity || "medium";
    const kb = ISSUE_KB[a.title] || {};
    const accent = kb.accent || "#ea580c";
    const why = kb.why || a.recommendation || issue.recommendation || "This affects trust, visibility, or performance.";
    const fix = kb.fix || issue.recommendation || a.recommendation || "Our team can resolve this quickly.";
    const cta = kb.cta
      ? `<a class="issue-cta" style="background:${accent}" href="${esc(kb.url || "https://brandbees.net/contact-us/")}" target="_blank" rel="noopener">${esc(kb.cta)} →</a>`
      : "";

    return `
    <article class="issue-card" style="border-top-color:${accent}">
      <div class="issue-head">
        <span class="p-num" style="background:${accent}">${idx + 1}</span>
        <h3 class="issue-title">${esc(a.title)}</h3>
        ${sevPill(sev)}
      </div>
      <div class="issue-row">
        <div class="row-marker" style="background:${accent}"></div>
        <div>
          <div class="row-label">What's happening</div>
          <div class="row-text">${esc(issue.evidence || a.recommendation || "Detected during automated scan.")}</div>
        </div>
      </div>
      <div class="issue-row">
        <div class="row-marker" style="background:#94a3b8"></div>
        <div>
          <div class="row-label">Why it matters</div>
          <div class="row-text">${esc(why)}</div>
        </div>
      </div>
      <div class="issue-row">
        <div class="row-marker" style="background:#1d4ed8"></div>
        <div>
          <div class="row-label">What BrandBees will do</div>
          <div class="row-text">${esc(fix)}</div>
        </div>
      </div>
      ${cta}
    </article>`;
  }).join("");

  return cards || `<p class="card-lead">No major issues detected. Keep monitoring monthly.</p>`;
}
