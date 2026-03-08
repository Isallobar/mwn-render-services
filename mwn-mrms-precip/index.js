/**
 * MWN MRMS Precipitation Ingest
 * ─────────────────────────────────────────────────────────
 * Indexes available MRMS (Multi-Radar Multi-Sensor) precipitation
 * products and serves tile URL templates + metadata.
 *
 * MRMS data is massive (GRIB2), so this service acts as a
 * smart index: it discovers available timestamps from IEM/NOMADS
 * and serves tile URL patterns the client can render directly.
 *
 * Endpoints:
 *   GET /precip              → all available products + tile URLs
 *   GET /precip/1hr          → 1-hour QPE tile info
 *   GET /precip/24hr         → 24-hour QPE tile info
 *   GET /precip/total        → storm total QPE tile info
 *   GET /precip/rate         → current precip rate tile info
 *   GET /status              → service health
 *
 * Deploy: Render Web Service, Node 18+
 */

const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());

const PORT = process.env.PORT || 3004;
const POLL_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

// ─── IEM MRMS tile layer names ─────────────────────────────
// IEM publishes MRMS as tile layers for Leaflet/web use
const IEM_TILE_BASE = 'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0';

const PRODUCTS = {
  rate: {
    key: 'rate',
    name: 'Precipitation Rate',
    iemLayer: 'mrms::a2m-rate',
    unit: 'in/hr',
    description: 'Instantaneous precipitation rate from MRMS',
  },
  '1hr': {
    key: '1hr',
    name: '1-Hour QPE',
    iemLayer: 'mrms::a2m-n1p',
    unit: 'inches',
    description: '1-hour accumulated precipitation from MRMS',
  },
  '24hr': {
    key: '24hr',
    name: '24-Hour QPE',
    iemLayer: 'mrms::a2m-p24h',
    unit: 'inches',
    description: '24-hour accumulated precipitation from MRMS',
  },
  '48hr': {
    key: '48hr',
    name: '48-Hour QPE',
    iemLayer: 'mrms::a2m-p48h',
    unit: 'inches',
    description: '48-hour accumulated precipitation from MRMS',
  },
  '72hr': {
    key: '72hr',
    name: '72-Hour QPE',
    iemLayer: 'mrms::a2m-p72h',
    unit: 'inches',
    description: '72-hour accumulated precipitation from MRMS',
  },
  total: {
    key: 'total',
    name: 'Storm Total',
    iemLayer: 'mrms::a2m-stmtot',
    unit: 'inches',
    description: 'Storm total accumulated precipitation',
  },
};

// ─── Precipitation color scale ─────────────────────────────
const PRECIP_SCALE = [
  { min: 0,    max: 0.1,  color: '#00BB00', label: 'Trace–0.10"' },
  { min: 0.1,  max: 0.25, color: '#00DD00', label: '0.10–0.25"' },
  { min: 0.25, max: 0.5,  color: '#AAFF00', label: '0.25–0.50"' },
  { min: 0.5,  max: 1.0,  color: '#FFFF00', label: '0.50–1.00"' },
  { min: 1.0,  max: 2.0,  color: '#FFB400', label: '1.00–2.00"' },
  { min: 2.0,  max: 3.0,  color: '#FF6600', label: '2.00–3.00"' },
  { min: 3.0,  max: 5.0,  color: '#FF0000', label: '3.00–5.00"' },
  { min: 5.0,  max: 8.0,  color: '#CC0000', label: '5.00–8.00"' },
  { min: 8.0,  max: 999,  color: '#990099', label: '8.00"+' },
];

// ─── NOMADS MRMS availability ──────────────────────────────
// Check what's currently available from NCEP MRMS
const MRMS_NOMADS_BASE = 'https://mrms.ncep.noaa.gov/data/2D';
const NOMADS_PRODUCTS = {
  rate:  'PrecipRate',
  '1hr': 'RadarOnly_QPE_01H',
  '24hr': 'RadarOnly_QPE_24H',
  total: 'MultiSensor_QPE_01H_Pass2',
};

// ─── State ─────────────────────────────────────────────────
let productCache = {};
let lastFetch = null;
let fetchCount = 0;
let errorCount = 0;

// ─── Build product info ────────────────────────────────────
async function buildProductInfo() {
  const now = new Date();
  const timestamp = now.toISOString();

  for (const [key, product] of Object.entries(PRODUCTS)) {
    // Build tile URL template for IEM MRMS layers
    // Pattern: {base}/{layer}/{z}/{x}/{y}.png
    const tileUrl = `${IEM_TILE_BASE}/${product.iemLayer}/{z}/{x}/{y}.png`;

    // WMS URL for direct image fetches (regional crops)
    const wmsUrl = `https://mesonet.agron.iastate.edu/cgi-bin/wms/iowa/mrms.cgi?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&FORMAT=image/png&TRANSPARENT=true&LAYERS=${product.iemLayer.replace('mrms::', '')}&SRS=EPSG:4326`;

    productCache[key] = {
      ...product,
      tileUrl,
      wmsUrl,
      leafletConfig: {
        url: tileUrl,
        attribution: 'MRMS via Iowa State Mesonet',
        opacity: 0.7,
        maxZoom: 12,
      },
      colorScale: PRECIP_SCALE,
      _mwn_updated: timestamp,
    };
  }

  // Check NOMADS availability for each product
  for (const [key, nomadsProduct] of Object.entries(NOMADS_PRODUCTS)) {
    try {
      const checkUrl = `${MRMS_NOMADS_BASE}/${nomadsProduct}/`;
      const res = await fetch(checkUrl, { method: 'HEAD', cache: 'no-store' });
      if (productCache[key]) {
        productCache[key].nomadsAvailable = res.ok;
        productCache[key].nomadsUrl = checkUrl;
      }
    } catch {
      if (productCache[key]) productCache[key].nomadsAvailable = false;
    }
  }

  lastFetch = timestamp;
  fetchCount++;
  console.log(`[MWN-MRMS] Poll #${fetchCount} — ${Object.keys(productCache).length} products indexed`);
}

// ─── Maryland bounding box for regional crops ──────────────
const MD_BBOX = {
  west: -79.5,
  south: 37.9,
  east: -75.0,
  north: 39.75,
  description: 'Maryland + borders',
};

// ─── Routes ────────────────────────────────────────────────
app.get('/precip', (req, res) => {
  res.json({
    products: productCache,
    bbox: MD_BBOX,
    colorScale: PRECIP_SCALE,
    _mwn_fetched: lastFetch,
    usage: {
      leaflet: 'Use tileUrl as L.tileLayer(url) source',
      wms: 'Append &BBOX=west,south,east,north&WIDTH=800&HEIGHT=600 to wmsUrl for regional image',
    },
  });
});

for (const key of Object.keys(PRODUCTS)) {
  app.get(`/precip/${key}`, (req, res) => {
    const product = productCache[key];
    if (product) res.json(product);
    else res.status(404).json({ error: `Product ${key} not found` });
  });
}

app.get('/status', (req, res) => {
  res.json({
    service: 'mwn-mrms-precip',
    status: 'ok',
    lastFetch,
    fetchCount,
    errorCount,
    availableProducts: Object.keys(productCache),
    pollIntervalMs: POLL_INTERVAL_MS,
    note: 'Serves tile URL templates — actual tiles fetched by client from IEM',
  });
});

// ─── Start ─────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`[MWN-MRMS] MRMS Precipitation service on port ${PORT}`);
  await buildProductInfo();
  setInterval(buildProductInfo, POLL_INTERVAL_MS);
});
