# Letterboxd Recap

Aplicación web para analizar un `diary.csv` de Letterboxd **100% en el navegador** sin subir datos personales al servidor.

## Estructura
- `public/`: frontend estático (`index.html`, `styles.css`, `app.js`, `_headers`).
- `functions/api/meta.js`: endpoint opcional `POST /api/meta` (Cloudflare Pages Functions) para enriquecimiento con TMDB.
- `GEMINI.md`: reglas de arquitectura, privacidad y seguridad.

## Privacidad y seguridad
- El archivo `diary.csv` se lee y analiza exclusivamente en memoria con Papa Parse; nunca se sube al servidor ni se guarda en logs.
- No se usa `innerHTML` con datos del CSV: todos los títulos, géneros y textos se renderizan como texto plano (`textContent`).
- `/api/meta` es opcional, solo acepta arrays de pares únicos `{ name, year }` (máximo 500 ítems) y rechaza campos extra o duplicados con `400`.
- `TMDB_API_KEY` solo se lee desde secretos de entorno del servidor (`env.TMDB_API_KEY`), nunca en `public/` ni en Git.

## Desarrollo local (solo MVP, sin TMDB)
Sirve la carpeta `public/` con un servidor local:

```bash
python3 -m http.server 8000 --directory public
```

Abre `http://localhost:8000`. Si pulsas **«Enriquecer con TMDB»** sin backend activo, la app degrada con elegancia y mantiene todo el resumen local funcionando.

## Configurar `TMDB_API_KEY` en local (con Cloudflare Wrangler)
1. Crea un archivo `.dev.vars` en la raíz del proyecto (ignorado por `.gitignore`):
   ```ini
   TMDB_API_KEY=tu_api_key_v3_de_tmdb
   ```
2. Comprueba que Git no lo incluye antes de subir cambios:
   ```bash
   git status
   git check-ignore -v .dev.vars
   ```
3. Levanta el frontend junto con `functions/api/meta.js`:
   ```bash
   npx wrangler pages dev public
   ```

## Despliegue y `TMDB_API_KEY` en Cloudflare Pages
Conectado a GitHub y desplegado en Cloudflare Pages (directorio de salida `public/`, sin comando de build).

Para habilitar el enriquecimiento opcional con TMDB en producción:
- Con Wrangler:
  ```bash
  npx wrangler pages secret put TMDB_API_KEY
  ```
- O desde el panel: **Cloudflare Pages → tu proyecto → Settings → Environment variables → Add variable** (marca **Encrypt**).

## Caché y rate limiting de `/api/meta`
- **Caché:** usa el binding KV opcional `TMDB_CACHE` si lo configuras en Cloudflare Pages. Si no existe, usa caché en memoria por *isolate* (`24 h` aciertos, `6 h` no encontradas, tope de `2000` entradas).
- **Rate limiting:** límite básico en memoria por *isolate* (`20` solicitudes por minuto por IP/origen) con respuesta `429` y `Retry-After`. Para un límite global estricto en producción puedes añadir una regla de *Rate Limiting* en Cloudflare WAF.
- **Límite de subpeticiones:** acepta hasta `500` ítems únicos por petición, haciendo un máximo de `20` búsquedas en vivo no cacheadas por llamada (y el frontend envía lotes de `15`) para mantenerse dentro del límite de 50 subpeticiones del plan gratuito.
