/**
 * Phase 3B Sprint 2 — WordPress security signals from SnapshotAI plugin_data (no external API).
 */

const BOOLEAN_SIGNAL_DEFS = [
  {
    key: "file_editor_enabled",
    field: "file_editor_enabled",
    severity: "high",
    title: "File Editor Enabled in WP Admin",
  },
  {
    key: "wp_config_writable",
    field: "wp_config_writable",
    severity: "critical",
    title: "wp-config.php is World-Writable",
  },
  {
    key: "htaccess_writable",
    field: "htaccess_writable",
    severity: "high",
    title: ".htaccess is World-Writable",
  },
  {
    key: "uploads_php_enabled",
    field: "uploads_php_enabled",
    severity: "critical",
    title: "PHP Execution Enabled in Uploads",
  },
  {
    key: "xml_rpc_enabled",
    field: "xml_rpc_enabled",
    severity: "medium",
    title: "XML-RPC Endpoint Enabled",
  },
  {
    key: "login_url_default",
    field: "login_url_default",
    severity: "medium",
    title: "Default /wp-login.php URL",
  },
  {
    key: "wp_debug_enabled",
    field: "wp_debug_enabled",
    severity: "medium",
    title: "WP_DEBUG Enabled in Production",
  },
];

/**
 * @param {unknown} pluginData
 * @returns {Record<string, { active: boolean, severity: string, title: string, count?: number }>}
 */
export function buildSecuritySignals(pluginData) {
  if (!pluginData || typeof pluginData !== "object" || Array.isArray(pluginData)) {
    return {};
  }

  const signals = {};

  for (const def of BOOLEAN_SIGNAL_DEFS) {
    if (!Object.prototype.hasOwnProperty.call(pluginData, def.field)) continue;
    const raw = pluginData[def.field];
    if (typeof raw !== "boolean") continue;
    signals[def.key] = {
      active: raw,
      severity: def.severity,
      title: def.title,
    };
  }

  if (Object.prototype.hasOwnProperty.call(pluginData, "admin_users_count")) {
    const count = pluginData.admin_users_count;
    if (typeof count === "number" && Number.isFinite(count)) {
      signals.excess_admins = {
        active: count > 2,
        severity: "medium",
        title: "Excessive Admin Accounts",
        count: Math.trunc(count),
      };
    }
  }

  if (Object.prototype.hasOwnProperty.call(pluginData, "admin_usernames")) {
    const names = pluginData.admin_usernames;
    if (Array.isArray(names)) {
      const hasDefaultAdmin = names.some(
        (u) => typeof u === "string" && u.trim().toLowerCase() === "admin",
      );
      signals.default_admin_username = {
        active: hasDefaultAdmin,
        severity: "high",
        title: "Default admin Username Exists",
      };
    }
  }

  return signals;
}

/**
 * @param {string|null|undefined} validTo ISO date from TLS handshake
 * @returns {string|null} YYYY-MM-DD
 */
export function sslExpiryDateFromValidTo(validTo) {
  if (!validTo) return null;
  const d = new Date(validTo);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}
