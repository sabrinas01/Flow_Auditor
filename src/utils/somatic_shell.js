/**
 * Somatic Shell (Obsidian Metric System) — Capa transversal sin dependencias:
 * - Command Palette Spotlight (Ctrl + K)
 * - Drawer de Notificaciones Somáticas (Ctrl + Shift + N) + Estado Vacío (Mini Pausa 60s)
 * - Modal de Preferencias de Alertas Somáticas (Cero Culpa, Blindaje Nocturno, Protección Lútea)
 * - Modal de Atajos de Teclado & Modo Focus (Ctrl + /)
 * - Resguardo Offline (banner no alarmista) + Exportación Markdown / PDF
 */
(function (global) {
  "use strict";

  const PREFS_KEY = "asistente_sabry:somatic_prefs";
  const FOCUS_KEY = "asistente_sabry:focus_mode";
  const NOTIF_KEY = "asistente_sabry:somatic_notifs_v1";
  const DISMISS_PAUSA_KEY = "asistente_sabry:somatic_pausa_dismissed_v1";
  const TB_SNAPSHOT_KEY = "asistente_sabry:tb_hoy_snapshot_v1";
  const TB_SYNC_BACKUP_KEY = "asistente_sabry:tb_sync_backup_v1";
  const FOCO_STORAGE_KEY = "asistente_sabry:foco_diario_v1";
  const EMO_DRAFT_KEY = "asistente_sabry:emo_pausa_drafts_v1";
  const PAUSA_NOTIF_ID = "n-bio-sin-pausa";
  const NOTION_SYNC_NOTIF_ID = "n-notion-sync";
  const HABITOS_SNAPSHOT_KEY = "asistente_sabry:habitos_hoy_snapshot_v1";
  const HABITOS_NOTIF_ID = "n-hab-pendientes";
  const CICLO_SNAPSHOT_KEY = "asistente_sabry:ciclo_snapshot_v1";
  const TIMERS_KEY = "asistente_sabry:somatic_timers_v1";
  const TRANSICION_NOTIF_ID = "n-bio-transicion-lutea";
  const PROTECCION_LUTEA_NOTIF_ID = "n-bio-proteccion-lutea";
  const CERVICAL_NOTIF_ID = "n-bio-cervical";
  const HIDRATACION_NOTIF_ID = "n-bio-hidratacion";
  const GITHUB_OWNER = "sabrinas01";
  const GITHUB_REPO = "Flow_Auditor";

  const MODULOS_NAVEGACION = [
    { titulo: "Inicio", desc: "Centro de control diario y ritmo biológico", href: "inicio.html", icon: "home" },
    { titulo: "Agenda personal", desc: "Eventos de hoy, mañana y ayer", href: "agenda-personal.html", icon: "calendar_month" },
    { titulo: "Planificador", desc: "Time Blocking y bloques del día", href: "planificador.html", icon: "view_timeline" },
    { titulo: "Recordatorios diarios", desc: "Consistencia operativa y métricas", href: "recordatorios-diarios.html", icon: "alarm" },
    { titulo: "Recordatorios varios", desc: "Pendientes y backlog general", href: "recordatorios-varios.html", icon: "check_box" },
    { titulo: "Finanzas", desc: "Ingresos, egresos y proyección cuotas TC", href: "finanzas.html", icon: "account_balance_wallet" },
    { titulo: "Salud", desc: "Cuerpo, ciclo menstrual, mente y energía", href: "salud.html", icon: "favorite" },
    { titulo: "Ocio", desc: "Libros, series y películas (Notion Hub)", href: "ocio.html", icon: "local_library" },
    { titulo: "Gestión emocional", desc: "Barómetro, Protocolo S.T.O.P. y herramientas", href: "gestion-emocional.html", icon: "psychology" },
    { titulo: "Relaciones y límites", desc: "Afirmaciones y frases asertivas CNV", href: "relaciones-y-limites.html", icon: "shield" },
    { titulo: "Desarrollo personal", desc: "Comunicación, autoestima y autoconocimiento", href: "desarrollo-personal.html", icon: "trending_up" },
    { titulo: "Hábitos y disciplina", desc: "Rachas semanales y aprendizaje continuo", href: "habitos-y-disciplina.html", icon: "local_fire_department" },
    { titulo: "Contras AI Studio", desc: "Acceso externo en nueva pestaña", href: "https://contras.ai.studio/", icon: "open_in_new", externo: true },
  ];

  const PREFS_DEFAULT = {
    transicionHormonal: true,
    sobrecargaVFC: true,
    hidratacion: true,
    tensionCervical: true,
    loteCompasivo: true,
    ceroCulpa: true,
    blindajeNocturno: true,
    proteccionLutea: true,
    focoProfundo: false,
  };

  const NOTIFS_DEFAULT = [];

  function leerPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      return raw ? { ...PREFS_DEFAULT, ...JSON.parse(raw) } : { ...PREFS_DEFAULT };
    } catch (e) {
      return { ...PREFS_DEFAULT };
    }
  }

  function guardarPrefs(prefs) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) {}
  }

  function leerNotifs() {
    try {
      const raw = localStorage.getItem(NOTIF_KEY);
      if (raw !== null) return JSON.parse(raw);
    } catch (e) {}
    return [...NOTIFS_DEFAULT];
  }

  function guardarNotifs(lista) {
    try { localStorage.setItem(NOTIF_KEY, JSON.stringify(lista)); } catch (e) {}
  }

  function _hoyIsoART() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function _minActualART(date = new Date()) {
    return date.getHours() * 60 + date.getMinutes();
  }

  function _fmtHora(min) {
    const m = Math.max(0, Math.min(1440, Math.round(Number(min) || 0)));
    if (m === 1440) return "00:00";
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  }

  function _fmtDuracion(min) {
    const total = Math.max(0, Math.round(Number(min) || 0));
    const h = Math.floor(total / 60);
    const m = total % 60;
    if (h === 0) return `${m}m`;
    return m === 0 ? `${h}h` : `${h}h ${m}m`;
  }

  function estaEnBlindajeNocturno(date = new Date(), prefs = leerPrefs()) {
    if (!prefs || !prefs.blindajeNocturno) return false;
    const min = _minActualART(date);
    return min >= 90 && min < 360; // 01:30 a 06:00 AM
  }

  function estaEnVentanaLoteCompasivo(date = new Date()) {
    const min = _minActualART(date);
    return (
      (min >= 570 && min < 600) || // 09:30 - 09:59
      (min >= 840 && min < 870) || // 14:00 - 14:29
      (min >= 1170 && min < 1200)  // 19:30 - 19:59
    );
  }

  function _leerDescartePausa() {
    try {
      const raw = localStorage.getItem(DISMISS_PAUSA_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function _guardarDescartePausa(data) {
    try {
      if (!data) localStorage.removeItem(DISMISS_PAUSA_KEY);
      else localStorage.setItem(DISMISS_PAUSA_KEY, JSON.stringify(data));
    } catch (e) {}
  }

  function _esc(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function _initSidebarColapsable() {
    if (typeof document === "undefined") return;
    const sidebar = document.getElementById("sidebar");
    if (!sidebar) return;

    if (!document.getElementById("ss-sidebar-style")) {
      const style = document.createElement("style");
      style.id = "ss-sidebar-style";
      style.textContent = `
        @media (min-width: 1024px) {
          body.ss-sidebar-collapsed #sidebar { width: 72px !important; padding-left: 0.625rem !important; padding-right: 0.625rem !important; align-items: center; }
          body.ss-sidebar-collapsed #sidebar > div:first-child { justify-content: center; padding-left: 0; padding-right: 0; width: 100%; }
          body.ss-sidebar-collapsed #sidebar > div:first-child > div:nth-child(2) { display: none; }
          body.ss-sidebar-collapsed #sidebar nav { width: 100%; }
          body.ss-sidebar-collapsed #sidebar nav a,
          body.ss-sidebar-collapsed #sidebar a[href*="contras"] { justify-content: center; padding-left: 0.5rem; padding-right: 0.5rem; }
          body.ss-sidebar-collapsed #sidebar nav a span:not(.material-symbols-outlined),
          body.ss-sidebar-collapsed #sidebar a[href*="contras"] span:not(.material-symbols-outlined) { display: none; }
          body.ss-sidebar-collapsed #sidebar > div:last-child { justify-content: center; padding-left: 0; padding-right: 0; }
          body.ss-sidebar-collapsed #sidebar > div:last-child > div:nth-child(2) { display: none; }
          body.ss-sidebar-collapsed main { margin-left: 72px !important; }
        }
      `;
      document.head.appendChild(style);
    }

    const headerRow = sidebar.firstElementChild;
    if (headerRow && !document.getElementById("ss-btn-collapse-sidebar")) {
      const btn = document.createElement("button");
      btn.id = "ss-btn-collapse-sidebar";
      btn.type = "button";
      btn.className = "hidden lg:inline-flex ml-auto p-1.5 rounded-lg text-[#8e8e93] hover:text-white hover:bg-white/[0.06] transition-colors flex-shrink-0";
      btn.title = "Colapsar / expandir barra lateral";
      btn.innerHTML = `<span class="material-symbols-outlined text-[18px]">dock_to_left</span>`;
      btn.addEventListener("click", () => {
        const next = !document.body.classList.contains("ss-sidebar-collapsed");
        document.body.classList.toggle("ss-sidebar-collapsed", next);
        try { localStorage.setItem("asistente_sabry:sidebar_collapsed", next ? "1" : "0"); } catch (e) {}
      });
      headerRow.appendChild(btn);
    }

    try {
      if (localStorage.getItem("asistente_sabry:sidebar_collapsed") === "1") {
        document.body.classList.add("ss-sidebar-collapsed");
      }
    } catch (e) {}
  }

  function _injectShell() {
    if (typeof document === "undefined" || document.getElementById("somatic-shell-root")) return;
    _initSidebarColapsable();

    const root = document.createElement("div");
    root.id = "somatic-shell-root";
    root.innerHTML = `
      <!-- BANNER OFFLINE NO ALARMISTA -->
      <div id="ss-offline-banner" class="hidden fixed top-3 left-1/2 -translate-x-1/2 z-[70] px-4 py-2 rounded-full bg-[#18181d] border border-[#ffb961]/40 text-[#ffb961] text-xs font-semibold shadow-xl flex items-center gap-2">
        <span class="material-symbols-outlined text-[16px]">cloud_off</span>
        <span>Modo de Resguardo Offline · Tus borradores locales siguen protegidos</span>
      </div>

      <!-- BARRA FLOTANTE COMPACTA (BOTTOM RIGHT) -->
      <div id="ss-dock" class="fixed bottom-4 right-4 z-[45] flex items-center gap-1.5 p-1.5 rounded-full bg-[#111115]/95 border border-white/[0.12] backdrop-blur-xl shadow-2xl">
        <button type="button" onclick="window.SomaticShell.abrirSpotlight()" class="px-2.5 py-1.5 rounded-full hover:bg-white/[0.08] text-[#e5e2e1] text-[11px] font-semibold flex items-center gap-1" title="Command Palette (Ctrl + K)">
          <span class="material-symbols-outlined text-[15px] text-[#ff5f52]">search</span>
          <span class="hidden sm:inline">Ctrl+K</span>
        </button>
        <button type="button" onclick="window.SomaticShell.abrirNotificaciones()" class="relative p-1.5 rounded-full hover:bg-white/[0.08] text-[#83da85] flex items-center" title="Notificaciones Somáticas (Ctrl + Shift + N)">
          <span class="material-symbols-outlined text-[17px]">notifications_active</span>
          <span id="ss-notif-badge" class="hidden absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#83da85] text-[#08080a] text-[10px] font-extrabold items-center justify-center">0</span>
        </button>
        <button type="button" onclick="window.SomaticShell.abrirPreferencias()" class="p-1.5 rounded-full hover:bg-white/[0.08] text-[#ffb961] flex items-center" title="Preferencias Somáticas">
          <span class="material-symbols-outlined text-[17px]">tune</span>
        </button>
        <button type="button" onclick="window.SomaticShell.abrirAtajos()" class="p-1.5 rounded-full hover:bg-white/[0.08] text-[#a855f7] flex items-center" title="Atajos & Modo Focus (Ctrl + /)">
          <span class="material-symbols-outlined text-[17px]">keyboard</span>
        </button>
        <button type="button" onclick="if (typeof abrirAccesoRapidoOCR === 'function') abrirAccesoRapidoOCR()" class="px-2.5 py-1.5 rounded-full hover:bg-white/[0.08] text-[#83da85] text-[11px] font-semibold flex items-center gap-1" title="Escanear foto o texto para Notion">
          <span class="material-symbols-outlined text-[16px]">photo_camera</span>
          <span class="hidden sm:inline">Escanear</span>
        </button>
        <button type="button" onclick="window.SomaticShell.abrirExportar()" class="p-1.5 rounded-full hover:bg-white/[0.08] text-[#38bdf8] flex items-center" title="Exportar Resumen">
          <span class="material-symbols-outlined text-[17px]">ios_share</span>
        </button>
        <button id="ss-btn-sync" type="button" onclick="window.AsistenteAuth && window.AsistenteAuth.abrirModalSync()" class="relative p-1.5 rounded-full hover:bg-white/[0.08] text-[#83da85] flex items-center" title="Estado de sincronización con Notion">
          <span id="ss-sync-icon" class="material-symbols-outlined text-[17px]">cloud_done</span>
          <span id="ss-sync-badge" class="hidden absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#ff5f52] text-white text-[10px] font-extrabold items-center justify-center">0</span>
        </button>
      </div>

      <!-- TOAST CONFIRMACIÓN RÁPIDA (MARGEN INFERIOR DERECHO) -->
      <div id="ss-toast-confirm" class="hidden fixed bottom-16 right-4 z-[56] max-w-[calc(100vw-2rem)] rounded-xl bg-[#111115]/95 border border-[#83da85]/50 px-4 py-2.5 shadow-2xl backdrop-blur-xl text-[12px] font-bold text-[#83da85]"></div>

      <!-- TOAST FLOTANTE ALERTA SIN PAUSA (MARGEN INFERIOR DERECHO) -->
      <div id="ss-toast-pausa" class="hidden fixed bottom-16 right-4 z-[55] w-80 max-w-[calc(100vw-2rem)] rounded-2xl bg-[#111115]/95 border border-[#83da85]/40 p-4 shadow-2xl backdrop-blur-xl space-y-2.5">
        <div class="flex items-start justify-between gap-2">
          <div>
            <span class="text-[10px] font-bold tracking-widest text-[#83da85] uppercase">CERO URGENCIA • BIOLÓGICA</span>
            <p class="text-[13px] font-extrabold text-white mt-0.5">2h+ continuas sin pausa detectadas</p>
          </div>
          <button type="button" onclick="window.SomaticShell._descartarToastPausa()" class="p-1 rounded-full hover:bg-white/10 text-[#8e8e93]" title="Cerrar aviso">
            <span class="material-symbols-outlined text-[16px]">close</span>
          </button>
        </div>
        <p id="ss-toast-pausa-desc" class="text-[12px] text-[#a1a1aa] leading-snug"></p>
        <div class="flex items-center gap-2 pt-0.5">
          <button type="button" onclick="window.SomaticShell.agregarPausa15Min()" class="flex-1 py-1.5 px-2.5 rounded-xl bg-[#83da85] hover:bg-[#83da85]/90 text-[#08080a] text-[11px] font-extrabold transition-all">Agregar pausa 15m</button>
          <button type="button" onclick="window.SomaticShell.abrirMiniPausa60s()" class="py-1.5 px-2.5 rounded-xl bg-[#18181d] hover:bg-white/[0.08] border border-white/[0.12] text-white text-[11px] font-bold transition-all">Mini Pausa 60s</button>
        </div>
      </div>

      <!-- COMMAND PALETTE SPOTLIGHT (CTRL + K) -->
      <div id="ss-modal-spotlight" class="fixed inset-0 z-[65] hidden items-start justify-center bg-black/75 backdrop-blur-sm p-4 pt-20" onclick="window.SomaticShell.cerrarTodo()">
        <div class="w-full max-w-xl rounded-2xl bg-[#111115] border border-white/[0.12] shadow-2xl overflow-hidden" onclick="event.stopPropagation()">
          <div class="flex items-center gap-3 px-4 py-3.5 border-b border-white/[0.08]">
            <span class="material-symbols-outlined text-[#ff5f52] text-[20px]">search</span>
            <input id="ss-spotlight-input" type="text" placeholder="Ir a módulo o ejecutar acción (Ctrl + K)..." class="w-full bg-transparent text-white text-[14px] outline-none placeholder-[#8e8e93]" oninput="window.SomaticShell._filtrarSpotlight()" />
            <span class="text-[10px] text-[#8e8e93] px-2 py-0.5 rounded bg-white/[0.06]">ESC</span>
          </div>
          <div id="ss-spotlight-list" class="max-h-80 overflow-y-auto p-2 space-y-1"></div>
        </div>
      </div>

      <!-- DRAWER DE NOTIFICACIONES SOMÁTICAS (CTRL + SHIFT + N) -->
      <div id="ss-drawer-notifs" class="fixed inset-0 z-[65] hidden justify-end bg-black/65 backdrop-blur-sm" onclick="window.SomaticShell.cerrarTodo()">
        <div class="w-full max-w-md h-full bg-[#0c0c0f] border-l border-white/[0.1] p-5 flex flex-col gap-4 overflow-y-auto" onclick="event.stopPropagation()">
          <div class="flex items-center justify-between">
            <div>
              <span class="text-[10px] font-bold tracking-widest text-[#83da85] uppercase">CERO URGENCIA • HOMEOSTASIS</span>
              <h3 class="text-lg font-extrabold text-white">Notificaciones Somáticas</h3>
            </div>
            <button type="button" onclick="window.SomaticShell.cerrarTodo()" class="p-1.5 rounded-full hover:bg-white/10 text-[#8e8e93]">
              <span class="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>

          <div class="flex items-center justify-between p-3 rounded-xl bg-[#18181d] border border-white/[0.06]">
            <div>
              <p class="text-[13px] font-bold text-white">Modo Foco Profundo Somático</p>
              <p class="text-[11px] text-[#8e8e93]">Pausa avisos no biológicos</p>
            </div>
            <input id="ss-toggle-foco-drawer" type="checkbox" class="w-4 h-4 accent-[#83da85]" onchange="window.SomaticShell._toggleFocoDrawer(this.checked)" />
          </div>

          <div id="ss-notif-filtros" class="flex flex-wrap gap-1.5"></div>
          <div id="ss-notif-body" class="flex-1 space-y-2.5"></div>
          <div id="ss-mini-pausa-panel" class="hidden rounded-2xl p-4 bg-[#18181d] border border-[#83da85]/25 text-center space-y-3"></div>

          <div class="pt-3 border-t border-white/[0.08] flex items-center justify-between text-xs">
            <button type="button" onclick="window.SomaticShell.abrirPreferencias()" class="text-[#ffb961] hover:underline font-semibold">Preferencias somáticas</button>
            <button type="button" onclick="window.SomaticShell._limpiarNotifs()" class="text-[#8e8e93] hover:text-white">Marcar todo en calma</button>
          </div>
        </div>
      </div>

      <!-- MODAL PREFERENCIAS SOMÁTICAS -->
      <div id="ss-modal-prefs" class="fixed inset-0 z-[65] hidden items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto" onclick="window.SomaticShell.cerrarTodo()">
        <div class="w-full max-w-lg rounded-2xl bg-[#111115] border border-white/[0.12] p-6 my-8 space-y-4 shadow-2xl" onclick="event.stopPropagation()">
          <div class="flex items-center justify-between">
            <div>
              <span class="text-[10px] font-bold tracking-widest text-[#ffb961] uppercase">GUARDIÁN DEL SISTEMA NERVIOSO</span>
              <h3 class="text-lg font-extrabold text-white">Preferencias de Alertas Somáticas</h3>
            </div>
            <button type="button" onclick="window.SomaticShell.cerrarTodo()" class="p-1.5 rounded-full hover:bg-white/10 text-[#8e8e93]">
              <span class="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
          <div id="ss-prefs-list" class="space-y-2.5 max-h-80 overflow-y-auto pr-1"></div>
          <div class="flex justify-end gap-2 pt-2">
            <button type="button" onclick="window.SomaticShell.cerrarTodo()" class="px-4 py-2 rounded-xl bg-[#83da85] text-[#08080a] text-xs font-bold">Listo (Esc)</button>
          </div>
        </div>
      </div>

      <!-- MODAL ATAJOS & MODO FOCUS -->
      <div id="ss-modal-atajos" class="fixed inset-0 z-[65] hidden items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto" onclick="window.SomaticShell.cerrarTodo()">
        <div class="w-full max-w-md rounded-2xl bg-[#111115] border border-white/[0.12] p-6 space-y-4 shadow-2xl" onclick="event.stopPropagation()">
          <div class="flex items-center justify-between">
            <h3 class="text-lg font-extrabold text-white">Atajos &amp; Modo Focus</h3>
            <button type="button" onclick="window.SomaticShell.cerrarTodo()" class="p-1.5 rounded-full hover:bg-white/10 text-[#8e8e93]">
              <span class="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
          <div class="space-y-2 text-[13px]">
            <div class="flex justify-between p-2.5 rounded-lg bg-[#18181d]"><span class="text-[#a1a1aa]">Command Palette Spotlight</span><kbd class="px-2 py-0.5 rounded bg-white/10 text-white text-xs">Ctrl + K</kbd></div>
            <div class="flex justify-between p-2.5 rounded-lg bg-[#18181d]"><span class="text-[#a1a1aa]">Notificaciones Somáticas</span><kbd class="px-2 py-0.5 rounded bg-white/10 text-white text-xs">Ctrl + Shift + N</kbd></div>
            <div class="flex justify-between p-2.5 rounded-lg bg-[#18181d]"><span class="text-[#a1a1aa]">Atajos &amp; Focus</span><kbd class="px-2 py-0.5 rounded bg-white/10 text-white text-xs">Ctrl + /</kbd></div>
            <div class="flex justify-between p-2.5 rounded-lg bg-[#18181d]"><span class="text-[#a1a1aa]">Guardar modal activo</span><kbd class="px-2 py-0.5 rounded bg-white/10 text-white text-xs">Ctrl + ↵</kbd></div>
            <div class="flex justify-between p-2.5 rounded-lg bg-[#18181d]"><span class="text-[#a1a1aa]">Cerrar capa activa</span><kbd class="px-2 py-0.5 rounded bg-white/10 text-white text-xs">Esc</kbd></div>
          </div>
          <div class="space-y-2 pt-2 border-t border-white/[0.08]">
            <p class="text-[11px] font-bold text-[#a855f7] uppercase tracking-wider">Preset de Ritmo Actual</p>
            <div class="grid grid-cols-3 gap-2" id="ss-focus-presets"></div>
          </div>
        </div>
      </div>

      <!-- MODAL EXPORTAR -->
      <div id="ss-modal-exportar" class="fixed inset-0 z-[65] hidden items-center justify-center bg-black/75 backdrop-blur-sm p-4" onclick="window.SomaticShell.cerrarTodo()">
        <div class="w-full max-w-md rounded-2xl bg-[#111115] border border-white/[0.12] p-6 space-y-4 shadow-2xl" onclick="event.stopPropagation()">
          <div class="flex items-center justify-between">
            <h3 class="text-lg font-extrabold text-white">Centro de Exportación</h3>
            <button type="button" onclick="window.SomaticShell.cerrarTodo()" class="p-1.5 rounded-full hover:bg-white/10 text-[#8e8e93]">
              <span class="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
          <p class="text-[13px] text-[#a1a1aa]">Generá un resumen limpio de esta vista en Markdown o imprimí en PDF A4 sin exponer tokens locales.</p>
          <div class="flex gap-2.5">
            <button type="button" onclick="window.SomaticShell._copiarMarkdown()" class="flex-1 py-2.5 px-3 rounded-xl bg-[#1c1c1f] hover:bg-[#232326] text-white text-xs font-bold">Copiar Markdown</button>
            <button type="button" onclick="window.print()" class="flex-1 py-2.5 px-3 rounded-xl bg-[#38bdf8] text-[#08080a] text-xs font-bold">Imprimir / PDF (Ctrl+P)</button>
          </div>
          <p id="ss-export-msg" class="text-[12px] text-[#83da85] hidden"></p>
        </div>
      </div>

      <!-- MODAL TOKEN GITHUB (GLOBAL) -->
      <div id="ss-modal-token" class="fixed inset-0 z-[90] hidden items-center justify-center bg-black/75 backdrop-blur-sm p-4" onclick="window.SomaticShell.cerrarTodo()">
        <div class="w-full max-w-md rounded-2xl bg-[#111115] border border-white/[0.12] p-6 space-y-4 shadow-2xl" onclick="event.stopPropagation()">
          <div class="flex items-center justify-between">
            <div>
              <span class="text-[10px] font-bold tracking-widest text-[#ffb961] uppercase">ESCRITURA EN NOTION</span>
              <h3 class="text-lg font-extrabold text-white">Token de GitHub (PAT)</h3>
            </div>
            <button type="button" onclick="window.SomaticShell.cerrarTodo()" class="p-1.5 rounded-full hover:bg-white/10 text-[#8e8e93]">
              <span class="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
          <p class="text-[12px] text-[#a1a1aa] leading-relaxed">Se guarda únicamente en el <code class="text-white">localStorage</code> de este dispositivo para disparar acciones hacia Notion.</p>
          <p id="ss-token-status" class="text-[12px] font-semibold"></p>
          <div class="space-y-2.5">
            <input id="ss-token-input" type="password" placeholder="github_pat_..." class="w-full bg-[#1c1c1f] border border-[#232326] rounded-xl px-3 py-2.5 text-white text-[13px] focus:outline-none focus:border-[#ffb961]" />
            <div class="flex gap-2">
              <button type="button" onclick="window.SomaticShell.guardarToken()" class="flex-1 py-2.5 px-3 rounded-xl bg-[#ffb961] hover:bg-[#ffb961]/90 text-[#2b1700] text-xs font-extrabold">Guardar token</button>
              <button id="ss-token-btn-borrar" type="button" onclick="window.SomaticShell.borrarToken()" class="hidden py-2.5 px-3 rounded-xl bg-[#1c1c1f] hover:bg-[#232326] border border-white/[0.1] text-[#ff5f52] text-xs font-bold">Borrar</button>
            </div>
          </div>
          <p id="ss-token-msg" class="text-[12px] hidden"></p>
        </div>
      </div>
    `;
    document.body.appendChild(root);
  }

  let _notifFiltro = "Todas";
  let _boxTimer = null;
  let _boxSegundos = 60;
  let _notionSyncErrorMsg = "";
  let _notionSyncEnCurso = false;

  const SomaticShell = {
    cerrarTodo() {
      ["ss-modal-spotlight", "ss-drawer-notifs", "ss-modal-prefs", "ss-modal-atajos", "ss-modal-exportar", "ss-modal-token", "ss-modal-cuenta", "ss-modal-sync"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) { el.classList.add("hidden"); el.classList.remove("flex"); }
      });
      if (_boxTimer) { clearInterval(_boxTimer); _boxTimer = null; }
    },
    abrirSpotlight() {
      _injectShell();
      this.cerrarTodo();
      const m = document.getElementById("ss-modal-spotlight");
      m.classList.remove("hidden"); m.classList.add("flex");
      const inp = document.getElementById("ss-spotlight-input");
      inp.value = "";
      this._filtrarSpotlight();
      setTimeout(() => inp.focus(), 30);
    },
    _filtrarSpotlight() {
      const q = (document.getElementById("ss-spotlight-input").value || "").trim().toLowerCase();
      const acciones = [
        { titulo: "Notificaciones Somáticas (Ctrl+Shift+N)", desc: "Abrir feed calmo o Mini Pausa 60s", icon: "notifications_active", fn: "window.SomaticShell.abrirNotificaciones()" },
        { titulo: "Preferencias de Alertas Somáticas", desc: "Cero Culpa, Blindaje Nocturno, Protección Lútea", icon: "tune", fn: "window.SomaticShell.abrirPreferencias()" },
        { titulo: "Atajos de Teclado & Modo Focus", desc: "Cheat sheet y presets de energía", icon: "keyboard", fn: "window.SomaticShell.abrirAtajos()" },
        { titulo: "Centro de Exportación", desc: "Copiar Markdown o imprimir PDF A4", icon: "ios_share", fn: "window.SomaticShell.abrirExportar()" },
        { titulo: "Sincronización y Pendientes", desc: "Estado en tiempo real y cola offline", icon: "cloud_done", fn: "window.AsistenteAuth && window.AsistenteAuth.abrirModalSync()" },
        { titulo: "Cuenta, Dispositivos & Cambiar PIN", desc: "Seguridad, dispositivos registrados y cerrar sesión", icon: "manage_accounts", fn: "window.AsistenteAuth && window.AsistenteAuth.abrirCuenta()" },
      ];
      const mods = MODULOS_NAVEGACION.filter((m) => !q || m.titulo.toLowerCase().includes(q) || m.desc.toLowerCase().includes(q));
      const acts = acciones.filter((a) => !q || a.titulo.toLowerCase().includes(q) || a.desc.toLowerCase().includes(q));
      const cont = document.getElementById("ss-spotlight-list");
      const htmlMods = mods.map((m) => `
        <a href="${_esc(m.href)}" ${m.externo ? 'target="_blank" rel="noopener"' : ""} class="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.06] transition-all">
          <span class="material-symbols-outlined text-[18px] text-[#ff5f52]">${_esc(m.icon)}</span>
          <div class="min-w-0">
            <p class="text-[13px] font-bold text-white">${_esc(m.titulo)}</p>
            <p class="text-[11px] text-[#8e8e93] truncate">${_esc(m.desc)}</p>
          </div>
        </a>`).join("");
      const htmlActs = acts.map((a) => `
        <button type="button" onclick="${a.fn}" class="w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white/[0.06] transition-all">
          <span class="material-symbols-outlined text-[18px] text-[#83da85]">${_esc(a.icon)}</span>
          <div class="min-w-0">
            <p class="text-[13px] font-bold text-white">${_esc(a.titulo)}</p>
            <p class="text-[11px] text-[#8e8e93] truncate">${_esc(a.desc)}</p>
          </div>
        </button>`).join("");
      cont.innerHTML = htmlMods + htmlActs || `<p class="text-center text-xs text-[#8e8e93] py-6">Sin coincidencias para "${_esc(q)}"</p>`;
    },
    abrirNotificaciones() {
      _injectShell();
      this.cerrarTodo();
      const d = document.getElementById("ss-drawer-notifs");
      d.classList.remove("hidden"); d.classList.add("flex");
      document.getElementById("ss-toggle-foco-drawer").checked = Boolean(leerPrefs().focoProfundo);
      this._renderNotifs();
    },
    _toggleFocoDrawer(activo) {
      const p = leerPrefs();
      p.focoProfundo = Boolean(activo);
      guardarPrefs(p);
      this._renderNotifs();
    },
    _setFiltroNotif(cat) {
      _notifFiltro = cat;
      this._renderNotifs();
    },
    _descartarNotif(id) {
      if (id === PAUSA_NOTIF_ID) {
        const cur = leerNotifs().find((n) => n.id === PAUSA_NOTIF_ID);
        _guardarDescartePausa({
          fecha: _hoyIsoART(),
          blockCount: cur && cur.meta ? Number(cur.meta.blockCount || 0) : 0,
          firma: cur && cur.meta ? cur.meta.firma : "",
        });
        const t = document.getElementById("ss-toast-pausa");
        if (t) t.classList.add("hidden");
      }
      if (id === CERVICAL_NOTIF_ID || id === HIDRATACION_NOTIF_ID) {
        try {
          const timers = JSON.parse(localStorage.getItem(TIMERS_KEY) || "{}");
          if (id === CERVICAL_NOTIF_ID) timers.lastCervicalMs = Date.now();
          if (id === HIDRATACION_NOTIF_ID) timers.lastHydrationMs = Date.now();
          localStorage.setItem(TIMERS_KEY, JSON.stringify(timers));
        } catch (e) {}
      }
      const lista = leerNotifs().filter((n) => n.id !== id);
      guardarNotifs(lista);
      this._renderNotifs();
      this._actualizarBadgeNotifs();
    },
    _descartarToastPausa() {
      const t = document.getElementById("ss-toast-pausa");
      if (t) t.classList.add("hidden");
      const cur = leerNotifs().find((n) => n.id === PAUSA_NOTIF_ID);
      _guardarDescartePausa({
        fecha: _hoyIsoART(),
        blockCount: cur && cur.meta ? Number(cur.meta.blockCount || 0) : 0,
        firma: cur && cur.meta ? cur.meta.firma : "",
      });
    },
    _limpiarNotifs() {
      const cur = leerNotifs().find((n) => n.id === PAUSA_NOTIF_ID);
      if (cur) {
        _guardarDescartePausa({
          fecha: _hoyIsoART(),
          blockCount: cur.meta ? Number(cur.meta.blockCount || 0) : 0,
          firma: cur.meta ? cur.meta.firma : "",
        });
      }
      const t = document.getElementById("ss-toast-pausa");
      if (t) t.classList.add("hidden");
      guardarNotifs([]);
      this._renderNotifs();
      this._actualizarBadgeNotifs();
    },
    _actualizarBadgeNotifs() {
      const badge = document.getElementById("ss-notif-badge");
      if (!badge) return;
      const prefs = leerPrefs();
      const cnt = leerNotifs().filter((n) => !prefs.focoProfundo || n.cat === "Biológicas").length;
      badge.textContent = String(cnt);
      badge.classList.toggle("hidden", cnt === 0);
      badge.classList.toggle("inline-flex", cnt > 0);
    },
    sincronizarAlertaSinPausa(info, opts = {}) {
      const hoy = _hoyIsoART();
      if (opts.fecha && opts.fecha !== hoy) return;

      const prefs = leerPrefs();
      const lista = leerNotifs();
      const sinPausa = lista.filter((n) => n.id !== PAUSA_NOTIF_ID);

      if (!prefs.sobrecargaVFC || !info || !info.alerta) {
        if (sinPausa.length !== lista.length) {
          guardarNotifs(sinPausa);
        }
        if (!info || !info.alerta) _guardarDescartePausa(null);
        const toast = document.getElementById("ss-toast-pausa");
        if (toast) toast.classList.add("hidden");
        this._actualizarBadgeNotifs();
        const drawer = document.getElementById("ss-drawer-notifs");
        if (drawer && !drawer.classList.contains("hidden")) this._renderNotifs();
        return;
      }

      const blockCount = Number(info.blockCount || 0);
      const firma = `${hoy}|${blockCount}|${info.maxContinuoMin}|${info.tramoFinMin}`;
      const desc = _leerDescartePausa();
      if (desc && desc.fecha === hoy && blockCount <= Number(desc.blockCount || 0) && desc.firma === firma) {
        return;
      }
      if (desc && (desc.fecha !== hoy || blockCount > Number(desc.blockCount || 0))) {
        _guardarDescartePausa(null);
      }

      const tramoTxt = `${_fmtHora(info.tramoInicioMin)} - ${_fmtHora(info.tramoFinMin)}`;
      const durTxt = _fmtDuracion(info.maxContinuoMin);
      const notif = {
        id: PAUSA_NOTIF_ID,
        cat: "Biológicas",
        hora: tramoTxt,
        titulo: `Llevás ${durTxt} continuas sin pausa`,
        detalle: "Basado en bloques activos de hoy (umbral ≥ 120 min).",
        meta: {
          tramoInicioMin: info.tramoInicioMin,
          tramoFinMin: info.tramoFinMin,
          maxContinuoMin: info.maxContinuoMin,
          blockCount,
          firma,
        },
      };

      guardarNotifs([notif, ...sinPausa]);
      this._actualizarBadgeNotifs();

      const toast = document.getElementById("ss-toast-pausa");
      const toastDesc = document.getElementById("ss-toast-pausa-desc");
      if (toastDesc) {
        toastDesc.textContent = `Tramo ${_fmtHora(info.tramoInicioMin)} a ${_fmtHora(info.tramoFinMin)} · ${durTxt} de trabajo continuo`;
      }
      if (toast) {
        if (estaEnBlindajeNocturno(new Date(), prefs)) {
          toast.classList.add("hidden");
        } else {
          toast.classList.remove("hidden");
        }
      }

      const drawer = document.getElementById("ss-drawer-notifs");
      if (drawer && !drawer.classList.contains("hidden")) this._renderNotifs();
    },
    evaluarSnapshotTiempoReal(ahoraDate = new Date()) {
      try {
        const raw = localStorage.getItem(TB_SNAPSHOT_KEY);
        if (!raw) return;
        const snap = JSON.parse(raw);
        const hoy = _hoyIsoART();
        if (!snap || snap.fecha !== hoy || !Array.isArray(snap.blocks)) return;
        const evalFn = global.evaluarAlertaSinPausaDetallada || (typeof evaluarAlertaSinPausaDetallada === "function" ? evaluarAlertaSinPausaDetallada : null);
        if (!evalFn) return;

        const ahoraMin = _minActualART(ahoraDate);
        const enCurso = snap.blocks
          .filter((b) => Number(b.inicio_min) < ahoraMin)
          .map((b) => ({ ...b, fin_min: Math.min(Number(b.fin_min), ahoraMin) }))
          .filter((b) => b.fin_min > Number(b.inicio_min));

        const resReal = evalFn(enCurso);
        const resPlan = evalFn(snap.blocks);
        const elegido = resReal.alerta ? resReal : resPlan;
        this.sincronizarAlertaSinPausa({ ...elegido, blockCount: snap.blocks.length }, { fecha: hoy });
      } catch (e) {}
    },
    _mostrarConfirmPausa(texto) {
      const el = document.getElementById("ss-toast-confirm");
      if (!el) return;
      el.textContent = texto;
      el.classList.remove("hidden");
      setTimeout(() => {
        const cur = document.getElementById("ss-toast-confirm");
        if (cur) cur.classList.add("hidden");
      }, 3500);
    },
    agregarPausa15Min() {
      const notif = leerNotifs().find((n) => n.id === PAUSA_NOTIF_ID);
      const tramoFinMin = notif && notif.meta && Number.isFinite(Number(notif.meta.tramoFinMin))
        ? Number(notif.meta.tramoFinMin)
        : Math.floor(_minActualART() / 15) * 15;
      let ini = Math.max(0, Math.min(1425, Math.round(tramoFinMin / 15) * 15));
      let fin = Math.min(1440, ini + 15);

      const toast = document.getElementById("ss-toast-pausa");
      if (toast) toast.classList.add("hidden");

      if (typeof global.insertarPausa15MinDesdeAlerta === "function") {
        global.insertarPausa15MinDesdeAlerta(ini);
        return;
      }

      const hoy = _hoyIsoART();
      try {
        const rawSnap = JSON.parse(localStorage.getItem(TB_SNAPSHOT_KEY) || "null");
        const bloquesSnap = rawSnap && rawSnap.fecha === hoy && Array.isArray(rawSnap.blocks) ? rawSnap.blocks : [];
        const buscarFn = global.buscarProximoHuecoLibre15 || (typeof buscarProximoHuecoLibre15 === "function" ? buscarProximoHuecoLibre15 : null);
        if (buscarFn) {
          const slot = buscarFn(bloquesSnap, ini, 15);
          ini = slot.inicio_min;
          fin = slot.fin_min;
        } else {
          for (let cand = ini; cand <= 1425; cand += 15) {
            const hay = bloquesSnap.some((b) => Number(b.inicio_min) < cand + 15 && Number(b.fin_min) > cand);
            if (!hay) { ini = cand; fin = Math.min(1440, cand + 15); break; }
          }
        }
      } catch (e) {}

      const nuevo = {
        id: `tb-loc-${Date.now()}`,
        titulo: "☕ Pausa",
        fecha: hoy,
        inicio_min: ini,
        fin_min: fin,
        origen: "Manual",
        completado: false,
      };
      try {
        const rawTB = JSON.parse(localStorage.getItem("asistente_sabry:time_blocks_v1") || '{"items":[]}');
        const items = Array.isArray(rawTB.items) ? rawTB.items : [];
        items.push(nuevo);
        localStorage.setItem("asistente_sabry:time_blocks_v1", JSON.stringify({ items: items.slice(-150) }));

        const rawSnap = JSON.parse(localStorage.getItem(TB_SNAPSHOT_KEY) || "null");
        if (rawSnap && rawSnap.fecha === hoy && Array.isArray(rawSnap.blocks)) {
          rawSnap.blocks.push(nuevo);
          localStorage.setItem(TB_SNAPSHOT_KEY, JSON.stringify(rawSnap));
        }
      } catch (e) {}

      const tk = this._leerToken();
      if (tk && typeof construirSolicitudNotionWrite === "function") {
        const { url, options } = construirSolicitudNotionWrite(GITHUB_OWNER, GITHUB_REPO, "crear_time_block", {
          titulo: "☕ Pausa",
          fecha: hoy,
          inicio_min: ini,
          fin_min: fin,
          origen: "Manual",
        }, tk);
        if (typeof fetch === "function") fetch(url, options).catch(() => {});
      }

      this._mostrarConfirmPausa(`☕ Pausa guardada de ${_fmtHora(ini)} a ${_fmtHora(fin)}`);
      this.evaluarSnapshotTiempoReal();
    },
    sincronizarPreferenciasBiologicas(ahoraDate = new Date()) {
      const prefs = leerPrefs();
      const hoy = _hoyIsoART();
      const ahoraMs = ahoraDate.getTime();
      const enBlindaje = estaEnBlindajeNocturno(ahoraDate, prefs);
      const permiteDisparoAuto = !enBlindaje && (!prefs.loteCompasivo || estaEnVentanaLoteCompasivo(ahoraDate));

      let ciclo = null;
      try { ciclo = JSON.parse(localStorage.getItem(CICLO_SNAPSHOT_KEY) || "null"); } catch (e) {}

      let timers = {};
      try { timers = JSON.parse(localStorage.getItem(TIMERS_KEY) || "{}"); } catch (e) {}
      let timersDirty = false;
      if (!Number.isFinite(Number(timers.lastCervicalMs))) { timers.lastCervicalMs = ahoraMs; timersDirty = true; }
      if (!Number.isFinite(Number(timers.lastHydrationMs))) { timers.lastHydrationMs = ahoraMs; timersDirty = true; }
      if (timersDirty) {
        try { localStorage.setItem(TIMERS_KEY, JSON.stringify(timers)); } catch (e) {}
      }

      const existentes = leerNotifs();
      const mapExist = new Map(existentes.map((n) => [n.id, n]));
      const idsControlados = new Set([TRANSICION_NOTIF_ID, PROTECCION_LUTEA_NOTIF_ID, CERVICAL_NOTIF_ID, HIDRATACION_NOTIF_ID, "n-bio-1"]);
      const base = existentes.filter((n) => !idsControlados.has(n.id));
      const nuevas = [];

      // 1. Transición Hormonal (1 día antes de Fase Lútea)
      const proxLower = (ciclo && ciclo.proximaFase ? String(ciclo.proximaFase) : "").toLowerCase();
      if (prefs.transicionHormonal && ciclo && (proxLower.includes("lútea") || proxLower.includes("lutea")) && Number(ciclo.diasHastaProxima) === 1) {
        nuevas.push({
          id: TRANSICION_NOTIF_ID,
          cat: "Biológicas",
          hora: "Mañana",
          titulo: "Mañana inicia tu Fase Lútea",
          detalle: "Transición hormonal en 1 día — bajá un cambio y priorizá descanso.",
        });
      }

      // 2. Protección Fase Lútea (energía < 60% o disponibilidad Baja / Resguardo)
      if (prefs.proteccionLutea && ciclo && (Number(ciclo.energiaPct) < 60 || ciclo.disponibilidad === "Baja / Resguardo")) {
        nuevas.push({
          id: PROTECCION_LUTEA_NOTIF_ID,
          cat: "Biológicas",
          hora: "Energía < 60%",
          titulo: "Protección Fase Lútea activa",
          detalle: "Energía estimada baja — priorizá máximo 3 focos livianos hoy.",
        });
      }

      // 3. Tensión Cervical & Postura (cada 90 min)
      if (prefs.tensionCervical) {
        const yaExiste = mapExist.get(CERVICAL_NOTIF_ID);
        let tb90 = false;
        try {
          const snap = JSON.parse(localStorage.getItem(TB_SNAPSHOT_KEY) || "null");
          const evalFn = global.evaluarAlertaSinPausaDetallada || (typeof evaluarAlertaSinPausaDetallada === "function" ? evaluarAlertaSinPausaDetallada : null);
          if (snap && snap.fecha === hoy && Array.isArray(snap.blocks) && evalFn) {
            tb90 = evalFn(snap.blocks, 90).alerta;
          }
        } catch (e) {}
        const elapsed90 = (ahoraMs - Number(timers.lastCervicalMs)) >= 90 * 60000;
        if (yaExiste || (permiteDisparoAuto && (elapsed90 || tb90))) {
          nuevas.push(yaExiste || {
            id: CERVICAL_NOTIF_ID,
            cat: "Biológicas",
            hora: "Cada 90m",
            titulo: "Pausa cervical & postura",
            detalle: "Soltá hombros, girá el cuello suave y estirá la espalda 1 minuto.",
          });
        }
      }

      // 4. Hidratación & Enraizamiento (cada 120 min)
      if (prefs.hidratacion) {
        const yaExiste = mapExist.get(HIDRATACION_NOTIF_ID);
        const elapsed120 = (ahoraMs - Number(timers.lastHydrationMs)) >= 120 * 60000;
        if (yaExiste || (permiteDisparoAuto && elapsed120)) {
          nuevas.push(yaExiste || {
            id: HIDRATACION_NOTIF_ID,
            cat: "Biológicas",
            hora: "Cada 2h",
            titulo: "Hidratación & enraizamiento",
            detalle: "Tomá un vaso de agua y apoyá los pies firmes en el suelo.",
          });
        }
      }

      guardarNotifs([...base, ...nuevas]);
      this._actualizarBadgeNotifs();
      const drawer = document.getElementById("ss-drawer-notifs");
      if (drawer && !drawer.classList.contains("hidden")) this._renderNotifs();
    },
    obtenerPendientesNotion() {
      const pendientes = [];
      try {
        const rawTB = JSON.parse(localStorage.getItem(TB_SYNC_BACKUP_KEY) || "[]");
        if (Array.isArray(rawTB)) {
          rawTB.forEach((it) => {
            if (it && it.accion && it.payload) {
              pendientes.push({
                tipo: "tb",
                id: it.blockId,
                label: it.titulo || "Bloque Time Blocking",
                accion: it.accion,
                payload: it.payload,
              });
            }
          });
        }
      } catch (e) {}

      try {
        const rawEmo = JSON.parse(localStorage.getItem(EMO_DRAFT_KEY) || "[]");
        if (Array.isArray(rawEmo)) {
          rawEmo.forEach((it, idx) => {
            if (it && it.nombre) {
              const { creado_en, ...payload } = it;
              pendientes.push({
                tipo: "emo",
                idx,
                creado_en: creado_en || "",
                label: it.nombre || "Mini Pausa Somática 60s",
                accion: "crear_registro_emocional",
                payload,
              });
            }
          });
        }
      } catch (e) {}

      try {
        const rawFoco = JSON.parse(localStorage.getItem(FOCO_STORAGE_KEY) || "null");
        if (rawFoco && rawFoco.dirty && rawFoco.intencion) {
          pendientes.push({
            tipo: "foco",
            label: "Foco & Intención Diaria",
            accion: "guardar_foco_diario",
            payload: {
              page_id: rawFoco.page_id || "",
              fecha: rawFoco.fecha || _hoyIsoART(),
              intencion: rawFoco.intencion,
              fase_ciclo: rawFoco.fase_ciclo || "Lútea",
              dia_ciclo: rawFoco.dia_ciclo || "",
              disponibilidad: rawFoco.disponibilidad || "Moderada / Estable",
              modo_focus: Boolean(rawFoco.modoFocus),
              prioridades: Array.isArray(rawFoco.prioridades) ? rawFoco.prioridades : [],
            },
          });
        }
      } catch (e) {}

      return pendientes;
    },
    sincronizarEstadoNotion() {
      const pendientes = this.obtenerPendientesNotion();
      const lista = leerNotifs().filter((n) => n.id !== NOTION_SYNC_NOTIF_ID && n.id !== "n-notion-1");

      if (pendientes.length === 0) {
        _notionSyncErrorMsg = "";
        guardarNotifs(lista);
      } else {
        const resumen = pendientes.slice(0, 3).map((p) => p.label).join(", ");
        const extra = pendientes.length > 3 ? ` y ${pendientes.length - 3} más` : "";
        const notif = {
          id: NOTION_SYNC_NOTIF_ID,
          cat: "Notion Sync",
          hora: `${pendientes.length} pendiente${pendientes.length > 1 ? "s" : ""}`,
          titulo: `${pendientes.length} cambio${pendientes.length > 1 ? "s" : ""} sin sincronizar con Notion`,
          detalle: `Pendientes locales: ${resumen}${extra}.`,
          meta: { count: pendientes.length },
        };
        guardarNotifs([notif, ...lista]);
      }

      this._actualizarBadgeNotifs();
      const drawer = document.getElementById("ss-drawer-notifs");
      if (drawer && !drawer.classList.contains("hidden")) this._renderNotifs();
    },
    _removerPendienteLocal(item) {
      if (!item) return;
      try {
        if (item.tipo === "tb") {
          const rawTB = JSON.parse(localStorage.getItem(TB_SYNC_BACKUP_KEY) || "[]");
          const filtrado = Array.isArray(rawTB) ? rawTB.filter((x) => x.blockId !== item.id) : [];
          localStorage.setItem(TB_SYNC_BACKUP_KEY, JSON.stringify(filtrado));
        } else if (item.tipo === "emo") {
          const rawEmo = JSON.parse(localStorage.getItem(EMO_DRAFT_KEY) || "[]");
          if (Array.isArray(rawEmo)) {
            const idx = rawEmo.findIndex((x) => x && x.nombre === item.payload.nombre && (x.creado_en || "") === (item.creado_en || ""));
            if (idx >= 0) rawEmo.splice(idx, 1);
            localStorage.setItem(EMO_DRAFT_KEY, JSON.stringify(rawEmo));
          }
        } else if (item.tipo === "foco") {
          const rawFoco = JSON.parse(localStorage.getItem(FOCO_STORAGE_KEY) || "null");
          if (rawFoco) {
            rawFoco.dirty = false;
            localStorage.setItem(FOCO_STORAGE_KEY, JSON.stringify(rawFoco));
          }
        }
      } catch (e) {}
    },
    async reintentarPendientesNotion(opts = {}) {
      if (_notionSyncEnCurso) return;
      const pendientes = this.obtenerPendientesNotion();
      if (pendientes.length === 0) {
        this.sincronizarEstadoNotion();
        return;
      }

      const token = this._leerToken();
      if (!token) {
        if (!opts.silencioso) this.abrirToken();
        return;
      }

      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        _notionSyncErrorMsg = "Sin conexión a internet. Tus pendientes siguen guardados en local.";
        this.sincronizarEstadoNotion();
        return;
      }

      if (typeof construirSolicitudNotionWrite !== "function" || typeof fetch !== "function") return;

      _notionSyncEnCurso = true;
      _notionSyncErrorMsg = "";
      this.sincronizarEstadoNotion();

      try {
        for (const item of pendientes) {
          const { url, options } = construirSolicitudNotionWrite(GITHUB_OWNER, GITHUB_REPO, item.accion, item.payload, token);
          const resp = await fetch(url, options);
          if (resp.status === 204) {
            this._removerPendienteLocal(item);
          } else if (resp.status === 401 || resp.status === 404) {
            try { localStorage.removeItem("asistente_sabry:github_pat"); } catch (_e) {}
            this._actualizarIndicadorToken();
            _notionSyncErrorMsg = `Token inválido o sin permisos (${resp.status}). Volvé a cargarlo.`;
            if (!opts.silencioso) this.abrirToken();
            break;
          } else {
            _notionSyncErrorMsg = `Error de sincronización (HTTP ${resp.status}). Los cambios siguen en local.`;
            break;
          }
        }
      } catch (e) {
        _notionSyncErrorMsg = "Error de red al conectar con GitHub. Tus cambios siguen en local.";
      } finally {
        _notionSyncEnCurso = false;
        this.sincronizarEstadoNotion();
      }
    },
    descartarPendientesNotion() {
      try {
        localStorage.removeItem(TB_SYNC_BACKUP_KEY);
        localStorage.removeItem(EMO_DRAFT_KEY);
        const rawFoco = JSON.parse(localStorage.getItem(FOCO_STORAGE_KEY) || "null");
        if (rawFoco && rawFoco.dirty) {
          rawFoco.dirty = false;
          localStorage.setItem(FOCO_STORAGE_KEY, JSON.stringify(rawFoco));
        }
      } catch (e) {}
      _notionSyncErrorMsg = "";
      this.sincronizarEstadoNotion();
    },
    sincronizarEstadoHabitos() {
      const hoy = _hoyIsoART();
      let pendientes = [];
      try {
        const snap = JSON.parse(localStorage.getItem(HABITOS_SNAPSHOT_KEY) || "null");
        if (snap && snap.fecha === hoy && Array.isArray(snap.pendientes)) {
          pendientes = snap.pendientes;
        }
      } catch (e) {}

      const prefs = leerPrefs();
      const lista = leerNotifs().filter((n) => n.id !== HABITOS_NOTIF_ID && n.id !== "n-hab-1");

      if (pendientes.length > 0) {
        const cnt = pendientes.length;
        const resumen = pendientes.slice(0, 3).map((h) => h.categoria ? `${h.nombre} (${h.categoria})` : h.nombre).join(", ");
        const extra = cnt > 3 ? ` y ${cnt - 3} más` : "";
        const notif = {
          id: HABITOS_NOTIF_ID,
          cat: "Hábitos",
          hora: `${cnt} disponible${cnt > 1 ? "s" : ""}`,
          titulo: prefs.ceroCulpa
            ? `Tenés ${cnt} hábito${cnt > 1 ? "s" : ""} disponible${cnt > 1 ? "s" : ""} hoy`
            : `Tenés ${cnt} hábito${cnt > 1 ? "s" : ""} pendiente${cnt > 1 ? "s" : ""} hoy`,
          detalle: `A tu ritmo: ${resumen}${extra}.`,
          meta: { count: cnt },
        };
        guardarNotifs([...lista, notif]);
      } else {
        guardarNotifs(lista);
      }

      this._actualizarBadgeNotifs();
      const drawer = document.getElementById("ss-drawer-notifs");
      if (drawer && !drawer.classList.contains("hidden")) this._renderNotifs();
    },
    abrirMiniPausa60s() {
      this.abrirNotificaciones();
      const panel = document.getElementById("ss-mini-pausa-panel");
      if (panel) {
        panel.classList.remove("hidden");
        panel.innerHTML = this._htmlBoxBreathing();
      }
      this._iniciarBoxBreathing();
    },
    _htmlBoxBreathing() {
      return `
        <p class="text-[11px] font-bold text-[#83da85] uppercase tracking-wider">Box Breathing · Inhala 4s · Retiene 4s · Exhala 4s</p>
        <p id="ss-box-timer" class="text-2xl font-extrabold text-white">00:${String(_boxSegundos).padStart(2, "0")}</p>
        <button type="button" onclick="window.SomaticShell._iniciarBoxBreathing()" class="px-4 py-2 rounded-xl bg-[#83da85]/20 hover:bg-[#83da85]/30 text-[#83da85] text-xs font-bold">Iniciar Mini Pausa 60s</button>
        <div id="ss-pausa-emo-form" class="hidden pt-3 border-t border-white/[0.08] text-left space-y-2.5">
          <p class="text-[11px] font-bold text-[#ffb961] uppercase tracking-wider">Guardar en Diario de Registros Emocionales (Notion)</p>
          <div class="grid grid-cols-2 gap-2">
            <label class="text-[11px] text-[#a1a1aa]">Calma (1-10)
              <input id="ss-pausa-calma" type="number" min="1" max="10" value="7" class="mt-1 w-full bg-[#111115] border border-white/[0.1] rounded-lg px-2 py-1.5 text-white text-xs" />
            </label>
            <label class="text-[11px] text-[#a1a1aa]">Energía (1-10)
              <input id="ss-pausa-energia" type="number" min="1" max="10" value="7" class="mt-1 w-full bg-[#111115] border border-white/[0.1] rounded-lg px-2 py-1.5 text-white text-xs" />
            </label>
          </div>
          <input id="ss-pausa-nota" type="text" placeholder="Nota breve opcional (ej. solté hombros y respiré)..." class="w-full bg-[#111115] border border-white/[0.1] rounded-lg px-2.5 py-1.5 text-white text-xs" />
          <div class="flex items-center gap-2">
            <button type="button" onclick="window.SomaticShell._guardarRegistroEmocionalPausa()" class="flex-1 py-2 px-3 rounded-xl bg-[#83da85] hover:bg-[#83da85]/90 text-[#08080a] text-xs font-extrabold">Guardar en Notion</button>
          </div>
          <p id="ss-pausa-emo-msg" class="text-[11px] hidden"></p>
        </div>
      `;
    },
    _renderNotifs() {
      const prefs = leerPrefs();
      const todas = leerNotifs().filter((n) => !prefs.focoProfundo || n.cat === "Biológicas");
      const cats = ["Todas", "Biológicas", "Notion Sync", "Hábitos"];
      document.getElementById("ss-notif-filtros").innerHTML = cats.map((c) => {
        const cnt = c === "Todas" ? todas.length : todas.filter((n) => n.cat === c).length;
        const act = _notifFiltro === c;
        return `<button type="button" onclick="window.SomaticShell._setFiltroNotif('${c}')" class="px-2.5 py-1 rounded-full text-[11px] font-semibold transition-all ${act ? "bg-[#83da85]/20 text-[#83da85] border border-[#83da85]/40" : "bg-[#18181d] text-[#a1a1aa] border border-white/[0.06]"}">${c} (${cnt})</button>`;
      }).join("");

      const filtradas = _notifFiltro === "Todas" ? todas : todas.filter((n) => n.cat === _notifFiltro);
      const body = document.getElementById("ss-notif-body");
      const miniPanel = document.getElementById("ss-mini-pausa-panel");
      if (miniPanel && !_boxTimer) miniPanel.classList.add("hidden");

      if (filtradas.length === 0) {
        body.innerHTML = `
          <div class="rounded-2xl p-5 bg-[#18181d] border border-[#83da85]/25 text-center space-y-4">
            <span class="inline-flex px-3 py-1 rounded-full bg-[#83da85]/15 text-[#83da85] text-[10px] font-bold tracking-wider">FEED AL DÍA • 0 PENDIENTES • HOMEOSTASIS ACTIVA</span>
            <h4 class="text-base font-extrabold text-white">Tu espacio mental está despejado</h4>
            <p class="text-xs text-[#a1a1aa]">Todo está en calma. Si querés, regalate una Mini Pausa de 60 segundos.</p>
            <div class="p-4 rounded-xl bg-[#111115] border border-white/[0.06] space-y-2.5">
              ${this._htmlBoxBreathing()}
            </div>
          </div>`;
        this._actualizarBadgeNotifs();
        return;
      }
      body.innerHTML = filtradas.map((n) => {
        const esPausa = n.id === PAUSA_NOTIF_ID && n.meta && Number.isFinite(Number(n.meta.tramoFinMin));
        const esNotionSync = n.id === NOTION_SYNC_NOTIF_ID;
        const esHabitos = n.id === HABITOS_NOTIF_ID;
        const iniPausa = esPausa ? Math.max(0, Math.min(1425, Math.round(Number(n.meta.tramoFinMin) / 15) * 15)) : 0;
        const finPausa = Math.min(1440, iniPausa + 15);
        return `
        <div class="rounded-xl p-3.5 bg-[#18181d] border ${esPausa ? "border-[#83da85]/35" : (esNotionSync ? "border-[#ffb961]/35" : "border-white/[0.06]")} space-y-2.5">
          <div class="flex items-start justify-between gap-3">
            <div class="space-y-1">
              <span class="text-[10px] font-bold ${esPausa ? "text-[#83da85]" : "text-[#ffb961]"} uppercase tracking-wider">${_esc(n.cat)} · ${_esc(n.hora)}</span>
              <p class="text-[13px] font-bold text-white">${_esc(n.titulo)}</p>
              <p class="text-[12px] text-[#a1a1aa]">${_esc(n.detalle)}</p>
              ${esNotionSync && _notionSyncErrorMsg ? `<p class="text-[11px] text-[#ff5f52] font-medium pt-0.5">${_esc(_notionSyncErrorMsg)}</p>` : ""}
            </div>
            <button type="button" onclick="window.SomaticShell._descartarNotif('${_esc(n.id)}')" class="p-1 text-[#8e8e93] hover:text-[#83da85]" title="Resolver">
              <span class="material-symbols-outlined text-[18px]">check_circle</span>
            </button>
          </div>
          ${esPausa ? `
          <div class="flex flex-wrap gap-2 pt-1">
            <button type="button" onclick="window.SomaticShell.agregarPausa15Min()" class="flex-1 py-1.5 px-2.5 rounded-lg bg-[#83da85]/20 hover:bg-[#83da85]/30 text-[#83da85] text-[11px] font-bold">☕ Agregar pausa 15 min (${_fmtHora(iniPausa)}–${_fmtHora(finPausa)})</button>
            <button type="button" onclick="window.SomaticShell.abrirMiniPausa60s()" class="py-1.5 px-2.5 rounded-lg bg-[#111115] hover:bg-white/[0.08] border border-white/[0.1] text-white text-[11px] font-bold">🧘 Mini Pausa 60s</button>
          </div>` : ""}
          ${esNotionSync ? `
          <div class="flex flex-wrap gap-2 pt-1">
            <button type="button" onclick="window.SomaticShell.reintentarPendientesNotion()" class="flex-1 py-1.5 px-2.5 rounded-lg bg-[#ffb961]/20 hover:bg-[#ffb961]/30 text-[#ffb961] text-[11px] font-bold" ${_notionSyncEnCurso ? "disabled" : ""}>${_notionSyncEnCurso ? "Enviando..." : "↻ Reintentar envío a Notion"}</button>
            <button type="button" onclick="window.SomaticShell.descartarPendientesNotion()" class="py-1.5 px-2.5 rounded-lg bg-[#111115] hover:bg-white/[0.08] border border-white/[0.1] text-[#a1a1aa] hover:text-white text-[11px] font-bold">Descartar pendientes</button>
          </div>` : ""}
          ${esHabitos ? `
          <div class="flex flex-wrap gap-2 pt-1">
            <a href="habitos-y-disciplina.html" class="inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-[#83da85]/20 hover:bg-[#83da85]/30 text-[#83da85] text-[11px] font-bold">🔥 Ir a Hábitos</a>
          </div>` : ""}
        </div>`;
      }).join("");
      this._actualizarBadgeNotifs();
    },
    _iniciarBoxBreathing() {
      if (_boxTimer) clearInterval(_boxTimer);
      _boxSegundos = 60;
      const el = document.getElementById("ss-box-timer");
      if (el) el.textContent = "01:00";
      const form = document.getElementById("ss-pausa-emo-form");
      if (form) form.classList.add("hidden");
      _boxTimer = setInterval(() => {
        _boxSegundos -= 1;
        const t = document.getElementById("ss-box-timer");
        if (!t) { clearInterval(_boxTimer); _boxTimer = null; return; }
        if (_boxSegundos <= 0) {
          clearInterval(_boxTimer); _boxTimer = null; _boxSegundos = 60;
          t.textContent = "✓ Calma";
          const f = document.getElementById("ss-pausa-emo-form");
          if (f) f.classList.remove("hidden");
          return;
        }
        t.textContent = `00:${String(_boxSegundos).padStart(2, "0")}`;
      }, 1000);
    },
    async _guardarRegistroEmocionalPausa() {
      const calmaEl = document.getElementById("ss-pausa-calma");
      const energiaEl = document.getElementById("ss-pausa-energia");
      const notaEl = document.getElementById("ss-pausa-nota");
      const msg = document.getElementById("ss-pausa-emo-msg");
      const calma = Math.min(10, Math.max(1, Number(calmaEl ? calmaEl.value : 7) || 7));
      const energia = Math.min(10, Math.max(1, Number(energiaEl ? energiaEl.value : 7) || 7));
      const nota = (notaEl ? notaEl.value : "").trim();
      const payload = {
        nombre: "Mini Pausa Somática 60s",
        fecha: _hoyIsoART(),
        barometro: "Calma / Regulación",
        emocion_id: null,
        calma,
        energia,
        disparador: "2h+ sin pausa en planificador",
        stop: true,
        reflexion: nota || "Respiración Box Breathing 60s completada desde Notificaciones Somáticas.",
      };

      const token = this._leerToken();
      if (!token || typeof construirSolicitudNotionWrite !== "function") {
        try {
          const prev = JSON.parse(localStorage.getItem(EMO_DRAFT_KEY) || "[]");
          prev.push({ ...payload, creado_en: new Date().toISOString() });
          localStorage.setItem(EMO_DRAFT_KEY, JSON.stringify(prev.slice(-20)));
        } catch (e) {}
        this.sincronizarEstadoNotion();
        if (msg) {
          msg.textContent = "Guardado en borrador local. Configurá tu Token de GitHub (llave abajo a la derecha) para enviar a Notion.";
          msg.className = "text-[11px] text-[#ffb961]";
        }
        return;
      }

      if (msg) {
        msg.textContent = "Enviando registro a Notion...";
        msg.className = "text-[11px] text-[#38bdf8]";
      }
      try {
        const { url, options } = construirSolicitudNotionWrite(GITHUB_OWNER, GITHUB_REPO, "crear_registro_emocional", payload, token);
        const resp = await fetch(url, options);
        if (resp.status === 204) {
          if (msg) {
            msg.textContent = "✓ Registro enviado a tu Diario de Registros Emocionales en Notion.";
            msg.className = "text-[11px] text-[#83da85]";
          }
        } else {
          if (msg) {
            msg.textContent = `Error al enviar (${resp.status}). Verificá tu token.`;
            msg.className = "text-[11px] text-[#ff5f52]";
          }
        }
      } catch (e) {
        if (msg) {
          msg.textContent = "Sin conexión — no se pudo enviar a Notion.";
          msg.className = "text-[11px] text-[#ff5f52]";
        }
      }
    },
    abrirPreferencias() {
      _injectShell();
      this.cerrarTodo();
      const m = document.getElementById("ss-modal-prefs");
      m.classList.remove("hidden"); m.classList.add("flex");
      const prefs = leerPrefs();
      const items = [
        ["transicionHormonal", "Transición Hormonal (Ciclo Femenino)", "Aviso en badge y drawer 1 día antes de fase lútea"],
        ["sobrecargaVFC", "Detector de Sobrecarga Simpática", "Alerta ≥ 2h continuas sin pausa en el planificador"],
        ["hidratacion", "Hidratación & Enraizamiento", "Recordatorio en badge y drawer cada 120 min"],
        ["tensionCervical", "Tensión Cervical & Postura", "Sugerencia en badge y drawer cada 90 min"],
        ["loteCompasivo", "Lote Compasivo (Batching Calmado)", "Agrupa avisos automáticos en 09:30 • 14:00 • 19:30"],
        ["ceroCulpa", "Modo Cero Culpa", "Oculta contadores rojos punitivos de atraso"],
        ["blindajeNocturno", "Blindaje Nocturno (01:30–06:00 AM)", "Silencia avisos flotantes durante la madrugada"],
        ["proteccionLutea", "Protección Fase Lútea", "Prioriza máximo 3 focos si energía < 60%"],
      ];
      document.getElementById("ss-prefs-list").innerHTML = items.map(([key, tit, desc]) => `
        <label class="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#18181d] border border-white/[0.06] cursor-pointer">
          <div>
            <p class="text-[13px] font-bold text-white">${tit}</p>
            <p class="text-[11px] text-[#8e8e93]">${desc}</p>
          </div>
          <input type="checkbox" ${prefs[key] ? "checked" : ""} onchange="window.SomaticShell._setPref('${key}', this.checked)" class="w-4 h-4 accent-[#83da85]" />
        </label>`).join("");
    },
    _setPref(key, val) {
      const p = leerPrefs();
      p[key] = Boolean(val);
      guardarPrefs(p);
      if (key === "sobrecargaVFC" || key === "blindajeNocturno") {
        this.evaluarSnapshotTiempoReal();
      }
      if (key === "ceroCulpa") {
        this.sincronizarEstadoHabitos();
      }
      if (["transicionHormonal", "hidratacion", "tensionCervical", "loteCompasivo", "proteccionLutea", "blindajeNocturno"].includes(key)) {
        this.sincronizarPreferenciasBiologicas();
      }
      this._actualizarBadgeNotifs();
    },
    abrirAtajos() {
      _injectShell();
      this.cerrarTodo();
      const m = document.getElementById("ss-modal-atajos");
      m.classList.remove("hidden"); m.classList.add("flex");
      let actual = "Equilibrado";
      try { actual = localStorage.getItem(FOCUS_KEY) || "Equilibrado"; } catch (e) {}
      document.getElementById("ss-focus-presets").innerHTML = ["Equilibrado", "Foco Profundo", "Recuperación"].map((p) => `
        <button type="button" onclick="window.SomaticShell._setFocusPreset('${p}')" class="py-2 px-2 rounded-xl text-xs font-bold border transition-all ${p === actual ? "bg-[#a855f7]/25 border-[#a855f7] text-white" : "bg-[#18181d] border-white/[0.06] text-[#a1a1aa]"}">${p}</button>`).join("");
    },
    _setFocusPreset(preset) {
      try { localStorage.setItem(FOCUS_KEY, preset); } catch (e) {}
      this.abrirAtajos();
    },
    abrirExportar() {
      _injectShell();
      this.cerrarTodo();
      const m = document.getElementById("ss-modal-exportar");
      m.classList.remove("hidden"); m.classList.add("flex");
      const msg = document.getElementById("ss-export-msg");
      if (msg) msg.classList.add("hidden");
    },
    _copiarMarkdown() {
      const titulo = document.title || "AsistenteSabry";
      const h1 = (document.querySelector("h1") || {}).innerText || titulo;
      const md = `# ${h1}\n\n- Exportado: ${new Date().toLocaleString("es-AR")}\n- URL: ${location.pathname}\n`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(md).catch(() => {});
      }
      const msg = document.getElementById("ss-export-msg");
      if (msg) {
        msg.textContent = "✓ Resumen Markdown copiado al portapapeles.";
        msg.classList.remove("hidden");
      }
    },
    _leerToken() {
      try { return localStorage.getItem("asistente_sabry:github_pat") || ""; } catch (_e) { return ""; }
    },
    _actualizarIndicadorToken() {
      const btn = document.getElementById("ss-btn-token");
      if (!btn) return;
      const hay = Boolean(this._leerToken());
      btn.classList.toggle("text-[#83da85]", hay);
      btn.classList.toggle("text-[#ffb961]", !hay);
      btn.title = hay ? "Token de GitHub configurado" : "Configurar Token de GitHub para Notion";
    },
    abrirToken() {
      _injectShell();
      this.cerrarTodo();
      const m = document.getElementById("ss-modal-token");
      m.classList.remove("hidden"); m.classList.add("flex");
      const hay = Boolean(this._leerToken());
      const st = document.getElementById("ss-token-status");
      if (st) {
        st.textContent = hay ? "✓ Ya tenés un token configurado en este dispositivo." : "Sin token guardado en este dispositivo.";
        st.className = `text-[12px] font-semibold ${hay ? "text-[#83da85]" : "text-[#ffb961]"}`;
      }
      const btnDel = document.getElementById("ss-token-btn-borrar");
      if (btnDel) btnDel.classList.toggle("hidden", !hay);
      const inp = document.getElementById("ss-token-input");
      if (inp) { inp.value = ""; setTimeout(() => inp.focus(), 30); }
      const msg = document.getElementById("ss-token-msg");
      if (msg) msg.classList.add("hidden");
    },
    guardarToken() {
      const inp = document.getElementById("ss-token-input");
      const tk = (inp ? inp.value : "").trim();
      const msg = document.getElementById("ss-token-msg");
      if (!tk) {
        if (msg) { msg.textContent = "Pegá un token válido."; msg.className = "text-[12px] text-[#ff5f52]"; }
        return;
      }
      try { localStorage.setItem("asistente_sabry:github_pat", tk); } catch (_e) {}
      this._actualizarIndicadorToken();
      if (msg) { msg.textContent = "✓ Token guardado en este dispositivo."; msg.className = "text-[12px] text-[#83da85]"; }
      if (this.obtenerPendientesNotion().length > 0 && (typeof navigator === "undefined" || navigator.onLine !== false)) {
        this.reintentarPendientesNotion({ silencioso: true });
      }
      setTimeout(() => this.cerrarTodo(), 800);
    },
    borrarToken() {
      try { localStorage.removeItem("asistente_sabry:github_pat"); } catch (_e) {}
      this._actualizarIndicadorToken();
      this.abrirToken();
    },
  };

  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", () => {
      _injectShell();
      SomaticShell._actualizarIndicadorToken();
      SomaticShell.sincronizarEstadoNotion();
      SomaticShell.sincronizarEstadoHabitos();
      SomaticShell.sincronizarPreferenciasBiologicas();
      SomaticShell._actualizarBadgeNotifs();
      SomaticShell.evaluarSnapshotTiempoReal();
      if (navigator.onLine !== false && SomaticShell._leerToken() && SomaticShell.obtenerPendientesNotion().length > 0) {
        SomaticShell.reintentarPendientesNotion({ silencioso: true });
      }
      setInterval(() => {
        SomaticShell.evaluarSnapshotTiempoReal();
        SomaticShell.sincronizarPreferenciasBiologicas();
      }, 60000);
      const syncOnline = () => {
        const b = document.getElementById("ss-offline-banner");
        if (b) b.classList.toggle("hidden", navigator.onLine !== false);
        if (navigator.onLine !== false) {
          SomaticShell.reintentarPendientesNotion({ silencioso: true });
        }
      };
      syncOnline();
      window.addEventListener("online", syncOnline);
      window.addEventListener("offline", syncOnline);
    });

    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        SomaticShell.abrirSpotlight();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        SomaticShell.abrirNotificaciones();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "/") {
        e.preventDefault();
        SomaticShell.abrirAtajos();
      } else if (e.key === "Escape") {
        SomaticShell.cerrarTodo();
      }
    });
  }

  global.SomaticShell = SomaticShell;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { MODULOS_NAVEGACION, PREFS_DEFAULT, NOTIFS_DEFAULT, estaEnBlindajeNocturno, estaEnVentanaLoteCompasivo, SomaticShell };
  }
})(typeof window !== "undefined" ? window : globalThis);
