/**
 * Lógica pura (sin DOM, sin red) del sistema de Time Blocking diario (v4.96).
 * Grilla de 00:00 a 23:45-00:00 en bloques de 15 minutos (96 slots).
 */

const SLOT_MIN = 15;
const SLOTS_POR_DIA = 96; // 00:00 .. 23:45 (fin max 1440 = 24:00)
const DURACION_DEFAULT_MIN = 30;
const UMBRAL_SIN_PAUSA_MIN = 120;

const BLOQUES_MANUALES_PRESETS = [
  { id: "dormir", label: "😴 Dormir", duracion: 480 },
  { id: "descanso", label: "☕ Descanso", duracion: 15 },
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
  return t.includes("descanso") || t.includes("dormir") || t.includes("almuerzo") || t.includes("cena") || t.includes("pausa");
}

function calcularAlertaSinPausa(bloques, umbralMin = UMBRAL_SIN_PAUSA_MIN) {
  const activos = (bloques || [])
    .filter((b) => !_esBloquePausa(b) && Number.isFinite(Number(b.inicio_min)) && Number.isFinite(Number(b.fin_min)))
    .map((b) => ({ ini: Number(b.inicio_min), fin: Number(b.fin_min) }))
    .sort((a, b) => a.ini - b.ini);

  if (activos.length === 0) return { alerta: false, maxContinuoMin: 0 };

  let curIni = activos[0].ini;
  let curFin = activos[0].fin;
  let maxContinuo = curFin - curIni;

  for (let i = 1; i < activos.length; i++) {
    if (activos[i].ini <= curFin) {
      curFin = Math.max(curFin, activos[i].fin);
    } else {
      curIni = activos[i].ini;
      curFin = activos[i].fin;
    }
    maxContinuo = Math.max(maxContinuo, curFin - curIni);
  }

  return {
    alerta: maxContinuo > umbralMin,
    maxContinuoMin: maxContinuo,
  };
}

function construirBandejaCards(trayData, focoDia, bloquesDia, fechaSel, hoyIso) {
  const data = trayData || {};
  const colocadosIds = new Set((bloquesDia || []).map((b) => b.origen_id).filter(Boolean));
  const cards = [];
  const eventosPrecolocados = [];

  if (fechaSel === hoyIso) {
    (data.diariosHoy || []).forEach((t) => {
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

  // Eventos de Agenda para Ayer / Hoy / Mañana
  const agendaKey = fechaSel === hoyIso
    ? "agendaHoy"
    : (fechaSel < hoyIso ? "agendaAyer" : "agendaManana");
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
        completado: false,
        nota: ev.lugar || "",
        esEventoAgenda: true,
        eventoRaw: ev,
      });
    } else {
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
      if (!txt || p.hecha) return;
      const oid = `meta:${fechaSel}:${idx}`;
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
  return { ok: true, payload };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    SLOT_MIN,
    SLOTS_POR_DIA,
    DURACION_DEFAULT_MIN,
    UMBRAL_SIN_PAUSA_MIN,
    BLOQUES_MANUALES_PRESETS,
    formatearHoraMin,
    parsearHoraAMin,
    redondearSlot15,
    detectarSolapamiento,
    asignarColumnasSolapamiento,
    calcularAlertaSinPausa,
    construirBandejaCards,
    construirPayloadTimeBlock,
  };
}
