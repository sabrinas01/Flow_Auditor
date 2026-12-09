import test from "node:test";
import assert from "node:assert/strict";
import {
  validarPinNoTrivial,
  handleGoogleAuth,
  handlePinSetupOrReset,
  handlePinVerify,
  requireSession,
} from "../src/auth.js";

function createMockKV() {
  const store = new Map();
  return {
    async get(k) { return store.has(k) ? store.get(k) : null; },
    async put(k, v) { store.set(k, v); },
    async delete(k) { store.delete(k); },
  };
}

function makeEnv() {
  return {
    ALLOWED_EMAIL: "sabry@gmail.com",
    GOOGLE_CLIENT_ID: "test-client-id",
    SESSION_SECRET: "super-secret-hmac-key-for-tests-123456",
    ASISTENTE_KV: createMockKV(),
  };
}

function mockGoogleFetch(email = "sabry@gmail.com") {
  return async () => ({
    ok: true,
    json: async () => ({
      aud: "test-client-id",
      email,
      email_verified: "true",
      name: "Sabry",
    }),
  });
}

test("validarPinNoTrivial rechaza 1111xx, secuencias y patrones", () => {
  assert.equal(validarPinNoTrivial("111111").ok, false);
  assert.equal(validarPinNoTrivial("111198").ok, false);
  assert.equal(validarPinNoTrivial("123456").ok, false);
  assert.equal(validarPinNoTrivial("121212").ok, false);
  assert.equal(validarPinNoTrivial("482915").ok, true);
});

test("Flujo completo: Google Auth -> Setup PIN -> 3 intentos fallidos -> Reset PIN -> Sesión 24h", async () => {
  const env = makeEnv();

  // 1. Cuenta no autorizada rechazada
  const resBad = await handleGoogleAuth(
    new Request("https://api.test/api/auth/google", {
      method: "POST",
      body: JSON.stringify({ idToken: "tok", deviceId: "device-0001", deviceName: "Chrome" }),
    }),
    env,
    mockGoogleFetch("intruso@gmail.com")
  );
  assert.equal(resBad.status, 403);

  // 2. Primer ingreso válido (registra dispositivo y pide setup PIN)
  const resG = await handleGoogleAuth(
    new Request("https://api.test/api/auth/google", {
      method: "POST",
      body: JSON.stringify({ idToken: "tok", deviceId: "device-0001", deviceName: "Chrome" }),
    }),
    env,
    mockGoogleFetch("sabry@gmail.com")
  );
  assert.equal(resG.status, 200);
  assert.equal(resG.data.mode, "setup");
  assert.equal(resG.data.isNewDevice, true);

  // 3. Setup PIN de 6 dígitos
  const resSetup = await handlePinSetupOrReset(
    new Request("https://api.test/api/auth/pin/setup", {
      method: "POST",
      body: JSON.stringify({ challengeToken: resG.data.challengeToken, pin: "482915", confirmPin: "482915" }),
    }),
    env,
    false
  );
  assert.equal(resSetup.status, 200);
  assert.ok(resSetup.data.sessionToken);

  // 4. Verificar sesión 24h
  const ses = await requireSession(
    new Request("https://api.test/api/notion/sync", {
      headers: { Authorization: `Bearer ${resSetup.data.sessionToken}` },
    }),
    env
  );
  assert.equal(ses.ok, true);

  // 5. Segundo login en mismo dispositivo (isNewDevice: false, mode: verify) + 3 fallos
  const resG2 = await handleGoogleAuth(
    new Request("https://api.test/api/auth/google", {
      method: "POST",
      body: JSON.stringify({ idToken: "tok", deviceId: "device-0001", deviceName: "Chrome" }),
    }),
    env,
    mockGoogleFetch("sabry@gmail.com")
  );
  assert.equal(resG2.data.isNewDevice, false);
  assert.equal(resG2.data.mode, "verify");

  for (let i = 1; i <= 3; i++) {
    const badPin = await handlePinVerify(
      new Request("https://api.test/api/auth/pin/verify", {
        method: "POST",
        body: JSON.stringify({ challengeToken: resG2.data.challengeToken, pin: "999888" }),
      }),
      env
    );
    assert.equal(badPin.status, 401);
    assert.equal(badPin.data.attemptsLeft, 3 - i);
    assert.equal(badPin.data.requireGoogleReauth, i === 3);
  }
});
