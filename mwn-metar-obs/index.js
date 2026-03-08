/**
 * MWN Surface Observations (METAR) Ingest
 * ─────────────────────────────────────────────────────────
 * Polls IEM for decoded METAR observations across the
 * mid-Atlantic region, serves as GeoJSON.
 *
 * Endpoints:
 *   GET /obs                 → all stations (GeoJSON)
 *   GET /obs/md              → Maryland stations only
 *   GET /obs/:stationId      → single station (e.g., KBWI)
 *   GET /status              → service health
 *
 * Deploy: Render Web Service, Node 18+
 */

const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());

const PORT = process.env.PORT || 3003;
const POLL_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

// ─── IEM ASOS/METAR Networks ───────────────────────────────
// Pull MD + surrounding states for full mid-Atlantic coverage
const NETWORKS = ['MD_ASOS', 'VA_ASOS', 'PA_ASOS', 'DE_ASOS', 'WV_ASOS', 'DC_ASOS', 'NJ_ASOS'];
const IEM_BASE = 'https://mesonet.agron.iastate.edu/geojson/network';

// Maryland station IDs for filtering
const MD_STATIONS = new Set([
  'KBWI', 'KDCA', 'KIAD', 'KSBY', 'KHGR', 'KFDK', 'KMTN',
  'KGAI', 'KADW', 'KNAK', 'KNHK', 'KOXB', 'KESN', 'KCGS',
  'KFME', 'KAPG', 'KMRB', 'W29', 'W50', '2W6', 'ANP',
]);

// ─── Wind chill / heat index helpers ───────────────────────
function windChill(tempF, windMph) {
  if (tempF > 50 || windMph < 3) return null;
  return 35.74 + 0.6215 * tempF - 35.75 * Math.pow(windMph, 0.16) + 0.4275 * tempF * Math.pow(windMph, 0.16);
}

function heatIndex(tempF, rh) {
  if (tempF < 80 || rh == null) return null;
  let hi = -42.379 + 2.04901523 * tempF + 10.14333127 * rh
    - 0.22475541 * tempF * rh - 0.00683783 * tempF * tempF
    - 0.05481717 * rh * rh + 0.00122874 * tempF * tempF * rh
    + 0.00085282 * tempF * rh * rh - 0.00000199 * tempF * tempF * rh * rh;
  return hi;
}

function compassDir(degrees) {
  if (degrees == null) return '';
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
    'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return dirs[Math.round(degrees / 22.5) % 16];
}

// ─── State ─────────────────────────────────────────────────
let obsCache = { type: 'FeatureCollection', features: [] };
let lastFetch = null;
let fetchCount = 0;
let errorCount = 0;

// ─── Fetch observations ────────────────────────────────────
async function fetchObs() {
  const allFeatures = [];

  const fetches = NETWORKS.map(async (network) => {
    try {
      const url = `${IEM_BASE}/${network}.geojson`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      for (const f of (data.features || [])) {
        const p = f.properties || {};
        const tempF = p.tmpf != null ? parseFloat(p.tmpf) : null;
        const dewF = p.dwpf != null ? parseFloat(p.dwpf) : null;
        const windMph = p.sknt != null ? parseFloat(p.sknt) * 1.15078 : null;
        const gustMph = p.gust != null ? parseFloat(p.gust) * 1.15078 : null;
        const rh = (tempF != null && dewF != null)
          ? Math.round(100 * Math.exp((17.625 * ((dewF - 32) / 1.8)) / (243.04 + ((dewF - 32) / 1.8))) /
              Math.exp((17.625 * ((tempF - 32) / 1.8)) / (243.04 + ((tempF - 32) / 1.8))))
          : null;

        const wc = (tempF != null && windMph != null) ? windChill(tempF, windMph) : null;
        const hi = (tempF != null && rh != null) ? heatIndex(tempF, rh) : null;
        const feelsLike = wc != null ? Math.round(wc) : hi != null ? Math.round(hi) : null;

        allFeatures.push({
          type: 'Feature',
          geometry: f.geometry,
          properties: {
            stationId: p.station || p.id || '',
            stationName: p.sname || p.name || '',
            network,
            state: network.replace('_ASOS', ''),
            isMD: MD_STATIONS.has(p.station || ''),
            // Temperature
            tempF: tempF != null ? Math.round(tempF) : null,
            tempC: tempF != null ? Math.round((tempF - 32) * 5 / 9) : null,
            dewpointF: dewF != null ? Math.round(dewF) : null,
            relativeHumidity: rh,
            feelsLikeF: feelsLike,
            // Wind
            windDir: p.drct != null ? parseFloat(p.drct) : null,
            windDirCompass: compassDir(p.drct != null ? parseFloat(p.drct) : null),
            windSpeedMph: windMph != null ? Math.round(windMph) : null,
            windGustMph: gustMph != null ? Math.round(gustMph) : null,
            windSpeedKts: p.sknt != null ? parseFloat(p.sknt) : null,
            // Pressure / precip / sky
            altimeter: p.alti != null ? parseFloat(p.alti) : null,
            visibility: p.vsby != null ? parseFloat(p.vsby) : null,
            skyCondition: p.skyc1 || '',
            skyCoverage: [p.skyc1, p.skyc2, p.skyc3, p.skyc4].filter(Boolean).join(', '),
            wxCodes: p.wxcodes || p.presentwx || '',
            precip1hr: p.p01i != null ? parseFloat(p.p01i) : null,
            // Time
            observationTime: p.local_valid || p.utc_valid || '',
            rawMETAR: p.raw || '',
          },
        });
      }
    } catch (err) {
      console.error(`[MWN-METAR] Error fetching ${network}: ${err.message}`);
      errorCount++;
    }
  });

  await Promise.allSettled(fetches);

  obsCache = {
    type: 'FeatureCollection',
    features: allFeatures,
    _mwn_fetched: new Date().toISOString(),
    _mwn_totalStations: allFeatures.length,
    _mwn_mdStations: allFeatures.filter(f => f.properties.isMD).length,
  };

  lastFetch = new Date().toISOString();
  fetchCount++;
  console.log(`[MWN-METAR] Poll #${fetchCount} — ${allFeatures.length} stations (${obsCache._mwn_mdStations} MD)`);
}

// ─── Routes ────────────────────────────────────────────────
app.get('/obs', (req, res) => res.json(obsCache));

app.get('/obs/md', (req, res) => {
  res.json({
    type: 'FeatureCollection',
    features: obsCache.features.filter(f => f.properties.isMD),
    _mwn_fetched: obsCache._mwn_fetched,
  });
});

app.get('/obs/:stationId', (req, res) => {
  const sid = req.params.stationId.toUpperCase();
  const feature = obsCache.features.find(f => f.properties.stationId === sid);
  if (feature) res.json(feature);
  else res.status(404).json({ error: 'Station not found' });
});

app.get('/status', (req, res) => {
  res.json({
    service: 'mwn-metar-obs',
    status: 'ok',
    lastFetch,
    fetchCount,
    errorCount,
    totalStations: obsCache.features.length,
    mdStations: obsCache._mwn_mdStations || 0,
    networks: NETWORKS,
    pollIntervalMs: POLL_INTERVAL_MS,
  });
});

// ─── Start ─────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`[MWN-METAR] Surface Observations service on port ${PORT}`);
  await fetchObs();
  setInterval(fetchObs, POLL_INTERVAL_MS);
});
