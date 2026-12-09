/**
 * Configuración de entornos (Production vs Develop) para la API en tiempo real
 * de Cloudflare Workers y Google Identity Services.
 */
(function (root) {
  const DEFAULTS = {
    production: {
      apiBase: "https://asistente-sabry-api-prod.sabridev01.workers.dev",
      googleClientId: "1096859900767-gqdteim6cai8gsa8qsoc3kgtufdbi16o.apps.googleusercontent.com",
    },
    develop: {
      apiBase: "https://asistente-sabry-api-dev.sabridev01.workers.dev",
      googleClientId: "1096859900767-gqdteim6cai8gsa8qsoc3kgtufdbi16o.apps.googleusercontent.com",
    },
  };

  function detectarEntorno() {
    if (typeof window !== "undefined" && window.location && typeof window.location.pathname === "string") {
      return window.location.pathname.includes("/dev/") ? "develop" : "production";
    }
    return "production";
  }

  function obtenerConfigEntorno() {
    const env = detectarEntorno();
    const base = DEFAULTS[env] || DEFAULTS.production;
    let lsApi = "";
    let lsClient = "";
    try {
      lsApi = localStorage.getItem(`asistente_sabry:api_base_${env}`) || "";
      lsClient = localStorage.getItem("asistente_sabry:google_client_id") || "";
    } catch (_e) {}
    const override = (typeof window !== "undefined" && window.ASISTENTE_CONFIG) || {};
    return {
      env,
      apiBase: (override.apiBase || lsApi || base.apiBase || "").replace(/\/+$/, ""),
      googleClientId: override.googleClientId || lsClient || base.googleClientId || "",
    };
  }

  const api = { DEFAULTS, detectarEntorno, obtenerConfigEntorno };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.AsistenteConfig = api;
})(typeof window !== "undefined" ? window : globalThis);
