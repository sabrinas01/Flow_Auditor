"""
MÓDULO: extract_and_audit.py — Sincronización Horaria y Limpieza de Red
DESCRIPCIÓN: Script extractor backend seguro que corre en GitHub Actions de forma horaria.
No hardcodees un número de versión acá: la versión real que ve el usuario
sale del último tag de git (ver obtener_version_actual()) y de PRD/SRS.
Conecta con la API de Notion, clasifica las tareas cronológicamente
en tres bloques (Ayer, Hoy, Mañana) bajo huso GMT-3 y reescribe
dinámicamente el archivo index.html usando expresiones regulares.
Se eliminó la telemetría e inyección del contador de peticiones.
AUTOR: Tu Mentor de Programación y Ciberseguridad (IT Functional Analyst Sabrina)

CORRECCIONES APLICADAS (revisión de mentoría):
1. Indentación: todo el bloque headers/try/except ahora está DENTRO de la función.
   Antes quedaba a nivel de módulo y se ejecutaba solo al importar el archivo,
   usando una variable local 'url' que no existía en ese scope -> NameError.
2. Escape de "</" en el JSON inyectado en <script>, para evitar que un estado
   de Notion con ese texto literal cierre el bloque de script prematuramente.
3. Se agregó timeout=15 al requests.post (antes podía colgarse sin límite).
4. Se restauró el print del error comentado en validar_credenciales().
"""

# NOTA para Raine — Documentación breve y práctica: BOM + RAM tests
#
# BOM (Bill of Materials)
# - Qué es: inventario reproducible de dependencias (paquetes, versiones y hashes).
# - Por qué: reproducibilidad y seguridad (auditorías y detección de cambios).
# - Qué guardar aquí: .bom/requirements.txt (o poetry.lock), y artefactos de auditoría (.bom/pip-audit.json).
# - Comprobaciones CI: regenerar BOM en CI y fallar si difiere del archivo versionado; ejecutar pip-audit.
#
# RAM tests (tests de memoria)
# - Objetivo: detectar regresiones en el consumo de memoria (picos y fugas).
# - Unit tests: tracemalloc para funciones puras (no requieren red).
# - Integration tests: arrancar el script en un subprocess y medir RSS con psutil; definir umbrales y fallar si se exceden.
# - Notas: No llamar a la API real en unit tests; mockear requests. En integración se puede usar claves dummy largas para pasar las comprobaciones de formato y dejar que el proceso falle rápidamente si hay error de red.
#
# Pasos resumidos:
# 1) Generar y commitear .bom/requirements.txt (p.ej. `pip freeze > .bom/requirements.txt`).
# 2) Añadir tests/ (ejemplos incluidos en la rama) y workflow CI que: 1) valide BOM, 2) ejecute pip-audit, 3) corra tests de memoria.
# 3) Ajustar umbrales de memoria a los valores reales del runner (por defecto en esta rama: unit=5MB, integration=200MB).

import io
import os
import sys
import json
import re
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path
from dotenv import load_dotenv
import requests
import psutil

from src.utils.env_helper import get_env_var

UMBRAL_RAM_MB = 50


BASE_DIR = Path(__file__).resolve().parent
env_path = BASE_DIR / ".env"


def cargar_env_local(ruta_env):
    """Carga variables desde un archivo .env local, detectando y normalizando
    BOM (Byte Order Mark) de UTF-8-SIG o UTF-16 LE/BE antes de parsearlo.
    Windows (PowerShell, Notepad) suele generar .env con estas firmas, y
    python-dotenv no las normaliza solo -> SRS-FR-M1-104.
    """
    contenido_crudo = ruta_env.read_bytes()

    if contenido_crudo.startswith(b"\xff\xfe") or contenido_crudo.startswith(b"\xfe\xff"):
        encoding = "utf-16"
        print("[ADVERTENCIA] BOM detectado en .env (UTF-16) — normalizado automáticamente")
    elif contenido_crudo.startswith(b"\xef\xbb\xbf"):
        encoding = "utf-8-sig"
        print("[ADVERTENCIA] BOM detectado en .env (UTF-8) — normalizado automáticamente")
    else:
        encoding = "utf-8"

    texto_normalizado = contenido_crudo.decode(encoding)
    load_dotenv(stream=io.StringIO(texto_normalizado))


# Cargar configuración de variables de entorno si estamos en entorno local
if os.getenv("GITHUB_ACTIONS") != "true" and env_path.exists():
    cargar_env_local(env_path)

# Resolución de variables tolerante a múltiples nomenclaturas redundantes
NOTION_API_KEY = os.getenv("NOTION_API_KEY") or os.getenv("NOTION_TOKEN")
DB_RECORDATORIOS_DIARIOS = os.getenv("NOTION_DB_RECORDATORIOS_DIARIOS") or os.getenv("NOTION_DATABASE_ID") or os.getenv("NOTION_DB_ID")
DB_RECORDATORIOS_VARIOS = os.getenv("NOTION_DB_RECORDATORIOS_VARIOS")
DB_AGENDA_EVENTOS = os.getenv("NOTION_DB_EVENTOS")
DB_INGRESOS = os.getenv("NOTION_DB_INGRESOS")
DB_EGRESOS = os.getenv("NOTION_DB_EGRESOS")
DB_CUOTAS_TARJETA = os.getenv("NOTION_DB_CUOTASPENDIENTES") or os.getenv("NOTION_DB_TARJETA")
DB_SESIONES = os.getenv("NOTION_DB_SESIONES")
DB_CICLO = os.getenv("NOTION_DB_CICLO")
DB_SALUD_PENDIENTES = os.getenv("NOTION_DB_SALUD_PENDIENTES")
DB_LIBROS = os.getenv("NOTION_DB_LIBROS") or os.getenv("NOTION_DB_LIBRO")
DB_SERIES = os.getenv("NOTION_DB_SERIES")
DB_PELICULAS = os.getenv("NOTION_DB_PELICULAS")
DB_GESTION_EMOCIONAL = os.getenv("NOTION_DB_GESTION_EMOCIONAL")
DB_EMOCIONES = os.getenv("NOTION_DB_EMOCIONES")
DB_RELACIONES = os.getenv("NOTION_DB_RELACIONES")
DB_FRASES = os.getenv("NOTION_DB_FRASES")
DB_DESARROLLO_PERSONAL = os.getenv("NOTION_DB_DESARROLLO_PERSONAL")
DB_HABITOS = os.getenv("NOTION_DB_HABITOS")
DB_FORMACIONES = os.getenv("NOTION_DB_FORMACIONES")
DB_SALUD_ENERGIA = os.getenv("NOTION_DB_SALUD_ENERGIA")
DB_FOCO_DIARIO = os.getenv("NOTION_DB_FOCO_DIARIO")
DB_TIME_BLOCKS = os.getenv("NOTION_DB_TIME_BLOCKS")


def validar_credenciales():
    try:
        # Uso de helper interno para resolución robusta de variables de entorno
        global NOTION_API_KEY, DB_RECORDATORIOS_DIARIOS, DB_RECORDATORIOS_VARIOS, DB_AGENDA_EVENTOS, DB_INGRESOS, DB_EGRESOS, DB_CUOTAS_TARJETA, DB_SESIONES, DB_CICLO, DB_SALUD_PENDIENTES, DB_LIBROS, DB_SERIES, DB_PELICULAS, DB_GESTION_EMOCIONAL, DB_EMOCIONES, DB_RELACIONES, DB_FRASES, DB_DESARROLLO_PERSONAL, DB_HABITOS, DB_FORMACIONES, DB_SALUD_ENERGIA, DB_FOCO_DIARIO, DB_TIME_BLOCKS
        NOTION_API_KEY = get_env_var(["NOTION_API_KEY", "NOTION_TOKEN"], required=True, min_length=20)
        DB_RECORDATORIOS_DIARIOS = get_env_var(["NOTION_DB_RECORDATORIOS_DIARIOS", "NOTION_DATABASE_ID", "NOTION_DB_ID"], required=True, min_length=32)
        # Opcionales: su ausencia (o cualquier fallo al consultarlas) no debe abortar
        # la sincronización de Recordatorios Diarios — ver sincronizar_recordatorios_varios(),
        # sincronizar_agenda_personal(), sincronizar_finanzas() y sincronizar_salud().
        DB_RECORDATORIOS_VARIOS = get_env_var(["NOTION_DB_RECORDATORIOS_VARIOS"], required=False)
        DB_AGENDA_EVENTOS = get_env_var(["NOTION_DB_EVENTOS"], required=False)
        DB_INGRESOS = get_env_var(["NOTION_DB_INGRESOS"], required=False)
        DB_EGRESOS = get_env_var(["NOTION_DB_EGRESOS"], required=False)
        DB_CUOTAS_TARJETA = get_env_var(["NOTION_DB_CUOTASPENDIENTES", "NOTION_DB_TARJETA"], required=False)
        DB_SESIONES = get_env_var(["NOTION_DB_SESIONES"], required=False)
        DB_CICLO = get_env_var(["NOTION_DB_CICLO"], required=False)
        DB_SALUD_PENDIENTES = get_env_var(["NOTION_DB_SALUD_PENDIENTES"], required=False)
        DB_LIBROS = get_env_var(["NOTION_DB_LIBROS", "NOTION_DB_LIBRO"], required=False)
        DB_SERIES = get_env_var(["NOTION_DB_SERIES"], required=False)
        DB_PELICULAS = get_env_var(["NOTION_DB_PELICULAS"], required=False)
        DB_GESTION_EMOCIONAL = get_env_var(["NOTION_DB_GESTION_EMOCIONAL"], required=False)
        DB_EMOCIONES = get_env_var(["NOTION_DB_EMOCIONES"], required=False)
        DB_RELACIONES = get_env_var(["NOTION_DB_RELACIONES"], required=False)
        DB_FRASES = get_env_var(["NOTION_DB_FRASES"], required=False)
        DB_DESARROLLO_PERSONAL = get_env_var(["NOTION_DB_DESARROLLO_PERSONAL"], required=False)
        DB_HABITOS = get_env_var(["NOTION_DB_HABITOS"], required=False)
        DB_FORMACIONES = get_env_var(["NOTION_DB_FORMACIONES"], required=False)
        DB_SALUD_ENERGIA = get_env_var(["NOTION_DB_SALUD_ENERGIA"], required=False)
        DB_FOCO_DIARIO = get_env_var(["NOTION_DB_FOCO_DIARIO"], required=False)
        DB_TIME_BLOCKS = get_env_var(["NOTION_DB_TIME_BLOCKS"], required=False)
    except (EnvironmentError, ValueError) as e:
        print(f"❌ [ERROR CRÍTICO]: {e}")
        sys.exit(1)


def verificar_consumo_ram(umbral_mb=UMBRAL_RAM_MB):
    """Monitorea el consumo de RAM (RSS) del proceso actual y registra una alerta
    si supera el umbral, sin detener la ejecución (SRS Escenario 4 — Validación
    de Consumo de Recursos). Devuelve el RSS actual en MB."""
    proceso = psutil.Process(os.getpid())
    rss_mb = proceso.memory_info().rss / (1024 * 1024)
    if rss_mb > umbral_mb:
        print(f"[ALERTA] Consumo RAM > {umbral_mb}MB (actual: {rss_mb:.1f} MB) — revisando fugas de memoria")
    return rss_mb


def obtener_version_actual():
    """Obtiene el último tag de Git como versión, o 'dev' si no hay tags (SRS-FR-M2-204)."""
    try:
        version = subprocess.check_output(
            ["git", "describe", "--tags", "--abbrev=0"],
            cwd=BASE_DIR,
            stderr=subprocess.DEVNULL
        ).decode().strip()
        return version
    except subprocess.CalledProcessError:
        return "dev"


def calcular_timestamps_sincronizacion(ahora_utc):
    """A partir de una marca UTC, calcula hora local (GMT-3) y la próxima sincronización
    (+1 hora exacta desde la hora local, SRS-FR-M2-202/M3-304). Devuelve strings
    formateados "DD/MM/YYYY HH:MM:SS" listos para inyectar en index.html."""
    ahora_argentina = ahora_utc - timedelta(hours=3)
    proxima_sincro = ahora_argentina + timedelta(hours=1)

    fmt = "%d/%m/%Y %H:%M:%S"
    return {
        "local": ahora_argentina.strftime(fmt),
        "proxima": proxima_sincro.strftime(fmt),
        "servidor": ahora_utc.strftime(fmt),
    }


def evaluar_bloque_temporal(fecha_str):
    """Evalúa la marca temporal de la tarea mapeándola a las ventanas cronológicas."""
    if not fecha_str:
        return None
    try:
        solo_fecha = fecha_str.split("T")[0].strip()
        fecha_dt = datetime.strptime(solo_fecha, "%Y-%m-%d").date()
        # Normalización horaria estricta de San Juan, Argentina (GMT-3)
        hoy_local = (datetime.now(timezone.utc) - timedelta(hours=3)).date()

        if fecha_dt == hoy_local:
            return "HOY"
        elif fecha_dt == (hoy_local - timedelta(days=1)):
            return "AYER"
        elif fecha_dt == (hoy_local + timedelta(days=1)):
            return "MANANA"
        return None
    except Exception:
        return None


def consultar_y_clasificar(database_id, etiqueta_log):
    """Consulta una base de datos de Notion y clasifica sus páginas en las tres
    ventanas cronológicas (Ayer/Hoy/Mañana) agrupando por estado. Reutilizada
    para Recordatorios Diarios y Recordatorios Varios: son bases de Notion
    independientes, cada una con su propio universo de tareas."""
    url = f"https://api.notion.com/v1/databases/{database_id}/query"
    headers = {
        "Authorization": f"Bearer {NOTION_API_KEY}",
        "Notion-Version": "2022-06-28",
        "Content-Type": "application/json"
    }

    # Petición segura bajo protocolo TLS 1.3, con timeout para no colgar el Action
    response = requests.post(url, json={"page_size": 100}, headers=headers, timeout=15)
    response.raise_for_status()
    results = response.json().get("results", [])
    print(f"📦 [LOG PIPELINE]: Se recuperaron {len(results)} registros desde la base de datos de Notion ({etiqueta_log}).")

    conteo_ayer, conteo_hoy, conteo_manana = {}, {}, {}
    nombres_hoy_sin_empezar = []
    columna_estado, columna_fecha, columna_titulo = None, None, None

    # Detección dinámica de esquema de columnas
    if results:
        for n_col, info in results[0].get("properties", {}).items():
            if info.get("type") in ["status", "select"] and n_col.lower() in ["estado", "status"]:
                columna_estado = n_col
            if info.get("type") == "date":
                columna_fecha = n_col
            if info.get("type") == "title":
                columna_titulo = n_col

    # Mapeo y agrupamiento dinámico por estados en base a la ventana de tiempo
    tareas_ayer, tareas_hoy = [], []
    for pagina in results:
        props = pagina.get("properties", {})
        fecha_p = props.get(columna_fecha, {}).get("date", {}).get("start") if columna_fecha else None
        if not fecha_p:
            fecha_p = pagina.get("created_time")

        bloque = evaluar_bloque_temporal(fecha_p)
        if not bloque:
            continue

        est_val = "Sin empezar"
        tipo_estado = "status"
        if columna_estado:
            st_data = props.get(columna_estado, {})
            if st_data.get("type") == "status" and st_data.get("status"):
                est_val = st_data["status"].get("name", "Sin empezar")
                tipo_estado = "status"
            elif st_data.get("type") == "select" and st_data.get("select"):
                est_val = st_data["select"].get("name", "Sin empezar")
                tipo_estado = "select"

        nombre_tarea = ""
        if columna_titulo:
            nombre_tarea = "".join(t.get("plain_text", "") for t in props.get(columna_titulo, {}).get("title", []))

        if bloque == "AYER":
            conteo_ayer[est_val] = conteo_ayer.get(est_val, 0) + 1
            tareas_ayer.append({
                "id": pagina.get("id"),
                "nombre": nombre_tarea or "Sin nombre",
                "estado": est_val,
                "tipo_estado": tipo_estado,
            })
        elif bloque == "HOY":
            conteo_hoy[est_val] = conteo_hoy.get(est_val, 0) + 1
            if "sin empezar" in est_val.lower() and columna_titulo:
                nombres_hoy_sin_empezar.append(nombre_tarea or "Sin nombre")
            tareas_hoy.append({
                "id": pagina.get("id"),
                "nombre": nombre_tarea or "Sin nombre",
                "estado": est_val,
                "tipo_estado": tipo_estado,
            })
        elif bloque == "MANANA":
            conteo_manana[est_val] = conteo_manana.get(est_val, 0) + 1

    return conteo_ayer, conteo_hoy, conteo_manana, nombres_hoy_sin_empezar, tareas_ayer, tareas_hoy


def _serializar_conteos(conteo_ayer, conteo_hoy, conteo_manana):
    """Serializa los tres diccionarios a JSON limpio, escapando "</" para evitar
    que un estado de Notion cierre el bloque <script> prematuramente (XSS/HTML injection)."""
    return (
        json.dumps(conteo_ayer, ensure_ascii=False).replace("</", "<\\/"),
        json.dumps(conteo_hoy, ensure_ascii=False).replace("</", "<\\/"),
        json.dumps(conteo_manana, ensure_ascii=False).replace("</", "<\\/"),
    )


def _inyectar_timestamps_y_version(html_content, timestamps, app_version):
    """Reemplazo de constantes de telemetría mediante regex tolerantes a espacios (\\s*).
    Compartido por index.html y recordatorios-varios.html — ambos frontends
    declaran las mismas cuatro constantes de sincronización."""
    html_content = re.sub(r'const\s+timestampLocalStr\s*=\s*".*?"\s*;', f'const timestampLocalStr = "{timestamps["local"]}";', html_content)
    html_content = re.sub(r'const\s+timestampNextStr\s*=\s*".*?"\s*;', f'const timestampNextStr = "{timestamps["proxima"]}";', html_content)
    html_content = re.sub(r'const\s+timestampServerStr\s*=\s*".*?"\s*;', f'const timestampServerStr = "{timestamps["servidor"]}";', html_content)
    html_content = re.sub(r'const\s+appVersionStr\s*=\s*".*?"\s*;', f'const appVersionStr = "{app_version}";', html_content)
    html_content = re.sub(
        r'(<p class="text-\[10px\] text-\[#8e8e93\] tracking-widest uppercase mt-0\.5">)v[^<]+(</p>)',
        rf'\g<1>{app_version}\g<2>',
        html_content,
    )
    html_content = re.sub(
        r'(Sistema activo\s*•\s*)v[^<]+',
        rf'\g<1>{app_version}',
        html_content,
    )
    html_content = re.sub(
        r'(<strong id="footer-version"[^>]*>)[^<]+(</strong>)',
        rf'\g<1>{app_version}\g<2>',
        html_content,
    )
    return html_content


def auditar_consistencia_tripartita():
    """Ejecuta el pipeline de Sincronización principal contra la base de datos de
    Recordatorios Diarios (fatal ante cualquier fallo — SRS-FR-M1-105). La
    sincronización de Recordatorios Varios corre después, aislada y no fatal
    (SRS-FR-M4-401): un problema con esa base nunca debe interrumpir ni revertir
    lo que ya se sincronizó acá."""
    validar_credenciales()

    try:
        conteo_ayer, conteo_hoy, conteo_manana, nombres_hoy_sin_empezar, tareas_ayer, tareas_hoy = consultar_y_clasificar(DB_RECORDATORIOS_DIARIOS, "Recordatorios Diarios")
        estados_diarios = _extraer_opciones_estado_db(DB_RECORDATORIOS_DIARIOS)

        # Generación de marcas de tiempo del diagnóstico de infraestructura
        ahora_utc = datetime.now(timezone.utc)
        timestamps = calcular_timestamps_sincronizacion(ahora_utc)
        app_version = obtener_version_actual()

        json_ayer, json_hoy, json_manana = _serializar_conteos(conteo_ayer, conteo_hoy, conteo_manana)

        html_path = BASE_DIR / "recordatorios-diarios.html"
        with open(html_path, "r", encoding="utf-8") as file:
            html_content = file.read()

        html_content = _inyectar_timestamps_y_version(html_content, timestamps, app_version)
        html_content = re.sub(r"const\s+conteoAyer\s*=\s*\{.*?\}\s*;", f"const conteoAyer = {json_ayer};", html_content)
        html_content = re.sub(r"const\s+conteoHoy\s*=\s*\{.*?\}\s*;", f"const conteoHoy = {json_hoy};", html_content)
        html_content = re.sub(r"const\s+conteoManana\s*=\s*\{.*?\}\s*;", f"const conteoManana = {json_manana};", html_content)

        # Nombres de las tareas de hoy en "Sin empezar" (lista colapsable en
        # "Progreso de hoy") + tareas de Ayer/Hoy con estado editable (Etapa 3).
        # Reemplazo por función: el JSON puede traer backslashes que re.sub
        # interpretaría como grupos.
        for nombre_const, valor in (
            ("tareasHoySinEmpezar", nombres_hoy_sin_empezar),
            ("tareasDiariasAyer", tareas_ayer),
            ("tareasDiariasHoy", tareas_hoy),
            ("recordatoriosDiariosEstados", estados_diarios),
        ):
            json_valor = json.dumps(valor, ensure_ascii=False).replace("</", "<\\/")
            html_content = re.sub(
                rf"const\s+{nombre_const}\s*=\s*\[.*?\]\s*;",
                lambda _m, nc=nombre_const, jv=json_valor: f"const {nc} = {jv};",
                html_content,
                flags=re.DOTALL,
            )

        # Sobrescribir el frontend de forma atómica y segura
        with open(html_path, "w", encoding="utf-8") as file:
            file.write(html_content)

        print("✅ Frontend recordatorios-diarios.html sincronizado y actualizado con éxito de forma horaria.")

    except requests.exceptions.HTTPError as e:
        if e.response.status_code == 401:
            print("❌ [ERROR CRÍTICO]: 401 Unauthorized - Revisa las claves de tu bóveda de secretos.")
        else:
            print(f"❌ [ERROR CRÍTICO EN PIPELINE]: {e}")
        sys.exit(1)
    except Exception as e:
        print(f"❌ [ERROR CRÍTICO EN PIPELINE]: {e}")
        sys.exit(1)

    # Aislado y no fatal: BD sin configurar, 401/500, timeout o I/O inesperado
    # se loguean y se omiten, sin afectar la sincronización de arriba (ya exitosa).
    try:
        sincronizar_recordatorios_varios(timestamps, app_version)
    except Exception as e:
        print(f"⚠️ [RECORDATORIOS VARIOS]: error inesperado al sincronizar ({e}), se omite.")

    # Igual de aislado: un fallo acá nunca debe afectar a Recordatorios Diarios
    # ni a Recordatorios Varios (SRS-FR-M5-501).
    try:
        sincronizar_agenda_personal(timestamps, app_version)
    except Exception as e:
        print(f"⚠️ [AGENDA PERSONAL]: error inesperado al sincronizar ({e}), se omite.")

    try:
        sincronizar_finanzas(timestamps, app_version)
    except Exception as e:
        print(f"⚠️ [FINANZAS]: error inesperado al sincronizar ({e}), se omite.")

    try:
        sincronizar_salud(timestamps, app_version)
    except Exception as e:
        print(f"⚠️ [SALUD]: error inesperado al sincronizar ({e}), se omite.")

    try:
        sincronizar_ocio(timestamps, app_version)
    except Exception as e:
        print(f"⚠️ [OCIO]: error inesperado al sincronizar ({e}), se omite.")

    try:
        sincronizar_gestion_emocional(timestamps, app_version)
    except Exception as e:
        print(f"⚠️ [GESTIÓN EMOCIONAL]: error inesperado al sincronizar ({e}), se omite.")

    try:
        sincronizar_relaciones(timestamps, app_version)
    except Exception as e:
        print(f"⚠️ [RELACIONES]: error inesperado al sincronizar ({e}), se omite.")

    try:
        sincronizar_desarrollo_personal(timestamps, app_version)
    except Exception as e:
        print(f"⚠️ [DESARROLLO PERSONAL]: error inesperado al sincronizar ({e}), se omite.")

    try:
        sincronizar_habitos_disciplina(timestamps, app_version)
    except Exception as e:
        print(f"⚠️ [HÁBITOS Y DISCIPLINA]: error inesperado al sincronizar ({e}), se omite.")

    try:
        sincronizar_foco_diario()
    except Exception as e:
        print(f"⚠️ [FOCO DIARIO]: error inesperado al sincronizar ({e}), se omite.")

    try:
        sincronizar_time_blocks(timestamps, app_version)
    except Exception as e:
        print(f"⚠️ [TIME BLOCKS]: error inesperado al sincronizar ({e}), se omite.")

    verificar_consumo_ram()


def _es_estado_por_hacer(estado):
    """True si el Estado de Notion pertenece al grupo "Por hacer" (to_do) de
    la BD "Mis Recordatorios varios V0": únicamente "Sin empezar" y
    "⏳ Pospuesta". Excluye En ejecución/En espera (in_progress) y todo el
    grupo Complete (Hecha, Hecha por otra persona, No necesaria, Fallida/
    Vencida) — comparación case-insensitive por substring (SRS-FR-M4-402)."""
    norm = (estado or "").lower()
    return "sin empezar" in norm or "pospuesta" in norm


def extraer_recordatorios_clasificados(database_id, etiqueta_log):
    """Extrae y normaliza los ítems del grupo "Por hacer" (`_es_estado_por_hacer`)
    de una BD de Notion, clasificados en las mismas tres ventanas cronológicas
    que Recordatorios Diarios (Ayer/Hoy/Mañana, vía evaluar_bloque_temporal) a
    partir de su propiedad `Fecha` (vencimiento/programación) — hasta v4.25 se
    clasificaba por la fecha de CREACIÓN de la página (`created_time`); cambio
    v4.26, pedido explícito de Sabrina. Un ítem sin `Fecha` cargada no se
    descarta: cae en un cuarto bloque, "Sin fecha", ordenado por fecha de
    creación (único dato temporal disponible en ese caso). Dentro de los otros
    tres bloques, los ítems quedan ordenados por `Fecha` ascendente. A
    diferencia de consultar_y_clasificar(), acá cada bloque es una LISTA de
    ítems completos (Nombre, Estado, Prioridad, Área, Periodo, Fecha), no un
    conteo agregado por estado (SRS-FR-M4-402).

    Generalizada a partir de la BD "Mis Recordatorios varios V0" (Recordatorios
    Varios), parametrizada por database_id para poder reutilizarse contra
    cualquier otra BD con el mismo esquema (mismo patrón que
    consultar_y_clasificar()). Si esa BD no define Prioridad/Área/Periodo,
    esos campos quedan en None (_select() ya lo maneja) y el frontend los
    descarta con .filter(Boolean).

    Fallo aislado: cualquier error (BD sin configurar, 401/500, timeout) se
    loguea y devuelve cuatro listas vacías — nunca levanta una excepción
    hacia arriba.
    """
    if not database_id:
        print(f"ℹ️ [{etiqueta_log}]: base de datos no configurada, se omite.")
        return [], [], [], []

    url = f"https://api.notion.com/v1/databases/{database_id}/query"
    headers = {
        "Authorization": f"Bearer {NOTION_API_KEY}",
        "Notion-Version": "2022-06-28",
        "Content-Type": "application/json"
    }

    try:
        response = requests.post(url, json={"page_size": 100}, headers=headers, timeout=15)
        response.raise_for_status()
        results = response.json().get("results", [])
        print(f"📦 [{etiqueta_log}]: Se recuperaron {len(results)} registros desde Notion.")
    except requests.exceptions.HTTPError as e:
        status = e.response.status_code if e.response is not None else "desconocido"
        print(f"⚠️ [{etiqueta_log}]: fallo HTTP {status} al consultar Notion, se omite esta sincronización.")
        return [], [], [], []
    except Exception as e:
        print(f"⚠️ [{etiqueta_log}]: error al consultar Notion ({e}), se omite esta sincronización.")
        return [], [], [], []

    def _texto_titulo(prop):
        return "".join(t.get("plain_text", "") for t in prop.get("title", []))

    def _select(prop):
        sel = prop.get("select")
        return sel.get("name") if sel else None

    # Cada bucket acumula (clave_de_orden, item): Fecha para Ayer/Hoy/Mañana,
    # created_time para Sin fecha (único dato temporal disponible ahí).
    bucket_ayer, bucket_hoy, bucket_manana, bucket_sin_fecha = [], [], [], []
    for pagina in results:
        props = pagina.get("properties", {})

        nombre = _texto_titulo(props.get("Nombre", {}))
        # Estado puede ser "status" o "select" según la BD — se acepta
        # cualquiera de los dos para que esta función sirva contra cualquier
        # BD con ese esquema (mismo patrón de generalización que arriba).
        estado_prop = props.get("Estado", {})
        estado_data = estado_prop.get("status") or estado_prop.get("select")
        estado = estado_data.get("name") if estado_data else None

        if not _es_estado_por_hacer(estado):
            continue

        fecha_data = props.get("Fecha", {}).get("date")
        fecha = fecha_data.get("start") if fecha_data else None

        item = {
            "id": pagina.get("id"),
            "nombre": nombre or "Sin nombre",
            "estado": estado or "Sin estado",
            "prioridad": _select(props.get("Prioridad", {})),
            "area": _select(props.get("Área", {})),
            "periodo": _select(props.get("Periodo", {})),
            "fecha": fecha,
        }

        if fecha is None:
            creada = pagina.get("created_time")
            bucket_sin_fecha.append((creada, item))
            continue

        bloque = evaluar_bloque_temporal(fecha)
        if not bloque:
            continue

        if bloque == "AYER":
            bucket_ayer.append((fecha, item))
        elif bloque == "HOY":
            bucket_hoy.append((fecha, item))
        elif bloque == "MANANA":
            bucket_manana.append((fecha, item))

    def _ordenados(bucket):
        return [item for _clave, item in sorted(bucket, key=lambda t: t[0])]

    return (
        _ordenados(bucket_ayer),
        _ordenados(bucket_hoy),
        _ordenados(bucket_manana),
        _ordenados(bucket_sin_fecha),
    )


def extraer_recordatorios_varios_clasificados():
    """Wrapper fino sobre extraer_recordatorios_clasificados() para la BD
    "Mis Recordatorios varios V0" — mantiene el nombre/firma históricos para
    no romper callers ni tests existentes. Devuelve 4 listas desde v4.26
    (se agregó el bloque "Sin fecha")."""
    return extraer_recordatorios_clasificados(DB_RECORDATORIOS_VARIOS, "RECORDATORIOS VARIOS")


_ESTADOS_VARIOS_FALLBACK = [
    "Sin empezar",
    "⏳ Pospuesta",
    "En ejecución",
    "En espera",
    "Hecha por otra persona",
    "⏭️ No necesaria",
    "Hecha",
    "❌ Fallida / Vencida",
]


def _extraer_opciones_estado_db(database_id):
    """Consulta el esquema de una BD en Notion (`GET /v1/databases/{id}`) para
    obtener las opciones reales de la propiedad `Estado`. Si falla o no está
    disponible, devuelve la lista fallback sin interrumpir la sincronización.
    """
    if not database_id:
        return list(_ESTADOS_VARIOS_FALLBACK)
    try:
        headers = {
            "Authorization": f"Bearer {NOTION_API_KEY}",
            "Notion-Version": "2022-06-28",
        }
        r = requests.get(f"https://api.notion.com/v1/databases/{database_id}", headers=headers, timeout=10)
        r.raise_for_status()
        prop = (r.json().get("properties") or {}).get("Estado") or {}
        tipo = prop.get("type")
        opciones = [o.get("name") for o in (prop.get(tipo) or {}).get("options", []) if o.get("name")]
        return opciones if opciones else list(_ESTADOS_VARIOS_FALLBACK)
    except Exception:
        return list(_ESTADOS_VARIOS_FALLBACK)


def sincronizar_recordatorios_varios(timestamps, app_version):
    """Inyecta los cuatro bloques (Ayer/Hoy/Mañana/Sin fecha, este último
    nuevo en v4.26) de Recordatorios Varios en recordatorios-varios.html
    (SRS-FR-M4-403). No fatal: si el archivo no existe todavía en este
    entorno, se loguea y se continúa."""
    html_path = BASE_DIR / "recordatorios-varios.html"
    if not html_path.exists():
        print("ℹ️ [RECORDATORIOS VARIOS]: recordatorios-varios.html no encontrado, se omite.")
        return

    items_ayer, items_hoy, items_manana, items_sin_fecha = extraer_recordatorios_varios_clasificados()
    estados_varios = _extraer_opciones_estado_db(DB_RECORDATORIOS_VARIOS)

    with open(html_path, "r", encoding="utf-8") as file:
        html_content = file.read()

    html_content = _inyectar_timestamps_y_version(html_content, timestamps, app_version)

    for nombre_const, items in (
        ("recordatoriosVariosAyer", items_ayer),
        ("recordatoriosVariosHoy", items_hoy),
        ("recordatoriosVariosManana", items_manana),
        ("recordatoriosVariosSinFecha", items_sin_fecha),
        ("recordatoriosVariosEstados", estados_varios),
    ):
        json_items = json.dumps(items, ensure_ascii=False).replace("</", "<\\/")
        html_content = re.sub(
            rf"const\s+{nombre_const}\s*=\s*\[.*?\]\s*;",
            f"const {nombre_const} = {json_items};",
            html_content,
            flags=re.DOTALL,
        )

    with open(html_path, "w", encoding="utf-8") as file:
        file.write(html_content)

    print("✅ Frontend recordatorios-varios.html sincronizado y actualizado con éxito.")


def calcular_estado_evento(inicio_iso, fin_iso, ahora):
    """Calcula el estado temporal de un evento — "SIN_EMPEZAR", "EN_CURSO" o
    "FINALIZADO" — comparando su ventana horaria (`inicio`/`fin`, ISO-8601)
    contra el instante `ahora` (datetime *naive* en huso GMT-3, mismo truco
    de "hora local disfrazada de UTC" que usa evaluar_bloque_temporal: se
    resta 3 horas a `datetime.now(timezone.utc)` y se descarta el tzinfo).

    Sin `fin` explícito (evento sin hora de cierre en Notion), se considera
    vigente hasta el final del día de su `inicio` (23:59:59) — un evento no
    puede "no tener fin" y a la vez cerrarse apenas empieza (SRS-FR-M5-502).

    Devuelve None si `inicio_iso` no puede parsearse (nunca debería ocurrir:
    ya se validó que exista antes de llamar a esta función)."""
    try:
        inicio_dt = datetime.fromisoformat(inicio_iso.replace("Z", "+00:00")).replace(tzinfo=None)
    except Exception:
        return None

    fin_dt = None
    if fin_iso:
        try:
            fin_dt = datetime.fromisoformat(fin_iso.replace("Z", "+00:00")).replace(tzinfo=None)
        except Exception:
            fin_dt = None
    if fin_dt is None:
        fin_dt = inicio_dt.replace(hour=23, minute=59, second=59, microsecond=0)

    if ahora < inicio_dt:
        return "SIN_EMPEZAR"
    if inicio_dt <= ahora <= fin_dt:
        return "EN_CURSO"
    return "FINALIZADO"


_ESTADOS_TERMINALES_EVENTO = {"hecha", "sin asistir", "asisti"}


def _evento_esta_activo_por_estado(props):
    """True si el evento debe mostrarse según su propiedad `Estado` de Notion
    (status): se descartan los estados terminales del grupo "Complete" de la
    BD "Eventos y Recordatorios únicos" — Hecha, Sin asistir, Asisti — sin
    importar su ventana temporal. "Pendiente"/"Planificada"/"Sin empezar"
    (to_do) y "En curso" (in_progress) se muestran. Un evento sin `Estado`
    cargado se muestra igual (fail-open): la ausencia del dato no debe
    ocultarlo (SRS-FR-M5-502, v4.25)."""
    estado = (props.get("Estado") or {}).get("status") or {}
    nombre = (estado.get("name") or "").strip().lower()
    if not nombre:
        return True
    return nombre not in _ESTADOS_TERMINALES_EVENTO


def extraer_eventos_clasificados():
    """Extrae y normaliza los eventos de la BD "Eventos y Recordatorios
    únicos" (antes "Agenda Personal - Eventos", reemplazada en v4.25 por
    pedido explícito de Sabrina para poder mostrar el Tipo de cada evento),
    clasificados por su propia fecha PROGRAMADA (`Fecha.start`, vía
    evaluar_bloque_temporal) en las tres ventanas cronológicas Ayer/Hoy/Mañana
    — a diferencia de extraer_recordatorios_clasificados(), la clasificación
    usa la fecha del evento, no la de creación de la página.

    Reglas de negocio para descartar un evento (se aplican ambas):
    1. (SRS-FR-M5-502) Estado temporal —vía `calcular_estado_evento()`, que
       compara `inicio`/`fin` contra el instante actual, no solo la fecha—
       debe ser "SIN_EMPEZAR" o "EN_CURSO". Un evento "FINALIZADO" se
       descarta aunque su fecha programada caiga en la ventana Hoy o Ayer.
    2. (SRS-FR-M5-502, nuevo v4.25) Estado de Notion (`Estado`, propiedad
       `status` en la BD "Eventos y Recordatorios únicos") no debe ser un
       estado terminal — ver `_evento_esta_activo_por_estado()`.

    Dentro de cada bloque, los eventos quedan ordenados ascendentemente por
    hora de inicio (comparación lexicográfica de strings ISO-8601, misma
    técnica de ordenamiento por string ISO-8601 que usa
    extraer_recordatorios_clasificados() para sus bloques Ayer/Hoy/Mañana).

    Fallo aislado: cualquier error (BD sin configurar, 401/500, timeout) se
    loguea y devuelve tres listas vacías — nunca levanta una excepción hacia
    arriba.
    """
    if not DB_AGENDA_EVENTOS:
        print("ℹ️ [AGENDA EVENTOS]: NOTION_DB_EVENTOS no configurada, se omite.")
        return [], [], []

    url = f"https://api.notion.com/v1/databases/{DB_AGENDA_EVENTOS}/query"
    headers = {
        "Authorization": f"Bearer {NOTION_API_KEY}",
        "Notion-Version": "2022-06-28",
        "Content-Type": "application/json"
    }

    try:
        response = requests.post(url, json={"page_size": 100}, headers=headers, timeout=15)
        response.raise_for_status()
        results = response.json().get("results", [])
        print(f"📦 [AGENDA EVENTOS]: Se recuperaron {len(results)} registros desde Notion.")
    except requests.exceptions.HTTPError as e:
        status = e.response.status_code if e.response is not None else "desconocido"
        print(f"⚠️ [AGENDA EVENTOS]: fallo HTTP {status} al consultar Notion, se omite esta sincronización.")
        return [], [], []
    except Exception as e:
        print(f"⚠️ [AGENDA EVENTOS]: error al consultar Notion ({e}), se omite esta sincronización.")
        return [], [], []

    def _texto_titulo(prop):
        return "".join(t.get("plain_text", "") for t in prop.get("title", []))

    def _texto_place(prop):
        # Lugar es tipo "place" en "Eventos y Recordatorios únicos" (antes
        # "rich_text" en "Agenda Personal - Eventos") — el nombre del lugar
        # vive en prop["place"]["name"], no en prop["rich_text"].
        lugar = (prop or {}).get("place") or {}
        return lugar.get("name") or None

    def _texto_select(prop):
        seleccion = (prop or {}).get("select") or {}
        return seleccion.get("name") or None

    def _texto_status(prop):
        estado = (prop or {}).get("status") or {}
        return estado.get("name") or None

    def _texto_rich_text(prop):
        return "".join(t.get("plain_text", "") for t in (prop or {}).get("rich_text", [])) or None

    ahora = (datetime.now(timezone.utc) - timedelta(hours=3)).replace(tzinfo=None)

    bucket_ayer, bucket_hoy, bucket_manana = [], [], []
    for pagina in results:
        props = pagina.get("properties", {})

        fecha_data = props.get("Fecha", {}).get("date")
        if not fecha_data or not fecha_data.get("start"):
            continue

        inicio = fecha_data.get("start")
        fin = fecha_data.get("end")

        bloque = evaluar_bloque_temporal(inicio)
        if bloque not in ("AYER", "HOY", "MANANA"):
            continue

        if calcular_estado_evento(inicio, fin, ahora) == "FINALIZADO":
            continue

        if not _evento_esta_activo_por_estado(props):
            continue

        item = {
            "id": pagina.get("id"),
            "nombre": _texto_titulo(props.get("Nombre", {})) or "Sin nombre",
            "inicio": inicio,
            "fin": fin,
            "lugar": _texto_place(props.get("Lugar", {})),
            "tipo": _texto_select(props.get("Tipo de tarea", {})),
            "estado": _texto_status(props.get("Estado", {})),
            "prioridad": _texto_select(props.get("Prioridad", {})),
            "descripcion": _texto_rich_text(props.get("Descripción", {})),
        }

        if bloque == "AYER":
            bucket_ayer.append((inicio, item))
        elif bloque == "HOY":
            bucket_hoy.append((inicio, item))
        elif bloque == "MANANA":
            bucket_manana.append((inicio, item))

    def _ordenados_por_inicio(bucket):
        return [item for _inicio, item in sorted(bucket, key=lambda t: t[0])]

    return _ordenados_por_inicio(bucket_ayer), _ordenados_por_inicio(bucket_hoy), _ordenados_por_inicio(bucket_manana)


def _construir_propiedades_evento(datos, modo_edicion=False):
    """Construye el diccionario `properties` de Notion para crear o actualizar
    un evento en la BD "Eventos y Recordatorios únicos". En modo edición, los
    campos opcionales vacíos se limpian explícitamente para reflejar borrados.
    """
    nombre = (datos.get("nombre") or "").strip()
    fecha_inicio = datos.get("fecha_inicio")
    if not nombre or not fecha_inicio:
        print("❌ [ESCRITURA EVENTO]: faltan campos obligatorios (nombre/fecha_inicio) en el payload recibido.")
        sys.exit(1)

    propiedades = {
        "Nombre": {"title": [{"text": {"content": nombre}}]},
        "Estado": {"status": {"name": datos.get("estado") or "Sin empezar"}},
    }

    fecha_prop = {"start": fecha_inicio}
    if datos.get("fecha_fin"):
        fecha_prop["end"] = datos["fecha_fin"]
    propiedades["Fecha"] = {"date": fecha_prop}

    if datos.get("tipo_tarea"):
        propiedades["Tipo de tarea"] = {"select": {"name": datos["tipo_tarea"]}}
    elif modo_edicion:
        propiedades["Tipo de tarea"] = {"select": None}

    if datos.get("prioridad"):
        propiedades["Prioridad"] = {"select": {"name": datos["prioridad"]}}
    elif modo_edicion:
        propiedades["Prioridad"] = {"select": None}

    if datos.get("descripcion"):
        propiedades["Descripción"] = {"rich_text": [{"text": {"content": datos["descripcion"]}}]}
    elif modo_edicion:
        propiedades["Descripción"] = {"rich_text": []}

    return nombre, propiedades


def _ejecutar_request_notion(metodo, url, body, etiqueta):
    """Ejecuta un POST o PATCH contra la API de Notion; ante error HTTP falla
    de forma fatal (sys.exit(1)) para que GitHub Actions marque el run como failed.
    """
    headers = {
        "Authorization": f"Bearer {NOTION_API_KEY}",
        "Notion-Version": "2022-06-28",
        "Content-Type": "application/json",
    }
    fn = requests.post if metodo == "POST" else requests.patch
    response = fn(url, json=body, headers=headers, timeout=15)
    try:
        response.raise_for_status()
    except requests.exceptions.HTTPError:
        print(f"❌ [{etiqueta}]: Notion respondió {response.status_code}: {response.text}")
        sys.exit(1)
    return response.json()


def crear_evento_agenda(datos):
    """Crea una página nueva en la BD "Eventos y Recordatorios únicos"
    (`NOTION_DB_EVENTOS`) a partir del payload enviado por el botón "Crear
    tarea" de agenda-personal.html, vía `repository_dispatch` (ver
    .github/workflows/crear_evento_agenda.yml y notion_write.yml) — SRS-FR-M5-507.
    """
    if not DB_AGENDA_EVENTOS:
        print("❌ [CREAR EVENTO]: NOTION_DB_EVENTOS no configurada, no se puede crear el evento.")
        sys.exit(1)

    nombre, propiedades = _construir_propiedades_evento(datos, modo_edicion=False)
    body = {"parent": {"database_id": DB_AGENDA_EVENTOS}, "properties": propiedades}
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", body, "CREAR EVENTO")
    pagina_id = res.get("id", "¿?")
    print(f"✅ [CREAR EVENTO]: evento '{nombre}' creado con éxito en Notion (id {pagina_id}).")


def actualizar_evento_agenda(datos):
    """Actualiza una página existente en la BD "Eventos y Recordatorios únicos"
    (`PATCH /v1/pages/{page_id}`) — ABM Agenda Personal (Etapa 1).
    """
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR EVENTO]: falta page_id en el payload recibido.")
        sys.exit(1)

    nombre, propiedades = _construir_propiedades_evento(datos, modo_edicion=True)
    url = f"https://api.notion.com/v1/pages/{page_id}"
    _ejecutar_request_notion("PATCH", url, {"properties": propiedades}, "ACTUALIZAR EVENTO")
    print(f"✅ [ACTUALIZAR EVENTO]: evento '{nombre}' ({page_id}) actualizado con éxito en Notion.")


def archivar_pagina_notion(datos):
    """Envía una página de Notion a la Papelera (`archived: True` vía
    `PATCH /v1/pages/{page_id}`). Genérica para Agenda Personal y futuros módulos.
    """
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ARCHIVAR PAGINA]: falta page_id en el payload recibido.")
        sys.exit(1)

    url = f"https://api.notion.com/v1/pages/{page_id}"
    _ejecutar_request_notion("PATCH", url, {"archived": True}, "ARCHIVAR PAGINA")
    print(f"✅ [ARCHIVAR PAGINA]: página {page_id} enviada a la papelera de Notion.")


def actualizar_recordatorio_varios(datos):
    """Actualiza Fecha y/o Estado de un recordatorio en la BD de Recordatorios
    Varios (`PATCH /v1/pages/{page_id}`) — Etapa 2.
    """
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR VARIOS]: falta page_id en el payload recibido.")
        sys.exit(1)

    propiedades = {}
    estado = (datos.get("estado") or "").strip()
    if estado:
        propiedades["Estado"] = {"status": {"name": estado}}

    if "fecha" in datos:
        fecha = (datos.get("fecha") or "").strip()
        propiedades["Fecha"] = {"date": {"start": fecha}} if fecha else {"date": None}

    if not propiedades:
        print("❌ [ACTUALIZAR VARIOS]: no se enviaron propiedades para actualizar.")
        sys.exit(1)

    url = f"https://api.notion.com/v1/pages/{page_id}"
    _ejecutar_request_notion("PATCH", url, {"properties": propiedades}, "ACTUALIZAR VARIOS")
    print(f"✅ [ACTUALIZAR VARIOS]: recordatorio {page_id} actualizado con éxito en Notion.")


def actualizar_recordatorio_diario(datos):
    """Actualiza el `Estado` (y opcionalmente el título) de una tarea en Recordatorios Diarios
    (`PATCH /v1/pages/{page_id}`).
    """
    page_id = (datos.get("page_id") or "").strip()
    estado = (datos.get("estado") or "").strip()
    tipo_estado = (datos.get("tipo_estado") or "status").strip()
    nombre = (datos.get("nombre") or "").strip()
    if not page_id or (not estado and not nombre):
        print("❌ [ACTUALIZAR DIARIO]: faltan page_id o campos a actualizar en el payload recibido.")
        sys.exit(1)

    props = {}
    if estado:
        props["Estado"] = {"select": {"name": estado}} if tipo_estado == "select" else {"status": {"name": estado}}

    url = f"https://api.notion.com/v1/pages/{page_id}"
    if nombre:
        headers = {
            "Authorization": f"Bearer {NOTION_API_KEY}",
            "Notion-Version": "2022-06-28",
        }
        try:
            pg = requests.get(url, headers=headers, timeout=10).json()
            title_keys = [k for k, v in (pg.get("properties") or {}).items() if v.get("type") == "title"]
            title_key = title_keys[0] if title_keys else "Name"
        except Exception:
            title_key = "Name"
        props[title_key] = {"title": [{"text": {"content": nombre}}]}

    _ejecutar_request_notion("PATCH", url, {"properties": props}, "ACTUALIZAR DIARIO")
    print(f"✅ [ACTUALIZAR DIARIO]: tarea {page_id} actualizada en Notion.")


_FINANZAS_OPCIONES_FALLBACK = {
    "tipos_ingreso": ["SUELDO", "AHORROS", "PRESTAMOS", "EXTRAS", "SALDO MES ANTERIOR", "INDEMNIZACIÓN", "SUBSIDIO"],
    "formas_pago": ["TARJETA", "TARJETA (1 CUOTA)", "EFECTIVO", "DÉBITO", "CRÉDITO GALICIA"],
    "tarjetas": ["BBVA", "GALICIA", "EFECTIVO", "NARANJA X", "UILO", "brubank", "SANTANDER", "MP", "Lemon", "BNA", "BCO SJ"],
    "categorias": [
        "TARJETAS", "COMPRAS HORMIGAS (caramelos gaseosa galletas chicles)", "TRANSPORTE",
        "SALIDAS", "SUPERMERCADO", "SALUD", "SERVICIOS", "INDUMENTARIA", "TECNOLOGÍA",
        "AHORRO e INVERSIONES", "TELÉFONO", "EDUCACIÓN", "PRESTAMO", "BELLEZA",
        "IMPUESTOS", "ALIMENTO PERRO", "CHUCHES", "VIVERO", "GASTO NO TRACKEADO",
        "AUTO", "CuidaMe", "DONACIONES", "BLANCA", "ACCESORIOS", "BICICLETA",
        "HOGAR", "FERRETERÍA", "Tribu del Papel",
    ],
}


def _extraer_finanzas_bd(database_id, etiqueta, mes_actual, parser_fn):
    """Consulta una BD de Finanzas filtrando por el mes actual (GMT-3) y
    devuelve `(items_ordenados, schema_props)` sin propagar errores."""
    if not database_id:
        print(f"ℹ️ [{etiqueta}]: variable no configurada, se omite.")
        return [], {}

    headers = {
        "Authorization": f"Bearer {NOTION_API_KEY}",
        "Notion-Version": "2022-06-28",
        "Content-Type": "application/json",
    }
    try:
        r = requests.post(
            f"https://api.notion.com/v1/databases/{database_id}/query",
            json={"page_size": 100, "sorts": [{"property": "Fecha", "direction": "descending"}]},
            headers=headers,
            timeout=15,
        )
        r.raise_for_status()
        results = r.json().get("results", [])
    except Exception as e:
        print(f"⚠️ [{etiqueta}]: error al consultar Notion ({e}), se omite.")
        return [], {}

    schema_props = {}
    try:
        sr = requests.get(f"https://api.notion.com/v1/databases/{database_id}", headers=headers, timeout=10)
        sr.raise_for_status()
        schema_props = sr.json().get("properties") or {}
    except Exception:
        pass

    items = []
    for pagina in results:
        props = pagina.get("properties", {})
        fecha = ((props.get("Fecha") or {}).get("date") or {}).get("start")
        if not fecha or not fecha.startswith(mes_actual):
            continue
        items.append(parser_fn(pagina.get("id"), props, fecha))

    return items, schema_props


def _parsear_ingreso(page_id, props, fecha):
    titulo = "".join(t.get("plain_text", "") for t in (props.get("Titulo") or {}).get("title", []))
    tipo = ((props.get("Tipo de Ingreso") or {}).get("select") or {}).get("name")
    return {
        "id": page_id,
        "titulo": titulo or "Sin título",
        "monto": (props.get("Monto") or {}).get("number") or 0,
        "fecha": fecha[:10],
        "tipo": tipo,
    }


def _valor_formula(prop):
    """Extrae el valor de una propiedad `formula` de Notion (string, number,
    boolean o date.start) de forma segura."""
    formula = (prop or {}).get("formula") or {}
    tipo = formula.get("type")
    if tipo == "date":
        return (formula.get("date") or {}).get("start")
    if tipo in ("string", "number", "boolean"):
        return formula.get(tipo)
    return None


def _parsear_egreso(page_id, props, fecha):
    nombre = "".join(t.get("plain_text", "") for t in (props.get("Nombre del gasto") or {}).get("title", []))
    monto_usd = (props.get("Monto en USD") or {}).get("number")
    if monto_usd is None:
        monto_usd = (props.get("Monto  USD") or {}).get("number")
    return {
        "id": page_id,
        "nombre": nombre or "Sin nombre",
        "monto": (props.get("Monto") or {}).get("number") or 0,
        "monto_usd": monto_usd,
        "fecha": fecha[:10],
        "forma_pago": [o.get("name") for o in (props.get("Forma de pago") or {}).get("multi_select", []) if o.get("name")],
        "tarjeta": ((props.get("Tarjeta usada") or {}).get("select") or {}).get("name"),
        "cuotas": (props.get("Cantidad de cuotas") or {}).get("number"),
        "cuota_mensual": _valor_formula(props.get("A pagar por mes(CUOTAS SIN INTERES)")),
        "categoria": [o.get("name") for o in (props.get("Categoría") or {}).get("multi_select", []) if o.get("name")],
        "detalle": "".join(t.get("plain_text", "") for t in (props.get("Detalle") or {}).get("rich_text", [])) or None,
    }


def _opciones_de_schema(schema_props, prop_name, tipo, fallback):
    prop = schema_props.get(prop_name) or {}
    opts = [o.get("name") for o in (prop.get(tipo) or {}).get("options", []) if o.get("name")]
    return opts if opts else list(fallback)


def sincronizar_finanzas(timestamps, app_version):
    """Inyecta los Ingresos y Egresos del mes actual en finanzas.html (aislado y no fatal)."""
    html_path = BASE_DIR / "finanzas.html"
    if not html_path.exists():
        print("ℹ️ [FINANZAS]: finanzas.html no encontrado, se omite.")
        return

    ahora_art = datetime.now(timezone.utc) - timedelta(hours=3)
    mes_actual = ahora_art.strftime("%Y-%m")

    ingresos, schema_ing = _extraer_finanzas_bd(DB_INGRESOS, "INGRESOS", mes_actual, _parsear_ingreso)
    egresos, schema_egr = _extraer_finanzas_bd(DB_EGRESOS, "EGRESOS", mes_actual, _parsear_egreso)

    cuotas_tc = []
    if DB_CUOTAS_TARJETA:
        res_cuotas, _ = _consultar_bd_salud(DB_CUOTAS_TARJETA, "CUOTAS TC", page_size=100)
        for p in res_cuotas:
            pr = p.get("properties", {})
            fc = ((pr.get("Fecha de Corte TC") or {}).get("date") or {}).get("start")
            monto_c = (pr.get("Monto  por mes en ARS") or {}).get("number")
            if fc and monto_c is not None:
                cuotas_tc.append({
                    "id": p.get("id"),
                    "nombre": "".join(t.get("plain_text", "") for t in (pr.get("Nombre de cuota") or {}).get("title", [])) or "Cuota",
                    "fecha_corte": fc,
                    "monto": float(monto_c),
                })

    opciones = {
        "tipos_ingreso": _opciones_de_schema(schema_ing, "Tipo de Ingreso", "select", _FINANZAS_OPCIONES_FALLBACK["tipos_ingreso"]),
        "formas_pago": _opciones_de_schema(schema_egr, "Forma de pago", "multi_select", _FINANZAS_OPCIONES_FALLBACK["formas_pago"]),
        "tarjetas": _opciones_de_schema(schema_egr, "Tarjeta usada", "select", _FINANZAS_OPCIONES_FALLBACK["tarjetas"]),
        "categorias": _opciones_de_schema(schema_egr, "Categoría", "multi_select", _FINANZAS_OPCIONES_FALLBACK["categorias"]),
    }

    with open(html_path, "r", encoding="utf-8") as file:
        html_content = file.read()

    html_content = _inyectar_timestamps_y_version(html_content, timestamps, app_version)
    html_content = re.sub(r'const\s+finanzasMesActual\s*=\s*".*?"\s*;', f'const finanzasMesActual = "{mes_actual}";', html_content)

    for nombre_const, valor in (
        ("finanzasIngresos", ingresos),
        ("finanzasEgresos", egresos),
        ("finanzasCuotas", cuotas_tc),
        ("finanzasOpciones", opciones),
    ):
        json_val = json.dumps(valor, ensure_ascii=False).replace("</", "<\\/")
        patron = rf"const\s+{nombre_const}\s*=\s*(?:\[.*?\]|\{{.*?\}})\s*;"
        html_content = re.sub(
            patron,
            lambda _m, nc=nombre_const, jv=json_val: f"const {nc} = {jv};",
            html_content,
            flags=re.DOTALL,
        )

    with open(html_path, "w", encoding="utf-8") as file:
        file.write(html_content)

    print("✅ Frontend finanzas.html sincronizado y actualizado con éxito.")


def _construir_propiedades_ingreso(datos, modo_edicion=False):
    titulo = (datos.get("titulo") or "").strip()
    fecha = (datos.get("fecha") or "").strip()
    monto = datos.get("monto")
    if not titulo or not fecha or monto is None:
        print("❌ [INGRESO]: faltan campos obligatorios (titulo/monto/fecha).")
        sys.exit(1)

    props = {
        "Titulo": {"title": [{"text": {"content": titulo}}]},
        "Monto": {"number": float(monto)},
        "Fecha": {"date": {"start": fecha}},
    }
    if datos.get("tipo"):
        props["Tipo de Ingreso"] = {"select": {"name": datos["tipo"]}}
    elif modo_edicion:
        props["Tipo de Ingreso"] = {"select": None}
    return titulo, props


def crear_ingreso(datos):
    if not DB_INGRESOS:
        print("❌ [CREAR INGRESO]: NOTION_DB_INGRESOS no configurada.")
        sys.exit(1)
    titulo, props = _construir_propiedades_ingreso(datos, modo_edicion=False)
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", {"parent": {"database_id": DB_INGRESOS}, "properties": props}, "CREAR INGRESO")
    print(f"✅ [CREAR INGRESO]: '{titulo}' creado ({res.get('id', '?')}).")


def actualizar_ingreso(datos):
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR INGRESO]: falta page_id.")
        sys.exit(1)
    titulo, props = _construir_propiedades_ingreso(datos, modo_edicion=True)
    _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR INGRESO")
    print(f"✅ [ACTUALIZAR INGRESO]: '{titulo}' ({page_id}) actualizado.")


def _construir_propiedades_egreso(datos, modo_edicion=False):
    nombre = (datos.get("nombre") or "").strip()
    fecha = (datos.get("fecha") or "").strip()
    monto = datos.get("monto")
    if not nombre or not fecha or monto is None:
        print("❌ [EGRESO]: faltan campos obligatorios (nombre/monto/fecha).")
        sys.exit(1)

    props = {
        "Nombre del gasto": {"title": [{"text": {"content": nombre}}]},
        "Monto": {"number": float(monto)},
        "Fecha": {"date": {"start": fecha}},
    }
    if datos.get("monto_usd") is not None:
        props["Monto en USD"] = {"number": float(datos["monto_usd"])}
    elif modo_edicion:
        props["Monto en USD"] = {"number": None}

    if datos.get("forma_pago"):
        props["Forma de pago"] = {"multi_select": [{"name": x} for x in datos["forma_pago"]]}
    elif modo_edicion:
        props["Forma de pago"] = {"multi_select": []}

    if datos.get("tarjeta"):
        props["Tarjeta usada"] = {"select": {"name": datos["tarjeta"]}}
    elif modo_edicion:
        props["Tarjeta usada"] = {"select": None}

    if datos.get("cuotas") is not None:
        props["Cantidad de cuotas"] = {"number": int(datos["cuotas"])}
    elif modo_edicion:
        props["Cantidad de cuotas"] = {"number": None}

    if datos.get("categoria"):
        props["Categoría"] = {"multi_select": [{"name": x} for x in datos["categoria"]]}
    elif modo_edicion:
        props["Categoría"] = {"multi_select": []}

    if datos.get("detalle"):
        props["Detalle"] = {"rich_text": [{"text": {"content": datos["detalle"]}}]}
    elif modo_edicion:
        props["Detalle"] = {"rich_text": []}

    return nombre, props


def _sumar_meses_iso(fecha_iso, meses):
    """Suma `meses` calendario a una fecha `YYYY-MM-DD`, acotando al último día
    del mes destino si el día original no existe (ej. 31 -> 28/30).
    """
    import calendar
    anio, mes, dia = (int(x) for x in fecha_iso[:10].split("-"))
    total_meses = (anio * 12 + (mes - 1)) + meses
    nuevo_anio, nuevo_mes_idx = divmod(total_meses, 12)
    nuevo_mes = nuevo_mes_idx + 1
    ultimo_dia = calendar.monthrange(nuevo_anio, nuevo_mes)[1]
    return f"{nuevo_anio:04d}-{nuevo_mes:02d}-{min(dia, ultimo_dia):02d}"


def _es_pago_con_tarjeta(formas_pago):
    normalizadas = {f.strip().upper() for f in (formas_pago or []) if f}
    return bool(normalizadas & {"TARJETA", "TARJETA (1 CUOTA)"})


def crear_cuotas_tarjeta(egreso_id, datos):
    """Crea las cuotas correspondientes en `Cuotas Pendientes BD-V0`
    (`NOTION_DB_TARJETA`) cuando un egreso se registra con forma de pago
    `TARJETA` o `TARJETA (1 CUOTA)`.
    """
    if not DB_CUOTAS_TARJETA or not egreso_id:
        return

    formas = [f.strip().upper() for f in (datos.get("forma_pago") or []) if f]
    if "TARJETA (1 CUOTA)" in formas and "TARJETA" not in formas:
        total_cuotas = 1
    else:
        total_cuotas = max(1, int(datos.get("cuotas") or 1))

    nombre = (datos.get("nombre") or "").strip()
    fecha_compra = (datos.get("fecha") or "").strip()
    fecha_corte = (datos.get("fecha_corte") or "").strip()
    tarjeta = (datos.get("tarjeta") or "").strip()
    monto_cuota_ars = round(float(datos["monto"]) / total_cuotas, 2)
    monto_cuota_usd = round(float(datos["monto_usd"]) / total_cuotas, 2) if datos.get("monto_usd") is not None else None

    for nro in range(1, total_cuotas + 1):
        props = {
            "Nombre de cuota": {"title": [{"text": {"content": f"Cuota n°: {nro} - {nombre}"}}]},
            "EGRESOS": {"relation": [{"id": egreso_id}]},
            "Gasto principal": {"relation": [{"id": egreso_id}]},
            "Monto  por mes en ARS": {"number": monto_cuota_ars},
            "Fecha de la compra": {"date": {"start": fecha_compra}},
            "Pagado": {"checkbox": False},
        }
        if monto_cuota_usd is not None:
            props["Monto  por mes en USD"] = {"number": monto_cuota_usd}
        if fecha_corte:
            props["Fecha de Corte TC"] = {"date": {"start": _sumar_meses_iso(fecha_corte, nro - 1)}}
        if tarjeta:
            props["Tarjeta usada"] = {"rich_text": [{"text": {"content": tarjeta}}]}

        _ejecutar_request_notion(
            "POST",
            "https://api.notion.com/v1/pages",
            {"parent": {"database_id": DB_CUOTAS_TARJETA}, "properties": props},
            "CREAR CUOTA TARJETA",
        )
    print(f"✅ [CREAR CUOTA TARJETA]: {total_cuotas} cuota(s) creadas para '{nombre}'.")


def crear_egreso(datos):
    if not DB_EGRESOS:
        print("❌ [CREAR EGRESO]: NOTION_DB_EGRESOS no configurada.")
        sys.exit(1)
    nombre, props = _construir_propiedades_egreso(datos, modo_edicion=False)
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", {"parent": {"database_id": DB_EGRESOS}, "properties": props}, "CREAR EGRESO")
    egreso_id = res.get("id")
    print(f"✅ [CREAR EGRESO]: '{nombre}' creado ({egreso_id or '?'}).")
    if _es_pago_con_tarjeta(datos.get("forma_pago")):
        crear_cuotas_tarjeta(egreso_id, datos)


def actualizar_egreso(datos):
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR EGRESO]: falta page_id.")
        sys.exit(1)
    nombre, props = _construir_propiedades_egreso(datos, modo_edicion=True)
    _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR EGRESO")
    print(f"✅ [ACTUALIZAR EGRESO]: '{nombre}' ({page_id}) actualizado.")


_SALUD_OPCIONES_FALLBACK = {
    "estados_sesion": ["Hecha", "Sin empezar"],
    "sintomas": [
        "Hinchazón abdominal", "Dolor abdominal", "Dolor de piernas", "Dolor de senos",
        "Irritación", "Cansancio físico", "Cansancio Mental", "Hinchazón en las piernas",
        "Retención de liquido", "Hinchazón en los senos", "Libido alta",
        "Hinchazón en los tobillos", "Libido media", "Dolor de ovario izquierdo",
        "Irritabilidad", "Dolor del lado izquierdo",
    ],
    "tipos_pendiente": [
        "💻 Pedir autorización", "💬 Pedir turno", "🗓️TURNO AGENDADO",
        "📄Fichadetratamiento", "Única vez", "💊Medicación", "Estudio",
    ],
    "estados_pendiente": ["Pendiente", "Sin empezar", "En curso", "Listo"],
}


def _consultar_bd_salud(database_id, etiqueta, sorts=None, page_size=30, paginar=False):
    if not database_id:
        print(f"ℹ️ [{etiqueta}]: variable no configurada, se omite.")
        return [], {}
    headers = {
        "Authorization": f"Bearer {NOTION_API_KEY}",
        "Notion-Version": "2022-06-28",
        "Content-Type": "application/json",
    }
    results = []
    cursor = None
    try:
        while True:
            body = {"page_size": page_size}
            if sorts:
                body["sorts"] = sorts
            if cursor:
                body["start_cursor"] = cursor
            r = requests.post(f"https://api.notion.com/v1/databases/{database_id}/query", json=body, headers=headers, timeout=15)
            r.raise_for_status()
            data = r.json()
            results.extend(data.get("results", []))
            if not paginar or not data.get("has_more"):
                break
            cursor = data.get("next_cursor")
    except Exception as e:
        print(f"⚠️ [{etiqueta}]: error al consultar Notion ({e}), se omite.")
        return [], {}

    schema_props = {}
    try:
        sr = requests.get(f"https://api.notion.com/v1/databases/{database_id}", headers=headers, timeout=10)
        sr.raise_for_status()
        schema_props = sr.json().get("properties") or {}
    except Exception:
        pass
    return results, schema_props


def sincronizar_salud(timestamps, app_version):
    """Inyecta sesiones, ciclo menstrual y pendientes de salud en salud.html (aislado)."""
    html_path = BASE_DIR / "salud.html"
    if not html_path.exists():
        print("ℹ️ [SALUD]: salud.html no encontrado, se omite.")
        return

    res_ses, sch_ses = _consultar_bd_salud(DB_SESIONES, "SALUD SESIONES", sorts=[{"property": "Fecha", "direction": "descending"}], page_size=20)
    res_cic, sch_cic = _consultar_bd_salud(DB_CICLO, "SALUD CICLO", sorts=[{"property": "Duración de la fase", "direction": "descending"}], page_size=30)
    res_pen, sch_pen = _consultar_bd_salud(DB_SALUD_PENDIENTES, "SALUD PENDIENTES", page_size=50)

    sesiones = []
    for p in res_ses:
        pr = p.get("properties", {})
        sesiones.append({
            "id": p.get("id"),
            "nombre": "".join(t.get("plain_text", "") for t in (pr.get("Nombre") or {}).get("title", [])) or "Sin nombre",
            "fecha": ((pr.get("Fecha") or {}).get("date") or {}).get("start"),
            "duracion": (pr.get("Duración (en min)") or {}).get("number"),
            "estado": ((pr.get("Estado de la sesión") or {}).get("select") or {}).get("name"),
            "semana": _valor_formula(pr.get("Semana del año")),
            "completadas": _valor_formula(pr.get("Completadas")),
        })

    fases_ciclo = []
    for p in res_cic:
        pr = p.get("properties", {})
        dur = (pr.get("Duración de la fase") or {}).get("date") or {}
        fases_ciclo.append({
            "id": p.get("id"),
            "nombre": "".join(t.get("plain_text", "") for t in (pr.get("Nombre") or {}).get("title", [])) or "Fase",
            "inicio": dur.get("start"),
            "fin": dur.get("end"),
            "inicio_real": ((pr.get("Inicio (real)") or {}).get("date") or {}).get("start"),
            "fin_real": ((pr.get("Finalización (real)") or {}).get("date") or {}).get("start"),
            "proximo_inicio": _valor_formula(pr.get("Póximo inicio")),
            "cantidad_dias": _valor_formula(pr.get("Cantidad de días")),
            "sintomas": [o.get("name") for o in (pr.get("Síntomas") or {}).get("multi_select", []) if o.get("name")],
        })

    pendientes = []
    for p in res_pen:
        pr = p.get("properties", {})
        estado = ((pr.get("Estado") or {}).get("status") or {}).get("name") or "Sin estado"
        if estado.strip().lower() == "listo":
            continue
        pendientes.append({
            "id": p.get("id"),
            "nombre": "".join(t.get("plain_text", "") for t in (pr.get("Nombre de tarea") or {}).get("title", [])) or "Sin nombre",
            "tipo": ((pr.get("Tipo de tarea") or {}).get("select") or {}).get("name"),
            "fecha_limite": ((pr.get("Fecha límite") or {}).get("date") or {}).get("start"),
            "estado": estado,
            "con_retraso": _valor_formula(pr.get("Con retraso")),
        })

    opciones = {
        "estados_sesion": _opciones_de_schema(sch_ses, "Estado de la sesión", "select", _SALUD_OPCIONES_FALLBACK["estados_sesion"]),
        "sintomas": _opciones_de_schema(sch_cic, "Síntomas", "multi_select", _SALUD_OPCIONES_FALLBACK["sintomas"]),
        "tipos_pendiente": _opciones_de_schema(sch_pen, "Tipo de tarea", "select", _SALUD_OPCIONES_FALLBACK["tipos_pendiente"]),
        "estados_pendiente": _opciones_de_schema(sch_pen, "Estado", "status", _SALUD_OPCIONES_FALLBACK["estados_pendiente"]),
    }

    mente_registros = []
    if DB_GESTION_EMOCIONAL:
        res_mente, _ = _consultar_bd_salud(
            DB_GESTION_EMOCIONAL,
            "SALUD MENTE",
            sorts=[{"property": "Fecha", "direction": "descending"}],
            page_size=20,
        )
        for p in res_mente:
            pr = p.get("properties", {})
            mente_registros.append({
                "id": p.get("id"),
                "nombre": "".join(t.get("plain_text", "") for t in (pr.get("Nombre") or {}).get("title", [])) or "Registro",
                "fecha": ((pr.get("Fecha") or {}).get("date") or {}).get("start"),
                "barometro": ((pr.get("Barómetro") or {}).get("select") or {}).get("name"),
                "calma": (pr.get("Nivel de calma") or {}).get("number"),
                "energia": (pr.get("Nivel de energía") or {}).get("number"),
                "reflexion": "".join(t.get("plain_text", "") for t in (pr.get("Reflexión / Nota") or {}).get("rich_text", [])),
                "stop": bool((pr.get("Protocolo S.T.O.P.") or {}).get("checkbox")),
            })

    energia_registros = []
    if DB_SALUD_ENERGIA:
        res_eng, _ = _consultar_bd_salud(DB_SALUD_ENERGIA, "SALUD ENERGIA", page_size=50)
        for p in res_eng:
            pr = p.get("properties", {})
            energia_registros.append({
                "id": p.get("id"),
                "nombre": "".join(t.get("plain_text", "") for t in (pr.get("Nombre") or {}).get("title", [])) or "Registro",
                "tipo": ((pr.get("Tipo") or {}).get("select") or {}).get("name") or "⚡ Factor de Recarga",
                "fase": ((pr.get("Fase") or {}).get("select") or {}).get("name") or "Todas",
                "porcentaje": (pr.get("Porcentaje") or {}).get("number"),
                "detalle": "".join(t.get("plain_text", "") for t in (pr.get("Detalle") or {}).get("rich_text", [])),
            })

    with open(html_path, "r", encoding="utf-8") as file:
        html_content = file.read()

    html_content = _inyectar_timestamps_y_version(html_content, timestamps, app_version)

    for nombre_const, valor in (
        ("saludSesiones", sesiones),
        ("saludCiclo", fases_ciclo),
        ("saludPendientes", pendientes),
        ("saludMenteRegistros", mente_registros),
        ("saludEnergiaRegistros", energia_registros),
        ("saludOpciones", opciones),
    ):
        json_val = json.dumps(valor, ensure_ascii=False).replace("</", "<\\/")
        patron = rf"const\s+{nombre_const}\s*=\s*(?:\[.*?\]|\{{.*?\}})\s*;"
        html_content = re.sub(
            patron,
            lambda _m, nc=nombre_const, jv=json_val: f"const {nc} = {jv};",
            html_content,
            flags=re.DOTALL,
        )

    with open(html_path, "w", encoding="utf-8") as file:
        file.write(html_content)

    inicio_path = BASE_DIR / "inicio.html"
    if inicio_path.exists():
        with open(inicio_path, "r", encoding="utf-8") as f_ini:
            ini_content = f_ini.read()
        ini_content = _inyectar_timestamps_y_version(ini_content, timestamps, app_version)
        json_ciclo = json.dumps(fases_ciclo, ensure_ascii=False).replace("</", "<\\/")
        ini_content = re.sub(
            r"const\s+inicioCiclo\s*=\s*\[.*?\]\s*;",
            lambda _m, jv=json_ciclo: f"const inicioCiclo = {jv};",
            ini_content,
            flags=re.DOTALL,
        )
        with open(inicio_path, "w", encoding="utf-8") as f_ini:
            f_ini.write(ini_content)

    print("✅ Frontend salud.html sincronizado y actualizado con éxito.")


def _construir_propiedades_sesion(datos):
    nombre = (datos.get("nombre") or "").strip()
    fecha = (datos.get("fecha") or "").strip()
    if not nombre or not fecha:
        print("❌ [SESION]: faltan nombre o fecha.")
        sys.exit(1)

    props = {
        "Nombre": {"title": [{"text": {"content": nombre}}]},
        "Fecha": {"date": {"start": fecha}},
    }
    if datos.get("duracion") is not None:
        props["Duración (en min)"] = {"number": float(datos["duracion"])}
    if datos.get("estado"):
        props["Estado de la sesión"] = {"select": {"name": datos["estado"]}}
    return nombre, props


def crear_sesion_salud(datos):
    if not DB_SESIONES:
        print("❌ [CREAR SESION]: NOTION_DB_SESIONES no configurada.")
        sys.exit(1)
    nombre, props = _construir_propiedades_sesion(datos)
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", {"parent": {"database_id": DB_SESIONES}, "properties": props}, "CREAR SESION")
    print(f"✅ [CREAR SESION]: '{nombre}' creada ({res.get('id', '?')}).")


def actualizar_sesion_salud(datos):
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR SESION]: falta page_id.")
        sys.exit(1)
    nombre, props = _construir_propiedades_sesion(datos)
    _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR SESION")
    print(f"✅ [ACTUALIZAR SESION]: '{nombre}' ({page_id}) actualizada.")


def _construir_propiedades_ciclo(datos, modo_edicion=False):
    nombre = (datos.get("nombre") or "").strip()
    inicio = (datos.get("inicio") or "").strip()
    if not nombre or not inicio:
        print("❌ [CICLO]: faltan nombre o inicio.")
        sys.exit(1)

    dur_prop = {"start": inicio}
    if datos.get("fin"):
        dur_prop["end"] = datos["fin"]

    props = {
        "Nombre": {"title": [{"text": {"content": nombre}}]},
        "Duración de la fase": {"date": dur_prop},
        "Inicio (real)": {"date": {"start": datos.get("inicio_real") or inicio}},
    }
    if datos.get("fin_real"):
        props["Finalización (real)"] = {"date": {"start": datos["fin_real"]}}
    elif modo_edicion:
        props["Finalización (real)"] = {"date": None}

    if datos.get("sintomas"):
        props["Síntomas"] = {"multi_select": [{"name": s} for s in datos["sintomas"]]}
    elif modo_edicion:
        props["Síntomas"] = {"multi_select": []}

    return nombre, props


def crear_fase_ciclo(datos):
    if not DB_CICLO:
        print("❌ [CREAR CICLO]: NOTION_DB_CICLO no configurada.")
        sys.exit(1)
    nombre, props = _construir_propiedades_ciclo(datos, modo_edicion=False)
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", {"parent": {"database_id": DB_CICLO}, "properties": props}, "CREAR CICLO")
    print(f"✅ [CREAR CICLO]: '{nombre}' registrada ({res.get('id', '?')}).")


def actualizar_fase_ciclo(datos):
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR CICLO]: falta page_id.")
        sys.exit(1)
    nombre, props = _construir_propiedades_ciclo(datos, modo_edicion=True)
    _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR CICLO")
    print(f"✅ [ACTUALIZAR CICLO]: '{nombre}' ({page_id}) actualizada.")


def _construir_propiedades_pendiente_salud(datos):
    nombre = (datos.get("nombre") or "").strip()
    if not nombre:
        print("❌ [PENDIENTE SALUD]: falta nombre.")
        sys.exit(1)

    props = {
        "Nombre de tarea": {"title": [{"text": {"content": nombre}}]},
        "Estado": {"status": {"name": datos.get("estado") or "Pendiente"}},
    }
    if datos.get("tipo"):
        props["Tipo de tarea"] = {"select": {"name": datos["tipo"]}}
    if datos.get("fecha_limite"):
        props["Fecha límite"] = {"date": {"start": datos["fecha_limite"]}}
    return nombre, props


def crear_pendiente_salud(datos):
    if not DB_SALUD_PENDIENTES:
        print("❌ [CREAR PENDIENTE SALUD]: NOTION_DB_SALUD_PENDIENTES no configurada.")
        sys.exit(1)
    nombre, props = _construir_propiedades_pendiente_salud(datos)
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", {"parent": {"database_id": DB_SALUD_PENDIENTES}, "properties": props}, "CREAR PENDIENTE SALUD")
    print(f"✅ [CREAR PENDIENTE SALUD]: '{nombre}' creada ({res.get('id', '?')}).")


def actualizar_pendiente_salud(datos):
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR PENDIENTE SALUD]: falta page_id.")
        sys.exit(1)
    nombre, props = _construir_propiedades_pendiente_salud(datos)
    _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR PENDIENTE SALUD")
    print(f"✅ [ACTUALIZAR PENDIENTE SALUD]: '{nombre}' ({page_id}) actualizada.")


_OCIO_ESTADOS_FALLBACK = ["No empezado", "Leyendo", "Completado"]
_OCIO_CATEGORIAS_FALLBACK = [
    "Realismo mágico", "Ficción", "No ficción", "Biografía", "Misterio", "Fantasía",
    "Ciencia ficción", "Histórico", "Romance", "Thriller", "Autoayuda", "Poesía",
    "Novela gráfica", "Aventura", "Horror", "Crimen real", "Para niños", "Adulto joven",
    "Literatura clásica", "Filosofía", "Antología",
]
_OCIO_VALORACIONES_FALLBACK = ["⭐️⭐️⭐️⭐️⭐️", "⭐️⭐️⭐️⭐️", "⭐️⭐️⭐️", "⭐️⭐️", "⭐️"]


_OCIO_SERIES_GENEROS_FALLBACK = [
    "romance", "terror", "comedia", "thriller", "acción", "drama",
    "crimen", "misterio", "suspenso", "fantasía", "drama sobrenatural", "drama médico",
]
_OCIO_SERIES_ESTADOS_FALLBACK = ["VISTA", "POR VER", "VIENDO"]
_OCIO_PELIS_GENEROS_FALLBACK = [
    "romance", "terror", "comedia", "thriller", "acción", "melodrama", "drama", "fantasía/aventura",
]
_OCIO_PELIS_ESTADOS_FALLBACK = ["VISTA", "POR VER"]


def _extraer_audiovisual(res_pages):
    items = []
    for p in res_pages:
        pr = p.get("properties", {})
        titulo = "".join(t.get("plain_text", "") for t in (pr.get("Título") or {}).get("title", [])) or "Sin título"
        generos = [o.get("name") for o in (pr.get("Género") or {}).get("multi_select", []) if o.get("name")]
        estado = ((pr.get("Estado") or {}).get("select") or {}).get("name") or "POR VER"
        punt_txt = ((pr.get("Puntuación") or {}).get("select") or {}).get("name") or ""
        estrellas = punt_txt.count("⭐") if punt_txt else 5
        progreso = "100%" if estado.upper() == "VISTA" else ("50%" if estado.upper() == "VIENDO" else "0%")
        items.append({
            "id": p.get("id"),
            "titulo": titulo,
            "secundario": ", ".join(generos) or "Sin género",
            "generos": generos,
            "genero": ", ".join(generos) or "General",
            "estado": estado,
            "progreso": progreso,
            "detalle": punt_txt or estado,
            "puntuacion": estrellas,
            "valoracion": punt_txt,
            "notas": "",
        })
    return items


def sincronizar_ocio(timestamps, app_version):
    """Inyecta libros, series y películas de Notion en ocio.html (aislado, no fatal)."""
    html_path = BASE_DIR / "ocio.html"
    if not html_path.exists():
        print("ℹ️ [OCIO]: ocio.html no encontrado, se omite.")
        return
    if not (DB_LIBROS or DB_SERIES or DB_PELICULAS):
        print("ℹ️ [OCIO]: ninguna BD de Ocio configurada, se omite sync.")
        return

    res_lib, sch_lib = _consultar_bd_salud(DB_LIBROS, "OCIO LIBROS", page_size=100, paginar=True)
    res_ser, sch_ser = _consultar_bd_salud(DB_SERIES, "OCIO SERIES", page_size=100, paginar=True)
    res_pel, sch_pel = _consultar_bd_salud(DB_PELICULAS, "OCIO PELICULAS", page_size=100, paginar=True)

    libros = []
    for p in res_lib:
        pr = p.get("properties", {})
        titulo = "".join(t.get("plain_text", "") for t in (pr.get("Title") or {}).get("title", [])) or "Sin título"
        autor = "".join(t.get("plain_text", "") for t in (pr.get("Autor") or {}).get("rich_text", [])) or ""
        categoria = ((pr.get("Categoría") or {}).get("select") or {}).get("name") or "General"
        estado = ((pr.get("Estado") or {}).get("status") or {}).get("name") or "No empezado"
        val_txt = ((pr.get("Valoración") or {}).get("select") or {}).get("name") or ""
        estrellas = val_txt.count("⭐") if val_txt else 5
        progreso = "100%" if estado.lower() == "completado" else ("50%" if estado.lower() == "leyendo" else "0%")
        libros.append({
            "id": p.get("id"),
            "titulo": titulo,
            "secundario": autor or "Autor pendiente",
            "genero": categoria,
            "estado": estado,
            "progreso": progreso,
            "detalle": val_txt or estado,
            "puntuacion": estrellas,
            "valoracion": val_txt,
            "notas": "",
        })

    series = _extraer_audiovisual(res_ser)
    peliculas = _extraer_audiovisual(res_pel)

    opciones = {
        "categorias": _opciones_de_schema(sch_lib, "Categoría", "select", _OCIO_CATEGORIAS_FALLBACK),
        "estados": _opciones_de_schema(sch_lib, "Estado", "status", _OCIO_ESTADOS_FALLBACK),
        "valoraciones": _opciones_de_schema(sch_lib, "Valoración", "select", _OCIO_VALORACIONES_FALLBACK),
        "generos_series": _opciones_de_schema(sch_ser, "Género", "multi_select", _OCIO_SERIES_GENEROS_FALLBACK),
        "estados_series": _opciones_de_schema(sch_ser, "Estado", "select", _OCIO_SERIES_ESTADOS_FALLBACK),
        "generos_peliculas": _opciones_de_schema(sch_pel, "Género", "multi_select", _OCIO_PELIS_GENEROS_FALLBACK),
        "estados_peliculas": _opciones_de_schema(sch_pel, "Estado", "select", _OCIO_PELIS_ESTADOS_FALLBACK),
    }

    with open(html_path, "r", encoding="utf-8") as file:
        html_content = file.read()

    html_content = _inyectar_timestamps_y_version(html_content, timestamps, app_version)

    for nombre_const, valor in (
        ("ocioLibrosNotion", libros),
        ("ocioSeriesNotion", series),
        ("ocioPeliculasNotion", peliculas),
    ):
        json_val = json.dumps(valor, ensure_ascii=False).replace("</", "<\\/")
        html_content = re.sub(
            rf"const\s+{nombre_const}\s*=\s*\[.*?\]\s*;",
            lambda _m, nc=nombre_const, jv=json_val: f"const {nc} = {jv};",
            html_content,
            flags=re.DOTALL,
        )
    json_opc = json.dumps(opciones, ensure_ascii=False).replace("</", "<\\/")
    html_content = re.sub(
        r"const\s+ocioOpciones\s*=\s*\{.*?\}\s*;",
        lambda _m, jv=json_opc: f"const ocioOpciones = {jv};",
        html_content,
        flags=re.DOTALL,
    )

    with open(html_path, "w", encoding="utf-8") as file:
        file.write(html_content)
    print(f"✅ Frontend ocio.html sincronizado ({len(libros)} libros, {len(series)} series, {len(peliculas)} pelis).")


def _construir_propiedades_libro_ocio(datos):
    titulo = (datos.get("titulo") or "").strip()
    if not titulo:
        print("❌ [LIBRO OCIO]: falta título.")
        sys.exit(1)
    props = {
        "Title": {"title": [{"text": {"content": titulo}}]},
    }
    autor = (datos.get("autor") or datos.get("secundario") or "").strip()
    if autor:
        props["Autor"] = {"rich_text": [{"text": {"content": autor}}]}
    categoria = (datos.get("categoria") or datos.get("genero") or "").strip()
    if categoria:
        props["Categoría"] = {"select": {"name": categoria}}
    estado = (datos.get("estado") or "").strip()
    if estado:
        props["Estado"] = {"status": {"name": estado}}
    valoracion = (datos.get("valoracion") or "").strip()
    if not valoracion and datos.get("puntuacion") is not None:
        try:
            n = max(1, min(5, round(float(datos.get("puntuacion")))))
            valoracion = "⭐️" * n
        except (TypeError, ValueError):
            valoracion = ""
    if valoracion:
        props["Valoración"] = {"select": {"name": valoracion}}
    return titulo, props


def crear_libro_ocio(datos):
    if not DB_LIBROS:
        print("❌ [CREAR LIBRO]: NOTION_DB_LIBROS no configurada.")
        sys.exit(1)
    titulo, props = _construir_propiedades_libro_ocio(datos)
    body = {
        "parent": {"database_id": DB_LIBROS},
        "icon": {"type": "icon", "icon": {"name": "book-closed", "color": "gray"}},
        "properties": props,
    }
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", body, "CREAR LIBRO")
    print(f"✅ [CREAR LIBRO]: '{titulo}' registrado ({res.get('id', '?')}).")


def actualizar_libro_ocio(datos):
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR LIBRO]: falta page_id.")
        sys.exit(1)
    titulo, props = _construir_propiedades_libro_ocio(datos)
    _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR LIBRO")
    print(f"✅ [ACTUALIZAR LIBRO]: '{titulo}' ({page_id}) actualizado.")


def _construir_propiedades_audiovisual(datos):
    titulo = (datos.get("titulo") or "").strip()
    if not titulo:
        print("❌ [AUDIOVISUAL OCIO]: falta título.")
        sys.exit(1)
    props = {"Título": {"title": [{"text": {"content": titulo}}]}}
    generos = datos.get("generos") or []
    if isinstance(generos, str):
        generos = [g.strip() for g in generos.split(",") if g.strip()]
    if generos:
        props["Género"] = {"multi_select": [{"name": g} for g in generos]}
    estado = (datos.get("estado") or "").strip()
    if estado:
        props["Estado"] = {"select": {"name": estado}}
    punt = (datos.get("puntuacion_txt") or "").strip()
    if not punt and datos.get("puntuacion") is not None:
        try:
            n = max(1, min(5, round(float(datos.get("puntuacion")))))
            punt = "⭐️" * n
        except (TypeError, ValueError):
            punt = ""
    if punt:
        props["Puntuación"] = {"select": {"name": punt}}
    return titulo, props


def crear_serie_ocio(datos):
    if not DB_SERIES:
        print("❌ [CREAR SERIE]: NOTION_DB_SERIES no configurada.")
        sys.exit(1)
    titulo, props = _construir_propiedades_audiovisual(datos)
    body = {
        "parent": {"database_id": DB_SERIES},
        "icon": {"type": "emoji", "emoji": "🟩"},
        "properties": props,
    }
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", body, "CREAR SERIE")
    print(f"✅ [CREAR SERIE]: '{titulo}' registrada ({res.get('id', '?')}).")


def actualizar_serie_ocio(datos):
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR SERIE]: falta page_id.")
        sys.exit(1)
    titulo, props = _construir_propiedades_audiovisual(datos)
    _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR SERIE")
    print(f"✅ [ACTUALIZAR SERIE]: '{titulo}' ({page_id}) actualizada.")


def crear_pelicula_ocio(datos):
    if not DB_PELICULAS:
        print("❌ [CREAR PELICULA]: NOTION_DB_PELICULAS no configurada.")
        sys.exit(1)
    titulo, props = _construir_propiedades_audiovisual(datos)
    body = {"parent": {"database_id": DB_PELICULAS}, "properties": props}
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", body, "CREAR PELICULA")
    print(f"✅ [CREAR PELICULA]: '{titulo}' registrada ({res.get('id', '?')}).")


def actualizar_pelicula_ocio(datos):
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR PELICULA]: falta page_id.")
        sys.exit(1)
    titulo, props = _construir_propiedades_audiovisual(datos)
    _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR PELICULA")
    print(f"✅ [ACTUALIZAR PELICULA]: '{titulo}' ({page_id}) actualizada.")


_BAROMETRO_FALLBACK = [
    "😌 En calma", "🎯 Enfocada", "✨ Inspirada", "😰 Ansiosa",
    "😴 Agotada", "😢 Triste", "😠 Frustrada",
]


def sincronizar_gestion_emocional(timestamps, app_version):
    """Inyecta registros de 🧠 Gestión emocional y catálogo Emociones-V1 en gestion-emocional.html."""
    html_path = BASE_DIR / "gestion-emocional.html"
    if not html_path.exists():
        print("ℹ️ [GESTIÓN EMOCIONAL]: gestion-emocional.html no encontrado, se omite.")
        return
    if not DB_GESTION_EMOCIONAL:
        print("ℹ️ [GESTIÓN EMOCIONAL]: NOTION_DB_GESTION_EMOCIONAL no configurada, se omite sync.")
        return

    res_reg, sch_reg = _consultar_bd_salud(
        DB_GESTION_EMOCIONAL, "GESTION EMOCIONAL",
        sorts=[{"property": "Fecha", "direction": "descending"}], page_size=50,
    )
    res_emo, _ = _consultar_bd_salud(DB_EMOCIONES, "EMOCIONES V1", page_size=50)
    emociones = []
    emo_map = {}
    for e in res_emo:
        e_pr = e.get("properties", {})
        e_nom = "".join(t.get("plain_text", "") for t in (e_pr.get("Emocion") or {}).get("title", [])) or ""
        if e_nom:
            emociones.append({"id": e.get("id"), "nombre": e_nom})
            emo_map[e.get("id")] = e_nom

    registros = []
    for p in res_reg:
        pr = p.get("properties", {})
        rel = (pr.get("Emoción (BD)") or {}).get("relation") or []
        emo_id = rel[0].get("id") if rel else None
        registros.append({
            "id": p.get("id"),
            "nombre": "".join(t.get("plain_text", "") for t in (pr.get("Nombre") or {}).get("title", [])) or "Registro",
            "fecha": ((pr.get("Fecha") or {}).get("date") or {}).get("start"),
            "barometro": ((pr.get("Barómetro") or {}).get("select") or {}).get("name"),
            "emocion_id": emo_id,
            "emocion_nombre": emo_map.get(emo_id) if emo_id else None,
            "calma": (pr.get("Nivel de calma") or {}).get("number"),
            "energia": (pr.get("Nivel de energía") or {}).get("number"),
            "disparador": "".join(t.get("plain_text", "") for t in (pr.get("Disparador / Contexto") or {}).get("rich_text", [])),
            "reflexion": "".join(t.get("plain_text", "") for t in (pr.get("Reflexión / Nota") or {}).get("rich_text", [])),
            "stop": bool((pr.get("Protocolo S.T.O.P.") or {}).get("checkbox")),
        })

    opciones = {
        "barometro": _opciones_de_schema(sch_reg, "Barómetro", "select", _BAROMETRO_FALLBACK),
    }

    with open(html_path, "r", encoding="utf-8") as file:
        html_content = file.read()

    html_content = _inyectar_timestamps_y_version(html_content, timestamps, app_version)

    for nombre_const, valor in (
        ("gestionEmocionalRegistros", registros),
        ("emocionesCatalogo", emociones),
    ):
        json_val = json.dumps(valor, ensure_ascii=False).replace("</", "<\\/")
        html_content = re.sub(
            rf"const\s+{nombre_const}\s*=\s*\[.*?\]\s*;",
            lambda _m, nc=nombre_const, jv=json_val: f"const {nc} = {jv};",
            html_content,
            flags=re.DOTALL,
        )
    json_opc = json.dumps(opciones, ensure_ascii=False).replace("</", "<\\/")
    html_content = re.sub(
        r"const\s+gestionEmocionalOpciones\s*=\s*\{.*?\}\s*;",
        lambda _m, jv=json_opc: f"const gestionEmocionalOpciones = {jv};",
        html_content,
        flags=re.DOTALL,
    )

    with open(html_path, "w", encoding="utf-8") as file:
        file.write(html_content)
    print(f"✅ Frontend gestion-emocional.html sincronizado ({len(registros)} registros).")


def _construir_propiedades_emocional(datos):
    nombre = (datos.get("nombre") or "").strip()
    fecha = (datos.get("fecha") or "").strip()
    if not nombre or not fecha:
        print("❌ [GESTION EMOCIONAL]: faltan nombre o fecha.")
        sys.exit(1)
    props = {
        "Nombre": {"title": [{"text": {"content": nombre}}]},
        "Fecha": {"date": {"start": fecha}},
        "Protocolo S.T.O.P.": {"checkbox": bool(datos.get("stop"))},
    }
    bar = (datos.get("barometro") or "").strip()
    if bar:
        props["Barómetro"] = {"select": {"name": bar}}
    emo_id = (datos.get("emocion_id") or "").strip()
    if emo_id:
        props["Emoción (BD)"] = {"relation": [{"id": emo_id}]}
    if datos.get("calma") is not None:
        props["Nivel de calma"] = {"number": float(datos["calma"])}
    if datos.get("energia") is not None:
        props["Nivel de energía"] = {"number": float(datos["energia"])}
    disp = (datos.get("disparador") or "").strip()
    if disp:
        props["Disparador / Contexto"] = {"rich_text": [{"text": {"content": disp}}]}
    refl = (datos.get("reflexion") or "").strip()
    if refl:
        props["Reflexión / Nota"] = {"rich_text": [{"text": {"content": refl}}]}
    return nombre, props


def crear_registro_emocional(datos):
    if not DB_GESTION_EMOCIONAL:
        print("❌ [CREAR EMOCIONAL]: NOTION_DB_GESTION_EMOCIONAL no configurada.")
        sys.exit(1)
    nombre, props = _construir_propiedades_emocional(datos)
    body = {
        "parent": {"database_id": DB_GESTION_EMOCIONAL},
        "icon": {"type": "emoji", "emoji": "🧠"},
        "properties": props,
    }
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", body, "CREAR EMOCIONAL")
    print(f"✅ [CREAR EMOCIONAL]: '{nombre}' registrado ({res.get('id', '?')}).")


def actualizar_registro_emocional(datos):
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR EMOCIONAL]: falta page_id.")
        sys.exit(1)
    nombre, props = _construir_propiedades_emocional(datos)
    _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR EMOCIONAL")
    print(f"✅ [ACTUALIZAR EMOCIONAL]: '{nombre}' ({page_id}) actualizado.")


_REL_CATEGORIAS_FALLBACK = ["🛡️ Autorrespeto", "💛 Culpa y merecimiento", "🌿 Espacio personal", "🤝 Vulnerabilidad segura"]
_REL_CONTEXTOS_FALLBACK = ["💼 Laboral", "❤️ Pareja & Vínculos", "🏡 Familia & Social", "⚡ Presión / Urgencia", "🪞 Conmigo misma"]


def sincronizar_relaciones(timestamps, app_version):
    """Inyecta afirmaciones (DB_RELACIONES) y frases (DB_FRASES) en relaciones-y-limites.html."""
    html_path = BASE_DIR / "relaciones-y-limites.html"
    if not html_path.exists():
        print("ℹ️ [RELACIONES]: relaciones-y-limites.html no encontrado, se omite.")
        return
    if not (DB_RELACIONES or DB_FRASES):
        print("ℹ️ [RELACIONES]: ninguna BD configurada, se omite sync.")
        return

    res_af, sch_af = _consultar_bd_salud(DB_RELACIONES, "RELACIONES AFIRMACIONES", page_size=50)
    res_fr, _ = _consultar_bd_salud(DB_FRASES, "RELACIONES FRASES", page_size=50)

    afirmaciones = []
    for p in res_af:
        pr = p.get("properties", {})
        afirmaciones.append({
            "id": p.get("id"),
            "nombre": "".join(t.get("plain_text", "") for t in (pr.get("Nombre") or {}).get("title", [])) or "Afirmación",
            "categoria": ((pr.get("Categoría") or {}).get("select") or {}).get("name"),
            "contexto": ((pr.get("Contexto") or {}).get("select") or {}).get("name"),
            "integrada": bool((pr.get("Integrada") or {}).get("checkbox")),
            "nota": "".join(t.get("plain_text", "") for t in (pr.get("Nota") or {}).get("rich_text", [])),
        })

    frases = []
    for p in res_fr:
        pr = p.get("properties", {})
        frases.append({
            "id": p.get("id"),
            "frase": "".join(t.get("plain_text", "") for t in (pr.get("Frase") or {}).get("title", [])) or "",
            "autor": "".join(t.get("plain_text", "") for t in (pr.get("Autor") or {}).get("rich_text", [])),
        })

    opciones = {
        "categorias": _opciones_de_schema(sch_af, "Categoría", "select", _REL_CATEGORIAS_FALLBACK),
        "contextos": _opciones_de_schema(sch_af, "Contexto", "select", _REL_CONTEXTOS_FALLBACK),
    }

    with open(html_path, "r", encoding="utf-8") as file:
        html_content = file.read()

    html_content = _inyectar_timestamps_y_version(html_content, timestamps, app_version)

    for nombre_const, valor in (
        ("relacionesAfirmaciones", afirmaciones),
        ("relacionesFrases", frases),
    ):
        json_val = json.dumps(valor, ensure_ascii=False).replace("</", "<\\/")
        html_content = re.sub(
            rf"const\s+{nombre_const}\s*=\s*\[.*?\]\s*;",
            lambda _m, nc=nombre_const, jv=json_val: f"const {nc} = {jv};",
            html_content,
            flags=re.DOTALL,
        )
    json_opc = json.dumps(opciones, ensure_ascii=False).replace("</", "<\\/")
    html_content = re.sub(
        r"const\s+relacionesOpciones\s*=\s*\{.*?\}\s*;",
        lambda _m, jv=json_opc: f"const relacionesOpciones = {jv};",
        html_content,
        flags=re.DOTALL,
    )

    with open(html_path, "w", encoding="utf-8") as file:
        file.write(html_content)
    print(f"✅ Frontend relaciones-y-limites.html sincronizado ({len(afirmaciones)} afirmaciones, {len(frases)} frases).")


def _construir_propiedades_afirmacion(datos):
    nombre = (datos.get("nombre") or "").strip()
    if not nombre:
        print("❌ [AFIRMACION]: falta nombre.")
        sys.exit(1)
    props = {
        "Nombre": {"title": [{"text": {"content": nombre}}]},
        "Integrada": {"checkbox": bool(datos.get("integrada"))},
    }
    if (datos.get("categoria") or "").strip():
        props["Categoría"] = {"select": {"name": datos["categoria"].strip()}}
    if (datos.get("contexto") or "").strip():
        props["Contexto"] = {"select": {"name": datos["contexto"].strip()}}
    if (datos.get("nota") or "").strip():
        props["Nota"] = {"rich_text": [{"text": {"content": datos["nota"].strip()}}]}
    return nombre, props


def crear_afirmacion_relacion(datos):
    if not DB_RELACIONES:
        print("❌ [CREAR AFIRMACION]: NOTION_DB_RELACIONES no configurada.")
        sys.exit(1)
    nombre, props = _construir_propiedades_afirmacion(datos)
    body = {"parent": {"database_id": DB_RELACIONES}, "icon": {"type": "emoji", "emoji": "🛡️"}, "properties": props}
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", body, "CREAR AFIRMACION")
    print(f"✅ [CREAR AFIRMACION]: '{nombre}' creada ({res.get('id', '?')}).")


def actualizar_afirmacion_relacion(datos):
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR AFIRMACION]: falta page_id.")
        sys.exit(1)
    nombre, props = _construir_propiedades_afirmacion(datos)
    _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR AFIRMACION")
    print(f"✅ [ACTUALIZAR AFIRMACION]: '{nombre}' ({page_id}) actualizada.")


def _construir_propiedades_frase(datos):
    frase = (datos.get("frase") or "").strip()
    if not frase:
        print("❌ [FRASE]: falta frase.")
        sys.exit(1)
    props = {"Frase": {"title": [{"text": {"content": frase}}]}}
    autor = (datos.get("autor") or "").strip()
    if autor:
        props["Autor"] = {"rich_text": [{"text": {"content": autor}}]}
    return frase, props


def crear_frase_relacion(datos):
    if not DB_FRASES:
        print("❌ [CREAR FRASE]: NOTION_DB_FRASES no configurada.")
        sys.exit(1)
    frase, props = _construir_propiedades_frase(datos)
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", {"parent": {"database_id": DB_FRASES}, "properties": props}, "CREAR FRASE")
    print(f"✅ [CREAR FRASE]: '{frase[:30]}' creada ({res.get('id', '?')}).")


def actualizar_frase_relacion(datos):
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR FRASE]: falta page_id.")
        sys.exit(1)
    frase, props = _construir_propiedades_frase(datos)
    _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR FRASE")
    print(f"✅ [ACTUALIZAR FRASE]: '{frase[:30]}' ({page_id}) actualizada.")


def ejecutar_accion_notion(payload):
    """Despacha acciones de escritura recibidas vía `ACCION_NOTION_PAYLOAD`."""
    accion = (payload or {}).get("accion")
    datos = (payload or {}).get("datos") or {}
    if accion == "crear_evento":
        crear_evento_agenda(datos)
    elif accion == "actualizar_evento":
        actualizar_evento_agenda(datos)
    elif accion == "actualizar_recordatorio_varios":
        actualizar_recordatorio_varios(datos)
    elif accion == "actualizar_recordatorio_diario":
        actualizar_recordatorio_diario(datos)
    elif accion == "crear_ingreso":
        crear_ingreso(datos)
    elif accion == "actualizar_ingreso":
        actualizar_ingreso(datos)
    elif accion == "crear_egreso":
        crear_egreso(datos)
    elif accion == "actualizar_egreso":
        actualizar_egreso(datos)
    elif accion == "crear_sesion_salud":
        crear_sesion_salud(datos)
    elif accion == "actualizar_sesion_salud":
        actualizar_sesion_salud(datos)
    elif accion == "crear_fase_ciclo":
        crear_fase_ciclo(datos)
    elif accion == "actualizar_fase_ciclo":
        actualizar_fase_ciclo(datos)
    elif accion == "crear_pendiente_salud":
        crear_pendiente_salud(datos)
    elif accion == "actualizar_pendiente_salud":
        actualizar_pendiente_salud(datos)
    elif accion == "crear_energia_salud":
        crear_energia_salud(datos)
    elif accion == "actualizar_energia_salud":
        actualizar_energia_salud(datos)
    elif accion == "crear_libro_ocio":
        crear_libro_ocio(datos)
    elif accion == "actualizar_libro_ocio":
        actualizar_libro_ocio(datos)
    elif accion == "crear_serie_ocio":
        crear_serie_ocio(datos)
    elif accion == "actualizar_serie_ocio":
        actualizar_serie_ocio(datos)
    elif accion == "crear_pelicula_ocio":
        crear_pelicula_ocio(datos)
    elif accion == "actualizar_pelicula_ocio":
        actualizar_pelicula_ocio(datos)
    elif accion == "crear_registro_emocional":
        crear_registro_emocional(datos)
    elif accion == "actualizar_registro_emocional":
        actualizar_registro_emocional(datos)
    elif accion == "crear_afirmacion_relacion":
        crear_afirmacion_relacion(datos)
    elif accion == "actualizar_afirmacion_relacion":
        actualizar_afirmacion_relacion(datos)
    elif accion == "crear_frase_relacion":
        crear_frase_relacion(datos)
    elif accion == "actualizar_frase_relacion":
        actualizar_frase_relacion(datos)
    elif accion == "crear_desarrollo_personal":
        crear_desarrollo_personal(datos)
    elif accion == "actualizar_desarrollo_personal":
        actualizar_desarrollo_personal(datos)
    elif accion == "guardar_cita_libro_ocio":
        guardar_cita_libro_ocio(datos)
    elif accion == "crear_habito_disciplina":
        crear_habito_disciplina(datos)
    elif accion == "actualizar_habito_disciplina":
        actualizar_habito_disciplina(datos)
    elif accion == "crear_formacion_curso":
        crear_formacion_curso(datos)
    elif accion == "actualizar_formacion_curso":
        actualizar_formacion_curso(datos)
    elif accion == "guardar_foco_diario":
        guardar_foco_diario(datos)
    elif accion == "crear_time_block":
        crear_time_block(datos)
    elif accion == "actualizar_time_block":
        actualizar_time_block(datos)
    elif accion == "completar_microtarea_2min":
        completar_microtarea_2min(datos)
    elif accion == "archivar_pagina":
        archivar_pagina_notion(datos)
    else:
        print(f"❌ [ACCION NOTION]: acción desconocida '{accion}'.")
        sys.exit(1)


def sincronizar_desarrollo_personal(timestamps, app_version):
    """Inyecta registros de 🌱 Desarrollo Personal en desarrollo-personal.html."""
    html_path = BASE_DIR / "desarrollo-personal.html"
    if not html_path.exists():
        print("ℹ️ [DESARROLLO PERSONAL]: desarrollo-personal.html no encontrado, se omite.")
        return
    if not DB_DESARROLLO_PERSONAL:
        print("ℹ️ [DESARROLLO PERSONAL]: NOTION_DB_DESARROLLO_PERSONAL no configurada, se omite sync.")
        return

    res, sch = _consultar_bd_salud(DB_DESARROLLO_PERSONAL, "DESARROLLO PERSONAL", page_size=80)
    registros = []
    for p in res:
        pr = p.get("properties", {})
        registros.append({
            "id": p.get("id"),
            "nombre": "".join(t.get("plain_text", "") for t in (pr.get("Nombre") or {}).get("title", [])) or "Sin título",
            "pilar": ((pr.get("Pilar") or {}).get("select") or {}).get("name"),
            "tipo": ((pr.get("Tipo") or {}).get("select") or {}).get("name"),
            "estado": ((pr.get("Estado") or {}).get("select") or {}).get("name"),
            "fecha": ((pr.get("Fecha") or {}).get("date") or {}).get("start"),
            "frecuencia_tecnica": "".join(t.get("plain_text", "") for t in (pr.get("Frecuencia / Técnica") or {}).get("rich_text", [])),
            "puntaje": (pr.get("Puntaje / Alineación") or {}).get("number"),
            "recurso_asociado": "".join(t.get("plain_text", "") for t in (pr.get("Recurso asociado") or {}).get("rich_text", [])),
            "enlace": (pr.get("Enlace") or {}).get("url"),
            "nota": "".join(t.get("plain_text", "") for t in (pr.get("Nota / Descripción") or {}).get("rich_text", [])),
            "habito_vinculado_ids": [r.get("id") for r in ((pr.get("Hábito vinculado") or {}).get("relation") or []) if r.get("id")],
        })

    habitos_dp = []
    if DB_HABITOS:
        res_hab_dp, _ = _consultar_bd_salud(DB_HABITOS, "DP HABITOS", page_size=100, paginar=True)
        for hp in res_hab_dp:
            hpr = hp.get("properties", {})
            hmod = ((hpr.get("Módulo") or {}).get("select") or {}).get("name") or ""
            if hmod and "Hábito" not in hmod:
                continue
            htit = "".join(t.get("plain_text", "") for t in (hpr.get("Nombre") or {}).get("title", []))
            if htit:
                habitos_dp.append({
                    "id": hp.get("id"),
                    "nombre": htit,
                    "categoria": ((hpr.get("Categoría") or {}).get("select") or {}).get("name"),
                    "frecuencia_meta": "".join(t.get("plain_text", "") for t in (hpr.get("Frecuencia / Meta") or {}).get("rich_text", [])),
                    "estado": ((hpr.get("Estado") or {}).get("select") or {}).get("name"),
                })

    libros_dp = []
    if DB_LIBROS:
        res_lib_dp, _ = _consultar_bd_salud(DB_LIBROS, "DP LIBROS", page_size=100, paginar=True)
        for lp in res_lib_dp:
            lt = "".join(t.get("plain_text", "") for t in ((lp.get("properties", {}).get("Title") or {}).get("title", [])))
            if lt:
                libros_dp.append(lt)

    opciones = {
        "pilares": _opciones_de_schema(sch, "Pilar", "select", ["🗣️ Comunicación", "💖 Autoestima", "🧭 Autoconocimiento"]),
        "tipos": _opciones_de_schema(sch, "Tipo", "select", ["💬 Conversación", "🏆 Logro / Validación", "🪞 Reflexión / Disparador", "🎯 Valor / Meta", "🏋️ Ejercicio práctico", "🎥 Video / Masterclass", "📖 Lectura / Libro"]),
        "estados": _opciones_de_schema(sch, "Estado", "select", ["Sin empezar", "En curso", "Completado", "Integrado"]),
    }

    with open(html_path, "r", encoding="utf-8") as file:
        html_content = file.read()

    html_content = _inyectar_timestamps_y_version(html_content, timestamps, app_version)

    for nombre_const, valor in (
        ("desarrolloPersonalRegistros", registros),
        ("desarrolloLibrosCatalogo", libros_dp),
        ("desarrolloHabitosCatalogo", habitos_dp),
    ):
        json_reg = json.dumps(valor, ensure_ascii=False).replace("</", "<\\/")
        html_content = re.sub(
            rf"const\s+{nombre_const}\s*=\s*\[.*?\]\s*;",
            lambda _m, nc=nombre_const, jv=json_reg: f"const {nc} = {jv};",
            html_content,
            flags=re.DOTALL,
        )
    json_opc = json.dumps(opciones, ensure_ascii=False).replace("</", "<\\/")
    html_content = re.sub(
        r"const\s+desarrolloPersonalOpciones\s*=\s*\{.*?\}\s*;",
        lambda _m, jv=json_opc: f"const desarrolloPersonalOpciones = {jv};",
        html_content,
        flags=re.DOTALL,
    )

    with open(html_path, "w", encoding="utf-8") as file:
        file.write(html_content)
    print(f"✅ Frontend desarrollo-personal.html sincronizado ({len(registros)} registros).")


def _construir_propiedades_desarrollo_personal(datos):
    nombre = (datos.get("nombre") or "").strip()
    if not nombre:
        print("❌ [DESARROLLO PERSONAL]: falta el nombre.")
        sys.exit(1)
    props = {"Nombre": {"title": [{"text": {"content": nombre}}]}}
    if datos.get("pilar"):
        props["Pilar"] = {"select": {"name": datos["pilar"]}}
    if datos.get("tipo"):
        props["Tipo"] = {"select": {"name": datos["tipo"]}}
    if datos.get("estado"):
        props["Estado"] = {"select": {"name": datos["estado"]}}
    if datos.get("fecha"):
        props["Fecha"] = {"date": {"start": datos["fecha"]}}
    if datos.get("frecuencia_tecnica") is not None:
        props["Frecuencia / Técnica"] = {"rich_text": [{"text": {"content": str(datos["frecuencia_tecnica"])}}] if datos["frecuencia_tecnica"] else []}
    if datos.get("puntaje") is not None:
        props["Puntaje / Alineación"] = {"number": float(datos["puntaje"])}
    if datos.get("recurso_asociado") is not None:
        props["Recurso asociado"] = {"rich_text": [{"text": {"content": str(datos["recurso_asociado"])}}] if datos["recurso_asociado"] else []}
    if datos.get("enlace"):
        props["Enlace"] = {"url": str(datos["enlace"])}
    if datos.get("nota") is not None:
        props["Nota / Descripción"] = {"rich_text": [{"text": {"content": str(datos["nota"])}}] if datos["nota"] else []}
    if "habito_vinculado_id" in datos:
        hid = (datos.get("habito_vinculado_id") or "").strip()
        props["Hábito vinculado"] = {"relation": [{"id": hid}] if hid else []}
    return props


def _crear_habito_desde_ejercicio_dp(datos):
    if not DB_HABITOS:
        print("ℹ️ [DP -> HABITO]: NOTION_DB_HABITOS no configurada, se omite creación automática.")
        return None
    hab_datos = {
        "nombre": datos.get("nombre"),
        "modulo": "🔥 Hábito",
        "estado": "Activo",
        "categoria": datos.get("habito_categoria") or "🧠 Mente & Foco",
        "frecuencia_meta": datos.get("frecuencia_tecnica") or "Diario",
        "racha_progreso": 0,
        "nota": f"Vinculado desde Desarrollo Personal ({datos.get('pilar') or ''})".strip(),
    }
    props = _construir_propiedades_habito(hab_datos)
    body = {"parent": {"database_id": DB_HABITOS}, "icon": {"type": "emoji", "emoji": "🔥"}, "properties": props}
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", body, "CREAR HABITO DESDE DP")
    hid = res.get("id")
    print(f"✅ [DP -> HABITO]: '{datos.get('nombre')}' creado en Hábitos ({hid or '?'}).")
    return hid


def crear_desarrollo_personal(datos):
    if not DB_DESARROLLO_PERSONAL:
        print("❌ [DESARROLLO PERSONAL]: NOTION_DB_DESARROLLO_PERSONAL no configurada.")
        sys.exit(1)
    datos_eff = dict(datos)
    if datos_eff.get("crear_habito"):
        hid = _crear_habito_desde_ejercicio_dp(datos_eff)
        if hid:
            datos_eff["habito_vinculado_id"] = hid
    props = _construir_propiedades_desarrollo_personal(datos_eff)
    body = {"parent": {"database_id": DB_DESARROLLO_PERSONAL}, "icon": {"type": "emoji", "emoji": "🌱"}, "properties": props}
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", body, "CREAR DESARROLLO PERSONAL")
    print(f"✅ [CREAR DESARROLLO PERSONAL]: '{datos.get('nombre')}' creada ({res.get('id', '?')}).")


def actualizar_desarrollo_personal(datos):
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR DESARROLLO PERSONAL]: falta page_id.")
        sys.exit(1)
    datos_eff = dict(datos)
    if datos_eff.get("crear_habito"):
        hid = _crear_habito_desde_ejercicio_dp(datos_eff)
        if hid:
            datos_eff["habito_vinculado_id"] = hid
    props = _construir_propiedades_desarrollo_personal(datos_eff)
    _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR DESARROLLO PERSONAL")
    print(f"✅ [ACTUALIZAR DESARROLLO PERSONAL]: '{datos.get('nombre')}' ({page_id}) actualizada.")


def guardar_cita_libro_ocio(datos):
    if not DB_FRASES:
        print("❌ [CITA LIBRO OCR]: NOTION_DB_FRASES no configurada.")
        sys.exit(1)
    titulo = (datos.get("titulo") or "").strip()
    texto = (datos.get("texto") or "").strip()
    if not texto:
        print("❌ [CITA LIBRO OCR]: falta texto.")
        sys.exit(1)

    autor = (datos.get("autor") or "").strip()
    titulo_real = titulo if titulo and titulo != "Cita escaneada" else ""
    if autor and titulo_real:
        autor_frase = f"{autor} — {titulo_real}"
    else:
        autor_frase = autor or titulo_real

    crear_frase_relacion({"frase": texto, "autor": autor_frase})

    if datos.get("agregar_pendiente") and DB_LIBROS and titulo_real:
        existentes, _ = _consultar_bd_salud(DB_LIBROS, "LIBROS OCR", page_size=100, paginar=True)
        ya_existe = any(
            "".join(t.get("plain_text", "") for t in ((lp.get("properties", {}).get("Title") or {}).get("title", []))).strip().lower() == titulo_real.lower()
            for lp in (existentes or [])
        )
        if ya_existe:
            print(f"ℹ️ [LIBRO OCIO OCR]: '{titulo_real}' ya existe en Ocio, no se duplica.")
        else:
            crear_libro_ocio({"titulo": titulo_real, "autor": autor, "estado": "No empezado"})


def sincronizar_habitos_disciplina(timestamps, app_version):
    """Inyecta registros de 🔥 Hábitos y Disciplina y 🎓 Mis cursos en habitos-y-disciplina.html."""
    html_path = BASE_DIR / "habitos-y-disciplina.html"
    if not html_path.exists():
        print("ℹ️ [HÁBITOS]: habitos-y-disciplina.html no encontrado, se omite.")
        return
    if not (DB_HABITOS or DB_FORMACIONES):
        print("ℹ️ [HÁBITOS]: NOTION_DB_HABITOS/NOTION_DB_FORMACIONES no configuradas, se omite sync.")
        return

    res, sch = _consultar_bd_salud(DB_HABITOS, "HABITOS Y DISCIPLINA", page_size=100, paginar=True)
    registros = []
    for p in res:
        pr = p.get("properties", {})
        registros.append({
            "id": p.get("id"),
            "nombre": "".join(t.get("plain_text", "") for t in (pr.get("Nombre") or {}).get("title", [])) or "Sin nombre",
            "modulo": ((pr.get("Módulo") or {}).get("select") or {}).get("name"),
            "estado": ((pr.get("Estado") or {}).get("select") or {}).get("name"),
            "categoria": ((pr.get("Categoría") or {}).get("select") or {}).get("name"),
            "etiquetas": [o.get("name") for o in (pr.get("Etiquetas") or {}).get("multi_select", []) if o.get("name")],
            "frecuencia_meta": "".join(t.get("plain_text", "") for t in (pr.get("Frecuencia / Meta") or {}).get("rich_text", [])),
            "racha_progreso": (pr.get("Racha / Progreso") or {}).get("number"),
            "ultima_fecha": ((pr.get("Última fecha") or {}).get("date") or {}).get("start"),
            "nota": "".join(t.get("plain_text", "") for t in (pr.get("Nota / Micro-hábito") or {}).get("rich_text", [])),
            "historial_fechas": "".join(t.get("plain_text", "") for t in (pr.get("Historial fechas") or {}).get("rich_text", [])),
            "ejercicios_vinculados_ids": [r.get("id") for r in ((pr.get("Ejercicio práctico") or {}).get("relation") or []) if r.get("id")],
        })

    res_form, sch_form = _consultar_bd_salud(DB_FORMACIONES, "FORMACIONES MIS CURSOS", page_size=100, paginar=True)
    formaciones = []
    for p in res_form:
        pr = p.get("properties", {})
        dur = (pr.get("Duración") or {}).get("date") or {}
        formaciones.append({
            "id": p.get("id"),
            "tema": "".join(t.get("plain_text", "") for t in (pr.get("Tema") or {}).get("title", [])) or "Sin tema",
            "estado": ((pr.get("Estado") or {}).get("status") or {}).get("name") or "Sin empezar",
            "plataforma": ((pr.get("Plataforma") or {}).get("select") or {}).get("name"),
            "tematica": [o.get("name") for o in (pr.get("Tematica") or {}).get("multi_select", []) if o.get("name")],
            "inicio": dur.get("start"),
            "fin": dur.get("end"),
            "seccion_onenote": "".join(t.get("plain_text", "") for t in (pr.get("Sección OneNote") or {}).get("rich_text", [])),
        })

    opciones = {
        "modulos": _opciones_de_schema(sch, "Módulo", "select", ["🔥 Hábito", "🎓 Formación / Curso"]),
        "estados": _opciones_de_schema(sch, "Estado", "select", ["Activo", "Por empezar", "En progreso", "En pausa", "Completado"]),
        "categorias": _opciones_de_schema(sch, "Categoría", "select", ["🌅 Mañana", "😴 Siesta", "☀️ Tarde", "🌙 Noche"]),
        "etiquetas": _opciones_de_schema(sch, "Etiquetas", "multi_select", ["🧠 Mente & Foco", "💪 Cuerpo & Salud", "💼 Carrera & Tech"]),
        "estados_formacion": _opciones_de_schema(sch_form, "Estado", "status", ["Sin empezar", "En curso", "En pausa", "Terminado"]),
        "plataformas_formacion": _opciones_de_schema(sch_form, "Plataforma", "select", ["Youtube", "Educación IT", "Kinetic Trainning Hub", "Identidad Argentina", "Oscar Méndez", "Ed team", "Instituto S.T", "CoderHouse", "Digital House", "Santander Open Academy", "Grabaciones de Zoom"]),
        "tematicas_formacion": _opciones_de_schema(sch_form, "Tematica", "multi_select", ["Autoconocimiento", "Análisis funcional", "Gestión del tiempo", "Inglés", "BPMN", "Product ownership", "Cybersecurity", "API", "Management", "Desarrollo web", "Empresa"]),
    }

    with open(html_path, "r", encoding="utf-8") as file:
        html_content = file.read()

    html_content = _inyectar_timestamps_y_version(html_content, timestamps, app_version)

    for nombre_const, valor in (
        ("habitosRegistros", registros),
        ("formacionesRegistros", formaciones),
    ):
        json_reg = json.dumps(valor, ensure_ascii=False).replace("</", "<\\/")
        html_content = re.sub(
            rf"const\s+{nombre_const}\s*=\s*\[.*?\]\s*;",
            lambda _m, nc=nombre_const, jv=json_reg: f"const {nc} = {jv};",
            html_content,
            flags=re.DOTALL,
        )
    json_opc = json.dumps(opciones, ensure_ascii=False).replace("</", "<\\/")
    html_content = re.sub(
        r"const\s+habitosOpciones\s*=\s*\{.*?\}\s*;",
        lambda _m, jv=json_opc: f"const habitosOpciones = {jv};",
        html_content,
        flags=re.DOTALL,
    )

    with open(html_path, "w", encoding="utf-8") as file:
        file.write(html_content)
    print(f"✅ Frontend habitos-y-disciplina.html sincronizado ({len(registros)} hábitos, {len(formaciones)} formaciones).")


def _construir_propiedades_habito(datos):
    nombre = (datos.get("nombre") or "").strip()
    if not nombre:
        print("❌ [HABITOS]: falta el nombre.")
        sys.exit(1)
    props = {"Nombre": {"title": [{"text": {"content": nombre}}]}}
    if datos.get("modulo"):
        props["Módulo"] = {"select": {"name": datos["modulo"]}}
    if datos.get("estado"):
        props["Estado"] = {"select": {"name": datos["estado"]}}
    if datos.get("categoria"):
        props["Categoría"] = {"select": {"name": datos["categoria"]}}
    if datos.get("etiquetas") is not None:
        etqs = datos.get("etiquetas") if isinstance(datos.get("etiquetas"), list) else []
        props["Etiquetas"] = {"multi_select": [{"name": str(e)} for e in etqs if str(e).strip()]}
    if datos.get("frecuencia_meta") is not None:
        props["Frecuencia / Técnica" if False else "Frecuencia / Meta"] = {"rich_text": [{"text": {"content": str(datos["frecuencia_meta"])}}] if datos["frecuencia_meta"] else []}
    if datos.get("racha_progreso") is not None:
        props["Racha / Progreso"] = {"number": float(datos["racha_progreso"])}
    if datos.get("ultima_fecha"):
        props["Última fecha"] = {"date": {"start": datos["ultima_fecha"]}}
    if datos.get("nota") is not None:
        props["Nota / Micro-hábito"] = {"rich_text": [{"text": {"content": str(datos["nota"])}}] if datos["nota"] else []}
    if datos.get("historial_fechas") is not None:
        props["Historial fechas"] = {"rich_text": [{"text": {"content": str(datos["historial_fechas"])[:1990]}}] if datos["historial_fechas"] else []}
    return props


def crear_habito_disciplina(datos):
    if not DB_HABITOS:
        print("❌ [CREAR HABITO]: NOTION_DB_HABITOS no configurada.")
        sys.exit(1)
    props = _construir_propiedades_habito(datos)
    body = {"parent": {"database_id": DB_HABITOS}, "icon": {"type": "emoji", "emoji": "🔥"}, "properties": props}
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", body, "CREAR HABITO")
    print(f"✅ [CREAR HABITO]: '{datos.get('nombre')}' creado ({res.get('id', '?')}).")


def actualizar_habito_disciplina(datos):
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR HABITO]: falta page_id.")
        sys.exit(1)
    props = _construir_propiedades_habito(datos)
    _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR HABITO")
    print(f"✅ [ACTUALIZAR HABITO]: '{datos.get('nombre')}' ({page_id}) actualizado.")


def _construir_propiedades_formacion(datos):
    tema = (datos.get("tema") or "").strip()
    if not tema:
        print("❌ [FORMACION]: falta el tema.")
        sys.exit(1)
    props = {
        "Tema": {"title": [{"text": {"content": tema}}]},
        "Estado": {"status": {"name": datos.get("estado") or "Sin empezar"}},
    }
    if datos.get("plataforma"):
        props["Plataforma"] = {"select": {"name": datos["plataforma"]}}
    if datos.get("tematica") is not None:
        props["Tematica"] = {"multi_select": [{"name": t} for t in (datos.get("tematica") or []) if t]}
    if datos.get("inicio"):
        dur = {"start": datos["inicio"]}
        if datos.get("fin"):
            dur["end"] = datos["fin"]
        props["Duración"] = {"date": dur}
    if datos.get("seccion_onenote") is not None:
        props["Sección OneNote"] = {"rich_text": [{"text": {"content": str(datos["seccion_onenote"])}}] if datos["seccion_onenote"] else []}
    return props


def crear_formacion_curso(datos):
    if not DB_FORMACIONES:
        print("❌ [CREAR FORMACION]: NOTION_DB_FORMACIONES no configurada.")
        sys.exit(1)
    props = _construir_propiedades_formacion(datos)
    body = {"parent": {"database_id": DB_FORMACIONES}, "icon": {"type": "emoji", "emoji": "🎓"}, "properties": props}
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", body, "CREAR FORMACION")
    print(f"✅ [CREAR FORMACION]: '{datos.get('tema')}' creada ({res.get('id', '?')}).")


def actualizar_formacion_curso(datos):
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR FORMACION]: falta page_id.")
        sys.exit(1)
    props = _construir_propiedades_formacion(datos)
    _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR FORMACION")
    print(f"✅ [ACTUALIZAR FORMACION]: '{datos.get('tema')}' ({page_id}) actualizada.")


def _construir_propiedades_energia_salud(datos):
    nombre = (datos.get("nombre") or "").strip()
    if not nombre:
        print("❌ [ENERGIA SALUD]: falta el nombre.")
        sys.exit(1)
    props = {"Nombre": {"title": [{"text": {"content": nombre}}]}}
    if datos.get("tipo"):
        props["Tipo"] = {"select": {"name": datos["tipo"]}}
    if datos.get("fase"):
        props["Fase"] = {"select": {"name": datos["fase"]}}
    if datos.get("porcentaje") is not None:
        props["Porcentaje"] = {"number": float(datos["porcentaje"])}
    if datos.get("detalle") is not None:
        props["Detalle"] = {"rich_text": [{"text": {"content": str(datos["detalle"])}}] if datos["detalle"] else []}
    return props


def crear_energia_salud(datos):
    if not DB_SALUD_ENERGIA:
        print("❌ [CREAR ENERGIA SALUD]: NOTION_DB_SALUD_ENERGIA no configurada.")
        sys.exit(1)
    props = _construir_propiedades_energia_salud(datos)
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", {"parent": {"database_id": DB_SALUD_ENERGIA}, "properties": props}, "CREAR ENERGIA SALUD")
    print(f"✅ [CREAR ENERGIA SALUD]: '{datos.get('nombre')}' creada ({res.get('id', '?')}).")


def actualizar_energia_salud(datos):
    page_id = (datos.get("page_id") or "").strip()
    if not page_id:
        print("❌ [ACTUALIZAR ENERGIA SALUD]: falta page_id.")
        sys.exit(1)
    props = _construir_propiedades_energia_salud(datos)
    _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR ENERGIA SALUD")
    print(f"✅ [ACTUALIZAR ENERGIA SALUD]: '{datos.get('nombre')}' ({page_id}) actualizada.")


def _texto_propiedad(prop):
    """Extrae texto plano desde una propiedad title o rich_text de Notion."""
    if not isinstance(prop, dict):
        return ""
    items = prop.get("title") if "title" in prop else prop.get("rich_text")
    return "".join(t.get("plain_text", "") for t in (items or [])).strip()


def _fecha_propiedad(prop):
    """Extrae el valor date.start de una propiedad date de Notion."""
    if not isinstance(prop, dict):
        return ""
    return ((prop.get("date") or {}).get("start") or "").strip()


def _select_propiedad(prop):
    """Extrae el nombre de una propiedad select de Notion."""
    if not isinstance(prop, dict):
        return ""
    return ((prop.get("select") or {}).get("name") or "").strip()


def sincronizar_foco_diario():
    """Inyecta el historial de 🎯 Foco & Intención Diaria en Inicio y Planificador."""
    frontend_paths = (BASE_DIR / "inicio.html", BASE_DIR / "planificador.html")
    if not any(path.exists() for path in frontend_paths):
        print("ℹ️ [FOCO DIARIO]: no se encontraron los frontends, se omite.")
        return
    if not DB_FOCO_DIARIO:
        print("ℹ️ [FOCO DIARIO]: NOTION_DB_FOCO_DIARIO no configurada, se omite sync.")
        return

    resultados, _ = _consultar_bd_salud(DB_FOCO_DIARIO, "FOCO DIARIO", paginar=True)
    historial = []
    for page in resultados:
        props = page.get("properties", {})
        intencion = _texto_propiedad(props.get("Intención"))
        if not intencion:
            continue
        fecha = _fecha_propiedad(props.get("Fecha"))
        fase = _select_propiedad(props.get("Fase ciclo"))
        dia_val = (props.get("Día ciclo") or {}).get("number")
        disponibilidad = _select_propiedad(props.get("Disponibilidad"))
        modo_focus = bool((props.get("Modo Focus") or {}).get("checkbox"))
        try:
            microtareas_2min = int((props.get("⚡ Microtareas 2 min") or {}).get("number") or 0)
        except (TypeError, ValueError):
            microtareas_2min = 0
        prioridades = []
        for idx in (1, 2, 3):
            texto = _texto_propiedad(props.get(f"Prioridad {idx}"))
            tag = _select_propiedad(props.get(f"Etiqueta {idx}"))
            hecha = bool((props.get(f"Hecha {idx}") or {}).get("checkbox"))
            prioridades.append({"texto": texto, "tag": tag, "hecha": hecha})
        historial.append({
            "id": page.get("id", ""),
            "fecha": fecha,
            "intencion": intencion,
            "fase_ciclo": fase,
            "dia_ciclo": dia_val,
            "disponibilidad": disponibilidad,
            "modo_focus": modo_focus,
            "microtareas_2min": microtareas_2min,
            "prioridades": prioridades,
        })

    historial.sort(key=lambda r: r.get("fecha") or "", reverse=True)
    json_hist = json.dumps(historial, ensure_ascii=False).replace("</", "<\\/")
    for frontend_path in frontend_paths:
        if not frontend_path.exists():
            print(f"ℹ️ [FOCO DIARIO]: {frontend_path.name} no encontrado, se omite.")
            continue
        with open(frontend_path, "r", encoding="utf-8") as frontend_file:
            html_content = frontend_file.read()
        html_content = re.sub(
            r"const\s+inicioFocoHistorial\s*=\s*\[.*?\]\s*;",
            lambda _m, jv=json_hist: f"const inicioFocoHistorial = {jv};",
            html_content,
            flags=re.DOTALL,
        )
        with open(frontend_path, "w", encoding="utf-8") as frontend_file:
            frontend_file.write(html_content)
        print(f"✅ Frontend {frontend_path.name} (Foco Diario: {len(historial)} registros) sincronizado.")


def _construir_propiedades_foco_diario(datos):
    intencion = (datos.get("intencion") or "").strip()
    fecha = (datos.get("fecha") or "").strip()
    if not intencion:
        print("❌ [FOCO DIARIO]: la intención del día es obligatoria.")
        sys.exit(1)
    if not fecha:
        fecha = datetime.now(ZONA_ARGENTINA).strftime("%Y-%m-%d")

    props = {
        "Intención": {"title": [{"text": {"content": intencion[:120]}}]},
        "Fecha": {"date": {"start": fecha}},
        "Modo Focus": {"checkbox": bool(datos.get("modo_focus"))},
    }
    fase = (datos.get("fase_ciclo") or "").strip()
    if fase:
        props["Fase ciclo"] = {"select": {"name": fase}}
    dia_ciclo = datos.get("dia_ciclo")
    if dia_ciclo is not None and str(dia_ciclo).strip() != "":
        try:
            props["Día ciclo"] = {"number": int(dia_ciclo)}
        except (TypeError, ValueError):
            pass
    disp = (datos.get("disponibilidad") or "").strip()
    if disp:
        props["Disponibilidad"] = {"select": {"name": disp}}
    if datos.get("microtareas_2min") is not None:
        try:
            props["⚡ Microtareas 2 min"] = {"number": max(0, int(datos["microtareas_2min"]))}
        except (TypeError, ValueError):
            pass

    prioridades = datos.get("prioridades") or []
    for idx in (1, 2, 3):
        p = prioridades[idx - 1] if idx - 1 < len(prioridades) and isinstance(prioridades[idx - 1], dict) else {}
        texto = (p.get("texto") or "").strip()
        tag = (p.get("tag") or "").strip()
        hecha_val = p.get("hecha") if "hecha" in p else p.get("hecho")
        hecha = bool(hecha_val) if texto else False
        props[f"Prioridad {idx}"] = {"rich_text": [{"text": {"content": texto}}] if texto else []}
        props[f"Etiqueta {idx}"] = {"select": {"name": tag}} if (texto and tag) else {"select": None}
        props[f"Hecha {idx}"] = {"checkbox": hecha}
    return fecha, intencion, props


def guardar_foco_diario(datos):
    if not DB_FOCO_DIARIO:
        print("❌ [GUARDAR FOCO DIARIO]: NOTION_DB_FOCO_DIARIO no configurada.")
        sys.exit(1)
    fecha, intencion, props = _construir_propiedades_foco_diario(datos)
    page_id = (datos.get("page_id") or "").strip()

    if not page_id:
        resultados, _ = _consultar_bd_salud(DB_FOCO_DIARIO, "FOCO DIARIO", paginar=True)
        for page in resultados:
            fecha_p = (((page.get("properties") or {}).get("Fecha") or {}).get("date") or {}).get("start")
            if fecha_p == fecha:
                page_id = page.get("id", "")
                break

    if page_id:
        _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR FOCO DIARIO")
        print(f"✅ [FOCO DIARIO]: '{intencion}' ({fecha}) actualizado ({page_id}).")
    else:
        res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", {"parent": {"database_id": DB_FOCO_DIARIO}, "properties": props}, "CREAR FOCO DIARIO")
        print(f"✅ [FOCO DIARIO]: '{intencion}' ({fecha}) creado ({res.get('id', '?')}).")


def _extraer_constante_json_html(html_path, nombre_const, default):
    if not html_path.exists():
        return default
    try:
        txt = html_path.read_text(encoding="utf-8")
    except OSError:
        return default
    m = re.search(rf"const\s+{re.escape(nombre_const)}\s*=\s*", txt)
    if not m:
        return default
    try:
        value, end = json.JSONDecoder().raw_decode(txt, m.end())
    except json.JSONDecodeError:
        return default
    if not txt[end:].lstrip().startswith(";"):
        return default
    return value


_TB_ORIGEN_RELACION = {
    "Diario": "📌 Recordatorio diario",
    "Varios": "📝 Recordatorio varios",
    "Agenda": "📅 Evento / Recordatorio único",
    "Meta": "🎯 Meta (Foco diario)",
}

_TB_ESTADOS_COMPLETADOS = {
    "hecha",
    "hecho",
    "completada",
    "completado",
    "asisti",
    "hecha por otra persona",
    "no necesaria",
    "⏭️ no necesaria",
    "no necesario",
}


def _es_uuid_notion(valor):
    v = (valor or "").strip().replace("-", "")
    return len(v) == 32 and all(c in "0123456789abcdefABCDEF" for c in v)


def _es_estado_completado_notion(estado):
    return (estado or "").strip().lower() in _TB_ESTADOS_COMPLETADOS


def _resolver_foco_page_id_por_fecha(fecha, cache_foco=None):
    fecha_clean = (fecha or "").strip()[:10]
    if not fecha_clean:
        return ""
    if cache_foco is not None and fecha_clean in cache_foco:
        return cache_foco[fecha_clean].get("id", "")
    if not DB_FOCO_DIARIO:
        return ""
    try:
        resultados, _ = _consultar_bd_salud(DB_FOCO_DIARIO, "FOCO DIARIO", paginar=True)
        for p in resultados:
            pr = p.get("properties", {})
            f_str = (((pr.get("Fecha") or {}).get("date") or {}).get("start") or "")[:10]
            if f_str == fecha_clean:
                return p.get("id", "")
    except Exception:
        pass
    return ""


def _extraer_target_id_time_block(origen, origen_id, fecha="", foco_page_id="", cache_foco=None):
    oid = (origen_id or "").strip()
    if origen in ("Diario", "Varios", "Agenda"):
        return (oid if _es_uuid_notion(oid) else ""), None
    if origen == "Meta":
        if oid.startswith("meta:"):
            partes = oid.split(":")
            if len(partes) >= 3:
                try:
                    meta_idx = int(partes[2]) + 1
                except ValueError:
                    meta_idx = None
                f_id = (foco_page_id or "").strip()
                if not _es_uuid_notion(f_id):
                    f_id = _resolver_foco_page_id_por_fecha(partes[1] or fecha, cache_foco=cache_foco)
                return (f_id if _es_uuid_notion(f_id) else ""), meta_idx
        if _es_uuid_notion(oid):
            return oid, None
    return "", None


def _consultar_pagina_notion_silencioso(page_id):
    if not NOTION_API_KEY or not _es_uuid_notion(page_id):
        return None
    try:
        r = requests.get(
            f"https://api.notion.com/v1/pages/{page_id}",
            headers={"Authorization": f"Bearer {NOTION_API_KEY}", "Notion-Version": "2022-06-28"},
            timeout=10,
        )
        if r.status_code == 200:
            return r.json()
    except Exception:
        pass
    return None


def sincronizar_time_blocks(timestamps=None, app_version=None):
    """Inyecta Time Blocks y la bandeja diaria en planificador.html."""
    planificador_path = BASE_DIR / "planificador.html"
    if not planificador_path.exists():
        print("ℹ️ [TIME BLOCKS]: planificador.html no encontrado, se omite.")
        return
    if timestamps is None:
        timestamps = calcular_timestamps_sincronizacion(datetime.now(timezone.utc))
    if app_version is None:
        app_version = obtener_version_actual()

    diarios_hoy = [
        t for t in _extraer_constante_json_html(BASE_DIR / "recordatorios-diarios.html", "tareasDiariasHoy", [])
        if "sin empezar" in (t.get("estado") or "").lower()
    ]
    tray_data = {
        "diariosHoy": diarios_hoy,
        "variosHoy": _extraer_constante_json_html(BASE_DIR / "recordatorios-varios.html", "recordatoriosVariosHoy", []),
        "variosSinFecha": _extraer_constante_json_html(BASE_DIR / "recordatorios-varios.html", "recordatoriosVariosSinFecha", []),
        "agendaHoy": _extraer_constante_json_html(BASE_DIR / "agenda-personal.html", "agendaEventosHoy", []),
        "agendaManana": _extraer_constante_json_html(BASE_DIR / "agenda-personal.html", "agendaEventosManana", []),
    }

    # Mapa rápido de estados conocidos desde Foco Diario (Metas)
    cache_foco = {}
    for item in _extraer_constante_json_html(planificador_path, "inicioFocoHistorial", []):
        if isinstance(item, dict) and item.get("fecha"):
            cache_foco[str(item["fecha"])[:10]] = item

    blocks = []
    if DB_TIME_BLOCKS:
        resultados, _ = _consultar_bd_salud(DB_TIME_BLOCKS, "TIME BLOCKS", paginar=True)
        cache_paginas = {}
        for p in resultados:
            pr = p.get("properties", {})
            origen = ((pr.get("Origen") or {}).get("select") or {}).get("name") or "Manual"
            origen_id = "".join(t.get("plain_text", "") for t in (pr.get("Origen ID") or {}).get("rich_text", []))
            fecha = ((pr.get("Fecha") or {}).get("date") or {}).get("start") or ""
            completado = bool((pr.get("Completado") or {}).get("checkbox"))
            estado_anterior = "".join(t.get("plain_text", "") for t in (pr.get("Estado anterior") or {}).get("rich_text", []))

            # Leer relación directa si existe (prioridad sobre Origen ID de texto)
            rel_prop = _TB_ORIGEN_RELACION.get(origen)
            rel_items = ((pr.get(rel_prop) or {}).get("relation") or []) if rel_prop else []
            rel_id = rel_items[0].get("id", "") if rel_items and isinstance(rel_items[0], dict) else ""

            estado_origen_actual = ""
            if origen in ("Diario", "Varios", "Agenda"):
                target_id = rel_id or (origen_id if _es_uuid_notion(origen_id) else "")
                if target_id:
                    if target_id not in cache_paginas:
                        cache_paginas[target_id] = _consultar_pagina_notion_silencioso(target_id)
                    pg = cache_paginas[target_id]
                    if pg:
                        st_prop = (pg.get("properties") or {}).get("Estado") or {}
                        st_data = st_prop.get("status") or st_prop.get("select") or {}
                        estado_origen_actual = st_data.get("name") or ""
                        if estado_origen_actual:
                            es_hecha_origen = _es_estado_completado_notion(estado_origen_actual)
                            if es_hecha_origen != completado:
                                completado = es_hecha_origen
                                try:
                                    _ejecutar_request_notion(
                                        "PATCH",
                                        f"https://api.notion.com/v1/pages/{p.get('id', '')}",
                                        {"properties": {"Completado": {"checkbox": completado}}},
                                        "SYNC INVERSA TIME BLOCK",
                                    )
                                except SystemExit:
                                    pass
            elif origen == "Meta" and origen_id.startswith("meta:"):
                partes = origen_id.split(":")
                f_meta = partes[1] if len(partes) > 1 else fecha[:10]
                try:
                    idx_meta = int(partes[2]) if len(partes) > 2 else -1
                except ValueError:
                    idx_meta = -1
                foco_dia = cache_foco.get(f_meta[:10])
                if foco_dia and 0 <= idx_meta < len(foco_dia.get("prioridades") or []):
                    hecha_meta = bool(foco_dia["prioridades"][idx_meta].get("hecha"))
                    estado_origen_actual = "Hecha" if hecha_meta else "Pendiente"
                    if hecha_meta != completado:
                        completado = hecha_meta
                        try:
                            _ejecutar_request_notion(
                                "PATCH",
                                f"https://api.notion.com/v1/pages/{p.get('id', '')}",
                                {"properties": {"Completado": {"checkbox": completado}}},
                                "SYNC INVERSA TIME BLOCK META",
                            )
                        except SystemExit:
                            pass

            blocks.append({
                "id": p.get("id", ""),
                "titulo": "".join(t.get("plain_text", "") for t in (pr.get("Título") or {}).get("title", [])) or "Bloque",
                "fecha": fecha,
                "inicio_min": (pr.get("Inicio min") or {}).get("number"),
                "fin_min": (pr.get("Fin min") or {}).get("number"),
                "origen": origen,
                "origen_id": origen_id,
                "completado": completado,
                "estado_anterior": estado_anterior,
                "estado_origen_actual": estado_origen_actual,
                "nota": "".join(t.get("plain_text", "") for t in (pr.get("Nota") or {}).get("rich_text", [])),
            })

    with open(planificador_path, "r", encoding="utf-8") as f_planificador:
        ini_content = f_planificador.read()

    ini_content = _inyectar_timestamps_y_version(ini_content, timestamps, app_version)
    json_blocks = json.dumps(blocks, ensure_ascii=False).replace("</", "<\\/")
    ini_content = re.sub(
        r"const\s+inicioTimeBlocks\s*=\s*\[.*?\]\s*;",
        lambda _m, jv=json_blocks: f"const inicioTimeBlocks = {jv};",
        ini_content,
        flags=re.DOTALL,
    )
    json_tray = json.dumps(tray_data, ensure_ascii=False).replace("</", "<\\/")
    ini_content = re.sub(
        r"const\s+inicioTrayData\s*=\s*\{.*?\}\s*;",
        lambda _m, jv=json_tray: f"const inicioTrayData = {jv};",
        ini_content,
        flags=re.DOTALL,
    )
    with open(planificador_path, "w", encoding="utf-8") as f_planificador:
        f_planificador.write(ini_content)
    print(f"✅ Frontend planificador.html (Time Blocks: {len(blocks)} bloques) sincronizado.")


def _construir_propiedades_time_block(datos):
    titulo = (datos.get("titulo") or "").strip()
    if not titulo:
        print("❌ [TIME BLOCK]: falta título.")
        sys.exit(1)
    fecha = (datos.get("fecha") or "").strip() or datetime.now(ZONA_ARGENTINA).strftime("%Y-%m-%d")
    origen = (datos.get("origen") or "").strip()
    origen_id = datos.get("origen_id")
    props = {
        "Título": {"title": [{"text": {"content": titulo[:160]}}]},
        "Fecha": {"date": {"start": fecha}},
        "Completado": {"checkbox": bool(datos.get("completado"))},
    }
    if datos.get("inicio_min") is not None:
        props["Inicio min"] = {"number": int(datos["inicio_min"])}
    if datos.get("fin_min") is not None:
        props["Fin min"] = {"number": int(datos["fin_min"])}
    if origen:
        props["Origen"] = {"select": {"name": origen}}
    if origen_id is not None:
        props["Origen ID"] = {"rich_text": [{"text": {"content": str(origen_id)}}] if origen_id else []}
    if datos.get("nota") is not None:
        props["Nota"] = {"rich_text": [{"text": {"content": str(datos["nota"])}}] if datos["nota"] else []}
    if datos.get("estado_anterior") is not None:
        est_ant = str(datos.get("estado_anterior") or "").strip()
        props["Estado anterior"] = {"rich_text": [{"text": {"content": est_ant[:80]}}] if est_ant else []}

    rel_prop = _TB_ORIGEN_RELACION.get(origen)
    if rel_prop and origen_id:
        target_id, _ = _extraer_target_id_time_block(
            origen,
            str(origen_id),
            fecha=fecha,
            foco_page_id=datos.get("foco_page_id") or "",
        )
        if target_id:
            props[rel_prop] = {"relation": [{"id": target_id}]}
    return props


def crear_time_block(datos):
    if not DB_TIME_BLOCKS:
        print("❌ [CREAR TIME BLOCK]: NOTION_DB_TIME_BLOCKS no configurada.")
        sys.exit(1)
    props = _construir_propiedades_time_block(datos)
    res = _ejecutar_request_notion("POST", "https://api.notion.com/v1/pages", {"parent": {"database_id": DB_TIME_BLOCKS}, "icon": {"type": "emoji", "emoji": "⏱️"}, "properties": props}, "CREAR TIME BLOCK")
    print(f"✅ [TIME BLOCK]: '{datos.get('titulo')}' creado ({res.get('id', '?')}).")


def _buscar_page_id_time_block(datos):
    if not DB_TIME_BLOCKS:
        return ""
    fecha = (datos.get("fecha") or "").strip()
    titulo = (datos.get("titulo") or "").strip()
    origen_id = str(datos.get("origen_id") or "").strip()
    resultados, _ = _consultar_bd_salud(DB_TIME_BLOCKS, "TIME BLOCKS", paginar=True)
    for p in resultados:
        pr = p.get("properties", {})
        p_fecha = ((pr.get("Fecha") or {}).get("date") or {}).get("start") or ""
        if fecha and p_fecha != fecha:
            continue
        p_oid = "".join(t.get("plain_text", "") for t in (pr.get("Origen ID") or {}).get("rich_text", [])).strip()
        p_tit = "".join(t.get("plain_text", "") for t in (pr.get("Título") or {}).get("title", [])).strip()
        if (origen_id and p_oid == origen_id) or (titulo and p_tit == titulo):
            return p.get("id") or ""
    return ""


def actualizar_time_block(datos):
    page_id = (datos.get("page_id") or "").strip()
    if not page_id or page_id.startswith("tb-loc-"):
        page_id = _buscar_page_id_time_block(datos)
    props = _construir_propiedades_time_block(datos)
    if not page_id:
        if not DB_TIME_BLOCKS:
            print("❌ [ACTUALIZAR TIME BLOCK]: falta page_id y NOTION_DB_TIME_BLOCKS.")
            sys.exit(1)
        res = _ejecutar_request_notion(
            "POST",
            "https://api.notion.com/v1/pages",
            {"parent": {"database_id": DB_TIME_BLOCKS}, "icon": {"type": "emoji", "emoji": "⏱️"}, "properties": props},
            "CREAR TIME BLOCK",
        )
        page_id = res.get("id", "")
        print(f"✅ [TIME BLOCK]: '{datos.get('titulo')}' creado al actualizar ({page_id}).")
    else:
        _ejecutar_request_notion("PATCH", f"https://api.notion.com/v1/pages/{page_id}", {"properties": props}, "ACTUALIZAR TIME BLOCK")
        print(f"✅ [TIME BLOCK]: '{datos.get('titulo')}' ({page_id}) actualizado.")

    if datos.get("sync_origen"):
        origen = (datos.get("origen") or "").strip()
        origen_id = str(datos.get("origen_id") or "").strip()
        fecha = (datos.get("fecha") or "").strip()
        completado = bool(datos.get("completado"))
        target_id, meta_num = _extraer_target_id_time_block(
            origen,
            origen_id,
            fecha=fecha,
            foco_page_id=datos.get("foco_page_id") or "",
        )
        if not target_id:
            print(f"❌ [SYNC ORIGEN TIME BLOCK]: no se encontró ID válido para origen '{origen}' ({origen_id}).")
            sys.exit(1)
        if origen in ("Diario", "Varios", "Agenda"):
            estado_obj = "Hecha" if completado else ((datos.get("estado_destino") or datos.get("estado_anterior") or "Sin empezar").strip() or "Sin empezar")
            _ejecutar_request_notion(
                "PATCH",
                f"https://api.notion.com/v1/pages/{target_id}",
                {"properties": {"Estado": {"status": {"name": estado_obj}}}},
                f"SYNC ORIGEN {origen.upper()}",
            )
            print(f"✅ [SYNC ORIGEN TIME BLOCK]: '{origen}' ({target_id}) → '{estado_obj}'.")
        elif origen == "Meta" and meta_num in (1, 2, 3):
            _ejecutar_request_notion(
                "PATCH",
                f"https://api.notion.com/v1/pages/{target_id}",
                {"properties": {f"Hecha {meta_num}": {"checkbox": completado}}},
                "SYNC ORIGEN META",
            )
            print(f"✅ [SYNC ORIGEN TIME BLOCK]: Meta 'Hecha {meta_num}' ({target_id}) → {completado}.")


def completar_microtarea_2min(datos):
    """Marca como Hecha una card resuelta en ≤2 min e incrementa ⚡ Microtareas 2 min en Foco Diario."""
    origen = (datos.get("origen") or "").strip()
    origen_id = str(datos.get("origen_id") or "").strip()
    fecha = (datos.get("fecha") or "").strip() or datetime.now(ZONA_ARGENTINA).strftime("%Y-%m-%d")
    foco_page_id = (datos.get("foco_page_id") or "").strip()

    target_id, meta_num = _extraer_target_id_time_block(
        origen,
        origen_id,
        fecha=fecha,
        foco_page_id=foco_page_id,
    )
    if not target_id:
        print(f"❌ [MICROTAREA 2 MIN]: no se encontró ID válido para '{origen}' ({origen_id}).")
        sys.exit(1)

    pagina_origen = _consultar_pagina_notion_silencioso(target_id)
    ya_completada = False
    if not pagina_origen:
        print(f"❌ [MICROTAREA 2 MIN]: no se pudo verificar el estado actual de '{origen}' ({target_id}).")
        sys.exit(1)
    props_origen = pagina_origen.get("properties") or {}
    if origen in ("Diario", "Varios", "Agenda"):
        estado_origen = ((props_origen.get("Estado") or {}).get("status") or {}).get("name") or ""
        ya_completada = "hech" in str(estado_origen).lower()
    elif origen == "Meta" and meta_num in (1, 2, 3):
        ya_completada = bool((props_origen.get(f"Hecha {meta_num}") or {}).get("checkbox"))

    if origen in ("Diario", "Varios", "Agenda") and not ya_completada:
        _ejecutar_request_notion(
            "PATCH",
            f"https://api.notion.com/v1/pages/{target_id}",
            {"properties": {"Estado": {"status": {"name": "Hecha"}}}},
            f"MICROTAREA 2MIN {origen.upper()}",
        )
        print(f"✅ [MICROTAREA 2 MIN]: '{origen}' ({target_id}) → 'Hecha'.")
    elif origen == "Meta" and meta_num in (1, 2, 3) and not ya_completada:
        _ejecutar_request_notion(
            "PATCH",
            f"https://api.notion.com/v1/pages/{target_id}",
            {"properties": {f"Hecha {meta_num}": {"checkbox": True}}},
            "MICROTAREA 2MIN META",
        )
        print(f"✅ [MICROTAREA 2 MIN]: Meta 'Hecha {meta_num}' ({target_id}) → True.")
    elif ya_completada:
        print(f"ℹ️ [MICROTAREA 2 MIN]: '{origen}' ({target_id}) ya estaba completada.")

    if DB_FOCO_DIARIO:
        f_id = foco_page_id if _es_uuid_notion(foco_page_id) else ""
        actual = 0
        if not f_id:
            resultados, _ = _consultar_bd_salud(DB_FOCO_DIARIO, "FOCO DIARIO", paginar=True)
            for page in resultados:
                pr = page.get("properties") or {}
                f_p = ((pr.get("Fecha") or {}).get("date") or {}).get("start")
                if (f_p or "")[:10] == fecha[:10]:
                    f_id = page.get("id", "")
                    actual = int((pr.get("⚡ Microtareas 2 min") or {}).get("number") or 0)
                    break
        else:
            pg = _consultar_pagina_notion_silencioso(f_id)
            if pg:
                actual = int(((pg.get("properties") or {}).get("⚡ Microtareas 2 min") or {}).get("number") or 0)

        incremento = 0 if ya_completada else 1
        nuevo_total = max(actual + incremento, int(datos.get("microtareas_2min") or 0))
        if f_id:
            _ejecutar_request_notion(
                "PATCH",
                f"https://api.notion.com/v1/pages/{f_id}",
                {"properties": {"⚡ Microtareas 2 min": {"number": nuevo_total}}},
                "CONTADOR 2MIN FOCO",
            )
            print(f"✅ [MICROTAREA 2 MIN]: contador del día ({fecha}) → {nuevo_total}.")
        else:
            _ejecutar_request_notion(
                "POST",
                "https://api.notion.com/v1/pages",
                {
                    "parent": {"database_id": DB_FOCO_DIARIO},
                    "properties": {
                        "Intención": {"title": [{"text": {"content": "Microtareas 2 min"}}]},
                        "Fecha": {"date": {"start": fecha}},
                        "⚡ Microtareas 2 min": {"number": nuevo_total},
                    },
                },
                "CREAR FOCO 2MIN",
            )
            print(f"✅ [MICROTAREA 2 MIN]: registro de foco creado ({fecha}) con contador {nuevo_total}.")


def sincronizar_agenda_personal(timestamps, app_version):
    """Inyecta los eventos (Ayer/Hoy/Mañana) de Agenda Personal en
    agenda-personal.html (SRS-FR-M5-504). No fatal: si el archivo no existe
    todavía en este entorno, se loguea y se continúa."""
    html_path = BASE_DIR / "agenda-personal.html"
    if not html_path.exists():
        print("ℹ️ [AGENDA PERSONAL]: agenda-personal.html no encontrado, se omite.")
        return

    eventos_ayer, eventos_hoy, eventos_manana = extraer_eventos_clasificados()

    with open(html_path, "r", encoding="utf-8") as file:
        html_content = file.read()

    html_content = _inyectar_timestamps_y_version(html_content, timestamps, app_version)

    for nombre_const, items in (
        ("agendaEventosAyer", eventos_ayer),
        ("agendaEventosHoy", eventos_hoy),
        ("agendaEventosManana", eventos_manana),
    ):
        json_items = json.dumps(items, ensure_ascii=False).replace("</", "<\\/")
        html_content = re.sub(
            rf"const\s+{nombre_const}\s*=\s*\[.*?\]\s*;",
            f"const {nombre_const} = {json_items};",
            html_content,
            flags=re.DOTALL,
        )

    with open(html_path, "w", encoding="utf-8") as file:
        file.write(html_content)

    print("✅ Frontend agenda-personal.html sincronizado y actualizado con éxito.")


if __name__ == "__main__":
    # El workflow crear_evento_agenda.yml (legacy) y notion_write.yml
    # (repository_dispatch) inyectan el payload acá; el cron horario normal
    # (notion_sync.yml) nunca define estas variables.
    payload_accion_notion = os.getenv("ACCION_NOTION_PAYLOAD")
    payload_crear_evento = os.getenv("CREAR_EVENTO_PAYLOAD")

    if payload_accion_notion:
        validar_credenciales()
        try:
            ejecutar_accion_notion(json.loads(payload_accion_notion))
        except json.JSONDecodeError as e:
            print(f"❌ [ACCION NOTION]: ACCION_NOTION_PAYLOAD no es JSON válido ({e}).")
            sys.exit(1)
    elif payload_crear_evento:
        validar_credenciales()
        try:
            crear_evento_agenda(json.loads(payload_crear_evento))
        except json.JSONDecodeError as e:
            print(f"❌ [CREAR EVENTO]: CREAR_EVENTO_PAYLOAD no es JSON válido ({e}).")
            sys.exit(1)

    auditar_consistencia_tripartita()