import { promises as dns } from "dns";
import {
  EDGE_SIGNALS,
  ORIGIN_SIGNALS,
  SERVER_SOFTWARE,
  TYPE_LABELS,
  matchSignals,
} from "./hosting-fingerprints.js";

function normalizeHost(host) {
  return String(host || "").toLowerCase().replace(/\.$/, "");
}

const CNAME_PROVIDERS = [
  { re: /wpengine\.com$/, provider: "WP Engine", type: "managed_wordpress" },
  { re: /kinsta\.cloud$/, provider: "Kinsta", type: "managed_wordpress" },
  { re: /pantheonsite\.io$/, provider: "Pantheon", type: "managed_wordpress" },
  { re: /wpenginepowered\.com$/, provider: "WP Engine", type: "managed_wordpress" },
  { re: /flywheelsites\.com$|flywheel\.com$/, provider: "Flywheel", type: "managed_wordpress" },
  { re: /pressable\.com$/, provider: "Pressable", type: "managed_wordpress" },
  { re: /myshopify\.com$|shopify\.com$/, provider: "Shopify", type: "ecommerce" },
  { re: /webflow\.io$/, provider: "Webflow", type: "website_builder" },
  { re: /wixdns\.net$|wixsite\.com$/, provider: "Wix", type: "website_builder" },
  { re: /squarespace\.com$/, provider: "Squarespace", type: "website_builder" },
  { re: /vercel-dns\.com$|vercel\.app$/, provider: "Vercel", type: "cloud" },
  { re: /netlify\.app$|netlifyglobalcdn\.com$/, provider: "Netlify", type: "cloud" },
  { re: /github\.io$/, provider: "GitHub Pages", type: "website_builder" },
  { re: /cloudfront\.net$/, provider: "AWS CloudFront", type: "cloud" },
  { re: /elasticbeanstalk\.com$|amazonaws\.com$/, provider: "Amazon AWS", type: "cloud" },
  { re: /azurewebsites\.net$|trafficmanager\.net$/, provider: "Microsoft Azure", type: "cloud" },
];

function cnameProvider(host) {
  const h = normalizeHost(host);
  return CNAME_PROVIDERS.find((p) => p.re.test(h)) || null;
}

async function resolveCnameChain(hostname, maxDepth = 3) {
  const chain = [];
  let current = normalizeHost(hostname);
  for (let i = 0; i < maxDepth; i++) {
    try {
      const answers = await dns.resolveCname(current);
      if (!answers || answers.length === 0) break;
      const next = normalizeHost(answers[0]);
      if (!next || next === current) break;
      chain.push(next);
      current = next;
    } catch {
      break;
    }
  }
  return chain;
}

async function resolveIps(hostname) {
  const out = [];
  await Promise.all([
    dns.resolve4(hostname).then((a) => out.push(...a)).catch(() => {}),
    dns.resolve6(hostname).then((a) => out.push(...a)).catch(() => {}),
  ]);
  return [...new Set(out)];
}

async function reverseAll(ips) {
  const ptrs = [];
  await Promise.all(
    ips.slice(0, 4).map((ip) =>
      dns.reverse(ip).then((names) => ptrs.push(...names.map(normalizeHost))).catch(() => {}),
    ),
  );
  return [...new Set(ptrs)];
}

function serverSoftware(headers) {
  const server = String(headers.get("server") || "");
  const match = SERVER_SOFTWARE.find((s) => s.re.test(server));
  return match || null;
}

/**
 * Accurate hosting detection: separates edge/CDN/WAF from the real origin
 * provider using header + cookie fingerprints, reverse DNS, and CNAME chains.
 * @param {string} finalUrl
 * @param {Headers} headers response headers
 * @param {{ mode?: string, cookies?: string[] }} [opts]
 */
export async function detectHosting(finalUrl, headers, opts = {}) {
  const mode = String(opts.mode || "enhanced").toLowerCase();
  const cookies = opts.cookies || [];
  let host = "";
  try { host = normalizeHost(new URL(finalUrl).hostname); } catch { host = ""; }

  // Run DNS lookups concurrently (never blocks the rest of the scan for long).
  const [cnameChain, ips] = mode === "passive" || !host
    ? [[], []]
    : await Promise.all([resolveCnameChain(host, 3), resolveIps(host)]);
  const ptrs = ips.length ? await reverseAll(ips) : [];

  const evidenceBag = { headers, cookies, ptrs };

  const edgeHits = matchSignals(EDGE_SIGNALS, evidenceBag);
  const originHits = matchSignals(ORIGIN_SIGNALS, evidenceBag);
  const cnameHits = cnameChain.map(cnameProvider).filter(Boolean);

  const edgeProvider = edgeHits[0]?.provider || null;

  // Prefer strongest origin evidence: header/cookie > CNAME > PTR.
  let origin = null;
  let originType = null;
  const headerOrCookie = originHits.find((h) => h.via === "header" || h.via === "cookie");
  if (headerOrCookie) {
    origin = headerOrCookie.provider;
    originType = headerOrCookie.type;
  } else if (cnameHits[0]) {
    origin = cnameHits[0].provider;
    originType = cnameHits[0].type;
  } else if (originHits[0]) {
    origin = originHits[0].provider;
    originType = originHits[0].type;
  }

  // Fall back to server software for a hosting-class hint.
  const sw = serverSoftware(headers);
  if (!origin && sw && sw.type) originType = sw.type;

  // Classify overall hosting type.
  let hostingType = originType || (edgeProvider ? "cdn_only" : "unknown");

  // Build human-readable signals for the report / API.
  const signals = [];
  if (edgeProvider) signals.push(`Edge/CDN: ${edgeProvider} (${edgeHits[0].detail || "header"})`);
  for (const h of originHits.slice(0, 3)) signals.push(`Origin signal: ${h.provider} — ${h.detail}`);
  for (const c of cnameHits.slice(0, 2)) signals.push(`CNAME → ${c.provider}`);
  if (sw) signals.push(`Server software: ${sw.label}`);
  if (ptrs.length) signals.push(`Reverse DNS: ${ptrs.slice(0, 2).join(", ")}`);

  // Confidence from the strongest source we matched.
  const confidence =
    headerOrCookie ? 0.92 :
    cnameHits[0] ? 0.8 :
    originHits[0] ? 0.75 :
    edgeProvider && sw ? 0.5 :
    edgeProvider ? 0.45 :
    sw ? 0.4 : 0.3;

  const limitations = [];
  const behindEdge = !!edgeProvider;
  if (behindEdge && !origin) {
    limitations.push(`${edgeProvider} proxies this site; the real origin host is masked. Reported class is based on available fingerprints.`);
  } else if (behindEdge && origin) {
    limitations.push(`${edgeProvider} sits in front of ${origin} — this is edge protection, not the hosting provider.`);
  }
  if (!ips.length && mode !== "passive") limitations.push("Could not resolve A/AAAA records (likely proxied).");
  if (mode === "passive") limitations.push("Passive mode: DNS/PTR enrichment disabled.");

  return {
    edge_provider: edgeProvider,
    origin_provider: origin,
    origin_provider_guess: origin, // backward-compat for existing report code
    hosting_type: hostingType,
    hosting_type_label: TYPE_LABELS[hostingType] || TYPE_LABELS.unknown,
    origin_behind_edge: behindEdge,
    // True only when the site is not behind an edge/CDN. Provider headers alone
    // do not mean the origin IP is exposed.
    origin_exposed: !behindEdge,
    hosting_header_leaked: Boolean(behindEdge && origin),
    ip_addresses: ips,
    ptr_records: ptrs,
    confidence,
    signals,
    evidence: {
      headers: {
        server: headers.get("server") || null,
        cf_ray: headers.get("cf-ray") || null,
        via: headers.get("via") || null,
        x_powered_by: headers.get("x-powered-by") || null,
      },
      cname_chain: cnameChain,
      cname_provider_hints: cnameHits.map((c) => c.provider),
      edge_hits: edgeHits,
      origin_hits: originHits,
    },
    limitations,
  };
}
