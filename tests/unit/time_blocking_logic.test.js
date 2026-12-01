const {
  SLOTS_POR_DIA,
  DURACION_DEFAULT_MIN,
  BLOQUES_MANUALES_PRESETS,
  formatearHoraMin,
  parsearHoraAMin,
  redondearSlot15,
  detectarSolapamiento,
  asignarColumnasSolapamiento,
  calcularAlertaSinPausa,
  construirBandejaCards,
  construirPayloadTimeBlock,
} = require('../../src/utils/time_blocking_logic.js');

describe('time_blocking_logic', () => {
  test('cubre 96 slots de 15 min (00:00 a 23:45-00:00) y presets manuales', () => {
    expect(SLOTS_POR_DIA).toBe(96);
    expect(DURACION_DEFAULT_MIN).toBe(30);
    expect(BLOQUES_MANUALES_PRESETS.map((p) => p.label)).toEqual([
      '😴 Dormir',
      '☕ Descanso',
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

  test('construirPayloadTimeBlock valida título y ajusta mínimo de 15 min', () => {
    expect(construirPayloadTimeBlock({ titulo: '' }).ok).toBe(false);
    const ok = construirPayloadTimeBlock({ titulo: 'Foco', fecha: '2026-12-01', inicio_min: 600, fin_min: 600, origen: 'Meta' });
    expect(ok.ok).toBe(true);
    expect(ok.payload.fin_min).toBe(615);
  });
});
