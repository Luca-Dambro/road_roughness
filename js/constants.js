export const APP_NAME = "Road Roughness";

export const ROUGHNESS_LEVELS = [
  { min: 0, max: 24, key: "regular", label: "Regolare", color: "#22C55E" },
  { min: 25, max: 49, key: "uneven", label: "Irregolare", color: "#EAB308" },
  { min: 50, max: 74, key: "rough", label: "Dissestata", color: "#F97316" },
  { min: 75, max: 100, key: "very-rough", label: "Molto dissestata", color: "#E11D48" },
];

export const UNKNOWN_LEVEL = {
  key: "unknown",
  label: "Non valutato",
  color: "#94A3B8",
};

export const RECORDER_CONFIG = {
  gravityTimeConstantSeconds: 0.8,
  highPassHz: 1,
  lowPassHz: 15,
  featureWindowMs: 1_500,
  rawChunkMs: 5_000,
  snapshotMs: 5_000,
  minimumScoredSpeedMps: 2.22,
  referenceSpeedMps: 8.33,
  maximumGpsAccuracyMeters: 35,
  maximumGapSeconds: 6,
  maximumSegmentMeters: 120,
};

export function levelForScore(score) {
  if (!Number.isFinite(score)) return UNKNOWN_LEVEL;
  return ROUGHNESS_LEVELS.find((level) => score <= level.max) ?? ROUGHNESS_LEVELS.at(-1);
}
