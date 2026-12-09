/**
 * Cliente de tiempo real, sesión 24h (Google + PIN), registro de dispositivos,
 * caché local por módulo y cola offline de escritura hacia Cloudflare Workers.
 */
(function (root) {
  const SESSION_KEY = "asistente_sabry:rt_session_v1";
  const DEVICE_ID_KEY = "asistente_sabry:device_id_v1";
  const QUEUE_KEY = "asistente_sabry:rt_queue_v1";
  const CACHE_PREFIX = "asistente_sabry:rt_cache_v1:";

  const SECUENCIAS_TRIVIALES = new Set([
    "012345", "123456", "234567", "345678", "456789", "567890",
    "987654", "876543", "765432", "654321", "543210", "098765",
  ]);

  function validarPinFormato(pin) {
    const s = String(pin || "").trim();
    if (!/^\d{6}$/.test(s)) {
      return { ok: false, error: "El PIN debe tener exactamente 6 dígitos numéricos." };
    }
    if (/(\d)\1{3,}/.test(s)) {
      return { ok: false, error: "Evitá 4 o más dígitos iguales seguidos (ej. 1111)." };
    }
    if (SECUENCIAS_TRIVIALES.has(s)) {
      return { ok: false, error: "Evitá secuencias simples como 123456 o 654321." };
    }
    if (/^(\d{2})\1\1$/.test(s) || /^(\d{3})\1$/.test(s)) {
      return { ok: false, error: "Evitá patrones repetidos como 121212 o 123123." };
    }
    return { ok: true };
  }

  function generarUuid() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return "dev-" + Math.random().toString(36).slice(2) + "-" + Date.now().toString(36);
  }

  function detectarNombreDispositivo() {
    if (typeof navigator === "undefined") return "Dispositivo";
    const ua = navigator.userAgent || "";
    let os = "Dispositivo";
    if (/iPhone/i.test(ua)) os = "iPhone";
    else if (/iPad/i.test(ua)) os = "iPad";
    else if (/Android/i.test(ua)) os = "Android";
    else if (/Windows/i.test(ua)) os = "Windows";
    else if (/Mac OS X/i.test(ua)) os = "Mac";
    else if (/Linux/i.test(ua)) os = "Linux";

    let nav = "Navegador";
    if (/Edg\//i.test(ua)) nav = "Edge";
    else if (/Chrome\//i.test(ua)) nav = "Chrome";
    else if (/Firefox\//i.test(ua)) nav = "Firefox";
    else if (/Safari\//i.test(ua)) nav = "Safari";

    return `${nav} en ${os}`;
  }

  function obtenerDispositivoLocal() {
    let deviceId = "";
    try {
      deviceId = localStorage.getItem(DEVICE_ID_KEY) || "";
      if (!deviceId) {
        deviceId = generarUuid();
        localStorage.setItem(DEVICE_ID_KEY, deviceId);
      }
    } catch (_e) {
      deviceId = generarUuid();
    }
    return { deviceId, deviceName: detectarNombreDispositivo() };
  }

  function leerSesion() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_e) {
      return null;
    }
  }

  function guardarSesion(sesion) {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify(sesion));
    } catch (_e) {}
  }

  function limpiarSesion() {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch (_e) {}
  }

  function sesionVigente(ahoraMs = Date.now()) {
    const s = leerSesion();
    if (!s || !s.sessionToken || !s.expiresAt) return null;
    const expMs = Date.parse(s.expiresAt);
    if (Number.isNaN(expMs) || ahoraMs >= expMs) {
      limpiarSesion();
      return null;
    }
    return s;
  }

  function leerColaOffline() {
    try {
      const raw = localStorage.getItem(QUEUE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (_e) {
      return [];
    }
  }

  function guardarColaOffline(cola) {
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify((cola || []).slice(-100)));
    } catch (_e) {}
  }

  function encolarCambioOffline({ accion, datos, resumen }) {
    const cola = leerColaOffline();
    const item = {
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      accion,
      datos: datos || {},
      resumen: resumen || accion,
      createdAt: new Date().toISOString(),
      status: "pending",
      lastError: null,
      retries: 0,
    };
    cola.push(item);
    guardarColaOffline(cola);
    return item;
  }

  function eliminarDeColaOffline(id) {
    const next = leerColaOffline().filter((x) => x.id !== id);
    guardarColaOffline(next);
    return next;
  }

  function actualizarItemCola(id, patch) {
    const next = leerColaOffline().map((x) => (x.id === id ? { ...x, ...patch } : x));
    guardarColaOffline(next);
    return next;
  }

  function leerCacheModulo(modulo) {
    try {
      const raw = localStorage.getItem(`${CACHE_PREFIX}${modulo}`);
      return raw ? JSON.parse(raw) : null;
    } catch (_e) {
      return null;
    }
  }

  function guardarCacheModulo(modulo, payload) {
    try {
      localStorage.setItem(`${CACHE_PREFIX}${modulo}`, JSON.stringify(payload));
    } catch (_e) {}
  }

  async function escribirNotionDirecto({ apiBase, sessionToken, accion, datos, resumen, fetchFn = fetch }) {
    if (!apiBase) {
      return { ok: false, offline: false, error: "URL de Cloudflare Worker no configurada." };
    }
    if (!sessionToken) {
      return { ok: false, requireAuth: true, error: "Sesión expirada. Iniciá sesión con Google + PIN." };
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      const item = encolarCambioOffline({ accion, datos, resumen });
      return { ok: false, offline: true, queued: true, item, error: "Sin conexión. Guardado en cola local para reintentar." };
    }

    try {
      const resp = await fetchFn(`${apiBase}/api/notion/write`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({ accion, datos }),
      });
      const json = await resp.json().catch(() => ({}));
      if (resp.status === 401 || json.requireAuth) {
        limpiarSesion();
        return { ok: false, requireAuth: true, error: json.error || "Sesión expirada." };
      }
      if (!resp.ok || !json.ok) {
        return { ok: false, offline: false, status: resp.status, error: json.error || `Error HTTP ${resp.status}` };
      }
      return { ok: true, id: json.id, accion };
    } catch (_netErr) {
      const item = encolarCambioOffline({ accion, datos, resumen });
      return { ok: false, offline: true, queued: true, item, error: "Sin conexión con el servidor. Guardado en cola local." };
    }
  }

  async function reintentarColaOffline({ apiBase, sessionToken, fetchFn = fetch, onlyId = null }) {
    const cola = leerColaOffline();
    const objetivos = onlyId ? cola.filter((x) => x.id === onlyId) : cola;
    let sincronizados = 0;
    let fallidos = 0;

    for (const item of objetivos) {
      try {
        const resp = await fetchFn(`${apiBase}/api/notion/write`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({ accion: item.accion, datos: item.datos }),
        });
        const json = await resp.json().catch(() => ({}));
        if (resp.status === 401 || json.requireAuth) {
          limpiarSesion();
          return { ok: false, requireAuth: true, sincronizados, fallidos };
        }
        if (resp.ok && json.ok) {
          eliminarDeColaOffline(item.id);
          sincronizados++;
        } else {
          actualizarItemCola(item.id, {
            status: "error",
            lastError: json.error || `Error HTTP ${resp.status}`,
            retries: (item.retries || 0) + 1,
          });
          fallidos++;
        }
      } catch (_netErr) {
        actualizarItemCola(item.id, {
          status: "pending",
          lastError: "Sin conexión de red",
          retries: (item.retries || 0) + 1,
        });
        fallidos++;
      }
    }
    return { ok: fallidos === 0, sincronizados, fallidos, restantes: leerColaOffline().length };
  }

  async function sincronizarModuloDirecto({ apiBase, sessionToken, modulo, fetchFn = fetch }) {
    if (!apiBase || !sessionToken || !modulo) {
      return { ok: false, error: "Faltan parámetros para sincronizar." };
    }
    try {
      const resp = await fetchFn(`${apiBase}/api/notion/sync?modulo=${encodeURIComponent(modulo)}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const json = await resp.json().catch(() => ({}));
      if (resp.status === 401 || json.requireAuth) {
        limpiarSesion();
        return { ok: false, requireAuth: true, error: json.error || "Sesión expirada." };
      }
      if (!resp.ok || !json.ok) {
        return { ok: false, error: json.error || `Error HTTP ${resp.status}` };
      }
      guardarCacheModulo(modulo, { syncedAt: json.syncedAt, data: json.data });
      return { ok: true, syncedAt: json.syncedAt, data: json.data };
    } catch (_err) {
      return { ok: false, offline: true, error: "Sin conexión al sincronizar con Notion." };
    }
  }

  const api = {
    SESSION_KEY,
    DEVICE_ID_KEY,
    QUEUE_KEY,
    CACHE_PREFIX,
    validarPinFormato,
    obtenerDispositivoLocal,
    leerSesion,
    guardarSesion,
    limpiarSesion,
    sesionVigente,
    leerColaOffline,
    guardarColaOffline,
    encolarCambioOffline,
    eliminarDeColaOffline,
    actualizarItemCola,
    leerCacheModulo,
    guardarCacheModulo,
    escribirNotionDirecto,
    reintentarColaOffline,
    sincronizarModuloDirecto,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.AsistenteRT = api;
})(typeof window !== "undefined" ? window : globalThis);
