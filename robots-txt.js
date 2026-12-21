/**
 * robots.txt fetch + RFC 9309 analysis for search and AI-era crawlers.
 * Disallow is crawl control, not noindex. A bot-specific group does not inherit *.
 */

import { SCANNER_FETCH_HEADERS } from "./scanner-http.js";

const MAX_BYTES = 512 * 1024;
const PREVIEW_CHARS = 12000;

const FETCH_HEADER_SETS = [
  SCANNER_FETCH_HEADERS,
  { "user-agent": "BrandbeesScanner/1.0 (+https://scanner.brandbees.net)", accept: "text/plain,*/*" },
  { "user-agent": "Mozilla/5.0", accept: "text/plain,*/*" },
];

export const ROBOTS_BOTS = [
  { id: "googlebot", name: "Googlebot", family: "search", tokens: ["googlebot"], note: "Google Search" },
  { id: "bingbot", name: "Bingbot", family: "search", tokens: ["bingbot"], note: "Bing / Copilot index" },
  { id: "duckduckbot", name: "DuckDuckBot", family: "search", tokens: ["duckduckbot"], note: "DuckDuckGo" },
  { id: "yandex", name: "Yandex", family: "search", tokens: ["yandex", "yandexbot"], note: "Yandex Search" },
  { id: "baiduspider", name: "Baiduspider", family: "search", tokens: ["baiduspider"], note: "Baidu" },
  { id: "applebot", name: "Applebot", family: "search", tokens: ["applebot"], note: "Apple Search / Siri" },
  { id: "oai-searchbot", name: "OAI-SearchBot", family: "ai_search", tokens: ["oai-searchbot"], note: "ChatGPT Search citations" },
  { id: "chatgpt-user", name: "ChatGPT-User", family: "ai_search", tokens: ["chatgpt-user"], note: "ChatGPT live browsing" },
  { id: "perplexitybot", name: "PerplexityBot", family: "ai_search", tokens: ["perplexitybot"], note: "Perplexity answers" },
  { id: "claude-searchbot", name: "Claude-SearchBot", family: "ai_search", tokens: ["claude-searchbot"], note: "Claude search" },
  { id: "gptbot", name: "GPTBot", family: "ai_training", tokens: ["gptbot"], note: "OpenAI model training" },
  { id: "google-extended", name: "Google-Extended", family: "ai_training", tokens: ["google-extended"], note: "Gemini training opt-out" },
  { id: "applebot-extended", name: "Applebot-Extended", family: "ai_training", tokens: ["applebot-extended"], note: "Apple AI training" },
  { id: "claudebot", name: "ClaudeBot", family: "ai_training", tokens: ["claudebot", "anthropic-ai"], note: "Anthropic training" },
  { id: "ccbot", name: "CCBot", family: "ai_training", tokens: ["ccbot"], note: "Common Crawl" },
  { id: "bytespider", name: "Bytespider", family: "ai_training", tokens: ["bytespider"], note: "ByteDance / TikTok" },
  { id: "meta-externalagent", name: "Meta-ExternalAgent", family: "ai_training", tokens: ["meta-externalagent", "facebookbot"], note: "Meta AI" },
];

const ASSET_PATHS = [
  "/wp-content/themes/theme/style.css",
  "/wp-content/plugins/plugin/app.js",
  "/wp-includes/js/jquery/jquery.min.js",
  "/assets/app.css",
  "/static/js/main.js",
  "/css/style.css",
  "/js/app.js",
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function looksLikeHtml(body, contentType) {
  const ct = String(contentType || "").toLowerCase();
  if (ct.includes("text/html") || ct.includes("application/xhtml")) return true;
  const head = String(body || "").trim().slice(0, 400).toLowerCase();
  return head.startsWith("<!doctype html") || head.startsWith("<html") || head.includes("<html");
}

function looksLikeChallenge(body) {
  const lower = String(body || "").slice(0, 6000).toLowerCase();
  return ["sg-captcha", "just a moment", "cf-chl", "attention required", "checking your browser", "/cdn-cgi/challenge-platform/"]
    .some((m) => lower.includes(m));
}

function escapeRe(s) {
  return s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
}

function patternToRegExp(pattern) {
  let p = String(pattern || "");
  if (p && !p.startsWith("/") && !p.startsWith("*")) p = `/${p}`;
  let re = "";
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "*") re += ".*";
    else if (c === "$" && i === p.length - 1) re += "$";
    else re += escapeRe(c);
  }
  return new RegExp(`^${re}`);
}

function pathMatches(pattern, urlPath) {
  if (pattern == null || pattern === "") return false;
  try {
    return patternToRegExp(pattern).test(urlPath);
  } catch {
    return false;
  }
}

function normalizePath(urlPath) {
  const raw = String(urlPath || "/");
  if (!raw) return "/";
  return raw.startsWith("/") ? raw : `/${raw}`;
}

function agentMatchesBot(agent, bot) {
  const a = String(agent || "").trim().toLowerCase();
  if (!a || a === "*") return false;
  return bot.tokens.some((token) => {
    const t = token.toLowerCase();
    return t === a || t.startsWith(`${a}/`) || t.startsWith(`${a} `);
  });
}

function gradeFromScore(score) {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "F";
}

export function parseRobotsTxt(text) {
  const groups = [];
  const sitemaps = [];
  const errors = [];
  let current = null;
  const lines = String(text || "").split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    let line = raw;
    const hash = line.indexOf("#");
    if (hash >= 0) line = line.slice(0, hash);
    line = line.trim();
    if (!line) continue;

    const m = line.match(/^([A-Za-z][A-Za-z0-9-]*)\s*:\s*(.*)$/);
    if (!m) {
      errors.push({ line: i + 1, text: raw.trim(), reason: "unrecognized line" });
      continue;
    }
    const key = m[1].toLowerCase();
    const val = m[2].trim();

    if (key === "sitemap") {
      if (val) sitemaps.push(val);
      continue;
    }

    if (key === "user-agent") {
      if (!val) {
        errors.push({ line: i + 1, text: raw.trim(), reason: "empty user-agent" });
        continue;
      }
      if (!current || current.rules.length || current.crawl_delay != null) {
        current = { agents: [], rules: [], crawl_delay: null, start_line: i + 1 };
        groups.push(current);
      }
      current.agents.push(val);
      continue;
    }

    if (!current) {
      errors.push({ line: i + 1, text: raw.trim(), reason: "directive before user-agent" });
      continue;
    }

    if (key === "allow" || key === "disallow") {
      current.rules.push({ type: key, path: val, line: i + 1 });
      continue;
    }
    if (key === "crawl-delay") {
      current.crawl_delay = val;
      continue;
    }
  }

  return { groups, sitemaps, errors, line_count: lines.length };
}

function groupsForBot(parsed, bot) {
  const specific = parsed.groups.filter((g) => g.agents.some((a) => agentMatchesBot(a, bot)));
  if (specific.length) {
    return { source: "specific", groups: specific, inherited_star: false };
  }
  const star = parsed.groups.filter((g) => g.agents.some((a) => String(a).trim() === "*"));
  return { source: star.length ? "star" : "default-allow", groups: star, inherited_star: star.length > 0 };
}

export function evaluatePath(parsed, bot, urlPath) {
  const path = normalizePath(urlPath);
  const selected = groupsForBot(parsed, bot);
  const rules = selected.groups.flatMap((g) => g.rules);
  let winner = null;

  for (const rule of rules) {
    if (!rule.path) continue;
    if (!pathMatches(rule.path, path)) continue;
    if (!winner) {
      winner = rule;
      continue;
    }
    if (rule.path.length > winner.path.length) winner = rule;
    else if (rule.path.length === winner.path.length && rule.type === "allow") winner = rule;
  }

  const allowed = !winner || winner.type === "allow";
  return {
    path,
    allowed,
    group_source: selected.source,
    inherited_star: selected.inherited_star,
    agents: [...new Set(selected.groups.flatMap((g) => g.agents))],
    winning_rule: winner
      ? { type: winner.type, path: winner.path, line: winner.line, text: `${winner.type === "allow" ? "Allow" : "Disallow"}: ${winner.path}` }
      : null,
  };
}

function botById(id) {
  return ROBOTS_BOTS.find((b) => b.id === id);
}

function stanceFromBots(bots, family) {
  const rows = bots.filter((b) => b.family === family);
  const blocked = rows.filter((b) => !b.allowed_home);
  if (!rows.length) return { blocked: [], allowed: [], stance: "unknown" };
  if (blocked.length === 0) return { blocked, allowed: rows, stance: "open" };
  if (blocked.length === rows.length) return { blocked, allowed: [], stance: "closed" };
  return { blocked, allowed: rows.filter((b) => b.allowed_home), stance: "selective" };
}

export function analyzeRobotsTxt({
  fetchResult,
  siteRoot,
  homepagePath = "/",
  homepageNoindex = false,
  hasSitemap = false,
  sitemapUrl = null,
} = {}) {
  const url = fetchResult?.url || `${String(siteRoot || "").replace(/\/$/, "")}/robots.txt`;
  const exists = !!fetchResult?.exists;
  const parsed = exists ? parseRobotsTxt(fetchResult.body || "") : { groups: [], sitemaps: [], errors: [], line_count: 0 };
  const homePath = normalizePath(homepagePath);
  const issues = [];
  const risks = [];

  const pushRisk = (severity, title, detail) => {
    risks.push({ severity, title, detail });
  };

  if (!exists) {
    if (fetchResult?.is_html || fetchResult?.challenge) {
      issues.push({
        category: "seo",
        severity: "medium",
        title: "robots.txt is not a crawler file",
        evidence: `${url} returned HTML or a bot-challenge page instead of robots rules.`,
        recommendation: "Serve plain-text robots.txt at /robots.txt and allow crawlers to fetch it.",
      });
      pushRisk("medium", "robots.txt unreadable", "Crawlers received a web page or challenge instead of rules.");
    } else {
      issues.push({
        category: "seo",
        severity: "medium",
        title: "robots.txt not detected",
        evidence: `${url} was not reachable.`,
        recommendation: "Publish robots.txt and define crawler directives.",
      });
      pushRisk("medium", "robots.txt missing", "Search engines can still crawl, but they have no published crawl policy.");
    }
  }

  const bots = ROBOTS_BOTS.map((bot) => {
    const home = exists && !fetchResult.is_html ? evaluatePath(parsed, bot, homePath) : {
      path: homePath,
      allowed: true,
      group_source: exists ? "unparsed" : "missing-file",
      inherited_star: false,
      agents: [],
      winning_rule: null,
    };
    return {
      id: bot.id,
      name: bot.name,
      family: bot.family,
      note: bot.note,
      allowed_home: home.allowed,
      group_source: home.group_source,
      inherited_star: home.inherited_star,
      agents: home.agents,
      winning_rule: home.winning_rule,
      decision: home.allowed ? "allow" : "block",
    };
  });

  const google = bots.find((b) => b.id === "googlebot");
  const googleEval = exists && !fetchResult.is_html ? evaluatePath(parsed, botById("googlebot"), homePath) : null;
  const starHome = exists && !fetchResult.is_html
    ? evaluatePath(parsed, { id: "*", name: "*", family: "search", tokens: ["*"] }, homePath)
    : null;

  const blockedAssets = [];
  if (exists && !fetchResult.is_html && google?.allowed_home) {
    for (const assetPath of ASSET_PATHS) {
      const ev = evaluatePath(parsed, botById("googlebot"), assetPath);
      if (!ev.allowed) blockedAssets.push({ path: assetPath, rule: ev.winning_rule });
    }
  }

  const sitemapDeclared = parsed.sitemaps.length > 0;
  const host = (() => {
    try { return new URL(siteRoot || url).host; } catch { return ""; }
  })();
  const offHostSitemaps = parsed.sitemaps.filter((s) => {
    try { return new URL(s, siteRoot).host !== host; } catch { return false; }
  });

  if (exists && !fetchResult.is_html) {
    if (google && !google.allowed_home) {
      issues.push({
        category: "seo",
        severity: "high",
        title: "Googlebot blocked from homepage",
        evidence: google.winning_rule
          ? `Googlebot cannot fetch ${homePath}. Winning rule: ${google.winning_rule.text} (line ${google.winning_rule.line}).`
          : `Googlebot cannot fetch ${homePath}.`,
        recommendation: "Allow Googlebot to crawl the homepage. Disallow hides the page from crawling; it is not a noindex tag.",
      });
      pushRisk("high", "Googlebot blocked", "Google cannot crawl the homepage, so rankings and snippets can drop.");
    } else if (starHome && !starHome.allowed && google?.allowed_home) {
      pushRisk("low", "Default crawlers blocked", "User-agent: * disallows the homepage, but Googlebot has its own allow group.");
    }

    if (homepageNoindex && google && !google.allowed_home) {
      issues.push({
        category: "seo",
        severity: "high",
        title: "noindex hidden behind robots Disallow",
        evidence: "Homepage has noindex, and Googlebot is also disallowed from fetching it.",
        recommendation: "If the page must leave the index, allow Googlebot to crawl so it can see noindex. Disallow alone does not remove a URL from search.",
      });
      pushRisk("high", "noindex cannot be seen", "Googlebot is blocked, so the noindex tag may never be read.");
    }

    if (blockedAssets.length) {
      const sample = blockedAssets[0];
      issues.push({
        category: "seo",
        severity: "medium",
        title: "Googlebot blocked from CSS or JavaScript",
        evidence: `Googlebot cannot fetch ${sample.path}${sample.rule ? ` (${sample.rule.text}, line ${sample.rule.line})` : ""}. ${blockedAssets.length} asset path(s) blocked.`,
        recommendation: "Allow Googlebot to crawl CSS and JS so pages can be rendered and indexed correctly.",
      });
      pushRisk("medium", "Render files blocked", "Google needs CSS/JS to understand the page layout.");
    }

    if (hasSitemap && !sitemapDeclared) {
      issues.push({
        category: "seo",
        severity: "low",
        title: "Sitemap not listed in robots.txt",
        evidence: `${sitemapUrl || "sitemap.xml"} is reachable, but robots.txt has no Sitemap: line.`,
        recommendation: "Add a Sitemap: line with the full sitemap URL so crawlers can find it.",
      });
      pushRisk("low", "Sitemap not declared", "Crawlers may still find the sitemap, but robots.txt should point to it.");
    }

    if (offHostSitemaps.length) {
      issues.push({
        category: "seo",
        severity: "low",
        title: "robots.txt Sitemap points off-site",
        evidence: offHostSitemaps.slice(0, 3).join(", "),
        recommendation: "List sitemaps on this hostname unless a cross-host sitemap is intentional.",
      });
    }

    if (parsed.errors.length >= 3) {
      issues.push({
        category: "seo",
        severity: "low",
        title: "robots.txt has parse problems",
        evidence: `${parsed.errors.length} unrecognized line(s). First: line ${parsed.errors[0].line} (${parsed.errors[0].reason}).`,
        recommendation: "Use User-agent, Allow, Disallow, and Sitemap lines. Put comments on their own lines or after #.",
      });
    }

    const otherSearchBlocked = bots.filter((b) => b.family === "search" && b.id !== "googlebot" && !b.allowed_home);
    if (otherSearchBlocked.length && google?.allowed_home) {
      issues.push({
        category: "seo",
        severity: "low",
        title: "Other search crawlers blocked",
        evidence: `${otherSearchBlocked.map((b) => b.name).join(", ")} cannot fetch ${homePath}.`,
        recommendation: "Allow major search crawlers unless you intentionally want to stay out of that engine.",
      });
      pushRisk("low", "Some search engines blocked", `${otherSearchBlocked.map((b) => b.name).join(", ")} cannot crawl the homepage.`);
    }

    const aiSearch = stanceFromBots(bots, "ai_search");
    if (aiSearch.blocked.length) {
      issues.push({
        category: "seo",
        severity: "low",
        title: "AI search crawlers blocked",
        evidence: `${aiSearch.blocked.map((b) => b.name).join(", ")} cannot fetch ${homePath}.`,
        recommendation: "If you want citations in ChatGPT, Perplexity, or Claude search, allow those crawlers. Blocking model-training bots is a separate choice.",
      });
      pushRisk("low", "AI search visibility limited", "Answer engines that respect robots.txt may skip this site.");
    }
  }

  let crawlScore = 100;
  if (!exists) crawlScore = fetchResult?.reachable ? 28 : 42;
  else if (fetchResult.is_html || fetchResult.challenge) crawlScore = 22;
  else {
    if (google && !google.allowed_home) crawlScore -= 55;
    else {
      const otherBlocked = bots.filter((b) => b.family === "search" && b.id !== "googlebot" && !b.allowed_home).length;
      if (otherBlocked) crawlScore -= Math.min(12, otherBlocked * 4);
    }
    if (blockedAssets.length) crawlScore -= 18;
    if (hasSitemap && !sitemapDeclared) crawlScore -= 8;
    if (parsed.errors.length) crawlScore -= Math.min(10, parsed.errors.length * 2);
    if (!parsed.groups.length) crawlScore -= 6;
  }
  crawlScore = Math.max(0, Math.min(100, crawlScore));

  const searchStance = exists && !fetchResult?.is_html ? stanceFromBots(bots, "search") : { stance: "unknown", blocked: [] };
  const aiSearchStance = exists && !fetchResult?.is_html ? stanceFromBots(bots, "ai_search") : { stance: "unknown", blocked: [] };
  const trainingStance = exists && !fetchResult?.is_html ? stanceFromBots(bots, "ai_training") : { stance: "unknown", blocked: [] };

  let aiScore = 100;
  if (!exists || fetchResult?.is_html) aiScore = 50;
  else {
    aiScore -= aiSearchStance.blocked.length * 18;
    if (searchStance.blocked.some((b) => b.id === "googlebot" || b.id === "bingbot")) aiScore -= 20;
  }
  aiScore = Math.max(0, Math.min(100, aiScore));

  const trainingPolicy = trainingStance.stance === "closed"
    ? "opted_out"
    : trainingStance.stance === "selective"
      ? "mixed"
      : trainingStance.stance === "open"
        ? "open"
        : "unknown";

  const preview = exists ? String(fetchResult.body || "").slice(0, PREVIEW_CHARS) : "";

  return {
    url,
    fetched_url: fetchResult?.final_url || url,
    status: fetchResult?.status ?? null,
    reachable: !!fetchResult?.reachable,
    exists,
    is_html: !!fetchResult?.is_html,
    challenge: !!fetchResult?.challenge,
    content_type: fetchResult?.content_type || null,
    bytes: fetchResult?.bytes ?? 0,
    parse_ok: exists && !fetchResult?.is_html && parsed.errors.length < 8,
    homepage_path: homePath,
    groups: parsed.groups.map((g) => ({
      agents: g.agents,
      crawl_delay: g.crawl_delay,
      start_line: g.start_line,
      rules: g.rules,
    })),
    sitemaps: parsed.sitemaps,
    sitemap_declared: sitemapDeclared,
    parse_errors: parsed.errors.slice(0, 20),
    crawl_health: {
      score: crawlScore,
      grade: gradeFromScore(crawlScore),
      googlebot_home: google?.allowed_home ?? null,
      assets_blocked: blockedAssets.length > 0,
      blocked_assets: blockedAssets.slice(0, 6),
    },
    ai_visibility: {
      score: aiScore,
      grade: gradeFromScore(aiScore),
      search_stance: searchStance.stance,
      ai_search_stance: aiSearchStance.stance,
      training_policy: trainingPolicy,
      note: trainingPolicy === "opted_out"
        ? "Training bots are blocked. That is a policy choice and does not by itself hurt Google rankings."
        : aiSearchStance.stance === "closed"
          ? "AI search crawlers are blocked, so answer engines may not cite this site."
          : "Search and AI citation crawlers can read robots.txt rules for this host.",
    },
    bots,
    risks,
    issues,
    raw_preview: preview,
    notes: [
      "Disallow stops crawling. It does not remove a URL from Google if other pages link to it.",
      "A bot-specific group does not inherit User-agent: * rules.",
      "Longest matching Allow/Disallow wins. On a tie, Allow wins.",
    ],
  };
}

export async function fetchRobotsTxt(robotsUrl) {
  let last = {
    url: robotsUrl,
    reachable: false,
    exists: false,
    status: null,
    body: "",
    bytes: 0,
    content_type: null,
    final_url: robotsUrl,
    is_html: false,
    challenge: false,
    error: null,
  };

  for (let attempt = 1; attempt <= 3; attempt++) {
    let sawNotFound = false;
    for (const headers of FETCH_HEADER_SETS) {
      try {
        const r = await fetch(robotsUrl, { method: "GET", redirect: "follow", headers });
        const status = r.status;
        const contentType = r.headers.get("content-type") || "";
        const buf = await r.arrayBuffer();
        const bytes = buf.byteLength;
        const body = new TextDecoder("utf-8").decode(buf.slice(0, MAX_BYTES));
        last = {
          url: robotsUrl,
          reachable: status > 0,
          exists: false,
          status,
          body,
          bytes,
          content_type: contentType || null,
          final_url: r.url || robotsUrl,
          is_html: looksLikeHtml(body, contentType),
          challenge: status === 202 || looksLikeChallenge(body),
          error: null,
        };

        if (status === 404 || status === 410) {
          sawNotFound = true;
          continue;
        }
        if (status === 202 || status >= 500 || status === 520) continue;
        if (status >= 200 && status < 400) {
          if (last.challenge || (last.is_html && !/user-agent\s*:/i.test(body))) {
            continue;
          }
          last.exists = true;
          return last;
        }
      } catch (e) {
        last.error = e && e.message ? e.message : "fetch_failed";
      }
    }
    if (sawNotFound && attempt === 3) {
      last.reachable = true;
      last.exists = false;
      return last;
    }
    if (attempt < 3) await sleep(400 * attempt);
  }

  return last;
}
