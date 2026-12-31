# Reglas de Arquitectura y Seguridad

1. **Privacidad primero:** el archivo `diary.csv` de Letterboxd se lee y procesa 100% en el navegador (Papa Parse). Nunca se sube al servidor ni se guarda en logs.
2. **Seguridad en frontend:** prohibido usar `innerHTML` con datos del CSV. Todo título o texto se renderiza escapado como texto plano.
3. **Enriquecimiento opcional (`/api/meta`):** si añadimos backend (Cloudflare Worker), solo recibirá listas deduplicadas de pares `{name, year}` (máx. 500 ítems), validará el esquema y usará `TMDB_API_KEY` únicamente desde secretos de entorno con caché y rate limiting.
4. **Desarrollo incremental:** trabaja por hitos pequeños y muéstrame el plan antes de escribir código.
5. **Estilo visual:** tema oscuro editorial inspirado en Letterboxd:
   - Fondo: `#0D1014`
   - Tarjetas: `#151A21`
   - Verde acento: `#00E054`
   - Azul: `#40BCF4`
   - Naranja: `#FF8000`
