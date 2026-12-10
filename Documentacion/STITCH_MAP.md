# Mapa de Pantallas de Google Stitch — AsistenteSabry

Índice de trazabilidad entre el proyecto **Asistente de Sabry** en [Google Stitch](https://stitch.google.com/projects/702878091760301103?node-id=dd3b3b628f034578879ee6669bd4f132) y su implementación en código, agrupado por **Flujo / Módulo** y **Versión**.

---

## 1. Inicio (`inicio.html`)

| Pantalla / Artefacto en Stitch | Versión | Implementación en código |
|---|---|---|
| `Inicio - AsistenteSabry v4.46` | `v4.75` | `inicio.html` |
| `Modal Edición de Foco Diario - Inicio` | `v4.86` | `inicio.html` (`#widget-foco-inicio`, `#modal-foco-diario`) |
| `Definir Foco & Intención Diaria (v4.87 - ABM & Notion)` | `v4.87` | `inicio.html` + `extract_and_audit.py` (`guardar_foco_diario`) |
| `Historial de Focos por Fase del Ciclo (v4.87)` | `v4.87` | `inicio.html` (`#modal-historial-foco`, `inicioFocoHistorial`) |
| `Time Blocking Diario en Inicio (v4.96)` & `Time Blocking - Bloque Manual y Aviso Solapamiento (v4.96)` | `v4.96` / `v4.100` | Se trasladaron a [`planificador.html`](../planificador.html) (`#widget-time-blocking`, modales manual/solapamiento/sincronización, navegación Hoy/Mañana, bandeja rápida 2 MINUTOS y pestañas móviles) + [`src/utils/time_blocking_logic.js`](../src/utils/time_blocking_logic.js) + [`src/utils/time_blocking_page.js`](../src/utils/time_blocking_page.js). Inicio ya no renderiza este módulo. |

---

## 1.1. Planificador (`planificador.html`)

| Pantalla / Artefacto en Stitch | Versión | Implementación en código |
|---|---|---|
| [`Time Blocking Diario en Inicio (v4.96)`](https://stitch.google.com/projects/702878091760301103?node-id=dd3b3b628f034578879ee6669bd4f132) | `v4.96` / `v4.100` | [`planificador.html`](../planificador.html) (`#widget-time-blocking`, grilla desktop, bandeja filtrable, bandeja rápida 2 MINUTOS con drag-and-drop/sincronización en lote, y vistas móviles Pendientes / 2 minutos / Grilla horaria) |
| [`Inicio · Accesos Directos (v4.87)`](https://stitch.google.com/projects/702878091760301103?node-id=node_13216534180944388546) (desktop) y [`Mobile`](https://stitch.google.com/projects/702878091760301103?node-id=node_9690940483393957767) | `v4.103` | [`inicio.html`](../inicio.html) (`#widget-accesos-inicio` → tarjeta `#acceso-clavefuerte` con enlace a `https://contras.ai.studio/`, junto a los accesos de Finanzas y Salud) |
| [`Time Blocking - Bloque Manual y Aviso Solapamiento (v4.96)`](https://stitch.google.com/projects/702878091760301103?node-id=71251b547e864fc7be357eb322053d23) | `v4.96` / `v4.100` | [`planificador.html`](../planificador.html) (`#modal-tb-manual`, `#modal-tb-solapamiento`, `#modal-tb-confirm-sync` y mini-timer) |

## 2. Agenda Personal (`agenda-personal.html`)

| Pantalla / Artefacto en Stitch | Versión | Implementación en código |
|---|---|---|
| `Agenda personal - AsistenteSabry v4.46` | `v4.14` | `agenda-personal.html` |
| `Agenda personal (v4.80) - AsistenteSabry` | `v4.77` | `agenda-personal.html` |
| `Modal Crear y Editar Evento - Agenda Personal` | `v4.36` / `v4.38` | `agenda-personal.html` (`#modal-crear-tarea`) |
| `Detalle de Evento Seleccionado - Agenda personal (v4.80)` | `v4.86` | `agenda-personal.html` (`#modal-detalle-evento`) + `src/utils/dom_render.js` |

---

## 3. Recordatorios (`recordatorios-diarios.html` / `recordatorios-varios.html`)

| Pantalla / Artefacto en Stitch | Versión | Implementación en código |
|---|---|---|
| `Recordatorios diarios - AsistenteSabry v4.46` | `v3.3` / `v4.45` | `recordatorios-diarios.html` |
| `Modal Edición de Tarea - Recordatorios diarios` | `v4.65` / `v4.85` | `recordatorios-diarios.html` (`#modal-editar-diario`) |
| `Recordatorios varios - AsistenteSabry v4.46` | `v4.7` / `v4.77` | `recordatorios-varios.html` |
| `Estados de Vacío Compasivos - Agenda & Recordatorios` | `v4.62` / `v4.86` | `src/utils/dom_render.js` |

---

## 4. Finanzas (`finanzas.html`)

| Pantalla / Artefacto en Stitch | Versión | Implementación en código |
|---|---|---|
| `Finanzas - AsistenteSabry v4.46` | `v4.41` / `v4.78` | `finanzas.html` |
| `Modal Registrar Ingreso y Gasto - Finanzas` | `v4.41` | `finanzas.html` |
| `Modal Finanzas Cuotas TC - AsistenteSabry v4.46` | `v4.42` / `v4.56` | `finanzas.html` |
| `Flujo Crítico: Modales Encadenados (Finanzas Cuotas TC → Creación en Vuelo)` | `v4.81` | `finanzas.html` (`#modal-fin-opcion-vuelo`) |

---

## 5. Salud (`salud.html`)

| Pantalla / Artefacto en Stitch | Versión | Implementación en código |
|---|---|---|
| `Salud - AsistenteSabry v4.46` | `v4.44` / `v4.54` | `salud.html` |
| `Historial de Síntomas y Ciclos Pasados - Salud` | `v4.61` / `v4.75` | `salud.html` |
| `Historial de Síntomas con Guardrails Destructivos - Salud` | `v4.61` / `v4.83` | `salud.html` (`#salud-undo-toast`) |
| `Modal Editar Fase del Ciclo & Agregar Síntoma - Salud` | `v4.44` / `v4.58` | `salud.html` |
| `Modal Salud Control Médico y Terapia - AsistenteSabry v4.46` | `v4.44` / `v4.57` | `salud.html` |
| `Flujo Crítico: Modales Encadenados (Salud: Síntoma → Medicamento en Vuelo)` | `v4.83` | `salud.html` (`#modal-salud-med-vuelo`) |
| `Modal Registrar en Energía Guiado (v4.92 - Salud)` & `Modal Registrar en Energía - Factor de Recarga (v4.92)` | `v4.92` | `salud.html` (`#modal-energia`) + `src/utils/salud_logic.js` |

---

## 6. Ocio (`ocio.html`)

| Pantalla / Artefacto en Stitch | Versión | Implementación en código |
|---|---|---|
| `Ocio - AsistenteSabry v4.46 (Notion Hub)` | `v4.49`–`v4.51` | `ocio.html` |
| `Modal Ocio ABM Multimedia (Notion Hub)` | `v4.50` / `v4.51` | `ocio.html` (`#mediaModal`) |
| `Flujo Crítico: Modales Encadenados (Ocio: Libro → Crear Autor en Vuelo)` | `v4.82` | `ocio.html` (`#modal-ocio-autor-vuelo`) |

---

## 7. Gestión Emocional (`gestion-emocional.html`)

| Pantalla / Artefacto en Stitch | Versión | Implementación en código |
|---|---|---|
| `Gestión emocional - AsistenteSabry v4.46` | `v4.52` / `v4.68` / `v4.84` | `gestion-emocional.html` |
| `Gestión Emocional - Herramientas Conscientes & Protocolo S.T.O.P.` | `v4.75` / `v4.78` | `gestion-emocional.html` |
| `Modal Protocolo Guiado S.T.O.P. - AsistenteSabry v4.46` | `v4.52` / `v4.78` | `gestion-emocional.html` |

---

## 8. Relaciones y Límites (`relaciones-y-limites.html`)

| Pantalla / Artefacto en Stitch | Versión | Implementación en código |
|---|---|---|
| `Relaciones y límites - AsistenteSabry v4.46` | `v4.53` | `relaciones-y-limites.html` |
| `Modal ABM Afirmaciones y Frases Asertivas - Relaciones y Límites` | `v4.53` / `v4.78` | `relaciones-y-limites.html` |

---

## 9. Desarrollo Personal (`desarrollo-personal.html`)

| Pantalla / Artefacto en Stitch | Versión | Implementación en código |
|---|---|---|
| `Desarrollo personal - AsistenteSabry v4.46` | `v4.55` | `desarrollo-personal.html` |
| `Desarrollo personal - CRUD de Recursos & Prácticas` | `v4.63` / `v4.80` | `desarrollo-personal.html` |
| `Modal Desarrollo Personal` & `Modal Crear y Editar Recurso Multimodal` | `v4.55` / `v4.63` | `desarrollo-personal.html` |
| `Flujo Crítico: Modales Encadenados (Práctica → Recurso en Vuelo)` | `v4.73` | `desarrollo-personal.html` (`#modal-recurso-vuelo`) |
| `Flujo Crítico: Confirmación Destructiva & Guardrail Compasivo` | `v4.74` | `desarrollo-personal.html` (`#modal-guardrail-desarrollo`, `#modal-papelera-dp`) |
| `Modal Desarrollo Personal - Paso 1: Elegir Pilar y Tipo (v4.94)` & `Paso 2: Detalle Guiado (v4.94)` | `v4.94` | `desarrollo-personal.html` (`#modal-desarrollo`) |
| `Modal Desarrollo Personal - Paso 2: Ejercicio Práctico con Hábito (v4.95)` | `v4.95` | `desarrollo-personal.html` + `habitos-y-disciplina.html` + `extract_and_audit.py` |

---

## 10. Hábitos y Disciplina (`habitos-y-disciplina.html`)

| Pantalla / Artefacto en Stitch | Versión | Implementación en código |
|---|---|---|
| `Hábitos y disciplina - AsistenteSabry v4.46` | `v4.66` / `v4.67` | `habitos-y-disciplina.html` |
| `Matriz de Rachas y Heatmap Anual de Hábitos` | `v4.75` | `habitos-y-disciplina.html` |
| `Modal Crear y Editar Hábito` & `Modal Crear y Editar Formación` | `v4.66` / `v4.67` | `habitos-y-disciplina.html` |
| `Flujo Crítico: Modales Encadenados (Hábito → Formación en Vuelo)` | `v4.75` | `habitos-y-disciplina.html` |
| `Hábitos Diarios, Check Rápido & Matriz Real (v4.93)` | `v4.93` | `habitos-y-disciplina.html` + `src/utils/habitos_logic.js` + `extract_and_audit.py` |

---

## 11. Shell Transversal, Guardrails & Assets (`somatic_shell.js` / `dom_render.js` / PWA)

| Pantalla / Artefacto en Stitch | Versión | Implementación en código |
|---|---|---|
| `Command Palette Spotlight (Cmd + K)` | `v4.57` / `v4.75` | `src/utils/somatic_shell.js` (`#ss-modal-spotlight`) |
| `Modal Atajos de Teclado & Modo Focus` | `v4.62` / `v4.75` | `src/utils/somatic_shell.js` (`#ss-modal-atajos`) |
| `Centro de Notificaciones Somáticas & Feed de Actividad` | `v4.64` / `v4.75` | `src/utils/somatic_shell.js` (`#ss-drawer-notifs`) |
| `Centro de Notificaciones Somáticas - Zero Inbox Somático (Todo en Calma)` | `v4.75` | `src/utils/somatic_shell.js` (`_iniciarBoxBreathing`) |
| `Alerta Somática: 2h+ sin Pausa en Planificador (Toast + Drawer + Registro Emocional Notion)` | `v4.97` | `src/utils/somatic_shell.js` (`#ss-toast-pausa`, `sincronizarAlertaSinPausa`, `_guardarRegistroEmocionalPausa`) + `src/utils/time_blocking_logic.js` (`evaluarAlertaSinPausaDetallada`) + `planificador.html` |
| `Modal Configuración y Preferencias de Alertas Somáticas` | `v4.75` / `v4.97` | `src/utils/somatic_shell.js` (`#ss-modal-prefs`, Blindaje Nocturno `01:30–06:00 AM`) |
| `Centro de Exportación de Reportes Clínicos y Financieros` | `v4.62` / `v4.75` | `src/utils/somatic_shell.js` (`#ss-modal-exportar`) |
| `Modo de Resguardo Offline / Notion Sync Fallback` | `v4.62` / `v4.75` | `src/utils/somatic_shell.js` (`#ss-offline-banner`) |
| `Modal Guardrail Destructivo Compasivo` & `Retorno Seguro en Modales` | `v4.73`–`v4.83` | Modales de confirmación + Capa 2 en módulos |
| `manifest.json`, `Recursos web.md`, Favicon & Apple Touch Icon | `v4.16` | `manifest.json`, `sw.js`, `grafica/` |
| Documentos de referencia (`Auditoría UX`, `Guía UX Mensajes de Error`) | `v4.46` | Base de referencia en Stitch / `Documentacion/DESIGN.md` |
| Variantes mobile de las 12 pantallas operativas | `v4.97` / `v4.100` | CSS responsive compartido en `src/styles/input.css` / `styles.css`, drawer lateral, bottom sheets y scroll táctil; Planificador suma pestañas Pendientes / 2 minutos / Grilla horaria y acciones rápidas |

---

## 12. Exportación revisada de pantallas Stitch

Revisión visual realizada el `2026-12-04`. La carpeta [`stitch_export/`](../stitch_export/) contiene las capturas y los HTML exportados; al compararlos con el código vigente se conserva esta trazabilidad.

| # | Artefacto revisado | Observación visual | Implementación vigente |
|---|---|---|---|
| 1 | [`Bienvenida-Sabri.png`](../stitch_export/screenshots/Bienvenida-Sabri.png) / [`Bienvenida-Sabri.html`](../stitch_export/html/Bienvenida-Sabri.html) | Estado vacío de bienvenida, fondo oscuro y acceso principal destacado. Usa la marca anterior `Bitácora IT` en metadatos/artefactos exportados. | [`inicio.html`](../inicio.html): conserva el estado de bienvenida con “Bienvenida Sabry”, navegación lateral y widgets operativos vigentes. |
| 2 | [`Dashboard-Refinado.png`](../stitch_export/screenshots/Dashboard-Refinado.png) / [`Dashboard-Refinado.html`](../stitch_export/html/Dashboard-Refinado.html) | Dashboard principal con tarjetas de bitácoras, tareas planificadas, métricas de consistencia y advertencia somática. Exportación heredada con nomenclatura `Bitácora IT`. | [`inicio.html`](../inicio.html): conserva widgets vivos de foco, bienestar y accesos; Time Blocking vive en [`planificador.html`](../planificador.html). |
| 3 | [`Agenda-Personal.png`](../stitch_export/screenshots/Agenda-Personal.png) / [`Agenda-Personal.html`](../stitch_export/html/Agenda-Personal.html) | Agenda con eventos, mañana y sección de recordatorios. | [`agenda-personal.html`](../agenda-personal.html): incluye la grilla operativa, creación/edición de eventos y modal de detalle seleccionado vigente. |
| 4 | [`Tareas-Planificadas.png`](../stitch_export/screenshots/Tareas-Planificadas.png) / [`Tareas-Planificadas.html`](../stitch_export/html/Tareas-Planificadas.html) | Vista de tarjetas de progreso y tareas planificadas sin menú lateral desplegado. | [`planificador.html`](../planificador.html): sección `#widget-time-blocking` con vista Hoy/Mañana, métricas móviles y alternancia entre lista y grilla completa. |
| 5 | [`Tareas-Planificadas-Menu-Desplegado.png`](../stitch_export/screenshots/Tareas-Planificadas-Menu-Desplegado.png) / [`Tareas-Planificadas-Menu-Desplegado.html`](../stitch_export/html/Tareas-Planificadas-Menu-Desplegado.html) | Estado de tareas planificadas con menú lateral activo y opción “Planificador” resaltada. | [`planificador.html`](../planificador.html) + shell transversal vigente: navegación lateral compartida y estado activo del módulo. |
| 6 | [`Menu-Navegacion.png`](../stitch_export/screenshots/Menu-Navegacion.png) / [`Menu-Navegacion.html`](../stitch_export/html/Menu-Navegacion.html) | Navegación lateral contra dashboard vacío: logo, usuario y enlaces principales. | [`src/utils/somatic_shell.js`](../src/utils/somatic_shell.js): mantiene el shell compartido, navegación de módulos y acción de menú responsiva. |
| 7 | [`Menu-Desplegado.png`](../stitch_export/screenshots/Menu-Desplegado.png) / [`Menu-Desplegado.html`](../stitch_export/html/Menu-Desplegado.html) | Estado desplegado sobre bienvenida, con dashboard personal, agenda personal y botón de configuración. | [`inicio.html`](../inicio.html) + [`src/utils/somatic_shell.js`](../src/utils/somatic_shell.js): navegación vigente y preferencias somáticas centralizadas. |

### Regla de vigencia

- Las exportaciones anteriores al cambio de marca o sin correspondencia funcional se consideran **referencias visuales**, no copias exactas obligatorias.
- El código vigente, los IDs de componentes y [`Documentacion/DESIGN.md`](DESIGN.md) mandan sobre variaciones menores de Stitch.
- Ante una discrepancia funcional o de alcance, verificar el código antes de reemplazar lo documentado en este mapa.
