/**
 * Tests unitarios de src/utils/realtime_client.js:
 * - Validación de PIN de 6 dígitos no trivial
 * - Sesión 24h y expiración
 * - Registro local de dispositivo
 * - Cola offline, reintentos y manejo de errores
 * - Escritura y sincronización directa
 */
const {
  validarPinFormato,
  obtenerDispositivoLocal,
  guardarSesion,
  sesionVigente,
  limpiarSesion,
  encolarCambioOffline,
  leerColaOffline,
  eliminarDeColaOffline,
  reintentarColaOffline,
  escribirNotionDirecto,
  sincronizarModuloDirecto,
  leerCacheModulo,
} = require('../../src/utils/realtime_client.js');

beforeEach(() => {
  localStorage.clear();
});

describe('validarPinFormato', () => {
  test('acepta un PIN válido de 6 dígitos no trivial', () => {
    expect(validarPinFormato('482915')).toEqual({ ok: true });
    expect(validarPinFormato('903714')).toEqual({ ok: true });
  });

  test('rechaza PIN con menos o más de 6 dígitos o caracteres no numéricos', () => {
    expect(validarPinFormato('12345').ok).toBe(false);
    expect(validarPinFormato('1234567').ok).toBe(false);
    expect(validarPinFormato('12ab56').ok).toBe(false);
  });

  test('rechaza 4 o más dígitos iguales seguidos (ej. 1111 con cualquier dígito)', () => {
    expect(validarPinFormato('111111').ok).toBe(false);
    expect(validarPinFormato('111123').ok).toBe(false);
    expect(validarPinFormato('890000').ok).toBe(false);
    expect(validarPinFormato('555555').ok).toBe(false);
  });

  test('rechaza secuencias simples y patrones repetidos', () => {
    expect(validarPinFormato('123456').ok).toBe(false);
    expect(validarPinFormato('654321').ok).toBe(false);
    expect(validarPinFormato('121212').ok).toBe(false);
    expect(validarPinFormato('123123').ok).toBe(false);
  });
});

describe('Sesión 24h y dispositivo local', () => {
  test('genera y persiste un deviceId consistente', () => {
    const d1 = obtenerDispositivoLocal();
    const d2 = obtenerDispositivoLocal();
    expect(d1.deviceId).toBeTruthy();
    expect(d1.deviceId).toBe(d2.deviceId);
  });

  test('valida sesión vigente dentro de 24h y limpia cuando expira', () => {
    const futuro = new Date(Date.now() + 3600 * 1000).toISOString();
    guardarSesion({ sessionToken: 'TOK', expiresAt: futuro, email: 'sabry@gmail.com' });
    expect(sesionVigente()?.sessionToken).toBe('TOK');

    const pasado = new Date(Date.now() - 1000).toISOString();
    guardarSesion({ sessionToken: 'OLD', expiresAt: pasado, email: 'sabry@gmail.com' });
    expect(sesionVigente()).toBeNull();
  });

  test('limpiarSesion borra la sesión activa', () => {
    guardarSesion({ sessionToken: 'TOK', expiresAt: new Date(Date.now() + 3600000).toISOString() });
    limpiarSesion();
    expect(sesionVigente()).toBeNull();
  });
});

describe('Escritura directa y cola offline', () => {
  test('escribe directo en Notion cuando hay conexión y sesión válida', async () => {
    const fetchFn = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, id: 'page-123', accion: 'crear_ingreso' }),
    });
    const res = await escribirNotionDirecto({
      apiBase: 'https://worker.test',
      sessionToken: 'SES_1',
      accion: 'crear_ingreso',
      datos: { titulo: 'Sueldo', monto: 1000, fecha: '2026-12-09' },
      fetchFn,
    });
    expect(res).toEqual({ ok: true, id: 'page-123', accion: 'crear_ingreso' });
    expect(leerColaOffline()).toHaveLength(0);
  });

  test('encola en localStorage ante fallo de red y reintenta al recuperar conexión', async () => {
    const fetchFalla = jest.fn().mockRejectedValue(new Error('Network down'));
    const res1 = await escribirNotionDirecto({
      apiBase: 'https://worker.test',
      sessionToken: 'SES_1',
      accion: 'crear_egreso',
      datos: { nombre: 'Café', monto: 5000, fecha: '2026-12-09' },
      resumen: 'Café $5000',
      fetchFn: fetchFalla,
    });
    expect(res1.ok).toBe(false);
    expect(res1.queued).toBe(true);
    expect(leerColaOffline()).toHaveLength(1);

    const fetchOk = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, id: 'page-999' }),
    });
    const retry = await reintentarColaOffline({
      apiBase: 'https://worker.test',
      sessionToken: 'SES_1',
      fetchFn: fetchOk,
    });
    expect(retry.ok).toBe(true);
    expect(retry.sincronizados).toBe(1);
    expect(leerColaOffline()).toHaveLength(0);
  });

  test('marca detalle de error si Notion rechaza un item de la cola y permite descartarlo', async () => {
    const item = encolarCambioOffline({ accion: 'crear_evento', datos: {}, resumen: 'Turno médico' });
    const fetchErr = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ ok: false, error: 'Falta fecha_inicio' }),
    });
    const retry = await reintentarColaOffline({
      apiBase: 'https://worker.test',
      sessionToken: 'SES_1',
      fetchFn: fetchErr,
    });
    expect(retry.ok).toBe(false);
    expect(retry.fallidos).toBe(1);
    const cola = leerColaOffline();
    expect(cola[0].status).toBe('error');
    expect(cola[0].lastError).toBe('Falta fecha_inicio');

    eliminarDeColaOffline(item.id);
    expect(leerColaOffline()).toHaveLength(0);
  });

  test('sincronizarModuloDirecto guarda caché local del módulo', async () => {
    const fetchSync = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, modulo: 'finanzas', syncedAt: '2026-12-09T15:00:00Z', data: { finanzasIngresos: [{ id: '1' }] } }),
    });
    const res = await sincronizarModuloDirecto({
      apiBase: 'https://worker.test',
      sessionToken: 'SES_1',
      modulo: 'finanzas',
      fetchFn: fetchSync,
    });
    expect(res.ok).toBe(true);
    expect(leerCacheModulo('finanzas').data.finanzasIngresos).toEqual([{ id: '1' }]);
  });
});
