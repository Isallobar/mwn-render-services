/**
 * MWN SPC Watches & Mesoscale Discussions Ingest
 * ─────────────────────────────────────────────────────────
 * Polls SPC for active watches (tornado/severe) and
 * mesoscale discussions, serves as GeoJSON.
 *
 * Endpoints:
 *   GET /watches            → all active watch boxes (GeoJSON)
 *   GET /watches/tornado    → active tornado watches only
 *   GET /watches/severe     → active severe thunderstorm watches only
 *   GET /md                 → active mesoscale discussions (GeoJSON)
 *   GET /status             → service health
 *
 * Deploy: Render Web Service, Node 18+
 */

const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());

const PORT = process.env.PORT || 3001;
const POLL_INTERVAL_MS = 60 * 1000; // 1 minute — watches change fast

// ─── SPC data sources ──────────────────────────────────────
// Active watches — SPC publishes GeoJSON for current watch boxes
const WATCH_URL = 'https://www.spc.noaa.gov/products/watch/activeWW.geojson';

// Mesoscale discussions — SPC GeoJSON feed
const MD_URL = 'https://www.spc.noaa.gov/products/md/activeMD.geojson';

// Fallback: use NWS API for watch geometries if SPC GeoJSON unavailable
const NWS_WATCHES_URL = 'https://api.weather.gov/alerts/active?event=Tornado%20Watch,Severe%20Thunderstorm%20Watch&status=actual';

// ─── Watch colors ──────────────────────────────────────────
const WATCH_COLORS = {
  tornado: { fill: '#FF0000', stroke: '#CC0000', label: 'Tornado Watch' },
  severe:  { fill: '#FFAA00', stroke: '#CC8800', label: 'Severe Thunderstorm Watch' },
  pds_tornado: { fill: '#FF0000', stroke: '#FF00FF', label: 'PDS Tornado Watch' },
  pds_severe:  { fill: '#FFAA00', stroke: '#FF00FF', label: 'PDS Severe Thunderstorm Watch' },
};

// ─── State ─────────────────────────────────────────────────
let watchCache = { type: 'FeatureCollection', features: [] };
let mdCache = { type: 'FeatureCollection', features: [] };
let lastFetch = null;
let fetchCount = 0;
let errorCount = 0;

// ─── Fetch active watches ──────────────────────────────────
async function fetchWatches() {
  try {
    // Try SPC GeoJSON first
    const res = await fetch(WATCH_URL, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (data.features && data.features.length > 0) {
        enrichWatchFeatures(data.features);
        watchCache = {
          type: 'FeatureCollection',
          features: data.features,
          _mwn_source: 'spc',
          _mwn_fetched: new Date().toISOString(),
        };
        return;
      }
    }
  } catch (err) {
    console.warn(`[MWN-WATCHES] SPC GeoJSON error: ${err.message}, trying NWS fallback`);
  }

  // Fallback: NWS API
  try {
    const res = await fetch(NWS_WATCHES_URL, {
      cache: 'no-store',
      headers: { 'User-Agent': 'MWN-SPC-Watches/1.0 (marylandweathernetwork@gmail.com)', Accept: 'application/geo+json' },
    });
    if (!res.ok) throw new Error(`NWS HTTP ${res.status}`);
    const data = await res.json();

    const features = (data.features || []).map(f => {
      const props = f.properties || {};
      const event = (props.event || '').toLowerCase();
      const desc = (props.description || '').toUpperCase();
      const isPDS = desc.includes('PARTICULARLY DANGEROUS SITUATION');

      let watchType = 'severe';
      if (event.includes('tornado')) watchType = isPDS ? 'pds_tornado' : 'tornado';
      else if (isPDS) watchType = 'pds_severe';

      return {
        type: 'Feature',
        geometry: f.geometry,
        properties: {
          watchNumber: props.parameters?.WatchNumber?.[0] || '',
          event: props.event,
          watchType,
          headline: props.headline || '',
          onset: props.onset || props.effective,
          expires: props.expires,
          isPDS,
          areaDesc: props.areaDesc || '',
          ...WATCH_COLORS[watchType],
          _mwn_source: 'nws_api',
        },
      };
    });

    watchCache = {
      type: 'FeatureCollection',
      features,
      _mwn_source: 'nws_api',
      _mwn_fetched: new Date().toISOString(),
    };
  } catch (err) {
    console.error(`[MWN-WATCHES] NWS fallback error: ${err.message}`);
    errorCount++;
  }
}

function enrichWatchFeatures(features) {
  for (const f of features) {
    const props = f.properties || {};
    const type = (props.TYPE || props.type || '').toLowerCase();
    const isPDS = !!(props.IS_PDS || props.isPDS ||
      (props.HEADLINE || '').toUpperCase().includes('PARTICULARLY DANGEROUS'));

    let watchType = 'severe';
    if (type.includes('tornado') || type.includes('tor')) watchType = isPDS ? 'pds_tornado' : 'tornado';
    else if (isPDS) watchType = 'pds_severe';

    f.properties.watchType = watchType;
    f.properties.isPDS = isPDS;
    Object.assign(f.properties, WATCH_COLORS[watchType]);
  }
}

// ─── Fetch mesoscale discussions ───────────────────────────
async function fetchMDs() {
  try {
    const res = await fetch(MD_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    mdCache = {
      type: 'FeatureCollection',
      features: (data.features || []).map(f => ({
        type: 'Feature',
        geometry: f.geometry,
        properties: {
          ...f.properties,
          _mwn_color: '#00DDFF',
          _mwn_label: 'Mesoscale Discussion',
        },
      })),
      _mwn_fetched: new Date().toISOString(),
    };
  } catch (err) {
    console.error(`[MWN-MD] Error fetching MDs: ${err.message}`);
    errorCount++;
  }
}

// ─── Combined poll ─────────────────────────────────────────
async function poll() {
  await Promise.allSettled([fetchWatches(), fetchMDs()]);
  lastFetch = new Date().toISOString();
  fetchCount++;
  console.log(`[MWN-WATCHES] Poll #${fetchCount} — ${watchCache.features.length} watches, ${mdCache.features.length} MDs`);
}

// ─── Routes ────────────────────────────────────────────────
app.get('/watches', (req, res) => res.json(watchCache));

app.get('/watches/tornado', (req, res) => {
  res.json({
    type: 'FeatureCollection',
    features: watchCache.features.filter(f =>
      (f.properties.watchType || '').includes('tornado')
    ),
  });
});

app.get('/watches/severe', (req, res) => {
  res.json({
    type: 'FeatureCollection',
    features: watchCache.features.filter(f =>
      (f.properties.watchType || '').includes('severe')
    ),
  });
});

app.get('/md', (req, res) => res.json(mdCache));

app.get('/status', (req, res) => {
  res.json({
    service: 'mwn-spc-watches',
    status: 'ok',
    lastFetch,
    fetchCount,
    errorCount,
    activeWatches: watchCache.features.length,
    activeMDs: mdCache.features.length,
    pollIntervalMs: POLL_INTERVAL_MS,
  });
});

// ─── Start ─────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`[MWN-WATCHES] SPC Watches & MD service on port ${PORT}`);
  await poll();
  setInterval(poll, POLL_INTERVAL_MS);
});
