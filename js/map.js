import { UNKNOWN_LEVEL, levelForScore } from "./constants.js";

const DEFAULT_CENTER = [41.9028, 12.4964];

function popupContent(segment) {
  const level = levelForScore(segment.roughness);
  const score = Number.isFinite(segment.roughness) ? `${Math.round(segment.roughness)}/100` : "Non disponibile";
  const speed = Number.isFinite(segment.speedKmh) ? `${Math.round(segment.speedKmh)} km/h` : "—";
  const accuracy = Number.isFinite(segment.gpsAccuracyMeters) ? `±${Math.round(segment.gpsAccuracyMeters)} m` : "—";
  return `
    <div class="map-popup">
      <strong>${level.label}</strong>
      <span>Indice ${score}</span>
      <span>Velocità ${speed}</span>
      <span>GPS ${accuracy}</span>
    </div>
  `;
}

export class RouteMap {
  constructor(element, { interactive = true, center = DEFAULT_CENTER, zoom = 14 } = {}) {
    this.element = element;
    this.interactive = interactive;
    this.segmentLayers = [];
    this.positionMarker = null;
    this.map = null;

    if (!globalThis.L) {
      this.element.classList.add("map-static-fallback");
      this.renderStatic([]);
      return;
    }

    this.map = L.map(element, {
      center,
      zoom,
      zoomControl: false,
      attributionControl: true,
      dragging: interactive,
      scrollWheelZoom: interactive,
      doubleClickZoom: interactive,
      boxZoom: interactive,
      keyboard: interactive,
      tap: interactive,
    });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(this.map);
    if (interactive) L.control.zoom({ position: "bottomright" }).addTo(this.map);
  }

  invalidateSize() {
    if (this.map) setTimeout(() => this.map.invalidateSize(), 0);
  }

  addSegment(segment, { fit = false } = {}) {
    if (!segment) return;
    if (!this.map) {
      this.renderStatic([...(this.staticSegments || []), segment]);
      return;
    }
    const level = levelForScore(segment.roughness);
    const layer = L.polyline([segment.start, segment.end], {
      color: segment.reliable === false ? UNKNOWN_LEVEL.color : level.color,
      weight: 7,
      opacity: segment.reliable === false ? 0.55 : 0.96,
      dashArray: segment.reliable === false ? "5 7" : null,
      lineCap: "round",
      lineJoin: "round",
    }).addTo(this.map);
    if (this.interactive) layer.bindPopup(popupContent(segment));
    this.segmentLayers.push(layer);
    if (fit) this.fit();
  }

  setSegments(segments = [], { fit = true } = {}) {
    if (!this.map) {
      this.renderStatic(segments);
      return;
    }
    for (const layer of this.segmentLayers) layer.remove();
    this.segmentLayers = [];
    for (const segment of segments) this.addSegment(segment);
    if (fit) this.fit();
  }

  setPosition(point, { follow = false } = {}) {
    if (!point || !this.map) return;
    const latLng = [point.latitude, point.longitude];
    if (!this.positionMarker) {
      this.positionMarker = L.circleMarker(latLng, {
        radius: 8,
        color: "#FFFFFF",
        weight: 3,
        fillColor: "#2563EB",
        fillOpacity: 1,
      }).addTo(this.map);
    } else {
      this.positionMarker.setLatLng(latLng);
    }
    if (follow) this.map.panTo(latLng, { animate: true, duration: 0.4 });
  }

  fit() {
    if (!this.map || !this.segmentLayers.length) return;
    const group = L.featureGroup(this.segmentLayers);
    this.map.fitBounds(group.getBounds(), { padding: [28, 28], maxZoom: 17 });
  }

  renderStatic(segments) {
    this.staticSegments = segments;
    const points = segments.flatMap((segment) => [segment.start, segment.end]);
    if (!points.length) {
      this.element.innerHTML = `
        <div class="map-fallback-message">
          <span aria-hidden="true">⌖</span>
          <strong>Mappa in attesa</strong>
          <small>Il percorso comparirà appena arriva il primo punto GPS.</small>
        </div>`;
      return;
    }

    const lats = points.map((point) => point[0]);
    const lngs = points.map((point) => point[1]);
    const bounds = {
      minLat: Math.min(...lats), maxLat: Math.max(...lats),
      minLng: Math.min(...lngs), maxLng: Math.max(...lngs),
    };
    const width = 900;
    const height = 560;
    const pad = 48;
    const project = ([lat, lng]) => {
      const x = pad + ((lng - bounds.minLng) / Math.max(0.000001, bounds.maxLng - bounds.minLng)) * (width - pad * 2);
      const y = pad + ((bounds.maxLat - lat) / Math.max(0.000001, bounds.maxLat - bounds.minLat)) * (height - pad * 2);
      return [x, y];
    };
    const lines = segments.map((segment) => {
      const [x1, y1] = project(segment.start);
      const [x2, y2] = project(segment.end);
      const color = segment.reliable === false ? UNKNOWN_LEVEL.color : levelForScore(segment.roughness).color;
      const dash = segment.reliable === false ? 'stroke-dasharray="6 8"' : "";
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" ${dash}/>`;
    }).join("");
    this.element.innerHTML = `
      <svg class="static-route" viewBox="0 0 ${width} ${height}" role="img" aria-label="Traccia del percorso">
        <defs><pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M48 0H0V48" fill="none" stroke="#DDE4EE" stroke-width="1"/></pattern></defs>
        <rect width="100%" height="100%" fill="#EEF2F7"/>
        <rect width="100%" height="100%" fill="url(#grid)"/>
        <g fill="none" stroke-width="10" stroke-linecap="round" stroke-linejoin="round">${lines}</g>
      </svg>`;
  }

  destroy() {
    if (this.map) this.map.remove();
    this.map = null;
    this.segmentLayers = [];
  }
}
