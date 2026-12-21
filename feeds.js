// Open-source threat intelligence feeds (no API key required).
//
// Sources:
//   - URLhaus (abuse.ch)        https://urlhaus.abuse.ch/downloads/csv_recent/
//   - OpenPhish public feed     https://openphish.com/feed.txt
//   - ThreatFox (abuse.ch)      https://threatfox.abuse.ch/export/json/recent/
//   - botvrij.eu domains        https://www.botvrij.eu/data/ioc/domain.txt
//   - Malware Domain List       https://www.malwaredomainlist.com/hostslist/hosts.txt
//
// All feeds are downloaded on startup and refreshed every 6 hours, then
// persisted to /data/feeds/ inside the container so a restart does not lose
// them. If a refresh fails, the previously cached copy keeps serving lookups.

import { promises as fs } from "fs";
import path from "path";

const FEEDS_DIR = process.env.FEEDS_DIR || "/data/feeds";
const REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6h
const FETCH_TIMEOUT_MS = 30_000;
const MAX_FEED_BYTES = 50 * 1024 * 1024; // 50 MB safety cap

const URLHAUS_URL     = "https://urlhaus.abuse.ch/downloads/csv_recent/";
const OPENPHISH_URL   = "https://openphish.com/feed.txt";
const THREATFOX_URL   = "https://threatfox.abuse.ch/export/json/recent/";
const BOTVRIJ_URL     = "https://www.botvrij.eu/data/ioclist.domain";
const MALDOMAIN_URL   = "https://phishing.army/download/phishing_army_blocklist.txt";

const STATE = {
  urlhaus: {
    hosts: new Set(),
    urls: new Map(),       // normalized url -> { url, threat, dateAdded }
    lastRefreshMs: 0,
    lastError: null,
    sourceLabel: "URLhaus (abuse.ch)",
    homepage: "https://urlhaus.abuse.ch/",
  },
  openphish: {
    hosts: new Set(),
    urls: new Map(),       // normalized url -> { url, addedAt }
    lastRefreshMs: 0,
    lastError: null,
    sourceLabel: "OpenPhish",
    homepage: "https://openphish.com/",
  },
  threatfox: {
    hosts: new Set(),
    urls: new Map(),       // normalized url -> { url, threat, malware_family }
    lastRefreshMs: 0,
    lastError: null,
    sourceLabel: "ThreatFox (abuse.ch)",
    homepage: "https://threatfox.abuse.ch/",
  },
  botvrij: {
    hosts: new Set(),
    urls: new Map(),
    lastRefreshMs: 0,
    lastError: null,
    sourceLabel: "botvrij.eu",
    homepage: "https://www.botvrij.eu/",
  },
  maldomain: {
    hosts: new Set(),
    urls: new Map(),
    lastRefreshMs: 0,
    lastError: null,
    sourceLabel: "Phishing Army",
    homepage: "https://phishing.army/",
  },
};

function normHost(h) {
  return String(h || "").toLowerCase().replace(/^www\./, "").trim();
}

function safeUrl(u) {
  try {
    const url = new URL(u);
    return url;
  } catch {
    return null;
  }
}

function normUrl(u) {
  const url = safeUrl(u);
  if (!url) return null;
  // Drop fragment and trailing slash for comparison.
  url.hash = "";
  let s = url.toString();
  if (s.endsWith("/")) s = s.slice(0, -1);
  return s.toLowerCase();
}

async function ensureDir() {
  await fs.mkdir(FEEDS_DIR, { recursive: true });
}

async function atomicWrite(filePath, content) {
  const tmp = `${filePath}.tmp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  await fs.writeFile(tmp, content, "utf8");
  await fs.rename(tmp, filePath);
}

async function readCachedText(filePath) {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch {
    return null;
  }
}

async function fetchWithTimeout(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: ctrl.signal,
      headers: {
        "user-agent": "BrandbeesScanner/1.0 (+https://scanner.brandbees.net) feeds-fetcher",
        accept: "text/csv, text/plain, */*;q=0.1",
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const reader = res.body && typeof res.body.getReader === "function" ? res.body.getReader() : null;
    if (!reader) {
      const txt = await res.text();
      if (txt.length > MAX_FEED_BYTES) throw new Error("feed exceeds size cap");
      return txt;
    }
    const chunks = [];
    let total = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_FEED_BYTES) throw new Error("feed exceeds size cap");
      chunks.push(value);
    }
    return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
  } finally {
    clearTimeout(t);
  }
}

// Parse the URLhaus "csv_recent" CSV. Format (after header lines starting with `#`):
//   "id","dateadded","url","url_status","last_online","threat","tags","urlhaus_link","reporter"
function parseUrlhausCsv(text) {
  const hosts = new Set();
  const urls = new Map();
  const lines = String(text || "").split(/\r?\n/);
  for (const raw of lines) {
    if (!raw || raw.startsWith("#")) continue;
    // Naive CSV split on `","` boundaries since fields are double-quoted.
    const trimmed = raw.startsWith('"') ? raw.slice(1) : raw;
    const fields = trimmed.split('","').map((f) => f.replace(/"$/, ""));
    if (fields.length < 6) continue;
    const dateAdded = fields[1];
    const url = fields[2];
    const status = (fields[3] || "").toLowerCase();
    const threat = fields[5] || "malware_download";
    if (!url || !/^https?:\/\//i.test(url)) continue;
    if (status && status !== "online" && status !== "unknown") continue;
    const u = safeUrl(url);
    if (!u) continue;
    const host = normHost(u.hostname);
    if (host) hosts.add(host);
    const key = normUrl(url);
    if (key) urls.set(key, { url, threat, dateAdded });
  }
  return { hosts, urls };
}

function parseOpenPhishTxt(text) {
  const hosts = new Set();
  const urls = new Map();
  const lines = String(text || "").split(/\r?\n/);
  for (const raw of lines) {
    const url = raw.trim();
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const u = safeUrl(url);
    if (!u) continue;
    const host = normHost(u.hostname);
    if (host) hosts.add(host);
    const key = normUrl(url);
    if (key) urls.set(key, { url, addedAt: new Date().toISOString() });
  }
  return { hosts, urls };
}

// ThreatFox exports a JSON object where keys are IOC IDs and values are arrays
// of IOC objects. Each IOC has ioc_type, ioc, threat_type, malware, malware_printable.
function parseThreatFoxJson(text) {
  const hosts = new Set();
  const urls = new Map();
  try {
    const data = JSON.parse(text);
    // ThreatFox recent export: object keyed by ID, each value is an array of IOC entries.
    // Field name is ioc_value (not ioc).
    const items = Array.isArray(data) ? data : Object.values(data).flat();
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const iocType = String(item.ioc_type || "").toLowerCase();
      // ThreatFox uses ioc_value for the actual IOC string
      const ioc = String(item.ioc_value || item.ioc || "").trim();
      if (!ioc) continue;
      const malwareFamily = item.malware_printable || item.malware || item.threat_type || "malware";
      const dateAdded = item.first_seen_utc || item.first_seen || null;

      if (iocType === "url" && /^https?:\/\//i.test(ioc)) {
        const u = safeUrl(ioc);
        if (!u) continue;
        const host = normHost(u.hostname);
        if (host) hosts.add(host);
        const key = normUrl(ioc);
        if (key) urls.set(key, { url: ioc, threat: malwareFamily, dateAdded });
      } else if (iocType === "domain") {
        const host = normHost(ioc);
        if (host) hosts.add(host);
      } else if (iocType === "ip:port") {
        const hostPart = ioc.split(":")[0].trim();
        if (hostPart) hosts.add(normHost(hostPart));
      }
    }
  } catch {
    // JSON parse failure is handled by empty result causing refresh failure path
  }
  return { hosts, urls };
}

// botvrij.eu domain list — one hostname per line with optional comments
function parseBotvrijDomains(text) {
  const hosts = new Set();
  const urls = new Map();
  const lines = String(text || "").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    // Strip optional trailing comment (e.g. "badhost.com # description")
    const host = normHost(line.split(/\s+/)[0]);
    if (host && host.includes(".")) hosts.add(host);
  }
  return { hosts, urls };
}

// Phishing Army blocklist — one domain per line with optional # comments
function parseMaldomainHosts(text) {
  const hosts = new Set();
  const urls = new Map();
  const lines = String(text || "").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    // Strip optional trailing comment
    const host = normHost(line.split(/\s+/)[0]);
    if (host && host.includes(".")) hosts.add(host);
  }
  return { hosts, urls };
}

async function refreshOne(name, url, parser, cacheFile) {
  try {
    const text = await fetchWithTimeout(url);
    const { hosts, urls } = parser(text);
    if (hosts.size === 0 && urls.size === 0) {
      throw new Error("parsed feed was empty");
    }
    STATE[name].hosts = hosts;
    STATE[name].urls = urls;
    STATE[name].lastRefreshMs = Date.now();
    STATE[name].lastError = null;
    await ensureDir();
    await atomicWrite(path.join(FEEDS_DIR, cacheFile), text);
    console.log(`[feeds] ${name}: refreshed (${hosts.size} hosts, ${urls.size} urls)`);
  } catch (err) {
    STATE[name].lastError = String((err && err.message) || err);
    console.warn(`[feeds] ${name}: refresh FAILED — ${STATE[name].lastError}`);
    // Try to (re)load from local cache so lookups still work.
    if (STATE[name].hosts.size === 0) {
      const cached = await readCachedText(path.join(FEEDS_DIR, cacheFile));
      if (cached) {
        const { hosts, urls } = parser(cached);
        STATE[name].hosts = hosts;
        STATE[name].urls = urls;
        console.log(`[feeds] ${name}: loaded ${hosts.size} hosts from disk cache`);
      }
    }
  }
}

async function refreshAll() {
  await Promise.all([
    refreshOne("urlhaus",   URLHAUS_URL,   parseUrlhausCsv,      "urlhaus.csv"),
    refreshOne("openphish", OPENPHISH_URL, parseOpenPhishTxt,    "openphish.txt"),
    refreshOne("threatfox", THREATFOX_URL, parseThreatFoxJson,   "threatfox.json"),
    refreshOne("botvrij",   BOTVRIJ_URL,   parseBotvrijDomains,  "botvrij.txt"),
    refreshOne("maldomain", MALDOMAIN_URL, parseMaldomainHosts,  "maldomain.txt"),
  ]);
}

export async function startFeeds() {
  await ensureDir();
  // Warm-load all disk caches first so lookups are useful before the network hop.
  const warmLoads = [
    { name: "urlhaus",   file: "urlhaus.csv",    parser: parseUrlhausCsv },
    { name: "openphish", file: "openphish.txt",  parser: parseOpenPhishTxt },
    { name: "threatfox", file: "threatfox.json", parser: parseThreatFoxJson },
    { name: "botvrij",   file: "botvrij.txt",    parser: parseBotvrijDomains },
    { name: "maldomain", file: "maldomain.txt",  parser: parseMaldomainHosts },
  ];
  await Promise.all(warmLoads.map(async ({ name, file, parser }) => {
    const cached = await readCachedText(path.join(FEEDS_DIR, file));
    if (cached) {
      const { hosts, urls } = parser(cached);
      STATE[name].hosts = hosts;
      STATE[name].urls = urls;
      console.log(`[feeds] ${name}: warm-loaded ${hosts.size} hosts from disk cache`);
    }
  }));
  // Kick off initial refresh in background; do not block server startup.
  refreshAll().catch(() => {});
  setInterval(() => { refreshAll().catch(() => {}); }, REFRESH_INTERVAL_MS).unref();
}

/**
 * Look up a host or full URL against all active threat feeds.
 * Returns the first match found (priority: urlhaus > openphish > threatfox > botvrij > maldomain).
 * @param {string} input  Hostname or absolute URL.
 * @returns {{listed: boolean, source: string|null, sourceLabel: string|null, threat: string|null, dateAdded: string|null, homepage: string|null}}
 */
export function lookupThreat(input) {
  const empty = { listed: false, source: null, sourceLabel: null, threat: null, dateAdded: null, homepage: null };
  if (!input) return empty;
  let url = null;
  let host = null;
  if (/^https?:\/\//i.test(input)) {
    url = normUrl(input);
    const u = safeUrl(input);
    if (u) host = normHost(u.hostname);
  } else {
    host = normHost(input);
  }

  // URLhaus — URL then host
  if (url && STATE.urlhaus.urls.has(url)) {
    const entry = STATE.urlhaus.urls.get(url);
    return { listed: true, source: "urlhaus", sourceLabel: STATE.urlhaus.sourceLabel, threat: entry.threat || null, dateAdded: entry.dateAdded || null, homepage: STATE.urlhaus.homepage };
  }
  if (host && STATE.urlhaus.hosts.has(host)) {
    return { listed: true, source: "urlhaus", sourceLabel: STATE.urlhaus.sourceLabel, threat: "malware_download", dateAdded: null, homepage: STATE.urlhaus.homepage };
  }

  // OpenPhish — URL then host
  if (url && STATE.openphish.urls.has(url)) {
    return { listed: true, source: "openphish", sourceLabel: STATE.openphish.sourceLabel, threat: "phishing", dateAdded: null, homepage: STATE.openphish.homepage };
  }
  if (host && STATE.openphish.hosts.has(host)) {
    return { listed: true, source: "openphish", sourceLabel: STATE.openphish.sourceLabel, threat: "phishing", dateAdded: null, homepage: STATE.openphish.homepage };
  }

  // ThreatFox — URL then host
  if (url && STATE.threatfox.urls.has(url)) {
    const entry = STATE.threatfox.urls.get(url);
    return { listed: true, source: "threatfox", sourceLabel: STATE.threatfox.sourceLabel, threat: entry.threat || null, dateAdded: entry.dateAdded || null, homepage: STATE.threatfox.homepage };
  }
  if (host && STATE.threatfox.hosts.has(host)) {
    return { listed: true, source: "threatfox", sourceLabel: STATE.threatfox.sourceLabel, threat: "malware_ioc", dateAdded: null, homepage: STATE.threatfox.homepage };
  }

  // botvrij.eu — host only (domain feed)
  if (host && STATE.botvrij.hosts.has(host)) {
    return { listed: true, source: "botvrij", sourceLabel: STATE.botvrij.sourceLabel, threat: "malicious_domain", dateAdded: null, homepage: STATE.botvrij.homepage };
  }

  // Malware Domain List — host only
  if (host && STATE.maldomain.hosts.has(host)) {
    return { listed: true, source: "maldomain", sourceLabel: STATE.maldomain.sourceLabel, threat: "malware_domain", dateAdded: null, homepage: STATE.maldomain.homepage };
  }

  return empty;
}

export function feedsStatus() {
  const fmt = (name) => ({
    hosts: STATE[name].hosts.size,
    urls: STATE[name].urls.size,
    last_refresh_ms: STATE[name].lastRefreshMs,
    last_refresh_iso: STATE[name].lastRefreshMs ? new Date(STATE[name].lastRefreshMs).toISOString() : null,
    last_error: STATE[name].lastError,
  });
  return {
    urlhaus:   fmt("urlhaus"),
    openphish: fmt("openphish"),
    threatfox: fmt("threatfox"),
    botvrij:   fmt("botvrij"),
    maldomain: fmt("maldomain"),
  };
}
