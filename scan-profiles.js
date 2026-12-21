/** Scan speed/depth profiles — fast (enrichment bulk), balanced (public), deep (manual). */

export function resolveScanProfile(options = {}, envDefault = "balanced") {
  const raw = options.profile ?? options.scan_profile ?? envDefault;
  return String(raw || "balanced").toLowerCase();
}

export function getScanProfileConfig(profile) {
  if (profile === "fast") {
    return { maxPages: 8, maxDepth: 2, concurrency: 4, hardTimeout: 12000 };
  }
  if (profile === "deep") {
    return { maxPages: 35, maxDepth: 4, concurrency: 6, hardTimeout: 60000 };
  }
  return { maxPages: 20, maxDepth: 3, concurrency: 5, hardTimeout: 30000 };
}

export function getExternalScriptCap(profile) {
  if (profile === "fast") return 10;
  if (profile === "deep") return 25;
  return 15;
}

export function getExternalScriptTimeoutMs(profile) {
  if (profile === "fast") return 5000;
  return 7000;
}

const ALWAYS_PROBE = ["/.git/config", "/.env"];
const FULL_WP_PROBE = [
  "/wp-config.php.bak",
  "/wp-config.php~",
  "/wp-config.php.old",
  "/.wp-config.php",
  "/wp-content/uploads/wp-config.php",
];

export function getProbePaths(profile, wpDetected) {
  if (profile === "fast") return [...ALWAYS_PROBE];
  const paths = [...ALWAYS_PROBE, "/.env.local", "/.env.production"];
  if (wpDetected) paths.push(...FULL_WP_PROBE);
  return paths;
}
