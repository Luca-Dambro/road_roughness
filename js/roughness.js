import { RECORDER_CONFIG, levelForScore } from "./constants.js";
import { clamp } from "./utils.js";

function percentile(values, ratio) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * ratio));
  return sorted[index];
}

export class RoughnessEstimator {
  constructor(config = {}) {
    this.config = { ...RECORDER_CONFIG, ...config };
    this.reset();
  }

  reset() {
    this.gravity = [0, 0, 9.81];
    this.gravityReady = false;
    this.lastTimestamp = null;
    this.lastVertical = 0;
    this.highPassOutput = 0;
    this.lowPassOutput = 0;
    this.samples = [];
  }

  addSample({ timestamp, includingGravity, linearAcceleration = null }) {
    const vector = [
      Number(includingGravity?.x),
      Number(includingGravity?.y),
      Number(includingGravity?.z),
    ];
    if (!Number.isFinite(timestamp) || vector.some((value) => !Number.isFinite(value))) return null;

    if (!this.gravityReady) {
      this.gravity = [...vector];
      this.gravityReady = true;
    }

    let deltaSeconds = this.lastTimestamp == null ? 1 / 60 : (timestamp - this.lastTimestamp) / 1_000;
    deltaSeconds = clamp(deltaSeconds, 1 / 240, 0.25);
    this.lastTimestamp = timestamp;

    const gravityAlpha = 1 - Math.exp(-deltaSeconds / this.config.gravityTimeConstantSeconds);
    for (let index = 0; index < 3; index += 1) {
      this.gravity[index] += gravityAlpha * (vector[index] - this.gravity[index]);
    }

    const gravityNorm = Math.hypot(...this.gravity) || 9.81;
    const gravityDirection = this.gravity.map((value) => value / gravityNorm);
    const linearVector = linearAcceleration && [
      Number(linearAcceleration.x),
      Number(linearAcceleration.y),
      Number(linearAcceleration.z),
    ];
    const hasLinearVector = linearVector && linearVector.every((value) => Number.isFinite(value));
    const dynamicVector = hasLinearVector
      ? linearVector
      : vector.map((value, index) => value - this.gravity[index]);
    const vertical = dynamicVector.reduce(
      (sum, value, index) => sum + value * gravityDirection[index],
      0,
    );

    const highPassRc = 1 / (2 * Math.PI * this.config.highPassHz);
    const highPassAlpha = highPassRc / (highPassRc + deltaSeconds);
    this.highPassOutput = highPassAlpha * (
      this.highPassOutput + vertical - this.lastVertical
    );
    this.lastVertical = vertical;

    const nyquistSafeCutoff = Math.min(this.config.lowPassHz, 0.4 / deltaSeconds);
    const lowPassRc = 1 / (2 * Math.PI * Math.max(1, nyquistSafeCutoff));
    const lowPassAlpha = deltaSeconds / (lowPassRc + deltaSeconds);
    this.lowPassOutput += lowPassAlpha * (this.highPassOutput - this.lowPassOutput);

    this.samples.push({ timestamp, value: this.lowPassOutput });
    const oldestAllowed = timestamp - Math.max(this.config.featureWindowMs * 1.8, 2_500);
    while (this.samples[0]?.timestamp < oldestAllowed) this.samples.shift();

    return {
      vertical,
      filtered: this.lowPassOutput,
      gravity: [...this.gravity],
      deltaSeconds,
    };
  }

  metrics(atTimestamp = this.lastTimestamp) {
    if (!Number.isFinite(atTimestamp)) return null;
    const from = atTimestamp - this.config.featureWindowMs;
    const window = this.samples.filter((sample) => sample.timestamp >= from && sample.timestamp <= atTimestamp);
    if (window.length < 8) return null;

    const absolute = window.map((sample) => Math.abs(sample.value));
    const squareSum = window.reduce((sum, sample) => sum + sample.value ** 2, 0);
    const durationSeconds = Math.max(
      0.001,
      (window.at(-1).timestamp - window[0].timestamp) / 1_000,
    );

    return {
      rms: Math.sqrt(squareSum / window.length),
      p95: percentile(absolute, 0.95),
      peak: Math.max(...absolute),
      sampleRateHz: (window.length - 1) / durationSeconds,
      sampleCount: window.length,
    };
  }

  score(metrics, speedMps) {
    if (!metrics || !Number.isFinite(speedMps) || speedMps < this.config.minimumScoredSpeedMps) {
      return null;
    }

    // Correzione prudente verso una velocità di riferimento di 30 km/h. È volutamente
    // limitata: verrà ricalibrata sui percorsi reali della stessa auto e dello stesso telefono.
    const speedFactor = clamp(
      Math.sqrt(this.config.referenceSpeedMps / clamp(speedMps, 2.8, 22.2)),
      0.72,
      1.55,
    );
    const energy = (0.68 * metrics.rms + 0.32 * (metrics.p95 / 3)) * speedFactor;
    const floor = 0.08;
    const ceiling = 2.2;
    const normalized = Math.log1p(Math.max(0, energy - floor) * 3) /
      Math.log1p((ceiling - floor) * 3);
    return Math.round(clamp(normalized * 100, 0, 100));
  }
}

export function summarizeSegments(segments = [], startedAt, endedAt) {
  const validSegments = segments.filter((segment) => segment.reliable !== false);
  const distanceMeters = validSegments.reduce((sum, segment) => sum + (segment.distanceMeters || 0), 0);
  const scored = validSegments.filter((segment) => Number.isFinite(segment.roughness));
  const scoredDistance = scored.reduce((sum, segment) => sum + (segment.distanceMeters || 0), 0);
  const weightedTotal = scored.reduce(
    (sum, segment) => sum + segment.roughness * (segment.distanceMeters || 0),
    0,
  );
  const distribution = { regular: 0, uneven: 0, rough: 0, "very-rough": 0, unknown: 0 };

  for (const segment of validSegments) {
    const level = levelForScore(segment.roughness);
    distribution[level.key] = (distribution[level.key] || 0) + (segment.distanceMeters || 0);
  }

  const durationSeconds = startedAt && endedAt
    ? Math.max(0, (new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1_000)
    : 0;

  return {
    distanceMeters,
    durationSeconds,
    averageRoughness: scoredDistance > 0 ? Math.round(weightedTotal / scoredDistance) : null,
    scoredDistanceMeters: scoredDistance,
    coveragePercent: distanceMeters > 0 ? Math.round((scoredDistance / distanceMeters) * 100) : 0,
    distributionMeters: distribution,
    averageSpeedKmh: durationSeconds > 0 ? (distanceMeters / durationSeconds) * 3.6 : 0,
  };
}

