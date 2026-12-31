# Letterboxd Recap

Aplicación web para analizar un `diary.csv` de Letterboxd en el navegador sin subir datos personales al servidor.

## Estructura
- `public/`: frontend estático (`index.html`, `styles.css`, `app.js`, `_headers`).
- `src/` o `functions/api/`: espacio reservado para endpoints futuros (por ejemplo, enriquecimiento con TMDB mediante secretos).
- `GEMINI.md`: reglas de arquitectura, privacidad y seguridad para el agente.

## Desarrollo local
Sirve la carpeta `public/` con un servidor local (por ejemplo `python3 -m http.server 8000 --directory public`) y abre `http://localhost:8000`.

## Despliegue
Conectado a GitHub y desplegado en Cloudflare (directorio de salida `public/`).
