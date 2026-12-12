// ============================================================
// TIME BLOCKING DIARIO (00:00 - 23:45-00:00 · 15 MIN SLOTS)
// ============================================================
const TB_SLOT_PX = 22;
const TB_LOCAL_KEY = "asistente_sabry:tb_local_v1";
const TB_SYNC_BACKUP_KEY = "asistente_sabry:tb_sync_backup_v1";
const TB_2MIN_KEY = "asistente_sabry:tb_2min_v1";
const FOCO_STORAGE_KEY = "asistente_sabry:foco_diario_v1";
const FOCO_TOKEN_KEY = "asistente_sabry:github_pat";
const FOCO_GITHUB_OWNER = "sabrinas01";
const FOCO_GITHUB_REPO = "Flow_Auditor";
let _tbOffsetDias = 0;
let _tbFiltroTray = "Todos";
let _tbCardSeleccionada = null;
let _tbPendienteSolapamiento = null;
let _tbPendienteSync = null;
let _tbBloquesLocales = [];
let _tbSyncBackup = [];
let _tbTimerActivo = null;
let _tbTimerInterval = null;
let _tbCardsUltimas = [];
let _tbModalCardUid = "";
let _tbSync2MinInProgress = false;

function _leerFocoDiario() {
    const hoy = _tbFechaOffsetISO(0);
    const remotoHoy = (inicioFocoHistorial || []).find((registro) => registro.fecha === hoy);
    try {
        const raw = localStorage.getItem(FOCO_STORAGE_KEY);
        const local = raw ? JSON.parse(raw) : null;
        if (local && local.fecha === hoy && (local.dirty || !remotoHoy)) {
            return {
                ...local,
                prioridades: Array.isArray(local.prioridades) ? local.prioridades : [],
            };
        }
    } catch (_e) {}

    if (remotoHoy) {
        return {
            ...remotoHoy,
            fecha: hoy,
            page_id: remotoHoy.id || "",
            microtareas_2min: Number(remotoHoy.microtareas_2min) || 0,
            dirty: false,
            prioridades: Array.isArray(remotoHoy.prioridades) ? remotoHoy.prioridades : [],
        };
    }

    return { fecha: hoy, intencion: "", microtareas_2min: 0, prioridades: [] };
}

function _guardarFocoStorage(data) {
    try {
        localStorage.setItem(FOCO_STORAGE_KEY, JSON.stringify(data));
    } catch (_e) {}
    if (window.SomaticShell && typeof window.SomaticShell.sincronizarEstadoNotion === "function") {
        window.SomaticShell.sincronizarEstadoNotion();
    }
}

function mostrarSpinnerFoco(estado, titulo, subtitulo) {
    const modal = document.getElementById("modal-spinner-notion");
    modal.classList.remove("hidden");
    modal.classList.add("flex");
    document.getElementById("spinner-icono-carga").classList.toggle("hidden", estado !== "cargando");
    document.getElementById("spinner-icono-ok").classList.toggle("hidden", estado !== "ok");
    document.getElementById("spinner-icono-error").classList.toggle("hidden", estado !== "error");
    document.getElementById("spinner-btn-cerrar").classList.toggle("hidden", estado === "cargando");
    document.getElementById("spinner-titulo").textContent = titulo;
    document.getElementById("spinner-subtitulo").textContent = subtitulo;
}

function cerrarSpinnerFoco() {
    const modal = document.getElementById("modal-spinner-notion");
    modal.classList.add("hidden");
    modal.classList.remove("flex");
}

function _cargarSyncBackupTB() {
    try {
        const raw = JSON.parse(localStorage.getItem(TB_SYNC_BACKUP_KEY) || "[]");
        _tbSyncBackup = Array.isArray(raw) ? raw : [];
    } catch (_e) {
        _tbSyncBackup = [];
    }
}

function _guardarSyncBackupTB() {
    try {
        localStorage.setItem(TB_SYNC_BACKUP_KEY, JSON.stringify(_tbSyncBackup.slice(-50)));
    } catch (_e) {}
    if (window.SomaticShell && typeof window.SomaticShell.sincronizarEstadoNotion === "function") {
        window.SomaticShell.sincronizarEstadoNotion();
    }
}

function _tbFechaOffsetISO(offset) {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function _cargarBloquesLocalTB() {
    const base = Array.isArray(inicioTimeBlocks) ? [...inicioTimeBlocks] : [];
    let resultado = base;
    try {
        const raw = JSON.parse(localStorage.getItem(TB_LOCAL_KEY) || "null");
        if (raw && Array.isArray(raw.items)) {
            if (typeof reconciliarBloquesLocales === "function") {
                const rec = reconciliarBloquesLocales(base, raw.items);
                resultado = rec.bloques;
                if (rec.itemsRestantes.length !== raw.items.length) {
                    localStorage.setItem(TB_LOCAL_KEY, JSON.stringify({ items: rec.itemsRestantes.slice(-150) }));
                }
            } else {
                const porId = new Map(base.map((b) => [b.id, b]));
                raw.items.forEach((it) => { if (it._eliminado) porId.delete(it.id); else porId.set(it.id, it); });
                resultado = [...porId.values()];
            }
        }
    } catch (_e) {}
    _tbBloquesLocales = resultado;
    _cargarSyncBackupTB();
    if (_tbSyncBackup.length > 0 && base.length > 0) {
        const antes = _tbSyncBackup.length;
        _tbSyncBackup = _tbSyncBackup.filter((bk) => {
            const p = bk.payload || {};
            const remoto = base.find((r) =>
                (bk.blockId && r.id === bk.blockId) ||
                (p.origen_id && r.origen_id === p.origen_id && (!p.fecha || r.fecha === p.fecha)) ||
                (p.titulo && r.titulo === p.titulo && (!p.fecha || r.fecha === p.fecha))
            );
            if (!remoto) return true;
            if (typeof p.completado === "boolean" && Boolean(remoto.completado) === p.completado) {
                return false;
            }
            return true;
        });
        if (_tbSyncBackup.length !== antes) {
            _guardarSyncBackupTB();
        }
    }
}

function _guardarCacheLocalTB(item, eliminado = false) {
    try {
        const raw = JSON.parse(localStorage.getItem(TB_LOCAL_KEY) || '{"items":[]}');
        const items = Array.isArray(raw.items) ? raw.items.filter((x) => x.id !== item.id) : [];
        items.push(eliminado ? { id: item.id, _eliminado: true } : item);
        localStorage.setItem(TB_LOCAL_KEY, JSON.stringify({ items: items.slice(-150) }));
    } catch (_e) {}
}

async function _enviarAccionBackgroundTB(accion, payload, msgOk) {
    let token = "";
    try {
        token = (window.AsistenteAuth && window.AsistenteConfig?.obtenerConfigEntorno()?.apiBase)
            ? (window.AsistenteRT?.sesionVigente()?.sessionToken || "")
            : (localStorage.getItem(FOCO_TOKEN_KEY) || "");
    } catch (_e) {}
    if (!token) {
        if (window.SomaticShell && typeof window.SomaticShell.abrirToken === "function") {
            window.SomaticShell.abrirToken();
        } else if (typeof mostrarToast === "function") {
            mostrarToast("Guardado local — configurá tu token para sincronizar con Notion.", "warning");
        }
        return null;
    }
    try {
        const { url, options } = construirSolicitudNotionWrite(FOCO_GITHUB_OWNER, FOCO_GITHUB_REPO, accion, payload, token);
        const resp = await fetch(url, options);
        if (resp.status === 204) {
            if (typeof mostrarToast === "function" && msgOk) mostrarToast(msgOk, "success");
            return true;
        }
        if (typeof mostrarToast === "function") mostrarToast(`Error al sincronizar (${resp.status}). Guardado en local.`, "error");
    } catch (_e) {
        if (typeof mostrarToast === "function") mostrarToast("Sin conexión — cambio guardado en local.", "warning");
    }
    return false;
}

function _obtenerFocoParaFechaTB(fechaSel, hoyIso) {
    if (fechaSel === hoyIso) {
        const loc = _leerFocoDiario();
        if (loc && loc.intencion) return loc;
    }
    return (inicioFocoHistorial || []).find((r) => r.fecha === fechaSel) || null;
}

function cambiarDiaTimeBlock(offset) {
    _tbOffsetDias = offset === 1 ? 1 : 0;
    _tbCardSeleccionada = null;
    [[0, "tb-btn-hoy"], [1, "tb-btn-manana"]].forEach(([val, id]) => {
        const btn = document.getElementById(id);
        if (!btn) return;
        btn.setAttribute("aria-pressed", String(val === _tbOffsetDias));
        btn.className = val === _tbOffsetDias
            ? "px-3 py-1.5 rounded-lg text-xs font-bold bg-[#ff5f52] text-[#08080a] transition-all"
            : "px-3 py-1.5 rounded-lg text-xs font-bold text-[#a1a1aa] hover:text-white transition-all";
    });
    renderizarTimeBlocking();
}

function filtrarBandejaTB(cat) {
    _tbFiltroTray = cat;
    renderizarTimeBlocking();
}

function seleccionarCardTB(uid) {
    _tbCardSeleccionada = _tbCardSeleccionada === uid ? null : uid;
    renderizarTimeBlocking();
}

function toggleVistaGrillaTB() {
    const widget = document.getElementById("widget-time-blocking");
    const boton = document.getElementById("tb-mobile-grid-toggle");
    if (!widget || !boton) return;
    const mostrarGrilla = widget.classList.toggle("tb-show-grid");
    boton.setAttribute("aria-expanded", String(mostrarGrilla));
    boton.textContent = mostrarGrilla ? "Volver a bloques" : "Ver grilla horaria";
}

function cambiarVistaMovilTB(vista) {
    const widget = document.getElementById("widget-time-blocking");
    const vistas = ["pendientes", "2min", "grilla"];
    if (!vistas.includes(vista)) {
        console.error(`Vista móvil de Time Blocking inválida: ${vista}`);
        return;
    }
    if (!widget) return;
    widget.dataset.mobileView = vista;
    const tabs = [
        ["pendientes", "tb-mobile-tab-pendientes"],
        ["2min", "tb-mobile-tab-2min"],
        ["grilla", "tb-mobile-tab-grilla"],
    ];
    tabs.forEach(([key, id]) => {
        const tab = document.getElementById(id);
        if (!tab) return;
        const selected = key === vista;
        tab.setAttribute("aria-selected", String(selected));
        tab.tabIndex = selected ? 0 : -1;
        tab.className = selected
            ? "min-h-[44px] rounded-lg px-2 text-[11px] font-bold bg-[#ff5f52] text-[#410002]"
            : "min-h-[44px] rounded-lg px-2 text-[11px] font-bold text-[#a1a1aa]";
    });
}

function manejarTeclasVistaMovilTB(event) {
    const vistas = ["pendientes", "2min", "grilla"];
    const teclas = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    const widget = document.getElementById("widget-time-blocking");
    if (!widget || (!teclas[event.key] && event.key !== "Home" && event.key !== "End")) return;
    event.preventDefault();
    const actual = vistas.indexOf(widget.dataset.mobileView);
    const siguiente = event.key === "Home"
        ? 0
        : (event.key === "End"
            ? vistas.length - 1
            : (actual + teclas[event.key] + vistas.length) % vistas.length);
    cambiarVistaMovilTB(vistas[siguiente]);
    document.getElementById(`tb-mobile-tab-${vistas[siguiente]}`).focus();
}

function _colorOrigenTB(origen) {
    if (origen === "Diario") return { bg: "bg-[#ff5f52]/15 border-[#ff5f52]/50", pill: "bg-[#ff5f52]/20 text-[#ffb4aa]" };
    if (origen === "Varios") return { bg: "bg-[#ffb961]/15 border-[#ffb961]/50", pill: "bg-[#ffb961]/20 text-[#ffb961]" };
    if (origen === "Agenda") return { bg: "bg-[#ff5f52]/15 border-[#ff5f52]/50", pill: "bg-[#ff5f52]/20 text-[#ffb4aa]" };
    if (origen === "Meta") return { bg: "bg-[#83da85]/15 border-[#83da85]/50", pill: "bg-[#83da85]/20 text-[#83da85]" };
    return { bg: "bg-[#18181d] border-white/[0.1]", pill: "bg-white/[0.08] text-[#a1a1aa]" };
}

function _confirmarOEjecutarConSolapamiento(bloquesDia, candidato, excluirId, onConfirm) {
    const solapados = detectarSolapamiento(bloquesDia, candidato, excluirId);
    if (solapados.length === 0) {
        onConfirm();
        return;
    }
    _tbPendienteSolapamiento = onConfirm;
    const nombres = solapados.map((s) => `"${s.titulo}" (${formatearHoraMin(s.inicio_min)} - ${formatearHoraMin(s.fin_min)})`).join(", ");
    document.getElementById("tb-solapamiento-msg").textContent = `Este horario (${formatearHoraMin(candidato.inicio_min)} - ${formatearHoraMin(candidato.fin_min)}) se superpone con ${nombres}. ¿Querés permitir el solapamiento?`;
    const m = document.getElementById("modal-tb-solapamiento");
    m.classList.remove("hidden"); m.classList.add("flex");
}

function resolverSolapamientoTB(confirmar) {
    const m = document.getElementById("modal-tb-solapamiento");
    m.classList.add("hidden"); m.classList.remove("flex");
    const cb = _tbPendienteSolapamiento;
    _tbPendienteSolapamiento = null;
    if (confirmar && typeof cb === "function") cb();
    else renderizarTimeBlocking();
}

function _colocarCardEnSlot(card, inicioMin, duracionMin = DURACION_DEFAULT_MIN) {
    const hoyIso = _tbFechaOffsetISO(0);
    const fechaSel = _tbFechaOffsetISO(_tbOffsetDias);
    const ini = redondearSlot15(inicioMin, false);
    const fin = Math.min(1440, ini + Math.max(15, Number(duracionMin) || DURACION_DEFAULT_MIN));
    const bloquesDia = _obtenerBloquesCombinadosDia(fechaSel, hoyIso);

    _confirmarOEjecutarConSolapamiento(bloquesDia, { inicio_min: ini, fin_min: fin }, "", () => {
        const focoDia = _obtenerFocoParaFechaTB(fechaSel, hoyIso);
        const res = construirPayloadTimeBlock({
            titulo: card.titulo,
            fecha: fechaSel,
            inicio_min: ini,
            fin_min: fin,
            origen: card.origen,
            origen_id: card.origen_id,
            completado: Boolean(card.completado),
            foco_page_id: card.origen === "Meta" && focoDia && focoDia.id ? focoDia.id : "",
            estado_anterior: card.estado || "",
        });
        if (!res.ok) return;
        const localId = `tb-loc-${Date.now()}`;
        const nuevo = { id: localId, ...res.payload };
        _tbBloquesLocales.push(nuevo);
        _guardarCacheLocalTB(nuevo);
        _tbCardSeleccionada = null;
        renderizarTimeBlocking();
        _enviarAccionBackgroundTB("crear_time_block", res.payload, `Bloque "${card.titulo}" guardado en Notion`);
    });
}

function _moverORedimensionarBloqueTB(bloque, nuevoIni, nuevoFin) {
    const hoyIso = _tbFechaOffsetISO(0);
    const fechaSel = _tbFechaOffsetISO(_tbOffsetDias);
    const ini = redondearSlot15(nuevoIni, false);
    const fin = Math.max(ini + 15, redondearSlot15(nuevoFin, true));
    if (ini === Number(bloque.inicio_min) && fin === Number(bloque.fin_min)) return;

    const bloquesDia = _obtenerBloquesCombinadosDia(fechaSel, hoyIso);
    _confirmarOEjecutarConSolapamiento(bloquesDia, { inicio_min: ini, fin_min: fin }, bloque.id, () => {
        if (bloque.esEventoAgenda && bloque.eventoRaw) {
            const ev = bloque.eventoRaw;
            ev.inicio = `${fechaSel}T${formatearHoraMin(ini)}:00-03:00`;
            ev.fin = `${fechaSel}T${fin === 1440 ? "23:59" : formatearHoraMin(fin)}:00-03:00`;
            renderizarTimeBlocking();
            _enviarAccionBackgroundTB("actualizar_evento", {
                page_id: ev.id,
                nombre: ev.nombre,
                fecha_inicio: ev.inicio,
                fecha_fin: ev.fin,
                estado: ev.estado || "Sin empezar",
            }, `Horario de "${ev.nombre}" actualizado en Agenda Notion`);
        } else {
            bloque.inicio_min = ini;
            bloque.fin_min = fin;
            _guardarCacheLocalTB(bloque);
            renderizarTimeBlocking();
            if (!String(bloque.id).startsWith("tb-loc-")) {
                _enviarAccionBackgroundTB("actualizar_time_block", { page_id: bloque.id, ...bloque }, "Bloque actualizado en Notion");
            }
        }
    });
}

function quitarBloqueTB(id) {
    const hoyIso = _tbFechaOffsetISO(0);
    const fechaSel = _tbFechaOffsetISO(_tbOffsetDias);
    const bloquesDia = _obtenerBloquesCombinadosDia(fechaSel, hoyIso);
    const b = bloquesDia.find((x) => x.id === id);
    if (!b) return;
    if (b.esEventoAgenda) {
        if (typeof mostrarToast === "function") mostrarToast("Los eventos con hora fija de Agenda se mueven en horario o se editan desde Agenda personal.", "warning");
        return;
    }
    _tbBloquesLocales = _tbBloquesLocales.filter((x) => x.id !== id);
    _guardarCacheLocalTB(b, true);
    renderizarTimeBlocking();
    if (!String(id).startsWith("tb-loc-")) {
        _enviarAccionBackgroundTB("archivar_pagina", { page_id: id }, "Bloque quitado de la grilla y devuelto a la bandeja");
    }
}

function cerrarModalConfirmSyncTB() {
    const m = document.getElementById("modal-tb-confirm-sync");
    if (m) {
        m.classList.add("hidden");
        m.classList.remove("flex");
    }
    _tbPendienteSync = null;
}

function completarBloqueTB(id) {
    const hoyIso = _tbFechaOffsetISO(0);
    const fechaSel = _tbFechaOffsetISO(_tbOffsetDias);
    const b = _obtenerBloquesCombinadosDia(fechaSel, hoyIso).find((x) => x.id === id);
    if (!b) return;

    const trans = resolverTransicionCompletado(b);
    if (!trans.vinculado) {
        _aplicarYSincronizarCompletadoTB(b, trans, fechaSel, hoyIso);
        return;
    }

    _tbPendienteSync = { blockId: b.id, fechaSel, hoyIso, trans };
    document.getElementById("tb-confirm-sync-title").textContent = trans.esReversion
        ? "Restaurar estado anterior"
        : "Confirmar completado vinculado";
    document.getElementById("tb-confirm-sync-badge").textContent = `${trans.bdIcono} ${trans.bdLabel}`;
    document.getElementById("tb-confirm-sync-horario").textContent = `${formatearHoraMin(b.inicio_min)} - ${formatearHoraMin(b.fin_min)}`;
    document.getElementById("tb-confirm-sync-nombre").textContent = b.titulo || "Bloque";
    document.getElementById("tb-confirm-sync-prev").textContent = trans.estadoAnterior;
    const nextEl = document.getElementById("tb-confirm-sync-next");
    nextEl.textContent = trans.estadoDestino;
    nextEl.className = trans.esReversion
        ? "px-2 py-0.5 rounded-md bg-[#ffb961]/20 text-[#ffb961]"
        : "px-2 py-0.5 rounded-md bg-[#53a759]/25 text-[#83da85]";

    const m = document.getElementById("modal-tb-confirm-sync");
    m.classList.remove("hidden");
    m.classList.add("flex");
}

function ejecutarConfirmSyncTB() {
    const pend = _tbPendienteSync;
    cerrarModalConfirmSyncTB();
    if (!pend) return;
    const b = _obtenerBloquesCombinadosDia(pend.fechaSel, pend.hoyIso).find((x) => x.id === pend.blockId);
    if (!b) return;
    _aplicarYSincronizarCompletadoTB(b, pend.trans, pend.fechaSel, pend.hoyIso);
}

async function _aplicarYSincronizarCompletadoTB(b, trans, fechaSel, hoyIso) {
    b.completado = Boolean(trans.nuevoCompletado);
    if (!trans.esReversion && trans.estadoAnterior) {
        b.estado_anterior = trans.estadoAnterior;
    }
    if (trans.vinculado) {
        b.estado_origen_actual = trans.estadoDestino;
    }

    if (b.esEventoAgenda && b.eventoRaw) {
        b.eventoRaw.estado = trans.estadoDestino;
        renderizarTimeBlocking();
        const payloadEv = {
            page_id: b.eventoRaw.id,
            nombre: b.eventoRaw.nombre,
            fecha_inicio: b.eventoRaw.inicio,
            fecha_fin: b.eventoRaw.fin,
            estado: trans.estadoDestino,
        };
        const okEv = await _enviarAccionBackgroundTB("actualizar_evento", payloadEv, `Evento "${b.titulo}" → ${trans.estadoDestino}`);
        if (okEv !== true) {
            _tbSyncBackup = upsertRespaldoSyncTB(_tbSyncBackup, {
                blockId: b.id,
                titulo: b.titulo,
                accion: "actualizar_evento",
                payload: payloadEv,
                msgOk: `Evento "${b.titulo}" → ${trans.estadoDestino}`,
                error: okEv === null ? "Sin token" : "Error al sincronizar",
            });
            _guardarSyncBackupTB();
            renderizarTimeBlocking();
        } else {
            _tbSyncBackup = removerRespaldoSyncTB(_tbSyncBackup, b.id);
            _guardarSyncBackupTB();
            renderizarTimeBlocking();
        }
        return;
    }

    if (b.origen === "Meta" && b.origen_id && b.origen_id.startsWith("meta:") && fechaSel === hoyIso) {
        const idx = Number(b.origen_id.split(":")[2]);
        const f = _leerFocoDiario();
        if (f.prioridades[idx]) {
            f.prioridades[idx].hecha = b.completado;
            f.dirty = true;
            _guardarFocoStorage(f);
        }
    }

    _guardarCacheLocalTB(b);
    renderizarTimeBlocking();

    const focoDia = _obtenerFocoParaFechaTB(fechaSel, hoyIso);
    const payloadRes = construirPayloadTimeBlock({
        pageId: b.id,
        titulo: b.titulo,
        fecha: b.fecha || fechaSel,
        inicio_min: b.inicio_min,
        fin_min: b.fin_min,
        origen: b.origen,
        origen_id: b.origen_id,
        completado: b.completado,
        nota: b.nota,
        estado_anterior: b.estado_anterior || trans.estadoAnterior || "",
        sync_origen: trans.vinculado,
        estado_destino: trans.estadoDestino,
        foco_page_id: b.origen === "Meta" && focoDia && focoDia.id ? focoDia.id : "",
    });
    if (!payloadRes.ok) return;

    const msgOk = trans.vinculado
        ? `"${b.titulo}" → ${trans.estadoDestino} en Notion`
        : (b.completado ? "Bloque completado en Notion" : "Bloque reabierto");
    const ok = await _enviarAccionBackgroundTB("actualizar_time_block", payloadRes.payload, msgOk);
    if (trans.vinculado && ok !== true) {
        _tbSyncBackup = upsertRespaldoSyncTB(_tbSyncBackup, {
            blockId: b.id,
            titulo: b.titulo,
            accion: "actualizar_time_block",
            payload: payloadRes.payload,
            msgOk,
            error: ok === null ? "Sin token" : "Error de red / Notion",
        });
        _guardarSyncBackupTB();
        renderizarTimeBlocking();
    } else {
        _tbSyncBackup = removerRespaldoSyncTB(_tbSyncBackup, b.id);
        _guardarSyncBackupTB();
        renderizarTimeBlocking();
    }
}

async function reintentarSyncBackupTB(targetBlockId = "") {
    const pendientes = targetBlockId
        ? _tbSyncBackup.filter((x) => x.blockId === targetBlockId)
        : [..._tbSyncBackup];
    if (pendientes.length === 0) return;

    let exitos = 0;
    for (const item of pendientes) {
        const ok = await _enviarAccionBackgroundTB(item.accion, item.payload, item.msgOk || "Sincronización completada en Notion");
        if (ok === true) {
            _tbSyncBackup = removerRespaldoSyncTB(_tbSyncBackup, item.blockId);
            exitos += 1;
        } else {
            _tbSyncBackup = upsertRespaldoSyncTB(_tbSyncBackup, { ...item, error: ok === null ? "Sin token" : "Reintento fallido" });
            if (item.accion === "completar_microtarea_2min") break;
        }
    }
    _guardarSyncBackupTB();
    renderizarTimeBlocking();
    if (exitos > 0 && typeof mostrarToast === "function") {
        mostrarToast(`✅ ${exitos} sincronización(es) completada(s) en Notion`, "success");
    }
}

function _poblarSelectHorasManualTB(iniSel, finSel) {
    const sIni = document.getElementById("tb-manual-inicio");
    const sFin = document.getElementById("tb-manual-fin");
    let optsIni = "";
    let optsFin = "";
    for (let m = 0; m <= 1425; m += 15) {
        optsIni += `<option value="${m}">${formatearHoraMin(m)}</option>`;
    }
    for (let m = 15; m <= 1440; m += 15) {
        optsFin += `<option value="${m}">${m === 1440 ? "00:00 (fin)" : formatearHoraMin(m)}</option>`;
    }
    sIni.innerHTML = optsIni;
    sFin.innerHTML = optsFin;
    sIni.value = String(iniSel);
    sFin.value = String(finSel);
}

function abrirModalBloqueManual(inicioMin, cardUid = "") {
    const ini = redondearSlot15(inicioMin, false);
    const fin = Math.min(1440, ini + 30);
    const card = cardUid ? _tbCardsUltimas.find((c) => c.uid === cardUid) : null;
    if (cardUid && !card) {
        if (typeof mostrarToast === "function") mostrarToast("Esta tarea ya no está disponible en la bandeja.", "warning");
        return;
    }
    _tbModalCardUid = card ? card.uid : "";
    const titulo = document.getElementById("tb-manual-titulo");
    titulo.value = card ? card.titulo : "";
    titulo.readOnly = Boolean(card);
    titulo.placeholder = card ? "" : "Ej. Descanso, Almuerzo, Actividad no planeada...";
    document.getElementById("tb-manual-heading").textContent = card ? "Asignar pendiente a horario" : "Nuevo bloque manual";
    document.getElementById("tb-manual-title-label").textContent = card ? "Tarea" : "Actividad *";
    document.getElementById("tb-manual-submit").textContent = card ? "Asignar horario" : "Agregar bloque";
    document.getElementById("tb-manual-error").classList.add("hidden");
    document.getElementById("tb-manual-presets").classList.toggle("hidden", Boolean(card));
    _poblarSelectHorasManualTB(ini, fin);
    document.getElementById("tb-manual-presets").innerHTML = BLOQUES_MANUALES_PRESETS.map((p) =>
        `<button type="button" onclick="aplicarPresetManualTB('${escapeHtml(p.label)}', ${p.duracion})" class="px-2.5 py-1.5 rounded-lg bg-[#18181d] hover:bg-[#232326] border border-white/[0.1] text-xs font-semibold text-white transition-all">${escapeHtml(p.label)}</button>`
    ).join("");
    const m = document.getElementById("modal-tb-manual");
    m.classList.remove("hidden"); m.classList.add("flex");
    if (!card) setTimeout(() => titulo.focus(), 40);
}

function abrirModalAsignarCardTB(uid) {
    const inicioDefault = _tbOffsetDias === 0
        ? redondearSlot15(new Date().getHours() * 60 + new Date().getMinutes(), false)
        : 9 * 60;
    abrirModalBloqueManual(inicioDefault, uid);
}

function aplicarPresetManualTB(label, duracion) {
    document.getElementById("tb-manual-titulo").value = label;
    const ini = Number(document.getElementById("tb-manual-inicio").value) || 0;
    const fin = Math.min(1440, ini + duracion);
    document.getElementById("tb-manual-fin").value = String(Math.max(ini + 15, fin));
}

function cerrarModalTBManual() {
    const m = document.getElementById("modal-tb-manual");
    m.classList.add("hidden"); m.classList.remove("flex");
    _tbModalCardUid = "";
    document.getElementById("tb-manual-titulo").readOnly = false;
    document.getElementById("tb-manual-titulo").placeholder = "Ej. Descanso, Almuerzo, Actividad no planeada...";
    document.getElementById("tb-manual-heading").textContent = "Nuevo bloque manual";
    document.getElementById("tb-manual-title-label").textContent = "Actividad *";
    document.getElementById("tb-manual-submit").textContent = "Agregar bloque";
    document.getElementById("tb-manual-presets").classList.remove("hidden");
    document.getElementById("tb-manual-error").classList.add("hidden");
}

function guardarBloqueManualTB(event) {
    event.preventDefault();
    const titulo = document.getElementById("tb-manual-titulo").value.trim();
    const ini = Number(document.getElementById("tb-manual-inicio").value);
    const fin = Math.max(ini + 15, Number(document.getElementById("tb-manual-fin").value));
    const cardUid = _tbModalCardUid;
    const card = cardUid ? _tbCardsUltimas.find((c) => c.uid === cardUid) : null;
    if (cardUid && !card) {
        const error = document.getElementById("tb-manual-error");
        error.textContent = "La tarea cambió mientras el formulario estaba abierto. Cerrá este formulario y volvé a elegirla.";
        error.classList.remove("hidden");
        return false;
    }
    if (card) {
        cerrarModalTBManual();
        _colocarCardEnSlot(card, ini, fin - ini);
        return false;
    }
    const hoyIso = _tbFechaOffsetISO(0);
    const fechaSel = _tbFechaOffsetISO(_tbOffsetDias);
    const bloquesDia = _obtenerBloquesCombinadosDia(fechaSel, hoyIso);
    cerrarModalTBManual();

    _confirmarOEjecutarConSolapamiento(bloquesDia, { inicio_min: ini, fin_min: fin }, "", () => {
        const res = construirPayloadTimeBlock({ titulo, fecha: fechaSel, inicio_min: ini, fin_min: fin, origen: "Manual" });
        if (!res.ok) return;
        const nuevo = { id: `tb-loc-${Date.now()}`, ...res.payload };
        _tbBloquesLocales.push(nuevo);
        _guardarCacheLocalTB(nuevo);
        renderizarTimeBlocking();
        _enviarAccionBackgroundTB("crear_time_block", res.payload, `Bloque "${titulo}" guardado en Notion`);
    });
    return false;
}

function _obtenerBloquesCombinadosDia(fechaSel, hoyIso) {
    const manualesYCards = _tbBloquesLocales.filter((b) => b.fecha === fechaSel);
    const focoDia = _obtenerFocoParaFechaTB(fechaSel, hoyIso);
    const { eventosPrecolocados } = construirBandejaCards(inicioTrayData, focoDia, manualesYCards, fechaSel, hoyIso);
    return [...manualesYCards, ...eventosPrecolocados];
}

function _iniciarResizeTB(e, bloqueId, borde) {
    e.stopPropagation();
    e.preventDefault();
    const hoyIso = _tbFechaOffsetISO(0);
    const fechaSel = _tbFechaOffsetISO(_tbOffsetDias);
    const bloque = _obtenerBloquesCombinadosDia(fechaSel, hoyIso).find((x) => x.id === bloqueId);
    if (!bloque) return;
    const startY = e.clientY !== undefined ? e.clientY : (e.touches && e.touches[0] ? e.touches[0].clientY : 0);
    const origIni = Number(bloque.inicio_min);
    const origFin = Number(bloque.fin_min);
    let curIni = origIni;
    let curFin = origFin;

    const onMove = (ev) => {
        const y = ev.clientY !== undefined ? ev.clientY : (ev.touches && ev.touches[0] ? ev.touches[0].clientY : startY);
        const deltaSlots = Math.round((y - startY) / TB_SLOT_PX);
        if (borde === "top") {
            curIni = Math.max(0, Math.min(origFin - 15, origIni + deltaSlots * 15));
        } else {
            curFin = Math.min(1440, Math.max(origIni + 15, origFin + deltaSlots * 15));
        }
        const el = document.querySelector(`[data-tb-block-id="${CSS.escape(bloqueId)}"]`);
        if (el) {
            el.style.top = `${(curIni / 15) * TB_SLOT_PX}px`;
            el.style.height = `${Math.max(TB_SLOT_PX, ((curFin - curIni) / 15) * TB_SLOT_PX)}px`;
        }
    };

    const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        window.removeEventListener("touchmove", onMove);
        window.removeEventListener("touchend", onUp);
        _moverORedimensionarBloqueTB(bloque, curIni, curFin);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onUp);
}

function _obtenerEstado2MinDia(fechaSel) {
    try {
        const raw = JSON.parse(localStorage.getItem(TB_2MIN_KEY) || "{}");
        const entry = raw[fechaSel];
        if (entry && typeof entry === "object") return normalizarEstado2MinTB(entry);
    } catch (_e) {}
    return normalizarEstado2MinTB({});
}

function _guardarEstado2MinDia(fechaSel, state) {
    try {
        const raw = JSON.parse(localStorage.getItem(TB_2MIN_KEY) || "{}");
        raw[fechaSel] = normalizarEstado2MinTB(state);
        localStorage.setItem(TB_2MIN_KEY, JSON.stringify(raw));
    } catch (_e) {}
}

function _renderMiniTimer2MinTB() {
    const box = document.getElementById("tb-mini-timer");
    if (!box) return;
    if (!_tbTimerActivo) {
        box.classList.add("hidden");
        return;
    }
    const t = _tbTimerActivo;
    const vencido = t.restanteSeg <= 0;
    box.classList.remove("hidden");
    box.className = vencido
        ? "fixed bottom-16 right-5 z-[55] w-80 max-w-[calc(100vw-2.5rem)] rounded-2xl bg-[#1c1b1b] border-2 border-[#ffb961] p-4 shadow-[0_0_24px_rgba(255,185,97,0.28)] space-y-3 transition-all animate-pulse"
        : "fixed bottom-16 right-5 z-[55] w-80 max-w-[calc(100vw-2.5rem)] rounded-2xl bg-[#1c1b1b] border border-[#5a413d] p-4 shadow-2xl space-y-3 transition-all";
    const col = _colorOrigenTB(t.card.origen);
    const origEl = document.getElementById("tb-timer-origen");
    origEl.textContent = t.card.origen;
    origEl.className = `px-2 py-0.5 rounded-full text-[9px] font-bold ${col.pill}`;
    document.getElementById("tb-timer-titulo").textContent = t.card.titulo || "Microtarea";
    document.getElementById("tb-timer-reloj").textContent = formatearTimerMMSS(t.restanteSeg);
    document.getElementById("tb-timer-estado-txt").textContent = vencido ? "Tiempo cumplido · 00:00" : "En curso";
    document.getElementById("tb-timer-estado-txt").className = vencido
        ? "text-[11px] font-bold text-[#ffb961]"
        : "text-[11px] font-semibold text-[#a1a1aa]";
    const pct = Math.max(0, Math.min(100, Math.round((t.restanteSeg / t.totalSeg) * 100)));
    const barra = document.getElementById("tb-timer-barra");
    barra.style.width = `${pct}%`;
    barra.className = vencido ? "h-full bg-[#ff5f52] transition-all duration-500" : "h-full bg-[#ffb961] transition-all duration-500";
    document.getElementById("tb-timer-acciones-activas").classList.toggle("hidden", vencido);
    document.getElementById("tb-timer-acciones-vencido").classList.toggle("hidden", !vencido);
}

function _detenerIntervalo2MinTB() {
    if (_tbTimerInterval) {
        clearInterval(_tbTimerInterval);
        _tbTimerInterval = null;
    }
}

function iniciarMiniTimer2MinTB(uid) {
    if (_tbTimerActivo) {
        if (typeof mostrarToast === "function") {
            mostrarToast("Ya hay un mini-timer activo. Terminalo o cerralo primero.", "warning");
        }
        return;
    }
    const card = _tbCardsUltimas.find((c) => c.uid === uid);
    if (!card) return;
    const fechaSel = _tbFechaOffsetISO(_tbOffsetDias);
    _tbTimerActivo = {
        card,
        fechaSel,
        totalSeg: DURACION_2MIN_SEG,
        restanteSeg: DURACION_2MIN_SEG,
    };
    _renderMiniTimer2MinTB();
    _detenerIntervalo2MinTB();
    _tbTimerInterval = setInterval(() => {
        if (!_tbTimerActivo) {
            _detenerIntervalo2MinTB();
            return;
        }
        _tbTimerActivo.restanteSeg = Math.max(0, _tbTimerActivo.restanteSeg - 1);
        _renderMiniTimer2MinTB();
        if (_tbTimerActivo.restanteSeg <= 0) {
            _detenerIntervalo2MinTB();
        }
    }, 1000);
}

function extenderMiniTimer2MinTB() {
    if (!_tbTimerActivo) return;
    _tbTimerActivo.totalSeg = DURACION_2MIN_SEG;
    _tbTimerActivo.restanteSeg = DURACION_2MIN_SEG;
    _renderMiniTimer2MinTB();
    _detenerIntervalo2MinTB();
    _tbTimerInterval = setInterval(() => {
        if (!_tbTimerActivo) {
            _detenerIntervalo2MinTB();
            return;
        }
        _tbTimerActivo.restanteSeg = Math.max(0, _tbTimerActivo.restanteSeg - 1);
        _renderMiniTimer2MinTB();
        if (_tbTimerActivo.restanteSeg <= 0) {
            _detenerIntervalo2MinTB();
        }
    }, 1000);
}

function pasarAGrillaDesdeMiniTimerTB() {
    cerrarMiniTimer2MinTB();
    if (typeof mostrarToast === "function") {
        mostrarToast("La card quedó en tu bandeja lista para asignar a un bloque.", "info");
    }
}

function cerrarMiniTimer2MinTB() {
    _detenerIntervalo2MinTB();
    _tbTimerActivo = null;
    _renderMiniTimer2MinTB();
}

async function completarDesdeMiniTimer2MinTB() {
    if (!_tbTimerActivo) return;
    const { card, fechaSel } = _tbTimerActivo;
    const hoyIso = _tbFechaOffsetISO(0);
    cerrarMiniTimer2MinTB();

    const focoDia = _obtenerFocoParaFechaTB(fechaSel, hoyIso);
    const est2Min = _obtenerEstado2MinDia(fechaSel);
    const totalPrev = Math.max(est2Min.count, Number((focoDia && focoDia.microtareas_2min) || 0));
    const completion = completarMicrotarea2MinTB(
        est2Min,
        card,
        fechaSel,
        totalPrev,
        focoDia && focoDia.id ? focoDia.id : ""
    );
    if (!completion.ok) {
        if (typeof mostrarToast === "function") mostrarToast(completion.error, "warning");
        renderizarTimeBlocking();
        return;
    }
    _guardarEstado2MinDia(fechaSel, completion.state);

    if (card.origen === "Meta" && card.origen_id && card.origen_id.startsWith("meta:") && fechaSel === hoyIso) {
        const idx = Number(card.origen_id.split(":")[2]);
        const f = _leerFocoDiario();
        if (f.prioridades[idx]) {
            f.prioridades[idx].hecha = true;
            f.dirty = true;
            _guardarFocoStorage(f);
        }
    }

    renderizarTimeBlocking();

    const blockKey = `2min:${card.origen_id}`;
    const msgOk = `⚡ "${card.titulo}" resuelta en 2 min y marcada Hecha en Notion`;
    const ok = await _enviarAccionBackgroundTB("completar_microtarea_2min", completion.payload, msgOk);
    if (ok !== true) {
        _tbSyncBackup = upsertRespaldoSyncTB(_tbSyncBackup, {
            blockId: blockKey,
            titulo: card.titulo,
            accion: "completar_microtarea_2min",
            payload: completion.payload,
            msgOk,
            error: ok === null ? "Sin token" : "Error de red / Notion",
        });
        _guardarSyncBackupTB();
        renderizarTimeBlocking();
    } else {
        _tbSyncBackup = removerRespaldoSyncTB(_tbSyncBackup, blockKey);
        _guardarSyncBackupTB();
        renderizarTimeBlocking();
    }
}

function agregarCardA2MinTB(uid) {
    const card = _tbCardsUltimas.find((item) => item.uid === uid);
    if (!card) {
        if (typeof mostrarToast === "function") mostrarToast("La tarea ya no está disponible en la bandeja.", "warning");
        return;
    }
    if (card.enGrilla) {
        if (typeof mostrarToast === "function") mostrarToast("Quitá la tarea de la grilla antes de moverla a 2 minutos.", "warning");
        return;
    }

    const fechaSel = _tbFechaOffsetISO(_tbOffsetDias);
    const state = _obtenerEstado2MinDia(fechaSel);
    const nextState = actualizarCola2MinTB(state, uid, "agregar");
    if (nextState.queuedIds.length === state.queuedIds.length) {
        if (typeof mostrarToast === "function") mostrarToast("La tarea ya está en la bandeja de 2 minutos.", "info");
        return;
    }
    _guardarEstado2MinDia(fechaSel, nextState);
    if (_tbCardSeleccionada === uid) _tbCardSeleccionada = null;
    renderizarTimeBlocking();
    if (typeof mostrarToast === "function") mostrarToast(`"${card.titulo}" agregada a 2 minutos.`, "success");
}

function quitarCardDe2MinTB(uid) {
    const fechaSel = _tbFechaOffsetISO(_tbOffsetDias);
    const state = _obtenerEstado2MinDia(fechaSel);
    const nextState = actualizarCola2MinTB(state, uid, "quitar");
    if (nextState.queuedIds.length === state.queuedIds.length) return;
    _guardarEstado2MinDia(fechaSel, nextState);
    renderizarTimeBlocking();
}

function completarCardDe2MinTB(uid) {
    const card = _tbCardsUltimas.find((item) => item.uid === uid);
    if (!card) {
        if (typeof mostrarToast === "function") mostrarToast("La tarea ya no está disponible para completar.", "warning");
        return;
    }
    const hoyIso = _tbFechaOffsetISO(0);
    const fechaSel = _tbFechaOffsetISO(_tbOffsetDias);
    const focoDia = _obtenerFocoParaFechaTB(fechaSel, hoyIso);
    const state = _obtenerEstado2MinDia(fechaSel);
    const totalPrev = Math.max(state.count, Number((focoDia && focoDia.microtareas_2min) || 0));
    const completion = completarMicrotarea2MinTB(
        state,
        card,
        fechaSel,
        totalPrev,
        focoDia && focoDia.id ? focoDia.id : ""
    );
    if (!completion.ok) {
        if (typeof mostrarToast === "function") mostrarToast(completion.error, "warning");
        return;
    }

    _guardarEstado2MinDia(fechaSel, completion.state);
    if (card.origen === "Meta" && card.origen_id && card.origen_id.startsWith("meta:") && fechaSel === hoyIso) {
        const idx = Number(card.origen_id.split(":")[2]);
        const focoLocal = _leerFocoDiario();
        if (focoLocal.prioridades[idx]) {
            focoLocal.prioridades[idx].hecha = true;
            focoLocal.dirty = true;
            _guardarFocoStorage(focoLocal);
        }
    }

    const blockKey = `2min:${card.origen_id}`;
    _tbSyncBackup = _tbSyncBackup.filter((item) => item.blockId !== blockKey);
    _tbSyncBackup.push({
        blockId: blockKey,
        titulo: card.titulo,
        accion: "completar_microtarea_2min",
        payload: completion.payload,
        msgOk: `⚡ "${card.titulo}" resuelta en 2 min y marcada Hecha en Notion`,
        error: "Pendiente de sincronización",
        intentos: 0,
    });
    _guardarSyncBackupTB();
    renderizarTimeBlocking();
    if (typeof mostrarToast === "function") mostrarToast(`"${card.titulo}" marcada. Sincronizala con Notion cuando quieras.`, "success");
}

async function sincronizarCard2MinIndividualTB(uid, blockKeyExistente = "") {
    if (_tbSync2MinInProgress) return;
    let targetBlockKey = blockKeyExistente;
    if (!targetBlockKey && uid) {
        completarCardDe2MinTB(uid);
        const card = _tbCardsUltimas.find((item) => item.uid === uid);
        if (card) targetBlockKey = `2min:${card.origen_id}`;
    }
    if (!targetBlockKey) return;
    const item = _tbSyncBackup.find((x) => x.blockId === targetBlockKey && x.accion === "completar_microtarea_2min");
    if (!item) return;

    _tbSync2MinInProgress = true;
    renderizarTimeBlocking();
    try {
        const ok = await _enviarAccionBackgroundTB(item.accion, item.payload, "✓ Sincronizada en Notion");
        if (ok === true) {
            _tbSyncBackup = removerRespaldoSyncTB(_tbSyncBackup, item.blockId);
            _guardarSyncBackupTB();
        }
    } finally {
        _tbSync2MinInProgress = false;
        renderizarTimeBlocking();
    }
}

async function sincronizarHechas2MinTB() {
    if (_tbSync2MinInProgress) return;
    const fechaSel = _tbFechaOffsetISO(_tbOffsetDias);
    const pendientes = _tbSyncBackup.filter((item) =>
        item.accion === "completar_microtarea_2min" && item.payload && item.payload.fecha === fechaSel
    );
    if (pendientes.length === 0) {
        if (typeof mostrarToast === "function") mostrarToast("No hay microtareas pendientes para sincronizar.", "info");
        return;
    }

    let token = "";
    try {
        token = (window.AsistenteAuth && window.AsistenteConfig?.obtenerConfigEntorno()?.apiBase)
            ? (window.AsistenteRT?.sesionVigente()?.sessionToken || "")
            : (localStorage.getItem(FOCO_TOKEN_KEY) || "");
    } catch (_e) {}
    if (!token) {
        if (window.SomaticShell && typeof window.SomaticShell.abrirToken === "function") {
            window.SomaticShell.abrirToken();
        } else if (typeof mostrarToast === "function") {
            mostrarToast("Configurá el token de GitHub para sincronizar con Notion.", "warning");
        }
        return;
    }

    _tbSync2MinInProgress = true;
    renderizarTimeBlocking();
    let exitos = 0;
    try {
        for (const item of pendientes) {
            const ok = await _enviarAccionBackgroundTB(item.accion, item.payload, item.msgOk || "Microtarea sincronizada en Notion");
            if (ok === true) {
                _tbSyncBackup = removerRespaldoSyncTB(_tbSyncBackup, item.blockId);
                exitos += 1;
            } else {
                _tbSyncBackup = upsertRespaldoSyncTB(_tbSyncBackup, {
                    ...item,
                    error: ok === null ? "Sin token" : "Error de red / Notion",
                });
                break;
            }
            _guardarSyncBackupTB();
        }
    } finally {
        _tbSync2MinInProgress = false;
        renderizarTimeBlocking();
    }

    if (typeof mostrarToast === "function") {
        mostrarToast(
            `${exitos} de ${pendientes.length} microtarea(s) sincronizada(s) con Notion.`,
            exitos === pendientes.length ? "success" : "warning"
        );
    }
}

function insertarPausa15MinDesdeAlerta(inicioMin) {
    const hoyIso = _tbFechaOffsetISO(0);
    const bloquesDia = _obtenerBloquesCombinadosDia(hoyIso, hoyIso);
    const slot = buscarProximoHuecoLibre15(bloquesDia, inicioMin, 15);
    const ini = slot.inicio_min;
    const fin = slot.fin_min;
    const res = construirPayloadTimeBlock({
        titulo: "☕ Pausa",
        fecha: hoyIso,
        inicio_min: ini,
        fin_min: fin,
        origen: "Manual",
    });
    if (!res.ok) return;
    const nuevo = { id: `tb-loc-${Date.now()}`, ...res.payload };
    _tbBloquesLocales.push(nuevo);
    _guardarCacheLocalTB(nuevo);
    renderizarTimeBlocking();
    const txtConfirm = `☕ Pausa guardada de ${formatearHoraMin(ini)} a ${formatearHoraMin(fin)}`;
    if (window.SomaticShell && typeof window.SomaticShell._mostrarConfirmPausa === "function") {
        window.SomaticShell._mostrarConfirmPausa(txtConfirm);
    } else if (typeof mostrarToast === "function") {
        mostrarToast(txtConfirm, "success");
    }
    _enviarAccionBackgroundTB("crear_time_block", res.payload, txtConfirm);
}
window.insertarPausa15MinDesdeAlerta = insertarPausa15MinDesdeAlerta;

function renderizarTimeBlocking(hacerScrollInicial = false) {
    const hoyIso = _tbFechaOffsetISO(0);
    const fechaSel = _tbFechaOffsetISO(_tbOffsetDias);
    const etiquetaDia = _tbOffsetDias === 1 ? `Mañana · ${fechaSel}` : `Hoy · ${fechaSel}`;
    const lblEl = document.getElementById("tb-fecha-label");
    if (lblEl) lblEl.textContent = etiquetaDia;

    const manualesYCards = _tbBloquesLocales.filter((b) => b.fecha === fechaSel);
    const focoDia = _obtenerFocoParaFechaTB(fechaSel, hoyIso);
    const { cards: cardsRaw, eventosPrecolocados } = construirBandejaCards(inicioTrayData, focoDia, manualesYCards, fechaSel, hoyIso);
    const est2Min = _obtenerEstado2MinDia(fechaSel);
    const doneSet = new Set(est2Min.doneIds);
    const cardsDisponibles = cardsRaw.filter((c) => !doneSet.has(c.uid) && !doneSet.has(c.origen_id));
    const availableIds = new Set(cardsDisponibles.map((card) => card.uid));
    const queuedIds = est2Min.queuedIds.filter((uid) => availableIds.has(uid));
    if (queuedIds.length !== est2Min.queuedIds.length) {
        est2Min.queuedIds = queuedIds;
        _guardarEstado2MinDia(fechaSel, est2Min);
    }
    const queuedSet = new Set(queuedIds);
    const cards = cardsDisponibles.filter((card) => !queuedSet.has(card.uid));
    _tbCardsUltimas = cardsDisponibles;
    const total2Min = Math.max(est2Min.count, Number((focoDia && focoDia.microtareas_2min) || 0));
    const badge2Min = document.getElementById("tb-2min-counter");
    if (badge2Min) badge2Min.textContent = `⚡ ${total2Min} resueltas (2 min)`;
    const todosBloques = [...manualesYCards, ...eventosPrecolocados];

    // Aviso >= 2 hs sin pausa
    const alertaInfo = evaluarAlertaSinPausaDetallada(todosBloques);
    const minutosContinuos = alertaInfo.maxContinuoMin;
    const horasContinuas = Math.floor(minutosContinuos / 60);
    const minutosRestantes = minutosContinuos % 60;
    const focoDuracion = horasContinuas
        ? `${horasContinuas} h ${minutosRestantes} min`
        : `${minutosRestantes} min`;
    document.getElementById("tb-mobile-focus-duration").textContent = focoDuracion;
    document.getElementById("tb-mobile-block-count").textContent =
        `${todosBloques.filter((b) => b.completado).length} / ${todosBloques.length}`;
    const alertaEl = document.getElementById("tb-alerta-sin-pausa");
    if (alertaEl) {
        alertaEl.classList.toggle("hidden", !alertaInfo.alerta);
        if (alertaInfo.alerta) {
            const hs = (alertaInfo.maxContinuoMin / 60).toFixed(1).replace(".0", "");
            document.getElementById("tb-alerta-sin-pausa-txt").textContent = `Llevás ${hs} hs seguidas bloqueadas sin pausa (${formatearHoraMin(alertaInfo.tramoInicioMin)}–${formatearHoraMin(alertaInfo.tramoFinMin)}) — sumá un respiro o Pausa.`;
        }
    }
    if (fechaSel === hoyIso) {
        try {
            localStorage.setItem("asistente_sabry:tb_hoy_snapshot_v1", JSON.stringify({
                fecha: hoyIso,
                blocks: todosBloques.map((b) => ({
                    id: b.id,
                    titulo: b.titulo,
                    origen: b.origen,
                    inicio_min: b.inicio_min,
                    fin_min: b.fin_min,
                })),
            }));
        } catch (_e) {}
        if (window.SomaticShell && typeof window.SomaticShell.evaluarSnapshotTiempoReal === "function") {
            window.SomaticShell.evaluarSnapshotTiempoReal();
        }
    }

    // Banner respaldo de sincronización fallida
    const backupBanner = document.getElementById("tb-sync-backup-banner");
    if (backupBanner) {
        backupBanner.classList.toggle("hidden", _tbSyncBackup.length === 0);
        if (_tbSyncBackup.length > 0) {
            const ultimo = _tbSyncBackup[_tbSyncBackup.length - 1];
            const pendientes = _tbSyncBackup.filter((item) => item.error === "Pendiente de sincronización").length;
            const fallidos = _tbSyncBackup.length - pendientes;
            document.getElementById("tb-sync-backup-txt").textContent = pendientes > 0 && fallidos === 0
                ? `${pendientes} microtarea(s) lista(s) para sincronizar con Notion.`
                : `${_tbSyncBackup.length} cambio(s) guardado(s) en respaldo local — Falló la actualización en Notion de "${ultimo.titulo || "Bloque"}".`;
            const textoBoton = document.getElementById("tb-sync-backup-btn-txt");
            if (textoBoton) textoBoton.textContent = pendientes > 0 && fallidos === 0 ? "Sincronizar pendientes" : "Reintentar sincronización";
        }
    }

    // Filtros bandeja
    const filtros = ["Todos", "Diario", "Varios", "Agenda", "Meta"];
    const fltCont = document.getElementById("tb-filtros");
    if (fltCont) {
        fltCont.innerHTML = filtros.map((f) => {
            const act = _tbFiltroTray === f;
            const label = f === "Agenda" ? "Agenda personal" : (f === "Meta" ? "Metas" : f);
            return `<button type="button" onclick="filtrarBandejaTB('${f}')" aria-pressed="${act}" class="px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${act ? "bg-[#ff5f52] text-[#08080a]" : "bg-[#111115] text-[#a1a1aa] hover:text-white border border-white/[0.08]"}">${label}</button>`;
        }).join("");
    }

    const cardsFiltradas = _tbFiltroTray === "Todos" ? cards : cards.filter((c) => c.origen === _tbFiltroTray);
    document.getElementById("tb-bandeja-count").textContent = `${cardsFiltradas.length} pendientes`;
    const hint = document.getElementById("tb-seleccion-hint");
    const esMobile = window.matchMedia("(max-width: 639px)").matches;
    hint.textContent = esMobile
        ? (_tbCardSeleccionada
            ? "Pendiente seleccionado: asignale una hora o abrí la grilla."
            : "Asigná un horario desde la tarea o abrí la grilla.")
        : (_tbCardSeleccionada
            ? "Pendiente seleccionado: elegí un horario de la grilla para ubicarlo."
            : "Arrastrá una tarea o seleccionála y elegí un horario en la grilla.");

    const contTray = document.getElementById("tb-bandeja-list");
    contTray.innerHTML = cardsFiltradas.length === 0
        ? `<p class="text-xs text-[#8e8e93] text-center py-6">No hay pendientes con este filtro.</p>`
        : cardsFiltradas.map((c) => {
            const col = _colorOrigenTB(c.origen);
            const sel = _tbCardSeleccionada === c.uid;
            return `<div draggable="true" ondragstart="event.dataTransfer.setData('text/plain', '${escapeHtml(c.uid)}'); window._tbDragKind='card';" onclick="seleccionarCardTB('${escapeHtml(c.uid)}')" class="p-3 rounded-xl border cursor-pointer transition-all ${sel ? "bg-[#ffb961]/15 border-[#ffb961] ring-1 ring-[#ffb961]" : "bg-[#111115] border-white/[0.08] hover:border-white/25"}">
                <div class="flex items-center justify-between gap-2 mb-1">
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${col.pill}">${escapeHtml(c.origen)}</span>
                    <div class="flex items-center gap-1.5">
                        <button type="button" onclick="event.stopPropagation(); iniciarMiniTimer2MinTB('${escapeHtml(c.uid)}')" class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#ffb961]/15 text-[#ffb961] border border-[#ffb961]/30 hover:bg-[#ffb961]/25 transition-colors" title="Resolver en ≤ 2 minutos sin agendar">⚡ 2 min</button>
                        ${c.enGrilla ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#83da85]/15 text-[#83da85]">✓ En grilla</span>` : ""}
                    </div>
                </div>
                <p class="text-[13px] font-semibold text-white leading-snug">${escapeHtml(c.titulo)}</p>
                ${c.subtitulo ? `<p class="text-[11px] text-[#8e8e93] mt-0.5">${escapeHtml(c.subtitulo)}</p>` : ""}
                <div class="mt-2 flex flex-wrap gap-2">
                    ${c.enGrilla ? "" : `<button type="button" onclick="event.stopPropagation(); agregarCardA2MinTB('${escapeHtml(c.uid)}')" class="tb-mobile-assign min-h-[44px] px-3 py-1.5 rounded-lg bg-[#ffb961]/15 text-[#ffb961] text-[11px] font-bold" aria-label="Agregar a 2 minutos: ${escapeHtml(c.titulo)}">Agregar a 2 min</button>`}
                    ${c.enGrilla ? "" : `<button type="button" onclick="event.stopPropagation(); abrirModalAsignarCardTB('${escapeHtml(c.uid)}')" class="tb-mobile-assign min-h-[44px] px-3 py-1.5 rounded-lg bg-[#ff5f52]/15 text-[#ffb4aa] text-[11px] font-bold" aria-label="Asignar horario para ${escapeHtml(c.titulo)}">Asignar horario</button>`}
                </div>
            </div>`;
        }).join("");

    const cards2Min = queuedIds.map((uid) => cardsDisponibles.find((card) => card.uid === uid)).filter(Boolean);
    const hechasSinSincro2Min = _tbSyncBackup.filter((item) =>
        item.accion === "completar_microtarea_2min" && item.payload && item.payload.fecha === fechaSel
    );
    const total2MinActivas = cards2Min.length + hechasSinSincro2Min.length;
    const list2Min = document.getElementById("tb-2min-list");
    const htmlPendientes2Min = cards2Min.map((card) => `<article class="two-min-card rounded-xl bg-[#18181f] border border-white/[0.08] p-3.5 flex flex-col gap-2.5 transition-all" data-done="false" data-synced="false">
            <div class="flex items-start justify-between gap-2">
                <div class="flex items-start gap-2.5 min-w-0">
                    <button type="button" onclick="completarCardDe2MinTB('${escapeHtml(card.uid)}')" class="w-5 h-5 mt-0.5 rounded-md bg-[#111115] border border-white/20 text-transparent hover:border-[#83da85] hover:text-[#83da85] flex items-center justify-center transition-colors shrink-0" title="Marcar como hecha" aria-label="Marcar resuelta: ${escapeHtml(card.titulo)}">
                        <span class="material-symbols-outlined text-[14px]">check</span>
                    </button>
                    <p class="text-sm font-semibold text-[#f2f2f7] leading-snug">${escapeHtml(card.titulo)}</p>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                    <span class="text-[11px] font-mono text-[#ffb961]">2 min</span>
                    <button type="button" onclick="quitarCardDe2MinTB('${escapeHtml(card.uid)}')" class="p-0.5 rounded text-[#8e8e93] hover:text-[#ff5f52]" title="Devolver a Pendientes" aria-label="Devolver a Pendientes: ${escapeHtml(card.titulo)}">
                        <span class="material-symbols-outlined text-[15px]">close</span>
                    </button>
                </div>
            </div>
            <div class="flex items-center justify-between gap-2 pl-7">
                <span class="px-2 py-0.5 rounded-md bg-white/[0.06] text-[#a1a1aa] text-[11px] font-medium">${escapeHtml(card.origen)}</span>
                <div class="flex items-center gap-2">
                    <span class="text-[11px] text-[#a1a1aa]">Pendiente</span>
                    <button type="button" onclick="sincronizarCard2MinIndividualTB('${escapeHtml(card.uid)}', '')" class="text-[11px] font-semibold text-[#83da85] hover:underline inline-flex items-center gap-1">
                        <span class="material-symbols-outlined text-[13px]">sync</span>
                        <span>Notion</span>
                    </button>
                </div>
            </div>
        </article>`).join("");
    const htmlHechasSinSincro = hechasSinSincro2Min.map((item) => `<article class="two-min-card rounded-xl bg-[#18181f] border border-[#83da85]/30 p-3.5 flex flex-col gap-2.5 transition-all" data-done="true" data-synced="false">
            <div class="flex items-start justify-between gap-2">
                <div class="flex items-start gap-2.5 min-w-0">
                    <span class="w-5 h-5 mt-0.5 rounded-md bg-[#83da85]/20 border border-[#83da85] text-[#83da85] flex items-center justify-center shrink-0">
                        <span class="material-symbols-outlined text-[14px]">check</span>
                    </span>
                    <p class="text-sm font-semibold text-[#a1a1aa] line-through leading-snug">${escapeHtml(item.titulo || "Tarea rápida")}</p>
                </div>
                <span class="text-[11px] font-mono text-[#ffb961] shrink-0">2 min</span>
            </div>
            <div class="flex items-center justify-between gap-2 pl-7">
                <span class="px-2 py-0.5 rounded-md bg-white/[0.06] text-[#a1a1aa] text-[11px] font-medium">${escapeHtml((item.payload && item.payload.origen) || "2 min")}</span>
                <div class="flex items-center gap-2">
                    <span class="text-[11px] text-[#ffb961] font-medium">Hecha · sin sincro</span>
                    <button type="button" onclick="sincronizarCard2MinIndividualTB('', '${escapeHtml(item.blockId)}')" class="text-[11px] font-semibold text-[#83da85] hover:underline inline-flex items-center gap-1">
                        <span class="material-symbols-outlined text-[13px]">sync</span>
                        <span>Notion</span>
                    </button>
                </div>
            </div>
        </article>`).join("");

    list2Min.innerHTML = total2MinActivas === 0
        ? `<p class="text-xs text-[#8e8e93] text-center py-2">Todavía no hay tareas en esta bandeja.</p>`
        : (htmlPendientes2Min + htmlHechasSinSincro);
    const queuedCount = document.getElementById("tb-2min-queued-count");
    if (queuedCount) queuedCount.textContent = String(total2MinActivas);
    const dropHint = document.getElementById("tb-2min-drop-hint");
    if (dropHint) {
        dropHint.textContent = total2MinActivas > 0
            ? "Arrastrá otras tarjetas aquí para resolver en 2 min"
            : "Arrastrá tarjetas aquí para resolver en 2 min";
    }
    const pendientesSync = hechasSinSincro2Min.length;
    const syncButton = document.getElementById("tb-2min-sync");
    const syncLbl = document.getElementById("tb-2min-sync-lbl");
    const syncStatus = document.getElementById("tb-2min-sync-status");
    if (syncButton) {
        syncButton.disabled = pendientesSync === 0 || _tbSync2MinInProgress;
        const lblTxt = pendientesSync > 0
            ? `Sincronizar hechas en Notion (${pendientesSync})`
            : "Sincronizar hechas en Notion";
        if (syncLbl) syncLbl.textContent = lblTxt;
        else syncButton.textContent = lblTxt;
    }
    if (syncStatus) {
        syncStatus.textContent = _tbSync2MinInProgress
            ? "Sincronizando con Notion…"
            : (pendientesSync > 0
                ? `${pendientesSync} microtarea(s) pendiente(s) de sincronizar.`
                : "Sin tareas para sincronizar.");
    }

    // Slots 00:00 .. 23:45 (96 slots)
    const slotsLayer = document.getElementById("tb-slots-layer");
    let slotsHtml = "";
    for (let i = 0; i < SLOTS_POR_DIA; i++) {
        const min = i * 15;
        const esHora = min % 60 === 0;
        const label = min === 1425 ? "23:45 - 00:00" : formatearHoraMin(min);
        slotsHtml += `<div data-tb-slot="${min}" style="height:${TB_SLOT_PX}px" ondragover="event.preventDefault()" ondrop="manejarDropSlotTB(event, ${min})" onclick="manejarClickSlotTB(${min})" class="flex items-center border-b ${esHora ? "border-white/[0.1]" : "border-white/[0.03]"} hover:bg-[#ff5f52]/[0.08] cursor-pointer transition-colors">
            <span class="w-16 px-2 text-[10px] ${esHora ? "font-bold text-[#a1a1aa]" : "text-[#52525b]"} flex-shrink-0 truncate">${label}</span>
            <div class="flex-1 h-full"></div>
        </div>`;
    }
    slotsLayer.innerHTML = slotsHtml;

    // Línea de hora actual
    const nowLine = document.getElementById("tb-now-line");
    if (nowLine) {
        if (_tbOffsetDias === 0) {
            const now = new Date();
            const nowMin = now.getHours() * 60 + now.getMinutes();
            nowLine.style.top = `${(nowMin / 15) * TB_SLOT_PX}px`;
            nowLine.classList.remove("hidden");
        } else {
            nowLine.classList.add("hidden");
        }
    }

    // Bloques posicionados
    const conCols = asignarColumnasSolapamiento(todosBloques);
    const backupIds = new Set(_tbSyncBackup.map((x) => x.blockId));
    const blocksLayer = document.getElementById("tb-blocks-layer");
    blocksLayer.innerHTML = conCols.map((b) => {
        const top = (Number(b.inicio_min) / 15) * TB_SLOT_PX;
        const height = Math.max(TB_SLOT_PX, ((Number(b.fin_min) - Number(b.inicio_min)) / 15) * TB_SLOT_PX);
        const widthPct = 100 / b.colTotal;
        const leftPct = b.colIndex * widthPct;
        const col = _colorOrigenTB(b.origen);
        const rango = `${formatearHoraMin(b.inicio_min)} - ${formatearHoraMin(b.fin_min)}`;
        const tieneErrorSync = backupIds.has(b.id);
        const vinculado = esBloqueVinculado(b);
        const pillSync = tieneErrorSync
            ? `<button type="button" onclick="event.stopPropagation(); reintentarSyncBackupTB('${escapeHtml(b.id)}')" class="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[#ffb961]/20 text-[#ffb961] border border-[#ff5f52]/50 flex-shrink-0">⚠️ Reintentar</button>`
            : (b.completado
                ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-semibold flex-shrink-0 bg-[#83da85]/15 text-[#83da85]">✓ Completado</span>`
                : (vinculado
                    ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-semibold flex-shrink-0 bg-white/10 text-[#d4d4d8]">🔗 ${escapeHtml(b.origen)}</span>`
                    : ""));
        const bordeClase = tieneErrorSync
            ? "border-[#ff5f52] ring-1 ring-[#ffb961]/60 " + col.bg
            : (b.completado
                ? "bg-[#18181f]/80 border-[#83da85]/40 border-l-4 border-l-[#83da85]"
                : col.bg);
        return `<div data-tb-block-id="${escapeHtml(b.id)}" draggable="true" ondragstart="event.dataTransfer.setData('text/plain', '${escapeHtml(b.id)}'); window._tbDragKind='block';" style="top:${top}px; height:${height}px; left:${leftPct}%; width:calc(${widthPct}% - 4px);" class="pointer-events-auto absolute rounded-lg border px-2.5 py-1 flex flex-col justify-between overflow-hidden shadow-md cursor-grab active:cursor-grabbing ${bordeClase} ${b.completado ? "opacity-75" : ""}">
            <div onmousedown="_iniciarResizeTB(event, '${escapeHtml(b.id)}', 'top')" ontouchstart="_iniciarResizeTB(event, '${escapeHtml(b.id)}', 'top')" class="absolute top-0 left-0 right-0 h-1.5 cursor-ns-resize hover:bg-white/30"></div>
            <div class="flex items-center justify-between gap-1.5 min-w-0">
                <div class="flex items-center gap-1.5 min-w-0">
                    <button type="button" onclick="event.stopPropagation(); completarBloqueTB('${escapeHtml(b.id)}')" class="w-4 h-4 rounded-full border border-current flex-shrink-0 flex items-center justify-center text-[10px] ${b.completado ? "bg-[#83da85] text-[#08080a] border-[#83da85]" : "text-white/70 hover:text-white"}">${b.completado ? "✓" : ""}</button>
                    <span class="text-[11px] font-bold truncate ${b.completado ? "text-[#a1a1aa] line-through" : "text-white"}">${escapeHtml(b.titulo)}</span>
                    ${pillSync}
                </div>
                <div class="flex items-center gap-1 flex-shrink-0">
                    <span class="text-[9px] font-semibold text-[#d4d4d8] hidden sm:inline">${rango}</span>
                    ${b.esEventoAgenda ? "" : `<button type="button" onclick="event.stopPropagation(); quitarBloqueTB('${escapeHtml(b.id)}')" class="text-[#a1a1aa] hover:text-[#ff5f52] text-xs font-bold px-1" title="Quitar de la grilla">×</button>`}
                </div>
            </div>
            <div onmousedown="_iniciarResizeTB(event, '${escapeHtml(b.id)}', 'bottom')" ontouchstart="_iniciarResizeTB(event, '${escapeHtml(b.id)}', 'bottom')" class="absolute bottom-0 left-0 right-0 h-1.5 cursor-ns-resize hover:bg-white/30"></div>
        </div>`;
    }).join("");

    const mobileList = document.getElementById("tb-mobile-list");
    const ahoraMin = new Date().getHours() * 60 + new Date().getMinutes();
    mobileList.innerHTML = conCols.length === 0
        ? `<p class="px-3 py-5 text-center text-xs text-[#8e8e93]">Todavía no hay bloques planificados para este día.</p>`
        : conCols.map((b) => {
            const rango = `${formatearHoraMin(b.inicio_min)} – ${formatearHoraMin(b.fin_min)}`;
            const enCurso = fechaSel === hoyIso && !b.completado &&
            Number(b.inicio_min) <= ahoraMin && Number(b.fin_min) > ahoraMin;
            const estado = b.completado ? "Completado" : (enCurso ? "En curso" : "Planificado");
            const estadoClass = b.completado
            ? "text-[#83da85]"
            : (enCurso ? "text-[#ffb961]" : "text-[#a1a1aa]");
            const bordeClass = b.completado
            ? "bg-[#83da85]"
            : (enCurso ? "bg-[#ff5f52]" : "bg-[#52525b]");
            const tieneErrorSync = backupIds.has(b.id);
            return `<article class="tb-mobile-block rounded-xl bg-[#18181d] border border-white/[0.08] p-3.5 flex items-center gap-3 ${b.completado ? "opacity-75" : ""}">
            <span class="w-1 self-stretch min-h-12 rounded-full ${bordeClass}"></span>
            <div class="w-14 flex-shrink-0">
                <p class="text-xs font-bold text-white">${formatearHoraMin(b.inicio_min)}</p>
                <p class="text-[11px] text-[#8e8e93]">${formatearHoraMin(b.fin_min)}</p>
            </div>
            <div class="flex-1 min-w-0">
                <p class="text-[13px] font-semibold text-white leading-snug ${b.completado ? "line-through" : ""}">${escapeHtml(b.titulo)}</p>
                <div class="flex flex-wrap items-center gap-2 mt-1">
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${_colorOrigenTB(b.origen).pill}">${escapeHtml(b.origen)}</span>
                    <span class="text-[11px] font-semibold ${estadoClass}">${estado}</span>
                    ${tieneErrorSync ? `<button type="button" onclick="reintentarSyncBackupTB('${escapeHtml(b.id)}')" class="text-[10px] font-bold text-[#ffb961] underline">Reintentar sync</button>` : ""}
                </div>
            </div>
            <div class="flex flex-shrink-0 items-center gap-1">
                <button type="button" onclick="completarBloqueTB('${escapeHtml(b.id)}')" class="w-11 h-11 rounded-full border border-white/[0.18] flex items-center justify-center text-[#83da85] hover:bg-[#83da85]/10" aria-label="${b.completado ? "Marcar pendiente" : "Marcar completado"}: ${escapeHtml(b.titulo)}">${b.completado ? "✓" : `<span class="material-symbols-outlined text-[18px]">check</span>`}</button>
                ${b.esEventoAgenda ? "" : `<button type="button" onclick="quitarBloqueTB('${escapeHtml(b.id)}')" class="w-11 h-11 rounded-full flex items-center justify-center text-[#8e8e93] hover:text-[#ff5f52] hover:bg-white/[0.06]" aria-label="Quitar ${escapeHtml(b.titulo)} de la grilla"><span class="material-symbols-outlined text-[18px]">close</span></button>`}
            </div>
            </article>`;
        }).join("");

    if (hacerScrollInicial) {
        const sc = document.getElementById("tb-grid-scroll");
        if (sc) {
            const now = new Date();
            const nowMin = Math.max(0, (now.getHours() - 1) * 60);
            sc.scrollTop = (nowMin / 15) * TB_SLOT_PX;
        }
    }
}

function manejarClickSlotTB(inicioMin) {
    if (_tbCardSeleccionada) {
        const hoyIso = _tbFechaOffsetISO(0);
        const fechaSel = _tbFechaOffsetISO(_tbOffsetDias);
        const { cards } = construirBandejaCards(inicioTrayData, _obtenerFocoParaFechaTB(fechaSel, hoyIso), [], fechaSel, hoyIso);
        const card = cards.find((c) => c.uid === _tbCardSeleccionada);
        if (card) { _colocarCardEnSlot(card, inicioMin); return; }
    }
    abrirModalBloqueManual(inicioMin);
}

function manejarDrop2MinTB(event) {
    event.preventDefault();
    event.currentTarget.classList.remove("border-[#ff5f52]", "bg-[#ff5f52]/10");
    const rawId = event.dataTransfer.getData("text/plain");
    const tipo = window._tbDragKind;
    window._tbDragKind = "";
    if (!rawId) return;
    if (tipo !== "card") {
        if (typeof mostrarToast === "function") mostrarToast("Solo podés mover tareas pendientes a la bandeja de 2 minutos.", "warning");
        return;
    }
    agregarCardA2MinTB(rawId);
}

function manejarDropSlotTB(event, inicioMin) {
    event.preventDefault();
    const rawId = event.dataTransfer.getData("text/plain");
    if (!rawId) return;
    const hoyIso = _tbFechaOffsetISO(0);
    const fechaSel = _tbFechaOffsetISO(_tbOffsetDias);
    if (window._tbDragKind === "block") {
        const bloque = _obtenerBloquesCombinadosDia(fechaSel, hoyIso).find((x) => x.id === rawId);
        if (bloque) {
            const dur = Math.max(15, Number(bloque.fin_min) - Number(bloque.inicio_min));
            const ini = redondearSlot15(inicioMin, false);
            _moverORedimensionarBloqueTB(bloque, ini, Math.min(1440, ini + dur));
        }
    } else {
        const { cards } = construirBandejaCards(inicioTrayData, _obtenerFocoParaFechaTB(fechaSel, hoyIso), [], fechaSel, hoyIso);
        const card = cards.find((c) => c.uid === rawId);
        if (card) _colocarCardEnSlot(card, inicioMin);
    }
}

document.addEventListener("DOMContentLoaded", () => {
    _cargarBloquesLocalTB();
    renderizarTimeBlocking(true);
});
