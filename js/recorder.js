import { RECORDER_CONFIG, levelForScore } from "./constants.js";
import { RoughnessEstimator, summarizeSegments } from "./roughness.js";
import { haversineMeters, makeId } from "./utils.js";

const MOTION_COLUMNS = [
  "timestamp",
  "includingGravityX",
  "includingGravityY",
  "includingGravityZ",
  "linearX",
  "linearY",
  "linearZ",
  "rotationAlpha",
  "rotationBeta",
  "rotationGamma",
  "vertical",
  "filtered",
  "eventInterval",
];

const GPS_COLUMNS = [
  "timestamp",
  "latitude",
  "longitude",
  "accuracy",
  "altitude",
  "altitudeAccuracy",
  "speed",
  "heading",
];

function numeric(value) {
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function eventEpochTimestamp(event) {
  if (Number.isFinite(event.timeStamp) && Number.isFinite(performance.timeOrigin)) {
    return performance.timeOrigin + event.timeStamp;
  }
  return Date.now();
}

function positionPromise(options) {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

function geolocationMessage(error) {
  if (error?.code === 1) return "Permesso posizione negato. Abilitalo nelle impostazioni di Safari.";
  if (error?.code === 2) return "Posizione non disponibile. Spostati in un punto con vista del cielo e riprova.";
  if (error?.code === 3) return "Il GPS non ha risposto in tempo. Riprova prima di partire.";
  return "Non è stato possibile attivare la posizione.";
}

export class TripRecorder extends EventTarget {
  constructor(storage, config = {}) {
    super();
    this.storage = storage;
    this.config = { ...RECORDER_CONFIG, ...config };
    this.estimator = new RoughnessEstimator(this.config);
    this.resetRuntime();
  }

  resetRuntime() {
    this.trip = null;
    this.motionBuffer = [];
    this.gpsBuffer = [];
    this.motionSequence = 0;
    this.gpsSequence = 0;
    this.lastMotionFlush = Date.now();
    this.lastSnapshot = 0;
    this.pendingWrites = new Set();
    this.motionHandler = null;
    this.visibilityHandler = null;
    this.gpsWatchId = null;
    this.demoTimers = [];
    this.wakeLock = null;
    this.lastGpsPoint = null;
    this.smoothedScore = null;
    this.active = false;
    this.demo = false;
  }

  emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  async preparePermissions() {
    if (!globalThis.isSecureContext) {
      throw new Error("Per usare sensori e GPS, apri l’app da un indirizzo HTTPS.");
    }
    if (!("DeviceMotionEvent" in globalThis)) {
      throw new Error("Il sensore di movimento non è disponibile in questo browser.");
    }
    if (!navigator.geolocation) {
      throw new Error("La geolocalizzazione non è disponibile in questo browser.");
    }

    if (typeof DeviceMotionEvent.requestPermission === "function") {
      const permission = await DeviceMotionEvent.requestPermission();
      if (permission !== "granted") {
        throw new Error("Permesso Movimento e orientamento negato.");
      }
    }

    try {
      return await positionPromise({
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 15_000,
      });
    } catch (error) {
      throw new Error(geolocationMessage(error));
    }
  }

  async start({ demo = false, initialPosition = null } = {}) {
    if (this.active) throw new Error("Una registrazione è già attiva.");
    this.resetRuntime();
    this.estimator.reset();
    this.active = true;
    this.demo = demo;
    const startedAt = new Date().toISOString();
    this.trip = {
      id: makeId(),
      name: null,
      createdAt: startedAt,
      startedAt,
      endedAt: null,
      status: "recording",
      algorithmVersion: "rrs-live-0.1.0",
      deviceProfile: "iPhone 12 Pro",
      vehicleProfile: "personal-car-v1",
      placement: "screen-up-top-right",
      points: [],
      segments: [],
      gaps: [],
      stats: summarizeSegments([], startedAt, null),
      quality: {
        motionSamples: 0,
        gpsPoints: 0,
        sensorGaps: 0,
        visibilityInterruptions: 0,
        demo,
      },
      rawDataStored: true,
      exportedAt: null,
    };
    await this.storage.putTrip(this.trip);

    if (demo) {
      this.startDemo();
    } else {
      this.startMotion();
      this.startGps(initialPosition);
      this.visibilityHandler = () => this.handleVisibilityChange();
      document.addEventListener("visibilitychange", this.visibilityHandler);
      await this.acquireWakeLock();
    }

    this.emit("started", { trip: this.trip, demo });
    return this.trip;
  }

  startMotion() {
    this.motionHandler = (event) => {
      this.processMotion({
        timestamp: eventEpochTimestamp(event),
        includingGravity: event.accelerationIncludingGravity,
        linearAcceleration: event.acceleration,
        rotationRate: event.rotationRate,
        interval: numeric(event.interval),
      });
    };
    window.addEventListener("devicemotion", this.motionHandler, { passive: true });
  }

  startGps(initialPosition = null) {
    if (initialPosition) this.processPosition(initialPosition);
    this.gpsWatchId = navigator.geolocation.watchPosition(
      (position) => this.processPosition(position),
      (error) => this.emit("gps-error", { message: geolocationMessage(error), error }),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
    );
  }

  processMotion({ timestamp, includingGravity, linearAcceleration, rotationRate, interval }) {
    if (!this.active || !includingGravity) return;
    const result = this.estimator.addSample({ timestamp, includingGravity, linearAcceleration });
    if (!result) return;

    const x = numeric(includingGravity.x);
    const y = numeric(includingGravity.y);
    const z = numeric(includingGravity.z);
    const linear = linearAcceleration || {};
    const rotation = rotationRate || {};
    this.motionBuffer.push([
      timestamp,
      x,
      y,
      z,
      numeric(linear.x),
      numeric(linear.y),
      numeric(linear.z),
      numeric(rotation.alpha),
      numeric(rotation.beta),
      numeric(rotation.gamma),
      result.vertical,
      result.filtered,
      interval,
    ]);
    this.trip.quality.motionSamples += 1;

    const gravityNorm = Math.hypot(...result.gravity) || 1;
    const orientationRatio = Math.abs(result.gravity[2]) / gravityNorm;
    const metrics = this.estimator.metrics(timestamp);
    this.emit("motion", {
      metrics,
      sampleRateHz: metrics?.sampleRateHz ?? null,
      orientationRatio,
      placementOk: orientationRatio >= 0.8,
    });

    if (Date.now() - this.lastMotionFlush >= this.config.rawChunkMs) {
      this.flushMotion();
    }
  }

  processPosition(position) {
    if (!this.active || !position?.coords) return;
    const point = {
      timestamp: numeric(position.timestamp) ?? Date.now(),
      latitude: numeric(position.coords.latitude),
      longitude: numeric(position.coords.longitude),
      accuracy: numeric(position.coords.accuracy),
      altitude: numeric(position.coords.altitude),
      altitudeAccuracy: numeric(position.coords.altitudeAccuracy),
      speed: numeric(position.coords.speed),
      heading: numeric(position.coords.heading),
    };
    if (!Number.isFinite(point.latitude) || !Number.isFinite(point.longitude)) return;

    this.gpsBuffer.push(GPS_COLUMNS.map((column) => point[column]));
    this.trip.quality.gpsPoints += 1;

    const previous = this.lastGpsPoint;
    let derivedSpeed = point.speed;
    let segment = null;

    if (previous) {
      const distanceMeters = haversineMeters(
        [previous.latitude, previous.longitude],
        [point.latitude, point.longitude],
      );
      const deltaSeconds = (point.timestamp - previous.timestamp) / 1_000;
      if (!Number.isFinite(derivedSpeed) && deltaSeconds > 0) derivedSpeed = distanceMeters / deltaSeconds;
      const metrics = this.estimator.metrics(point.timestamp);
      const rawScore = this.estimator.score(metrics, derivedSpeed);
      if (Number.isFinite(rawScore)) {
        this.smoothedScore = this.smoothedScore == null
          ? rawScore
          : Math.round(0.4 * this.smoothedScore + 0.6 * rawScore);
      }

      const reasons = [];
      if (point.accuracy > this.config.maximumGpsAccuracyMeters || previous.accuracy > this.config.maximumGpsAccuracyMeters) {
        reasons.push("GPS_POOR");
      }
      if (deltaSeconds <= 0 || deltaSeconds > this.config.maximumGapSeconds) reasons.push("GPS_GAP");
      if (distanceMeters > this.config.maximumSegmentMeters) reasons.push("GPS_JUMP");
      if (Number.isFinite(derivedSpeed) && derivedSpeed > 55) reasons.push("GPS_JUMP");
      if (!Number.isFinite(rawScore)) reasons.push("LOW_SPEED_OR_INSUFFICIENT_SAMPLES");

      const reliableGeometry = !reasons.some((reason) => ["GPS_POOR", "GPS_GAP", "GPS_JUMP"].includes(reason));
      const score = reliableGeometry && Number.isFinite(rawScore) ? this.smoothedScore : null;
      segment = {
        index: this.trip.segments.length,
        start: [previous.latitude, previous.longitude],
        end: [point.latitude, point.longitude],
        startedAt: new Date(previous.timestamp).toISOString(),
        endedAt: new Date(point.timestamp).toISOString(),
        distanceMeters,
        roughness: score,
        rawRoughness: rawScore,
        level: levelForScore(score).key,
        speedKmh: Number.isFinite(derivedSpeed) ? derivedSpeed * 3.6 : null,
        gpsAccuracyMeters: Math.max(previous.accuracy || 0, point.accuracy || 0),
        metrics: metrics ? {
          rms: metrics.rms,
          p95: metrics.p95,
          peak: metrics.peak,
          sampleRateHz: metrics.sampleRateHz,
          sampleCount: metrics.sampleCount,
        } : null,
        reliable: reliableGeometry,
        qualityFlags: reasons,
      };
      this.trip.segments.push(segment);
    }

    const routePoint = { ...point, speed: derivedSpeed, roughness: segment?.roughness ?? null };
    this.trip.points.push(routePoint);
    this.lastGpsPoint = routePoint;
    this.trip.stats = summarizeSegments(this.trip.segments, this.trip.startedAt, new Date().toISOString());
    this.emit("position", { point: routePoint, segment, trip: this.trip });

    if (Date.now() - this.lastSnapshot >= this.config.snapshotMs) this.saveSnapshot();
    if (this.gpsBuffer.length >= 10) this.flushGps();
  }

  queueWrite(promise) {
    this.pendingWrites.add(promise);
    promise.finally(() => this.pendingWrites.delete(promise));
  }

  flushMotion() {
    if (!this.motionBuffer.length || !this.trip) return;
    const rows = this.motionBuffer.splice(0);
    const sequence = this.motionSequence++;
    this.lastMotionFlush = Date.now();
    this.queueWrite(this.storage.saveChunk(this.trip.id, "motion", sequence, rows, MOTION_COLUMNS));
  }

  flushGps() {
    if (!this.gpsBuffer.length || !this.trip) return;
    const rows = this.gpsBuffer.splice(0);
    const sequence = this.gpsSequence++;
    this.queueWrite(this.storage.saveChunk(this.trip.id, "gps", sequence, rows, GPS_COLUMNS));
  }

  saveSnapshot() {
    if (!this.trip) return;
    this.lastSnapshot = Date.now();
    this.queueWrite(this.storage.putTrip(this.trip));
  }

  async acquireWakeLock() {
    if (!("wakeLock" in navigator) || document.visibilityState !== "visible") {
      this.emit("wake-lock", { active: false, supported: "wakeLock" in navigator });
      return;
    }
    try {
      this.wakeLock = await navigator.wakeLock.request("screen");
      this.wakeLock.addEventListener("release", () => this.emit("wake-lock", { active: false, supported: true }));
      this.emit("wake-lock", { active: true, supported: true });
    } catch (error) {
      this.emit("wake-lock", { active: false, supported: true, error });
    }
  }

  async handleVisibilityChange() {
    if (!this.active || !this.trip) return;
    if (document.visibilityState === "hidden") {
      this.trip.gaps.push({ type: "PAGE_HIDDEN", startedAt: new Date().toISOString(), endedAt: null });
      this.trip.quality.visibilityInterruptions += 1;
      this.flushMotion();
      this.flushGps();
      await this.storage.putTrip(this.trip);
      this.emit("visibility-gap", { hidden: true });
    } else {
      const openGap = [...this.trip.gaps].reverse().find((gap) => gap.type === "PAGE_HIDDEN" && !gap.endedAt);
      if (openGap) openGap.endedAt = new Date().toISOString();
      await this.acquireWakeLock();
      this.emit("visibility-gap", { hidden: false });
    }
  }

  startDemo() {
    const origin = { latitude: 45.46412, longitude: 9.19015 };
    const startTime = Date.now();
    let motionTick = 0;
    let gpsTick = 0;

    const motionTimer = setInterval(() => {
      const timestamp = startTime + motionTick * 20;
      const phase = motionTick / 50;
      const roughZone = Math.floor(phase / 7) % 4;
      const amplitude = [0.16, 0.45, 0.9, 1.65][roughZone];
      const vertical = amplitude * (
        Math.sin(phase * Math.PI * 7) + 0.42 * Math.sin(phase * Math.PI * 19)
      );
      this.processMotion({
        timestamp,
        includingGravity: { x: 0.03, y: -0.05, z: 9.81 + vertical },
        linearAcceleration: { x: 0, y: 0, z: vertical },
        rotationRate: { alpha: 0, beta: 0, gamma: 0 },
        interval: 20,
      });
      motionTick += 1;
    }, 20);

    const gpsTimer = setInterval(() => {
      const timestamp = startTime + gpsTick * 1_000;
      const angle = gpsTick / 24;
      const latitude = origin.latitude + gpsTick * 0.000045 + Math.sin(angle) * 0.00002;
      const longitude = origin.longitude + gpsTick * 0.00007 + Math.cos(angle) * 0.00003;
      this.processPosition({
        timestamp,
        coords: {
          latitude,
          longitude,
          accuracy: 5,
          altitude: 120,
          altitudeAccuracy: 8,
          speed: 7.5,
          heading: 55,
        },
      });
      gpsTick += 1;
    }, 1_000);

    this.demoTimers.push(motionTimer, gpsTimer);
  }

  async stop() {
    if (!this.active || !this.trip) return this.trip;
    this.active = false;
    if (this.motionHandler) window.removeEventListener("devicemotion", this.motionHandler);
    if (this.gpsWatchId != null) navigator.geolocation.clearWatch(this.gpsWatchId);
    if (this.visibilityHandler) document.removeEventListener("visibilitychange", this.visibilityHandler);
    for (const timer of this.demoTimers) clearInterval(timer);
    if (this.wakeLock) await this.wakeLock.release().catch(() => {});

    this.flushMotion();
    this.flushGps();
    await Promise.allSettled([...this.pendingWrites]);

    this.trip.endedAt = new Date().toISOString();
    this.trip.status = "awaiting-name";
    this.trip.stats = summarizeSegments(this.trip.segments, this.trip.startedAt, this.trip.endedAt);
    await this.storage.putTrip(this.trip);
    this.emit("stopped", { trip: this.trip });
    return this.trip;
  }

  async finalize(name) {
    if (!this.trip) throw new Error("Nessun percorso da salvare.");
    this.trip.name = String(name || "Percorso senza nome").trim();
    this.trip.status = "completed";
    await this.storage.putTrip(this.trip);
    this.emit("finalized", { trip: this.trip });
    return this.trip;
  }
}

