# VPS vs GitHub diff report (2026-07-03)

## Summary

| Source | `server.js` lines | Modules | Notes |
|--------|-------------------|---------|-------|
| Production VPS `/home/admin/scanner-engine` | 3327 → **~2100** after v2.1 refactor | 14 + report/ | Canonical production (Jun 2025 baseline) |
| Stale VPS `/home/admin/brandbees-scanner` | 612 | 3 files | Apr 2025 prototype — **not production** |
| GitHub `genius-hassan/brandbees-scanner-engine` | Unknown (private; clone blocked without auth) | Unknown | Likely older than VPS |

**Production `server.js` md5 (pre-refactor):** `df4ca48c29bf5ebdd1296604f05868fe`

## Files only on production VPS (not in stale copy)

- `helper-file-scan.js` (38 KB)
- `vuln-check.js`
- `security-signals.js`
- `scanner-http.js`
- `load-env.js`
- `scan-profiles.js` (v2.1)
- `schema-detect.js` (v2.1)
- `report/report-builder.js` (v2.1)

## v2.1 changes (this upgrade)

- Parallel post-fetch analysis (TLS, robots, CMS, crawl, DNS, hosting, schema)
- `fast` / `balanced` / `deep` scan profiles; enrichment uses `fast`
- JSON-LD + microdata + RDFa + LocalBusiness detection
- SEO content optimization (word count, keyword density, internal links, WebP/defer hints)
- Warm coffee HTML report redesign (extracted from monolithic `server.js`)

## Restore point

Branch: `backup/vps-2026-07-03`  
Tag: `v2.0.0-production-baseline` (pre-enhancement snapshot)

Rollback: checkout backup branch → `docker build` → redeploy container on port 9001.
