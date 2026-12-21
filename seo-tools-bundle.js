/**
 * Maps integrated scan data to the nine seo-tools-api module shapes
 * (https://github.com/oguzhan18/seo-tools-api) for JSON API + report.
 */

export function buildSeoToolsBundle(result) {
  const seo = result.seo_audit;
  const site = result.site_seo;
  const lh = result.lighthouse;
  const tracking = result.tracking || {};
  const metrics = result.metrics || {};

  const crawlPages = site?.pages || [];
  const externalDomains = new Set();
  let totalExternal = 0;
  for (const p of crawlPages) {
    totalExternal += p.external_links || 0;
  }

  const sitemapFound = metrics.has_sitemap ?? !!result.metrics?.has_sitemap;
  const robotsFound = metrics.has_robots ?? !!result.metrics?.has_robots;

  return {
    source: "brandbees-scanner/integrated",
    modules: {
      seo_audit: {
        status: seo ? "complete" : "unavailable",
        score: seo?.score ?? null,
        summary: seo?.summary ?? null,
        checks_passed: seo?.checks?.filter((c) => c.status === "pass").length ?? 0,
        checks_warn: seo?.checks?.filter((c) => c.status === "warn").length ?? 0,
        checks_fail: seo?.checks?.filter((c) => c.status === "fail").length ?? 0,
        groups: seo?.groups ? Object.keys(seo.groups) : [],
      },
      page_speed_analyzer: {
        status: lh?.mobile || lh?.desktop ? "complete" : "estimated",
        mobile: lh?.mobile?.scores ?? null,
        desktop: lh?.desktop?.scores ?? null,
        core_web_vitals: lh?.mobile?.core_web_vitals ?? null,
        opportunities: (lh?.mobile?.opportunities || []).slice(0, 5),
        ttfb_ms: metrics.ttfb_ms ?? null,
        load_ms: metrics.total_ms ?? null,
      },
      sitemap_generator: {
        status: sitemapFound ? "found" : "missing",
        robots_txt: robotsFound ? "found" : "missing",
        robots_crawl_score: result.robots_txt?.crawl_health?.score ?? null,
        robots_ai_score: result.robots_txt?.ai_visibility?.score ?? null,
        googlebot_home: result.robots_txt?.crawl_health?.googlebot_home ?? null,
        urls_discovered_in_crawl: crawlPages.map((p) => p.url),
        url_count: crawlPages.length,
        duplicate_titles: site?.cross_page?.duplicate_titles?.length ?? 0,
      },
      internal_linking: {
        status: site ? "complete" : "unavailable",
        pages_crawled: site?.summary?.pages_crawled ?? 0,
        broken_internal_links: site?.cross_page?.broken_links?.length ?? 0,
        broken_samples: (site?.cross_page?.broken_links || []).slice(0, 5),
        orphan_risk_pages: crawlPages.filter((p) => (p.internal_links || 0) < 2 && p.depth > 0).length,
        avg_internal_links: crawlPages.length
          ? Math.round(crawlPages.reduce((s, p) => s + (p.internal_links || 0), 0) / crawlPages.length)
          : 0,
      },
      content_optimization: {
        status: seo ? "complete" : "unavailable",
        word_count: seo?.stats?.approximate_word_count ?? null,
        title_length: seo?.stats?.title_length ?? null,
        meta_description_length: seo?.stats?.meta_description_length ?? null,
        images_missing_alt: seo?.stats?.images_missing_alt ?? null,
        thin_pages: crawlPages.filter((p) => (p.word_count || 0) < 100 && (p.word_count || 0) > 0).length,
        pages_missing_meta: site?.summary?.pages_missing_meta ?? 0,
        pages_missing_h1: site?.summary?.pages_missing_h1 ?? 0,
      },
      social_media_integration: {
        status: "complete",
        google_analytics: !!(tracking.ga4 || tracking.gtag),
        google_tag_manager: !!tracking.gtm,
        meta_pixel: !!tracking.meta_pixel,
        hotjar: !!tracking.hotjar,
        open_graph: seo?.checks?.some((c) => c.id === "og_title" && c.status === "pass") ?? false,
        twitter_cards: seo?.checks?.some((c) => c.id === "twitter_card" && c.status === "pass") ?? false,
      },
      backlink_checker: {
        status: "partial",
        report_visible: false,
        note: "Inbound backlink counts require a third-party link index (Ahrefs/Moz). We report outbound external links found during crawl.",
        external_links_detected: totalExternal,
        unique_external_domains: externalDomains.size,
      },
      rank_checker: {
        status: "requires_api",
        report_visible: false,
        note: "Keyword ranking positions require a SERP API key.",
        keywords_checked: 0,
      },
      competitor_analysis: {
        status: "requires_input",
        report_visible: false,
        note: "Pass competitor domains via API to enable side-by-side comparison.",
        competitors: [],
      },
    },
  };
}
