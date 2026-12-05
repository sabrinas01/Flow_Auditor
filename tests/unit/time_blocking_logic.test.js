const {
  SLOTS_POR_DIA,
  DURACION_DEFAULT_MIN,
  BLOQUES_MANUALES_PRESETS,
  formatearHoraMin,
  parsearHoraAMin,
  redondearSlot15,
  detectarSolapamiento,
  buscarProximoHuecoLibre15,
  asignarColumnasSolapamiento,
  evaluarAlertaSinPausaDetallada,
  calcularAlertaSinPausa,
  construirBandejaCards,
  esBloqueVinculado,
  resolverTransicionCompletado,
  upsertRespaldoSyncTB,
  removerRespaldoSyncTB,
  formatearTimerMMSS,
  construirPayloadMicrotarea2Min,
  actualizarCola2MinTB,
  completarMicrotarea2MinTB,
  construirPayloadTimeBlock,
  reconciliarBloquesLocales,
} = require('../../src/utils/time_blocking_logic.js');

describe('time_blocking_logic', () => {
  test('cubre 96 slots de 15 min (00:00 a 23:45-00:00) y presets manuales', () => {
    expect(SLOTS_POR_DIA).toBe(96);
    expect(DURACION_DEFAULT_MIN).toBe(30);
    expect(BLOQUES_MANUALES_PRESETS.map((p) => p.label)).toEqual([
      '😴 Dormir',
      '☕ Pausa',
      '🎮 Ocio',
      '🌿 Libre',
      '🍽️ Almuerzo',
      '🌙 Cena',
      '⚡ Actividad no planeada',
    ]);
    expect(formatearHoraMin(0)).toBe('00:00');
    expect(formatearHoraMin(1425)).toBe('23:45');
    expect(formatearHoraMin(1440)).toBe('00:00');
    expect(parsearHoraAMin('2026-12-01T13:30:00-03:00')).toBe(810);
    expect(redondearSlot15(817, false)).toBe(810);
  });

  test('detectarSolapamiento y asignarColumnasSolapamiento permiten bloques superpuestos lado a lado', () => {
    const bloques = [
      { id: 'b1', titulo: 'Turno', inicio_min: 780, fin_min: 840 },
      { id: 'b2', titulo: 'Mail', inicio_min: 810, fin_min: 870 },
    ];
    expect(detectarSolapamiento(bloques, { inicio_min: 800, fin_min: 830 })).toHaveLength(2);
    const cols = asignarColumnasSolapamiento(bloques);
    expect(cols[0].colTotal).toBe(2);
    expect(cols[1].colTotal).toBe(2);
    expect(cols[0].colIndex).not.toBe(cols[1].colIndex);
  });

  test('calcularAlertaSinPausa detecta más de 2 horas seguidas sin pausa y respeta Descanso', () => {
    const sinPausa = [
      { id: '1', titulo: 'Tarea A', inicio_min: 540, fin_min: 600, origen: 'Diario' },
      { id: '2', titulo: 'Tarea B', inicio_min: 600, fin_min: 675, origen: 'Meta' },
    ];
    expect(calcularAlertaSinPausa(sinPausa)).toEqual({ alerta: true, maxContinuoMin: 135 });

    const conPausa = [
      { id: '1', titulo: 'Tarea A', inicio_min: 540, fin_min: 600, origen: 'Diario' },
      { id: 'p', titulo: '☕ Descanso', inicio_min: 600, fin_min: 615, origen: 'Manual' },
      { id: '2', titulo: 'Tarea B', inicio_min: 615, fin_min: 690, origen: 'Meta' },
    ];
    expect(calcularAlertaSinPausa(conPausa).alerta).toBe(false);
  });

  test('evaluarAlertaSinPausaDetallada dispara con >=120 min, no reinicia por huecos vacíos y respeta ocio/libre', () => {
    const conHuecoVacio = [
      { id: '1', titulo: 'Bloque 1', inicio_min: 540, fin_min: 600, origen: 'Diario' },
      { id: '2', titulo: 'Bloque 2', inicio_min: 615, fin_min: 675, origen: 'Meta' },
    ];
    expect(evaluarAlertaSinPausaDetallada(conHuecoVacio)).toEqual({
      alerta: true,
      maxContinuoMin: 120,
      tramoInicioMin: 540,
      tramoFinMin: 675,
    });

    const conOcio = [
      { id: '1', titulo: 'Bloque 1', inicio_min: 540, fin_min: 600, origen: 'Diario' },
      { id: 'o', titulo: '🎮 Ocio', inicio_min: 600, fin_min: 630, origen: 'Manual' },
      { id: '2', titulo: 'Bloque 2', inicio_min: 630, fin_min: 690, origen: 'Meta' },
    ];
    expect(evaluarAlertaSinPausaDetallada(conOcio).alerta).toBe(false);
  });

  test('buscarProximoHuecoLibre15 salta bloques ocupados y devuelve el próximo hueco libre o fallback', () => {
    const bloques = [
      { id: '1', inicio_min: 660, fin_min: 675 },
      { id: '2', inicio_min: 675, fin_min: 705 },
    ];
    expect(buscarProximoHuecoLibre15(bloques, 660, 15)).toEqual({
      inicio_min: 705,
      fin_min: 720,
      solapado: false,
    });

    const todoOcupado = [{ id: 'full', inicio_min: 1410, fin_min: 1440 }];
    expect(buscarProximoHuecoLibre15(todoOcupado, 1410, 15)).toEqual({
      inicio_min: 1410,
      fin_min: 1425,
      solapado: true,
    });
  });

  test('construirBandejaCards precoloca eventos con hora, incluye metas y marca En grilla', () => {
    const tray = {
      diariosHoy: [{ id: 'd1', nombre: 'Revisar inbox', estado: 'Sin empezar' }],
      variosHoy: [{ id: 'v1', nombre: 'Pagar luz' }],
      variosSinFecha: [],
      agendaHoy: [
        { id: 'e1', nombre: 'Médico', inicio: '2026-12-01T10:00:00-03:00', fin: '2026-12-01T11:00:00-03:00' },
        { id: 'e2', nombre: 'Llamar banco', inicio: '2026-12-01', fin: null },
      ],
    };
    const foco = {
      prioridades: [
        { texto: 'Movilidad', tag: 'Meta física', hecha: false },
        { texto: 'Ya hecha', tag: 'Meta mental', hecha: true },
      ],
    };
    const bloquesDia = [{ id: 'tb1', origen_id: 'd1' }];

    const res = construirBandejaCards(tray, foco, bloquesDia, '2026-12-01', '2026-12-01');
    expect(res.eventosPrecolocados).toHaveLength(1);
    expect(res.eventosPrecolocados[0].inicio_min).toBe(600);
    expect(res.cards.find((c) => c.origen_id === 'd1').enGrilla).toBe(true);
    expect(res.cards.filter((c) => c.origen === 'Meta').map((c) => c.titulo)).toEqual(['Movilidad']);
    expect(res.cards.find((c) => c.origen_id === 'e2').subtitulo).toBe('Sin hora fija');
  });

  test('construirBandejaCards en Mañana incluye agendaManana y metas de mañana', () => {
    const tray = {
      diariosHoy: [{ id: 'd1', nombre: 'Solo hoy', estado: 'Sin empezar' }],
      variosHoy: [{ id: 'v1', nombre: 'Solo hoy' }],
      agendaManana: [
        { id: 'em1', nombre: 'Turno mañana', inicio: '2026-12-02T15:00:00-03:00', fin: '2026-12-02T16:00:00-03:00' },
        { id: 'em2', nombre: 'Recordar mail', inicio: '2026-12-02', fin: null },
      ],
    };
    const focoManana = {
      prioridades: [{ texto: 'Caminata', tag: 'Meta física', hecha: false }],
    };

    const res = construirBandejaCards(tray, focoManana, [], '2026-12-02', '2026-12-01');
    expect(res.eventosPrecolocados).toHaveLength(1);
    expect(res.eventosPrecolocados[0].titulo).toBe('Turno mañana');
    expect(res.cards.map((c) => c.origen)).toEqual(['Agenda', 'Meta']);
    expect(res.cards.map((c) => c.titulo)).toEqual(['Recordar mail', 'Caminata']);
  });

  test('reconciliarBloquesLocales deduplica tb-loc-* contra bloques reales de Notion y preserva completado', () => {
    const notionBlocks = [
      { id: 'notion-1', titulo: 'Pagar luz', fecha: '2026-12-02', inicio_min: 600, fin_min: 630, origen: 'Varios', origen_id: 'v1', completado: false },
    ];
    const localItems = [
      { id: 'tb-loc-123', titulo: 'Pagar luz', fecha: '2026-12-02', inicio_min: 600, fin_min: 630, origen: 'Varios', origen_id: 'v1', completado: true },
    ];
    const { bloques, itemsRestantes } = reconciliarBloquesLocales(notionBlocks, localItems);
    expect(bloques).toHaveLength(1);
    expect(bloques[0].id).toBe('notion-1');
    expect(bloques[0].completado).toBe(true);
    expect(itemsRestantes).toHaveLength(0);
  });

  test('construirBandejaCards excluye de la lista de cards las tareas ya hechas', () => {
    const tray = {
      diariosHoy: [
        { id: 'd1', nombre: 'Hecha en grilla', estado: 'Sin empezar' },
        { id: 'd2', nombre: 'Ya hecha en Notion', estado: 'Hecha' },
        { id: 'd3', nombre: 'Pendiente', estado: 'Sin empezar' },
      ],
      variosHoy: [{ id: 'v1', nombre: 'Vario hecho', estado: 'Hecha' }],
      agendaHoy: [{ id: 'e1', nombre: 'Evento hecho', inicio: '2026-12-02', estado: 'Hecha' }],
    };
    const bloquesDia = [{ id: 'tb1', origen_id: 'd1', completado: true }];
    const res = construirBandejaCards(tray, null, bloquesDia, '2026-12-02', '2026-12-02');
    expect(res.cards.map((c) => c.titulo)).toEqual(['Pendiente']);
  });

  test('construirPayloadTimeBlock valida título y ajusta mínimo de 15 min', () => {
    expect(construirPayloadTimeBlock({ titulo: '' }).ok).toBe(false);
    const ok = construirPayloadTimeBlock({ titulo: 'Foco', fecha: '2026-12-01', inicio_min: 600, fin_min: 600, origen: 'Meta' });
    expect(ok.ok).toBe(true);
    expect(ok.payload.fin_min).toBe(615);
  });

  test('esBloqueVinculado y resolverTransicionCompletado manejan completado y reversión', () => {
    const manual = { id: 'm1', origen: 'Manual', origen_id: '', completado: false };
    expect(esBloqueVinculado(manual)).toBe(false);

    const diario = { id: 'd1', origen: 'Diario', origen_id: 'page-1', completado: false, estado_origen_actual: 'En ejecución' };
    expect(esBloqueVinculado(diario)).toBe(true);
    const t1 = resolverTransicionCompletado(diario);
    expect(t1.nuevoCompletado).toBe(true);
    expect(t1.estadoAnterior).toBe('En ejecución');
    expect(t1.estadoDestino).toBe('Hecha');
    expect(t1.esReversion).toBe(false);

    const diarioHecho = { ...diario, completado: true, estado_anterior: 'En ejecución' };
    const t2 = resolverTransicionCompletado(diarioHecho);
    expect(t2.nuevoCompletado).toBe(false);
    expect(t2.estadoDestino).toBe('En ejecución');
    expect(t2.esReversion).toBe(true);
  });

  test('upsertRespaldoSyncTB y removerRespaldoSyncTB administran cola de reintentos', () => {
    let cola = upsertRespaldoSyncTB([], { blockId: 'b1', titulo: 'Revisar', error: '500' });
    expect(cola).toHaveLength(1);
    expect(cola[0].intentos).toBe(1);
    cola = upsertRespaldoSyncTB(cola, { blockId: 'b1', error: 'timeout' });
    expect(cola).toHaveLength(1);
    expect(cola[0].intentos).toBe(2);
    expect(removerRespaldoSyncTB(cola, 'b1')).toEqual([]);
  });

  test('formatearTimerMMSS y construirPayloadMicrotarea2Min funcionan para regla 2 min', () => {
    expect(formatearTimerMMSS(120)).toBe('02:00');
    expect(formatearTimerMMSS(65)).toBe('01:05');
    expect(formatearTimerMMSS(0)).toBe('00:00');

    expect(construirPayloadMicrotarea2Min(null, '2026-12-01').ok).toBe(false);
    const res = construirPayloadMicrotarea2Min(
      { titulo: 'Tomar T4', origen: 'Diario', origen_id: 'page-1' },
      '2026-12-01',
      3
    );
    expect(res.ok).toBe(true);
    expect(res.payload.microtareas_2min).toBe(4);
  });

  test('la bandeja 2 min deduplica pendientes y completa quitando la tarjeta de la cola', () => {
    const card = { uid: 'diario:page-1', titulo: 'Enviar comprobante', origen: 'Diario', origen_id: 'page-1' };
    const state = actualizarCola2MinTB({ count: 2, doneIds: [], queuedIds: [] }, card.uid, 'agregar');
    const duplicated = actualizarCola2MinTB(state, card.uid, 'agregar');
    expect(duplicated.queuedIds).toEqual([card.uid]);

    const result = completarMicrotarea2MinTB(duplicated, card, '2026-12-01', 2, 'foco-1');
    expect(result.ok).toBe(true);
    expect(result.state).toEqual({ count: 3, doneIds: [card.uid, card.origen_id], queuedIds: [] });
    expect(result.payload).toMatchObject({ origen_id: 'page-1', foco_page_id: 'foco-1', microtareas_2min: 3 });
    expect(completarMicrotarea2MinTB(result.state, card, '2026-12-01', 3).ok).toBe(false);
  });
});
