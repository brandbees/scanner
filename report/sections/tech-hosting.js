import { displayPluginName, esc } from "../helpers.js";

function statusTag(status) {
  if (status === "current") return "tag--ok";
  if (status === "outdated" || status === "unsupported") return "tag--warn";
  return "";
}

export function renderTechSection(result) {
  const tech = result.tech_detected;
  const wp = tech?.wordpress;
  const cms = tech?.cms || (result.wordpress_detected ? "wordpress" : null);

  if (!tech && !cms) {
    return `<div class="card"><p class="card-lead">Platform detection not available for this scan.</p></div>`;
  }

  const cmsLabel = cms ? cms.charAt(0).toUpperCase() + cms.slice(1) : "Unknown";
  const version = tech?.cms_version || wp?.version || "—";
  const theme = wp?.theme;
  const themeRow = theme
    ? `<tr><th>Active theme</th><td><strong>${esc(theme.name || theme.slug || "—")}</strong>${theme.version ? ` <span class="tag">${esc(theme.version)}</span>` : ""}</td></tr>`
    : "";

  const plugins = wp?.plugins || [];
  const updatesBySlug = new Map((result.updates?.plugins || []).map((row) => [row.slug, row]));
  const pluginRows = plugins.length
    ? plugins.map((p) => {
      const update = updatesBySlug.get(p.slug) || {};
      const installed = update.installed || p.version || "";
      const latest = update.latest || "";
      const status = update.status || (installed ? "unknown" : "unknown");
      return `
      <tr>
        <td><strong>${esc(displayPluginName(p.slug, p.name))}</strong><br/><span style="font-size:12px;color:#94a3b8">${esc(p.slug)}</span></td>
        <td>${installed ? esc(installed) : "—"}</td>
        <td>${latest ? esc(latest) : "—"}</td>
        <td><span class="tag ${statusTag(status)}">${esc(status)}</span></td>
      </tr>`;
    }).join("")
    : `<tr><td colspan="4" style="color:#64748b">No plugin files or page assets were confirmed.</td></tr>`;

  const techTags = (tech?.technologies || []).slice(0, 12).map((t) => {
    const label = typeof t === "string"
      ? t
      : [t.name, t.version ? `v${t.version}` : "", t.category ? `(${t.category})` : ""].filter(Boolean).join(" ");
    return label ? `<span class="tag">${esc(label)}</span>` : "";
  }).filter(Boolean).join(" ");

  return `
  <div class="card">
    <h3>Platform & technology</h3>
    <p class="card-lead">CMS, theme, and plugins detected from page assets and public plugin files.</p>
    <div class="table-scroll">
    <table class="data" style="margin-bottom:16px">
      <tbody>
        <tr><th style="width:160px">CMS / platform</th><td><strong>${esc(cmsLabel)}</strong> ${version !== "—" ? `<span class="tag">v${esc(version)}</span>` : ""}</td></tr>
        ${themeRow}
        <tr><th>WordPress detected</th><td>${wp?.detected || result.wordpress_detected ? '<span class="tag tag--ok">Yes</span>' : '<span class="tag">No</span>'}</td></tr>
      </tbody>
    </table>
    </div>
    <h4 style="font-size:.9rem;font-weight:800;margin-bottom:10px">Detected plugins (${plugins.length})</h4>
    <div class="table-scroll">
    <table class="data">
      <thead><tr><th>Plugin</th><th>Installed</th><th>Latest</th><th>Status</th></tr></thead>
      <tbody>${pluginRows}</tbody>
    </table>
    </div>
    ${techTags ? `<div style="margin-top:16px"><h4 style="font-size:.85rem;font-weight:800;margin-bottom:8px;color:#94a3b8;text-transform:uppercase;letter-spacing:.05em">Other technologies</h4>${techTags}</div>` : ""}
  </div>`;
}

export function renderHostingSection(result) {
  const host = result.hosting_detection;
  const dns = result.dns_checks;
  const ssl = result.metrics || {};
  const httpsOk = String(result.url || "").startsWith("https://");

  if (!host && !dns) {
    return `<div class="card"><p class="card-lead">Hosting and DNS analysis not available for this scan profile.</p></div>`;
  }

  const confPct = host?.confidence != null ? `${Math.round(host.confidence * 100)}%` : "—";
  const edge = host?.edge_provider || "—";
  const origin = host?.origin_provider || host?.origin_provider_guess || "—";
  const hostingType = host?.hosting_type_label || "—";
  const server = host?.evidence?.headers?.server || "—";
  const ips = (host?.ip_addresses || []).slice(0, 3).join(", ") || "—";
  const ptr = (host?.ptr_records || []).slice(0, 2).join(", ") || "—";
  const signals = (host?.signals || []).map((s) => `<li>${esc(s)}</li>`).join("");

  const dnsRows = [];
  if (dns) {
    if (dns.spf) {
      const cls = dns.spf.status === "pass" ? "tag--ok" : dns.spf.status === "warn" ? "tag--warn" : "tag--bad";
      dnsRows.push(["SPF", dns.spf.record || "—", cls]);
    }
    if (dns.dmarc) {
      const cls = dns.dmarc.status === "pass" ? "tag--ok" : dns.dmarc.status === "warn" ? "tag--warn" : "tag--bad";
      dnsRows.push(["DMARC", dns.dmarc.record || "—", cls]);
    }
    if (dns.mx) {
      const cls = dns.mx.present ? "tag--ok" : "tag--warn";
      dnsRows.push(["MX", dns.mx.present ? `${dns.mx.count} record(s)` : "None", cls]);
    }
    if (dns.ipv6) {
      dnsRows.push(["IPv6 (AAAA)", dns.ipv6.present ? "Present" : "Not found", dns.ipv6.present ? "tag--ok" : "tag--warn"]);
    }
  }

  const dnsTable = dnsRows.length
    ? `<div class="table-scroll"><table class="data" style="margin-top:14px"><thead><tr><th>Record</th><th>Value</th><th>Status</th></tr></thead><tbody>
      ${dnsRows.map(([k, v, cls]) => `<tr><th>${esc(k)}</th><td style="word-break:break-all;font-size:13px">${esc(String(v))}</td><td><span class="tag ${cls}">${cls.includes("ok") ? "OK" : "Review"}</span></td></tr>`).join("")}
    </tbody></table></div>`
    : "";

  const limits = (host?.limitations || []).map((l) => `<li>${esc(l)}</li>`).join("");

  return `
  <div class="card">
    <h3>Hosting & infrastructure</h3>
    <p class="card-lead">Edge CDN, origin provider guess, TLS, and email authentication records.</p>
    <div class="grid-2">
      <div class="stat-box"><div class="stat-k">Hosting type</div><div class="stat-v">${esc(hostingType)}</div></div>
      <div class="stat-box"><div class="stat-k">Origin provider</div><div class="stat-v">${esc(origin)}</div></div>
      <div class="stat-box"><div class="stat-k">Edge / CDN / WAF</div><div class="stat-v">${esc(edge)}</div></div>
      <div class="stat-box"><div class="stat-k">Web server</div><div class="stat-v">${esc(server)}</div></div>
      <div class="stat-box"><div class="stat-k">IP address(es)</div><div class="stat-v" style="font-size:13px;word-break:break-all">${esc(ips)}</div></div>
      <div class="stat-box"><div class="stat-k">Reverse DNS</div><div class="stat-v" style="font-size:13px;word-break:break-all">${esc(ptr)}</div></div>
      <div class="stat-box"><div class="stat-k">Detection confidence</div><div class="stat-v">${esc(confPct)}</div></div>
      <div class="stat-box"><div class="stat-k">HTTPS</div><div class="stat-v">${httpsOk ? '<span class="tag tag--ok">Yes</span>' : '<span class="tag tag--bad">No</span>'}</div></div>
    </div>
    ${signals ? `<div style="margin-top:14px"><h4 style="font-size:.8rem;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:.05em;margin-bottom:6px">Detection signals</h4><ul style="font-size:13px;color:#475569;padding-left:18px">${signals}</ul></div>` : ""}
    ${dnsTable}
    ${limits ? `<ul style="margin-top:14px;font-size:13px;color:#64748b;padding-left:18px">${limits}</ul>` : ""}
  </div>`;
}
