/**
 * MWN AirNow / Air Quality Ingest
 * ─────────────────────────────────────────────────────────
 * Polls AirNow for real-time AQI data and EPA smoke/fire
 * information for the mid-Atlantic region.
 *
 * Endpoints:
 *   GET /aqi                 → current AQI for MD region (GeoJSON)
 *   GET /aqi/forecast        → AQI forecast for MD
 *   GET /smoke               → NOAA HMS smoke plume data
 *   GET /fires               → active fire detections near MD
 *   GET /status              → service health
 *
 * Requires: AIRNOW_API_KEY env variable (free from airnowapi.org)
 * Deploy: Render Web Service, Node 18+
 */

const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());

const PORT = process.env.PORT || 3007;
const POLL_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes

const AIRNOW_API_KEY = process.env.AIRNOW_API_KEY || '';

// ─── AirNow API URLs ──────────────────────────────────────
const AIRNOW_BASE = 'https://www.airnowapi.org/aq';

// Maryland bounding box for area query
const MD_BBOX = {
  west: -79.5, south: 37.9, east: -75.0, north: 39.75,
};

// ─── NOAA HMS (Hazard Mapping System) Smoke ────────────────
// HMS publishes smoke plume polygons as KML — we fetch the GeoJSON conversion
const HMS_SMOKE_URL = 'https://satepsanone.nesdis.noaa.gov/pub/FIRE/web/HMS/Smoke_Polygons/Shapefile/hms_smoke_latest.json';
// Fallback: HMS latest smoke GeoJSON via alternative endpoint
const HMS_SMOKE_FALLBACK = 'https://www.ospo.noaa.gov/data/land/fire/hms_smoke.json';

// ─── Active fire detections (FIRMS/NASA) ───────────────────
// NASA FIRMS provides MODIS/VIIRS fire data
const FIRMS_URL = 'https://firms.modaps.eosdis.nasa.gov/api/area/csv/FIRMS_API_KEY/VIIRS_SNPP_NRT/-79.5,37.9,-75.0,39.75/1';
// Use alternative: NOAA HMS fire detections
const HMS_FIRE_URL = 'https://satepsanone.nesdis.noaa.gov/pub/FIRE/web/HMS/Fire_Points/Shapefile/hms_fire_latest.json';

// ─── AQI color scale (EPA standard) ───────────────────────
const AQI_SCALE = [
  { min: 0,   max: 50,  color: '#00E400', label: 'Good',                    textColor: '#000' },
  { min: 51,  max: 100, color: '#FFFF00', label: 'Moderate',                textColor: '#000' },
  { min: 101, max: 150, color: '#FF7E00', label: 'Unhealthy for Sensitive', textColor: '#000' },
  { min: 151, max: 200, color: '#FF0000', label: 'Unhealthy',               textColor: '#FFF' },
  { min: 201, max: 300, color: '#8F3F97', label: 'Very Unhealthy',          textColor: '#FFF' },
  { min: 301, max: 500, color: '#7E0023', label: 'Hazardous',               textColor: '#FFF' },
];

function classifyAQI(aqi) {
  if (aqi == null) return AQI_SCALE[0];
  for (const level of AQI_SCALE) {
    if (aqi >= level.min && aqi <= level.max) return level;
  }
  return AQI_SCALE[AQI_SCALE.length - 1];
}

// ─── State ─────────────────────────────────────────────────
let aqiCache = { type: 'FeatureCollection', features: [] };
let forecastCache = [];
let smokeCache = { type: 'FeatureCollection', features: [] };
let fireCache = { type: 'FeatureCollection', features: [] };
let lastFetch = null;
let fetchCount = 0;
let errorCount = 0;

// ─── Fetch current AQI ────────────────────────────────────
async function fetchAQI() {
  if (!AIRNOW_API_KEY) {
    console.warn('[MWN-AQI] No AIRNOW_API_KEY set — skipping AQI fetch');
    return;
  }

  try {
    // Current observations in bounding box
    const url = `${AIRNOW_BASE}/observation/latLong/current/?format=application/json` +
      `&latitude=39.0&longitude=-77.0&distance=100` +
      `&API_KEY=${AIRNOW_API_KEY}`;

    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    const features = (Array.isArray(data) ? data : []).map(obs => {
      const aqi = parseInt(obs.AQI || 0);
      const category = classifyAQI(aqi);

      return {
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [obs.Longitude || 0, obs.Latitude || 0],
        },
        properties: {
          reportingArea: obs.ReportingArea || '',
          stateCode: obs.StateCode || '',
          aqi,
          parameterName: obs.ParameterName || '', // PM2.5, PM10, Ozone
          category: obs.Category?.Name || category.label,
          categoryNumber: obs.Category?.Number || 0,
          color: category.color,
          textColor: category.textColor,
          label: category.label,
          dateObserved: obs.DateObserved || '',
          hourObserved: obs.HourObserved || '',
        },
      };
    });

    aqiCache = {
      type: 'FeatureCollection',
      features,
      _mwn_fetched: new Date().toISOString(),
      _mwn_stationCount: features.length,
    };

  } catch (err) {
    console.error(`[MWN-AQI] AQI fetch error: ${err.message}`);
    errorCount++;
  }
}

// ─── Fetch AQI forecast ────────────────────────────────────
async function fetchForecast() {
  if (!AIRNOW_API_KEY) return;

  try {
    const url = `${AIRNOW_BASE}/forecast/latLong/?format=application/json` +
      `&latitude=39.0&longitude=-77.0&distance=50` +
      `&API_KEY=${AIRNOW_API_KEY}`;

    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    forecastCache = await res.json();
  } catch (err) {
    console.warn(`[MWN-AQI] Forecast fetch error: ${err.message}`);
  }
}

// ─── Fetch smoke plumes ────────────────────────────────────
async function fetchSmoke() {
  const urls = [HMS_SMOKE_URL, HMS_SMOKE_FALLBACK];

  for (const url of urls) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) continue;
      const data = await res.json();

      if (data.features) {
        smokeCache = {
          type: 'FeatureCollection',
          features: data.features.map(f => ({
            ...f,
            properties: {
              ...f.properties,
              _mwn_color: 'rgba(128,128,128,0.4)',
              _mwn_label: 'Smoke Plume',
            },
          })),
          _mwn_fetched: new Date().toISOString(),
        };
        return;
      }
    } catch {
      continue;
    }
  }
  console.warn('[MWN-AQI] Could not fetch smoke data from any source');
}

// ─── Fetch fire detections ─────────────────────────────────
async function fetchFires() {
  try {
    const res = await fetch(HMS_FIRE_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    if (data.features) {
      // Filter to mid-Atlantic region
      fireCache = {
        type: 'FeatureCollection',
        features: data.features.filter(f => {
          const coords = f.geometry?.coordinates || [];
          const lon = coords[0], lat = coords[1];
          return lon >= -82 && lon <= -73 && lat >= 36 && lat <= 42;
        }).map(f => ({
          ...f,
          properties: {
            ...f.properties,
            _mwn_color: '#FF4400',
            _mwn_label: 'Fire Detection',
          },
        })),
        _mwn_fetched: new Date().toISOString(),
      };
    }
  } catch (err) {
    console.warn(`[MWN-AQI] Fire fetch error: ${err.message}`);
  }
}

// ─── Combined poll ─────────────────────────────────────────
async function poll() {
  await Promise.allSettled([fetchAQI(), fetchForecast(), fetchSmoke(), fetchFires()]);
  lastFetch = new Date().toISOString();
  fetchCount++;
  console.log(`[MWN-AQI] Poll #${fetchCount} — ${aqiCache.features.length} AQI stations, ${smokeCache.features.length} smoke plumes, ${fireCache.features.length} fires`);
}

// ─── Routes ────────────────────────────────────────────────
app.get('/aqi', (req, res) => res.json(aqiCache));

app.get('/aqi/forecast', (req, res) => {
  res.json({
    forecast: forecastCache,
    _mwn_fetched: lastFetch,
  });
});

app.get('/smoke', (req, res) => res.json(smokeCache));

app.get('/fires', (req, res) => res.json(fireCache));

app.get('/status', (req, res) => {
  res.json({
    service: 'mwn-airnow',
    status: 'ok',
    lastFetch,
    fetchCount,
    errorCount,
    hasApiKey: !!AIRNOW_API_KEY,
    aqiStations: aqiCache.features.length,
    smokePlumes: smokeCache.features.length,
    fireDetections: fireCache.features.length,
    colorScale: AQI_SCALE,
    pollIntervalMs: POLL_INTERVAL_MS,
  });
});

// ─── Start ─────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`[MWN-AQI] AirNow / Air Quality service on port ${PORT}`);
  if (!AIRNOW_API_KEY) {
    console.warn('[MWN-AQI] ⚠ AIRNOW_API_KEY not set — AQI data disabled');
    console.warn('[MWN-AQI]   Register free at: https://docs.airnowapi.org/account/request/');
    console.warn('[MWN-AQI]   Smoke & fire data still available without key');
  }
  await poll();
  setInterval(poll, POLL_INTERVAL_MS);
});
