/**
 * Router principal del Cloudflare Worker de AsistenteSabry.
 */

import {
  handleGoogleAuth,
  handlePinSetupOrReset,
  handlePinVerify,
  handlePinChange,
  handleLogout,
  handleListDevices,
  handleRevokeDevice,
  requireSession,
} from "./auth.js";
import { ejecutarAccionNotion } from "./notion_write.js";
import { sincronizarModulo } from "./notion_sync.js";

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = String(env.ALLOWED_ORIGINS || "https://sabrinas01.github.io")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const allowOrigin = allowed.includes(origin) ? origin : allowed[0] || "*";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function jsonResponse(data, status, request, env) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders(request, env),
    },
  });
}

export async function handleRequest(request, env, fetchFn = fetch) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(request, env) });
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (path === "/api/health" && request.method === "GET") {
    return jsonResponse({ ok: true, env: env.ENVIRONMENT || "default", ts: new Date().toISOString() }, 200, request, env);
  }

  // --- AUTH PÚBLICA (Google + PIN) ---
  if (path === "/api/auth/google" && request.method === "POST") {
    const res = await handleGoogleAuth(request, env, fetchFn);
    return jsonResponse(res.data, res.status, request, env);
  }
  if (path === "/api/auth/pin/setup" && request.method === "POST") {
    const res = await handlePinSetupOrReset(request, env, false);
    return jsonResponse(res.data, res.status, request, env);
  }
  if (path === "/api/auth/pin/reset" && request.method === "POST") {
    const res = await handlePinSetupOrReset(request, env, true);
    return jsonResponse(res.data, res.status, request, env);
  }
  if (path === "/api/auth/pin/verify" && request.method === "POST") {
    const res = await handlePinVerify(request, env);
    return jsonResponse(res.data, res.status, request, env);
  }

  // --- RUTAS PROTEGIDAS POR SESIÓN 24H ---
  const auth = await requireSession(request, env);
  if (!auth.ok) {
    return jsonResponse({ ok: false, error: auth.error, requireAuth: true }, auth.status, request, env);
  }

  if (path === "/api/auth/session" && request.method === "GET") {
    return jsonResponse(
      { ok: true, email: auth.session.email, deviceId: auth.session.deviceId, expiresAt: new Date(auth.session.exp).toISOString() },
      200,
      request,
      env
    );
  }
  if (path === "/api/auth/pin/change" && request.method === "POST") {
    const res = await handlePinChange(request, env, auth.session);
    return jsonResponse(res.data, res.status, request, env);
  }
  if (path === "/api/auth/logout" && request.method === "POST") {
    const res = await handleLogout(env, auth.session);
    return jsonResponse(res.data, res.status, request, env);
  }
  if (path === "/api/auth/devices" && request.method === "GET") {
    const res = await handleListDevices(env, auth.session);
    return jsonResponse(res.data, res.status, request, env);
  }
  if (path.startsWith("/api/auth/devices/") && request.method === "DELETE") {
    const deviceId = decodeURIComponent(path.slice("/api/auth/devices/".length));
    const res = await handleRevokeDevice(env, auth.session, deviceId);
    return jsonResponse(res.data, res.status, request, env);
  }

  // --- LECTURA Y ESCRITURA NOTION EN TIEMPO REAL ---
  if (path === "/api/notion/sync" && request.method === "GET") {
    const modulo = (url.searchParams.get("modulo") || "").trim();
    if (!modulo) {
      return jsonResponse({ ok: false, error: "Falta el parámetro 'modulo'." }, 400, request, env);
    }
    try {
      const res = await sincronizarModulo(env, modulo, fetchFn);
      return jsonResponse(res, 200, request, env);
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message || "Error al sincronizar desde Notion." }, err.status || 500, request, env);
    }
  }

  if (path === "/api/notion/write" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const accion = String(body.accion || "").trim();
    if (!accion) {
      return jsonResponse({ ok: false, error: "Falta 'accion' en el cuerpo de la petición." }, 400, request, env);
    }
    try {
      const res = await ejecutarAccionNotion(env, accion, body.datos || {}, fetchFn);
      return jsonResponse(res, 200, request, env);
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message || "Error al escribir en Notion.", notionCode: err.notionCode || "" }, err.status || 500, request, env);
    }
  }

  return jsonResponse({ ok: false, error: "Ruta no encontrada." }, 404, request, env);
}

export default {
  async fetch(request, env) {
    return handleRequest(request, env);
  },
};
