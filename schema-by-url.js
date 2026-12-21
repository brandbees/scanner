/** Build per-URL schema map for API + report. */

function pageAnchorId(url) {
  try {
    const p = new URL(url).pathname.replace(/\/$/, "") || "home";
    const slug = p.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60);
    return `page-${slug || "home"}`;
  } catch {
    return "page-home";
  }
}

function pageLabel(url) {
  try {
    const p = new URL(url).pathname.replace(/\/$/, "") || "";
    if (!p) return "Home";
    return p.startsWith("/") ? p : `/${p}`;
  } catch {
    return url;
  }
}

export function buildSchemaByUrl(siteSeo, finalUrl, structuredData) {
  const byUrl = new Map();

  for (const p of siteSeo?.pages || []) {
    byUrl.set(p.url, {
      url: p.url,
      page_label: pageLabel(p.url),
      anchor_id: pageAnchorId(p.url),
      title: p.title || null,
      depth: p.depth ?? 0,
      schema_types: p.schema_types || [],
      schema_formats: p.schema_formats || [],
      schema_blocks: p.schema_blocks || [],
      schema_block_count: p.schema_block_count ?? (p.schema_blocks || []).length,
      issue_count: (p.issues || []).length,
      issues: p.issue_details || [],
    });
  }

  const homeTypes = structuredData?.rich_result_eligible || [];
  const norm = (u) => {
    try {
      const x = new URL(u);
      let s = x.origin + x.pathname;
      if (s.endsWith("/") && s.length > 1) s = s.slice(0, -1);
      return s;
    } catch {
      return u;
    }
  };
  const homeKey = [...byUrl.keys()].find((k) => norm(k) === norm(finalUrl));
  if (!homeKey && homeTypes.length) {
    byUrl.set(finalUrl, {
      url: finalUrl,
      page_label: pageLabel(finalUrl),
      anchor_id: pageAnchorId(finalUrl),
      title: null,
      depth: 0,
      schema_types: homeTypes,
      schema_formats: ["JSON-LD"],
      schema_blocks: (structuredData?.json_ld || []).map((b, i) => ({
        types: b.types || [],
        preview: JSON.stringify(b.node || b, null, 2).slice(0, 2400),
        block_index: i + 1,
      })),
      schema_block_count: structuredData?.json_ld?.length || 0,
      issue_count: 0,
      issues: [],
    });
  }

  const pages = [...byUrl.values()].sort((a, b) => a.depth - b.depth || a.url.localeCompare(b.url));
  return {
    pages,
    total_pages_with_schema: pages.filter((p) => p.schema_types.length > 0).length,
    total_pages_crawled: pages.length,
    homepage_json_ld_blocks: structuredData?.json_ld?.length || 0,
  };
}
