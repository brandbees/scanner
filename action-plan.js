/**
 * Builds the prioritized action plan + executive summary consumed by both the
 * JSON API and the HTML report. Central place for "what does this site need".
 */

function esc(v) {
  return String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function htmlToPlain(html) {
  return String(html || "")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, " ")
    .replace(/<(br|p|div|li)\b[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

const SEV_WEIGHT = { critical: 100, high: 70, medium: 40, low: 15 };

// Sales priority: security & SEO fears drive conversions — performance comes after.
const CATEGORY_TIER = { malware: 50, security: 45, seo: 40, other: 15, performance: 5 };

// Impact / effort criteria per issue category — drives the ROI ordering.
const CATEGORY_META = {
  security: { area: "Security", impact: "high", effort: "medium", service: "https://brandbees.net/wordpress-services/malware-removal/" },
  malware: { area: "Security", impact: "critical", effort: "medium", service: "https://brandbees.net/wordpress-services/malware-removal/" },
  performance: { area: "Performance", impact: "high", effort: "medium", service: "https://brandbees.net/wordpress-services/performance-optimization/" },
  seo: { area: "SEO", impact: "high", effort: "low", service: "https://brandbees.net/wordpress-services/seo-services/" },
  other: { area: "General", impact: "medium", effort: "low", service: "https://brandbees.net/contact-us/" },
};

function priorityScore(issue) {
  const sev = SEV_WEIGHT[issue.severity] ?? 10;
  const meta = CATEGORY_META[issue.category] || CATEGORY_META.other;
  const tier = CATEGORY_TIER[issue.category] ?? CATEGORY_TIER.other;
  const impactBoost = meta.impact === "critical" ? 20 : meta.impact === "high" ? 12 : 4;
  const effortBoost = meta.effort === "low" ? 8 : meta.effort === "medium" ? 4 : 0;
  return tier + sev + impactBoost + effortBoost;
}

/** Shared sort: security/SEO first, then severity-weighted score. */
export function sortIssuesForPriority(issues) {
  return [...issues].sort((a, b) => {
    const tierA = CATEGORY_TIER[a.category] ?? CATEGORY_TIER.other;
    const tierB = CATEGORY_TIER[b.category] ?? CATEGORY_TIER.other;
    if (tierB !== tierA) return tierB - tierA;
    return priorityScore(b) - priorityScore(a);
  });
}

function uniqueUrls(urls) {
  const seen = new Set();
  const out = [];
  for (const u of urls || []) {
    if (!u) continue;
    let key = u;
    try {
      const x = new URL(u);
      x.hash = "";
      let s = x.toString();
      if (x.search === "" && x.pathname !== "/" && s.endsWith("/")) s = s.slice(0, -1);
      key = s.toLowerCase();
    } catch { /* keep raw */ }
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(u);
  }
  return out;
}

/** Resolve page URLs for an issue (from issue fields or site_seo crawl data). */
function resolveAffectedUrls(issue, result) {
  // Duplicates must come from real multi-page groups only (never a single URL listed twice).
  if (/^Duplicate (page titles|meta descriptions)/i.test(issue.title)) {
    return resolveAffectedGroups(issue, result).flatMap((g) => g.urls || []);
  }

  let urls = issue.affected_urls?.length ? issue.affected_urls : null;
  const cp = result.site_seo?.cross_page;
  const home = result.url ? [result.url] : [];
  if (!urls) {
    if (!cp) return home;
    switch (issue.title) {
      case "Multiple pages missing meta descriptions":
        urls = cp.missing_meta_pages || [];
        break;
      case "Multiple pages missing H1 headings":
        urls = cp.missing_h1_pages || [];
        break;
      case "Noindex pages detected in crawl":
        urls = cp.noindex_pages || [];
        break;
      case "Broken internal links detected":
      case "Confirmed broken links found":
        urls = (result.broken_links?.broken || []).map((b) => b.url).filter(Boolean);
        if (!urls.length) urls = (cp.broken_links || []).map((b) => b.broken_url || b.found_on).filter(Boolean);
        break;
      case "Canonical URL inconsistencies found":
        urls = (result.site_seo?.pages || [])
          .filter((p) => (p.issues || []).some((c) => /canonical/i.test(c)))
          .map((p) => p.url);
        break;
      default:
        urls = home;
    }
  }
  return uniqueUrls(urls);
}

function resolveAffectedGroups(issue, result) {
  const groups = issue.affected_groups?.length
    ? issue.affected_groups
    : (() => {
        const cp = result.site_seo?.cross_page;
        if (!cp) return [];
        if (issue.title === "Duplicate page titles across multiple pages") {
          return (cp.duplicate_titles || []).map((d) => ({ label: d.title, urls: d.urls || [] }));
        }
        if (issue.title === "Duplicate meta descriptions across multiple pages") {
          return (cp.duplicate_meta_descriptions || []).map((d, i) => ({
            label: `Shared meta pattern ${i + 1}`,
            urls: d.urls || [],
          }));
        }
        return [];
      })();

  // Drop groups that only list one unique page (false "duplicates").
  return groups
    .map((g) => ({ label: g.label, urls: uniqueUrls(g.urls) }))
    .filter((g) => g.urls.length > 1);
}

/** Drop false-positive duplicate issues (same page listed twice under one title). */
export function filterDisplayIssues(issues, result) {
  return (issues || []).filter((issue) => {
    if (!/^Duplicate (page titles|meta descriptions)/i.test(issue.title)) return true;
    // Only real when at least one title/meta is shared by 2+ distinct pages.
    return resolveAffectedGroups(issue, result).length > 0;
  });
}

/**
 * @param {object} result partially-built scan result (needs issues, scores, metrics, etc.)
 * @returns {Array<object>} ordered action items
 */
export function buildActionPlan(result) {
  const issues = filterDisplayIssues(result.issues || [], result);
  const seen = new Set();
  const items = [];

  for (const issue of issues) {
    if (seen.has(issue.title)) continue;
    seen.add(issue.title);
    const meta = CATEGORY_META[issue.category] || CATEGORY_META.other;
    const affected_urls = resolveAffectedUrls(issue, result);
    const affected_groups = resolveAffectedGroups(issue, result);
    items.push({
      title: issue.title,
      area: meta.area,
      category: issue.category || "other",
      severity: issue.severity || "medium",
      impact: meta.impact,
      effort: meta.effort,
      priority_score: priorityScore(issue),
      finding: issue.evidence || issue.recommendation || "Detected during automated scan.",
      recommendation: issue.recommendation || "Our team can resolve this.",
      service_url: meta.service,
      affected_urls,
      affected_groups,
    });
  }

  items.sort((a, b) => {
    const tierA = CATEGORY_TIER[a.category] ?? CATEGORY_TIER.other;
    const tierB = CATEGORY_TIER[b.category] ?? CATEGORY_TIER.other;
    if (tierB !== tierA) return tierB - tierA;
    return b.priority_score - a.priority_score;
  });
  return items.map((it, idx) => ({ rank: idx + 1, ...it }));
}

function fmtList(arr, max = 3) {
  const a = arr.slice(0, max);
  if (a.length === 0) return "";
  if (a.length === 1) return a[0];
  return `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;
}

/**
 * Human narrative + structured highlights for the hero + API.
 * @param {object} result
 * @param {Array<object>} actionPlan
 */
export function buildExecutiveSummary(result, actionPlan) {
  const scores = result.scores || {};
  const sev = result.issue_counts || {};
  const site = result.site_seo?.summary;
  const tech = result.tech_detected;
  const status = result.scan_status || "complete";

  const siteNameRaw = result.page_title || (() => {
    try { return new URL(result.url).hostname; } catch { return result.url; }
  })();
  const siteName = esc(siteNameRaw);

  if (status !== "complete") {
    const paragraph =
      status === "placeholder"
        ? `<p>${siteName} does not appear to have a live, published website yet.</p><p>${esc(result.site_readiness?.message || "We detected a placeholder, parking, or unpublished builder page instead of real business content.")}</p><p>Graded SEO and security scores are withheld — there is nothing meaningful to audit until a real site is published.</p>`
        : status === "blocked"
        ? `<p>We attempted a full audit of ${siteName}, but the site is behind bot protection that blocked automated access.</p><p>Results below are limited to what we could verify from outside — DNS, TLS, and blacklist checks. A complete audit needs the scanner allow-listed, or a manual review by our team.</p>`
        : `<p>We could not reach ${siteName} during this scan.</p><p>Only network-level and blacklist checks completed. Please verify the site is publicly reachable and re-run, or let our team investigate.</p>`;
    return {
      headline: status === "placeholder"
        ? "No live website — placeholder or unpublished page"
        : status === "blocked"
          ? "Partial audit — site is bot-protected"
          : "Partial audit — site unreachable",
      paragraph,
      highlights: [],
      top_priorities: (actionPlan || []).slice(0, 3).map((a) => a.title),
      grade: result.grade || null,
      status,
    };
  }

  const critical = sev.critical || 0;
  const high = sev.high || 0;
  const totalMajor = critical + high;
  const topTitles = (actionPlan || []).slice(0, 3).map((a) => a.title);

  const weakest = ["security", "seo", "performance"]
    .map((k) => ({ k, v: scores[k] ?? 100 }))
    .sort((a, b) => a.v - b.v)[0];
  const riskLabels = { security: "security", malware: "security", seo: "SEO visibility", performance: "site speed" };
  const topMajor = (actionPlan || []).find((a) => a.severity === "critical" || a.severity === "high")
    || (result.issues || []).find((i) => i.severity === "critical" || i.severity === "high");
  const riskKey = totalMajor > 0
    ? (topMajor?.category || (actionPlan || [])[0]?.category || weakest.k)
    : weakest.k;
  const weakestLabel = riskLabels[riskKey] || riskLabels[weakest.k];

  const gradeWord =
    (scores.overall ?? 0) >= 90 ? "excellent" :
    (scores.overall ?? 0) >= 80 ? "solid" :
    (scores.overall ?? 0) >= 70 ? "fair" : "at-risk";

  const paras = [];
  paras.push(
    `${siteName} earned an overall score of <strong>${scores.overall ?? "—"} out of 100</strong> — a <strong>${gradeWord}</strong> result for this audit.`,
  );
  if (totalMajor > 0) {
    paras.push(
      `We found <mark>${totalMajor} high-impact issue${totalMajor > 1 ? "s" : ""}</mark> that ${totalMajor > 1 ? "are" : "is"} likely costing you traffic, trust, or conversions${weakestLabel ? `. Most of the risk sits in <strong>${weakestLabel}</strong>` : ""}.`,
    );
  } else {
    paras.push(`No critical or high-severity issues showed up. The best next step is refining <strong>${weakestLabel}</strong> so you stay ahead of competitors.`);
  }
  if (topTitles.length) {
    paras.push(`We recommend starting with <strong>${esc(fmtList(topTitles))}</strong> — these deliver the fastest wins.`);
  }
  if (site?.pages_crawled) {
    paras.push(
      `Our crawl reviewed <strong>${site.pages_crawled} pages</strong>${site.pages_noindex ? ` and found <mark>${site.pages_noindex} hidden from Google</mark>` : ""}.`,
    );
  }
  if (tech?.cms) {
    paras.push(
      `The site runs on <strong>${esc(tech.cms)}</strong>${tech.wordpress?.plugins?.length ? ` with ${tech.wordpress.plugins.length} active plugins` : ""}.`,
    );
  }

  const highlights = [];
  highlights.push({ label: "Overall grade", value: `${result.grade || "—"} · ${scores.overall ?? "—"}/100`, tone: (scores.overall ?? 0) >= 80 ? "good" : (scores.overall ?? 0) >= 60 ? "warn" : "bad" });
  highlights.push({ label: "High-impact issues", value: String(totalMajor), tone: totalMajor === 0 ? "good" : totalMajor <= 2 ? "warn" : "bad" });
  if (result.lighthouse?.mobile?.scores?.performance != null) {
    const p = result.lighthouse.mobile.scores.performance;
    highlights.push({ label: "Mobile speed score", value: `${p}/100`, tone: p >= 90 ? "good" : p >= 50 ? "warn" : "bad" });
  }
  if (site?.pages_crawled) {
    highlights.push({ label: "Pages analyzed", value: String(site.pages_crawled), tone: "good" });
  }

  const paragraphHtml = paras.map((p) => `<p>${p}</p>`).join("");

  return {
    headline: totalMajor > 0
      ? ((actionPlan || [])[0]?.category === "seo")
        ? `${totalMajor} priority fix${totalMajor > 1 ? "es" : ""} — SEO gaps may be handing traffic to competitors`
        : `${totalMajor} priority fix${totalMajor > 1 ? "es" : ""} to protect rankings & trust`
      : `Your site is healthy — here's how to make it exceptional`,
    paragraph: paragraphHtml,
    paragraph_plain: htmlToPlain(paragraphHtml),
    highlights,
    top_priorities: topTitles,
    grade: result.grade || null,
    status,
  };
}
