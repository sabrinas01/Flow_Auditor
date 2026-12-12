// Service Worker de AsistenteSabry — habilita instalación como PWA y un caché mínimo de
// "app shell" para que el dashboard siga siendo usable (con el último dato
// sincronizado) si el celular pierde conexión. Ver Documentacion/SRS.md
// SRS-FR-M3-311 para el detalle de la estrategia de caché.
const CACHE_NAME = "asistentesabry-shell-v34";

const APP_SHELL = [
    "./",
    "./inicio.html",
    "./planificador.html",
    "./recordatorios-diarios.html",
    "./recordatorios-varios.html",
    "./agenda-personal.html",
    "./finanzas.html",
    "./salud.html",
    "./ocio.html",
    "./gestion-emocional.html",
    "./relaciones-y-limites.html",
    "./desarrollo-personal.html",
    "./habitos-y-disciplina.html",
    "./accesos-directos.html",
    "./src/utils/somatic_shell.js",
    "./styles.css",
    "./manifest.json",
    "./grafica/logo 1-1 NF.png",
    "./grafica/icons/icon-192.png",
    "./grafica/icons/icon-512.png",
    "./grafica/icons/icon-maskable-512.png",
    "./grafica/icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
    );
    self.skipWaiting();
});

self.addEventListener("activate", (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
        )
    );
    self.clients.claim();
});

self.addEventListener("fetch", (event) => {
    const { request } = event;

    // Solo se intercepta same-origin GET; peticiones cross-origin (Google Fonts,
    // Notion API si alguna vez se llamara desde el cliente) siguen su curso normal.
    if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) {
        return;
    }

    // Documentos HTML y lógica JS (src/utils): network-first para que el HTML
    // nunca quede desfasado respecto a las funciones de src/utils/*.js.
    const urlPath = new URL(request.url).pathname;
    if (request.mode === "navigate" || request.destination === "document" || request.destination === "script" || urlPath.includes("/src/utils/")) {
        event.respondWith(
            fetch(request)
                .then((response) => {
                    const copy = response.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
                    return response;
                })
                .catch(() => caches.match(request).then((cached) => cached || (request.mode === "navigate" ? caches.match("./inicio.html") : undefined)))
        );
        return;
    }

    // Assets estáticos (CSS/imágenes/manifest): cache-first con actualización en segundo plano.
    event.respondWith(
        caches.match(request).then((cached) => {
            const fetchPromise = fetch(request)
                .then((response) => {
                    const copy = response.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
                    return response;
                })
                .catch(() => cached);
            return cached || fetchPromise;
        })
    );
});
