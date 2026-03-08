/**
 * MWN WPC Excessive Rainfall Outlooks Ingest
 * ─────────────────────────────────────────────────────────
 * Polls WPC for Day 1–3 Excessive Rainfall Outlooks (ERO)
 * and QPF (Quantitative Precipitation Forecast), serves as GeoJSON.
 *
 * Endpoints:
 *   GET /ero                 → all ERO products
 *   GET /ero/day1            → Day 1 ERO
 *   GET /ero/day2            → Day 2 ERO
 *   GET /ero/day3            → Day 3 ERO
 *   GET /qpf                 → QPF tile URL info
 *   GET /status              → service health
 *
 * Deploy: Render Web Service, Node 18+
 */

const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());

const PORT = process.env.PORT || 3005;
const POLL_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes (EROs update 2-3x daily)

// ─── WPC ERO GeoJSON URLs ──────────────────────────────────
// WPC publishes ERO outlooks as GeoJSON
const ERO_URLS = {
  day1: 'https://www.wpc.ncep.noaa.gov/qpf/ero/day1-ero.geojson',
  day2: 'https://www.wpc.ncep.noaa.gov/qpf/ero/day2-ero.geojson',
  day3: 'https://www.wpc.ncep.noaa.gov/qpf/ero/day3-ero.geojson',
};

// Fallback: WPC may serve at alternate paths
const ERO_FALLBACK_URLS = {
  day1: 'https://www.wpc.ncep.noaa.gov/qpf/98ewbg_fill.geojson',
  day2: 'https://www.wpc.ncep.noaa.gov/qpf/98ewbg_fill_day2.geojson',
  day3: 'https://www.wpc.ncep.noaa.gov/qpf/98ewbg_fill_day3.geojson',
};

// ─── ERO risk level colors (matches WPC standard) ──────────
const ERO_COLORS = {
  'MARGINAL':    { fill: '#66AA66', stroke: '#448844', label: 'Marginal', priority: 1 },
  'MRGL':        { fill: '#66AA66', stroke: '#448844', label: 'Marginal', priority: 1 },
  'SLIGHT':      { fill: '#FFE066', stroke: '#CCAA00', label: 'Slight', priority: 2 },
  'SLGT':        { fill: '#FFE066', stroke: '#CCAA00', label: 'Slight', priority: 2 },
  'MODERATE':    { fill: '#FF7744', stroke: '#CC4400', label: 'Moderate', priority: 3 },
  'MDT':         { fill: '#FF7744', stroke: '#CC4400', label: 'Moderate', priority: 3 },
  'HIGH':        { fill: '#FF2222', stroke: '#CC0000', label: 'High', priority: 4 },
};

// ─── QPF (Quantitative Precipitation Forecast) ─────────────
// WPC publishes QPF as images; provide tile/image URLs
const QPF_PRODUCTS = {
  day1: {
    name: 'Day 1 QPF',
    imageUrl: 'https://www.wpc.ncep.noaa.gov/qpf/p120i.gif',
    description: 'Day 1 quantitative precipitation forecast',
  },
  day2: {
    name: 'Day 2 QPF',
    imageUrl: 'https://www.wpc.ncep.noaa.gov/qpf/d12_fill.gif',
    description: 'Day 2 quantitative precipitation forecast',
  },
  day3: {
    name: 'Day 3 QPF',
    imageUrl: 'https://www.wpc.ncep.noaa.gov/qpf/d3_fill.gif',
    description: 'Day 3 quantitative precipitation forecast',
  },
  '5day': {
    name: '5-Day QPF',
    imageUrl: 'https://www.wpc.ncep.noaa.gov/qpf/p168i.gif',
    description: '5-day total quantitative precipitation forecast',
  },
};

// ─── State ─────────────────────────────────────────────────
let eroCache = {};
let lastFetch = null;
let fetchCount = 0;
let errorCount = 0;

// ─── Fetch ERO outlooks ────────────────────────────────────
async function fetchEROs() {
  for (const [day, url] of Object.entries(ERO_URLS)) {
    try {
      let res = await fetch(url, { cache: 'no-store' });

      // Try fallback if primary fails
      if (!res.ok && ERO_FALLBACK_URLS[day]) {
        res = await fetch(ERO_FALLBACK_URLS[day], { cache: 'no-store' });
      }

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      // Enrich features with standard colors
      const features = (data.features || []).map(f => {
        const label = (f.properties?.LABEL || f.properties?.fill || f.properties?.OUTLOOK || '').toUpperCase().trim();
        const colorInfo = ERO_COLORS[label] || {};

        return {
          type: 'Feature',
          geometry: f.geometry,
          properties: {
            ...f.properties,
            _mwn_risk: colorInfo.label || label,
            _mwn_fill: colorInfo.fill || f.properties?.fill || '#888',
            _mwn_stroke: colorInfo.stroke || '#666',
            _mwn_priority: colorInfo.priority || 0,
          },
        };
      });

      // Sort by priority (highest risk drawn on top)
      features.sort((a, b) => (a.properties._mwn_priority || 0) - (b.properties._mwn_priority || 0));

      eroCache[day] = {
        type: 'FeatureCollection',
        features,
        _mwn_source: day,
        _mwn_fetched: new Date().toISOString(),
        _mwn_featureCount: features.length,
        _mwn_maxRisk: features.length > 0
          ? features[features.length - 1].properties._mwn_risk
          : 'None',
      };

    } catch (err) {
      console.error(`[MWN-WPC] Error fetching ${day} ERO: ${err.message}`);
      errorCount++;
    }
  }

  lastFetch = new Date().toISOString();
  fetchCount++;

  const summary = Object.entries(eroCache)
    .map(([day, data]) => `${day}:${data._mwn_featureCount}f`)
    .join(', ');
  console.log(`[MWN-WPC] Poll #${fetchCount} — ERO: ${summary}`);
}

// ─── Routes ────────────────────────────────────────────────
app.get('/ero', (req, res) => {
  res.json({
    outlooks: eroCache,
    colorScale: Object.values(ERO_COLORS).filter((v, i, a) =>
      a.findIndex(x => x.label === v.label) === i
    ),
    _mwn_fetched: lastFetch,
  });
});

app.get('/ero/day1', (req, res) => {
  res.json(eroCache.day1 || { type: 'FeatureCollection', features: [] });
});
app.get('/ero/day2', (req, res) => {
  res.json(eroCache.day2 || { type: 'FeatureCollection', features: [] });
});
app.get('/ero/day3', (req, res) => {
  res.json(eroCache.day3 || { type: 'FeatureCollection', features: [] });
});

app.get('/qpf', (req, res) => {
  res.json({
    products: QPF_PRODUCTS,
    _mwn_note: 'QPF served as direct image URLs from WPC — fetch and overlay on map',
  });
});

app.get('/status', (req, res) => {
  res.json({
    service: 'mwn-wpc-rainfall',
    status: 'ok',
    lastFetch,
    fetchCount,
    errorCount,
    cachedDays: Object.keys(eroCache),
    pollIntervalMs: POLL_INTERVAL_MS,
  });
});

// ─── Start ─────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`[MWN-WPC] WPC Excessive Rainfall service on port ${PORT}`);
  await fetchEROs();
  setInterval(fetchEROs, POLL_INTERVAL_MS);
});
