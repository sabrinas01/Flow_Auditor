const {
  MODULOS_NAVEGACION,
  PREFS_DEFAULT,
  NOTIFS_DEFAULT,
  estaEnBlindajeNocturno,
  estaEnVentanaLoteCompasivo,
  SomaticShell,
} = require('../../src/utils/somatic_shell.js');

describe('somatic_shell', () => {
  test('expone los 12 módulos canónicos + Contras AI Studio en Command Palette', () => {
    expect(MODULOS_NAVEGACION).toHaveLength(13);
    const hrefs = MODULOS_NAVEGACION.map((m) => m.href);
    expect(hrefs).toContain('inicio.html');
    expect(hrefs).toContain('salud.html');
    expect(hrefs).toContain('gestion-emocional.html');
    expect(hrefs).toContain('planificador.html');
    expect(hrefs).toContain('https://contras.ai.studio/');
  });

  test('define preferencias somáticas anti-ansiedad por defecto', () => {
    expect(PREFS_DEFAULT.ceroCulpa).toBe(true);
    expect(PREFS_DEFAULT.blindajeNocturno).toBe(true);
    expect(PREFS_DEFAULT.proteccionLutea).toBe(true);
    expect(PREFS_DEFAULT.focoProfundo).toBe(false);
  });

  test('no incluye notificaciones fijas falsas por defecto (todo es dinámico)', () => {
    expect(NOTIFS_DEFAULT).toEqual([]);
  });

  test('expone acceso global de Token (abrirToken, guardarToken, borrarToken)', () => {
    document.body.innerHTML = '';
    SomaticShell.abrirToken();
    const modal = document.getElementById('ss-modal-token');
    expect(modal.classList.contains('flex')).toBe(true);

    document.getElementById('ss-token-input').value = 'github_pat_test123';
    SomaticShell.guardarToken();
    expect(localStorage.getItem('asistente_sabry:github_pat')).toBe('github_pat_test123');

    SomaticShell.borrarToken();
    expect(localStorage.getItem('asistente_sabry:github_pat')).toBeNull();
  });

  test('estaEnBlindajeNocturno silencia de 01:30 a 06:00 AM', () => {
    expect(estaEnBlindajeNocturno(new Date('2026-12-03T01:30:00'), { blindajeNocturno: true })).toBe(true);
    expect(estaEnBlindajeNocturno(new Date('2026-12-03T05:59:00'), { blindajeNocturno: true })).toBe(true);
    expect(estaEnBlindajeNocturno(new Date('2026-12-03T06:00:00'), { blindajeNocturno: true })).toBe(false);
    expect(estaEnBlindajeNocturno(new Date('2026-12-03T23:00:00'), { blindajeNocturno: true })).toBe(false);
  });

  test('sincronizarAlertaSinPausa crea, actualiza, respeta descarte hasta nuevo bloque y auto-resuelve', () => {
    document.body.innerHTML = '';
    localStorage.clear();
    SomaticShell.abrirNotificaciones();
    SomaticShell.cerrarTodo();

    SomaticShell.sincronizarAlertaSinPausa({
      alerta: true,
      maxContinuoMin: 135,
      tramoInicioMin: 540,
      tramoFinMin: 675,
      blockCount: 2,
    });
    let lista = JSON.parse(localStorage.getItem('asistente_sabry:somatic_notifs_v1'));
    expect(lista.some((n) => n.id === 'n-bio-sin-pausa')).toBe(true);

    // Descartar con 2 bloques: no reaparece con los mismos 2 bloques
    SomaticShell._descartarNotif('n-bio-sin-pausa');
    SomaticShell.sincronizarAlertaSinPausa({
      alerta: true,
      maxContinuoMin: 135,
      tramoInicioMin: 540,
      tramoFinMin: 675,
      blockCount: 2,
    });
    lista = JSON.parse(localStorage.getItem('asistente_sabry:somatic_notifs_v1'));
    expect(lista.some((n) => n.id === 'n-bio-sin-pausa')).toBe(false);

    // Al agregar un nuevo bloque (blockCount: 3), vuelve a aparecer
    SomaticShell.sincronizarAlertaSinPausa({
      alerta: true,
      maxContinuoMin: 165,
      tramoInicioMin: 540,
      tramoFinMin: 705,
      blockCount: 3,
    });
    lista = JSON.parse(localStorage.getItem('asistente_sabry:somatic_notifs_v1'));
    expect(lista.some((n) => n.id === 'n-bio-sin-pausa')).toBe(true);

    // Auto-resolución cuando alerta pasa a false
    SomaticShell.sincronizarAlertaSinPausa({ alerta: false, maxContinuoMin: 60, blockCount: 4 });
    lista = JSON.parse(localStorage.getItem('asistente_sabry:somatic_notifs_v1'));
    expect(lista.some((n) => n.id === 'n-bio-sin-pausa')).toBe(false);
  });

  test('sincronizarEstadoNotion detecta pendientes reales, reintenta uno por uno y descarta', async () => {
    document.body.innerHTML = '';
    localStorage.clear();
    SomaticShell.abrirNotificaciones();
    SomaticShell.cerrarTodo();

    // Sin pendientes no hay notificación Notion Sync
    SomaticShell.sincronizarEstadoNotion();
    let lista = JSON.parse(localStorage.getItem('asistente_sabry:somatic_notifs_v1'));
    expect(lista.some((n) => n.cat === 'Notion Sync')).toBe(false);

    // Con pendientes reales (emo draft + tb backup + foco dirty)
    localStorage.setItem('asistente_sabry:emo_pausa_drafts_v1', JSON.stringify([{ nombre: 'Mini Pausa Somática 60s', fecha: '2026-12-03', creado_en: 't1' }]));
    localStorage.setItem('asistente_sabry:tb_sync_backup_v1', JSON.stringify([{ blockId: 'b1', titulo: 'Bloque X', accion: 'crear_time_block', payload: { titulo: 'Bloque X' } }]));
    localStorage.setItem('asistente_sabry:foco_diario_v1', JSON.stringify({ fecha: '2026-12-03', intencion: 'Calma', dirty: true, prioridades: [] }));

    SomaticShell.sincronizarEstadoNotion();
    lista = JSON.parse(localStorage.getItem('asistente_sabry:somatic_notifs_v1'));
    const notionNotif = lista.find((n) => n.id === 'n-notion-sync');
    expect(notionNotif).toBeDefined();
    expect(notionNotif.titulo).toContain('3 cambios');

    // Descartar pendientes limpia todo y elimina el aviso
    SomaticShell.descartarPendientesNotion();
    expect(SomaticShell.obtenerPendientesNotion()).toHaveLength(0);
    lista = JSON.parse(localStorage.getItem('asistente_sabry:somatic_notifs_v1'));
    expect(lista.some((n) => n.id === 'n-notion-sync')).toBe(false);
  });

  test('sincronizarEstadoHabitos muestra resumen compasivo de pendientes hoy y desaparece al completarlos', () => {
    document.body.innerHTML = '';
    localStorage.clear();
    SomaticShell.abrirNotificaciones();
    SomaticShell.cerrarTodo();

    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const hoyIso = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;

    localStorage.setItem('asistente_sabry:habitos_hoy_snapshot_v1', JSON.stringify({
      fecha: hoyIso,
      totalActivos: 2,
      pendientes: [
        { id: 'h1', nombre: 'Meditar 5m', categoria: '🌅 Mañana' },
        { id: 'h2', nombre: 'Leer 10p', categoria: '🌙 Noche' },
      ],
    }));

    SomaticShell.sincronizarEstadoHabitos();
    let lista = JSON.parse(localStorage.getItem('asistente_sabry:somatic_notifs_v1'));
    const habNotif = lista.find((n) => n.id === 'n-hab-pendientes');
    expect(habNotif).toBeDefined();
    expect(habNotif.titulo).toContain('2 hábitos disponibles hoy');

    // Al completar todos los hábitos, desaparece automáticamente
    localStorage.setItem('asistente_sabry:habitos_hoy_snapshot_v1', JSON.stringify({
      fecha: hoyIso,
      totalActivos: 2,
      pendientes: [],
    }));
    SomaticShell.sincronizarEstadoHabitos();
    lista = JSON.parse(localStorage.getItem('asistente_sabry:somatic_notifs_v1'));
    expect(lista.some((n) => n.id === 'n-hab-pendientes')).toBe(false);
  });

  test('sincronizarPreferenciasBiologicas evalúa transición 1 día antes, protección lútea, cervical 90m e hidratación 120m', () => {
    document.body.innerHTML = '';
    localStorage.clear();
    SomaticShell.abrirNotificaciones();
    SomaticShell.cerrarTodo();

    localStorage.setItem('asistente_sabry:ciclo_snapshot_v1', JSON.stringify({
      fecha: '2026-12-03',
      faseActual: 'Ovulatoria',
      proximaFase: 'Fase Lútea',
      diasHastaProxima: 1,
      energiaPct: 40,
      disponibilidad: 'Baja / Resguardo',
    }));

    const ahoraTest = new Date('2026-12-03T09:35:00');
    const hace125Min = ahoraTest.getTime() - 125 * 60000;
    localStorage.setItem('asistente_sabry:somatic_timers_v1', JSON.stringify({
      lastCervicalMs: hace125Min,
      lastHydrationMs: hace125Min,
    }));

    // Ventana de Lote Compasivo: 09:35
    expect(estaEnVentanaLoteCompasivo(ahoraTest)).toBe(true);
    expect(estaEnVentanaLoteCompasivo(new Date('2026-12-03T11:00:00'))).toBe(false);

    SomaticShell.sincronizarPreferenciasBiologicas(ahoraTest);
    const lista = JSON.parse(localStorage.getItem('asistente_sabry:somatic_notifs_v1'));
    const ids = lista.map((n) => n.id);
    expect(ids).toContain('n-bio-transicion-lutea');
    expect(ids).toContain('n-bio-proteccion-lutea');
    expect(ids).toContain('n-bio-cervical');
    expect(ids).toContain('n-bio-hidratacion');
  });
});
