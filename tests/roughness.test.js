import test from "node:test";
import assert from "node:assert/strict";

import { RoughnessEstimator, summarizeSegments } from "../js/roughness.js";
import { haversineMeters } from "../js/utils.js";

function feedSignal(estimator, { amplitude, axis = "z", seconds = 3, rate = 60 }) {
  const start = 1_700_000_000_000;
  for (let index = 0; index < seconds * rate; index += 1) {
    const time = index / rate;
    const dynamic = amplitude * (Math.sin(time * Math.PI * 8) + 0.35 * Math.sin(time * Math.PI * 21));
    const gravity = { x: 0, y: 0, z: 0 };
    const linear = { x: 0, y: 0, z: 0 };
    gravity[axis] = 9.81 + dynamic;
    linear[axis] = dynamic;
    estimator.addSample({
      timestamp: start + time * 1_000,
      includingGravity: gravity,
      linearAcceleration: linear,
    });
  }
  return estimator.metrics(start + seconds * 1_000 - 1);
}

test("la distanza Haversine è plausibile", () => {
  const distance = haversineMeters([45.4642, 9.19], [45.4652, 9.19]);
  assert.ok(distance > 110 && distance < 112);
});

test("un segnale più intenso produce RMS e indice maggiori", () => {
  const smoothEstimator = new RoughnessEstimator();
  const roughEstimator = new RoughnessEstimator();
  const smooth = feedSignal(smoothEstimator, { amplitude: 0.18 });
  const rough = feedSignal(roughEstimator, { amplitude: 1.2 });
  assert.ok(rough.rms > smooth.rms * 4);
  assert.ok(roughEstimator.score(rough, 8.33) > smoothEstimator.score(smooth, 8.33));
});

test("la proiezione resta valida quando la gravità è su un asse diverso", () => {
  const zEstimator = new RoughnessEstimator();
  const xEstimator = new RoughnessEstimator();
  const zMetrics = feedSignal(zEstimator, { amplitude: 0.7, axis: "z" });
  const xMetrics = feedSignal(xEstimator, { amplitude: 0.7, axis: "x" });
  assert.ok(Math.abs(zMetrics.rms - xMetrics.rms) < 0.02);
});

test("i tratti a velocità troppo bassa non ricevono un indice", () => {
  const estimator = new RoughnessEstimator();
  const metrics = feedSignal(estimator, { amplitude: 0.8 });
  assert.equal(estimator.score(metrics, 1), null);
});

test("le statistiche sono pesate per distanza", () => {
  const segments = [
    { distanceMeters: 10, roughness: 20, reliable: true },
    { distanceMeters: 30, roughness: 80, reliable: true },
    { distanceMeters: 50, roughness: null, reliable: false },
  ];
  const summary = summarizeSegments(segments, "2026-07-16T10:00:00Z", "2026-07-16T10:01:00Z");
  assert.equal(summary.distanceMeters, 40);
  assert.equal(summary.averageRoughness, 65);
  assert.equal(summary.durationSeconds, 60);
  assert.equal(summary.coveragePercent, 100);
});

