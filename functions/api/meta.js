const MAX_ITEMS = 500;
const MAX_NAME_LENGTH = 200;
const MAX_BODY_BYTES = 64 * 1024;
const MAX_LIVE_LOOKUPS_PER_REQUEST = 20;

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 20;
const RATE_MAX_KEYS = 1000;

const CACHE_TTL_HIT_MS = 24 * 60 * 60 * 1000;
const CACHE_TTL_MISS_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 2000;

const POSTER_PATH_RE = /^\/[a-zA-Z0-9._-]+\.(jpg|jpeg|png|webp)$/;
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const textEncoder = new TextEncoder();

const rateStore = new Map();
const memoryCache = new Map();

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
      ...extraHeaders
    }
  });
}

function getClientKey(request) {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("Origin") ||
    "local"
  );
}

function checkRateLimit(clientKey) {
  const now = Date.now();
  if (rateStore.size >= RATE_MAX_KEYS) {
    for (const [key, entry] of rateStore) {
      if (entry.resetAt <= now) rateStore.delete(key);
    }
  }

  const current = rateStore.get(clientKey);
  if (!current || current.resetAt <= now) {
    rateStore.set(clientKey, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return { allowed: true, retryAfter: 0 };
  }

  if (current.count >= RATE_MAX_REQUESTS) {
    const retryAfter = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    return { allowed: false, retryAfter };
  }

  current.count += 1;
  return { allowed: true, retryAfter: 0 };
}

function makeCacheKey(name, year) {
  return `${name.toLowerCase()}|${year ?? ""}`;
}

function setMemoryCache(key, value, ttlMs) {
  if (memoryCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey !== undefined) memoryCache.delete(oldestKey);
  }
  memoryCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

async function readCache(env, key) {
  const now = Date.now();
  const mem = memoryCache.get(key);
  if (mem) {
    if (mem.expiresAt > now) return mem.value;
    memoryCache.delete(key);
  }

  if (env && env.TMDB_CACHE && typeof env.TMDB_CACHE.get === "function") {
    try {
      const stored = await env.TMDB_CACHE.get(`meta:${key}`, "json");
      if (stored && typeof stored === "object") {
        setMemoryCache(key, stored, stored.found ? CACHE_TTL_HIT_MS : CACHE_TTL_MISS_MS);
        return stored;
      }
    } catch {
      // Si KV falla, continuamos sin interrumpir la petición.
    }
  }

  return null;
}

async function writeCache(env, key, value, waitUntil) {
  const ttlMs = value.found ? CACHE_TTL_HIT_MS : CACHE_TTL_MISS_MS;
  setMemoryCache(key, value, ttlMs);

  if (env && env.TMDB_CACHE && typeof env.TMDB_CACHE.put === "function") {
    const promise = env.TMDB_CACHE.put(`meta:${key}`, JSON.stringify(value), {
      expirationTtl: Math.floor(ttlMs / 1000)
    }).catch(() => {});
    if (typeof waitUntil === "function") {
      waitUntil(promise);
    }
  }
}

function validatePayload(data) {
  if (!Array.isArray(data)) {
    return { error: "El cuerpo debe ser un array JSON de pares { name, year }." };
  }
  if (data.length === 0 || data.length > MAX_ITEMS) {
    return { error: `El array debe contener entre 1 y ${MAX_ITEMS} elementos.` };
  }

  const items = [];
  const seen = new Set();

  for (let i = 0; i < data.length; i += 1) {
    const raw = data[i];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return { error: `El elemento ${i} debe ser un objeto { name, year }.` };
    }

    const keys = Object.keys(raw);
    if (
      keys.length !== 2 ||
      !Object.prototype.hasOwnProperty.call(raw, "name") ||
      !Object.prototype.hasOwnProperty.call(raw, "year")
    ) {
      return { error: `El elemento ${i} solo puede contener las claves "name" y "year".` };
    }

    if (typeof raw.name !== "string") {
      return { error: `El campo "name" del elemento ${i} debe ser texto.` };
    }
    const name = raw.name.trim();
    if (!name || name.length > MAX_NAME_LENGTH || CONTROL_CHARS_RE.test(name)) {
      return { error: `El campo "name" del elemento ${i} no es válido.` };
    }

    let year = null;
    if (raw.year !== null) {
      if (
        typeof raw.year !== "number" ||
        !Number.isInteger(raw.year) ||
        raw.year < 1880 ||
        raw.year > 2100
      ) {
        return { error: `El campo "year" del elemento ${i} debe ser un entero entre 1880 y 2100 o null.` };
      }
      year = raw.year;
    }

    const key = makeCacheKey(name, year);
    if (seen.has(key)) {
      return { error: `Se detectó un par duplicado en el índice ${i}. Envía solo pares únicos.` };
    }
    seen.add(key);
    items.push({ key, name, year });
  }

  return { items };
}

function sanitizePosterPath(path) {
  return typeof path === "string" && POSTER_PATH_RE.test(path) ? path : null;
}

function emptyMeta(item, found = false, posterPath = null) {
  return {
    key: item.key,
    name: item.name,
    year: item.year,
    found,
    runtime: null,
    genres: [],
    posterPath
  };
}

async function fetchTmdbMetadata(item, apiKey) {
  const searchUrl = new URL("https://api.themoviedb.org/3/search/movie");
  searchUrl.searchParams.set("api_key", apiKey);
  searchUrl.searchParams.set("query", item.name);
  searchUrl.searchParams.set("language", "es-ES");
  searchUrl.searchParams.set("include_adult", "false");
  if (item.year !== null) {
    searchUrl.searchParams.set("year", String(item.year));
  }

  const searchRes = await fetch(searchUrl.toString());
  if (searchRes.status === 429) {
    const error = new Error("TMDB_RATE_LIMIT");
    error.code = "TMDB_RATE_LIMIT";
    throw error;
  }
  if (!searchRes.ok) {
    return emptyMeta(item, false);
  }

  const searchData = await searchRes.json();
  const first = Array.isArray(searchData.results) ? searchData.results[0] : null;
  if (!first || !Number.isInteger(first.id)) {
    return emptyMeta(item, false);
  }

  const detailUrl = new URL(`https://api.themoviedb.org/3/movie/${first.id}`);
  detailUrl.searchParams.set("api_key", apiKey);
  detailUrl.searchParams.set("language", "es-ES");

  const detailRes = await fetch(detailUrl.toString());
  if (detailRes.status === 429) {
    const error = new Error("TMDB_RATE_LIMIT");
    error.code = "TMDB_RATE_LIMIT";
    throw error;
  }

  if (!detailRes.ok) {
    return emptyMeta(item, true, sanitizePosterPath(first.poster_path));
  }

  const detail = await detailRes.json();
  const runtime =
    typeof detail.runtime === "number" &&
    Number.isInteger(detail.runtime) &&
    detail.runtime > 0 &&
    detail.runtime < 1200
      ? detail.runtime
      : null;
  const genres = Array.isArray(detail.genres)
    ? detail.genres
        .map((g) => (g && typeof g.name === "string" ? g.name.trim() : ""))
        .filter((name) => name.length > 0 && name.length <= 40)
        .slice(0, 4)
    : [];

  return {
    key: item.key,
    name: item.name,
    year: item.year,
    found: true,
    runtime,
    genres,
    posterPath: sanitizePosterPath(detail.poster_path || first.poster_path)
  };
}

export async function onRequest(context) {
  const { request, env, waitUntil } = context;

  if (request.method !== "POST") {
    return jsonResponse(
      { error: "Método no permitido. Usa POST." },
      405,
      { Allow: "POST" }
    );
  }

  const limit = checkRateLimit(getClientKey(request));
  if (!limit.allowed) {
    return jsonResponse(
      { error: "Demasiadas solicitudes. Inténtalo de nuevo en unos segundos." },
      429,
      { "Retry-After": String(limit.retryAfter) }
    );
  }

  const apiKey = env && typeof env.TMDB_API_KEY === "string" ? env.TMDB_API_KEY.trim() : "";
  if (!apiKey) {
    return jsonResponse(
      { error: "Enriquecimiento con TMDB no configurado en el servidor." },
      503
    );
  }

  const contentType = request.headers.get("Content-Type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return jsonResponse({ error: "Se esperaba Content-Type: application/json." }, 400);
  }

  let rawText;
  try {
    rawText = await request.text();
  } catch {
    return jsonResponse({ error: "No se pudo leer el cuerpo de la solicitud." }, 400);
  }

  if (textEncoder.encode(rawText).byteLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: "El payload excede el tamaño máximo permitido." }, 400);
  }

  let parsedJson;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    return jsonResponse({ error: "JSON inválido." }, 400);
  }

  const validation = validatePayload(parsedJson);
  if (validation.error) {
    return jsonResponse({ error: validation.error }, 400);
  }

  const results = [];
  let liveLookups = 0;
  let pending = 0;

  for (const item of validation.items) {
    const cached = await readCache(env, item.key);
    if (cached) {
      results.push(cached);
      continue;
    }

    if (liveLookups >= MAX_LIVE_LOOKUPS_PER_REQUEST) {
      pending += 1;
      continue;
    }

    liveLookups += 1;
    try {
      const meta = await fetchTmdbMetadata(item, apiKey);
      await writeCache(env, item.key, meta, waitUntil);
      results.push(meta);
    } catch (err) {
      if (err && err.code === "TMDB_RATE_LIMIT") {
        return jsonResponse(
          {
            error: "TMDB limitó temporalmente las consultas. Inténtalo más tarde.",
            results,
            pending: validation.items.length - results.length
          },
          429,
          { "Retry-After": "10" }
        );
      }
      results.push(emptyMeta(item, false));
    }
  }

  return jsonResponse(
    { results, pending },
    200,
    { "Cache-Control": "private, max-age=3600" }
  );
}
