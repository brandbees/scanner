/**
 * Provider fingerprint tables for hosting detection.
 * Signals are ordered strongest-first. `type` classifies the offering.
 */

// Edge / CDN / WAF layers that sit IN FRONT of the real origin.
// Presence of these does NOT mean the site is "hosted on" them.
export const EDGE_SIGNALS = [
  { provider: "Cloudflare", header: { "cf-ray": /.+/ } },
  { provider: "Cloudflare", header: { server: /cloudflare/i } },
  { provider: "Sucuri", header: { server: /sucuri/i } },
  { provider: "Sucuri", header: { "x-sucuri-id": /.+/ } },
  { provider: "Imperva Incapsula", header: { "x-iinfo": /.+/ } },
  { provider: "Imperva Incapsula", cookie: /^(incap_ses|visid_incap)/i },
  { provider: "Akamai", header: { server: /akamai/i } },
  { provider: "Akamai", header: { "x-akamai-transformed": /.+/ } },
  { provider: "Fastly", header: { "x-served-by": /cache-.*-|fastly/i } },
  { provider: "Fastly", header: { via: /varnish|fastly/i } },
  { provider: "AWS CloudFront", header: { "x-amz-cf-id": /.+/ } },
  { provider: "AWS CloudFront", header: { via: /cloudfront/i } },
  { provider: "StackPath", header: { server: /stackpath/i } },
  { provider: "BunnyCDN", header: { server: /bunnycdn/i } },
  { provider: "KeyCDN", header: { server: /keycdn/i } },
  { provider: "QUIC.cloud", header: { "x-qc-pop": /.+/ } },
];

// Origin hosting providers — strongest signals leak even behind Cloudflare.
// `type`: managed_wordpress | cloud | shared | website_builder | ecommerce
export const ORIGIN_SIGNALS = [
  // --- Managed WordPress ---
  { provider: "Kinsta", type: "managed_wordpress", header: { "x-kinsta-cache": /.+/ } },
  { provider: "Kinsta", type: "managed_wordpress", cookie: /^kinsta/i },
  { provider: "Kinsta", type: "managed_wordpress", ptr: /kinsta/i },
  { provider: "WP Engine", type: "managed_wordpress", header: { "x-powered-by": /wp engine/i } },
  { provider: "WP Engine", type: "managed_wordpress", header: { "x-wpe-loopback-upstream-scheme": /.+/ } },
  { provider: "WP Engine", type: "managed_wordpress", ptr: /wpengine|wpenginepowered/i },
  { provider: "Flywheel", type: "managed_wordpress", header: { server: /flywheel/i } },
  { provider: "Flywheel", type: "managed_wordpress", header: { "x-served-by": /flywheel/i } },
  { provider: "Pantheon", type: "managed_wordpress", header: { "x-pantheon-styx-hostname": /.+/ } },
  { provider: "Pantheon", type: "managed_wordpress", header: { "x-styx-req-id": /.+/ } },
  { provider: "Pressable", type: "managed_wordpress", header: { "x-ac": /pressable/i } },
  { provider: "Pressable", type: "managed_wordpress", ptr: /pressable/i },
  { provider: "Rocket.net", type: "managed_wordpress", header: { "x-rocket-nginx-serving-static": /.+/ } },
  { provider: "Cloudways", type: "managed_wordpress", cookie: /cloudways/i },
  { provider: "Cloudways", type: "managed_wordpress", ptr: /cloudwaysapps|cloudways/i },
  { provider: "Nexcess", type: "managed_wordpress", ptr: /nexcess/i },
  { provider: "Pagely", type: "managed_wordpress", header: { "x-gateway": /pagely/i } },
  { provider: "WPX Hosting", type: "managed_wordpress", ptr: /wpx/i },

  // --- Shared / cPanel hosts ---
  { provider: "SiteGround", type: "shared", header: { "x-proxy-cache": /.+/, "host-header": /.+/ } },
  { provider: "SiteGround", type: "shared", ptr: /siteground/i },
  { provider: "GoDaddy", type: "shared", ptr: /secureserver\.net|godaddy/i },
  { provider: "Bluehost", type: "shared", ptr: /bluehost|unifiedlayer/i },
  { provider: "HostGator", type: "shared", ptr: /hostgator|websitewelcome/i },
  { provider: "Hostinger", type: "shared", ptr: /hostinger/i },
  { provider: "Namecheap", type: "shared", ptr: /web-hosting\.com|registrar-servers|namecheap/i },
  { provider: "DreamHost", type: "shared", ptr: /dreamhost/i },
  { provider: "A2 Hosting", type: "shared", ptr: /a2hosting/i },
  { provider: "InMotion", type: "shared", ptr: /inmotionhosting/i },
  { provider: "IONOS", type: "shared", ptr: /ionos|1and1/i },

  // --- Cloud / VPS / IaaS ---
  { provider: "Amazon AWS", type: "cloud", ptr: /amazonaws\.com|compute\.amazonaws/i },
  { provider: "Google Cloud", type: "cloud", ptr: /1e100\.net|googleusercontent\.com|bc\.googleusercontent/i },
  { provider: "Microsoft Azure", type: "cloud", ptr: /cloudapp\.net|azure/i },
  { provider: "DigitalOcean", type: "cloud", ptr: /digitalocean/i },
  { provider: "Linode / Akamai", type: "cloud", ptr: /linodeusercontent\.com|members\.linode\.com|linode/i },
  { provider: "Vultr", type: "cloud", ptr: /vultrusercontent\.com|vultr\.com/i },
  { provider: "Hetzner", type: "cloud", ptr: /your-server\.de|clients\.your-server\.de|hetzner/i },
  { provider: "OVHcloud", type: "cloud", ptr: /ovh\.net|ovh\.ca|ovhcloud/i },
  { provider: "Contabo", type: "cloud", ptr: /contabo/i },
  { provider: "Scaleway / Online", type: "cloud", ptr: /scaleway|online\.net/i },
  { provider: "Oracle Cloud", type: "cloud", ptr: /oraclecloud|oraclevcn/i },

  // --- Website builders / SaaS (self-hosted platforms) ---
  { provider: "Shopify", type: "ecommerce", header: { "x-shopid": /.+/ } },
  { provider: "Shopify", type: "ecommerce", ptr: /shopify/i },
  { provider: "Wix", type: "website_builder", header: { server: /Pepyaka|x-wix/i } },
  { provider: "Wix", type: "website_builder", ptr: /wixdns|wix\.com/i },
  { provider: "Squarespace", type: "website_builder", header: { server: /squarespace/i } },
  { provider: "Squarespace", type: "website_builder", ptr: /squarespace/i },
  { provider: "Webflow", type: "website_builder", ptr: /webflow/i },
  { provider: "GitHub Pages", type: "website_builder", header: { server: /github\.com|GitHub\.com/i } },
  { provider: "Vercel", type: "cloud", header: { server: /vercel/i } },
  { provider: "Vercel", type: "cloud", header: { "x-vercel-id": /.+/ } },
  { provider: "Netlify", type: "cloud", header: { server: /netlify/i } },
  { provider: "Netlify", type: "cloud", header: { "x-nf-request-id": /.+/ } },
];

// Origin server software → hints at hosting class when no vendor matched.
export const SERVER_SOFTWARE = [
  { re: /litespeed/i, label: "LiteSpeed", type: "shared" },
  { re: /openresty/i, label: "OpenResty (nginx)", type: null },
  { re: /apache/i, label: "Apache", type: null },
  { re: /nginx/i, label: "nginx", type: null },
  { re: /microsoft-iis/i, label: "Microsoft IIS", type: null },
  { re: /caddy/i, label: "Caddy", type: null },
];

export const TYPE_LABELS = {
  managed_wordpress: "Managed WordPress",
  cloud: "Cloud / VPS",
  shared: "Shared / cPanel",
  website_builder: "Website builder",
  ecommerce: "Hosted e-commerce",
  cdn_only: "Behind CDN (origin masked)",
  unknown: "Undetermined",
};

/** Match a header/cookie/ptr signal table against gathered evidence. */
export function matchSignals(table, { headers, cookies, ptrs }) {
  const hits = [];
  const cookieStr = (cookies || []).join("; ");
  for (const sig of table) {
    let ok = true;
    let detail = "";
    if (sig.header) {
      for (const [k, re] of Object.entries(sig.header)) {
        const val = headers.get ? headers.get(k) : headers[k];
        if (!val || !re.test(String(val))) { ok = false; break; }
        detail = `${k}: ${val}`;
      }
    } else if (sig.cookie) {
      const cookieNames = (cookies || []).map((c) => String(c).split("=")[0].trim());
      const matched = cookieNames.find((n) => sig.cookie.test(n)) || (sig.cookie.test(cookieStr) ? cookieStr.slice(0, 40) : null);
      if (!matched) ok = false; else detail = `cookie ${matched}`;
    } else if (sig.ptr) {
      const matched = (ptrs || []).find((p) => sig.ptr.test(p));
      if (!matched) ok = false; else detail = `PTR ${matched}`;
    } else {
      ok = false;
    }
    if (ok) hits.push({ provider: sig.provider, type: sig.type || null, via: sig.header ? "header" : sig.cookie ? "cookie" : "ptr", detail });
  }
  return hits;
}
