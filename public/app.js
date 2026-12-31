(() => {
  "use strict";

  const DAY_MS = 86_400_000;

  const COLORS = {
    bg: "#0D1014",
    surface: "#151A21",
    grid: "rgba(143, 160, 178, 0.12)",
    text: "#EEF2F6",
    muted: "#8FA0B2",
    green: "#00E054",
    greenSoft: "rgba(0, 224, 84, 0.32)",
    blue: "#40BCF4",
    blueSoft: "rgba(64, 188, 244, 0.35)",
    orange: "#FF8000",
    orangeSoft: "rgba(255, 128, 0, 0.35)"
  };

  const MONTHS_FULL = [
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
  ];
  const MONTHS_SHORT = [
    "Ene", "Feb", "Mar", "Abr", "May", "Jun",
    "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"
  ];
  const WEEKDAYS_SHORT = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
  const RATING_BINS = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0];
  const TMDB_BATCH_SIZE = 15;
  const TMDB_MAX_ITEMS = 500;

  const state = {
    entries: [],
    years: [],
    selectedYear: null,
    sourceLabel: "",
    isSample: false,
    charts: {},
    tmdbCache: new Map(),
    tmdbLoading: false
  };

  const el = {};

  function cacheElements() {
    el.uploadSection = document.getElementById("upload-section");
    el.dropZone = document.getElementById("drop-zone");
    el.fileInput = document.getElementById("file-input");
    el.browseBtn = document.getElementById("browse-btn");
    el.sampleBtn = document.getElementById("sample-btn");
    el.sampleCtaBtn = document.getElementById("sample-cta-btn");
    el.changeFileBtn = document.getElementById("change-file-btn");
    el.yearControl = document.getElementById("year-control");
    el.yearSelect = document.getElementById("year-select");
    el.tmdbBtn = document.getElementById("tmdb-btn");
    el.statusBanner = document.getElementById("status-banner");
    el.dashboard = document.getElementById("dashboard");

    el.datasetBadge = document.getElementById("dataset-badge");
    el.recapHeading = document.getElementById("recap-heading");
    el.recapMeta = document.getElementById("recap-meta");
    el.heroBestMonth = document.getElementById("hero-best-month");
    el.heroBestMonthSub = document.getElementById("hero-best-month-sub");

    el.kpiTotal = document.getElementById("kpi-total");
    el.kpiTotalSub = document.getElementById("kpi-total-sub");
    el.kpiAvg = document.getElementById("kpi-avg");
    el.kpiAvgSub = document.getElementById("kpi-avg-sub");
    el.kpiRewatches = document.getElementById("kpi-rewatches");
    el.kpiRewatchesSub = document.getElementById("kpi-rewatches-sub");
    el.kpiActiveDays = document.getElementById("kpi-active-days");
    el.kpiActiveDaysSub = document.getElementById("kpi-active-days-sub");
    el.kpiStreak = document.getElementById("kpi-streak");
    el.kpiStreakSub = document.getElementById("kpi-streak-sub");
    el.kpiPeakDay = document.getElementById("kpi-peak-day");
    el.kpiPeakDaySub = document.getElementById("kpi-peak-day-sub");

    el.ratingsSubtitle = document.getElementById("ratings-subtitle");
    el.decadesSubtitle = document.getElementById("decades-subtitle");
    el.tmdbSection = document.getElementById("tmdb-section");
    el.tmdbSummarySub = document.getElementById("tmdb-summary-sub");
    el.tmdbRuntime = document.getElementById("tmdb-runtime");
    el.tmdbRuntimeSub = document.getElementById("tmdb-runtime-sub");
    el.tmdbGenreList = document.getElementById("tmdb-genre-list");
    el.monthlyTableBody = document.getElementById("monthly-table-body");

    el.chartMonthly = document.getElementById("chart-monthly");
    el.chartRatings = document.getElementById("chart-ratings");
    el.chartDecades = document.getElementById("chart-decades");
    el.chartWeekdays = document.getElementById("chart-weekdays");
  }

  function showStatus(message, type = "error") {
    el.statusBanner.textContent = message;
    el.statusBanner.classList.toggle("is-info", type === "info");
    el.statusBanner.hidden = false;
  }

  function hideStatus() {
    el.statusBanner.textContent = "";
    el.statusBanner.hidden = true;
  }

  function isLeapYear(year) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  }

  /**
   * Parsea YYYY-MM-DD en UTC puro para evitar desfasajes por zona horaria o DST.
   */
  function parseIsoDate(raw) {
    if (typeof raw !== "string") return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;

    const ts = Date.UTC(year, month - 1, day);
    const check = new Date(ts);
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return null;
    }

    return {
      iso: match[0],
      year,
      monthIndex: month - 1,
      day,
      ts,
      weekdayIndex: (check.getUTCDay() + 6) % 7 // 0 = Lunes, 6 = Domingo
    };
  }

  function formatShortDate(iso) {
    const parsed = parseIsoDate(iso);
    if (!parsed) return iso;
    return `${parsed.day} ${MONTHS_SHORT[parsed.monthIndex].toLowerCase()}`;
  }

  function parseRating(raw) {
    if (raw === null || raw === undefined) return null;
    const text = String(raw).trim();
    if (!text) return null;
    const value = Number(text.replace(",", "."));
    if (!Number.isFinite(value) || value < 0.5 || value > 5) return null;
    return Math.round(value * 2) / 2;
  }

  function parseReleaseYear(raw) {
    if (raw === null || raw === undefined) return null;
    const text = String(raw).trim();
    if (!/^\d{4}$/.test(text)) return null;
    const year = Number(text);
    if (year < 1880 || year > 2100) return null;
    return year;
  }

  function normalizeRows(rows, fields) {
    const normalizedFields = Array.isArray(fields)
      ? fields.map((f) => String(f).trim())
      : [];

    if (!normalizedFields.includes("Name") || !normalizedFields.includes("Watched Date")) {
      return {
        error: "El CSV no parece ser un diary.csv de Letterboxd: faltan las columnas \"Name\" y/o \"Watched Date\"."
      };
    }

    const entries = [];
    let skippedNoDate = 0;

    rows.forEach((row, index) => {
      if (!row || typeof row !== "object") return;
      const name = typeof row.Name === "string" ? row.Name.trim() : "";
      const dateInfo = parseIsoDate(row["Watched Date"]);

      if (!name || !dateInfo) {
        skippedNoDate += 1;
        return;
      }

      const rewatchRaw = typeof row.Rewatch === "string" ? row.Rewatch.trim().toLowerCase() : "";

      entries.push({
        order: index,
        name,
        releaseYear: parseReleaseYear(row.Year),
        rating: parseRating(row.Rating),
        rewatch: rewatchRaw === "yes" || rewatchRaw === "true" || rewatchRaw === "1",
        watchedIso: dateInfo.iso,
        watchedYear: dateInfo.year,
        monthIndex: dateInfo.monthIndex,
        day: dateInfo.day,
        ts: dateInfo.ts,
        weekdayIndex: dateInfo.weekdayIndex
      });
    });

    if (entries.length === 0) {
      return {
        error: "No se encontraron entradas válidas con título y fecha en \"Watched Date\"."
      };
    }

    return { entries, skippedNoDate };
  }

  function handleCsvFile(file) {
    if (!file) return;
    if (typeof window.Papa === "undefined") {
      showStatus("No se pudo cargar Papa Parse. Comprueba tu conexión e inténtalo de nuevo.");
      return;
    }

    hideStatus();
    window.Papa.parse(file, {
      header: true,
      skipEmptyLines: "greedy",
      transformHeader: (header) => header.replace(/^\uFEFF/, "").trim(),
      complete: (results) => {
        const parsed = normalizeRows(results.data, results.meta && results.meta.fields);
        if (parsed.error) {
          showStatus(parsed.error);
          return;
        }

        if (parsed.skippedNoDate > 0) {
          const plural = parsed.skippedNoDate === 1 ? "fila omitida" : "filas omitidas";
          showStatus(
            `Archivo cargado correctamente (${parsed.skippedNoDate} ${plural} por no tener título o fecha válida en "Watched Date").`,
            "info"
          );
        }

        loadDataset(parsed.entries, {
          isSample: false,
          sourceLabel: "CSV local (en navegador)"
        });
      },
      error: () => {
        showStatus("No se pudo leer el archivo CSV. Verifica que sea un archivo de texto UTF-8 válido.");
      }
    });
  }

  function loadDataset(entries, options) {
    const yearsSet = new Set(entries.map((entry) => entry.watchedYear));
    const years = Array.from(yearsSet).sort((a, b) => b - a);

    state.entries = entries;
    state.years = years;
    state.selectedYear = years[0];
    state.isSample = Boolean(options.isSample);
    state.sourceLabel = options.sourceLabel;
    state.tmdbCache.clear();
    state.tmdbLoading = false;

    populateYearSelect();

    el.uploadSection.hidden = true;
    el.dashboard.hidden = false;
    el.yearControl.hidden = false;
    el.tmdbBtn.hidden = false;
    el.changeFileBtn.hidden = false;

    el.datasetBadge.textContent = state.isSample ? "Datos de ejemplo anonimizados" : state.sourceLabel;
    el.datasetBadge.classList.toggle("is-sample", state.isSample);

    renderDashboard();
  }

  function populateYearSelect() {
    const fragment = document.createDocumentFragment();
    state.years.forEach((year) => {
      const option = document.createElement("option");
      option.value = String(year);
      option.textContent = String(year);
      option.selected = year === state.selectedYear;
      fragment.appendChild(option);
    });
    el.yearSelect.replaceChildren(fragment);
  }

  function computeMetrics(yearEntries, year) {
    const total = yearEntries.length;
    let ratingSum = 0;
    let ratedCount = 0;
    let rewatches = 0;
    let noReleaseYear = 0;

    const monthlyCounts = new Array(12).fill(0);
    const monthlyEntries = Array.from({ length: 12 }, () => []);
    const weekdayCounts = new Array(7).fill(0);
    const ratingCounts = new Array(RATING_BINS.length).fill(0);
    const decadeMap = new Map();
    const dayMap = new Map();
    const uniqueTitles = new Set();

    yearEntries.forEach((entry) => {
      monthlyCounts[entry.monthIndex] += 1;
      monthlyEntries[entry.monthIndex].push(entry);
      weekdayCounts[entry.weekdayIndex] += 1;
      uniqueTitles.add(`${entry.name.toLowerCase()}|${entry.releaseYear ?? ""}`);

      if (entry.rewatch) rewatches += 1;

      if (entry.rating !== null) {
        ratingSum += entry.rating;
        ratedCount += 1;
        const binIndex = Math.round(entry.rating * 2) - 1;
        if (binIndex >= 0 && binIndex < ratingCounts.length) {
          ratingCounts[binIndex] += 1;
        }
      }

      if (entry.releaseYear !== null) {
        const decade = Math.floor(entry.releaseYear / 10) * 10;
        decadeMap.set(decade, (decadeMap.get(decade) || 0) + 1);
      } else {
        noReleaseYear += 1;
      }

      const prevDay = dayMap.get(entry.ts);
      if (prevDay) {
        prevDay.count += 1;
      } else {
        dayMap.set(entry.ts, { count: 1, iso: entry.watchedIso });
      }
    });

    // Orden cronológico para rachas y día pico
    const sortedTimestamps = Array.from(dayMap.keys()).sort((a, b) => a - b);

    let maxStreak = 0;
    let streakStartTs = null;
    let streakEndTs = null;
    let currentStreak = 0;
    let currentStartTs = null;

    for (let i = 0; i < sortedTimestamps.length; i += 1) {
      const ts = sortedTimestamps[i];
      if (i === 0 || ts - sortedTimestamps[i - 1] !== DAY_MS) {
        currentStreak = 1;
        currentStartTs = ts;
      } else {
        currentStreak += 1;
      }

      if (currentStreak >= maxStreak) {
        maxStreak = currentStreak;
        streakStartTs = currentStartTs;
        streakEndTs = ts;
      }
    }

    let peakCount = 0;
    let peakIso = null;
    let peakTies = 0;

    sortedTimestamps.forEach((ts) => {
      const info = dayMap.get(ts);
      if (info.count > peakCount) {
        peakCount = info.count;
        peakIso = info.iso;
        peakTies = 0;
      } else if (info.count === peakCount) {
        peakIso = info.iso;
        peakTies += 1;
      }
    });

    const sortedDecades = Array.from(decadeMap.entries()).sort((a, b) => a[0] - b[0]);

    // Resumen mes a mes + película destacada (última con máxima nota)
    const monthlySummary = monthlyEntries.map((list, idx) => {
      let sum = 0;
      let countRated = 0;
      let featured = null;

      list.forEach((item) => {
        if (item.rating !== null) {
          sum += item.rating;
          countRated += 1;
          if (
            !featured ||
            item.rating > featured.rating ||
            (item.rating === featured.rating && item.ts > featured.ts) ||
            (item.rating === featured.rating && item.ts === featured.ts && item.order > featured.order)
          ) {
            featured = item;
          }
        }
      });

      return {
        monthName: MONTHS_FULL[idx],
        count: list.length,
        avgRating: countRated > 0 ? sum / countRated : null,
        featured
      };
    });

    let bestMonthIdx = -1;
    let bestMonthCount = 0;
    monthlyCounts.forEach((count, idx) => {
      if (count > bestMonthCount) {
        bestMonthCount = count;
        bestMonthIdx = idx;
      }
    });

    return {
      year,
      total,
      uniqueTitlesCount: uniqueTitles.size,
      avgRating: ratedCount > 0 ? ratingSum / ratedCount : null,
      ratedCount,
      unratedCount: total - ratedCount,
      rewatches,
      activeDays: sortedTimestamps.length,
      daysInYear: isLeapYear(year) ? 366 : 365,
      maxStreak,
      streakStartIso: streakStartTs !== null ? dayMap.get(streakStartTs).iso : null,
      streakEndIso: streakEndTs !== null ? dayMap.get(streakEndTs).iso : null,
      peakCount,
      peakIso,
      peakTies,
      monthlyCounts,
      weekdayCounts,
      ratingCounts,
      decadesLabels: sortedDecades.map(([d]) => `${d}s`),
      decadesCounts: sortedDecades.map(([, c]) => c),
      noReleaseYear,
      monthlySummary,
      bestMonthIdx,
      bestMonthCount
    };
  }

  function renderDashboard() {
    const year = state.selectedYear;
    const yearEntries = state.entries.filter((entry) => entry.watchedYear === year);
    const metrics = computeMetrics(yearEntries, year);

    renderHero(metrics);
    renderKpis(metrics);
    renderCharts(metrics);
    renderTmdbSection(yearEntries);
    renderMonthlyTable(metrics);
  }

  function renderHero(m) {
    el.recapHeading.textContent = `Tu año de cine ${m.year}`;
    const filmWord = m.total === 1 ? "película" : "películas";
    const uniqueText = m.uniqueTitlesCount !== m.total ? ` (${m.uniqueTitlesCount} títulos únicos)` : "";
    el.recapMeta.textContent = `${m.total} ${filmWord} registradas${uniqueText} · ${m.activeDays} días frente a la pantalla.`;

    if (m.bestMonthIdx >= 0) {
      el.heroBestMonth.textContent = MONTHS_FULL[m.bestMonthIdx];
      el.heroBestMonthSub.textContent = `${m.bestMonthCount} ${m.bestMonthCount === 1 ? "película" : "películas"}`;
    } else {
      el.heroBestMonth.textContent = "—";
      el.heroBestMonthSub.textContent = "";
    }
  }

  function renderKpis(m) {
    el.kpiTotal.textContent = String(m.total);
    el.kpiTotalSub.textContent =
      m.uniqueTitlesCount === m.total
        ? "Todas sin repetir este año"
        : `${m.uniqueTitlesCount} títulos únicos`;

    if (m.avgRating !== null) {
      el.kpiAvg.textContent = `${m.avgRating.toFixed(2)} ★`;
      el.kpiAvgSub.textContent =
        m.unratedCount > 0
          ? `${m.ratedCount} puntuadas · ${m.unratedCount} sin nota`
          : `${m.ratedCount} películas puntuadas`;
    } else {
      el.kpiAvg.textContent = "—";
      el.kpiAvgSub.textContent = "Sin películas puntuadas";
    }

    const rewatchPct = m.total > 0 ? Math.round((m.rewatches / m.total) * 100) : 0;
    el.kpiRewatches.textContent = String(m.rewatches);
    el.kpiRewatchesSub.textContent = `${rewatchPct}% del total`;

    const activePct = Math.round((m.activeDays / m.daysInYear) * 100);
    el.kpiActiveDays.textContent = String(m.activeDays);
    el.kpiActiveDaysSub.textContent = `${activePct}% de ${m.daysInYear} días`;

    el.kpiStreak.textContent = `${m.maxStreak} ${m.maxStreak === 1 ? "día" : "días"}`;
    if (m.maxStreak > 1 && m.streakStartIso && m.streakEndIso) {
      el.kpiStreakSub.textContent = `${formatShortDate(m.streakStartIso)} – ${formatShortDate(m.streakEndIso)}`;
    } else if (m.maxStreak === 1 && m.streakStartIso) {
      el.kpiStreakSub.textContent = formatShortDate(m.streakStartIso);
    } else {
      el.kpiStreakSub.textContent = "—";
    }

    el.kpiPeakDay.textContent = `${m.peakCount} ${m.peakCount === 1 ? "peli" : "pelis"}`;
    if (m.peakIso) {
      const tieSuffix = m.peakTies > 0 ? ` (+${m.peakTies} ${m.peakTies === 1 ? "día igual" : "días iguales"})` : "";
      el.kpiPeakDaySub.textContent = `${formatShortDate(m.peakIso)}${tieSuffix}`;
    } else {
      el.kpiPeakDaySub.textContent = "—";
    }
  }

  function destroyCharts() {
    Object.values(state.charts).forEach((chart) => {
      if (chart && typeof chart.destroy === "function") {
        chart.destroy();
      }
    });
    state.charts = {};
  }

  function buildBarColors(values, accent, soft) {
    const max = Math.max(...values, 0);
    if (max === 0) return values.map(() => soft);
    return values.map((v) => (v === max ? accent : soft));
  }

  function baseChartOptions(unitLabel) {
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: {
        duration: 280
      },
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          backgroundColor: "#0B0E12",
          titleColor: COLORS.text,
          bodyColor: COLORS.muted,
          borderColor: "#2C3745",
          borderWidth: 1,
          padding: 10,
          displayColors: false,
          callbacks: {
            label: (ctx) => {
              const value = ctx.parsed.y ?? 0;
              return `${value} ${value === 1 ? unitLabel.singular : unitLabel.plural}`;
            }
          }
        }
      },
      scales: {
        x: {
          grid: {
            display: false
          },
          border: {
            display: false
          },
          ticks: {
            color: COLORS.muted,
            font: { size: 12 }
          }
        },
        y: {
          beginAtZero: true,
          grid: {
            color: COLORS.grid
          },
          border: {
            display: false
          },
          ticks: {
            color: COLORS.muted,
            precision: 0,
            font: { size: 11 }
          }
        }
      }
    };
  }

  function renderCharts(m) {
    if (typeof window.Chart === "undefined") {
      showStatus("No se pudo cargar Chart.js para mostrar las gráficas. Comprueba tu conexión.");
      return;
    }

    destroyCharts();

    el.ratingsSubtitle.textContent =
      m.unratedCount > 0
        ? `De 0.5 a 5.0 estrellas (${m.unratedCount} sin nota)`
        : "De 0.5 a 5.0 estrellas";

    el.decadesSubtitle.textContent =
      m.noReleaseYear > 0
        ? `Según año de estreno (${m.noReleaseYear} sin año)`
        : "Según año de estreno";

    state.charts.monthly = new window.Chart(el.chartMonthly, {
      type: "bar",
      data: {
        labels: MONTHS_SHORT,
        datasets: [
          {
            data: m.monthlyCounts,
            backgroundColor: buildBarColors(m.monthlyCounts, COLORS.green, COLORS.greenSoft),
            hoverBackgroundColor: COLORS.green,
            borderRadius: 6,
            borderSkipped: false,
            maxBarThickness: 42
          }
        ]
      },
      options: baseChartOptions({ singular: "película", plural: "películas" })
    });

    state.charts.ratings = new window.Chart(el.chartRatings, {
      type: "bar",
      data: {
        labels: RATING_BINS.map((r) => (Number.isInteger(r) ? `${r}.0` : String(r))),
        datasets: [
          {
            data: m.ratingCounts,
            backgroundColor: buildBarColors(m.ratingCounts, COLORS.orange, COLORS.orangeSoft),
            hoverBackgroundColor: COLORS.orange,
            borderRadius: 5,
            borderSkipped: false,
            maxBarThickness: 30
          }
        ]
      },
      options: baseChartOptions({ singular: "película", plural: "películas" })
    });

    state.charts.decades = new window.Chart(el.chartDecades, {
      type: "bar",
      data: {
        labels: m.decadesLabels.length > 0 ? m.decadesLabels : ["Sin datos"],
        datasets: [
          {
            data: m.decadesCounts.length > 0 ? m.decadesCounts : [0],
            backgroundColor: buildBarColors(m.decadesCounts, COLORS.blue, COLORS.blueSoft),
            hoverBackgroundColor: COLORS.blue,
            borderRadius: 5,
            borderSkipped: false,
            maxBarThickness: 36
          }
        ]
      },
      options: baseChartOptions({ singular: "película", plural: "películas" })
    });

    state.charts.weekdays = new window.Chart(el.chartWeekdays, {
      type: "bar",
      data: {
        labels: WEEKDAYS_SHORT,
        datasets: [
          {
            data: m.weekdayCounts,
            backgroundColor: buildBarColors(m.weekdayCounts, COLORS.green, COLORS.blueSoft),
            hoverBackgroundColor: COLORS.green,
            borderRadius: 6,
            borderSkipped: false,
            maxBarThickness: 48
          }
        ]
      },
      options: baseChartOptions({ singular: "película", plural: "películas" })
    });
  }

  /**
   * Renderizado seguro: nunca usa innerHTML con datos del CSV.
   */
  function renderMonthlyTable(m) {
    const fragment = document.createDocumentFragment();

    m.monthlySummary.forEach((row) => {
      const tr = document.createElement("tr");
      if (row.count === 0) tr.classList.add("is-empty");

      const monthTd = document.createElement("td");
      monthTd.className = "month-cell";
      monthTd.textContent = row.monthName;

      const countTd = document.createElement("td");
      countTd.className = "num-col";
      const pill = document.createElement("span");
      pill.className = row.count === 0 ? "count-pill is-zero" : "count-pill";
      pill.textContent = String(row.count);
      countTd.appendChild(pill);

      const avgTd = document.createElement("td");
      avgTd.className = "num-col";
      if (row.avgRating !== null) {
        const ratingSpan = document.createElement("span");
        ratingSpan.className = "rating-text";
        ratingSpan.textContent = `${row.avgRating.toFixed(2)} ★`;
        avgTd.appendChild(ratingSpan);
      } else {
        avgTd.textContent = "—";
      }

      const featuredTd = document.createElement("td");
      if (row.featured) {
        const titleSpan = document.createElement("span");
        titleSpan.className = "featured-title";
        titleSpan.textContent = row.featured.name;
        featuredTd.appendChild(titleSpan);

        if (row.featured.releaseYear !== null) {
          const yearSpan = document.createElement("span");
          yearSpan.className = "featured-meta";
          yearSpan.textContent = `(${row.featured.releaseYear})`;
          featuredTd.appendChild(yearSpan);
        }

        const scoreSpan = document.createElement("span");
        scoreSpan.className = "featured-rating";
        scoreSpan.textContent = `${row.featured.rating.toFixed(1)} ★`;
        featuredTd.appendChild(scoreSpan);

        const meta = state.tmdbCache.get(makeMovieKey(row.featured.name, row.featured.releaseYear));
        if (meta && meta.found) {
          const parts = [];
          if (typeof meta.runtime === "number" && meta.runtime > 0) parts.push(`${meta.runtime} min`);
          if (Array.isArray(meta.genres) && meta.genres.length > 0) parts.push(meta.genres[0]);
          if (parts.length > 0) {
            const extraSpan = document.createElement("span");
            extraSpan.className = "featured-extra";
            extraSpan.textContent = parts.join(" · ");
            featuredTd.appendChild(extraSpan);
          }
        }
      } else {
        featuredTd.textContent = row.count === 0 ? "Sin visionados" : "—";
      }

      tr.append(monthTd, countTd, avgTd, featuredTd);
      fragment.appendChild(tr);
    });

    el.monthlyTableBody.replaceChildren(fragment);
  }

  function makeMovieKey(name, year) {
    return `${name.toLowerCase()}|${year ?? ""}`;
  }

  function collectUniquePairs(entries) {
    const seen = new Set();
    const pairs = [];
    for (const entry of entries) {
      const key = makeMovieKey(entry.name, entry.releaseYear);
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({ name: entry.name, year: entry.releaseYear });
      if (pairs.length >= TMDB_MAX_ITEMS) break;
    }
    return pairs;
  }

  function renderTmdbSection(yearEntries) {
    let matchedEntries = 0;
    let runtimeEntries = 0;
    let totalMinutes = 0;
    const genreCounts = new Map();

    yearEntries.forEach((entry) => {
      const meta = state.tmdbCache.get(makeMovieKey(entry.name, entry.releaseYear));
      if (!meta || !meta.found) return;
      matchedEntries += 1;
      if (typeof meta.runtime === "number" && meta.runtime > 0) {
        totalMinutes += meta.runtime;
        runtimeEntries += 1;
      }
      if (Array.isArray(meta.genres)) {
        meta.genres.forEach((genre) => {
          if (typeof genre === "string" && genre) {
            genreCounts.set(genre, (genreCounts.get(genre) || 0) + 1);
          }
        });
      }
    });

    if (matchedEntries === 0) {
      el.tmdbSection.hidden = true;
      return;
    }

    el.tmdbSection.hidden = false;
    el.tmdbSummarySub.textContent = `${matchedEntries} de ${yearEntries.length} visionados identificados mediante { título, año }`;

    if (runtimeEntries > 0) {
      const hours = Math.floor(totalMinutes / 60);
      const minutes = totalMinutes % 60;
      el.tmdbRuntime.textContent = `${hours} h ${minutes} min`;
      el.tmdbRuntimeSub.textContent = `Basado en ${runtimeEntries} visionados con duración`;
    } else {
      el.tmdbRuntime.textContent = "—";
      el.tmdbRuntimeSub.textContent = "Sin duraciones disponibles";
    }

    const topGenres = Array.from(genreCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 8);

    const fragment = document.createDocumentFragment();
    if (topGenres.length === 0) {
      const li = document.createElement("li");
      li.className = "genre-pill";
      li.textContent = "Sin géneros disponibles";
      fragment.appendChild(li);
    } else {
      topGenres.forEach(([genre, count]) => {
        const li = document.createElement("li");
        li.className = "genre-pill";
        const nameSpan = document.createElement("span");
        nameSpan.textContent = genre;
        const countSpan = document.createElement("span");
        countSpan.className = "genre-count";
        countSpan.textContent = String(count);
        li.append(nameSpan, countSpan);
        fragment.appendChild(li);
      });
    }
    el.tmdbGenreList.replaceChildren(fragment);
  }

  async function enrichWithTmdb() {
    if (state.tmdbLoading || state.selectedYear === null) return;

    const yearEntries = state.entries.filter((entry) => entry.watchedYear === state.selectedYear);
    const uniquePairs = collectUniquePairs(yearEntries);
    const missing = uniquePairs.filter((pair) => !state.tmdbCache.has(makeMovieKey(pair.name, pair.year)));

    if (missing.length === 0) {
      renderDashboard();
      showStatus("Las películas de este año ya están enriquecidas en caché local.", "info");
      return;
    }

    state.tmdbLoading = true;
    el.tmdbBtn.disabled = true;
    const originalLabel = el.tmdbBtn.textContent;
    let fetchedCount = 0;
    let matchedCount = 0;

    try {
      hideStatus();
      for (let i = 0; i < missing.length; i += TMDB_BATCH_SIZE) {
        const batch = missing.slice(i, i + TMDB_BATCH_SIZE);
        el.tmdbBtn.textContent = `Consultando TMDB (${Math.min(i + batch.length, missing.length)}/${missing.length})...`;

        const response = await fetch("/api/meta", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(batch)
        });

        if (response.status === 404 || response.status === 503) {
          showStatus(
            "El enriquecimiento opcional con TMDB no está disponible en este entorno (falta /api/meta o TMDB_API_KEY). Tu resumen local sigue funcionando con normalidad.",
            "info"
          );
          return;
        }

        if (response.status === 429) {
          const retryAfter = response.headers.get("Retry-After");
          const waitText = retryAfter ? ` Inténtalo de nuevo en ~${retryAfter} s.` : " Inténtalo de nuevo en unos segundos.";
          showStatus(`Límite de solicitudes alcanzado al consultar TMDB.${waitText}`, "info");
          return;
        }

        if (!response.ok) {
          showStatus("No se pudo completar el enriquecimiento con TMDB en este momento. Tus datos locales no se han visto afectados.", "info");
          return;
        }

        const data = await response.json();
        const results = Array.isArray(data.results) ? data.results : [];
        results.forEach((meta) => {
          if (!meta || typeof meta.key !== "string") return;
          state.tmdbCache.set(meta.key, meta);
          fetchedCount += 1;
          if (meta.found) matchedCount += 1;
        });
      }

      showStatus(`TMDB listo: ${matchedCount} de ${fetchedCount} títulos identificados.`, "info");
    } catch {
      showStatus(
        "No se pudo conectar con /api/meta. Si abriste index.html directamente, el enriquecimiento opcional solo funciona vía Cloudflare Pages / Wrangler.",
        "info"
      );
    } finally {
      state.tmdbLoading = false;
      el.tmdbBtn.disabled = false;
      el.tmdbBtn.textContent = originalLabel;
      renderDashboard();
    }
  }

  function buildSampleData() {
    // Conjunto ficticio y anonimizado para probar la interfaz sin subir un CSV personal.
    const raw = [
      // 2025
      { Name: "Luz de invierno en el puerto", Year: "1994", Rating: "4", Rewatch: "No", "Watched Date": "2025-01-05" },
      { Name: "Señal de niebla", Year: "2023", Rating: "3.5", Rewatch: "No", "Watched Date": "2025-01-11" },
      { Name: "El relojero de Praga", Year: "1968", Rating: "4.5", Rewatch: "No", "Watched Date": "2025-01-19" },
      { Name: "Dos billetes hacia el norte", Year: "2019", Rating: "3", Rewatch: "No", "Watched Date": "2025-02-02" },
      { Name: "Marea baja", Year: "1986", Rating: "4", Rewatch: "Yes", "Watched Date": "2025-02-14" },
      { Name: "Cartografía del silencio", Year: "2024", Rating: "4.5", Rewatch: "No", "Watched Date": "2025-02-21" },
      { Name: "El último proyeccionista", Year: "1977", Rating: "5", Rewatch: "Yes", "Watched Date": "2025-03-08" },
      { Name: "Frecuencia nocturna", Year: "2021", Rating: "3.5", Rewatch: "No", "Watched Date": "2025-03-14" },
      { Name: "Avenida de los castaños", Year: "2004", Rating: "4", Rewatch: "No", "Watched Date": "2025-04-06" },
      { Name: "Sombra en el tejado", Year: "1958", Rating: "4.5", Rewatch: "No", "Watched Date": "2025-04-18" },
      { Name: "Órbita lenta", Year: "2022", Rating: "2.5", Rewatch: "No", "Watched Date": "2025-05-09" },
      { Name: "Verano de hormigón", Year: "2015", Rating: "4", Rewatch: "No", "Watched Date": "2025-06-20" },
      { Name: "Casa de viento", Year: "1999", Rating: "4.5", Rewatch: "Yes", "Watched Date": "2025-07-04" },
      { Name: "Estación terminal", Year: "2024", Rating: "3.5", Rewatch: "No", "Watched Date": "2025-08-15" },
      { Name: "La postal amarilla", Year: "2008", Rating: "4", Rewatch: "No", "Watched Date": "2025-09-12" },
      { Name: "Niebla sobre el valle", Year: "1973", Rating: "4.5", Rewatch: "No", "Watched Date": "2025-10-17" },
      { Name: "Cuaderno de noviembre", Year: "2025", Rating: "4", Rewatch: "No", "Watched Date": "2025-11-22" },
      { Name: "Luces de medianoche", Year: "1989", Rating: "5", Rewatch: "Yes", "Watched Date": "2025-12-27" },

      // 2026
      { Name: "Ecos de medianoche", Year: "2024", Rating: "4", Rewatch: "No", "Watched Date": "2026-01-03" },
      { Name: "El último tren a Lisboa", Year: "1998", Rating: "4.5", Rewatch: "Yes", "Watched Date": "2026-01-08" },
      { Name: "Cámara oscura", Year: "1964", Rating: "4", Rewatch: "No", "Watched Date": "2026-01-12" },
      { Name: "Horizonte de sal", Year: "2025", Rating: "3.5", Rewatch: "No", "Watched Date": "2026-01-18" },
      { Name: "Invierno en Sapporo", Year: "2017", Rating: "5", Rewatch: "No", "Watched Date": "2026-01-25" },
      { Name: "Callejón del eclipse", Year: "1979", Rating: "3", Rewatch: "No", "Watched Date": "2026-02-01" },
      { Name: "Nieve en la antena", Year: "2023", Rating: "4", Rewatch: "No", "Watched Date": "2026-02-07" },
      { Name: "Teatro vacío", Year: "2011", Rating: "3.5", Rewatch: "No", "Watched Date": "2026-02-13" },
      { Name: "La ciudad de cristal", Year: "1987", Rating: "4.5", Rewatch: "Yes", "Watched Date": "2026-02-20" },
      { Name: "Pasajero en tránsito", Year: "2025", Rating: "4.5", Rewatch: "No", "Watched Date": "2026-02-27" },
      { Name: "Muelle siete", Year: "1991", Rating: "4", Rewatch: "No", "Watched Date": "2026-03-04" },
      { Name: "Ceniza y neón", Year: "2022", Rating: "3", Rewatch: "No", "Watched Date": "2026-03-09" },
      { Name: "La tercera llave", Year: "1956", Rating: "4.5", Rewatch: "No", "Watched Date": "2026-03-14" },
      { Name: "Jardín de acero", Year: "2026", Rating: "4", Rewatch: "No", "Watched Date": "2026-03-21" },
      { Name: "Sin señal", Year: "2020", Rating: "", Rewatch: "No", "Watched Date": "2026-03-28" },
      { Name: "Tormenta seca", Year: "2014", Rating: "3.5", Rewatch: "No", "Watched Date": "2026-04-03" },
      { Name: "Viento en la terraza", Year: "2002", Rating: "4", Rewatch: "Yes", "Watched Date": "2026-04-10" },
      { Name: "El mapa roto", Year: "1975", Rating: "4.5", Rewatch: "No", "Watched Date": "2026-04-17" },
      { Name: "Domingo de lluvia", Year: "2019", Rating: "2.5", Rewatch: "No", "Watched Date": "2026-04-26" },
      { Name: "Suburbio norte", Year: "2024", Rating: "3.5", Rewatch: "No", "Watched Date": "2026-05-02" },
      { Name: "Río de estaño", Year: "1983", Rating: "4", Rewatch: "No", "Watched Date": "2026-05-08" },
      { Name: "Café al amanecer", Year: "2025", Rating: "4.5", Rewatch: "No", "Watched Date": "2026-05-15" },
      { Name: "Interferencia", Year: "2021", Rating: "2", Rewatch: "No", "Watched Date": "2026-05-23" },
      { Name: "El archivo perdido", Year: "1996", Rating: "4.5", Rewatch: "Yes", "Watched Date": "2026-06-05" },
      { Name: "Noche de verbena", Year: "2018", Rating: "4", Rewatch: "No", "Watched Date": "2026-06-12" },
      { Name: "Cortometraje de arena", Year: "2026", Rating: "", Rewatch: "No", "Watched Date": "2026-06-19" },
      { Name: "Cielo de plomo", Year: "1969", Rating: "5", Rewatch: "No", "Watched Date": "2026-06-27" },
      { Name: "Faro apagado", Year: "2007", Rating: "3.5", Rewatch: "No", "Watched Date": "2026-07-04" },
      { Name: "Autopista del sur", Year: "1988", Rating: "4", Rewatch: "Yes", "Watched Date": "2026-07-10" },
      { Name: "La isla de los ecos", Year: "2023", Rating: "4", Rewatch: "No", "Watched Date": "2026-07-17" },
      { Name: "Ventana trasera sur", Year: "1959", Rating: "4.5", Rewatch: "No", "Watched Date": "2026-07-24" },
      { Name: "Radio de onda corta", Year: "2025", Rating: "4", Rewatch: "No", "Watched Date": "2026-08-01" },
      // Racha máxima de 6 días + maratón en 2026-08-15
      { Name: "Doble sesión I: Niebla", Year: "1972", Rating: "4", Rewatch: "No", "Watched Date": "2026-08-12" },
      { Name: "Doble sesión II: Espejo", Year: "1974", Rating: "4.5", Rewatch: "No", "Watched Date": "2026-08-13" },
      { Name: "La hora azul", Year: "2026", Rating: "3.5", Rewatch: "No", "Watched Date": "2026-08-14" },
      { Name: "Maratón de verano I", Year: "1995", Rating: "4.5", Rewatch: "Yes", "Watched Date": "2026-08-15" },
      { Name: "Maratón de verano II", Year: "2001", Rating: "3.5", Rewatch: "No", "Watched Date": "2026-08-15" },
      { Name: "Maratón de verano III", Year: "2024", Rating: "5", Rewatch: "No", "Watched Date": "2026-08-15" },
      { Name: "Resaca de celuloide", Year: "2012", Rating: "3", Rewatch: "No", "Watched Date": "2026-08-16" },
      { Name: "Silencio en la sala", Year: "1984", Rating: "4", Rewatch: "No", "Watched Date": "2026-08-17" },
      { Name: "Crónica de septiembre", Year: "2022", Rating: "3.5", Rewatch: "No", "Watched Date": "2026-09-05" },
      { Name: "Los días prestados", Year: "2016", Rating: "4", Rewatch: "No", "Watched Date": "2026-09-18" },
      { Name: "Última función", Year: "1999", Rating: "4.5", Rewatch: "Yes", "Watched Date": "2026-09-25" },
      { Name: "Fábrica de sueños", Year: "1962", Rating: "4", Rewatch: "No", "Watched Date": "2026-10-03" },
      { Name: "Octubre en gris", Year: "2025", Rating: "4.5", Rewatch: "No", "Watched Date": "2026-10-10" },
      { Name: "Sombras largas", Year: "1981", Rating: "3.5", Rewatch: "No", "Watched Date": "2026-10-22" },
      { Name: "Tren de cercanías", Year: "2020", Rating: "3", Rewatch: "No", "Watched Date": "2026-10-30" },
      { Name: "Niebla de noviembre", Year: "2010", Rating: "4", Rewatch: "No", "Watched Date": "2026-11-06" },
      { Name: "Cartas sin remitente", Year: "2026", Rating: "4.5", Rewatch: "No", "Watched Date": "2026-11-14" },
      { Name: "El puente antiguo", Year: "1978", Rating: "4", Rewatch: "No", "Watched Date": "2026-11-27" },
      { Name: "Víspera de invierno", Year: "2005", Rating: "4", Rewatch: "Yes", "Watched Date": "2026-12-06" },
      { Name: "Estrella polar", Year: "2026", Rating: "5", Rewatch: "No", "Watched Date": "2026-12-19" },
      { Name: "Epílogo en la nieve", Year: "1993", Rating: "4.5", Rewatch: "Yes", "Watched Date": "2026-12-28" }
    ];

    return normalizeRows(raw, ["Name", "Year", "Rating", "Rewatch", "Watched Date"]).entries;
  }

  function loadSampleDataset() {
    hideStatus();
    loadDataset(buildSampleData(), {
      isSample: true,
      sourceLabel: "Datos de ejemplo anonimizados"
    });
  }

  function bindEvents() {
    el.browseBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      el.fileInput.value = "";
      el.fileInput.click();
    });

    el.sampleCtaBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      loadSampleDataset();
    });

    el.tmdbBtn.addEventListener("click", enrichWithTmdb);
    el.sampleBtn.addEventListener("click", loadSampleDataset);

    el.changeFileBtn.addEventListener("click", () => {
      el.fileInput.value = "";
      el.fileInput.click();
    });

    el.dropZone.addEventListener("click", () => {
      el.fileInput.value = "";
      el.fileInput.click();
    });

    el.dropZone.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        el.fileInput.value = "";
        el.fileInput.click();
      }
    });

    el.fileInput.addEventListener("change", () => {
      const file = el.fileInput.files && el.fileInput.files[0];
      handleCsvFile(file);
    });

    ["dragenter", "dragover"].forEach((eventName) => {
      el.dropZone.addEventListener(eventName, (event) => {
        event.preventDefault();
        event.stopPropagation();
        el.dropZone.classList.add("is-dragging");
      });
    });

    ["dragleave", "drop"].forEach((eventName) => {
      el.dropZone.addEventListener(eventName, (event) => {
        event.preventDefault();
        event.stopPropagation();
        el.dropZone.classList.remove("is-dragging");
      });
    });

    el.dropZone.addEventListener("drop", (event) => {
      const files = event.dataTransfer && event.dataTransfer.files;
      if (files && files.length > 0) {
        handleCsvFile(files[0]);
      }
    });

    el.yearSelect.addEventListener("change", () => {
      const nextYear = Number(el.yearSelect.value);
      if (Number.isInteger(nextYear)) {
        state.selectedYear = nextYear;
        renderDashboard();
      }
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    cacheElements();
    bindEvents();
  });
})();
