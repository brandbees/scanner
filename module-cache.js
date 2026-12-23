/**
 * Disk cache for quota-backed scan modules (Serper indexed pages, PageSpeed Lighthouse).
 */

import { promises as fs } from "fs";
import path from "path";

const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const memory = new Map();

function cacheDir() {
  const reports = process.env.REPORT_DIR || "/data/reports";
  return process.env.SCAN_CACHE_DIR || path.join(reports, ".module-cache");
}

function hostKey(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function safePart(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9._-]+/g, "_").slice(0, 80);
}

function filePath(host, moduleName, profile) {
  return path.join(cacheDir(), `${safePart(host)}__${safePart(moduleName)}__${safePart(profile)}.json`);
}

function memoryKey(host, moduleName, profile) {
  return `${host}|${moduleName}|${profile}`;
}

function freshEntry(parsed) {
  if (!parsed || !parsed.at || parsed.value == null) return null;
  if (Date.now() - Number(parsed.at) > TTL_MS) return null;
  return parsed;
}

async function readExact(host, moduleName, profile) {
  const key = memoryKey(host, moduleName, profile);
  const hit = freshEntry(memory.get(key));
  if (hit) return hit;
  try {
    const raw = await fs.readFile(filePath(host, moduleName, profile), "utf8");
    const parsed = freshEntry(JSON.parse(raw));
    if (!parsed) return null;
    memory.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export async function readModuleCache(url, moduleName, profile) {
  const host = hostKey(url);
  if (!host || !moduleName) return null;
  const exact = await readExact(host, moduleName, profile);
  if (exact) return exact;
  const prefix = `${safePart(host)}__${safePart(moduleName)}__`;
  try {
    const files = await fs.readdir(cacheDir());
    let best = null;
    for (const file of files) {
      if (!file.startsWith(prefix) || !file.endsWith(".json")) continue;
      try {
        const parsed = freshEntry(JSON.parse(await fs.readFile(path.join(cacheDir(), file), "utf8")));
        if (parsed && (!best || parsed.at > best.at)) best = parsed;
      } catch {
        // skip unreadable cache files
      }
    }
    return best;
  } catch {
    return null;
  }
}

export async function writeModuleCache(url, moduleName, profile, value) {
  const host = hostKey(url);
  if (!host || !moduleName || value == null) return;
  const entry = { at: Date.now(), value };
  memory.set(memoryKey(host, moduleName, profile), entry);
  try {
    await fs.mkdir(cacheDir(), { recursive: true });
    await fs.writeFile(filePath(host, moduleName, profile), JSON.stringify(entry), "utf8");
  } catch (e) {
    console.warn("[module-cache] write failed:", e && e.message);
  }
}

export function withCacheMeta(value, cachedAt) {
  if (!value || typeof value !== "object") return value;
  return {
    ...value,
    from_cache: true,
    cached_at: new Date(Number(cachedAt) || Date.now()).toISOString(),
    serper_queries: value.serper_queries != null ? 0 : value.serper_queries,
  };
}
