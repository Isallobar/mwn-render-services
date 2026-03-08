/**
 * MWN GOES-19 Satellite Imagery Ingest
 * ─────────────────────────────────────────────────────────
 * Indexes available GOES-19 satellite imagery timestamps and
 * serves tile URL templates for client-side rendering.
 *
 * Uses SLIDER (RAMMB/CIRA) tile service for pre-rendered
 * GOES imagery — no heavy GRIB/NetCDF processing needed.
 *
 * Endpoints:
 *   GET /satellite              → all products + tile info
 *   GET /satellite/visible      → visible (Band 02) tile info + timestamps
 *   GET /satellite/infrared     → infrared (Band 13) tile info + timestamps
 *   GET /satellite/watervapor   → water vapor (Band 08) tile info + timestamps
 *   GET /satellite/sandwich     → sandwich composite tile info
 *   GET /satellite/timestamps   → available timestamps for all products
 *   GET /status                 → service health
 *
 * Deploy: Render Web Service, Node 18+
 */

const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());

const PORT = process.env.PORT || 3008;
const POLL_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

// ─── SLIDER (RAMMB/CIRA) Tile Service ──────────────────────
// SLIDER provides pre-rendered GOES-19 tiles in Slippy Map format
// Documented at: https://rammb-slider.cira.colostate.edu
const SLIDER_BASE = 'https://rammb-slider.cira.colostate.edu/data';

// ─── GOES-19 Product Definitions ───────────────────────────
const PRODUCTS = {
  visible: {
    key: 'visible',
    name: 'Visible (GeoColor)',
    band: 'geocolor',
    sliderProduct: 'goes-19---conus/geocolor',
    description: 'True-color visible imagery — best during daylight hours',
    bestTime: 'daytime',
  },
  infrared: {
    key: 'infrared',
    name: 'Infrared (Clean Window)',
    band: 'band_13',
    sliderProduct: 'goes-19---conus/band_13',
    description: 'Clean infrared window (10.3µm) — shows cloud top temps 24/7',
    bestTime: 'anytime',
  },
  watervapor: {
    key: 'watervapor',
    name: 'Water Vapor (Upper-level)',
    band: 'band_08',
    sliderProduct: 'goes-19---conus/band_08',
    description: 'Upper-level water vapor (6.2µm) — shows jet stream moisture',
    bestTime: 'anytime',
  },
  watervapor_mid: {
    key: 'watervapor_mid',
    name: 'Water Vapor (Mid-level)',
    band: 'band_09',
    sliderProduct: 'goes-19---conus/band_09',
    description: 'Mid-level water vapor (6.9µm)',
    bestTime: 'anytime',
  },
  shortwave: {
    key: 'shortwave',
    name: 'Shortwave IR',
    band: 'band_07',
    sliderProduct: 'goes-19---conus/band_07',
    description: 'Shortwave IR (3.9µm) — shows hot spots and fog at night',
    bestTime: 'nighttime',
  },
  snow_ice: {
    key: 'snow_ice',
    name: 'Day Snow/Ice',
    band: 'band_05',
    sliderProduct: 'goes-19---conus/band_05',
    description: 'Near-IR (1.6µm) — snow/ice discrimination',
    bestTime: 'daytime',
  },
};

// ─── Alternative tile sources ──────────────────────────────
// Iowa State Mesonet GOES imagery
const IEM_GOES_BASE = 'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0';
const IEM_PRODUCTS = {
  visible:    'goes-19-conus-geocolor',
  infrared:   'goes-19-conus-13',
  watervapor: 'goes-19-conus-08',
};

// RealEarth (UW-Madison SSEC)
const REALEARTH_BASE = 'https://realearth.ssec.wisc.edu/api';

// ─── State ─────────────────────────────────────────────────
let productCache = {};
let timestamps = {};
let lastFetch = null;
let fetchCount = 0;
let errorCount = 0;

// ─── Discover available timestamps ─────────────────────────
async function discoverTimestamps() {
  // SLIDER timestamps endpoint
  for (const [key, product] of Object.entries(PRODUCTS)) {
    try {
      const url = `${SLIDER_BASE}/json/${product.sliderProduct}/latest_times.json`;
      const res = await fetch(url, { cache: 'no-store' });

      if (res.ok) {
        const data = await res.json();
        // SLIDER returns array of timestamp strings like "20260308180000"
        const times = (data.timestamps_int || data || []).map(ts => {
          if (typeof ts === 'number' || typeof ts === 'string') {
            const s = String(ts);
            if (s.length === 14) {
              return `${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)}T${s.slice(8,10)}:${s.slice(10,12)}:${s.slice(12,14)}Z`;
            }
          }
          return ts;
        });

        timestamps[key] = {
          latest: times[times.length - 1] || null,
          count: times.length,
          timestamps: times.slice(-24), // last 24 frames for looping
          source: 'slider',
        };
      }
    } catch (err) {
      console.warn(`[MWN-SAT] Timestamp discovery failed for ${key}: ${err.message}`);
    }
  }
}

// ─── Build product tile URLs ───────────────────────────────
function buildProductInfo() {
  for (const [key, product] of Object.entries(PRODUCTS)) {
    const iemLayer = IEM_PRODUCTS[key];

    productCache[key] = {
      ...product,
      timestamps: timestamps[key] || { latest: null, count: 0, timestamps: [] },

      // SLIDER tile URL (timestamp must be replaced)
      slider: {
        tileUrlTemplate: `${SLIDER_BASE}/imagery/{timestamp}/${product.sliderProduct}/{z}/{y}/{x}.png`,
        note: 'Replace {timestamp} with value from timestamps array (format: YYYYMMDDHHmmss)',
        maxZoom: 4,
      },

      // IEM tile URL (always shows latest)
      iem: iemLayer ? {
        tileUrl: `${IEM_GOES_BASE}/${iemLayer}/{z}/{x}/{y}.png`,
        note: 'Always shows latest available imagery',
        maxZoom: 8,
        attribution: 'GOES-19 via Iowa State Mesonet',
      } : null,

      // Leaflet-ready config (IEM is simpler for static latest view)
      leafletConfig: iemLayer ? {
        url: `${IEM_GOES_BASE}/${iemLayer}/{z}/{x}/{y}.png`,
        attribution: 'GOES-19 via IEM',
        opacity: 0.9,
        maxZoom: 8,
      } : null,

      _mwn_updated: new Date().toISOString(),
    };
  }
}

// ─── Maryland regional bounds for focused views ────────────
const MD_VIEW = {
  center: [39.0, -77.0],
  zoom: 7,
  bounds: [
    [37.9, -79.5],  // SW
    [39.75, -75.0], // NE
  ],
};

// CONUS view for broader context
const CONUS_VIEW = {
  center: [38.0, -96.0],
  zoom: 4,
  bounds: [
    [24.0, -125.0],
    [50.0, -66.0],
  ],
};

// ─── Combined poll ─────────────────────────────────────────
async function poll() {
  await discoverTimestamps();
  buildProductInfo();
  lastFetch = new Date().toISOString();
  fetchCount++;

  const tsCounts = Object.entries(timestamps)
    .map(([k, v]) => `${k}:${v.count}`)
    .join(', ');
  console.log(`[MWN-SAT] Poll #${fetchCount} — Timestamps: ${tsCounts}`);
}

// ─── Looping helper ────────────────────────────────────────
// Returns ready-to-use loop config for client-side animation
function buildLoopConfig(productKey, frameCount = 12) {
  const product = productCache[productKey];
  if (!product || !product.timestamps?.timestamps?.length) return null;

  const frames = product.timestamps.timestamps.slice(-frameCount);

  return {
    product: productKey,
    productName: product.name,
    frameCount: frames.length,
    frames: frames.map((ts, i) => ({
      index: i,
      timestamp: ts,
      // Convert ISO to SLIDER format for tile URL
      sliderTimestamp: ts.replace(/[-T:Z]/g, '').slice(0, 14),
    })),
    loopDuration: frames.length * 150, // ms total at 150ms/frame
    recommendedDelay: 150, // ms between frames
    lastFrameDelay: 800,   // ms pause on latest frame
  };
}

// ─── Routes ────────────────────────────────────────────────
app.get('/satellite', (req, res) => {
  res.json({
    products: productCache,
    views: { maryland: MD_VIEW, conus: CONUS_VIEW },
    _mwn_fetched: lastFetch,
    usage: {
      leaflet: 'Use product.leafletConfig as L.tileLayer options',
      loop: 'GET /satellite/{product}/loop for animation-ready frame list',
    },
  });
});

// Individual product endpoints
for (const key of Object.keys(PRODUCTS)) {
  app.get(`/satellite/${key}`, (req, res) => {
    const product = productCache[key];
    if (product) res.json(product);
    else res.status(404).json({ error: `Product ${key} not found` });
  });

  // Loop-ready endpoint
  app.get(`/satellite/${key}/loop`, (req, res) => {
    const frames = parseInt(req.query.frames) || 12;
    const config = buildLoopConfig(key, Math.min(frames, 24));
    if (config) res.json(config);
    else res.json({ error: 'No timestamps available', product: key });
  });
}

app.get('/satellite/timestamps', (req, res) => {
  res.json({
    timestamps,
    _mwn_fetched: lastFetch,
  });
});

app.get('/status', (req, res) => {
  res.json({
    service: 'mwn-satellite',
    status: 'ok',
    lastFetch,
    fetchCount,
    errorCount,
    availableProducts: Object.keys(productCache),
    timestampCounts: Object.fromEntries(
      Object.entries(timestamps).map(([k, v]) => [k, v.count])
    ),
    pollIntervalMs: POLL_INTERVAL_MS,
  });
});

// ─── Start ─────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`[MWN-SAT] GOES-19 Satellite service on port ${PORT}`);
  await poll();
  setInterval(poll, POLL_INTERVAL_MS);
});
