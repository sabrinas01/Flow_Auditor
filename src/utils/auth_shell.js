/**
 * Controlador de UI para Autenticación (Google + PIN 6 dígitos),
 * Registro de Dispositivos, Perfil en Sidebar, Indicador de Sincronización
 * y Panel de Cambios Pendientes (Cola Offline).
 */
(function (root) {
  let _challengeToken = "";
  let _pendingMode = "verify"; // "setup" | "verify" | "reset"
  let _pendingUser = null;
  let _gsiLoaded = false;
  let _syncState = { status: "idle", syncedAt: null, message: "" };

  function _esc(v) {
    return String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function _cfg() {
    return root.AsistenteConfig ? root.AsistenteConfig.obtenerConfigEntorno() : { env: "production", apiBase: "", googleClientId: "" };
  }

  function _rt() {
    return root.AsistenteRT;
  }

  function _detectarModuloActual() {
    if (typeof window === "undefined") return "";
    const p = (window.location.pathname || "").split("/").pop() || "index.html";
    return p.replace(/\.html$/i, "") || "index";
  }

  function _inyectarModalesAuthYSync() {
    if (typeof document === "undefined" || document.getElementById("ss-auth-gate")) return;

    const wrap = document.createElement("div");
    wrap.id = "ss-auth-sync-root";
    wrap.innerHTML = `
      <!-- PANTALLA DE BLOQUEO / LOGIN (GOOGLE + PIN 6 DÍGITOS) -->
      <div id="ss-auth-gate" class="fixed inset-0 z-[120] hidden items-center justify-center bg-[#08080a] p-4 overflow-y-auto">
        <div class="w-full max-w-md rounded-2xl bg-[#111115] border border-white/[0.12] p-6 sm:p-7 space-y-5 shadow-2xl">
          <div class="flex items-center gap-3">
            <img src="./grafica/logo 1-1 NF.png" alt="Logo AsistenteSabry" class="w-10 h-10 rounded-xl object-cover border border-white/[0.1]" onerror="this.style.display='none'" />
            <div>
              <span class="text-[10px] font-bold tracking-widest text-[#ff5f52] uppercase">ACCESO PROTEGIDO</span>
              <h2 class="text-xl font-extrabold text-white leading-tight">AsistenteSabry</h2>
            </div>
          </div>

          <div id="ss-auth-device-badge" class="px-3 py-2 rounded-xl bg-[#18181d] border border-white/[0.08] text-[11px] text-[#a1a1aa] flex items-center justify-between gap-2">
            <span class="truncate" id="ss-auth-device-label">Dispositivo detectado</span>
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/[0.06] text-[#e5e2e1]" id="ss-auth-env-badge">prod</span>
          </div>

          <!-- PASO 1: GOOGLE SIGN-IN -->
          <div id="ss-auth-step-google" class="space-y-4">
            <p class="text-[13px] text-[#a1a1aa] leading-relaxed">
              Iniciá sesión con tu cuenta de Google autorizada y luego ingresá tu PIN de 6 dígitos. La sesión dura <strong class="text-white">24 horas</strong> en este dispositivo.
            </p>
            <div id="ss-gsi-button-wrap" class="flex justify-center min-h-[44px]"></div>
            <div id="ss-gsi-fallback" class="hidden space-y-2 text-center">
              <p class="text-[12px] text-[#ffb961]">Falta configurar el Client ID de Google o la URL del Worker.</p>
              <button type="button" onclick="window.AsistenteAuth.toggleConfigRapida()" class="px-4 py-2 rounded-xl bg-[#1c1c1f] hover:bg-[#232326] border border-white/[0.1] text-white text-xs font-bold">Configurar conexión</button>
            </div>
            <button type="button" onclick="window.AsistenteAuth.toggleConfigRapida()" class="w-full text-center text-[11px] text-[#8e8e93] hover:text-white underline">Configurar URL de Worker / Google Client ID</button>
          </div>

          <!-- PASO 2: CREAR / RESTABLECER PIN -->
          <div id="ss-auth-step-pin-setup" class="hidden space-y-4">
            <div class="space-y-1">
              <p id="ss-pin-setup-title" class="text-[14px] font-bold text-white">Creá tu PIN de 6 dígitos</p>
              <p class="text-[12px] text-[#a1a1aa]">Evitá dígitos repetidos (ej. 1111) o secuencias simples (123456).</p>
            </div>
            <div class="space-y-2.5">
              <input id="ss-pin-new" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" placeholder="Nuevo PIN (6 dígitos)" class="w-full bg-[#1c1c1f] border border-[#232326] rounded-xl px-3.5 py-2.5 text-white text-center tracking-[0.4em] text-base font-bold focus:outline-none focus:border-[#ffb961]" />
              <input id="ss-pin-confirm" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" placeholder="Confirmar PIN" class="w-full bg-[#1c1c1f] border border-[#232326] rounded-xl px-3.5 py-2.5 text-white text-center tracking-[0.4em] text-base font-bold focus:outline-none focus:border-[#ffb961]" />
              <button type="button" onclick="window.AsistenteAuth.enviarSetupPin()" class="w-full py-2.5 px-4 rounded-xl bg-[#ff5f52] hover:bg-[#ff5f52]/90 text-white text-xs font-extrabold transition-all">Guardar PIN y entrar</button>
            </div>
          </div>

          <!-- PASO 3: VERIFICAR PIN -->
          <div id="ss-auth-step-pin-verify" class="hidden space-y-4">
            <div class="space-y-1">
              <p class="text-[14px] font-bold text-white">Ingresá tu PIN de 6 dígitos</p>
              <p id="ss-pin-user-label" class="text-[12px] text-[#83da85]"></p>
            </div>
            <div class="space-y-2.5">
              <input id="ss-pin-input" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password" placeholder="••••••" class="w-full bg-[#1c1c1f] border border-[#232326] rounded-xl px-3.5 py-3 text-white text-center tracking-[0.5em] text-lg font-extrabold focus:outline-none focus:border-[#83da85]" />
              <button type="button" onclick="window.AsistenteAuth.enviarVerifyPin()" class="w-full py-2.5 px-4 rounded-xl bg-[#83da85] hover:bg-[#83da85]/90 text-[#08080a] text-xs font-extrabold transition-all">Desbloquear</button>
              <div class="flex items-center justify-between pt-1">
                <button type="button" onclick="window.AsistenteAuth.iniciarRecuperacionPin()" class="text-[11px] text-[#ffb961] hover:underline font-semibold">Olvidé mi PIN</button>
                <button type="button" onclick="window.AsistenteAuth.volverAGoogle()" class="text-[11px] text-[#8e8e93] hover:text-white">Cambiar cuenta</button>
              </div>
            </div>
          </div>

          <!-- CONFIGURACIÓN RÁPIDA (WORKER + CLIENT ID) -->
          <div id="ss-auth-config-box" class="hidden pt-3 border-t border-white/[0.08] space-y-2.5">
            <p class="text-[11px] font-bold text-[#ffb961] uppercase tracking-wider">Conexión Cloudflare Worker</p>
            <input id="ss-cfg-api" type="url" placeholder="https://asistente-sabry-api-prod....workers.dev" class="w-full bg-[#1c1c1f] border border-[#232326] rounded-xl px-3 py-2 text-white text-xs" />
            <input id="ss-cfg-client" type="text" placeholder="Google OAuth Client ID (...apps.googleusercontent.com)" class="w-full bg-[#1c1c1f] border border-[#232326] rounded-xl px-3 py-2 text-white text-xs" />
            <button type="button" onclick="window.AsistenteAuth.guardarConfigRapida()" class="w-full py-2 rounded-xl bg-[#1c1c1f] hover:bg-[#232326] border border-white/[0.12] text-white text-xs font-bold">Guardar conexión</button>
          </div>

          <p id="ss-auth-msg" class="text-[12px] hidden leading-snug"></p>
        </div>
      </div>

      <!-- MODAL CUENTA, DISPOSITIVOS Y CAMBIO DE PIN (DESDE PERFIL SIDEBAR) -->
      <div id="ss-modal-cuenta" class="fixed inset-0 z-[95] hidden items-center justify-center bg-black/75 backdrop-blur-sm p-4" onclick="window.SomaticShell && window.SomaticShell.cerrarTodo()">
        <div class="w-full max-w-lg rounded-2xl bg-[#111115] border border-white/[0.12] p-6 space-y-5 shadow-2xl max-h-[85vh] overflow-y-auto" onclick="event.stopPropagation()">
          <div class="flex items-center justify-between">
            <div>
              <span class="text-[10px] font-bold tracking-widest text-[#83da85] uppercase">CUENTA Y SEGURIDAD</span>
              <h3 class="text-lg font-extrabold text-white">Perfil y Dispositivos</h3>
            </div>
            <button type="button" onclick="window.SomaticShell && window.SomaticShell.cerrarTodo()" class="p-1.5 rounded-full hover:bg-white/10 text-[#8e8e93]">
              <span class="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>

          <div id="ss-cuenta-info" class="p-3.5 rounded-xl bg-[#18181d] border border-white/[0.08] space-y-1 text-[12px]">
            <p class="text-white font-bold" id="ss-cuenta-email">Sabry</p>
            <p class="text-[#a1a1aa]" id="ss-cuenta-exp">Sesión activa por 24h</p>
          </div>

          <!-- CAMBIAR PIN -->
          <div class="space-y-2.5 pt-2 border-t border-white/[0.08]">
            <p class="text-xs font-extrabold text-white uppercase tracking-wider">Cambiar PIN de 6 dígitos</p>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input id="ss-chg-pin-cur" type="password" inputmode="numeric" maxlength="6" placeholder="PIN actual" class="bg-[#1c1c1f] border border-[#232326] rounded-xl px-3 py-2 text-white text-xs text-center tracking-widest" />
              <input id="ss-chg-pin-new" type="password" inputmode="numeric" maxlength="6" placeholder="Nuevo PIN" class="bg-[#1c1c1f] border border-[#232326] rounded-xl px-3 py-2 text-white text-xs text-center tracking-widest" />
              <input id="ss-chg-pin-conf" type="password" inputmode="numeric" maxlength="6" placeholder="Confirmar" class="bg-[#1c1c1f] border border-[#232326] rounded-xl px-3 py-2 text-white text-xs text-center tracking-widest" />
            </div>
            <button type="button" onclick="window.AsistenteAuth.cambiarPinLogueada()" class="py-2 px-4 rounded-xl bg-[#ffb961] hover:bg-[#ffb961]/90 text-[#2b1700] text-xs font-extrabold">Actualizar PIN</button>
            <p id="ss-chg-pin-msg" class="text-[12px] hidden"></p>
          </div>

          <!-- DISPOSITIVOS REGISTRADOS -->
          <div class="space-y-2.5 pt-2 border-t border-white/[0.08]">
            <div class="flex items-center justify-between">
              <p class="text-xs font-extrabold text-white uppercase tracking-wider">Dispositivos registrados</p>
              <button type="button" onclick="window.AsistenteAuth.cargarDispositivos()" class="text-[11px] text-[#38bdf8] hover:underline">Actualizar</button>
            </div>
            <div id="ss-devices-list" class="space-y-2 max-h-44 overflow-y-auto">
              <p class="text-[12px] text-[#8e8e93]">Cargando dispositivos...</p>
            </div>
          </div>

          <div class="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-3">
            <button type="button" onclick="window.AsistenteAuth.cerrarSesion()" class="py-2 px-4 rounded-xl bg-[#ff5f52]/15 hover:bg-[#ff5f52]/25 border border-[#ff5f52]/30 text-[#ff5f52] text-xs font-extrabold">Cerrar sesión</button>
            <button type="button" onclick="window.SomaticShell && window.SomaticShell.cerrarTodo()" class="py-2 px-4 rounded-xl bg-[#1c1c1f] hover:bg-[#232326] text-white text-xs font-bold">Listo</button>
          </div>
        </div>
      </div>

      <!-- MODAL ESTADO DE SINCRONIZACIÓN Y COLA OFFLINE -->
      <div id="ss-modal-sync" class="fixed inset-0 z-[95] hidden items-center justify-center bg-black/75 backdrop-blur-sm p-4" onclick="window.SomaticShell && window.SomaticShell.cerrarTodo()">
        <div class="w-full max-w-lg rounded-2xl bg-[#111115] border border-white/[0.12] p-6 space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto" onclick="event.stopPropagation()">
          <div class="flex items-center justify-between">
            <div>
              <span class="text-[10px] font-bold tracking-widest text-[#38bdf8] uppercase">NOTION EN TIEMPO REAL</span>
              <h3 class="text-lg font-extrabold text-white">Sincronización y Pendientes</h3>
            </div>
            <button type="button" onclick="window.SomaticShell && window.SomaticShell.cerrarTodo()" class="p-1.5 rounded-full hover:bg-white/10 text-[#8e8e93]">
              <span class="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>

          <div class="p-3.5 rounded-xl bg-[#18181d] border border-white/[0.08] flex items-center justify-between gap-3">
            <div class="min-w-0">
              <p id="ss-sync-modal-status" class="text-xs font-bold text-white">Estado: listo</p>
              <p id="ss-sync-modal-time" class="text-[11px] text-[#8e8e93]">Sin sincronización reciente en esta sesión</p>
            </div>
            <button type="button" onclick="window.AsistenteAuth.sincronizarAhora()" class="px-3.5 py-2 rounded-xl bg-[#38bdf8] hover:bg-[#38bdf8]/90 text-[#08080a] text-xs font-extrabold flex-shrink-0">Sincronizar</button>
          </div>

          <div class="space-y-2">
            <div class="flex items-center justify-between">
              <p class="text-xs font-extrabold text-white uppercase tracking-wider">Cambios pendientes</p>
              <button id="ss-sync-retry-all" type="button" onclick="window.AsistenteAuth.reintentarTodos()" class="hidden text-[11px] text-[#83da85] hover:underline font-bold">Reintentar todos</button>
            </div>
            <div id="ss-sync-queue-list" class="space-y-2 max-h-60 overflow-y-auto"></div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(wrap);

    const pinInput = document.getElementById("ss-pin-input");
    if (pinInput) {
      pinInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") AsistenteAuth.enviarVerifyPin();
      });
    }
  }

  function _mostrarMensajeAuth(texto, tipo = "info") {
    const el = document.getElementById("ss-auth-msg");
    if (!el) return;
    if (!texto) { el.classList.add("hidden"); return; }
    const cls = tipo === "error" ? "text-[#ff5f52]" : tipo === "ok" ? "text-[#83da85]" : "text-[#ffb961]";
    el.className = `text-[12px] ${cls} leading-snug`;
    el.textContent = texto;
    el.classList.remove("hidden");
  }

  function _mostrarPasoAuth(step) {
    ["ss-auth-step-google", "ss-auth-step-pin-setup", "ss-auth-step-pin-verify"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.classList.add("hidden");
    });
    if (step === "google") {
      document.getElementById("ss-auth-step-google")?.classList.remove("hidden");
    } else if (step === "setup" || step === "reset") {
      document.getElementById("ss-auth-step-pin-setup")?.classList.remove("hidden");
      const t = document.getElementById("ss-pin-setup-title");
      if (t) t.textContent = step === "reset" ? "Creá tu nuevo PIN de 6 dígitos" : "Creá tu PIN de 6 dígitos";
      setTimeout(() => document.getElementById("ss-pin-new")?.focus(), 40);
    } else if (step === "verify") {
      document.getElementById("ss-auth-step-pin-verify")?.classList.remove("hidden");
      const ul = document.getElementById("ss-pin-user-label");
      if (ul && _pendingUser?.email) ul.textContent = `Cuenta verificada: ${_pendingUser.email}`;
      setTimeout(() => document.getElementById("ss-pin-input")?.focus(), 40);
    }
  }

  function _cargarGoogleGsi(clientId, purpose = "login") {
    const wrap = document.getElementById("ss-gsi-button-wrap");
    const fb = document.getElementById("ss-gsi-fallback");
    const cfg = _cfg();
    if (!clientId || !cfg.apiBase) {
      if (wrap) wrap.innerHTML = "";
      if (fb) fb.classList.remove("hidden");
      return;
    }
    if (fb) fb.classList.add("hidden");

    const initGsi = () => {
      if (!root.google?.accounts?.id) return;
      root.google.accounts.id.initialize({
        client_id: clientId,
        callback: (resp) => AsistenteAuth._onGoogleCredential(resp.credential, purpose),
      });
      if (wrap) {
        wrap.innerHTML = "";
        root.google.accounts.id.renderButton(wrap, {
          theme: "filled_black",
          size: "large",
          shape: "pill",
          text: "continue_with",
          locale: "es",
        });
      }
    };

    if (root.google?.accounts?.id) {
      initGsi();
      return;
    }
    if (!_gsiLoaded) {
      _gsiLoaded = true;
      const sc = document.createElement("script");
      sc.src = "https://accounts.google.com/gsi/client";
      sc.async = true;
      sc.defer = true;
      sc.onload = initGsi;
      document.head.appendChild(sc);
    }
  }

  function _actualizarIndicadorSyncUI() {
    const rt = _rt();
    const cola = rt ? rt.leerColaOffline() : [];
    const btn = document.getElementById("ss-btn-sync");
    const badge = document.getElementById("ss-sync-badge");
    const icon = document.getElementById("ss-sync-icon");
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;

    if (btn && icon) {
      btn.classList.remove("text-[#83da85]", "text-[#38bdf8]", "text-[#ffb961]", "text-[#ff5f52]");
      icon.classList.remove("animate-spin");
      if (_syncState.status === "syncing") {
        btn.classList.add("text-[#38bdf8]");
        icon.textContent = "sync";
        icon.classList.add("animate-spin");
        btn.title = "Sincronizando con Notion...";
      } else if (cola.length > 0 || offline) {
        btn.classList.add(offline ? "text-[#ffb961]" : "text-[#ff5f52]");
        icon.textContent = offline ? "cloud_off" : "cloud_upload";
        btn.title = `${offline ? "Sin conexión" : "Cambios pendientes"} (${cola.length})`;
      } else if (_syncState.status === "error") {
        btn.classList.add("text-[#ff5f52]");
        icon.textContent = "sync_problem";
        btn.title = _syncState.message || "Error al sincronizar";
      } else {
        btn.classList.add("text-[#83da85]");
        icon.textContent = "cloud_done";
        btn.title = _syncState.syncedAt ? `Sincronizado (${new Date(_syncState.syncedAt).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })})` : "Sincronizado";
      }
    }
    if (badge) {
      if (cola.length > 0) {
        badge.textContent = String(cola.length);
        badge.classList.remove("hidden");
        badge.classList.add("flex");
      } else {
        badge.classList.add("hidden");
        badge.classList.remove("flex");
      }
    }
  }

  function _vincularPerfilSidebar() {
    const sidebar = document.getElementById("sidebar");
    if (!sidebar) return;
    const profileBox = sidebar.lastElementChild;
    if (!profileBox || profileBox.dataset.ssProfileBound) return;
    profileBox.dataset.ssProfileBound = "1";
    profileBox.classList.add("cursor-pointer", "hover:bg-white/[0.05]", "rounded-xl", "py-2", "transition-all");
    profileBox.title = "Cuenta, dispositivos y seguridad (Cambiar PIN / Cerrar sesión)";
    profileBox.setAttribute("role", "button");
    profileBox.setAttribute("tabindex", "0");
    profileBox.addEventListener("click", () => AsistenteAuth.abrirCuenta());
    profileBox.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        AsistenteAuth.abrirCuenta();
      }
    });
  }

  const AsistenteAuth = {
    async init() {
      _inyectarModalesAuthYSync();
      _vincularPerfilSidebar();
      _actualizarIndicadorSyncUI();

      const cfg = _cfg();
      const rt = _rt();
      if (!rt) return;

      const sesion = rt.sesionVigente();
      if (!sesion) {
        this.abrirGate("login");
        return;
      }

      // Cargar caché local inmediato y luego sincronizar en segundo plano
      const modulo = _detectarModuloActual();
      const cached = rt.leerCacheModulo(modulo);
      if (cached && cached.data) {
        window.dispatchEvent(new CustomEvent("asistente:sync-updated", { detail: { modulo, data: cached.data, syncedAt: cached.syncedAt, fromCache: true } }));
      }
      this.sincronizarAhora();
    },

    abrirGate(purpose = "login") {
      _inyectarModalesAuthYSync();
      const gate = document.getElementById("ss-auth-gate");
      if (!gate) return;
      const cfg = _cfg();
      const rt = _rt();
      const dev = rt ? rt.obtenerDispositivoLocal() : { deviceName: "Dispositivo" };
      const devLbl = document.getElementById("ss-auth-device-label");
      const envBadge = document.getElementById("ss-auth-env-badge");
      if (devLbl) devLbl.textContent = `Dispositivo: ${dev.deviceName}`;
      if (envBadge) envBadge.textContent = cfg.env;

      _mostrarMensajeAuth("");
      _mostrarPasoAuth("google");
      gate.classList.remove("hidden");
      gate.classList.add("flex");
      _cargarGoogleGsi(cfg.googleClientId, purpose);
    },

    cerrarGate() {
      const gate = document.getElementById("ss-auth-gate");
      if (gate) {
        gate.classList.add("hidden");
        gate.classList.remove("flex");
      }
    },

    toggleConfigRapida() {
      const box = document.getElementById("ss-auth-config-box");
      if (!box) return;
      const cfg = _cfg();
      document.getElementById("ss-cfg-api").value = cfg.apiBase;
      document.getElementById("ss-cfg-client").value = cfg.googleClientId;
      box.classList.toggle("hidden");
    },

    guardarConfigRapida() {
      const cfg = _cfg();
      const api = (document.getElementById("ss-cfg-api")?.value || "").trim().replace(/\/+$/, "");
      const client = (document.getElementById("ss-cfg-client")?.value || "").trim();
      try {
        if (api) localStorage.setItem(`asistente_sabry:api_base_${cfg.env}`, api);
        if (client) localStorage.setItem("asistente_sabry:google_client_id", client);
      } catch (_e) {}
      document.getElementById("ss-auth-config-box")?.classList.add("hidden");
      _mostrarMensajeAuth("✓ Configuración guardada.", "ok");
      _cargarGoogleGsi(client || cfg.googleClientId, "login");
    },

    async _onGoogleCredential(idToken, purpose = "login") {
      const cfg = _cfg();
      const rt = _rt();
      const dev = rt.obtenerDispositivoLocal();
      _mostrarMensajeAuth("Verificando cuenta con Google...", "info");
      try {
        const resp = await fetch(`${cfg.apiBase}/api/auth/google`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken, deviceId: dev.deviceId, deviceName: dev.deviceName, purpose }),
        });
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok || !json.ok) {
          _mostrarMensajeAuth(json.error || "No se pudo validar la cuenta de Google.", "error");
          return;
        }
        _challengeToken = json.challengeToken;
        _pendingMode = json.mode;
        _pendingUser = json.user;
        _mostrarMensajeAuth(json.isNewDevice ? "✓ Dispositivo nuevo registrado." : "", "ok");
        _mostrarPasoAuth(json.mode);
      } catch (_err) {
        _mostrarMensajeAuth("Error de conexión con el servidor de autenticación.", "error");
      }
    },

    async enviarSetupPin() {
      const cfg = _cfg();
      const rt = _rt();
      const pin = (document.getElementById("ss-pin-new")?.value || "").trim();
      const confirmPin = (document.getElementById("ss-pin-confirm")?.value || "").trim();
      const val = rt.validarPinFormato(pin);
      if (!val.ok) { _mostrarMensajeAuth(val.error, "error"); return; }
      if (pin !== confirmPin) { _mostrarMensajeAuth("Los PIN ingresados no coinciden.", "error"); return; }

      const endpoint = _pendingMode === "reset" ? "/api/auth/pin/reset" : "/api/auth/pin/setup";
      try {
        const resp = await fetch(`${cfg.apiBase}${endpoint}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ challengeToken: _challengeToken, pin, confirmPin }),
        });
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok || !json.ok) {
          _mostrarMensajeAuth(json.error || "No se pudo guardar el PIN.", "error");
          if (json.requireGoogleReauth) _mostrarPasoAuth("google");
          return;
        }
        rt.guardarSesion({
          sessionToken: json.sessionToken,
          expiresAt: json.expiresAt,
          email: json.email,
          deviceId: rt.obtenerDispositivoLocal().deviceId,
        });
        this.cerrarGate();
        this.sincronizarAhora();
        this.reintentarTodos({ silencioso: true });
      } catch (_e) {
        _mostrarMensajeAuth("Error de red al guardar el PIN.", "error");
      }
    },

    async enviarVerifyPin() {
      const cfg = _cfg();
      const rt = _rt();
      const pin = (document.getElementById("ss-pin-input")?.value || "").trim();
      if (!/^\d{6}$/.test(pin)) {
        _mostrarMensajeAuth("Ingresá los 6 dígitos de tu PIN.", "error");
        return;
      }
      try {
        const resp = await fetch(`${cfg.apiBase}/api/auth/pin/verify`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ challengeToken: _challengeToken, pin }),
        });
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok || !json.ok) {
          _mostrarMensajeAuth(json.error || "PIN incorrecto.", "error");
          document.getElementById("ss-pin-input").value = "";
          if (json.requireGoogleReauth) {
            _challengeToken = "";
            setTimeout(() => {
              _mostrarPasoAuth("google");
              _cargarGoogleGsi(cfg.googleClientId, "login");
            }, 900);
          }
          return;
        }
        rt.guardarSesion({
          sessionToken: json.sessionToken,
          expiresAt: json.expiresAt,
          email: json.email,
          deviceId: rt.obtenerDispositivoLocal().deviceId,
        });
        this.cerrarGate();
        this.sincronizarAhora();
        this.reintentarTodos({ silencioso: true });
      } catch (_e) {
        _mostrarMensajeAuth("Error de conexión al verificar el PIN.", "error");
      }
    },

    iniciarRecuperacionPin() {
      _mostrarMensajeAuth("Validá nuevamente tu cuenta de Google para restablecer tu PIN.", "info");
      _mostrarPasoAuth("google");
      _cargarGoogleGsi(_cfg().googleClientId, "reset");
    },

    volverAGoogle() {
      _challengeToken = "";
      _mostrarMensajeAuth("");
      _mostrarPasoAuth("google");
      _cargarGoogleGsi(_cfg().googleClientId, "login");
    },

    abrirCuenta() {
      _inyectarModalesAuthYSync();
      if (root.SomaticShell) root.SomaticShell.cerrarTodo();
      const m = document.getElementById("ss-modal-cuenta");
      if (!m) return;
      const sesion = _rt()?.sesionVigente();
      const cfg = _cfg();
      document.getElementById("ss-cuenta-email").textContent = sesion?.email || "Sabry (sin sesión activa)";
      document.getElementById("ss-cuenta-exp").textContent = sesion?.expiresAt
        ? `Entorno ${cfg.env} · Expira: ${new Date(sesion.expiresAt).toLocaleString("es-AR")}`
        : "Sin sesión iniciada";
      document.getElementById("ss-chg-pin-msg")?.classList.add("hidden");
      m.classList.remove("hidden");
      m.classList.add("flex");
      this.cargarDispositivos();
    },

    async cargarDispositivos() {
      const list = document.getElementById("ss-devices-list");
      const sesion = _rt()?.sesionVigente();
      const cfg = _cfg();
      if (!list || !sesion || !cfg.apiBase) return;
      try {
        const resp = await fetch(`${cfg.apiBase}/api/auth/devices`, {
          headers: { Authorization: `Bearer ${sesion.sessionToken}` },
        });
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok || !json.ok) {
          list.innerHTML = `<p class="text-[12px] text-[#ff5f52]">${_esc(json.error || "Error al cargar dispositivos")}</p>`;
          return;
        }
        const devs = json.devices || [];
        list.innerHTML = devs.map((d) => {
          const esActual = d.id === json.currentDeviceId;
          return `
            <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#18181d] border border-white/[0.06]">
              <div class="min-w-0">
                <p class="text-xs font-bold text-white truncate">${_esc(d.name)} ${esActual ? '<span class="ml-1 text-[10px] text-[#83da85]">(Este dispositivo)</span>' : ""}</p>
                <p class="text-[10px] text-[#8e8e93]">Último acceso: ${new Date(d.lastSeenAt).toLocaleString("es-AR")}</p>
              </div>
              ${esActual ? "" : `<button type="button" onclick="window.AsistenteAuth.revocarDispositivo('${_esc(d.id)}')" class="text-[11px] text-[#ff5f52] hover:underline font-bold flex-shrink-0">Revocar</button>`}
            </div>`;
        }).join("") || `<p class="text-xs text-[#8e8e93]">No hay dispositivos registrados.</p>`;
      } catch (_e) {
        list.innerHTML = `<p class="text-[12px] text-[#8e8e93]">Sin conexión para consultar dispositivos.</p>`;
      }
    },

    async revocarDispositivo(deviceId) {
      const sesion = _rt()?.sesionVigente();
      const cfg = _cfg();
      if (!sesion || !cfg.apiBase) return;
      await fetch(`${cfg.apiBase}/api/auth/devices/${encodeURIComponent(deviceId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${sesion.sessionToken}` },
      }).catch(() => {});
      this.cargarDispositivos();
    },

    async cambiarPinLogueada() {
      const rt = _rt();
      const sesion = rt?.sesionVigente();
      const cfg = _cfg();
      const msg = document.getElementById("ss-chg-pin-msg");
      const show = (t, ok) => {
        if (!msg) return;
        msg.textContent = t;
        msg.className = `text-[12px] ${ok ? "text-[#83da85]" : "text-[#ff5f52]"}`;
        msg.classList.remove("hidden");
      };
      if (!sesion) { show("Sesión expirada.", false); return; }
      const currentPin = (document.getElementById("ss-chg-pin-cur")?.value || "").trim();
      const newPin = (document.getElementById("ss-chg-pin-new")?.value || "").trim();
      const confirmPin = (document.getElementById("ss-chg-pin-conf")?.value || "").trim();
      const val = rt.validarPinFormato(newPin);
      if (!val.ok) { show(val.error, false); return; }
      if (newPin !== confirmPin) { show("Los nuevos PIN no coinciden.", false); return; }

      try {
        const resp = await fetch(`${cfg.apiBase}/api/auth/pin/change`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${sesion.sessionToken}` },
          body: JSON.stringify({ currentPin, newPin, confirmPin }),
        });
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok || !json.ok) { show(json.error || "No se pudo cambiar el PIN.", false); return; }
        show("✓ PIN actualizado correctamente.", true);
        ["ss-chg-pin-cur", "ss-chg-pin-new", "ss-chg-pin-conf"].forEach((id) => {
          const el = document.getElementById(id);
          if (el) el.value = "";
        });
      } catch (_e) {
        show("Sin conexión para actualizar el PIN.", false);
      }
    },

    async cerrarSesion() {
      const rt = _rt();
      const sesion = rt?.sesionVigente();
      const cfg = _cfg();
      if (sesion && cfg.apiBase) {
        await fetch(`${cfg.apiBase}/api/auth/logout`, {
          method: "POST",
          headers: { Authorization: `Bearer ${sesion.sessionToken}` },
        }).catch(() => {});
      }
      rt?.limpiarSesion();
      if (root.SomaticShell) root.SomaticShell.cerrarTodo();
      this.abrirGate("login");
    },

    abrirModalSync() {
      _inyectarModalesAuthYSync();
      if (root.SomaticShell) root.SomaticShell.cerrarTodo();
      const m = document.getElementById("ss-modal-sync");
      if (!m) return;
      this._renderModalSync();
      m.classList.remove("hidden");
      m.classList.add("flex");
    },

    _renderModalSync() {
      const rt = _rt();
      const cola = rt ? rt.leerColaOffline() : [];
      const st = document.getElementById("ss-sync-modal-status");
      const tm = document.getElementById("ss-sync-modal-time");
      const retryAll = document.getElementById("ss-sync-retry-all");
      const list = document.getElementById("ss-sync-queue-list");
      if (st) {
        st.textContent = _syncState.status === "syncing"
          ? "Sincronizando con Notion..."
          : _syncState.status === "error"
            ? `Error: ${_syncState.message}`
            : "Sincronizado en tiempo real";
      }
      if (tm) {
        tm.textContent = _syncState.syncedAt
          ? `Última sincronización: ${new Date(_syncState.syncedAt).toLocaleString("es-AR")}`
          : "Esperando primera sincronización";
      }
      if (retryAll) retryAll.classList.toggle("hidden", cola.length === 0);
      if (list) {
        if (cola.length === 0) {
          list.innerHTML = `<p class="text-xs text-[#83da85] py-3 text-center">✓ No hay cambios pendientes de sincronizar.</p>`;
        } else {
          list.innerHTML = cola.map((item) => `
            <div class="p-3 rounded-xl bg-[#18181d] border ${item.status === "error" ? "border-[#ff5f52]/40" : "border-white/[0.08]"} space-y-1.5">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="text-xs font-bold text-white truncate">${_esc(item.resumen || item.accion)}</p>
                  <p class="text-[10px] text-[#8e8e93]">${new Date(item.createdAt).toLocaleString("es-AR")}</p>
                </div>
                <div class="flex items-center gap-2 flex-shrink-0">
                  <button type="button" onclick="window.AsistenteAuth.reintentarItem('${_esc(item.id)}')" class="text-[11px] text-[#83da85] hover:underline font-bold">Reintentar</button>
                  <button type="button" onclick="window.AsistenteAuth.descartarItem('${_esc(item.id)}')" class="text-[11px] text-[#ff5f52] hover:underline">Descartar</button>
                </div>
              </div>
              ${item.lastError ? `<p class="text-[11px] text-[#ff5f52]">Detalle: ${_esc(item.lastError)}</p>` : ""}
            </div>`).join("");
        }
      }
    },

    async sincronizarAhora() {
      const rt = _rt();
      const sesion = rt?.sesionVigente();
      const cfg = _cfg();
      const modulo = _detectarModuloActual();
      if (!sesion || !cfg.apiBase || !modulo) return;

      _syncState = { ..._syncState, status: "syncing" };
      _actualizarIndicadorSyncUI();
      this._renderModalSync();

      const res = await rt.sincronizarModuloDirecto({ apiBase: cfg.apiBase, sessionToken: sesion.sessionToken, modulo });
      if (res.requireAuth) {
        this.abrirGate("login");
        return;
      }
      if (res.ok) {
        _syncState = { status: "ok", syncedAt: res.syncedAt, message: "" };
        window.dispatchEvent(new CustomEvent("asistente:sync-updated", { detail: { modulo, data: res.data, syncedAt: res.syncedAt, fromCache: false } }));
      } else {
        _syncState = { ..._syncState, status: "error", message: res.error || "Error al sincronizar" };
      }
      _actualizarIndicadorSyncUI();
      this._renderModalSync();
    },

    async reintentarTodos(opts = {}) {
      const rt = _rt();
      const sesion = rt?.sesionVigente();
      const cfg = _cfg();
      if (!sesion || !cfg.apiBase) return;
      const cola = rt.leerColaOffline();
      if (cola.length === 0) return;
      const res = await rt.reintentarColaOffline({ apiBase: cfg.apiBase, sessionToken: sesion.sessionToken });
      if (res.requireAuth) {
        this.abrirGate("login");
        return;
      }
      _actualizarIndicadorSyncUI();
      this._renderModalSync();
      if (!opts.silencioso && root.SomaticShell && typeof root.SomaticShell.mostrarToastConfirmacion === "function") {
        if (res.sincronizados > 0) root.SomaticShell.mostrarToastConfirmacion(`✓ ${res.sincronizados} cambio(s) sincronizado(s) con Notion.`);
      }
      if (res.sincronizados > 0) this.sincronizarAhora();
    },

    async reintentarItem(id) {
      const rt = _rt();
      const sesion = rt?.sesionVigente();
      const cfg = _cfg();
      if (!sesion || !cfg.apiBase) return;
      await rt.reintentarColaOffline({ apiBase: cfg.apiBase, sessionToken: sesion.sessionToken, onlyId: id });
      _actualizarIndicadorSyncUI();
      this._renderModalSync();
    },

    descartarItem(id) {
      _rt()?.eliminarDeColaOffline(id);
      _actualizarIndicadorSyncUI();
      this._renderModalSync();
    },

    async escribirEnNotion(accion, datos, resumen = "") {
      const rt = _rt();
      const sesion = rt?.sesionVigente();
      const cfg = _cfg();
      const res = await rt.escribirNotionDirecto({
        apiBase: cfg.apiBase,
        sessionToken: sesion?.sessionToken || "",
        accion,
        datos,
        resumen,
      });
      _actualizarIndicadorSyncUI();
      if (res.requireAuth) {
        this.abrirGate("login");
      }
      return res;
    },
  };

  if (typeof window !== "undefined") {
    window.addEventListener("online", () => {
      _actualizarIndicadorSyncUI();
      AsistenteAuth.reintentarTodos({ silencioso: false });
    });
    window.addEventListener("offline", () => {
      _actualizarIndicadorSyncUI();
    });
    if (typeof document !== "undefined") {
      document.addEventListener("DOMContentLoaded", () => {
        AsistenteAuth.init();
      });
    }
  }

  if (typeof module !== "undefined" && module.exports) module.exports = AsistenteAuth;
  if (root) root.AsistenteAuth = AsistenteAuth;
})(typeof window !== "undefined" ? window : globalThis);
