/**
 * Structured data detection: JSON-LD, microdata, RDFa, and local-business signals.
 */

const LOCAL_BUSINESS_TYPES = new Set([
  "LocalBusiness",
  "ProfessionalService",
  "Dentist",
  "LegalService",
  "HomeAndConstructionBusiness",
  "HealthAndBeautyBusiness",
  "FoodEstablishment",
  "Store",
  "AutoRepair",
  "Plumber",
  "Electrician",
  "RoofingContractor",
  "RealEstateAgent",
  "MedicalBusiness",
  "VeterinaryCare",
]);

const SCHEMA_REQUIRED_HINTS = {
  LocalBusiness: ["name", "address"],
  Organization: ["name"],
  WebSite: ["name", "url"],
  Product: ["name"],
  Article: ["headline", "author"],
};

const LOCAL_SIGNAL_RE = /\b(street|avenue|ave\.?|road|rd\.?|suite|ste\.?|zip|postal)\b/i;
const PHONE_RE = /(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/;

function collectJsonLdNodes(raw) {
  const nodes = [];
  try {
    const parsed = JSON.parse(raw.trim());
    const walk = (node) => {
      if (!node) return;
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (typeof node !== "object") return;
      if (node["@graph"]) walk(node["@graph"]);
      nodes.push(node);
      if (node["@type"]) return;
      for (const v of Object.values(node)) {
        if (v && typeof v === "object") walk(v);
      }
    };
    walk(parsed);
  } catch {
    /* invalid JSON-LD */
  }
  return nodes;
}

function typesFromNode(node) {
  const t = node["@type"];
  if (!t) return [];
  return Array.isArray(t) ? t.map(String) : [String(t)];
}

function fieldsPresent(node) {
  const keys = new Set();
  for (const [k, v] of Object.entries(node)) {
    if (k.startsWith("@")) continue;
    if (v !== null && v !== undefined && String(v).trim() !== "") keys.add(k);
  }
  return [...keys];
}

function topLevelJsonLdNodes(parsed) {
  if (!parsed || typeof parsed !== "object") return [];
  if (Array.isArray(parsed)) return parsed.filter((n) => n && typeof n === "object");
  if (Array.isArray(parsed["@graph"])) return parsed["@graph"].filter((n) => n && typeof n === "object");
  return [parsed];
}

/**
 * Lightweight per-page schema extraction for site crawler.
 * Reports top-level @types per JSON-LD block (not every nested node).
 * @param {import("cheerio").CheerioAPI} $
 */
export function quickSchemaForPage($) {
  const types = new Set();
  const formats = new Set();
  const blocks = [];

  $("script[type=\"application/ld+json\"]").each((_, el) => {
    const raw = $(el).html() || "";
    const trimmed = raw.trim();
    if (!trimmed) return;
    formats.add("JSON-LD");
    const blockTypes = [];
    try {
      const parsed = JSON.parse(trimmed);
      for (const node of topLevelJsonLdNodes(parsed)) {
        typesFromNode(node).forEach((t) => { types.add(t); blockTypes.push(t); });
      }
      blocks.push({
        types: [...new Set(blockTypes)],
        preview: trimmed.length > 2400 ? `${trimmed.slice(0, 2400)}…` : trimmed,
      });
    } catch {
      blocks.push({ types: [], preview: trimmed.slice(0, 400), parse_error: true });
    }
  });

  $("[itemscope][itemtype]").each((_, el) => {
    const itemtype = ($(el).attr("itemtype") || "").replace(/^https?:\/\/schema\.org\//i, "");
    if (itemtype) {
      types.add(itemtype);
      formats.add("Microdata");
    }
  });

  $("[typeof]").each((_, el) => {
    const typeofVal = ($(el).attr("typeof") || "").trim();
    if (typeofVal) {
      types.add(typeofVal.split(":").pop());
      formats.add("RDFa");
    }
  });

  return {
    types: [...types].slice(0, 12),
    formats: [...formats],
    blocks,
    block_count: blocks.length,
  };
}

function detectLocalServiceSignals({ title, metaDescription, h1Text, bodyText }) {
  const blob = `${title || ""} ${metaDescription || ""} ${h1Text || ""} ${bodyText || ""}`.slice(0, 8000);
  const hasPhone = PHONE_RE.test(blob);
  const hasAddressHint = LOCAL_SIGNAL_RE.test(blob);
  const hasLocalKeywords = /\b(near me|serving|located in|our (office|clinic|salon|shop))\b/i.test(blob);
  return {
    likely_local_service: hasPhone && (hasAddressHint || hasLocalKeywords),
    has_phone_in_content: hasPhone,
    has_address_hint: hasAddressHint,
  };
}

/**
 * @param {object} opts
 * @param {import("cheerio").CheerioAPI} opts.$
 * @param {string} [opts.title]
 * @param {string} [opts.metaDescription]
 */
export function detectStructuredData(opts) {
  const { $, title, metaDescription } = opts;
  const issues = [];
  const jsonLdBlocks = [];
  const microdata = [];
  const rdfa = [];
  const richTypes = new Set();

  $("script[type=\"application/ld+json\"]").each((_, el) => {
    const raw = $(el).html() || "";
    const nodes = collectJsonLdNodes(raw);
    if (!nodes.length) {
      jsonLdBlocks.push({ valid: false, types: [], fields_present: [], fields_missing: [], error: "parse_failed" });
      return;
    }
    for (const node of nodes) {
      const types = typesFromNode(node);
      types.forEach((t) => richTypes.add(t));
      const present = fieldsPresent(node);
      const missing = [];
      for (const t of types) {
        for (const req of SCHEMA_REQUIRED_HINTS[t] || []) {
          if (!present.includes(req)) missing.push(`${t}.${req}`);
        }
      }
      jsonLdBlocks.push({
        valid: true,
        types,
        fields_present: present,
        fields_missing: [...new Set(missing)],
      });
    }
  });

  $("[itemscope][itemtype]").each((_, el) => {
    const itemtype = ($(el).attr("itemtype") || "").replace(/^https?:\/\/schema\.org\//i, "");
    const props = [];
    $(el).find("[itemprop]").each((__, p) => {
      const name = $(p).attr("itemprop");
      if (name) props.push(name);
    });
    if (itemtype) {
      microdata.push({ type: itemtype, properties: [...new Set(props)].slice(0, 20) });
      richTypes.add(itemtype);
    }
  });

  $("[typeof]").each((_, el) => {
    const typeofVal = ($(el).attr("typeof") || "").trim();
    const props = [];
    $(el).find("[property]").each((__, p) => {
      const name = $(p).attr("property");
      if (name) props.push(name);
    });
    if (typeofVal) {
      rdfa.push({ type: typeofVal, properties: [...new Set(props)].slice(0, 20) });
      richTypes.add(typeofVal.split(":").pop());
    }
  });

  const h1Text = $("h1").first().text().replace(/\s+/g, " ").trim();
  const bodyText = $("body").text().replace(/\s+/g, " ").trim();
  const localSignals = detectLocalServiceSignals({ title, metaDescription, h1Text, bodyText });

  const hasLocalBusinessSchema = [...richTypes].some((t) => LOCAL_BUSINESS_TYPES.has(t));
  const local_business_detected = hasLocalBusinessSchema || localSignals.likely_local_service;

  if (jsonLdBlocks.length === 0 && microdata.length === 0 && rdfa.length === 0) {
    issues.push({
      category: "seo",
      severity: "medium",
      title: "No structured data detected",
      evidence: "No JSON-LD, microdata, or RDFa blocks found on the homepage.",
      recommendation: "Add JSON-LD (Organization, WebSite, or LocalBusiness) to improve rich-result eligibility.",
    });
  }

  if (localSignals.likely_local_service && !hasLocalBusinessSchema) {
    issues.push({
      category: "seo",
      severity: "medium",
      title: "Local business signals without LocalBusiness schema",
      evidence: "Page content suggests a local service business but no LocalBusiness JSON-LD was found.",
      recommendation: "Add LocalBusiness or ProfessionalService schema with name, address, telephone, and openingHours.",
    });
  }

  for (const block of jsonLdBlocks) {
    if (!block.valid) {
      issues.push({
        category: "seo",
        severity: "low",
        title: "Invalid JSON-LD block",
        evidence: "One or more application/ld+json scripts could not be parsed.",
        recommendation: "Validate JSON-LD syntax with Google's Rich Results Test.",
      });
      break;
    }
    if (block.fields_missing?.length) {
      issues.push({
        category: "seo",
        severity: "low",
        title: "Incomplete structured data",
        evidence: `Missing recommended fields: ${block.fields_missing.slice(0, 4).join(", ")}.`,
        recommendation: "Complete required schema.org properties for the declared @type.",
      });
      break;
    }
  }

  return {
    json_ld: jsonLdBlocks,
    microdata,
    rdfa,
    local_business_detected,
    local_signals: localSignals,
    rich_result_eligible: [...richTypes].slice(0, 12),
    issues,
  };
}
