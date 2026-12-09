/**
 * Escritura directa contra la API de Notion v1 desde Cloudflare Workers.
 * Replica con fidelidad las propiedades y reglas de negocio de extract_and_audit.py.
 */

const NOTION_VERSION = "2022-06-28";

export async function notionFetch(env, path, method = "GET", body = null, fetchFn = fetch) {
  if (!env.NOTION_API_KEY) {
    throw new Error("NOTION_API_KEY no configurada en el Worker.");
  }
  const url = `https://api.notion.com/v1${path}`;
  const res = await fetchFn(url, {
    method,
    headers: {
      Authorization: `Bearer ${env.NOTION_API_KEY}`,
      "Notion-Version": NOTION_VERSION,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json.message || `Notion respondió HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    err.notionCode = json.code || "";
    throw err;
  }
  return json;
}

export async function queryAllPages(env, databaseId, { filter, sorts, pageSize = 100, paginar = true, maxPages = 15 } = {}, fetchFn = fetch) {
  if (!databaseId) return [];
  const results = [];
  let cursor = undefined;
  let pageCount = 0;
  do {
    const body = { page_size: pageSize };
    if (filter) body.filter = filter;
    if (sorts) body.sorts = sorts;
    if (cursor) body.start_cursor = cursor;
    const data = await notionFetch(env, `/databases/${databaseId}/query`, "POST", body, fetchFn);
    if (Array.isArray(data.results)) results.push(...data.results);
    pageCount++;
    cursor = paginar && data.has_more && pageCount < maxPages ? data.next_cursor : undefined;
  } while (cursor);
  return results;
}

export async function getDatabaseSchema(env, databaseId, fetchFn = fetch) {
  if (!databaseId) return {};
  const data = await notionFetch(env, `/databases/${databaseId}`, "GET", null, fetchFn);
  return data.properties || {};
}

function hoyArgentinaIso() {
  const ahora = new Date(Date.now() - 3 * 3600 * 1000);
  return ahora.toISOString().slice(0, 10);
}

function sumarMesesIso(fechaIso, meses) {
  const [anio, mes, dia] = String(fechaIso).slice(0, 10).split("-").map(Number);
  const totalMeses = anio * 12 + (mes - 1) + meses;
  const nuevoAnio = Math.floor(totalMeses / 12);
  const nuevoMes = (totalMeses % 12) + 1;
  const ultimoDia = new Date(Date.UTC(nuevoAnio, nuevoMes, 0)).getUTCDate();
  return `${String(nuevoAnio).padStart(4, "0")}-${String(nuevoMes).padStart(2, "0")}-${String(Math.min(dia, ultimoDia)).padStart(2, "0")}`;
}

function esUuidNotion(val) {
  return /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(String(val || "").trim());
}

function buildEventoProps(datos, modoEdicion = false) {
  const nombre = String(datos.nombre || "").trim();
  const fechaInicio = datos.fecha_inicio;
  if (!nombre || !fechaInicio) throw new Error("Faltan campos obligatorios (nombre / fecha_inicio).");
  const fechaProp = { start: fechaInicio };
  if (datos.fecha_fin) fechaProp.end = datos.fecha_fin;

  const props = {
    Nombre: { title: [{ text: { content: nombre } }] },
    Estado: { status: { name: datos.estado || "Sin empezar" } },
    Fecha: { date: fechaProp },
  };
  if (datos.tipo_tarea) props["Tipo de tarea"] = { select: { name: datos.tipo_tarea } };
  else if (modoEdicion) props["Tipo de tarea"] = { select: null };

  if (datos.prioridad) props.Prioridad = { select: { name: datos.prioridad } };
  else if (modoEdicion) props.Prioridad = { select: null };

  if (datos.descripcion) props["Descripción"] = { rich_text: [{ text: { content: datos.descripcion } }] };
  else if (modoEdicion) props["Descripción"] = { rich_text: [] };

  return props;
}

function buildIngresoProps(datos, modoEdicion = false) {
  const titulo = String(datos.titulo || "").trim();
  const fecha = String(datos.fecha || "").trim();
  if (!titulo || !fecha || datos.monto === undefined || datos.monto === null) {
    throw new Error("Faltan campos obligatorios (titulo / monto / fecha).");
  }
  const props = {
    Titulo: { title: [{ text: { content: titulo } }] },
    Monto: { number: Number(datos.monto) },
    Fecha: { date: { start: fecha } },
  };
  if (datos.tipo) props["Tipo de Ingreso"] = { select: { name: datos.tipo } };
  else if (modoEdicion) props["Tipo de Ingreso"] = { select: null };
  return props;
}

function buildEgresoProps(datos, modoEdicion = false) {
  const nombre = String(datos.nombre || "").trim();
  const fecha = String(datos.fecha || "").trim();
  if (!nombre || !fecha || datos.monto === undefined || datos.monto === null) {
    throw new Error("Faltan campos obligatorios (nombre / monto / fecha).");
  }
  const props = {
    "Nombre del gasto": { title: [{ text: { content: nombre } }] },
    Monto: { number: Number(datos.monto) },
    Fecha: { date: { start: fecha } },
  };
  if (datos.monto_usd !== undefined && datos.monto_usd !== null) props["Monto en USD"] = { number: Number(datos.monto_usd) };
  else if (modoEdicion) props["Monto en USD"] = { number: null };

  if (Array.isArray(datos.forma_pago) && datos.forma_pago.length) props["Forma de pago"] = { multi_select: datos.forma_pago.map((x) => ({ name: x })) };
  else if (modoEdicion) props["Forma de pago"] = { multi_select: [] };

  if (datos.tarjeta) props["Tarjeta usada"] = { select: { name: datos.tarjeta } };
  else if (modoEdicion) props["Tarjeta usada"] = { select: null };

  if (datos.cuotas !== undefined && datos.cuotas !== null) props["Cantidad de cuotas"] = { number: parseInt(datos.cuotas, 10) };
  else if (modoEdicion) props["Cantidad de cuotas"] = { number: null };

  if (Array.isArray(datos.categoria) && datos.categoria.length) props["Categoría"] = { multi_select: datos.categoria.map((x) => ({ name: x })) };
  else if (modoEdicion) props["Categoría"] = { multi_select: [] };

  if (datos.detalle) props.Detalle = { rich_text: [{ text: { content: datos.detalle } }] };
  else if (modoEdicion) props.Detalle = { rich_text: [] };

  return props;
}

async function crearCuotasTarjeta(env, egresoId, datos, fetchFn) {
  if (!env.NOTION_DB_CUOTASPENDIENTES || !egresoId) return;
  const formas = (datos.forma_pago || []).map((f) => String(f).trim().toUpperCase()).filter(Boolean);
  if (!formas.includes("TARJETA") && !formas.includes("TARJETA (1 CUOTA)")) return;
  const totalCuotas = formas.includes("TARJETA (1 CUOTA)") && !formas.includes("TARJETA") ? 1 : Math.max(1, parseInt(datos.cuotas || 1, 10));
  const nombre = String(datos.nombre || "").trim();
  const fechaCompra = String(datos.fecha || "").trim();
  const fechaCorte = String(datos.fecha_corte || "").trim();
  const tarjeta = String(datos.tarjeta || "").trim();
  const montoArs = Math.round((Number(datos.monto) / totalCuotas) * 100) / 100;
  const montoUsd = datos.monto_usd !== undefined && datos.monto_usd !== null ? Math.round((Number(datos.monto_usd) / totalCuotas) * 100) / 100 : null;

  for (let nro = 1; nro <= totalCuotas; nro++) {
    const props = {
      "Nombre de cuota": { title: [{ text: { content: `Cuota n°: ${nro} - ${nombre}` } }] },
      EGRESOS: { relation: [{ id: egresoId }] },
      "Gasto principal": { relation: [{ id: egresoId }] },
      "Monto  por mes en ARS": { number: montoArs },
      "Fecha de la compra": { date: { start: fechaCompra } },
      Pagado: { checkbox: false },
    };
    if (montoUsd !== null) props["Monto  por mes en USD"] = { number: montoUsd };
    if (fechaCorte) props["Fecha de Corte TC"] = { date: { start: sumarMesesIso(fechaCorte, nro - 1) } };
    if (tarjeta) props["Tarjeta usada"] = { select: { name: tarjeta } };
    await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_CUOTASPENDIENTES }, properties: props }, fetchFn);
  }
}

function buildLibroProps(datos) {
  const titulo = String(datos.titulo || "").trim();
  if (!titulo) throw new Error("Falta título del libro.");
  const props = { Title: { title: [{ text: { content: titulo } }] } };
  const autor = String(datos.autor || datos.secundario || "").trim();
  if (autor) props.Autor = { rich_text: [{ text: { content: autor } }] };
  const cat = String(datos.categoria || datos.genero || "").trim();
  if (cat) props["Categoría"] = { select: { name: cat } };
  const est = String(datos.estado || "").trim();
  if (est) props.Estado = { status: { name: est } };
  let val = String(datos.valoracion || "").trim();
  if (!val && datos.puntuacion !== undefined && datos.puntuacion !== null) {
    const n = Math.max(1, Math.min(5, Math.round(Number(datos.puntuacion))));
    if (!Number.isNaN(n)) val = "⭐️".repeat(n);
  }
  if (val) props["Valoración"] = { select: { name: val } };
  return props;
}

function buildAudiovisualProps(datos) {
  const titulo = String(datos.titulo || "").trim();
  if (!titulo) throw new Error("Falta título.");
  const props = { "Título": { title: [{ text: { content: titulo } }] } };
  let generos = datos.generos || [];
  if (typeof generos === "string") generos = generos.split(",").map((g) => g.trim()).filter(Boolean);
  if (Array.isArray(generos) && generos.length) props["Género"] = { multi_select: generos.map((g) => ({ name: g })) };
  const est = String(datos.estado || "").trim();
  if (est) props.Estado = { select: { name: est } };
  let punt = String(datos.puntuacion_txt || "").trim();
  if (!punt && datos.puntuacion !== undefined && datos.puntuacion !== null) {
    const n = Math.max(1, Math.min(5, Math.round(Number(datos.puntuacion))));
    if (!Number.isNaN(n)) punt = "⭐️".repeat(n);
  }
  if (punt) props["Puntuación"] = { select: { name: punt } };
  return props;
}

function buildHabitoProps(datos) {
  const nombre = String(datos.nombre || "").trim();
  if (!nombre) throw new Error("Falta nombre del hábito.");
  const props = { Nombre: { title: [{ text: { content: nombre } }] } };
  if (datos.modulo) props["Módulo"] = { select: { name: datos.modulo } };
  if (datos.estado) props.Estado = { select: { name: datos.estado } };
  if (datos.categoria) props["Categoría"] = { select: { name: datos.categoria } };
  if (Array.isArray(datos.etiquetas)) props.Etiquetas = { multi_select: datos.etiquetas.filter(Boolean).map((e) => ({ name: String(e) })) };
  if (datos.frecuencia_meta !== undefined && datos.frecuencia_meta !== null) {
    props["Frecuencia / Meta"] = { rich_text: datos.frecuencia_meta ? [{ text: { content: String(datos.frecuencia_meta) } }] : [] };
  }
  if (datos.racha_progreso !== undefined && datos.racha_progreso !== null) props["Racha / Progreso"] = { number: Number(datos.racha_progreso) };
  if (datos.ultima_fecha) props["Última fecha"] = { date: { start: datos.ultima_fecha } };
  if (datos.nota !== undefined && datos.nota !== null) props["Nota / Micro-hábito"] = { rich_text: datos.nota ? [{ text: { content: String(datos.nota) } }] : [] };
  if (datos.historial_fechas !== undefined && datos.historial_fechas !== null) {
    props["Historial fechas"] = { rich_text: datos.historial_fechas ? [{ text: { content: String(datos.historial_fechas).slice(0, 1990) } }] : [] };
  }
  return props;
}

function buildFocoProps(datos) {
  const intencion = String(datos.intencion || "").trim();
  if (!intencion) throw new Error("La intención del día es obligatoria.");
  const fecha = String(datos.fecha || "").trim() || hoyArgentinaIso();
  const props = {
    "Intención": { title: [{ text: { content: intencion.slice(0, 120) } }] },
    Fecha: { date: { start: fecha } },
    "Modo Focus": { checkbox: Boolean(datos.modo_focus) },
  };
  if (datos.fase_ciclo) props["Fase ciclo"] = { select: { name: datos.fase_ciclo } };
  if (datos.dia_ciclo !== undefined && datos.dia_ciclo !== null && String(datos.dia_ciclo).trim() !== "") {
    const n = parseInt(datos.dia_ciclo, 10);
    if (!Number.isNaN(n)) props["Día ciclo"] = { number: n };
  }
  if (datos.disponibilidad) props.Disponibilidad = { select: { name: datos.disponibilidad } };
  if (datos.microtareas_2min !== undefined && datos.microtareas_2min !== null) {
    const n = parseInt(datos.microtareas_2min, 10);
    if (!Number.isNaN(n)) props["⚡ Microtareas 2 min"] = { number: Math.max(0, n) };
  }
  const prioridades = Array.isArray(datos.prioridades) ? datos.prioridades : [];
  for (const idx of [1, 2, 3]) {
    const p = prioridades[idx - 1] || {};
    const texto = String(p.texto || "").trim();
    const tag = String(p.tag || "").trim();
    const hecha = texto ? Boolean("hecha" in p ? p.hecha : p.hecho) : false;
    props[`Prioridad ${idx}`] = { rich_text: texto ? [{ text: { content: texto } }] : [] };
    props[`Etiqueta ${idx}`] = texto && tag ? { select: { name: tag } } : { select: null };
    props[`Hecha ${idx}`] = { checkbox: hecha };
  }
  return { fecha, props };
}

const TB_ORIGEN_REL = {
  Diario: "📌 Recordatorio diario",
  Varios: "📝 Recordatorio varios",
  Agenda: "📅 Evento / Recordatorio único",
  Meta: "🎯 Meta (Foco diario)",
};

async function resolverTargetTimeBlock(env, origen, origenId, fecha, focoPageId, fetchFn) {
  const oid = String(origenId || "").trim();
  if (origen === "Meta") {
    let metaNum = null;
    let fechaMeta = fecha;
    if (oid.startsWith("meta:")) {
      const partes = oid.split(":");
      if (partes[1]) fechaMeta = partes[1];
      if (partes.length >= 3) {
        const parsed = parseInt(partes[2], 10);
        if (!Number.isNaN(parsed)) metaNum = parsed + 1;
      }
    } else {
      const m = /^meta-(\d)/.exec(oid);
      if (m) metaNum = parseInt(m[1], 10);
    }
    if (esUuidNotion(focoPageId)) return { targetId: focoPageId, metaNum };
    if (env.NOTION_DB_FOCO_DIARIO && fechaMeta) {
      const focos = await queryAllPages(env, env.NOTION_DB_FOCO_DIARIO, { filter: { property: "Fecha", date: { equals: fechaMeta.slice(0, 10) } }, paginar: false }, fetchFn);
      if (focos[0]?.id) return { targetId: focos[0].id, metaNum };
    }
    if (esUuidNotion(oid)) return { targetId: oid, metaNum: null };
    return { targetId: "", metaNum };
  }
  return { targetId: esUuidNotion(oid) ? oid : "", metaNum: null };
}

async function buildTimeBlockProps(env, datos, fetchFn) {
  const titulo = String(datos.titulo || "").trim();
  if (!titulo) throw new Error("Falta título del bloque.");
  const fecha = String(datos.fecha || "").trim() || hoyArgentinaIso();
  const origen = String(datos.origen || "").trim();
  const origenId = datos.origen_id;
  const props = {
    "Título": { title: [{ text: { content: titulo.slice(0, 160) } }] },
    Fecha: { date: { start: fecha } },
    Completado: { checkbox: Boolean(datos.completado) },
  };
  if (datos.inicio_min !== undefined && datos.inicio_min !== null) props["Inicio min"] = { number: parseInt(datos.inicio_min, 10) };
  if (datos.fin_min !== undefined && datos.fin_min !== null) props["Fin min"] = { number: parseInt(datos.fin_min, 10) };
  if (origen) props.Origen = { select: { name: origen } };
  if (origenId !== undefined && origenId !== null) props["Origen ID"] = { rich_text: origenId ? [{ text: { content: String(origenId) } }] : [] };
  if (datos.nota !== undefined && datos.nota !== null) props.Nota = { rich_text: datos.nota ? [{ text: { content: String(datos.nota) } }] : [] };
  if (datos.estado_anterior !== undefined && datos.estado_anterior !== null) {
    const ea = String(datos.estado_anterior || "").trim();
    props["Estado anterior"] = { rich_text: ea ? [{ text: { content: ea.slice(0, 80) } }] : [] };
  }
  const relProp = TB_ORIGEN_REL[origen];
  if (relProp && origenId) {
    const { targetId } = await resolverTargetTimeBlock(env, origen, origenId, fecha, datos.foco_page_id || "", fetchFn);
    if (targetId) props[relProp] = { relation: [{ id: targetId }] };
  }
  return props;
}

export async function ejecutarAccionNotion(env, accion, datos = {}, fetchFn = fetch) {
  const pid = String(datos.page_id || "").trim();

  switch (accion) {
    case "crear_evento": {
      const props = buildEventoProps(datos, false);
      const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_EVENTOS }, properties: props }, fetchFn);
      return { ok: true, id: res.id, accion };
    }
    case "actualizar_evento": {
      if (!pid) throw new Error("Falta page_id.");
      const props = buildEventoProps(datos, true);
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "archivar_pagina": {
      if (!pid) throw new Error("Falta page_id.");
      await notionFetch(env, `/pages/${pid}`, "PATCH", { archived: true }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "actualizar_recordatorio_varios": {
      if (!pid) throw new Error("Falta page_id.");
      const props = {};
      if (String(datos.estado || "").trim()) props.Estado = { status: { name: String(datos.estado).trim() } };
      if ("fecha" in datos) {
        const f = String(datos.fecha || "").trim();
        props.Fecha = f ? { date: { start: f } } : { date: null };
      }
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "actualizar_recordatorio_diario": {
      if (!pid) throw new Error("Falta page_id.");
      const props = {};
      const est = String(datos.estado || "").trim();
      if (est) {
        props.Estado = datos.tipo_estado === "select" ? { select: { name: est } } : { status: { name: est } };
      }
      const nombre = String(datos.nombre || "").trim();
      if (nombre) {
        const page = await notionFetch(env, `/pages/${pid}`, "GET", null, fetchFn);
        const titleKey = Object.keys(page.properties || {}).find((k) => page.properties[k]?.type === "title") || "Name";
        props[titleKey] = { title: [{ text: { content: nombre } }] };
      }
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "crear_ingreso": {
      const props = buildIngresoProps(datos, false);
      const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_INGRESOS }, properties: props }, fetchFn);
      return { ok: true, id: res.id, accion };
    }
    case "actualizar_ingreso": {
      if (!pid) throw new Error("Falta page_id.");
      const props = buildIngresoProps(datos, true);
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "crear_egreso": {
      const props = buildEgresoProps(datos, false);
      const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_EGRESOS }, properties: props }, fetchFn);
      await crearCuotasTarjeta(env, res.id, datos, fetchFn);
      return { ok: true, id: res.id, accion };
    }
    case "actualizar_egreso": {
      if (!pid) throw new Error("Falta page_id.");
      const props = buildEgresoProps(datos, true);
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "crear_sesion_salud":
    case "actualizar_sesion_salud": {
      const nombre = String(datos.nombre || "").trim();
      const fecha = String(datos.fecha || "").trim();
      if (!nombre || !fecha) throw new Error("Faltan nombre o fecha de sesión.");
      const props = { Nombre: { title: [{ text: { content: nombre } }] }, Fecha: { date: { start: fecha } } };
      if (datos.duracion !== undefined && datos.duracion !== null) props["Duración (en min)"] = { number: Number(datos.duracion) };
      if (datos.estado) props["Estado de la sesión"] = { select: { name: datos.estado } };
      if (accion === "crear_sesion_salud") {
        const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_SESIONES }, properties: props }, fetchFn);
        return { ok: true, id: res.id, accion };
      }
      if (!pid) throw new Error("Falta page_id.");
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "crear_fase_ciclo":
    case "actualizar_fase_ciclo": {
      const isEdit = accion === "actualizar_fase_ciclo";
      const nombre = String(datos.nombre || "").trim();
      const inicio = String(datos.inicio || "").trim();
      if (!nombre || !inicio) throw new Error("Faltan nombre o inicio de fase.");
      const dur = { start: inicio };
      if (datos.fin) dur.end = datos.fin;
      const props = {
        Nombre: { title: [{ text: { content: nombre } }] },
        "Duración de la fase": { date: dur },
        "Inicio (real)": { date: { start: datos.inicio_real || inicio } },
      };
      if (datos.fin_real) props["Finalización (real)"] = { date: { start: datos.fin_real } };
      else if (isEdit) props["Finalización (real)"] = { date: null };
      if (Array.isArray(datos.sintomas) && datos.sintomas.length) props["Síntomas"] = { multi_select: datos.sintomas.map((s) => ({ name: s })) };
      else if (isEdit) props["Síntomas"] = { multi_select: [] };

      if (!isEdit) {
        const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_CICLO }, properties: props }, fetchFn);
        return { ok: true, id: res.id, accion };
      }
      if (!pid) throw new Error("Falta page_id.");
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "crear_pendiente_salud":
    case "actualizar_pendiente_salud": {
      const nombre = String(datos.nombre || "").trim();
      if (!nombre) throw new Error("Falta nombre.");
      const props = {
        "Nombre de tarea": { title: [{ text: { content: nombre } }] },
        Estado: { status: { name: datos.estado || "Pendiente" } },
      };
      if (datos.tipo) props["Tipo de tarea"] = { select: { name: datos.tipo } };
      if (datos.fecha_limite) props["Fecha límite"] = { date: { start: datos.fecha_limite } };
      if (accion === "crear_pendiente_salud") {
        const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_SALUD_PENDIENTES }, properties: props }, fetchFn);
        return { ok: true, id: res.id, accion };
      }
      if (!pid) throw new Error("Falta page_id.");
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "crear_energia_salud":
    case "actualizar_energia_salud": {
      const nombre = String(datos.nombre || "").trim();
      if (!nombre) throw new Error("Falta nombre.");
      const props = { Nombre: { title: [{ text: { content: nombre } }] } };
      if (datos.tipo) props.Tipo = { select: { name: datos.tipo } };
      if (datos.fase) props.Fase = { select: { name: datos.fase } };
      if (datos.porcentaje !== undefined && datos.porcentaje !== null) props.Porcentaje = { number: Number(datos.porcentaje) };
      if (datos.detalle !== undefined && datos.detalle !== null) props.Detalle = { rich_text: datos.detalle ? [{ text: { content: String(datos.detalle) } }] : [] };
      if (accion === "crear_energia_salud") {
        const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_SALUD_ENERGIA }, properties: props }, fetchFn);
        return { ok: true, id: res.id, accion };
      }
      if (!pid) throw new Error("Falta page_id.");
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "crear_libro_ocio": {
      const props = buildLibroProps(datos);
      const res = await notionFetch(env, "/pages", "POST", {
        parent: { database_id: env.NOTION_DB_LIBROS },
        icon: { type: "icon", icon: { name: "book-closed", color: "gray" } },
        properties: props,
      }, fetchFn);
      return { ok: true, id: res.id, accion };
    }
    case "actualizar_libro_ocio": {
      if (!pid) throw new Error("Falta page_id.");
      const props = buildLibroProps(datos);
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "crear_serie_ocio": {
      const props = buildAudiovisualProps(datos);
      const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_SERIES }, icon: { type: "emoji", emoji: "🟩" }, properties: props }, fetchFn);
      return { ok: true, id: res.id, accion };
    }
    case "actualizar_serie_ocio": {
      if (!pid) throw new Error("Falta page_id.");
      const props = buildAudiovisualProps(datos);
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "crear_pelicula_ocio": {
      const props = buildAudiovisualProps(datos);
      const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_PELICULAS }, properties: props }, fetchFn);
      return { ok: true, id: res.id, accion };
    }
    case "actualizar_pelicula_ocio": {
      if (!pid) throw new Error("Falta page_id.");
      const props = buildAudiovisualProps(datos);
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "crear_registro_emocional":
    case "actualizar_registro_emocional": {
      const nombre = String(datos.nombre || "").trim();
      const fecha = String(datos.fecha || "").trim();
      if (!nombre || !fecha) throw new Error("Faltan nombre o fecha.");
      const props = {
        Nombre: { title: [{ text: { content: nombre } }] },
        Fecha: { date: { start: fecha } },
        "Protocolo S.T.O.P.": { checkbox: Boolean(datos.stop) },
      };
      if (String(datos.barometro || "").trim()) props["Barómetro"] = { select: { name: String(datos.barometro).trim() } };
      if (String(datos.emocion_id || "").trim()) props["Emoción (BD)"] = { relation: [{ id: String(datos.emocion_id).trim() }] };
      if (datos.calma !== undefined && datos.calma !== null) props["Nivel de calma"] = { number: Number(datos.calma) };
      if (datos.energia !== undefined && datos.energia !== null) props["Nivel de energía"] = { number: Number(datos.energia) };
      if (String(datos.disparador || "").trim()) props["Disparador / Contexto"] = { rich_text: [{ text: { content: String(datos.disparador).trim() } }] };
      if (String(datos.reflexion || "").trim()) props["Reflexión / Nota"] = { rich_text: [{ text: { content: String(datos.reflexion).trim() } }] };
      if (accion === "crear_registro_emocional") {
        const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_GESTION_EMOCIONAL }, icon: { type: "emoji", emoji: "🧠" }, properties: props }, fetchFn);
        return { ok: true, id: res.id, accion };
      }
      if (!pid) throw new Error("Falta page_id.");
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "crear_afirmacion_relacion":
    case "actualizar_afirmacion_relacion": {
      const nombre = String(datos.nombre || "").trim();
      if (!nombre) throw new Error("Falta nombre.");
      const props = { Nombre: { title: [{ text: { content: nombre } }] }, Integrada: { checkbox: Boolean(datos.integrada) } };
      if (String(datos.categoria || "").trim()) props["Categoría"] = { select: { name: String(datos.categoria).trim() } };
      if (String(datos.contexto || "").trim()) props.Contexto = { select: { name: String(datos.contexto).trim() } };
      if (String(datos.nota || "").trim()) props.Nota = { rich_text: [{ text: { content: String(datos.nota).trim() } }] };
      if (accion === "crear_afirmacion_relacion") {
        const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_RELACIONES }, icon: { type: "emoji", emoji: "🛡️" }, properties: props }, fetchFn);
        return { ok: true, id: res.id, accion };
      }
      if (!pid) throw new Error("Falta page_id.");
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "crear_frase_relacion":
    case "actualizar_frase_relacion": {
      const frase = String(datos.frase || "").trim();
      if (!frase) throw new Error("Falta frase.");
      const props = { Frase: { title: [{ text: { content: frase } }] } };
      if (String(datos.autor || "").trim()) props.Autor = { rich_text: [{ text: { content: String(datos.autor).trim() } }] };
      if (accion === "crear_frase_relacion") {
        const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_FRASES }, properties: props }, fetchFn);
        return { ok: true, id: res.id, accion };
      }
      if (!pid) throw new Error("Falta page_id.");
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "guardar_cita_libro_ocio": {
      const texto = String(datos.texto || "").trim();
      if (!texto) throw new Error("Falta texto de la cita.");
      const titulo = String(datos.titulo || "").trim();
      const autor = String(datos.autor || "").trim();
      const tituloReal = titulo && titulo !== "Cita escaneada" ? titulo : "";
      const autorFrase = autor && tituloReal ? `${autor} — ${tituloReal}` : (autor || tituloReal);
      const fraseRes = await ejecutarAccionNotion(env, "crear_frase_relacion", { frase: texto, autor: autorFrase }, fetchFn);
      if (datos.agregar_pendiente && env.NOTION_DB_LIBROS && tituloReal) {
        const libros = await queryAllPages(env, env.NOTION_DB_LIBROS, { paginar: true }, fetchFn);
        const yaExiste = libros.some((lp) =>
          (lp.properties?.Title?.title || []).map((t) => t.plain_text).join("").trim().toLowerCase() === tituloReal.toLowerCase()
        );
        if (!yaExiste) {
          await ejecutarAccionNotion(env, "crear_libro_ocio", { titulo: tituloReal, autor, estado: "Quiero leer" }, fetchFn);
        }
      }
      return { ok: true, id: fraseRes.id, accion };
    }
    case "crear_desarrollo_personal":
    case "actualizar_desarrollo_personal": {
      const nombre = String(datos.nombre || "").trim();
      if (!nombre) throw new Error("Falta el nombre.");
      const datosEff = { ...datos };
      if (datosEff.crear_habito && env.NOTION_DB_HABITOS) {
        const habProps = buildHabitoProps({
          nombre: datosEff.nombre,
          modulo: "🔥 Hábito",
          estado: "Activo",
          categoria: datosEff.habito_categoria || "🧠 Mente & Foco",
          frecuencia_meta: datosEff.frecuencia_tecnica || "Diario",
          racha_progreso: 0,
          nota: `Vinculado desde Desarrollo Personal (${datosEff.pilar || ""})`.trim(),
        });
        const hRes = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_HABITOS }, icon: { type: "emoji", emoji: "🔥" }, properties: habProps }, fetchFn);
        if (hRes.id) datosEff.habito_vinculado_id = hRes.id;
      }
      const props = { Nombre: { title: [{ text: { content: nombre } }] } };
      if (datosEff.pilar) props.Pilar = { select: { name: datosEff.pilar } };
      if (datosEff.tipo) props.Tipo = { select: { name: datosEff.tipo } };
      if (datosEff.estado) props.Estado = { select: { name: datosEff.estado } };
      if (datosEff.fecha) props.Fecha = { date: { start: datosEff.fecha } };
      if (datosEff.frecuencia_tecnica !== undefined) props["Frecuencia / Técnica"] = { rich_text: datosEff.frecuencia_tecnica ? [{ text: { content: String(datosEff.frecuencia_tecnica) } }] : [] };
      if (datosEff.puntaje !== undefined && datosEff.puntaje !== null) props["Puntaje / Alineación"] = { number: Number(datosEff.puntaje) };
      if (datosEff.recurso_asociado !== undefined) props["Recurso asociado"] = { rich_text: datosEff.recurso_asociado ? [{ text: { content: String(datosEff.recurso_asociado) } }] : [] };
      if (datosEff.enlace) props.Enlace = { url: String(datosEff.enlace) };
      if (datosEff.nota !== undefined) props["Nota / Descripción"] = { rich_text: datosEff.nota ? [{ text: { content: String(datosEff.nota) } }] : [] };
      if ("habito_vinculado_id" in datosEff) {
        const hid = String(datosEff.habito_vinculado_id || "").trim();
        props["Hábito vinculado"] = { relation: hid ? [{ id: hid }] : [] };
      }
      if (accion === "crear_desarrollo_personal") {
        const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_DESARROLLO_PERSONAL }, icon: { type: "emoji", emoji: "🌱" }, properties: props }, fetchFn);
        return { ok: true, id: res.id, accion };
      }
      if (!pid) throw new Error("Falta page_id.");
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "crear_habito_disciplina": {
      const props = buildHabitoProps(datos);
      const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_HABITOS }, icon: { type: "emoji", emoji: "🔥" }, properties: props }, fetchFn);
      return { ok: true, id: res.id, accion };
    }
    case "actualizar_habito_disciplina": {
      if (!pid) throw new Error("Falta page_id.");
      const props = buildHabitoProps(datos);
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "crear_formacion_curso":
    case "actualizar_formacion_curso": {
      const tema = String(datos.tema || "").trim();
      if (!tema) throw new Error("Falta el tema.");
      const props = { Tema: { title: [{ text: { content: tema } }] }, Estado: { status: { name: datos.estado || "Sin empezar" } } };
      if (datos.plataforma) props.Plataforma = { select: { name: datos.plataforma } };
      if (Array.isArray(datos.tematica)) props.Tematica = { multi_select: datos.tematica.filter(Boolean).map((t) => ({ name: t })) };
      if (datos.inicio) props["Duración"] = { date: datos.fin ? { start: datos.inicio, end: datos.fin } : { start: datos.inicio } };
      if (datos.seccion_onenote !== undefined) props["Sección OneNote"] = { rich_text: datos.seccion_onenote ? [{ text: { content: String(datos.seccion_onenote) } }] : [] };
      if (accion === "crear_formacion_curso") {
        const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_FORMACIONES }, icon: { type: "emoji", emoji: "🎓" }, properties: props }, fetchFn);
        return { ok: true, id: res.id, accion };
      }
      if (!pid) throw new Error("Falta page_id.");
      await notionFetch(env, `/pages/${pid}`, "PATCH", { properties: props }, fetchFn);
      return { ok: true, id: pid, accion };
    }
    case "guardar_foco_diario": {
      const { fecha, props } = buildFocoProps(datos);
      let targetId = pid;
      if (!targetId && env.NOTION_DB_FOCO_DIARIO) {
        const focos = await queryAllPages(env, env.NOTION_DB_FOCO_DIARIO, { filter: { property: "Fecha", date: { equals: fecha } }, paginar: false }, fetchFn);
        targetId = focos[0]?.id || "";
      }
      if (targetId) {
        await notionFetch(env, `/pages/${targetId}`, "PATCH", { properties: props }, fetchFn);
        return { ok: true, id: targetId, accion };
      }
      const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_FOCO_DIARIO }, properties: props }, fetchFn);
      return { ok: true, id: res.id, accion };
    }
    case "crear_time_block": {
      const props = await buildTimeBlockProps(env, datos, fetchFn);
      const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_TIME_BLOCKS }, icon: { type: "emoji", emoji: "⏱️" }, properties: props }, fetchFn);
      return { ok: true, id: res.id, accion };
    }
    case "actualizar_time_block": {
      let targetId = pid;
      if (!targetId || targetId.startsWith("tb-loc-")) {
        const fecha = String(datos.fecha || "").trim();
        const titulo = String(datos.titulo || "").trim();
        const oid = String(datos.origen_id || "").trim();
        const blocks = await queryAllPages(env, env.NOTION_DB_TIME_BLOCKS, { filter: fecha ? { property: "Fecha", date: { equals: fecha } } : undefined }, fetchFn);
        const match = blocks.find((p) => {
          const pr = p.properties || {};
          const pOid = (pr["Origen ID"]?.rich_text || []).map((t) => t.plain_text).join("").trim();
          const pTit = (pr["Título"]?.title || []).map((t) => t.plain_text).join("").trim();
          return (oid && pOid === oid) || (titulo && pTit === titulo);
        });
        targetId = match?.id || "";
      }
      const props = await buildTimeBlockProps(env, datos, fetchFn);
      if (!targetId) {
        const res = await notionFetch(env, "/pages", "POST", { parent: { database_id: env.NOTION_DB_TIME_BLOCKS }, icon: { type: "emoji", emoji: "⏱️" }, properties: props }, fetchFn);
        targetId = res.id;
      } else {
        await notionFetch(env, `/pages/${targetId}`, "PATCH", { properties: props }, fetchFn);
      }
      if (datos.sync_origen) {
        const origen = String(datos.origen || "").trim();
        const { targetId: origTargetId, metaNum } = await resolverTargetTimeBlock(env, origen, datos.origen_id, datos.fecha || "", datos.foco_page_id || "", fetchFn);
        if (origTargetId) {
          if (["Diario", "Varios", "Agenda"].includes(origen)) {
            const est = datos.completado ? "Hecha" : (String(datos.estado_destino || datos.estado_anterior || "Sin empezar").trim() || "Sin empezar");
            await notionFetch(env, `/pages/${origTargetId}`, "PATCH", { properties: { Estado: { status: { name: est } } } }, fetchFn);
          } else if (origen === "Meta" && [1, 2, 3].includes(metaNum)) {
            await notionFetch(env, `/pages/${origTargetId}`, "PATCH", { properties: { [`Hecha ${metaNum}`]: { checkbox: Boolean(datos.completado) } } }, fetchFn);
          }
        }
      }
      return { ok: true, id: targetId, accion };
    }
    case "completar_microtarea_2min": {
      const origen = String(datos.origen || "").trim();
      const fecha = String(datos.fecha || "").trim() || hoyArgentinaIso();
      const { targetId, metaNum } = await resolverTargetTimeBlock(env, origen, datos.origen_id, fecha, datos.foco_page_id || "", fetchFn);
      if (!targetId) throw new Error(`No se encontró ID válido para '${origen}'.`);
      const page = await notionFetch(env, `/pages/${targetId}`, "GET", null, fetchFn);
      const pr = page.properties || {};
      let yaCompletada = false;
      if (["Diario", "Varios", "Agenda"].includes(origen)) {
        const est = pr.Estado?.status?.name || pr.Estado?.select?.name || "";
        yaCompletada = String(est).toLowerCase().includes("hech");
        if (!yaCompletada) {
          const propPatch = pr.Estado?.type === "select" ? { select: { name: "Hecha" } } : { status: { name: "Hecha" } };
          await notionFetch(env, `/pages/${targetId}`, "PATCH", { properties: { Estado: propPatch } }, fetchFn);
        }
      } else if (origen === "Meta" && [1, 2, 3].includes(metaNum)) {
        yaCompletada = Boolean(pr[`Hecha ${metaNum}`]?.checkbox);
        if (!yaCompletada) {
          await notionFetch(env, `/pages/${targetId}`, "PATCH", { properties: { [`Hecha ${metaNum}`]: { checkbox: true } } }, fetchFn);
        }
      }
      if (env.NOTION_DB_FOCO_DIARIO) {
        let fId = esUuidNotion(datos.foco_page_id) ? datos.foco_page_id : "";
        let actual = 0;
        if (!fId) {
          const focos = await queryAllPages(env, env.NOTION_DB_FOCO_DIARIO, { filter: { property: "Fecha", date: { equals: fecha.slice(0, 10) } }, paginar: false }, fetchFn);
          if (focos[0]) {
            fId = focos[0].id;
            actual = Number(focos[0].properties?.["⚡ Microtareas 2 min"]?.number || 0);
          }
        } else {
          const fPg = await notionFetch(env, `/pages/${fId}`, "GET", null, fetchFn).catch(() => null);
          if (fPg) actual = Number(fPg.properties?.["⚡ Microtareas 2 min"]?.number || 0);
        }
        const inc = yaCompletada ? 0 : 1;
        const nuevoTotal = Math.max(actual + inc, parseInt(datos.microtareas_2min || 0, 10) || 0);
        if (fId) {
          await notionFetch(env, `/pages/${fId}`, "PATCH", { properties: { "⚡ Microtareas 2 min": { number: nuevoTotal } } }, fetchFn);
        } else {
          await notionFetch(env, "/pages", "POST", {
            parent: { database_id: env.NOTION_DB_FOCO_DIARIO },
            properties: {
              "Intención": { title: [{ text: { content: "Microtareas 2 min" } }] },
              Fecha: { date: { start: fecha.slice(0, 10) } },
              "⚡ Microtareas 2 min": { number: nuevoTotal },
            },
          }, fetchFn);
        }
      }
      return { ok: true, id: targetId, accion };
    }
    default:
      throw new Error(`Acción desconocida: '${accion}'.`);
  }
}
