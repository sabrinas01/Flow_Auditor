# Cloudflare Worker API — AsistenteSabry

Backend gratuito en **Cloudflare Workers + KV** para lectura/escritura en tiempo real contra Notion, autenticación con **Google Sign-In**, **PIN de 6 dígitos recuperable** y **registro de dispositivos**, manteniendo el frontend en GitHub Pages (`develop` en `/dev/` y `production` en raíz).

---

## 1. Crear cuenta y preparar Wrangler (100% gratis)

1. Creá una cuenta gratuita en [dash.cloudflare.com](https://dash.cloudflare.com) (no pide tarjeta para Workers/KV).
2. En tu PC, dentro de esta carpeta:
   ```bash
   cd cloudflare-worker
   npm install
   npx wrangler login
   ```

## 2. Crear los KV Namespaces (entornos separados)

```bash
npx wrangler kv namespace create ASISTENTE_KV --env develop
npx wrangler kv namespace create ASISTENTE_KV --env production
```
Copiá los `id` que devuelve cada comando y pegalos en `wrangler.toml` en lugar de `REPLACE_WITH_DEV_KV_NAMESPACE_ID` y `REPLACE_WITH_PROD_KV_NAMESPACE_ID`.

## 3. Configurar Google OAuth Client ID (gratis)

1. Entrá a [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services → Credentials → Create Credentials → OAuth client ID** (tipo *Web application*).
2. En **Authorized JavaScript origins**, agregá:
   - `https://sabrinas01.github.io`
   - `http://localhost:8080` (opcional para pruebas locales)
3. Copiá el **Client ID** (`...apps.googleusercontent.com`).

## 4. Cargar Secrets en cada entorno

Ejecutá para `--env develop` y luego para `--env production`:

```bash
npx wrangler secret put ALLOWED_EMAIL --env develop
npx wrangler secret put GOOGLE_CLIENT_ID --env develop
npx wrangler secret put SESSION_SECRET --env develop
npx wrangler secret put NOTION_API_KEY --env develop
```
Y los IDs de las bases de Notion que uses (`NOTION_DB_RECORDATORIOS_DIARIOS`, `NOTION_DB_RECORDATORIOS_VARIOS`, `NOTION_DB_EVENTOS`, `NOTION_DB_INGRESOS`, `NOTION_DB_EGRESOS`, `NOTION_DB_CUOTASPENDIENTES`, `NOTION_DB_SESIONES`, `NOTION_DB_CICLO`, `NOTION_DB_SALUD_PENDIENTES`, `NOTION_DB_LIBROS`, `NOTION_DB_SERIES`, `NOTION_DB_PELICULAS`, `NOTION_DB_GESTION_EMOCIONAL`, `NOTION_DB_EMOCIONES`, `NOTION_DB_RELACIONES`, `NOTION_DB_FRASES`, `NOTION_DB_DESARROLLO_PERSONAL`, `NOTION_DB_HABITOS`, `NOTION_DB_FORMACIONES`, `NOTION_DB_SALUD_ENERGIA`, `NOTION_DB_FOCO_DIARIO`, `NOTION_DB_TIME_BLOCKS`).

## 5. Desplegar

```bash
npm run deploy:dev
npm run deploy:prod
```

Luego actualizá `apiBase` y `googleClientId` en `../src/utils/realtime_config.js` (o cargalos directo desde la pantalla de Login en *"Configurar URL de Worker / Google Client ID"*).
