/**
 * MWN NHC Tropical Cyclone Ingest
 * ─────────────────────────────────────────────────────────
 * Polls NHC for active tropical cyclones in the Atlantic basin,
 * serves track/cone/wind radii as GeoJSON.
 *
 * Endpoints:
 *   GET /tropical            → all active storms summary
 *   GET /tropical/storms     → active storm details + tracks
 *   GET /tropical/:stormId   → single storm detail
 *   GET /tropical/outlook    → 2-day & 5-day tropical outlook
 *   GET /status              → service health
 *
 * Deploy: Render Web Service, Node 18+
 */

const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());

const PORT = process.env.PORT || 3006;
const POLL_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes

// ─── NHC data sources ──────────────────────────────────────
// Current summary JSON
const NHC_CURRENT_URL = 'https://www.nhc.noaa.gov/CurrentSummary.json';

// Active cyclone GIS data (forecast track, cone, wind radii)
const NHC_GIS_BASE = 'https://www.nhc.noaa.gov/gis';

// NHC Atlantic RSS for active systems
const NHC_RSS_URL = 'https://www.nhc.noaa.gov/index-at.xml';

// Tropical Weather Outlook (formation probabilities)
const NHC_OUTLOOK_URLS = {
  twoDay: 'https://www.nhc.noaa.gov/xgtwo/two_atl_2d0.png',
  fiveDay: 'https://www.nhc.noaa.gov/xgtwo/two_atl_5d0.png',
  twoDay_geojson: 'https://www.nhc.noaa.gov/xgtwo/two_atl_2d0.geojson',
  fiveDay_geojson: 'https://www.nhc.noaa.gov/xgtwo/two_atl_5d0.geojson',
};

// ─── Saffir-Simpson colors ─────────────────────────────────
const STORM_COLORS = {
  TD:   { color: '#5B9BD5', label: 'Tropical Depression', minWind: 0 },
  TS:   { color: '#00CC66', label: 'Tropical Storm', minWind: 34 },
  CAT1: { color: '#FFFF66', label: 'Category 1 Hurricane', minWind: 64 },
  CAT2: { color: '#FFB366', label: 'Category 2 Hurricane', minWind: 83 },
  CAT3: { color: '#FF6666', label: 'Category 3 Hurricane', minWind: 96 },
  CAT4: { color: '#FF3399', label: 'Category 4 Hurricane', minWind: 113 },
  CAT5: { color: '#CC33FF', label: 'Category 5 Hurricane', minWind: 137 },
  PTD:  { color: '#888888', label: 'Post-Tropical/Remnant', minWind: 0 },
};

function classifyStorm(windKts) {
  if (windKts == null) return STORM_COLORS.TD;
  if (windKts >= 137) return STORM_COLORS.CAT5;
  if (windKts >= 113) return STORM_COLORS.CAT4;
  if (windKts >= 96) return STORM_COLORS.CAT3;
  if (windKts >= 83) return STORM_COLORS.CAT2;
  if (windKts >= 64) return STORM_COLORS.CAT1;
  if (windKts >= 34) return STORM_COLORS.TS;
  return STORM_COLORS.TD;
}

// ─── State ─────────────────────────────────────────────────
let stormCache = [];
let outlookCache = {};
let lastFetch = null;
let fetchCount = 0;
let errorCount = 0;

// ─── Fetch active storms from NHC ──────────────────────────
async function fetchStorms() {
  const storms = [];

  try {
    // Try NHC CurrentSummary JSON
    const res = await fetch(NHC_CURRENT_URL, { cache: 'no-store' });
    if (res.ok) {
      const text = await res.text();
      try {
        const data = JSON.parse(text);
        const systems = data?.activeStorms || data?.currentHurricanes || [];

        for (const system of systems) {
          const windKts = parseFloat(system.maxWindKts || system.intensity || 0);
          const category = classifyStorm(windKts);

          const storm = {
            id: system.id || system.binNumber || '',
            name: system.name || '',
            classification: system.classification || '',
            lat: parseFloat(system.lat || system.latitude || 0),
            lon: parseFloat(system.lon || system.longitude || 0),
            maxWindKts: windKts,
            maxWindMph: windKts ? Math.round(windKts * 1.15078) : null,
            minPressureMb: parseFloat(system.minPressure || system.pressure || 0) || null,
            movementDir: system.movementDir || system.direction || '',
            movementSpeedMph: system.movementSpeedMph || system.speed || null,
            headline: system.headline || system.status || '',
            advisoryNumber: system.advisoryNumber || '',
            category: category.label,
            categoryColor: category.color,
            // GIS data URLs for forecast tracks/cone
            gisUrls: {
              forecastTrack: system.forecastTrackUrl || buildGisUrl(system.id, 'TRACK_latest'),
              cone: system.coneUrl || buildGisUrl(system.id, 'CONE_latest'),
              windField: system.windFieldUrl || buildGisUrl(system.id, 'WW_latest'),
            },
            lastUpdated: system.lastUpdated || system.advisoryDate || new Date().toISOString(),
          };

          storms.push(storm);
        }
      } catch (parseErr) {
        console.warn(`[MWN-NHC] JSON parse error: ${parseErr.message}`);
      }
    }
  } catch (err) {
    console.error(`[MWN-NHC] Storm fetch error: ${err.message}`);
    errorCount++;
  }

  // Fetch forecast track GeoJSON for each active storm
  for (const storm of storms) {
    try {
      if (storm.gisUrls.forecastTrack) {
        const trackRes = await fetch(storm.gisUrls.forecastTrack, { cache: 'no-store' });
        if (trackRes.ok) {
          const contentType = trackRes.headers.get('content-type') || '';
          if (contentType.includes('json')) {
            storm.forecastTrack = await trackRes.json();
          }
        }
      }
    } catch {
      // Track data optional — don't error
    }

    try {
      if (storm.gisUrls.cone) {
        const coneRes = await fetch(storm.gisUrls.cone, { cache: 'no-store' });
        if (coneRes.ok) {
          const contentType = coneRes.headers.get('content-type') || '';
          if (contentType.includes('json')) {
            storm.cone = await coneRes.json();
          }
        }
      }
    } catch {
      // Cone data optional
    }
  }

  stormCache = storms;
}

function buildGisUrl(stormId, suffix) {
  if (!stormId) return null;
  return `${NHC_GIS_BASE}/forecast/archive/${stormId}_${suffix}.geojson`;
}

// ─── Fetch tropical outlook ────────────────────────────────
async function fetchOutlook() {
  for (const [key, url] of Object.entries(NHC_OUTLOOK_URLS)) {
    if (key.endsWith('_geojson')) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (res.ok) {
          const contentType = res.headers.get('content-type') || '';
          if (contentType.includes('json')) {
            outlookCache[key] = await res.json();
          }
        }
      } catch {
        // Outlook GeoJSON may not always be available
      }
    } else {
      // Image URLs — just store the URL, client fetches directly
      outlookCache[key] = { imageUrl: url };
    }
  }
}

// ─── Combined poll ─────────────────────────────────────────
async function poll() {
  await Promise.allSettled([fetchStorms(), fetchOutlook()]);
  lastFetch = new Date().toISOString();
  fetchCount++;

  if (stormCache.length > 0) {
    const names = stormCache.map(s => `${s.name} (${s.category})`).join(', ');
    console.log(`[MWN-NHC] Poll #${fetchCount} — Active: ${names}`);
  } else {
    console.log(`[MWN-NHC] Poll #${fetchCount} — No active tropical systems`);
  }
}

// ─── Routes ────────────────────────────────────────────────
app.get('/tropical', (req, res) => {
  res.json({
    activeCount: stormCache.length,
    storms: stormCache.map(s => ({
      id: s.id,
      name: s.name,
      category: s.category,
      categoryColor: s.categoryColor,
      maxWindMph: s.maxWindMph,
      lat: s.lat,
      lon: s.lon,
      headline: s.headline,
    })),
    colorScale: STORM_COLORS,
    _mwn_fetched: lastFetch,
  });
});

app.get('/tropical/storms', (req, res) => {
  res.json({
    type: 'FeatureCollection',
    features: stormCache.map(s => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
      properties: s,
    })),
    _mwn_fetched: lastFetch,
  });
});

app.get('/tropical/outlook', (req, res) => {
  res.json({
    outlook: outlookCache,
    _mwn_fetched: lastFetch,
  });
});

app.get('/tropical/:stormId', (req, res) => {
  const storm = stormCache.find(s =>
    s.id === req.params.stormId ||
    s.name.toLowerCase() === req.params.stormId.toLowerCase()
  );
  if (storm) res.json(storm);
  else res.status(404).json({ error: 'Storm not found', active: stormCache.map(s => s.id) });
});

app.get('/status', (req, res) => {
  res.json({
    service: 'mwn-nhc-tropical',
    status: 'ok',
    lastFetch,
    fetchCount,
    errorCount,
    activeStorms: stormCache.length,
    stormNames: stormCache.map(s => s.name),
    pollIntervalMs: POLL_INTERVAL_MS,
    note: 'Most active June–November (Atlantic hurricane season)',
  });
});

// ─── Start ─────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`[MWN-NHC] NHC Tropical Cyclone service on port ${PORT}`);
  await poll();
  setInterval(poll, POLL_INTERVAL_MS);
});
