/**
 * DNS & Email Security checks using Node.js built-in dns.promises.
 * No external dependencies. Checks: SPF, DMARC, MX, IPv6 (AAAA).
 *
 * Mail records (SPF / DMARC / MX) are queried on the scanned host and then
 * on the organisational / apex domain (www stripped, parent fallback) so a
 * www scan does not false-fail when records live on the registrable domain.
 *
 * Returns a dns_checks object and an array of scanner issues to merge.
 */

import dns from "dns";
const { promises: dnsP } = dns;

const DNS_TIMEOUT_MS = 8000;

const MULTI_PART_TLDS = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk",
  "com.au", "net.au", "org.au",
  "co.nz", "org.nz",
  "co.za",
  "com.br",
  "com.mx",
  "co.jp",
  "com.sg",
  "com.pk",
  "com.tr",
  "co.in", "firm.in",
  "com.ar",
  "co.kr",
  "com.cn",
  "com.hk",
  "co.il",
  "com.tw",
]);

async function withTimeout(promise, ms = DNS_TIMEOUT_MS) {
  const timer = new Promise((_, reject) =>
    setTimeout(() => reject(new Error("dns_timeout")), ms),
  );
  return Promise.race([promise, timer]);
}

async function resolveTxt(hostname) {
  try {
    return await withTimeout(dnsP.resolveTxt(hostname));
  } catch {
    return [];
  }
}

async function resolveMx(hostname) {
  try {
    return await withTimeout(dnsP.resolveMx(hostname));
  } catch {
    return [];
  }
}

async function resolveAaaa(hostname) {
  try {
    const records = await withTimeout(dnsP.resolve6(hostname));
    return records || [];
  } catch {
    return [];
  }
}

function parseDmarcPolicy(record) {
  const m = String(record || "").match(/\bp\s*=\s*(\w+)/i);
  return m ? m[1].toLowerCase() : "none";
}

function parseDmarcRua(record) {
  const m = String(record || "").match(/\brua\s*=\s*([^;]+)/i);
  return m ? m[1].trim() : null;
}

/** Hosts to query for mail auth, most-specific first, then organisational domain. */
export function mailLookupHosts(hostname) {
  const h = String(hostname || "").toLowerCase().replace(/\.$/, "");
  const hosts = [];
  const add = (x) => {
    if (x && !hosts.includes(x)) hosts.push(x);
  };
  add(h);
  const noWww = h.replace(/^www\./, "");
  add(noWww);
  const parts = noWww.split(".").filter(Boolean);
  if (parts.length >= 3) {
    const last2 = parts.slice(-2).join(".");
    if (MULTI_PART_TLDS.has(last2) && parts.length >= 4) add(parts.slice(-3).join("."));
    else if (!MULTI_PART_TLDS.has(last2)) add(last2);
    else add(last2);
  }
  return hosts;
}

function spfFromTxt(txtRecords) {
  return txtRecords
    .flat()
    .filter((r) => String(r).trim().toLowerCase().startsWith("v=spf1"));
}

function dmarcFromTxt(txtRecords) {
  return txtRecords
    .flat()
    .filter((r) => String(r).trim().toLowerCase().startsWith("v=dmarc1"));
}

/**
 * Run all DNS/email security checks for a hostname.
 * @param {string} hostname — bare hostname (no protocol, no path)
 * @returns {{ dnsChecks: object, issues: Array }}
 */
export async function checkDns(hostname) {
  if (!hostname) return { dnsChecks: null, issues: [] };

  const issues = [];
  const lookupHosts = mailLookupHosts(hostname);

  // ── 1. SPF ─────────────────────────────────────────────────────────────────
  let spfStatus = "fail";
  let spfRecord = null;
  let spfHost = hostname;
  for (const host of lookupHosts) {
    const found = spfFromTxt(await resolveTxt(host));
    if (found.length > 0) {
      spfRecord = found[0];
      spfHost = host;
      spfStatus = /[+?]all/i.test(spfRecord) ? "warn" : "pass";
      break;
    }
  }

  if (spfStatus === "fail") {
    issues.push({
      category: "security",
      severity: "medium",
      title: "SPF record missing",
      evidence: `No SPF TXT record found for ${lookupHosts.join(" or ")}.`,
      recommendation: "Add a v=spf1 TXT record to authorise your mail-sending servers and reduce email spoofing risk.",
    });
  } else if (spfStatus === "warn") {
    issues.push({
      category: "security",
      severity: "low",
      title: "SPF record allows any sender (+all or ?all)",
      evidence: `SPF record on ${spfHost}: ${spfRecord}`,
      recommendation: "Change the SPF record to end with ~all (softfail) or -all (hardfail) to restrict spoofing.",
    });
  }

  // ── 2. DMARC (RFC 7489: host, then organisational domain) ──────────────────
  let dmarcStatus = "fail";
  let dmarcRecord = null;
  let dmarcPolicy = "none";
  let dmarcRua = null;
  let dmarcHost = `_dmarc.${hostname}`;
  for (const host of lookupHosts) {
    const found = dmarcFromTxt(await resolveTxt(`_dmarc.${host}`));
    if (found.length > 0) {
      dmarcRecord = found[0];
      dmarcHost = `_dmarc.${host}`;
      dmarcPolicy = parseDmarcPolicy(dmarcRecord);
      dmarcRua = parseDmarcRua(dmarcRecord);
      if (dmarcPolicy === "reject") dmarcStatus = "pass";
      else dmarcStatus = "warn";
      break;
    }
  }

  if (dmarcStatus === "fail") {
    issues.push({
      category: "security",
      severity: "medium",
      title: "DMARC record missing",
      evidence: `No DMARC TXT record found at ${lookupHosts.map((h) => `_dmarc.${h}`).join(" or ")}.`,
      recommendation: "Add a DMARC record (e.g. v=DMARC1; p=quarantine; rua=mailto:...) to protect your domain from email spoofing.",
    });
  } else if (dmarcPolicy !== "reject") {
    issues.push({
      category: "security",
      severity: "low",
      title: `DMARC policy is "${dmarcPolicy}" (not enforced)`,
      evidence: `DMARC record at ${dmarcHost}: ${dmarcRecord}`,
      recommendation: `Strengthen the DMARC policy to p=quarantine or p=reject to actively block spoofed emails.${dmarcRua ? "" : " Also add a rua= address to receive aggregate reports."}`,
    });
  }

  // ── 3. MX records ──────────────────────────────────────────────────────────
  let mxRecords = [];
  let mxHost = hostname;
  for (const host of lookupHosts) {
    const found = await resolveMx(host);
    if (found.length > 0) {
      mxRecords = found;
      mxHost = host;
      break;
    }
  }
  const hasMx = mxRecords.length > 0;

  // ── 4. IPv6 / AAAA (website host, not mail fallback) ───────────────────────
  const aaaaRecords = await resolveAaaa(hostname);
  const hasIpv6 = aaaaRecords.length > 0;

  const dnsChecks = {
    lookup_hosts: lookupHosts,
    spf: {
      status: spfStatus,
      record: spfRecord,
      host: spfRecord ? spfHost : null,
    },
    dmarc: {
      status: dmarcStatus,
      policy: dmarcPolicy,
      record: dmarcRecord,
      reporting_address: dmarcRua,
      host: dmarcRecord ? dmarcHost : null,
    },
    mx: {
      present: hasMx,
      count: mxRecords.length,
      host: hasMx ? mxHost : null,
      records: mxRecords.slice(0, 5).map((r) => `${r.exchange} (priority ${r.priority})`),
    },
    ipv6: {
      present: hasIpv6,
    },
  };

  return { dnsChecks, issues };
}
