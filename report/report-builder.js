/**
 * Premium HTML health report — Lighthouse, per-page SEO, schema-by-URL, CTAs.
 */

import { esc, scoreColor, scoreRing, screenshotUrl, formatSeconds, humanizeTimings, BRANDBEES_LOGO } from "./helpers.js";
import { REPORT_CSS } from "./styles.js";
import { buildLighthouseFallback } from "../page-speed.js";
import { buildSchemaByUrl } from "../schema-by-url.js";
import { buildActionPlan, buildExecutiveSummary, filterDisplayIssues } from "../action-plan.js";
import { buildSeoToolsBundle } from "../seo-tools-bundle.js";
import { renderSeoToolsSection } from "./sections/seo-tools-section.js";
import { renderSeoSection } from "./sections/seo-section.js";
import { renderTechSection, renderHostingSection } from "./sections/tech-hosting.js";
import {
  renderSchemaSection,
  renderTrackingSection,
  renderSecurityExtras,
  renderFindingsByCategory,
} from "./sections/detail-sections.js";
import { renderLighthouseSection } from "./sections/lighthouse-section.js";
import { renderSchemaByUrlSection } from "./sections/schema-by-url.js";
import { renderPagesCollapsibleSection } from "./sections/pages-collapsible.js";
import { renderMajorIssuesSection } from "./sections/major-issues.js";
import { renderRobotsSection } from "./sections/robots-section.js";
import { renderContactFormsSection } from "./sections/contact-forms-section.js";
import { renderIndexedPagesSection } from "./sections/indexed-pages-section.js";
import { renderBrokenLinksSection } from "./sections/broken-links-section.js";
import { renderUpdatesSection } from "./sections/updates-section.js";

function scoreLabel(n, type) {
  const labels = {
    overall: ["Needs attention", "Fair", "Good", "Excellent"],
    security: ["At risk", "Gaps found", "Solid", "Well secured"],
    seo: ["Major gaps", "Room to grow", "Healthy", "Strong visibility"],
    performance: ["Slow", "Acceptable", "Quick", "Fast"],
  };
  const idx = n >= 85 ? 3 : n >= 70 ? 2 : n >= 50 ? 1 : 0;
  return (labels[type] || labels.overall)[idx];
}

function sectionHead(eyebrow, title, sub, id) {
  return `
  <div class="section-head"${id ? ` id="${esc(id)}"` : ""}>
    <div class="section-eyebrow">${esc(eyebrow)}</div>
    <h2 class="section-title">${esc(title)}</h2>
    ${sub ? `<p class="section-sub">${esc(sub)}</p>` : ""}
  </div>`;
}

function renderReportTabs(hasSecurity) {
  const tabs = [
    ["performance", "Performance"],
    ["crawlers", "Crawlers"],
    ["forms", "Forms"],
    ["index", "Index"],
    ["links", "Links"],
    ["seo", "SEO"],
    ["platform", "Platform"],
    ...(hasSecurity ? [["security", "Security"]] : []),
    ["findings", "Findings"],
  ];
  return `
  <div class="report-tabs" role="tablist" aria-label="Report sections">
    ${tabs.map(([id, label], i) => `<button type="button" class="report-tab${i === 0 ? " is-active" : ""}" role="tab" id="tab-btn-${id}" aria-controls="tab-${id}" aria-selected="${i === 0 ? "true" : "false"}" data-tab="${id}">${esc(label)}</button>`).join("")}
  </div>`;
}

function reportPanel(id, inner, active = false) {
  return `<section class="report-panel${active ? " is-active" : ""}" id="tab-${id}" role="tabpanel" aria-labelledby="tab-btn-${id}"${active ? "" : " hidden"}>${inner}</section>`;
}

function foldSection(title, sub, inner, open = false, id) {
  return `
  <details class="fold-section"${open ? " open" : ""}${id ? ` id="${esc(id)}"` : ""}>
    <summary class="fold-section__sum">
      <span><strong>${esc(title)}</strong>${sub ? `<span class="fold-section__sub">${esc(sub)}</span>` : ""}</span>
      <span class="fold-chevron" aria-hidden="true">▼</span>
    </summary>
    <div class="fold-section__body">${inner}</div>
  </details>`;
}

function heroHighlights(highlights) {
  if (!highlights?.length) return "";
  return `<div class="hero-highlights" style="grid-template-columns:repeat(${Math.min(highlights.length, 4)},1fr)">${highlights.map((h) => {
    const tone = h.tone === "good" ? "hl-chip--good" : h.tone === "bad" ? "hl-chip--bad" : "hl-chip--warn";
    return `<div class="hl-chip ${tone}"><span class="hl-chip__v">${esc(h.value)}</span><span class="hl-chip__l">${esc(h.label)}</span></div>`;
  }).join("")}</div>`;
}

function gradePanel(grade, overall, blocked) {
  const score = overall ?? 0;
  const color = scoreColor(score);
  const label = blocked ? "Unavailable" : scoreLabel(score, "overall");
  return `
  <div class="grade-panel">
    <div class="grade-panel__badge" style="border-color:${color}44;background:${color}12">
      <div class="grade-panel__letter" style="color:${color}">${blocked ? "—" : esc(grade || "—")}</div>
      <div class="grade-panel__meta">
        <div class="grade-panel__label">Overall grade</div>
        <div class="grade-panel__score" style="color:${color}">${blocked ? "—" : `${score}/100`}</div>
        <div class="grade-panel__status">${esc(label)}</div>
      </div>
    </div>
  </div>`;
}

function pagePathLabel(url) {
  try {
    const p = new URL(url).pathname.replace(/\/$/, "") || "";
    return p ? p : "Home";
  } catch {
    return url;
  }
}

function renderAffectedUrls(item) {
  const groups = item.affected_groups || [];
  const urls = item.affected_urls || [];
  if (groups.length) {
    return groups.map((g) => `
      <div class="fix-first__group">
        ${g.label ? `<div class="fix-first__group-label">${esc(String(g.label).slice(0, 100))}</div>` : ""}
        <ul class="fix-first__urls">
          ${(g.urls || []).map((u) => `<li><a href="${esc(u)}" target="_blank" rel="noopener"><span class="fix-first__path">${esc(pagePathLabel(u))}</span><span class="fix-first__full">${esc(u)}</span></a></li>`).join("")}
        </ul>
      </div>`).join("");
  }
  if (!urls.length) return "";
  return `<ul class="fix-first__urls">${urls.map((u) => `
    <li><a href="${esc(u)}" target="_blank" rel="noopener"><span class="fix-first__path">${esc(pagePathLabel(u))}</span><span class="fix-first__full">${esc(u)}</span></a></li>`).join("")}</ul>`;
}

function renderFixFirstSection(actionPlan) {
  const items = actionPlan || [];
  if (!items.length) return "";
  const rows = items.map((item) => {
    const detail = renderAffectedUrls(item);
    const urlCount = item.affected_urls?.length || 0;
    const countHint = urlCount > 1 ? `<span class="fix-first__count">${urlCount} pages</span>` : urlCount === 1 ? `<span class="fix-first__count">1 page</span>` : "";
    return `
    <details class="fix-first__item">
      <summary class="fix-first__sum">
        <span class="fix-first__check" aria-hidden="true"></span>
        <span class="fix-first__title">${esc(item.title)}</span>
        ${countHint}
        ${item.area ? `<span class="fix-first__area">${esc(item.area)}</span>` : ""}
        <span class="fix-first__chevron" aria-hidden="true">▼</span>
      </summary>
      <div class="fix-first__detail">
        <p class="fix-first__finding">${esc(humanizeTimings(item.finding || ""))}</p>
        ${item.recommendation ? `<p class="fix-first__rec"><strong>Fix:</strong> ${esc(humanizeTimings(item.recommendation))}</p>` : ""}
        ${detail ? `<div class="fix-first__pages"><div class="fix-first__pages-label">Affected pages</div>${detail}</div>` : ""}
      </div>
    </details>`;
  }).join("");
  return `
  <section class="fix-first" id="sec-fix-first">
    <div class="fix-first__head">
      <h2>Fix first</h2>
      <p>Priority checklist — click any item to see the pages involved.</p>
    </div>
    <div class="fix-first__list">${rows}</div>
  </section>`;
}

function statusBanner(execSummary, scannerHome) {
  if (!execSummary || execSummary.status === "complete") return "";
  return `
  <div class="status-banner">
    <div class="status-banner__icon">!</div>
    <div>
      <strong>${esc(execSummary.headline)}</strong>
      <p>${execSummary.paragraph}</p>
      <a class="status-banner__cta" href="https://brandbees.net/contact-us/" target="_blank" rel="noopener">Request a manual audit →</a>
    </div>
  </div>`;
}

/**
 * @param {object} result
 * @param {{ scannerHomeUrl?: string }} [opts]
 */
export function buildReportHtml(result, opts = {}) {
  const scannerHome = (opts.scannerHomeUrl || "https://scanner.brandbees.net").replace(/\/$/, "") + "/";
  const schemaByUrl = result.schema_by_url || buildSchemaByUrl(result.site_seo, result.url, result.structured_data);
  const lighthouse = result.lighthouse || buildLighthouseFallback(result);
  const actionPlan = buildActionPlan(result);
  const execSummary = buildExecutiveSummary(result, actionPlan);
  const seoTools = buildSeoToolsBundle(result);
  const blocked = execSummary.status && execSummary.status !== "complete";

  const scores = result.scores || {};
  const sev = result.issue_counts || {};
  const metrics = result.metrics || {};
  const issues = filterDisplayIssues(result.issues || [], result);
  const totalIssues = (sev.critical || 0) + (sev.high || 0) + (sev.medium || 0) + (sev.low || 0);
  const shot = screenshotUrl(result.url);

  const siteName = result.page_title || (() => {
    try { return new URL(result.url).hostname; } catch { return result.url; }
  })();

  const scoreMeta = {
    overall: { label: "Overall", href: "#sec-fix-first", hint: "Jump to priority fixes" },
    security: { label: "Security", href: "#tab-findings", hint: "Jump to security findings" },
    seo: { label: "On-page SEO", href: "#tab-seo", hint: "Jump to SEO analysis" },
    performance: { label: "Speed", href: "#tab-performance", hint: "Jump to load & Lighthouse" },
  };
  const scoreCards = ["overall", "security", "seo", "performance"].map((key) => {
    const val = scores[key] ?? 0;
    const color = scoreColor(val);
    const meta = scoreMeta[key];
    return `
    <a class="score-card score-card--lg score-card--link" href="${meta.href}" title="${esc(meta.hint)}">
      ${scoreRing(val, color, 128)}
      <div class="score-label">${esc(meta.label)}</div>
      <div class="score-sub" style="color:${color}">${esc(scoreLabel(val, key))}</div>
      <div class="score-card__go">View details →</div>
    </a>`;
  }).join("");

  const sevBoxes = [
    ["Critical", sev.critical || 0, "#b91c1c"],
    ["High", sev.high || 0, "#c2410c"],
    ["Medium", sev.medium || 0, "#92400e"],
    ["Low", sev.low || 0, "#1a5fb4"],
  ].map(([label, n, color]) => `
    <div style="text-align:center;padding:14px 6px;border-radius:12px;background:${color}10;border:1px solid ${color}33">
      <div style="font-size:1.9rem;font-weight:900;color:${color};line-height:1">${n}</div>
      <div style="font-size:11px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:.05em;margin-top:4px">${label}</div>
    </div>`).join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>Website Health Report — ${esc(siteName)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com"/>
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin/>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet"/>
  <style>${REPORT_CSS}</style>
</head>
<body>
  <div class="wrap">
    <header class="topbar">
      <img src="${esc(BRANDBEES_LOGO)}" alt="BrandBees" width="200" height="45"/>
      <div class="topbar-actions">
        <a class="btn-nav btn-nav--outline" href="${esc(result.report_url || "#")}" download="brandbees-health-report.html">Download report</a>
        <a class="btn-nav" href="${esc(scannerHome)}">Run another scan</a>
      </div>
    </header>

    ${statusBanner(execSummary, scannerHome)}

    <div class="hero">
      <div class="hero-main">
        <div class="eyebrow">Website Health Report</div>
        <h1 class="hero-title">${esc(execSummary.headline)}</h1>
        <div class="hero-narrative">${execSummary.paragraph}</div>
        ${heroHighlights(execSummary.highlights)}
      </div>
      <div class="hero-side">
        <div class="preview-title">${esc(siteName)}</div>
        <div class="preview-frame">
          ${shot
            ? `<img class="preview-img" id="site-snapshot" src="${esc(shot)}" alt="Preview of ${esc(siteName)}" loading="eager" decoding="async"/>`
            : `<div class="preview-img preview-img--empty">Preview unavailable</div>`}
        </div>
        <a class="preview-url" href="${esc(result.url)}" target="_blank" rel="noopener">${esc(result.url)}</a>
        ${gradePanel(result.grade, scores.overall, blocked)}
        <div class="meta-panel">
          <div class="issues-head">Issues · ${totalIssues} total</div>
          <div class="sev-row">${sevBoxes}</div>
        </div>
      </div>
    </div>

    ${!blocked ? `<div class="scores-row" id="sec-scores">${scoreCards}</div>` : ""}

    ${!blocked ? renderFixFirstSection(actionPlan) : ""}

    ${sectionHead("Action required", "Your priority action plan", "Security and SEO gaps first — what's costing you rankings and trust vs competitors.", "sec-action-head")}
    ${renderMajorIssuesSection({ ...result, action_plan: actionPlan })}

    ${renderReportTabs(Boolean(renderSecurityExtras(result)))}
    ${reportPanel("performance", `
    ${sectionHead("Performance", "Google Lighthouse", "Google’s speed and technical checks (separate from our On-page SEO score above).", "sec-lighthouse")}
    ${renderLighthouseSection(lighthouse)}
    <div class="metrics-row">
      <div class="metric-card"><div class="m-label">Time to first byte</div><div class="m-val">${formatSeconds(metrics.ttfb_ms)}</div></div>
      <div class="metric-card"><div class="m-label">Load time</div><div class="m-val">${formatSeconds(metrics.total_ms)}</div></div>
      <div class="metric-card"><div class="m-label">HTML size</div><div class="m-val">${metrics.html_kb ?? "—"}<span class="m-unit">KB</span></div></div>
      <div class="metric-card"><div class="m-label">Scripts</div><div class="m-val">${metrics.script_count ?? "—"}</div></div>
    </div>`, true)}
    ${reportPanel("crawlers", `
    ${sectionHead("Crawlers", "robots.txt, search engines & AI bots", "Who can fetch this site: Google and Bing, AI answer engines, and model-training bots. Crawl rules, not a noindex switch.", "sec-robots-head")}
    ${renderRobotsSection(result)}`)}
    ${reportPanel("forms", `
    ${sectionHead("Forms", "Contact forms", "HTML inspection only — we check fields, labels, and whether the form action URL exists. Nothing is submitted.", "sec-forms-head")}
    ${renderContactFormsSection(result)}`)}
    ${reportPanel("index", `
    ${sectionHead("Index", "Indexed pages", "Google site: sample, then a live check. Spam is flagged only when the fetched page confirms it.", "sec-indexed-head")}
    ${renderIndexedPagesSection(result)}`)}
    ${reportPanel("links", `
    ${sectionHead("Links", "Broken links", "Internal and external links are checked live. A 404 or 410 needs two matching GETs. A 500, 502, or 504 needs a delayed third GET.", "sec-links-head")}
    ${renderBrokenLinksSection(result)}`)}
    ${reportPanel("seo", `
    ${sectionHead("SEO", "On-page SEO & structured data", "BrandBees on-page audit — titles, meta, crawl, schema, and content (this is the On-page SEO meter above).", "sec-seo-head")}
    ${renderSeoToolsSection(seoTools)}
    ${renderSchemaByUrlSection(schemaByUrl)}
    ${foldSection("Page-by-page SEO report", "Expand each URL for highlights, schema, stats and fixes", renderPagesCollapsibleSection(result.site_seo))}
    ${foldSection("Homepage on-page checklist", "Full homepage SEO audit", renderSeoSection(result))}
    ${foldSection("Homepage schema (JSON-LD) detail", "Field-level structured data validation", renderSchemaSection(result.structured_data))}`)}
    ${reportPanel("platform", `
    ${sectionHead("Technology", "Platform, hosting & tracking", "CMS, plugins, theme, CDN, DNS, and analytics tags.", "sec-tech")}
    ${renderTechSection(result)}
    ${sectionHead("Updates", "Installed vs latest versions", "WordPress core, PHP, plugins, and themes compared with official latest releases.", "sec-updates-head")}
    ${renderUpdatesSection(result)}
    ${foldSection("Hosting & infrastructure", "CDN, origin, TLS, DNS records", renderHostingSection(result))}
    ${foldSection("Analytics & tracking", "Marketing tags in page source", renderTrackingSection(result.tracking) || '<p class="card-lead">No tracking data.</p>')}`)}
    ${renderSecurityExtras(result) ? reportPanel("security", foldSection("Security deep scan", "Malware, threat intel, plugin vulnerabilities", renderSecurityExtras(result), true)) : ""}
    ${reportPanel("findings", `
    ${sectionHead("Full audit log", "All findings", "Every issue from this scan, grouped by category — with what we found and how to fix it.", "sec-findings")}
    ${renderFindingsByCategory(issues)}`)}

    <section class="cta-band">
      <h2 style="font-size:1.5rem;font-weight:900;margin-bottom:10px;color:var(--brand-dark)">Let BrandBees fix this for you</h2>
      <p style="color:var(--muted);margin-bottom:22px;max-width:50ch;margin-left:auto;margin-right:auto">WordPress experts — security, speed, SEO, and schema — typically resolved within 48–72 hours.</p>
      <a class="cta-btn cta-btn--lg" href="https://brandbees.net/contact-us/" target="_blank" rel="noopener">Talk to BrandBees</a>
    </section>

    <footer class="footer">
      Report ${esc(result.scan_id || "")} · BrandBees Scanner ·
      <a href="https://brandbees.net/">brandbees.net</a>
    </footer>
  </div>
  <a class="btn-nav fab-scan" href="${esc(scannerHome)}">New scan</a>
  <script>
  (function(){
    var tabs = Array.prototype.slice.call(document.querySelectorAll('.report-tab'));
    var panels = Array.prototype.slice.call(document.querySelectorAll('.report-panel'));
    var hashMap = {
      'sec-lighthouse':'performance','tab-performance':'performance',
      'sec-robots-head':'crawlers','sec-robots':'crawlers','tab-crawlers':'crawlers',
      'sec-forms-head':'forms','tab-forms':'forms',
      'sec-indexed-head':'index','sec-indexed':'index','tab-index':'index',
      'sec-links-head':'links','tab-links':'links',
      'sec-seo-head':'seo','sec-seo-tools':'seo','sec-schema-url':'seo','sec-page-seo':'seo','tab-seo':'seo',
      'sec-tech':'platform','sec-updates-head':'platform','sec-updates':'platform','tab-platform':'platform',
      'tab-security':'security',
      'sec-findings':'findings','sec-findings-security':'findings','tab-findings':'findings'
    };
    function showTab(id, updateHash){
      if(!document.getElementById('tab-' + id)) id = 'performance';
      tabs.forEach(function(btn){
        var on = btn.getAttribute('data-tab') === id;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      panels.forEach(function(panel){
        var on = panel.id === 'tab-' + id;
        panel.classList.toggle('is-active', on);
        if(on) panel.removeAttribute('hidden');
        else panel.setAttribute('hidden', '');
      });
      if(updateHash) history.replaceState(null, '', '#tab-' + id);
    }
    tabs.forEach(function(btn){
      btn.addEventListener('click', function(){ showTab(btn.getAttribute('data-tab'), true); });
    });
    document.querySelectorAll('.inner-tab').forEach(function(btn){
      btn.addEventListener('click', function(){
        var id = btn.getAttribute('data-inner-tab');
        document.querySelectorAll('.inner-tab').forEach(function(other){
          var on = other === btn;
          other.classList.toggle('is-active', on);
          other.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        document.querySelectorAll('.inner-panel').forEach(function(panel){
          if(panel.getAttribute('data-inner-panel') === id) panel.removeAttribute('hidden');
          else panel.setAttribute('hidden', '');
        });
      });
    });
    function openFromHash(){
      var hash = (location.hash || '').replace('#','');
      if(!hash) return;
      var tab = hashMap[hash] || (hash.indexOf('tab-') === 0 ? hash.slice(4) : '');
      if(tab) showTab(tab, false);
      var el = document.getElementById(hash);
      if(el && el.tagName === 'DETAILS') el.open = true;
    }
    document.querySelectorAll('a[href^="#"]').forEach(function(a){
      a.addEventListener('click', function(){
        var hash = (a.getAttribute('href') || '').replace('#','');
        var tab = hashMap[hash] || (hash.indexOf('tab-') === 0 ? hash.slice(4) : '');
        if(tab) showTab(tab, false);
        var el = document.querySelector(a.getAttribute('href'));
        if(el && el.tagName === 'DETAILS') el.open = true;
      });
    });
    window.addEventListener('hashchange', openFromHash);
    openFromHash();
  })();
  </script>
</body>
</html>`;
}
