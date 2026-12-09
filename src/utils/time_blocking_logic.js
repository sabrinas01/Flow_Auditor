/**
 * Lógica pura (sin DOM, sin red) del sistema de Time Blocking diario (v4.96).
 * Grilla de 00:00 a 23:45-00:00 en bloques de 15 minutos (96 slots).
 */

const SLOT_MIN = 15;
const SLOTS_POR_DIA = 96; // 00:00 .. 23:45 (fin max 1440 = 24:00)
const DURACION_DEFAULT_MIN = 30;
const DURACION_2MIN_SEG = 120;
const UMBRAL_SIN_PAUSA_MIN = 120;

const BLOQUES_MANUALES_PRESETS = [
  { id: "dormir", label: "😴 Dormir", duracion: 480 },
  { id: "pausa", label: "☕ Pausa", duracion: 15 },
  { id: "ocio", label: "🎮 Ocio", duracion: 30 },
  { id: "libre", label: "🌿 Libre", duracion: 30 },
  { id: "almuerzo", label: "🍽️ Almuerzo", duracion: 45 },
  { id: "cena", label: "🌙 Cena", duracion: 45 },
  { id: "no_planeada", label: "⚡ Actividad no planeada", duracion: 30 },
];

function formatearHoraMin(min) {
  const m = Math.max(0, Math.min(1440, Math.round(Number(min) || 0)));
  if (m === 1440) return "00:00";
  const hh = String(Math.floor(m / 60)).padStart(2, "0");
  const mm = String(m % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function parsearHoraAMin(valor) {
  if (!valor || typeof valor !== "string") return null;
  const m = valor.match(/(\d{2}):(\d{2})/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function redondearSlot15(min, esFin = false) {
  const raw = Math.round((Number(min) || 0) / SLOT_MIN) * SLOT_MIN;
  return esFin ? Math.max(SLOT_MIN, Math.min(1440, raw)) : Math.max(0, Math.min(1425, raw));
}

function detectarSolapamiento(bloques, candidato, excluirId = "") {
  const ini = Number(candidato.inicio_min);
  const fin = Number(candidato.fin_min);
  if (!Number.isFinite(ini) || !Number.isFinite(fin) || fin <= ini) return [];
  return (bloques || []).filter((b) => {
    if (excluirId && b.id === excluirId) return false;
    const bi = Number(b.inicio_min);
    const bf = Number(b.fin_min);
    if (!Number.isFinite(bi) || !Number.isFinite(bf)) return false;
    return ini < bf && bi < fin;
  });
}

function buscarProximoHuecoLibre15(bloques, desdeMin, duracionMin = SLOT_MIN) {
  const dur = Math.max(SLOT_MIN, Number(duracionMin) || SLOT_MIN);
  const iniBase = redondearSlot15(desdeMin, false);
  for (let cand = iniBase; cand <= 1440 - dur; cand += SLOT_MIN) {
    const sol = detectarSolapamiento(bloques, { inicio_min: cand, fin_min: cand + dur }, "");
    if (sol.length === 0) {
      return { inicio_min: cand, fin_min: cand + dur, solapado: false };
    }
  }
  return { inicio_min: iniBase, fin_min: Math.min(1440, iniBase + dur), solapado: true };
}

function asignarColumnasSolapamiento(bloques) {
  const ordenados = [...(bloques || [])]
    .filter((b) => Number.isFinite(Number(b.inicio_min)) && Number.isFinite(Number(b.fin_min)))
    .sort((a, b) => Number(a.inicio_min) - Number(b.inicio_min) || Number(b.fin_min) - Number(a.fin_min));

  const resultado = ordenados.map((b) => ({ ...b, colIndex: 0, colTotal: 1 }));
  for (let i = 0; i < resultado.length; i++) {
    const grupo = [resultado[i]];
    for (let j = 0; j < resultado.length; j++) {
      if (i === j) continue;
      const a = resultado[i];
      const b = resultado[j];
      if (Number(a.inicio_min) < Number(b.fin_min) && Number(b.inicio_min) < Number(a.fin_min)) {
        grupo.push(b);
      }
    }
    grupo.sort((a, b) => Number(a.inicio_min) - Number(b.inicio_min) || String(a.id).localeCompare(String(b.id)));
    const idx = grupo.findIndex((x) => x.id === resultado[i].id);
    resultado[i].colIndex = Math.max(0, idx);
    resultado[i].colTotal = Math.max(1, grupo.length);
  }
  return resultado;
}

function _esBloquePausa(b) {
  const t = `${b.titulo || ""} ${b.origen || ""}`.toLowerCase();
  return (
    t.includes("pausa") ||
    t.includes("descanso") ||
    t.includes("dormir") ||
    t.includes("almuerzo") ||
    t.includes("cena") ||
    t.includes("ocio") ||
    t.includes("libre")
  );
}

/**
 * Evalúa tramos continuos de trabajo sin bloque explícito de pausa.
 * Los huecos vacíos en la grilla NO reinician la racha ni suman minutos trabajados;
 * solo un bloque de pausa explícito reinicia el contador.
 */
function evaluarAlertaSinPausaDetallada(bloques, umbralMin = UMBRAL_SIN_PAUSA_MIN) {
  const validos = (bloques || [])
    .filter((b) => Number.isFinite(Number(b.inicio_min)) && Number.isFinite(Number(b.fin_min)))
    .map((b) => ({
      ini: Number(b.inicio_min),
      fin: Number(b.fin_min),
      esPausa: _esBloquePausa(b),
    }))
    .filter((b) => b.fin > b.ini)
    .sort((a, b) => (a.ini - b.ini) || (a.esPausa ? -1 : 1));

  if (validos.length === 0) {
    return { alerta: false, maxContinuoMin: 0, tramoInicioMin: null, tramoFinMin: null };
  }

  let streakMin = 0;
  let tramoIni = null;
  let tramoFin = null;
  let cursorFin = 0;

  let maxContinuo = 0;
  let bestIni = null;
  let bestFin = null;

  for (let i = 0; i < validos.length; i++) {
    const b = validos[i];
    if (b.esPausa) {
      streakMin = 0;
      tramoIni = null;
      tramoFin = null;
      cursorFin = Math.max(cursorFin, b.fin);
      continue;
    }
    const effIni = Math.max(b.ini, cursorFin);
    if (b.fin > effIni) {
      streakMin += (b.fin - effIni);
      if (tramoIni === null) tramoIni = b.ini;
      tramoFin = Math.max(tramoFin || 0, b.fin);
      cursorFin = Math.max(cursorFin, b.fin);
      if (streakMin > maxContinuo || (streakMin === maxContinuo && bestIni === null)) {
        maxContinuo = streakMin;
        bestIni = tramoIni;
        bestFin = tramoFin;
      }
    }
  }

  return {
    alerta: maxContinuo >= umbralMin,
    maxContinuoMin: maxContinuo,
    tramoInicioMin: bestIni,
    tramoFinMin: bestFin,
  };
}

function calcularAlertaSinPausa(bloques, umbralMin = UMBRAL_SIN_PAUSA_MIN) {
  const res = evaluarAlertaSinPausaDetallada(bloques, umbralMin);
  return {
    alerta: res.alerta,
    maxContinuoMin: res.maxContinuoMin,
  };
}

function construirBandejaCards(trayData, focoDia, bloquesDia, fechaSel, hoyIso) {
  const data = trayData || {};
  const colocadosIds = new Set((bloquesDia || []).map((b) => b.origen_id).filter(Boolean));
  const completadosIds = new Set((bloquesDia || []).filter((b) => b.completado && b.origen_id).map((b) => b.origen_id));
  const _estaHecha = (item, oid) => {
    if (oid && completadosIds.has(oid)) return true;
    if (item && (item.grupo_estado === "complete" || item.tipo_estado === "complete")) return true;
    const est = (item && item.estado ? String(item.estado) : "").toLowerCase().trim();
    return (
      est.includes("hech") ||
      est.includes("finaliz") ||
      est.includes("complet") ||
      est.includes("no necesari") ||
      est.includes("cancel") ||
      est.includes("fallid") ||
      est.includes("vencid") ||
      est === "asisti" ||
      est === "asistí" ||
      est.includes("sin asistir")
    );
  };
  const cards = [];
  const eventosPrecolocados = [];

  if (fechaSel === hoyIso) {
    (data.diariosHoy || []).forEach((t) => {
      if (_estaHecha(t, t.id)) return;
      cards.push({
        uid: `diario:${t.id}`,
        origen: "Diario",
        origen_id: t.id,
        titulo: t.nombre || "Tarea diaria",
        subtitulo: t.estado || "Sin empezar",
        enGrilla: colocadosIds.has(t.id),
      });
    });
    (data.variosHoy || []).forEach((v) => {
      if (_estaHecha(v, v.id)) return;
      cards.push({
        uid: `varios:${v.id}`,
        origen: "Varios",
        origen_id: v.id,
        titulo: v.nombre || "Recordatorio",
        subtitulo: v.area || v.prioridad || "Hoy",
        enGrilla: colocadosIds.has(v.id),
      });
    });
    (data.variosSinFecha || []).forEach((v) => {
      if (_estaHecha(v, v.id)) return;
      cards.push({
        uid: `varios:${v.id}`,
        origen: "Varios",
        origen_id: v.id,
        titulo: v.nombre || "Recordatorio",
        subtitulo: "Sin fecha",
        enGrilla: colocadosIds.has(v.id),
      });
    });
  }

  // Eventos de Agenda para Hoy / Mañana
  const agendaKey = fechaSel === hoyIso ? "agendaHoy" : "agendaManana";
  (data[agendaKey] || []).forEach((ev) => {
    const iniMin = parsearHoraAMin(ev.inicio);
    if (iniMin !== null) {
      let finMin = parsearHoraAMin(ev.fin);
      if (finMin === null || finMin <= iniMin) finMin = Math.min(1440, iniMin + 60);
      eventosPrecolocados.push({
        id: `agenda-ev:${ev.id}`,
        titulo: ev.nombre || "Evento",
        fecha: fechaSel,
        inicio_min: redondearSlot15(iniMin, false),
        fin_min: redondearSlot15(finMin, true),
        origen: "Agenda",
        origen_id: ev.id,
        completado: _estaHecha(ev, ev.id),
        nota: ev.lugar || "",
        esEventoAgenda: true,
        eventoRaw: ev,
      });
    } else {
      if (_estaHecha(ev, ev.id)) return;
      cards.push({
        uid: `agenda:${ev.id}`,
        origen: "Agenda",
        origen_id: ev.id,
        titulo: ev.nombre || "Evento",
        subtitulo: ev.tipo || "Sin hora fija",
        enGrilla: colocadosIds.has(ev.id),
      });
    }
  });

  // Metas del día (3 prioridades de Foco Diario)
  if (focoDia && Array.isArray(focoDia.prioridades)) {
    focoDia.prioridades.forEach((p, idx) => {
      const txt = (p && p.texto ? p.texto : "").trim();
      const oid = `meta:${fechaSel}:${idx}`;
      if (!txt || p.hecha || completadosIds.has(oid)) return;
      cards.push({
        uid: oid,
        origen: "Meta",
        origen_id: oid,
        titulo: txt,
        subtitulo: p.tag || `Meta ${idx + 1}`,
        completado: Boolean(p.hecha),
        enGrilla: colocadosIds.has(oid),
      });
    });
  }

  return { cards, eventosPrecolocados };
}

const ORIGEN_A_RELACION_TB = {
  Diario: {
    relacionProp: "📌 Recordatorio diario",
    bdLabel: "Recordatorios Diarios",
    bdIcono: "📌",
    tipoProp: "status",
    propEstado: "Estado",
    estadoHecho: "Hecha",
    estadoDefault: "Sin empezar",
  },
  Varios: {
    relacionProp: "📝 Recordatorio varios",
    bdLabel: "Recordatorios Varios",
    bdIcono: "📝",
    tipoProp: "status",
    propEstado: "Estado",
    estadoHecho: "Hecha",
    estadoDefault: "Sin empezar",
  },
  Agenda: {
    relacionProp: "📅 Evento / Recordatorio único",
    bdLabel: "Eventos y Recordatorios únicos",
    bdIcono: "📅",
    tipoProp: "status",
    propEstado: "Estado",
    estadoHecho: "Hecha",
    estadoDefault: "Sin empezar",
  },
  Meta: {
    relacionProp: "🎯 Meta (Foco diario)",
    bdLabel: "Foco & Intención Diaria",
    bdIcono: "🎯",
    tipoProp: "checkbox",
    propEstado: "Hecha",
    estadoHecho: "Hecha",
    estadoDefault: "Pendiente",
  },
};

function esBloqueVinculado(bloque) {
  if (!bloque || typeof bloque !== "object") return false;
  const meta = ORIGEN_A_RELACION_TB[bloque.origen];
  return Boolean(meta && String(bloque.origen_id || "").trim());
}

function resolverTransicionCompletado(bloque) {
  const vinculado = esBloqueVinculado(bloque);
  const meta = ORIGEN_A_RELACION_TB[(bloque && bloque.origen) || ""] || null;
  const nuevoCompletado = !(bloque && bloque.completado);

  if (!vinculado || !meta) {
    return {
      vinculado: false,
      origen: (bloque && bloque.origen) || "Manual",
      origen_id: (bloque && bloque.origen_id) || "",
      bdLabel: "Bloque manual",
      bdIcono: "⏱️",
      nuevoCompletado,
      estadoAnterior: "",
      estadoDestino: nuevoCompletado ? "Completado" : "Pendiente",
      esReversion: !nuevoCompletado,
    };
  }

  if (nuevoCompletado) {
    const prevRaw = String(bloque.estado_origen_actual || bloque.estado_anterior || "").trim();
    const estadoAnterior = prevRaw && prevRaw !== meta.estadoHecho ? prevRaw : meta.estadoDefault;
    return {
      vinculado: true,
      origen: bloque.origen,
      origen_id: String(bloque.origen_id || "").trim(),
      bdLabel: meta.bdLabel,
      bdIcono: meta.bdIcono,
      nuevoCompletado: true,
      estadoAnterior,
      estadoDestino: meta.estadoHecho,
      esReversion: false,
    };
  }

  const prevSaved = String(bloque.estado_anterior || "").trim();
  const estadoDestino = prevSaved && prevSaved !== meta.estadoHecho ? prevSaved : meta.estadoDefault;
  return {
    vinculado: true,
    origen: bloque.origen,
    origen_id: String(bloque.origen_id || "").trim(),
    bdLabel: meta.bdLabel,
    bdIcono: meta.bdIcono,
    nuevoCompletado: false,
    estadoAnterior: meta.estadoHecho,
    estadoDestino,
    esReversion: true,
  };
}

function upsertRespaldoSyncTB(lista, entrada) {
  const arr = Array.isArray(lista) ? [...lista] : [];
  if (!entrada || !entrada.blockId) return arr;
  const idx = arr.findIndex((item) => item && item.blockId === entrada.blockId);
  if (idx >= 0) {
    arr[idx] = { ...arr[idx], ...entrada, intentos: Number(arr[idx].intentos || 0) + 1 };
  } else {
    arr.push({ ...entrada, intentos: Number(entrada.intentos || 1) });
  }
  return arr;
}

function removerRespaldoSyncTB(lista, blockId) {
  return (Array.isArray(lista) ? lista : []).filter((item) => item && item.blockId !== blockId);
}

function formatearTimerMMSS(segundos) {
  const s = Math.max(0, Math.round(Number(segundos) || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function construirPayloadMicrotarea2Min(card, fecha, totalActual = 0, focoPageId = "") {
  if (!card || !card.origen || !card.origen_id) {
    return { ok: false, error: "Card inválida para microtarea de 2 minutos." };
  }
  return {
    ok: true,
    payload: {
      titulo: String(card.titulo || "").trim(),
      origen: String(card.origen).trim(),
      origen_id: String(card.origen_id).trim(),
      fecha: String(fecha || "").trim(),
      foco_page_id: String(focoPageId || "").trim(),
      microtareas_2min: Math.max(1, Number(totalActual || 0) + 1),
    },
  };
}

function normalizarEstado2MinTB(estado) {
  const data = estado && typeof estado === "object" ? estado : {};
  const ids = (value) => [...new Set((Array.isArray(value) ? value : []).map((id) => String(id || "").trim()).filter(Boolean))];
  const count = Number(data.count);
  return {
    count: Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0,
    doneIds: ids(data.doneIds).slice(-100),
    queuedIds: ids(data.queuedIds),
  };
}

function actualizarCola2MinTB(estado, uid, accion) {
  const state = normalizarEstado2MinTB(estado);
  const id = String(uid || "").trim();
  if (!id) return state;
  if (accion === "agregar" && !state.doneIds.includes(id) && !state.queuedIds.includes(id)) {
    state.queuedIds.push(id);
  } else if (accion === "quitar") {
    state.queuedIds = state.queuedIds.filter((queuedId) => queuedId !== id);
  }
  return state;
}

function completarMicrotarea2MinTB(estado, card, fecha, totalActual = 0, focoPageId = "") {
  const state = normalizarEstado2MinTB(estado);
  const uid = String((card && card.uid) || "").trim();
  const origenId = String((card && card.origen_id) || "").trim();
  if (!uid || state.doneIds.includes(uid) || (origenId && state.doneIds.includes(origenId))) {
    return { ok: false, error: "La microtarea ya está completada o no tiene un ID válido." };
  }

  const payloadResult = construirPayloadMicrotarea2Min(card, fecha, totalActual, focoPageId);
  if (!payloadResult.ok) return payloadResult;

  return {
    ok: true,
    state: normalizarEstado2MinTB({
      count: payloadResult.payload.microtareas_2min,
      doneIds: [...state.doneIds, uid, origenId],
      queuedIds: state.queuedIds.filter((queuedId) => queuedId !== uid),
    }),
    payload: payloadResult.payload,
  };
}

function construirPayloadTimeBlock(datos) {
  const titulo = (datos.titulo || "").trim();
  if (!titulo) return { ok: false, error: "El título del bloque es obligatorio." };

  const inicio_min = redondearSlot15(datos.inicio_min, false);
  const fin_min = Math.max(inicio_min + SLOT_MIN, redondearSlot15(datos.fin_min, true));
  const payload = {
    titulo,
    fecha: (datos.fecha || "").trim(),
    inicio_min,
    fin_min,
    origen: (datos.origen || "").trim() || "Manual",
    origen_id: (datos.origen_id || "").trim() || "",
    completado: Boolean(datos.completado),
    nota: (datos.nota || "").trim() || "",
  };
  const pageId = (datos.pageId || "").trim();
  if (pageId) payload.page_id = pageId;
  if (datos.estado_anterior !== undefined) payload.estado_anterior = String(datos.estado_anterior || "").trim();
  if (datos.sync_origen) payload.sync_origen = true;
  if (datos.estado_destino) payload.estado_destino = String(datos.estado_destino).trim();
  if (datos.foco_page_id) payload.foco_page_id = String(datos.foco_page_id).trim();
  return { ok: true, payload };
}

/**
 * Reconcilia bloques sincronizados desde Notion (`baseBlocks`) con el caché
 * local (`localItems`), evitando duplicados cuando un bloque `tb-loc-*` ya
 * obtuvo su ID real en Notion y preservando `completado` local pendiente.
 */
function reconciliarBloquesLocales(baseBlocks, localItems) {
  const base = Array.isArray(baseBlocks) ? baseBlocks.map((b) => ({ ...b })) : [];
  const porId = new Map(base.map((b) => [b.id, b]));
  const items = Array.isArray(localItems) ? localItems : [];
  const itemsRestantes = [];

  items.forEach((it) => {
    if (!it || !it.id) return;
    if (it._eliminado) {
      porId.delete(it.id);
      itemsRestantes.push(it);
      return;
    }
    if (String(it.id).startsWith("tb-loc-")) {
      const match = [...porId.values()].find((b) => {
        if (b.fecha !== it.fecha) return false;
        if (it.origen_id && b.origen_id) return b.origen_id === it.origen_id;
        return b.titulo === it.titulo && Number(b.inicio_min) === Number(it.inicio_min) && b.origen === it.origen;
      });
      if (match) {
        if (it.completado && !match.completado) {
          match.completado = true;
          if (it.estado_anterior) match.estado_anterior = it.estado_anterior;
          if (it.estado_origen_actual) match.estado_origen_actual = it.estado_origen_actual;
        }
        return;
      }
    }
    porId.set(it.id, it);
    itemsRestantes.push(it);
  });

  return { bloques: [...porId.values()], itemsRestantes };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    SLOT_MIN,
    SLOTS_POR_DIA,
    DURACION_DEFAULT_MIN,
    DURACION_2MIN_SEG,
    UMBRAL_SIN_PAUSA_MIN,
    BLOQUES_MANUALES_PRESETS,
    ORIGEN_A_RELACION_TB,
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
    normalizarEstado2MinTB,
    actualizarCola2MinTB,
    completarMicrotarea2MinTB,
    construirPayloadTimeBlock,
    reconciliarBloquesLocales,
  };
}
