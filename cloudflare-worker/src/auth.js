/**
 * Autenticación Google + PIN de 6 dígitos recuperable + Registro de dispositivos
 * para Cloudflare Workers (Web Crypto + Cloudflare KV).
 */

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas
const CHALLENGE_TTL_MS = 10 * 60 * 1000; // 10 minutos
const MAX_PIN_ATTEMPTS = 3;

const SECUENCIAS_TRIVIALES = new Set([
  "012345", "123456", "234567", "345678", "456789", "567890",
  "987654", "876543", "765432", "654321", "543210", "098765",
]);

/**
 * Valida que el PIN tenga 6 dígitos y no sea trivial:
 * - No permite 4 o más dígitos iguales seguidos (ej. 111111, 111123, 000099).
 * - No permite secuencias ascendentes/descendentes (ej. 123456, 654321).
 * - No permite patrones repetidos simples (ej. 121212, 123123).
 */
export function validarPinNoTrivial(pin) {
  const s = String(pin || "").trim();
  if (!/^\d{6}$/.test(s)) {
    return { ok: false, error: "El PIN debe tener exactamente 6 dígitos numéricos." };
  }
  if (/(\d)\1{3,}/.test(s)) {
    return { ok: false, error: "El PIN no puede contener 4 o más dígitos iguales seguidos (ej. 1111)." };
  }
  if (SECUENCIAS_TRIVIALES.has(s)) {
    return { ok: false, error: "El PIN no puede ser una secuencia numérica simple (ej. 123456)." };
  }
  if (/^(\d{2})\1\1$/.test(s) || /^(\d{3})\1$/.test(s)) {
    return { ok: false, error: "El PIN no puede repetir el mismo patrón (ej. 121212 o 123123)." };
  }
  return { ok: true };
}

function toBase64Url(bytes) {
  const bin = Array.from(bytes, (b) => String.fromCharCode(b)).join("");
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(str) {
  const norm = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = norm.length % 4 ? "=".repeat(4 - (norm.length % 4)) : "";
  const bin = atob(norm + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function getHmacKey(secret) {
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function signPayload(payload, secret) {
  const enc = new TextEncoder();
  const data = toBase64Url(enc.encode(JSON.stringify(payload)));
  const key = await getHmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return `${data}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifyPayload(token, secret) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [data, sigB64] = token.split(".");
  if (!data || !sigB64) return null;
  try {
    const key = await getHmacKey(secret);
    const enc = new TextEncoder();
    const ok = await crypto.subtle.verify("HMAC", key, fromBase64Url(sigB64), enc.encode(data));
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(data)));
    if (payload.exp && Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function hashPin(pin, saltHex = null) {
  const salt = saltHex
    ? Uint8Array.from(saltHex.match(/.{2}/g).map((h) => parseInt(h, 16)))
    : crypto.getRandomValues(new Uint8Array(16));
  const enc = new TextEncoder();
  const keyMat = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
    keyMat,
    256
  );
  const hashHex = Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, "0")).join("");
  const outSaltHex = Array.from(salt, (b) => b.toString(16).padStart(2, "0")).join("");
  return { hashHex, saltHex: outSaltHex };
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verificarGoogleIdToken(idToken, env, fetchFn = fetch) {
  if (!idToken) return { ok: false, status: 400, error: "Falta el token de Google." };
  const resp = await fetchFn(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
  if (!resp.ok) {
    return { ok: false, status: 401, error: "El token de Google es inválido o expiró." };
  }
  const info = await resp.json();
  if (env.GOOGLE_CLIENT_ID && info.aud !== env.GOOGLE_CLIENT_ID) {
    return { ok: false, status: 401, error: "Token de Google emitido para otra aplicación." };
  }
  if (info.email_verified !== "true" && info.email_verified !== true) {
    return { ok: false, status: 401, error: "La cuenta de Google no tiene el email verificado." };
  }
  const email = String(info.email || "").trim().toLowerCase();
  const allowed = String(env.ALLOWED_EMAIL || "").trim().toLowerCase();
  if (!allowed || email !== allowed) {
    return { ok: false, status: 403, error: "Cuenta de Google no autorizada para acceder a este asistente." };
  }
  return {
    ok: true,
    email,
    name: info.name || "Sabry",
    picture: info.picture || "",
  };
}

async function registrarDispositivo(env, email, deviceId, deviceName, userAgent) {
  const key = `devices:${email}`;
  const raw = await env.ASISTENTE_KV.get(key);
  const lista = raw ? JSON.parse(raw) : [];
  const ahora = new Date().toISOString();
  const idx = lista.findIndex((d) => d.id === deviceId);
  let isNewDevice = false;
  if (idx >= 0) {
    lista[idx].lastSeenAt = ahora;
    if (deviceName) lista[idx].name = deviceName;
    if (userAgent) lista[idx].userAgent = userAgent;
  } else {
    isNewDevice = true;
    lista.push({
      id: deviceId,
      name: deviceName || "Dispositivo sin nombre",
      userAgent: userAgent || "",
      registeredAt: ahora,
      lastSeenAt: ahora,
    });
  }
  await env.ASISTENTE_KV.put(key, JSON.stringify(lista));
  return { isNewDevice, devices: lista };
}

export async function handleGoogleAuth(request, env, fetchFn = fetch) {
  const body = await request.json().catch(() => ({}));
  const googleRes = await verificarGoogleIdToken(body.idToken, env, fetchFn);
  if (!googleRes.ok) return { status: googleRes.status, data: { ok: false, error: googleRes.error } };

  const deviceId = String(body.deviceId || "").trim();
  if (!deviceId || deviceId.length < 8) {
    return { status: 400, data: { ok: false, error: "Identificador de dispositivo inválido." } };
  }

  const ua = request.headers.get("User-Agent") || "";
  const { isNewDevice } = await registrarDispositivo(env, googleRes.email, deviceId, body.deviceName, ua);

  const pinRecordRaw = await env.ASISTENTE_KV.get(`pin:${googleRes.email}`);
  const hasPin = Boolean(pinRecordRaw);
  const mode = body.purpose === "reset" ? "reset" : hasPin ? "verify" : "setup";

  const jti = crypto.randomUUID();
  const challengeToken = await signPayload(
    {
      typ: "challenge",
      jti,
      email: googleRes.email,
      deviceId,
      mode,
      exp: Date.now() + CHALLENGE_TTL_MS,
    },
    env.SESSION_SECRET
  );

  await env.ASISTENTE_KV.put(`challenge:${jti}`, "1", { expirationTtl: 600 });
  await env.ASISTENTE_KV.delete(`attempts:${googleRes.email}:${deviceId}`);

  return {
    status: 200,
    data: {
      ok: true,
      mode,
      hasPin,
      isNewDevice,
      challengeToken,
      user: { email: googleRes.email, name: googleRes.name, picture: googleRes.picture },
    },
  };
}

async function crearSesion(env, email, deviceId) {
  const sid = crypto.randomUUID();
  const exp = Date.now() + SESSION_TTL_MS;
  const sessionToken = await signPayload(
    { typ: "session", sid, email, deviceId, exp },
    env.SESSION_SECRET
  );
  await env.ASISTENTE_KV.put(`session:${sid}`, JSON.stringify({ email, deviceId, exp }), {
    expirationTtl: 86400,
  });
  return { sessionToken, expiresAt: new Date(exp).toISOString() };
}

export async function handlePinSetupOrReset(request, env, isReset = false) {
  const body = await request.json().catch(() => ({}));
  const challenge = await verifyPayload(body.challengeToken, env.SESSION_SECRET);
  if (!challenge || challenge.typ !== "challenge") {
    return { status: 401, data: { ok: false, error: "La validación con Google expiró. Iniciá sesión nuevamente.", requireGoogleReauth: true } };
  }
  const activeChallenge = await env.ASISTENTE_KV.get(`challenge:${challenge.jti}`);
  if (!activeChallenge) {
    return { status: 401, data: { ok: false, error: "Validación ya utilizada o expirada.", requireGoogleReauth: true } };
  }

  const valid = validarPinNoTrivial(body.pin);
  if (!valid.ok) {
    return { status: 400, data: { ok: false, error: valid.error } };
  }
  if (body.pin !== body.confirmPin) {
    return { status: 400, data: { ok: false, error: "Los PIN ingresados no coinciden." } };
  }

  const existingPin = await env.ASISTENTE_KV.get(`pin:${challenge.email}`);
  if (!isReset && existingPin) {
    return { status: 409, data: { ok: false, error: "Ya existe un PIN configurado. Ingresalo o usá 'Olvidé mi PIN'." } };
  }

  const { hashHex, saltHex } = await hashPin(body.pin);
  await env.ASISTENTE_KV.put(`pin:${challenge.email}`, JSON.stringify({ hashHex, saltHex, updatedAt: new Date().toISOString() }));
  await env.ASISTENTE_KV.delete(`challenge:${challenge.jti}`);
  await env.ASISTENTE_KV.delete(`attempts:${challenge.email}:${challenge.deviceId}`);

  const sesion = await crearSesion(env, challenge.email, challenge.deviceId);
  return { status: 200, data: { ok: true, ...sesion, email: challenge.email } };
}

export async function handlePinVerify(request, env) {
  const body = await request.json().catch(() => ({}));
  const challenge = await verifyPayload(body.challengeToken, env.SESSION_SECRET);
  if (!challenge || challenge.typ !== "challenge") {
    return { status: 401, data: { ok: false, error: "La validación con Google expiró. Iniciá sesión nuevamente.", requireGoogleReauth: true } };
  }
  const activeChallenge = await env.ASISTENTE_KV.get(`challenge:${challenge.jti}`);
  if (!activeChallenge) {
    return { status: 401, data: { ok: false, error: "Sesión de verificación expirada. Validá nuevamente con Google.", requireGoogleReauth: true } };
  }

  const pinRaw = await env.ASISTENTE_KV.get(`pin:${challenge.email}`);
  if (!pinRaw) {
    return { status: 400, data: { ok: false, error: "No tenés PIN configurado.", mode: "setup" } };
  }
  const pinRec = JSON.parse(pinRaw);
  const { hashHex } = await hashPin(String(body.pin || ""), pinRec.saltHex);

  const attemptsKey = `attempts:${challenge.email}:${challenge.deviceId}`;
  if (timingSafeEqualHex(hashHex, pinRec.hashHex)) {
    await env.ASISTENTE_KV.delete(`challenge:${challenge.jti}`);
    await env.ASISTENTE_KV.delete(attemptsKey);
    const sesion = await crearSesion(env, challenge.email, challenge.deviceId);
    return { status: 200, data: { ok: true, ...sesion, email: challenge.email } };
  }

  const prev = parseInt((await env.ASISTENTE_KV.get(attemptsKey)) || "0", 10);
  const next = prev + 1;
  if (next >= MAX_PIN_ATTEMPTS) {
    await env.ASISTENTE_KV.delete(`challenge:${challenge.jti}`);
    await env.ASISTENTE_KV.delete(attemptsKey);
    return {
      status: 401,
      data: {
        ok: false,
        attemptsLeft: 0,
        requireGoogleReauth: true,
        error: "Superaste los 3 intentos fallidos. Por seguridad, validá nuevamente con Google.",
      },
    };
  }

  await env.ASISTENTE_KV.put(attemptsKey, String(next), { expirationTtl: 600 });
  const left = MAX_PIN_ATTEMPTS - next;
  return {
    status: 401,
    data: {
      ok: false,
      attemptsLeft: left,
      requireGoogleReauth: false,
      error: `PIN incorrecto. Te ${left === 1 ? "queda 1 intento" : `quedan ${left} intentos`}.`,
    },
  };
}

export async function requireSession(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const payload = await verifyPayload(token, env.SESSION_SECRET);
  if (!payload || payload.typ !== "session") {
    return { ok: false, status: 401, error: "Sesión expirada o inválida. Iniciá sesión nuevamente." };
  }
  const active = await env.ASISTENTE_KV.get(`session:${payload.sid}`);
  if (!active) {
    return { ok: false, status: 401, error: "Sesión cerrada o revocada. Iniciá sesión nuevamente." };
  }
  const revokedDevice = await env.ASISTENTE_KV.get(`revoked:${payload.email}:${payload.deviceId}`);
  if (revokedDevice) {
    return { ok: false, status: 401, error: "Este dispositivo fue revocado. Validá nuevamente con Google." };
  }
  return { ok: true, session: payload };
}

export async function handlePinChange(request, env, session) {
  const body = await request.json().catch(() => ({}));
  const pinRaw = await env.ASISTENTE_KV.get(`pin:${session.email}`);
  if (!pinRaw) {
    return { status: 400, data: { ok: false, error: "No existe un PIN previo." } };
  }
  const pinRec = JSON.parse(pinRaw);
  const { hashHex: currentHash } = await hashPin(String(body.currentPin || ""), pinRec.saltHex);
  if (!timingSafeEqualHex(currentHash, pinRec.hashHex)) {
    return { status: 401, data: { ok: false, error: "El PIN actual es incorrecto." } };
  }

  const valid = validarPinNoTrivial(body.newPin);
  if (!valid.ok) {
    return { status: 400, data: { ok: false, error: valid.error } };
  }
  if (body.newPin !== body.confirmPin) {
    return { status: 400, data: { ok: false, error: "Los nuevos PIN no coinciden." } };
  }

  const { hashHex, saltHex } = await hashPin(body.newPin);
  await env.ASISTENTE_KV.put(`pin:${session.email}`, JSON.stringify({ hashHex, saltHex, updatedAt: new Date().toISOString() }));
  return { status: 200, data: { ok: true, message: "PIN actualizado correctamente." } };
}

export async function handleLogout(env, session) {
  await env.ASISTENTE_KV.delete(`session:${session.sid}`);
  return { status: 200, data: { ok: true } };
}

export async function handleListDevices(env, session) {
  const raw = await env.ASISTENTE_KV.get(`devices:${session.email}`);
  const devices = raw ? JSON.parse(raw) : [];
  return {
    status: 200,
    data: {
      ok: true,
      currentDeviceId: session.deviceId,
      devices,
    },
  };
}

export async function handleRevokeDevice(env, session, targetDeviceId) {
  const raw = await env.ASISTENTE_KV.get(`devices:${session.email}`);
  const devices = raw ? JSON.parse(raw) : [];
  const next = devices.filter((d) => d.id !== targetDeviceId);
  await env.ASISTENTE_KV.put(`devices:${session.email}`, JSON.stringify(next));
  await env.ASISTENTE_KV.put(`revoked:${session.email}:${targetDeviceId}`, "1", { expirationTtl: 86400 });
  return { status: 200, data: { ok: true, devices: next } };
}
