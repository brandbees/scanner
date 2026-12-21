/**
 * Safe contact-form detection and health checks.
 * Reads HTML and may GET form action URLs. Never POSTs or submits a form.
 */

import { load } from "cheerio";
import { SCANNER_FETCH_HEADERS } from "./scanner-http.js";

const FETCH_HEADER_SETS = [
  SCANNER_FETCH_HEADERS,
  { "user-agent": "BrandbeesScanner/1.0 (+https://scanner.brandbees.net)", accept: "text/html,*/*" },
  { "user-agent": "Mozilla/5.0", accept: "text/html,*/*" },
];

const CONTACT_PATH_RE = /\/(contact|contact-us|contactus|get-in-touch|getintouch|enquiry|enquire|inquiry|quote|request-a-quote|support|hello|reach-us|audit|demo|scanner|site-health-check|health-check|get-started)(\/|$|\?)/i;
const CONTACT_HINT_RE = /\b(contact|enquiry|enquire|inquiry|get in touch|request a quote|quote request|message us|write to us)\b/i;
const SEARCH_HINT_RE = /\b(search|query)\b/i;
const LOGIN_HINT_RE = /\b(login|log-in|signin|sign-in|register|signup|sign-up|password)\b/i;
const NEWSLETTER_HINT_RE = /\b(newsletter|subscribe|mailing list)\b/i;
const COMMENT_HINT_RE = /\b(comment|reply|respond)\b/i;

const KNOWN_FORM_HOSTS = [
  "formspree.io",
  "getform.io",
  "usebasin.com",
  "forms.hubspot.com",
  "hsforms.com",
  "wufoo.com",
  "jotform.com",
  "typeform.com",
  "docs.google.com",
  "forms.gle",
  "netlify.com",
  "formsubmit.co",
  "fabform.io",
  "web3forms.com",
];

const EMBED_HOST_RE = /(hsforms\.net|hubspot\.com|typeform\.com|jotform\.com|google\.com\/forms|forms\.gle|wufoo\.com|formstack\.com)/i;

function absUrl(raw, base) {
  try {
    return new URL(String(raw || ""), base).toString();
  } catch {
    return "";
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

function sameSite(a, b) {
  const ha = hostOf(a);
  const hb = hostOf(b);
  return !!ha && ha === hb;
}

function knownFormHost(url) {
  const host = hostOf(url);
  return KNOWN_FORM_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

function fieldLabel($, el) {
  const id = $(el).attr("id");
  if (id) {
    const byFor = $(`label[for="${id.replace(/"/g, "")}"]`).first().text().replace(/\s+/g, " ").trim();
    if (byFor) return byFor.slice(0, 80);
  }
  const wrap = $(el).closest("label").text().replace(/\s+/g, " ").trim();
  if (wrap) return wrap.slice(0, 80);
  return ($(el).attr("aria-label") || $(el).attr("placeholder") || "").trim().slice(0, 80);
}

function collectFields($, form) {
  const fields = [];
  $(form).find("input, textarea, select").each((_, el) => {
    const tag = (el.tagName || "").toLowerCase();
    const type = tag === "textarea" ? "textarea" : tag === "select" ? "select" : String($(el).attr("type") || "text").toLowerCase();
    if (["hidden", "submit", "button", "image", "reset"].includes(type)) return;
    const name = String($(el).attr("name") || $(el).attr("id") || "").trim();
    fields.push({
      tag,
      type,
      name,
      required: $(el).is("[required]") || $(el).attr("aria-required") === "true",
      label: fieldLabel($, el),
    });
  });
  return fields;
}

function formBlob($, form, pageUrl) {
  const action = String($(form).attr("action") || "");
  const id = String($(form).attr("id") || "");
  const cls = String($(form).attr("class") || "");
  const name = String($(form).attr("name") || "");
  const aria = String($(form).attr("aria-label") || "");
  const nearby = $(form).prevAll("h1,h2,h3,h4,legend").first().text();
  return `${action} ${id} ${cls} ${name} ${aria} ${nearby} ${pageUrl}`.toLowerCase();
}

function classifyForm($, form, pageUrl, fields) {
  const blob = formBlob($, form, pageUrl);
  const types = new Set(fields.map((f) => f.type));
  const names = fields.map((f) => `${f.name} ${f.label}`.toLowerCase()).join(" ");
  const hasPassword = types.has("password");
  const hasSearch = types.has("search") || fields.some((f) => /^(s|q|query|search)$/i.test(f.name));
  const hasEmail = types.has("email") || /\b(e-?mail)\b/.test(names);
  const hasTextarea = types.has("textarea") || fields.some((f) => f.tag === "textarea");
  const hasPhone = types.has("tel") || /\b(phone|mobile|tel)\b/.test(names);
  const hasName = /\b(name|fullname|first.?name|your-name)\b/.test(names);
  const hasMessage = hasTextarea || /\b(message|comment|enquiry|inquiry|details)\b/.test(names);

  if (hasPassword || LOGIN_HINT_RE.test(blob)) return "login";
  if (hasSearch && !hasEmail && !hasMessage) return "search";
  if (SEARCH_HINT_RE.test(blob) && !hasEmail && !hasMessage) return "search";
  if (fields.length && fields.every((f) => f.type === "checkbox") && /search|asp_gen/.test(`${blob} ${names}`)) return "search";
  if (NEWSLETTER_HINT_RE.test(blob) && hasEmail && !hasMessage && !hasPhone) return "newsletter";
  if (COMMENT_HINT_RE.test(blob) && !CONTACT_HINT_RE.test(blob)) return "comment";
  if (/\b(lead|contact|quote|gform_wrapper|wpcf7|wpforms)\b/.test(blob) && (hasEmail || hasMessage || hasName)) return "contact";
  if (CONTACT_HINT_RE.test(blob) && (hasEmail || hasMessage || hasName || hasPhone)) return "contact";
  if (hasMessage && (hasEmail || hasName || hasPhone)) return "contact";
  if (hasEmail && (hasName || hasPhone) && fields.length >= 2) return "contact";
  return "other";
}

function actionPath(url) {
  try {
    return new URL(url).pathname.replace(/\/$/, "") || "/";
  } catch {
    return String(url || "");
  }
}

function pluginFormId($, form, plugin) {
  const id = String($(form).attr("id") || "");
  const cls = String($(form).attr("class") || "");
  const wrapId = String($(form).closest("[id*='gform_wrapper'], [id*='wpforms'], [id^='gf_']").attr("id") || "");
  const hay = `${id} ${cls} ${wrapId}`;
  const gravity = hay.match(/gform(?:_wrapper)?_(\d+)/i) || hay.match(/\bgf_(\d+)\b/i);
  if (gravity) return `gravity-forms:gf_${gravity[1]}`;
  const cf7Class = cls.match(/wpcf7-f(\d+)/i);
  const cf7Hidden = String($(form).find('input[name="_wpcf7"]').attr("value") || "").trim();
  if (cf7Class) return `cf7:${cf7Class[1]}`;
  if (cf7Hidden) return `cf7:${cf7Hidden}`;
  const wpforms = hay.match(/wpforms(?:-form)?-(\d+)/i);
  if (wpforms) return `wpforms:${wpforms[1]}`;
  if (id) return `${plugin || "form"}:${id}`;
  return null;
}

function formFingerprint(form) {
  if (form.plugin_id) return form.plugin_id;
  const names = [...new Set((form.fields || []).map((f) => f.name).filter(Boolean))].sort().join(",");
  return `${form.kind}|${form.method}|${actionPath(form.action_url)}|${names}`;
}

function groupForms(forms) {
  const map = new Map();
  for (const form of forms) {
    const fingerprint = formFingerprint(form);
    const existing = map.get(fingerprint);
    if (!existing) {
      map.set(fingerprint, {
        ...form,
        fingerprint,
        pages_found_on: [form.page_url],
        instances_count: 1,
      });
      continue;
    }
    if (!existing.pages_found_on.includes(form.page_url)) existing.pages_found_on.push(form.page_url);
    existing.instances_count = existing.pages_found_on.length;
  }
  return [...map.values()];
}

function detectCaptcha($, form) {
  const $form = $(form);
  const markers = [];
  if ($form.find(".g-recaptcha, .ginput_recaptcha, [name='g-recaptcha-response'], textarea[name='g-recaptcha-response']").length) {
    markers.push("recaptcha");
  }
  if ($form.find(".h-captcha, [name='h-captcha-response'], textarea[name='h-captcha-response']").length) {
    markers.push("hcaptcha");
  }
  if ($form.find(".cf-turnstile, [name='cf-turnstile-response']").length) {
    markers.push("turnstile");
  }
  return markers;
}

function detectPlugin($, form) {
  const cls = `${$(form).attr("class") || ""} ${$(form).attr("id") || ""}`.toLowerCase();
  if (/wpcf7/.test(cls)) return "contact-form-7";
  if (/wpforms/.test(cls)) return "wpforms";
  if (/gform_/.test(cls) || $(form).closest(".gform_wrapper").length) return "gravity-forms";
  if (/ninja-forms|nf-form/.test(cls)) return "ninja-forms";
  if (/frm-fluent|fluentform/.test(cls)) return "fluent-forms";
  if (/formidable/.test(cls)) return "formidable";
  return null;
}

function extractEmbeds($, pageUrl) {
  const embeds = [];
  $("iframe[src]").each((_, el) => {
    const src = absUrl($(el).attr("src"), pageUrl);
    if (src && EMBED_HOST_RE.test(src)) {
      embeds.push({ page_url: pageUrl, src, kind: "iframe" });
    }
  });
  return embeds;
}

export function extractFormsFromHtml(html, pageUrl) {
  const $ = load(html || "");
  const forms = [];
  $("form").each((idx, form) => {
    const fields = collectFields($, form);
    const kind = classifyForm($, form, pageUrl, fields);
    const rawAction = String($(form).attr("action") || "").trim();
    const method = String($(form).attr("method") || "get").trim().toLowerCase() || "get";
    const actionUrl = rawAction && !/^javascript:/i.test(rawAction) && rawAction !== "#"
      ? absUrl(rawAction, pageUrl)
      : pageUrl;
    const plugin = detectPlugin($, form);
    forms.push({
      page_url: pageUrl,
      index: idx,
      kind,
      id: $(form).attr("id") || null,
      plugin_id: pluginFormId($, form, plugin),
      method,
      action_raw: rawAction || null,
      action_url: actionUrl || pageUrl,
      plugin,
      captcha: detectCaptcha($, form),
      field_count: fields.length,
      fields: fields.slice(0, 20),
      has_email: fields.some((f) => f.type === "email" || /e-?mail/i.test(`${f.name} ${f.label}`)),
      has_message: fields.some((f) => f.tag === "textarea" || /message|comment|enquiry|inquiry/i.test(`${f.name} ${f.label}`)),
      has_name: fields.some((f) => /name/i.test(`${f.name} ${f.label}`)),
      unlabeled_required: fields.filter((f) => f.required && !f.label).map((f) => f.name || f.type),
    });
  });

  const mailtos = [];
  const tels = [];
  $("a[href]").each((_, el) => {
    const href = String($(el).attr("href") || "").trim();
    if (/^mailto:/i.test(href)) mailtos.push(href.slice(0, 120));
    if (/^tel:/i.test(href)) tels.push(href.slice(0, 40));
  });

  const contactLinks = [];
  $("a[href]").each((_, el) => {
    const href = absUrl($(el).attr("href"), pageUrl);
    if (href && sameSite(href, pageUrl) && CONTACT_PATH_RE.test(href)) contactLinks.push(href.split("#")[0]);
  });

  return {
    forms,
    embeds: extractEmbeds($, pageUrl),
    mailtos: [...new Set(mailtos)].slice(0, 5),
    tels: [...new Set(tels)].slice(0, 5),
    contact_links: [...new Set(contactLinks)].slice(0, 8),
  };
}

async function fetchHtml(url) {
  let last = { ok: false, status: null, html: "", final_url: url, error: null };
  for (const headers of FETCH_HEADER_SETS) {
    try {
      const r = await fetch(url, { method: "GET", redirect: "follow", headers });
      const html = await r.text();
      last = { ok: r.status >= 200 && r.status < 400 && r.status !== 202, status: r.status, html, final_url: r.url || url, error: null };
      if (last.ok && html && html.length > 80) return last;
      if (r.status === 404 || r.status === 410) return last;
    } catch (e) {
      last.error = e && e.message ? e.message : "fetch_failed";
    }
  }
  return last;
}

async function probeActionUrl(actionUrl) {
  if (!actionUrl) return { status: null, verdict: "missing", method: "GET" };
  let last = { status: null, verdict: "unreachable", method: "GET", final_url: actionUrl };
  for (const headers of FETCH_HEADER_SETS) {
    try {
      const r = await fetch(actionUrl, { method: "GET", redirect: "follow", headers });
      const status = r.status;
      last = { status, verdict: "unverified", method: "GET", final_url: r.url || actionUrl };
      if (status === 404 || status === 410) {
        last.verdict = "broken";
        return last;
      }
      if (status === 202 || status === 403 || status === 401 || status === 405 || status === 400 || status === 422) {
        last.verdict = "exists";
        return last;
      }
      if (status >= 200 && status < 400) {
        last.verdict = "exists";
        return last;
      }
      if (status >= 500) last.verdict = "unverified";
    } catch {
      last.verdict = "unreachable";
    }
  }
  return last;
}

function normalizePageUrl(url) {
  try {
    const u = new URL(url);
    u.hash = "";
    return u.toString();
  } catch {
    return String(url || "");
  }
}

function extraLeadPageCandidates({ homepageUrl, extracts, crawlPages, alreadyChecked }) {
  const urls = new Set();
  for (const ex of extracts) {
    for (const href of ex.contact_links || []) urls.add(normalizePageUrl(href));
  }
  for (const page of crawlPages || []) {
    if (page?.url && CONTACT_PATH_RE.test(page.url)) urls.add(normalizePageUrl(page.url));
  }
  const checked = new Set([...alreadyChecked].map(normalizePageUrl));
  return [...urls].filter((url) => url && sameSite(url, homepageUrl) && !checked.has(url)).slice(0, 4);
}

function healthForForm(form, pageUrl) {
  const issues = [];
  const pageHttps = String(pageUrl).startsWith("https://");
  const action = form.action_url || "";

  if (/^javascript:/i.test(form.action_raw || "")) {
    issues.push({
      severity: "medium",
      title: "Contact form action is JavaScript-only",
      evidence: `${pageUrl} form #${form.index} uses action="${form.action_raw}".`,
      recommendation: "Give the form a real HTTPS action URL so submissions still work if scripts fail.",
    });
  }

  if (pageHttps && action.startsWith("http://")) {
    issues.push({
      severity: "medium",
      title: "Contact form submits over HTTP",
      evidence: `${pageUrl} posts to ${action}.`,
      recommendation: "Point the form action to HTTPS so names, emails, and messages are not sent in the clear.",
    });
  }

  if (action && !sameSite(action, pageUrl) && !knownFormHost(action)) {
    issues.push({
      severity: "medium",
      title: "Contact form submits to an unknown external host",
      evidence: `${pageUrl} action is ${action}.`,
      recommendation: "Confirm this endpoint is yours or a known form provider. Unknown hosts can leak enquiries.",
    });
  }

  if (form.kind === "contact" && !form.has_email && !form.has_message) {
    issues.push({
      severity: "medium",
      title: "Contact form missing email or message field",
      evidence: `${pageUrl} form #${form.index} has ${form.field_count} field(s) but no email/message input.`,
      recommendation: "Add an email field and a message box so visitors can actually send an enquiry.",
    });
  }

  if (form.unlabeled_required?.length) {
    issues.push({
      severity: "low",
      title: "Required contact fields have no label",
      evidence: `${pageUrl}: ${form.unlabeled_required.slice(0, 6).join(", ")}`,
      recommendation: "Add visible labels or aria-label on required fields so the form is usable.",
    });
  }

  if (form.action_probe?.verdict === "broken") {
    issues.push({
      severity: "high",
      title: "Contact form action URL is broken",
      evidence: `${action} returned HTTP ${form.action_probe.status}.`,
      recommendation: "Fix the form action URL. Visitors cannot submit this form.",
    });
  }

  return issues;
}

export async function analyzeContactForms({
  html,
  $,
  pageUrl,
  crawlPages = [],
} = {}) {
  const homepageUrl = pageUrl;
  const homepageExtract = extractFormsFromHtml(html || "", homepageUrl);

  const pagesChecked = [{ url: homepageUrl, status: 200, source: "homepage" }];
  const extracts = [{ url: homepageUrl, ...homepageExtract }];
  const checked = new Set([normalizePageUrl(homepageUrl)]);

  for (const page of crawlPages || []) {
    const url = page?.url;
    if (!url || !page._html) continue;
    const key = normalizePageUrl(url);
    if (checked.has(key)) continue;
    checked.add(key);
    pagesChecked.push({ url, status: page.status_code || 200, source: "crawl", ok: true });
    extracts.push({ url, ...extractFormsFromHtml(page._html, url) });
  }

  const extraUrls = extraLeadPageCandidates({
    homepageUrl,
    extracts,
    crawlPages,
    alreadyChecked: checked,
  });

  for (const url of extraUrls) {
    const fetched = await fetchHtml(url);
    const finalUrl = fetched.final_url || url;
    pagesChecked.push({ url: finalUrl, status: fetched.status, source: "lead-page", ok: fetched.ok });
    checked.add(normalizePageUrl(url));
    checked.add(normalizePageUrl(finalUrl));
    if (fetched.ok && fetched.html) {
      extracts.push({ url: finalUrl, ...extractFormsFromHtml(fetched.html, finalUrl) });
    }
  }

  const forms = groupForms(extracts.flatMap((ex) => ex.forms));
  const contactForms = forms.filter((f) => f.kind === "contact");
  const embeds = extracts.flatMap((ex) => ex.embeds);
  const mailtos = [...new Set(extracts.flatMap((ex) => ex.mailtos))];
  const tels = [...new Set(extracts.flatMap((ex) => ex.tels))];

  const probed = new Set();
  for (const form of contactForms) {
    const key = form.action_url;
    if (!key || probed.has(key)) {
      form.action_probe = form.action_probe || { verdict: "skipped", method: "GET", status: null };
      continue;
    }
    probed.add(key);
    form.action_probe = await probeActionUrl(key);
  }

  const issues = [];
  const pushIssue = (issue) => {
    issues.push({ category: "other", ...issue });
  };

  for (const form of contactForms) {
    for (const issue of healthForForm(form, form.page_url)) pushIssue(issue);
  }

  const contactPagesChecked = pagesChecked.filter((p) => p.source === "lead-page" || CONTACT_PATH_RE.test(p.url || ""));
  const contactPageMissingForm = contactPagesChecked.filter((p) => p.ok !== false && p.status === 200).filter((p) => {
    const found = contactForms.some((f) => (f.pages_found_on || [f.page_url]).some((u) => normalizePageUrl(u) === normalizePageUrl(p.url)));
    const embed = embeds.some((e) => normalizePageUrl(e.page_url) === normalizePageUrl(p.url));
    return !found && !embed;
  });

  if (!contactForms.length && !embeds.length) {
    if (contactPageMissingForm.length) {
      pushIssue({
        severity: "medium",
        title: "Contact page has no detectable form",
        evidence: `${contactPageMissingForm.map((p) => p.url).join(", ")} loaded, but no contact form or known form embed was found in HTML.`,
        recommendation: "Put a working contact form on the contact page, or a known embed (HubSpot, Typeform, etc.). JS-only widgets that never render HTML cannot be verified here.",
      });
    } else if (!mailtos.length && !tels.length) {
      pushIssue({
        severity: "low",
        title: "No contact form detected",
        evidence: `Checked ${pagesChecked.length} page(s). No contact form, form embed, mailto, or tel link found.`,
        recommendation: "Add a contact form or at least a mailto/tel link so visitors can reach you.",
      });
    }
  }

  for (const page of contactPagesChecked) {
    if (page.status === 404 || page.status === 410) {
      pushIssue({
        severity: "high",
        title: "Contact page is broken",
        evidence: `${page.url} returned HTTP ${page.status}.`,
        recommendation: "Restore the contact page or update links that point to it.",
      });
    }
  }

  const broken = contactForms.filter((f) => f.action_probe?.verdict === "broken").length;
  const healthy = contactForms.filter((f) => f.action_probe?.verdict === "exists" || f.action_probe?.verdict === "skipped").length;
  let status = "none";
  if (contactForms.length || embeds.length) status = issues.some((i) => i.severity === "high" || i.severity === "medium") ? "issues" : "ok";
  else if (mailtos.length || tels.length) status = "fallback_only";

  return {
    mode: "detect_and_health",
    submitted: false,
    note: "Forms were inspected in HTML only. No form was submitted.",
    status,
    pages_checked: pagesChecked,
    forms_found: forms.length,
    contact_forms: contactForms.length,
    total_instances: forms.reduce((n, f) => n + (f.instances_count || 1), 0),
    embeds,
    mailtos,
    tels,
    forms: forms.map((f) => ({
      page_url: f.page_url,
      pages_found_on: (f.pages_found_on || [f.page_url]).slice(0, 20),
      instances_count: f.instances_count || 1,
      fingerprint: f.fingerprint || null,
      plugin_id: f.plugin_id || null,
      kind: f.kind,
      method: f.method,
      action_url: f.action_url,
      plugin: f.plugin,
      captcha: f.captcha,
      field_count: f.field_count,
      has_email: f.has_email,
      has_message: f.has_message,
      has_name: f.has_name,
      unlabeled_required: f.unlabeled_required,
      action_probe: f.kind === "contact" ? f.action_probe : null,
      fields: f.fields,
    })),
    summary: {
      status,
      contact_forms: contactForms.length,
      total_instances: contactForms.reduce((n, f) => n + (f.instances_count || 1), 0),
      healthy_actions: healthy,
      broken_actions: broken,
      captcha_forms: contactForms.filter((f) => f.captcha.length).length,
      embeds: embeds.length,
      issue_count: issues.length,
    },
    issues,
  };
}
