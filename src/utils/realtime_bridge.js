/**
 * Puente de tiempo real para todas las páginas HTML:
 * 1) Actualiza in-place las estructuras globales de cada página al recibir
 *    `asistente:sync-updated` (desde caché local o Notion en vivo) y re-renderiza.
 * 2) Enruta las llamadas de escritura (`construirSolicitudNotionWrite` +
 *    `esperarConfirmacionWorkflow`) hacia `AsistenteAuth.escribirEnNotion`
 *    para escribir directo en Notion vía Cloudflare Workers y usar la cola offline.
 */
(function (root) {
  function _reemplazarArray(nombreGlobal, nuevoArr) {
    if (!Array.isArray(nuevoArr)) return;
    try {
      const ref = root[nombreGlobal];
      if (Array.isArray(ref)) {
        ref.splice(0, ref.length, ...nuevoArr);
      }
    } catch (_e) {}
  }

  function _reemplazarObjeto(nombreGlobal, nuevoObj) {
    if (!nuevoObj || typeof nuevoObj !== "object") return;
    try {
      const ref = root[nombreGlobal];
      if (ref && typeof ref === "object") {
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
        if (Array.isArray(root.agendaEventosAyer)) root.renderizarAgendaEventos("eventos-ayer", root.agendaEventosAyer);
        if (Array.isArray(root.agendaEventosHoy)) root.renderizarAgendaEventos("eventos-hoy", root.agendaEventosHoy);
        if (Array.isArray(root.agendaEventosManana)) root.renderizarAgendaEventos("eventos-manana", root.agendaEventosManana);
      }
      if (modulo === "recordatorios-varios" && typeof root.renderizarRecordatoriosVarios === "function") {
        if (Array.isArray(root.recordatoriosVariosAyer)) root.renderizarRecordatoriosVarios("varios-ayer", root.recordatoriosVariosAyer);
        if (Array.isArray(root.recordatoriosVariosHoy)) root.renderizarRecordatoriosVarios("varios-hoy", root.recordatoriosVariosHoy);
        if (Array.isArray(root.recordatoriosVariosManana)) root.renderizarRecordatoriosVarios("varios-manana", root.recordatoriosVariosManana);
        if (Array.isArray(root.recordatoriosVariosSinFecha)) root.renderizarRecordatoriosVarios("varios-sin-fecha", root.recordatoriosVariosSinFecha);
      }
      if (modulo === "recordatorios-diarios" && typeof root.renderizarTareasDiariasConEstado === "function") {
        const hoy = (root.tareasDiariasHoy || []).filter((t) => String(t.estado || "").toLowerCase().includes("sin empezar"));
        root.renderizarTareasDiariasConEstado("hoy-sin-empezar", hoy);
      }
      if (modulo === "planificador" && typeof root.renderizarTimeBlocking === "function") root.renderizarTimeBlocking();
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
