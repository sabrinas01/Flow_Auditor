/**
 * Puente de tiempo real para todas las páginas HTML:
 * 1) Actualiza in-place las estructuras globales de cada página al recibir
 *    `asistente:sync-updated` (desde caché local o Notion en vivo) y re-renderiza.
 * 2) Enruta las llamadas de escritura (`construirSolicitudNotionWrite` +
 *    `esperarConfirmacionWorkflow`) hacia `AsistenteAuth.escribirEnNotion`
 *    para escribir directo en Notion vía Cloudflare Workers y usar la cola offline.
 */
(function (root) {
  function _getGlobal(nombre) {
    if (typeof root[nombre] !== "undefined") return root[nombre];
    try {
      return (0, eval)(`typeof ${nombre} !== "undefined" ? ${nombre} : undefined`);
    } catch (_e) {
      return undefined;
    }
  }

  function _reemplazarArray(nombreGlobal, nuevoArr) {
    if (!Array.isArray(nuevoArr)) return;
    try {
      const ref = _getGlobal(nombreGlobal);
      if (Array.isArray(ref)) {
        ref.splice(0, ref.length, ...nuevoArr);
      }
    } catch (_e) {}
  }

  function _reemplazarObjeto(nombreGlobal, nuevoObj) {
    if (!nuevoObj || typeof nuevoObj !== "object") return;
    try {
      const ref = _getGlobal(nombreGlobal);
      if (ref && typeof ref === "object") {
        Object.keys(ref).forEach((k) => { delete ref[k]; });
        Object.assign(ref, nuevoObj);
      }
    } catch (_e) {}
  }

  function _aplicarDatosModulo(modulo, data) {
    if (!data || typeof data !== "object") return;

    // Arrays y objetos compartidos por nombre exacto
    Object.keys(data).forEach((k) => {
      const val = data[k];
      if (Array.isArray(val)) _reemplazarArray(k, val);
      else if (val && typeof val === "object") _reemplazarObjeto(k, val);
    });

    // Re-renderizar según el módulo activo
    try {
      if (modulo === "finanzas" && typeof root.renderizarFinanzas === "function") root.renderizarFinanzas();
      if (modulo === "desarrollo-personal" && typeof root.renderizarDesarrollo === "function") root.renderizarDesarrollo();
      if (modulo === "gestion-emocional" && typeof root.renderizarGestionEmocional === "function") root.renderizarGestionEmocional();
      if (modulo === "relaciones-y-limites" && typeof root.renderizarRelaciones === "function") root.renderizarRelaciones();
      if (modulo === "habitos-y-disciplina") {
        if (typeof root.renderizarHabitosYDisciplina === "function") root.renderizarHabitosYDisciplina();
        if (typeof root.renderizarHeatmapHabitos === "function") root.renderizarHeatmapHabitos();
      }
      if (modulo === "ocio") {
        if (typeof root.cargarDatosOcio === "function") root.cargarDatosOcio();
        if (typeof root.renderizarTodoOcio === "function") root.renderizarTodoOcio();
      }
      if (modulo === "salud") {
        ["renderizarSesiones", "renderizarCalendarioCiclo", "renderizarCicloResumen", "renderizarHistorialCiclo", "renderizarPendientesSalud", "renderizarMenteSalud", "renderizarEnergiaSalud"].forEach((fn) => {
          if (typeof root[fn] === "function") root[fn]();
        });
      }
      if (modulo === "inicio") {
        ["renderizarWidgetCicloInicio", "renderizarFocoInicio", "renderizarHistorialFoco"].forEach((fn) => {
          if (typeof root[fn] === "function") root[fn]();
        });
      }
      if (modulo === "agenda-personal" && typeof root.renderizarAgendaEventos === "function") {
        const ay = _getGlobal("agendaEventosAyer");
        const hy = _getGlobal("agendaEventosHoy");
        const mn = _getGlobal("agendaEventosManana");
        if (Array.isArray(ay)) root.renderizarAgendaEventos("eventos-ayer", ay);
        if (Array.isArray(hy)) root.renderizarAgendaEventos("eventos-hoy", hy);
        if (Array.isArray(mn)) root.renderizarAgendaEventos("eventos-manana", mn);
      }
      if (modulo === "recordatorios-varios" && typeof root.renderizarRecordatoriosVarios === "function") {
        const ay = _getGlobal("recordatoriosVariosAyer");
        const hy = _getGlobal("recordatoriosVariosHoy");
        const mn = _getGlobal("recordatoriosVariosManana");
        const sf = _getGlobal("recordatoriosVariosSinFecha");
        if (Array.isArray(ay)) root.renderizarRecordatoriosVarios("varios-ayer", ay);
        if (Array.isArray(hy)) root.renderizarRecordatoriosVarios("varios-hoy", hy);
        if (Array.isArray(mn)) root.renderizarRecordatoriosVarios("varios-manana", mn);
        if (Array.isArray(sf)) root.renderizarRecordatoriosVarios("varios-sin-fecha", sf);
      }
      if (modulo === "recordatorios-diarios") {
        const cAyer = _getGlobal("conteoAyer");
        const cHoy = _getGlobal("conteoHoy");
        if (typeof root.procesarSeccionMetrica === "function") {
          if (cAyer) root.procesarSeccionMetrica("ayer", cAyer);
          if (cHoy) root.procesarSeccionMetrica("hoy", cHoy);
        }
        if (typeof root.renderizarTareasDiariasConEstado === "function") {
          const estados = _getGlobal("recordatoriosDiariosEstados") || [];
          const hoyArr = _getGlobal("tareasDiariasHoy") || [];
          const ayerArr = _getGlobal("tareasDiariasAyer") || [];
          const hoySin = hoyArr.filter((t) => String(t.estado || "").toLowerCase().includes("sin empezar"));
          root.renderizarTareasDiariasConEstado("hoy-sin-empezar", hoySin, estados);
          const emptyHoyEl = typeof document !== "undefined" ? document.getElementById("empty-hoy-sin-empezar") : null;
          if (emptyHoyEl) emptyHoyEl.classList.toggle("hidden", hoySin.length > 0);
          if (typeof root.esEstadoPendienteOEnCurso === "function") {
            const ayerPend = ayerArr.filter((t) => root.esEstadoPendienteOEnCurso(t.estado));
            root.renderizarTareasDiariasConEstado("tareas-ayer", ayerPend, estados);
          }
        }
      }
      if (modulo === "planificador") {
        if (typeof root._cargarBloquesLocalTB === "function") root._cargarBloquesLocalTB();
        if (typeof root.renderizarTimeBlocking === "function") root.renderizarTimeBlocking();
      }
    } catch (_e) {}
  }

  if (typeof window !== "undefined") {
    window.addEventListener("asistente:sync-updated", (ev) => {
      const det = ev?.detail || {};
      _aplicarDatosModulo(det.modulo, det.data);
    });

    // Puente de escritura en tiempo real para páginas que usan construirSolicitudNotionWrite + esperarConfirmacionWorkflow
    let _ultimoResultadoWrite = null;
    const _fetchOriginal = window.fetch.bind(window);
    const RT_SENTINEL_URL = "__ASISTENTE_RT_WRITE__";

    if (typeof window.construirSolicitudNotionWrite === "function") {
      const _origConstruir = window.construirSolicitudNotionWrite;
      window.construirSolicitudNotionWrite = function (owner, repo, accion, datos, token) {
        if (window.AsistenteAuth && window.AsistenteConfig?.obtenerConfigEntorno()?.apiBase) {
          return {
            url: RT_SENTINEL_URL,
            options: {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ accion, datos }),
            },
          };
        }
        return _origConstruir(owner, repo, accion, datos, token);
      };
    }

    window.fetch = async function (input, init) {
      if (input === RT_SENTINEL_URL && window.AsistenteAuth) {
        const payload = JSON.parse(init?.body || "{}");
        _ultimoResultadoWrite = await window.AsistenteAuth.escribirEnNotion(
          payload.accion,
          payload.datos || {},
          payload.accion
        );
        if (_ultimoResultadoWrite.ok || _ultimoResultadoWrite.queued) {
          return new Response(null, { status: 204 });
        }
        return new Response(JSON.stringify(_ultimoResultadoWrite), {
          status: _ultimoResultadoWrite.status || 500,
          headers: { "Content-Type": "application/json" },
        });
      }
      return _fetchOriginal(input, init);
    };

    if (typeof window.esperarConfirmacionWorkflow === "function") {
      const _origEsperar = window.esperarConfirmacionWorkflow;
      window.esperarConfirmacionWorkflow = async function (opts) {
        if (_ultimoResultadoWrite !== null) {
          const res = _ultimoResultadoWrite;
          _ultimoResultadoWrite = null;
          if (res.ok) {
            setTimeout(() => {
              window.AsistenteAuth?.sincronizarAhora?.();
            }, 300);
            return { ok: true, id: res.id };
          }
          return { ok: false, error: res.error || "Error al guardar en Notion." };
        }
        return _origEsperar(opts);
      };
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
