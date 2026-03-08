/**
 * MWN SPC Convective Outlooks Ingest
 * ─────────────────────────────────────────────────────────
 * Polls SPC for Day 1–3 categorical & probabilistic outlooks,
 * serves as clean GeoJSON endpoints.
 *
 * Endpoints:
 *   GET /outlooks              → all cached outlooks
 *   GET /outlooks/day1         → Day 1 categorical
 *   GET /outlooks/day2         → Day 2 categorical
 *   GET /outlooks/day3         → Day 3 categorical
 *   GET /outlooks/day1/torn    → Day 1 tornado probabilistic
 *   GET /outlooks/day1/hail    → Day 1 hail probabilistic
 *   GET /outlooks/day1/wind    → Day 1 wind probabilistic
 *   GET /outlooks/day2/torn    → Day 2 tornado probabilistic
 *   GET /outlooks/day2/hail    → Day 2 hail probabilistic
 *   GET /outlooks/day2/wind    → Day 2 wind probabilistic
 *   GET /status                → service health
 *
 * Deploy: Render Web Service, Node 18+
 */

const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());

const PORT = process.env.PORT || 3000;
const POLL_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

// ─── SPC Outlook URLs ─────────────────────────────────────
// SPC publishes GeoJSON for each outlook product
const OUTLOOK_SOURCES = {
  day1_cat:  'https://www.spc.noaa.gov/products/outlook/day1otlk_cat.nolyr.geojson',
  day2_cat:  'https://www.spc.noaa.gov/products/outlook/day2otlk_cat.nolyr.geojson',
  day3_cat:  'https://www.spc.noaa.gov/products/outlook/day3otlk_cat.nolyr.geojson',
  day1_torn: 'https://www.spc.noaa.gov/products/outlook/day1otlk_torn.nolyr.geojson',
  day1_hail: 'https://www.spc.noaa.gov/products/outlook/day1otlk_hail.nolyr.geojson',
  day1_wind: 'https://www.spc.noaa.gov/products/outlook/day1otlk_wind.nolyr.geojson',
  day2_torn: 'https://www.spc.noaa.gov/products/outlook/day2otlk_torn.nolyr.geojson',
  day2_hail: 'https://www.spc.noaa.gov/products/outlook/day2otlk_hail.nolyr.geojson',
  day2_wind: 'https://www.spc.noaa.gov/products/outlook/day2otlk_wind.nolyr.geojson',
};

// ─── SPC risk level colors ────────────────────────────────
const RISK_COLORS = {
  'TSTM':  { fill: '#C0E8C0', label: 'General Thunder' },
  'MRGL':  { fill: '#66A366', label: 'Marginal' },
  'SLGT':  { fill: '#FFE066', label: 'Slight' },
  'ENH':   { fill: '#FFA500', label: 'Enhanced' },
  'MDT':   { fill: '#FF0000', label: 'Moderate' },
  'HIGH':  { fill: '#FF00FF', label: 'High' },
};

// ─── State ─────────────────────────────────────────────────
let cache = {};
let lastFetch = null;
let fetchCount = 0;
let errorCount = 0;

// ─── Fetch all outlooks ────────────────────────────────────
async function fetchOutlooks() {
  const results = {};
  const entries = Object.entries(OUTLOOK_SOURCES);

  const fetches = entries.map(async ([key, url]) => {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const geojson = await res.json();

      // Enrich features with risk color info
      if (geojson.features) {
        for (const f of geojson.features) {
          const label = (f.properties?.LABEL || f.properties?.LABEL2 || '').toUpperCase().trim();
          if (RISK_COLORS[label]) {
            f.properties._mwn_color = RISK_COLORS[label].fill;
            f.properties._mwn_label = RISK_COLORS[label].label;
          }
        }
      }

      results[key] = {
        type: 'FeatureCollection',
        features: geojson.features || [],
        _mwn_source: key,
        _mwn_fetched: new Date().toISOString(),
        _mwn_featureCount: (geojson.features || []).length,
      };
    } catch (err) {
      console.error(`[MWN-SPC] Error fetching ${key}: ${err.message}`);
      errorCount++;
      // Keep previous cache for this key if fetch fails
    }
  });

  await Promise.allSettled(fetches);

  // Merge into cache (don't wipe keys that failed)
  for (const [key, val] of Object.entries(results)) {
    cache[key] = val;
  }

  lastFetch = new Date().toISOString();
  fetchCount++;

  const totalFeatures = Object.values(cache).reduce((s, c) => s + (c._mwn_featureCount || 0), 0);
  console.log(`[MWN-SPC] Poll #${fetchCount} — ${Object.keys(results).length}/${entries.length} products fetched, ${totalFeatures} total features`);
}

// ─── Routes ────────────────────────────────────────────────

// All outlooks combined
app.get('/outlooks', (req, res) => {
  res.json({
    products: cache,
    fetched: lastFetch,
  });
});

// Day 1/2/3 categorical
app.get('/outlooks/day1', (req, res) => {
  res.json(cache.day1_cat || { type: 'FeatureCollection', features: [] });
});
app.get('/outlooks/day2', (req, res) => {
  res.json(cache.day2_cat || { type: 'FeatureCollection', features: [] });
});
app.get('/outlooks/day3', (req, res) => {
  res.json(cache.day3_cat || { type: 'FeatureCollection', features: [] });
});

// Day 1 probabilistic
app.get('/outlooks/day1/torn', (req, res) => {
  res.json(cache.day1_torn || { type: 'FeatureCollection', features: [] });
});
app.get('/outlooks/day1/hail', (req, res) => {
  res.json(cache.day1_hail || { type: 'FeatureCollection', features: [] });
});
app.get('/outlooks/day1/wind', (req, res) => {
  res.json(cache.day1_wind || { type: 'FeatureCollection', features: [] });
});

// Day 2 probabilistic
app.get('/outlooks/day2/torn', (req, res) => {
  res.json(cache.day2_torn || { type: 'FeatureCollection', features: [] });
});
app.get('/outlooks/day2/hail', (req, res) => {
  res.json(cache.day2_hail || { type: 'FeatureCollection', features: [] });
});
app.get('/outlooks/day2/wind', (req, res) => {
  res.json(cache.day2_wind || { type: 'FeatureCollection', features: [] });
});

// Status
app.get('/status', (req, res) => {
  res.json({
    service: 'mwn-spc-outlooks',
    status: 'ok',
    lastFetch,
    fetchCount,
    errorCount,
    cachedProducts: Object.keys(cache),
    pollIntervalMs: POLL_INTERVAL_MS,
  });
});

// ─── Start ─────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`[MWN-SPC] SPC Outlooks service on port ${PORT}`);
  await fetchOutlooks();
  setInterval(fetchOutlooks, POLL_INTERVAL_MS);
});
