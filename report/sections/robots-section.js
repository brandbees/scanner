import { esc, scoreColor } from "../helpers.js";

const FAMILY_META = {
  search: { title: "Search engines", blurb: "Classic index crawlers. Blocking these can hide pages from Google, Bing, and others." },
  ai_search: { title: "AI search & answers", blurb: "Crawlers that fetch pages so ChatGPT, Perplexity, and Claude can cite you." },
  ai_training: { title: "AI training", blurb: "Model-training bots. Blocking them is a policy choice, not an automatic SEO fail." },
};

function meter(label, score, hint) {
  const n = Number.isFinite(score) ? score : 0;
  const color = scoreColor(n);
  return `
    <div class="robots-meter">
      <div class="robots-meter__k">${esc(label)}</div>
      <div class="robots-meter__n" style="color:${color}">${n}<span>/100</span></div>
      <div class="robots-meter__h">${esc(hint || "")}</div>
    </div>`;
}

function botCell(bot) {
  const open = bot.allowed_home !== false;
  const rule = bot.winning_rule
    ? `${bot.winning_rule.text} · line ${bot.winning_rule.line}`
    : bot.group_source === "missing-file"
      ? "No robots.txt — default allow"
      : "No matching rule — default allow";
  return `
    <article class="robots-bot ${open ? "robots-bot--open" : "robots-bot--shut"}">
      <div class="robots-bot__top">
        <strong>${esc(bot.name)}</strong>
        <span class="robots-bot__state">${open ? "Can crawl" : "Blocked"}</span>
      </div>
      <div class="robots-bot__note">${esc(bot.note || "")}</div>
      <div class="robots-bot__rule">${esc(rule)}</div>
    </article>`;
}

function lane(family, bots) {
  const meta = FAMILY_META[family];
  const rows = (bots || []).filter((b) => b.family === family);
  if (!rows.length) return "";
  const blocked = rows.filter((b) => b.allowed_home === false).length;
  return `
    <div class="robots-lane">
      <div class="robots-lane__head">
        <div>
          <div class="robots-lane__title">${esc(meta.title)}</div>
          <p class="robots-lane__blurb">${esc(meta.blurb)}</p>
        </div>
        <span class="tag ${blocked ? "tag--warn" : "tag--ok"}">${blocked ? `${blocked} blocked` : "All allowed"}</span>
      </div>
      <div class="robots-bots">${rows.map(botCell).join("")}</div>
    </div>`;
}

export function renderRobotsSection(result) {
  const robots = result.robots_txt;
  if (!robots) {
    return `<div class="card robots-board"><p class="card-lead">robots.txt analysis was not available for this scan.</p></div>`;
  }

  const crawl = robots.crawl_health || {};
  const ai = robots.ai_visibility || {};
  const risks = robots.risks || [];
  const sitemaps = robots.sitemaps || [];
  const preview = robots.raw_preview || "";

  const statusTag = !robots.reachable
    ? `<span class="tag tag--bad">Unreachable</span>`
    : robots.is_html || robots.challenge
      ? `<span class="tag tag--bad">Not a robots file</span>`
      : robots.exists
        ? `<span class="tag tag--ok">Found</span>`
        : `<span class="tag tag--warn">Missing</span>`;

  return `
  <div class="card robots-board" id="sec-robots">
    <div class="robots-board__head">
      <div>
        <div class="robots-board__file"><a href="${esc(robots.url)}" target="_blank" rel="noopener">${esc(robots.url)}</a></div>
        <p class="robots-board__lead">We fetch robots.txt, apply Google-style matching, and test the homepage against search crawlers and AI bots.</p>
      </div>
      ${statusTag}
    </div>

    <div class="robots-meters">
      ${meter("Crawl access", crawl.score, crawl.googlebot_home === false ? "Googlebot cannot fetch the homepage" : "Homepage crawl path for search engines")}
      ${meter("AI visibility", ai.score, ai.note || "Citation crawlers vs training bots")}
    </div>

    <p class="robots-note">Disallow stops a crawler from fetching a URL. It does not work like noindex. A bot with its own group ignores User-agent: *.</p>

    ${lane("search", robots.bots)}
    ${lane("ai_search", robots.bots)}
    ${lane("ai_training", robots.bots)}

    <div class="robots-split">
      <div>
        <div class="robots-lane__title">Sitemap lines</div>
        ${sitemaps.length
          ? `<ul class="robots-sitemaps">${sitemaps.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>`
          : `<p class="muted">No Sitemap: line in robots.txt.</p>`}
      </div>
      <div>
        <div class="robots-lane__title">Risk readout</div>
        ${risks.length
          ? `<ul class="robots-risks">${risks.map((r) => `<li><strong>${esc(r.title)}</strong><span>${esc(r.detail)}</span></li>`).join("")}</ul>`
          : `<p class="muted">No crawl or AI-visibility risks stood out in robots.txt.</p>`}
      </div>
    </div>

    ${preview ? `
    <details class="robots-raw">
      <summary>robots.txt source</summary>
      <pre class="robots-file">${esc(preview)}</pre>
    </details>` : ""}
  </div>`;
}
