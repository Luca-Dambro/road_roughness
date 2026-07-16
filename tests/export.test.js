import test from "node:test";
import assert from "node:assert/strict";

import { createRouteHtml, tripToGeoJson } from "../js/export.js";

const trip = {
  id: "trip-1",
  name: "Casa < Ufficio",
  startedAt: "2026-07-16T10:00:00Z",
  endedAt: "2026-07-16T10:10:00Z",
  algorithmVersion: "test",
  stats: {
    distanceMeters: 25,
    durationSeconds: 600,
    averageRoughness: 42,
    averageSpeedKmh: 15,
    coveragePercent: 100,
    distributionMeters: { regular: 10, uneven: 15, rough: 0, "very-rough": 0 },
  },
  segments: [{
    index: 0,
    start: [45.46, 9.19],
    end: [45.461, 9.191],
    distanceMeters: 25,
    roughness: 42,
    rawRoughness: 40,
    speedKmh: 20,
    gpsAccuracyMeters: 5,
    reliable: true,
    qualityFlags: [],
    metrics: { rms: 0.4, p95: 0.7, peak: 1.1 },
  }],
};

test("GeoJSON inverte correttamente latitudine e longitudine", () => {
  const geoJson = tripToGeoJson(trip);
  assert.deepEqual(geoJson.features[0].geometry.coordinates[0], [9.19, 45.46]);
  assert.equal(geoJson.features[0].properties.roughness, 42);
  assert.equal(geoJson.features[0].properties.stroke, "#EAB308");
});

test("il file HTML incorpora dati e protegge il markup del nome", () => {
  const html = createRouteHtml(trip);
  assert.match(html, /window\.ROUTE_DATA=/);
  assert.match(html, /Casa &lt; Ufficio/);
  assert.match(html, /tile\.openstreetmap\.org/);
  assert.doesNotMatch(html, /<title>Casa < Ufficio/);
});

