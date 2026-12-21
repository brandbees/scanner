import { esc } from "../helpers.js";

function statusTag(status) {
  if (status === "ok") return `<span class="tag tag--ok">Looks usable</span>`;
  if (status === "issues") return `<span class="tag tag--warn">Needs a look</span>`;
  if (status === "fallback_only") return `<span class="tag tag--warn">Email / phone only</span>`;
  return `<span class="tag tag--warn">No form found</span>`;
}

function probeLabel(probe) {
  if (!probe) return "Not probed";
  if (probe.verdict === "exists") return `Action reachable${probe.status ? ` · HTTP ${probe.status}` : ""}`;
  if (probe.verdict === "broken") return `Action broken · HTTP ${probe.status}`;
  if (probe.verdict === "unreachable") return "Action unreachable";
  return "Action not verified";
}

export function renderContactFormsSection(result) {
  const data = result.contact_forms;
  if (!data) {
    return `<div class="card"><p class="card-lead">Contact form check was not available for this scan.</p></div>`;
  }

  const forms = (data.forms || []).filter((f) => f.kind === "contact");
  const others = (data.forms || []).filter((f) => f.kind !== "contact");
  const embeds = data.embeds || [];

  const formCards = forms.map((f) => `
    <article class="form-card ${f.action_probe?.verdict === "broken" ? "form-card--bad" : "form-card--ok"}">
      <div class="form-card__top">
        <strong>${esc(f.plugin_id || f.plugin || "Contact form")}</strong>
        <span>${esc(probeLabel(f.action_probe))}</span>
      </div>
      <div class="form-card__url"><a href="${esc(f.page_url)}" target="_blank" rel="noopener">${esc(f.page_url)}</a></div>
      <div class="form-card__meta">${esc((f.method || "get").toUpperCase())} · ${f.field_count} field(s)${f.has_email ? " · email" : ""}${f.has_message ? " · message" : ""}${f.captcha?.length ? ` · ${esc(f.captcha.join(", "))}` : ""}${f.instances_count > 1 ? ` · Found on ${f.instances_count} pages` : ""}</div>
      <div class="form-card__action">${esc(f.action_url || "same page")}</div>
    </article>`).join("");

  return `
  <div class="card forms-board" id="sec-forms">
    <div class="forms-board__head">
      <div>
        <p class="forms-board__lead">We read contact forms in page HTML and GET-check the action URL. Nothing is submitted, so inboxes stay untouched.</p>
      </div>
      ${statusTag(data.status)}
    </div>
    <div class="robots-meters">
      <div class="robots-meter">
        <div class="robots-meter__k">Contact forms</div>
        <div class="robots-meter__n">${data.contact_forms ?? 0}</div>
        <div class="robots-meter__h">${data.pages_checked?.length || 0} page(s) checked</div>
      </div>
      <div class="robots-meter">
        <div class="robots-meter__k">Broken actions</div>
        <div class="robots-meter__n">${data.summary?.broken_actions ?? 0}</div>
        <div class="robots-meter__h">${data.summary?.captcha_forms ?? 0} form(s) show captcha</div>
      </div>
    </div>
    ${formCards ? `<div class="form-grid">${formCards}</div>` : `<p class="muted">No contact form found in the checked HTML.</p>`}
    ${embeds.length ? `<p class="seo-tool-note">Form embeds: ${embeds.map((e) => esc(e.src)).join(" · ")}</p>` : ""}
    ${(data.mailtos?.length || data.tels?.length) ? `<p class="seo-tool-note">Fallback contact: ${esc([...(data.mailtos || []), ...(data.tels || [])].join(" · "))}</p>` : ""}
    ${others.length ? `<p class="seo-tool-note">Ignored ${others.length} non-contact form(s) such as search, login, or newsletter.</p>` : ""}
    <p class="robots-note">${esc(data.note || "No form was submitted.")}</p>
  </div>`;
}
