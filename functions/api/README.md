# Esqueleto para `/api/meta` (Cloudflare Pages Functions)

Esta carpeta está reservada para el futuro endpoint opcional de enriquecimiento de metadatos (`/api/meta`).
Todavía **no** hay ningún handler activo ni claves configuradas.

## Contrato previsto (según `GEMINI.md`)

- **Entrada:** `POST /api/meta` con una lista deduplicada de pares `{ name, year }` (máximo 500 ítems).
- **Privacidad:** nunca debe recibir `diary.csv`, fechas de visionado, notas ni datos personales.
- **Validación:** validar estrictamente el esquema del JSON antes de consultar proveedores externos.
- **Secretos:** leer `TMDB_API_KEY` exclusivamente desde secretos de entorno de Cloudflare (`env.TMDB_API_KEY`), nunca en código fuente ni en `public/`.
- **Protección:** aplicar caché (p. ej. KV/Cache API) y *rate limiting*.

## Configuración futura de secretos (local / producción)

- **Local:** archivo `.dev.vars` en la raíz (ignorado por `.gitignore`) con `TMDB_API_KEY=...`.
- **Producción:** `wrangler pages secret put TMDB_API_KEY` o desde el panel de Cloudflare Pages → Settings → Environment variables (Encrypted).

Cuando se implemente el backend, el handler se creará aquí como `functions/api/meta.js`.
