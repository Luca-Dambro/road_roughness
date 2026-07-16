import { ROUGHNESS_LEVELS, UNKNOWN_LEVEL, levelForScore } from "./constants.js";
import { exportGeoJson, exportHtml, exportRawJson } from "./export.js";
import { RouteMap } from "./map.js";
import { TripRecorder } from "./recorder.js";
import { summarizeSegments } from "./roughness.js";
import { TripStorage } from "./storage.js";
import {
  defaultTripName,
  escapeHtml,
  formatDate,
  formatDistance,
  formatDuration,
} from "./utils.js";

const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];

const storage = new TripStorage();
const recorder = new TripRecorder(storage);

const state = {
  trips: [],
  currentTrip: null,
  pendingTrip: null,
  namingMode: "save",
  recordingMap: null,
  detailMap: null,
  clockTimer: null,
  toastTimer: null,
  storageReady: false,
};

function showToast(message, type = "default") {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.toggle("toast-error", type === "error");
  toast.classList.add("toast-visible");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove("toast-visible"), 3_200);
}

function openDialog(id) {
  const dialog = document.getElementById(id);
  if (dialog && !dialog.open) dialog.showModal();
}

function closeDialog(id) {
  const dialog = document.getElementById(id);
  if (dialog?.open) dialog.close();
}

function showView(name) {
  if (recorder.active && name !== "recording") {
    showToast("Termina prima la registrazione in corso.");
    return;
  }
  $$(".view").forEach((view) => view.classList.toggle("view-active", view.dataset.view === name));
  $$(".nav-item").forEach((button) => button.classList.toggle("nav-active", button.dataset.viewLink === name));
  document.body.classList.toggle("app-recording", name === "recording");
  document.body.classList.toggle("app-detail", name === "detail");
  if (name === "archive") renderArchive();
  window.scrollTo({ top: 0, behavior: "instant" });
}

function scoreColor(score) {
  return levelForScore(score).color;
}

function routeThumbnail(trip) {
  const segments = trip.segments || [];
  const points = segments.flatMap((segment) => [segment.start, segment.end]);
  if (!points.length) {
    return `<svg viewBox="0 0 140 88" aria-hidden="true"><rect width="140" height="88" fill="#eef2f7"/><path d="M0 23h140M0 62h140M45 0v88M102 0v88" stroke="#dfe5ed"/><circle cx="70" cy="44" r="5" fill="#94a3b8"/></svg>`;
  }
  const lats = points.map((point) => point[0]);
  const lngs = points.map((point) => point[1]);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const project = ([lat, lng]) => [
    10 + ((lng - minLng) / Math.max(0.000001, maxLng - minLng)) * 120,
    9 + ((maxLat - lat) / Math.max(0.000001, maxLat - minLat)) * 70,
  ];
  const lines = segments.map((segment) => {
    const [x1, y1] = project(segment.start);
    const [x2, y2] = project(segment.end);
    const color = segment.reliable === false ? UNKNOWN_LEVEL.color : scoreColor(segment.roughness);
    const dash = segment.reliable === false ? 'stroke-dasharray="3 4"' : "";
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" ${dash}/>`;
  }).join("");
  return `<svg viewBox="0 0 140 88" aria-hidden="true"><rect width="140" height="88" fill="#eef2f7"/><path d="M0 23h140M0 62h140M45 0v88M102 0v88" stroke="#dfe5ed"/><g fill="none" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round">${lines}</g></svg>`;
}

function tripCard(trip) {
  const score = trip.stats?.averageRoughness;
  const scoreText = Number.isFinite(score) ? `${score}/100` : "Non valutato";
  const level = levelForScore(score);
  return `
    <button class="trip-card" type="button" data-trip-id="${escapeHtml(trip.id)}">
      <span class="trip-thumbnail">${routeThumbnail(trip)}</span>
      <span class="trip-copy">
        <h3>${escapeHtml(trip.name || "Percorso da nominare")}</h3>
        <p>${escapeHtml(formatDate(trip.startedAt))}</p>
        <span class="trip-meta">
          <span>${formatDistance(trip.stats?.distanceMeters || 0)}</span>
          <span>${formatDuration(trip.stats?.durationSeconds || 0)}</span>
          <span class="trip-score"><i style="background:${level.color}"></i>${scoreText}</span>
        </span>
      </span>
      <span class="trip-chevron"><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></span>
    </button>`;
}

function emptyTripsMarkup() {
  return `<div class="empty-state"><strong>Nessun percorso salvato</strong><span>Il primo giro comparirà qui dopo che lo avrai nominato.</span></div>`;
}

function renderDeviceStatus() {
  const secure = globalThis.isSecureContext;
  const hasMotion = "DeviceMotionEvent" in globalThis;
  const hasGps = "geolocation" in navigator;
  const chips = [
    `<span class="status-chip ${secure ? "" : "status-error"}">${secure ? "Connessione sicura" : "HTTPS richiesto"}</span>`,
    `<span class="status-chip ${hasMotion ? "" : "status-warning"}">${hasMotion ? "Sensore disponibile" : "Sensore: usa iPhone"}</span>`,
    `<span class="status-chip ${hasGps ? "" : "status-error"}">${hasGps ? "GPS disponibile" : "GPS assente"}</span>`,
  ];
  $("#device-status").innerHTML = chips.join("");
}

function renderHomeSummary(completedTrips) {
  const totalDistance = completedTrips.reduce((sum, trip) => sum + (trip.stats?.distanceMeters || 0), 0);
  const totalRoughDistance = completedTrips.reduce((sum, trip) => {
    const distribution = trip.stats?.distributionMeters || {};
    return sum + (distribution.rough || 0) + (distribution["very-rough"] || 0);
  }, 0);
  const roughPercent = totalDistance > 0 ? Math.round((totalRoughDistance / totalDistance) * 100) : 0;
  $("#home-summary").innerHTML = `
    <article class="summary-card"><span><svg viewBox="0 0 24 24"><path d="M4 18 8 6l4 12 4-12 4 12"/></svg></span><strong>${formatDistance(totalDistance)}</strong><small>monitorati</small></article>
    <article class="summary-card"><span><svg viewBox="0 0 24 24"><path d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5"/></svg></span><strong>${completedTrips.length}</strong><small>percorsi salvati</small></article>
    <article class="summary-card"><span><svg viewBox="0 0 24 24"><path d="M4 16c3-8 5 5 8-3s5 3 8-5"/></svg></span><strong>${roughPercent}%</strong><small>strada dissestata</small></article>`;
}

function renderRecovery(drafts) {
  const area = $("#recovery-area");
  if (!drafts.length) {
    area.hidden = true;
    area.innerHTML = "";
    return;
  }
  const trip = drafts[0];
  area.hidden = false;
  area.innerHTML = `
    <div class="recovery-card">
      <div><h3>Registrazione da recuperare</h3><p>${formatDate(trip.startedAt)} · ${formatDistance(trip.stats?.distanceMeters || 0)}</p></div>
      <button class="button" type="button" data-recover-id="${escapeHtml(trip.id)}">Nomina e salva</button>
    </div>`;
}

async function refreshTrips() {
  state.trips = await storage.getTrips();
  const completed = state.trips.filter((trip) => trip.status === "completed");
  const drafts = state.trips.filter((trip) => ["awaiting-name", "interrupted"].includes(trip.status));
  renderHomeSummary(completed);
  renderRecovery(drafts);
  $("#recent-trips").innerHTML = completed.length
    ? completed.slice(0, 3).map(tripCard).join("")
    : emptyTripsMarkup();
  $("#recent-section").hidden = false;
  renderArchive();
}

function renderArchive() {
  const query = $("#trip-search")?.value.trim().toLocaleLowerCase("it-IT") || "";
  const completed = state.trips.filter((trip) => trip.status === "completed");
  const filtered = completed.filter((trip) => (trip.name || "").toLocaleLowerCase("it-IT").includes(query));
  $("#archive-count").textContent = completed.length;
  $("#archive-trips").innerHTML = filtered.length
    ? filtered.map(tripCard).join("")
    : query
      ? `<div class="empty-state"><strong>Nessun risultato</strong><span>Prova con un altro nome.</span></div>`
      : emptyTripsMarkup();
}

async function repairInterruptedTrips() {
  const trips = await storage.getTrips();
  const interrupted = trips.filter((trip) => trip.status === "recording");
  for (const trip of interrupted) {
    const lastTimestamp = trip.points?.at(-1)?.timestamp;
    trip.endedAt = new Date(lastTimestamp || Date.now()).toISOString();
    trip.status = "interrupted";
    trip.stats = summarizeSegments(trip.segments, trip.startedAt, trip.endedAt);
    trip.gaps = [...(trip.gaps || []), {
      type: "UNEXPECTED_STOP",
      startedAt: trip.endedAt,
      endedAt: trip.endedAt,
    }];
    await storage.putTrip(trip);
  }
}

function resetRecordingUi() {
  $("#live-duration").textContent = "0:00";
  $("#live-distance").textContent = "0 m";
  $("#live-score").textContent = "—";
  $("#gps-pill").textContent = "GPS in attesa";
  $("#recording-substatus").textContent = "Mantieni l’app in primo piano";
  $("#sensor-message").classList.remove("sensor-warning");
  $("#sensor-message span:last-child").textContent = "Calibrazione del segnale…";
}

function openRecordingScreen() {
  showView("recording");
  resetRecordingUi();
  state.recordingMap?.destroy();
  state.recordingMap = new RouteMap($("#recording-map"), { interactive: false, zoom: 16 });
}

function startClock() {
  clearInterval(state.clockTimer);
  const update = () => {
    if (!recorder.trip) return;
    const seconds = (Date.now() - new Date(recorder.trip.startedAt).getTime()) / 1_000;
    $("#live-duration").textContent = formatDuration(seconds);
  };
  update();
  state.clockTimer = setInterval(update, 500);
}

async function startRecording(demo = false) {
  const button = demo ? $("#start-demo") : $("#start-recording");
  const original = button.innerHTML;
  button.disabled = true;
  button.textContent = demo ? "Preparazione demo…" : "Verifica permessi…";
  try {
    const initialPosition = demo ? null : await recorder.preparePermissions();
    openRecordingScreen();
    await recorder.start({ demo, initialPosition });
    startClock();
  } catch (error) {
    showView("home");
    state.recordingMap?.destroy();
    state.recordingMap = null;
    showToast(error.message || "Impossibile avviare la registrazione.", "error");
  } finally {
    button.disabled = false;
    button.innerHTML = original;
  }
}

function updateLiveTrip(trip, segment) {
  $("#live-distance").textContent = formatDistance(trip.stats?.distanceMeters || 0);
  const score = segment?.roughness;
  if (Number.isFinite(score)) {
    $("#live-score").textContent = `${score}`;
    $("#live-score").style.color = scoreColor(score);
  } else {
    $("#live-score").textContent = "—";
    $("#live-score").style.color = "";
  }
}

function openNameDialog(trip, mode = "save") {
  state.pendingTrip = trip;
  state.namingMode = mode;
  const rename = mode === "rename";
  $("#name-dialog-title").textContent = rename ? "Rinomina percorso." : "Dagli un nome.";
  $("#name-dialog-copy").textContent = rename
    ? "Il nuovo nome verrà aggiornato nell’archivio."
    : "Così potrai ritrovarlo facilmente nel tuo archivio.";
  $("#trip-name").value = rename ? (trip.name || "") : (trip.name || defaultTripName(new Date(trip.startedAt)));
  $("#save-trip").textContent = rename ? "Salva nuovo nome" : "Salva percorso";
  $("#cancel-rename").hidden = !rename;
  const score = Number.isFinite(trip.stats?.averageRoughness) ? `${trip.stats.averageRoughness}/100` : "—";
  $("#save-summary").innerHTML = `
    <div><small>Distanza</small><strong>${formatDistance(trip.stats?.distanceMeters || 0)}</strong></div>
    <div><small>Durata</small><strong>${formatDuration(trip.stats?.durationSeconds || 0)}</strong></div>
    <div><small>Indice</small><strong>${score}</strong></div>`;
  openDialog("name-dialog");
  setTimeout(() => $("#trip-name").select(), 150);
}

async function savePendingTrip() {
  const name = $("#trip-name").value.trim();
  if (!name || !state.pendingTrip) return;
  const button = $("#save-trip");
  button.disabled = true;
  try {
    let trip = state.pendingTrip;
    if (state.namingMode === "save" && recorder.trip?.id === trip.id) {
      trip = await recorder.finalize(name);
    } else {
      trip.name = name;
      if (state.namingMode === "save") trip.status = "completed";
      await storage.putTrip(trip);
    }
    closeDialog("name-dialog");
    state.pendingTrip = null;
    clearInterval(state.clockTimer);
    state.recordingMap?.destroy();
    state.recordingMap = null;
    await refreshTrips();
    showToast(state.namingMode === "rename" ? "Nome aggiornato." : "Percorso salvato sul dispositivo.");
    await openTripDetail(trip.id);
  } catch (error) {
    showToast(error.message || "Salvataggio non riuscito.", "error");
  } finally {
    button.disabled = false;
  }
}

function percentage(meters, total) {
  return total > 0 ? Math.round((meters / total) * 100) : 0;
}

async function openTripDetail(id) {
  const trip = await storage.getTrip(id);
  if (!trip) {
    showToast("Percorso non trovato.", "error");
    return;
  }
  state.currentTrip = trip;
  showView("detail");
  $("#detail-title").textContent = trip.name;
  $("#detail-date").textContent = formatDate(trip.startedAt);
  const stats = trip.stats || {};
  $("#detail-metrics").innerHTML = `
    <div class="detail-metric"><small>Distanza</small><strong>${formatDistance(stats.distanceMeters || 0)}</strong></div>
    <div class="detail-metric"><small>Durata</small><strong>${formatDuration(stats.durationSeconds || 0)}</strong></div>
    <div class="detail-metric"><small>Velocità media</small><strong>${Math.round(stats.averageSpeedKmh || 0)} km/h</strong></div>
    <div class="detail-metric"><small>Copertura</small><strong>${stats.coveragePercent || 0}%</strong></div>`;
  const average = Number.isFinite(stats.averageRoughness) ? stats.averageRoughness : null;
  $("#detail-average").textContent = average == null ? "—" : `${average}/100`;
  $("#detail-average").style.background = average == null ? UNKNOWN_LEVEL.color : scoreColor(average);

  const total = Math.max(1, stats.distanceMeters || 0);
  $("#quality-bar").innerHTML = ROUGHNESS_LEVELS.map((level) => {
    const value = stats.distributionMeters?.[level.key] || 0;
    return `<span style="width:${percentage(value, total)}%;background:${level.color}" title="${level.label}"></span>`;
  }).join("");
  $("#quality-legend").innerHTML = ROUGHNESS_LEVELS.map((level) => {
    const value = stats.distributionMeters?.[level.key] || 0;
    return `<span class="legend-item"><i style="background:${level.color}"></i><span>${level.label}</span><b>${percentage(value, total)}%</b></span>`;
  }).join("");
  const notes = [];
  if (trip.quality?.demo) notes.push("Questo percorso usa dati simulati: serve soltanto per provare l’interfaccia.");
  else notes.push("L’indice è sperimentale e relativo alla tua auto, al tuo iPhone e alla posizione scelta.");
  if ((stats.coveragePercent || 0) < 70) notes.push("Parte del percorso non è stata valutata per velocità bassa, GPS debole o dati insufficienti.");
  if (!trip.exportedAt) notes.push("Il percorso esiste solo su questo dispositivo: esportalo per crearne una copia.");
  $("#detail-quality-note").textContent = notes.join(" ");

  state.detailMap?.destroy();
  state.detailMap = new RouteMap($("#detail-map"), { interactive: true });
  state.detailMap.setSegments(trip.segments || [], { fit: true });
  state.detailMap.invalidateSize();
}

async function handleExport(kind) {
  if (!state.currentTrip) return;
  const button = $(`#export-${kind}`);
  const originalDisabled = button.disabled;
  button.disabled = true;
  try {
    let outcome;
    if (kind === "html") outcome = await exportHtml(state.currentTrip);
    if (kind === "geojson") outcome = await exportGeoJson(state.currentTrip);
    if (kind === "raw") {
      showToast("Preparazione dei dati grezzi…");
      const chunks = await storage.getChunks(state.currentTrip.id);
      outcome = await exportRawJson(state.currentTrip, chunks);
    }
    if (outcome !== "cancelled") {
      state.currentTrip.exportedAt = new Date().toISOString();
      await storage.putTrip(state.currentTrip);
      await refreshTrips();
      closeDialog("export-dialog");
      showToast("File pronto. Scegli dove salvarlo o condividerlo.");
    }
  } catch (error) {
    showToast(error.message || "Esportazione non riuscita.", "error");
  } finally {
    button.disabled = originalDisabled;
  }
}

function bindRecorderEvents() {
  recorder.addEventListener("position", ({ detail }) => {
    if (!recorder.active) return;
    if (detail.segment) state.recordingMap?.addSegment(detail.segment);
    state.recordingMap?.setPosition(detail.point, { follow: true });
    updateLiveTrip(detail.trip, detail.segment);
    const accuracy = detail.point.accuracy;
    const pill = $("#gps-pill");
    if (accuracy <= 15) pill.textContent = `GPS preciso · ±${Math.round(accuracy)} m`;
    else if (accuracy <= 35) pill.textContent = `GPS buono · ±${Math.round(accuracy)} m`;
    else pill.textContent = `GPS debole · ±${Math.round(accuracy)} m`;
  });

  recorder.addEventListener("motion", ({ detail }) => {
    if (!recorder.active) return;
    const message = $("#sensor-message");
    const copy = $("#sensor-message span:last-child");
    if (!detail.placementOk) {
      message.classList.add("sensor-warning");
      copy.textContent = "Telefono inclinato o spostato: rimettilo piatto solo a veicolo fermo.";
    } else if (detail.sampleRateHz && detail.sampleRateHz < 30) {
      message.classList.add("sensor-warning");
      copy.textContent = `Sensore rallentato · ${Math.round(detail.sampleRateHz)} Hz`;
    } else if (detail.sampleRateHz) {
      message.classList.remove("sensor-warning");
      copy.textContent = `Sensore attivo · ${Math.round(detail.sampleRateHz)} Hz`;
    }
  });

  recorder.addEventListener("gps-error", ({ detail }) => {
    $("#gps-pill").textContent = "Segnale GPS assente";
    showToast(detail.message, "error");
  });

  recorder.addEventListener("wake-lock", ({ detail }) => {
    $("#recording-substatus").textContent = detail.active
      ? "Schermo attivo · non cambiare app"
      : "Mantieni lo schermo acceso e l’app in primo piano";
  });

  recorder.addEventListener("visibility-gap", ({ detail }) => {
    if (!detail.hidden) showToast("Registrazione ripresa. Il tratto interrotto resterà non valutato.");
  });
}

function bindUiEvents() {
  document.addEventListener("click", async (event) => {
    const viewLink = event.target.closest("[data-view-link]");
    if (viewLink) {
      event.preventDefault();
      showView(viewLink.dataset.viewLink);
      return;
    }
    const tripLink = event.target.closest("[data-trip-id]");
    if (tripLink) {
      await openTripDetail(tripLink.dataset.tripId);
      return;
    }
    const recover = event.target.closest("[data-recover-id]");
    if (recover) {
      const trip = await storage.getTrip(recover.dataset.recoverId);
      if (trip) openNameDialog(trip, "save");
      return;
    }
    const closer = event.target.closest("[data-close-dialog]");
    if (closer) closeDialog(closer.dataset.closeDialog);
  });

  $("#start-recording").addEventListener("click", () => startRecording(false));
  $("#start-demo").addEventListener("click", () => startRecording(true));
  $("#request-stop").addEventListener("click", () => openDialog("stop-dialog"));
  $("#confirm-stop").addEventListener("click", async () => {
    const button = $("#confirm-stop");
    button.disabled = true;
    try {
      const trip = await recorder.stop();
      clearInterval(state.clockTimer);
      closeDialog("stop-dialog");
      openNameDialog(trip, "save");
    } catch (error) {
      showToast(error.message || "Impossibile terminare la registrazione.", "error");
    } finally {
      button.disabled = false;
    }
  });

  $("#name-form").addEventListener("submit", (event) => {
    event.preventDefault();
    savePendingTrip();
  });
  $("#cancel-rename").addEventListener("click", () => closeDialog("name-dialog"));
  $("#trip-search").addEventListener("input", renderArchive);
  $("#header-help").addEventListener("click", () => openDialog("onboarding-dialog"));
  $("#complete-onboarding").addEventListener("click", async () => {
    await storage.setSetting("onboardingComplete", true);
    closeDialog("onboarding-dialog");
  });

  $("#detail-back").addEventListener("click", () => {
    state.detailMap?.destroy();
    state.detailMap = null;
    showView("archive");
  });
  $("#rename-trip").addEventListener("click", () => {
    if (state.currentTrip) openNameDialog(state.currentTrip, "rename");
  });
  $("#open-export").addEventListener("click", () => openDialog("export-dialog"));
  $("#export-html").addEventListener("click", () => handleExport("html"));
  $("#export-geojson").addEventListener("click", () => handleExport("geojson"));
  $("#export-raw").addEventListener("click", () => handleExport("raw"));
  $("#delete-trip").addEventListener("click", () => openDialog("delete-dialog"));
  $("#confirm-delete").addEventListener("click", async () => {
    if (!state.currentTrip) return;
    const button = $("#confirm-delete");
    button.disabled = true;
    try {
      await storage.deleteTrip(state.currentTrip.id);
      state.currentTrip = null;
      state.detailMap?.destroy();
      state.detailMap = null;
      closeDialog("delete-dialog");
      await refreshTrips();
      showView("archive");
      showToast("Percorso eliminato.");
    } catch (error) {
      showToast(error.message || "Eliminazione non riuscita.", "error");
    } finally {
      button.disabled = false;
    }
  });
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || !globalThis.isSecureContext) return;
  try {
    await navigator.serviceWorker.register("./sw.js");
  } catch {
    // L'app resta utilizzabile online anche se la cache offline non è disponibile.
  }
}

async function initialize() {
  bindUiEvents();
  bindRecorderEvents();
  renderDeviceStatus();
  await storage.open();
  state.storageReady = true;
  await repairInterruptedTrips();
  await refreshTrips();
  const onboardingComplete = await storage.getSetting("onboardingComplete", false);
  if (!onboardingComplete) openDialog("onboarding-dialog");
  registerServiceWorker();
}

initialize().catch((error) => {
  console.error(error);
  showToast("Non è stato possibile inizializzare l’archivio locale.", "error");
});

