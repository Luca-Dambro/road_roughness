import { ROUGHNESS_LEVELS, UNKNOWN_LEVEL, levelForScore } from "./constants.js";
import { escapeHtml, formatDate, formatDistance, formatDuration, slugify } from "./utils.js";

export function tripToGeoJson(trip) {
  return {
    type: "FeatureCollection",
    name: trip.name,
    properties: {
      id: trip.id,
      startedAt: trip.startedAt,
      endedAt: trip.endedAt,
      algorithmVersion: trip.algorithmVersion,
      averageRoughness: trip.stats?.averageRoughness,
    },
    features: (trip.segments || []).map((segment) => {
      const level = levelForScore(segment.roughness);
      return {
        type: "Feature",
        properties: {
          index: segment.index,
          roughness: segment.roughness,
          rawRoughness: segment.rawRoughness,
          level: level.key,
          label: level.label,
          stroke: segment.reliable === false ? UNKNOWN_LEVEL.color : level.color,
          distanceMeters: segment.distanceMeters,
          speedKmh: segment.speedKmh,
          gpsAccuracyMeters: segment.gpsAccuracyMeters,
          reliable: segment.reliable,
          qualityFlags: segment.qualityFlags,
          rms: segment.metrics?.rms ?? null,
          p95: segment.metrics?.p95 ?? null,
          peak: segment.metrics?.peak ?? null,
        },
        geometry: {
          type: "LineString",
          coordinates: [
            [segment.start[1], segment.start[0]],
            [segment.end[1], segment.end[0]],
          ],
        },
      };
    }),
  };
}

function distributionMarkup(trip) {
  const total = Math.max(1, trip.stats?.distanceMeters || 0);
  return ROUGHNESS_LEVELS.map((level) => {
    const meters = trip.stats?.distributionMeters?.[level.key] || 0;
    const percent = Math.round((meters / total) * 100);
    return `<div class="legend-row"><i style="background:${level.color}"></i><span>${level.label}</span><b>${percent}%</b></div>`;
  }).join("");
}

export function createRouteHtml(trip) {
  const geoJson = tripToGeoJson(trip);
  const serialized = JSON.stringify(geoJson).replaceAll("<", "\\u003c");
  const safeName = escapeHtml(trip.name);
  const average = Number.isFinite(trip.stats?.averageRoughness) ? trip.stats.averageRoughness : "—";

  return `<!doctype html>
<html lang="it">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <title>${safeName} · Road Roughness</title>
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">
  <style>
    *{box-sizing:border-box}body{margin:0;background:#f4f6f9;color:#111827;font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}main{max-width:1100px;margin:auto;padding:24px}.head{display:flex;justify-content:space-between;gap:24px;align-items:end;margin-bottom:20px}h1{font-size:clamp(25px,5vw,44px);letter-spacing:-.04em;margin:0}.date{color:#667085;margin-top:6px}.score{text-align:center;background:#111827;color:#fff;border-radius:20px;padding:13px 22px}.score b{display:block;font-size:30px}.grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(240px,1fr);gap:16px}.card{background:#fff;border:1px solid #e5e7eb;border-radius:24px;box-shadow:0 12px 34px #0f172a0c;overflow:hidden}#map{height:min(67vh,680px);background:#e9eef5}.side{padding:20px}.stat-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:22px}.stat{padding:14px;background:#f7f8fa;border-radius:16px}.stat small{display:block;color:#667085}.stat b{display:block;font-size:18px;margin-top:3px}.legend-row{display:grid;grid-template-columns:14px 1fr auto;gap:10px;align-items:center;padding:7px 0}.legend-row i{width:12px;height:12px;border-radius:50%}.note{color:#667085;font-size:13px;margin-top:22px}.fallback{display:none;width:100%;height:100%} .fallback line{stroke-width:9;stroke-linecap:round} @media(max-width:750px){main{padding:14px}.head{align-items:start}.grid{grid-template-columns:1fr}.score{padding:9px 16px}#map{height:55vh}}
  </style>
</head>
<body>
<main>
  <header class="head"><div><h1>${safeName}</h1><div class="date">${escapeHtml(formatDate(trip.startedAt))}</div></div><div class="score"><b>${average}</b><span>indice medio / 100</span></div></header>
  <div class="grid">
    <section class="card"><div id="map"></div></section>
    <aside class="card side">
      <div class="stat-grid">
        <div class="stat"><small>Distanza</small><b>${formatDistance(trip.stats?.distanceMeters)}</b></div>
        <div class="stat"><small>Durata</small><b>${formatDuration(trip.stats?.durationSeconds)}</b></div>
        <div class="stat"><small>Velocità media</small><b>${Math.round(trip.stats?.averageSpeedKmh || 0)} km/h</b></div>
        <div class="stat"><small>Copertura indice</small><b>${trip.stats?.coveragePercent || 0}%</b></div>
      </div>
      <h2>Qualità del percorso</h2>
      ${distributionMarkup(trip)}
      <p class="note">Indice sperimentale relativo a questo telefono, questa auto e questa posizione del dispositivo. La mappa di base richiede una connessione Internet; la traccia è incorporata nel file.</p>
    </aside>
  </div>
</main>
<script>window.ROUTE_DATA=${serialized};</script>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<script>
  const data=window.ROUTE_DATA;
  const features=data.features||[];
  const mapElement=document.getElementById('map');
  function staticFallback(){
    const coords=features.flatMap(f=>f.geometry.coordinates);
    if(!coords.length){mapElement.innerHTML='<p style="padding:24px">Nessun punto GPS disponibile.</p>';return}
    const xs=coords.map(c=>c[0]),ys=coords.map(c=>c[1]);
    const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys),w=900,h=560,p=40;
    const project=c=>[p+(c[0]-minX)/Math.max(.000001,maxX-minX)*(w-p*2),p+(maxY-c[1])/Math.max(.000001,maxY-minY)*(h-p*2)];
    const lines=features.map(f=>{const a=project(f.geometry.coordinates[0]),b=project(f.geometry.coordinates[1]);return '<line x1="'+a[0]+'" y1="'+a[1]+'" x2="'+b[0]+'" y2="'+b[1]+'" stroke="'+f.properties.stroke+'"/>'}).join('');
    mapElement.innerHTML='<svg viewBox="0 0 '+w+' '+h+'" style="width:100%;height:100%;background:#e9eef5">'+lines+'</svg>';
  }
  if(window.L&&features.length){
    const map=L.map('map');
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'}).addTo(map);
    const group=L.featureGroup();
    features.forEach(f=>{const c=f.geometry.coordinates;const p=f.properties;const line=L.polyline([[c[0][1],c[0][0]],[c[1][1],c[1][0]]],{color:p.stroke,weight:7,opacity:.96,dashArray:p.reliable===false?'5 7':null}).bindPopup('<b>'+p.label+'</b><br>Indice: '+(p.roughness??'—')+'/100<br>Velocità: '+Math.round(p.speedKmh||0)+' km/h');group.addLayer(line)});
    group.addTo(map);map.fitBounds(group.getBounds(),{padding:[25,25],maxZoom:17});
  }else staticFallback();
</script>
</body></html>`;
}

export async function shareOrDownload(blob, filename, title = filename) {
  const file = new File([blob], filename, { type: blob.type, lastModified: Date.now() });
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return "shared";
    } catch (error) {
      if (error?.name === "AbortError") return "cancelled";
      // Se la condivisione file fallisce, prosegue con il download classico.
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2_000);
  return "downloaded";
}

export async function exportHtml(trip) {
  const blob = new Blob([createRouteHtml(trip)], { type: "text/html;charset=utf-8" });
  return shareOrDownload(blob, `${slugify(trip.name)}.html`, trip.name);
}

export async function exportGeoJson(trip) {
  const blob = new Blob([JSON.stringify(tripToGeoJson(trip), null, 2)], {
    type: "application/geo+json;charset=utf-8",
  });
  return shareOrDownload(blob, `${slugify(trip.name)}.geojson`, trip.name);
}

export async function exportRawJson(trip, chunks) {
  const payload = {
    format: "road-roughness-raw-v1",
    exportedAt: new Date().toISOString(),
    trip,
    chunks,
  };
  const blob = new Blob([JSON.stringify(payload)], { type: "application/json;charset=utf-8" });
  return shareOrDownload(blob, `${slugify(trip.name)}-dati-grezzi.json`, `${trip.name} · dati grezzi`);
}
