/**
 * DNS & Email Security checks using Node.js built-in dns.promises.
 * No external dependencies. Checks: SPF, DMARC, MX, IPv6 (AAAA).
 *
 * Returns a dns_checks object and an array of scanner issues to merge.
 */

import dns from "dns";
const { promises: dnsP } = dns;

const DNS_TIMEOUT_MS = 8000;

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

/**
 * Run all DNS/email security checks for a hostname.
 * @param {string} hostname — bare hostname (no protocol, no path)
 * @returns {{ dnsChecks: object, issues: Array }}
 */
export async function checkDns(hostname) {
  if (!hostname) return { dnsChecks: null, issues: [] };

  const issues = [];

  // ── 1. SPF ─────────────────────────────────────────────────────────────────
  const txtRecords = await resolveTxt(hostname);
  const spfRecords = txtRecords
    .flat()
    .filter((r) => String(r).trim().toLowerCase().startsWith("v=spf1"));

  let spfStatus = "fail";
  let spfRecord = null;
  if (spfRecords.length > 0) {
    spfRecord = spfRecords[0];
    // Weak: v=spf1 +all or ?all lets everyone send
    if (/[+?]all/i.test(spfRecord)) {
      spfStatus = "warn";
    } else {
      spfStatus = "pass";
    }
  }

  if (spfStatus === "fail") {
    issues.push({
      category: "security",
      severity: "medium",
      title: "SPF record missing",
      evidence: `No SPF TXT record found for ${hostname}.`,
      recommendation: "Add a v=spf1 TXT record to authorise your mail-sending servers and reduce email spoofing risk.",
    });
  } else if (spfStatus === "warn") {
    issues.push({
      category: "security",
      severity: "low",
      title: "SPF record allows any sender (+all or ?all)",
      evidence: `SPF record: ${spfRecord}`,
      recommendation: "Change the SPF record to end with ~all (softfail) or -all (hardfail) to restrict spoofing.",
    });
  }

  // ── 2. DMARC ───────────────────────────────────────────────────────────────
  const dmarcHostname = `_dmarc.${hostname}`;
  const dmarcTxtRecords = await resolveTxt(dmarcHostname);
  const dmarcRecords = dmarcTxtRecords
    .flat()
    .filter((r) => String(r).trim().toLowerCase().startsWith("v=dmarc1"));

  let dmarcStatus = "fail";
  let dmarcRecord = null;
  let dmarcPolicy = "none";
  let dmarcRua = null;
  if (dmarcRecords.length > 0) {
    dmarcRecord = dmarcRecords[0];
    dmarcPolicy = parseDmarcPolicy(dmarcRecord);
    dmarcRua = parseDmarcRua(dmarcRecord);
    if (dmarcPolicy === "reject") {
      dmarcStatus = "pass";
    } else if (dmarcPolicy === "quarantine") {
      dmarcStatus = "warn";
    } else {
      // p=none — monitoring only, not enforcing
      dmarcStatus = "warn";
    }
  }

  if (dmarcStatus === "fail") {
    issues.push({
      category: "security",
      severity: "medium",
      title: "DMARC record missing",
      evidence: `No DMARC TXT record found at _dmarc.${hostname}.`,
      recommendation: "Add a DMARC record (e.g. v=DMARC1; p=quarantine; rua=mailto:...) to protect your domain from email spoofing.",
    });
  } else if (dmarcPolicy !== "reject") {
    issues.push({
      category: "security",
      severity: "low",
      title: `DMARC policy is "${dmarcPolicy}" (not enforced)`,
      evidence: `DMARC record: ${dmarcRecord}`,
      recommendation: `Strengthen the DMARC policy to p=quarantine or p=reject to actively block spoofed emails.${dmarcRua ? "" : " Also add a rua= address to receive aggregate reports."}`,
    });
  }

  // ── 3. MX records ──────────────────────────────────────────────────────────
  const mxRecords = await resolveMx(hostname);
  const hasMx = mxRecords.length > 0;

  // ── 4. IPv6 / AAAA ─────────────────────────────────────────────────────────
  const aaaaRecords = await resolveAaaa(hostname);
  const hasIpv6 = aaaaRecords.length > 0;

  const dnsChecks = {
    spf: {
      status: spfStatus,
      record: spfRecord,
    },
    dmarc: {
      status: dmarcStatus,
      policy: dmarcPolicy,
      record: dmarcRecord,
      reporting_address: dmarcRua,
    },
    mx: {
      present: hasMx,
      count: mxRecords.length,
      records: mxRecords.slice(0, 5).map((r) => `${r.exchange} (priority ${r.priority})`),
    },
    ipv6: {
      present: hasIpv6,
    },
  };

  return { dnsChecks, issues };
}
