/**
 * MWN USGS River Gauges Ingest
 * ─────────────────────────────────────────────────────────
 * Polls USGS WaterServices for real-time river gauge data
 * across Maryland, enriched with flood stage status.
 *
 * Endpoints:
 *   GET /gauges              → all MD gauges (GeoJSON)
 *   GET /gauges/flooding     → only gauges at/above flood stage
 *   GET /gauges/:siteId      → single gauge by USGS site ID
 *   GET /status              → service health
 *
 * Deploy: Render Web Service, Node 18+
 */

const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());

const PORT = process.env.PORT || 3002;
const POLL_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes

// ─── USGS API ──────────────────────────────────────────────
// parameterCd: 00065=gage height (ft), 00060=discharge (cfs)
const USGS_IV_URL = 'https://waterservices.usgs.gov/nwis/iv/?format=json&stateCd=MD&parameterCd=00065,00060&siteStatus=active';

// NWS flood stage data — AHPS provides flood categories
const NWS_AHPS_URL = 'https://api.water.noaa.gov/nwps/v1/gauges?state=MD';

// ─── Flood stage thresholds (color-coded) ──────────────────
const FLOOD_COLORS = {
  major:    { color: '#CC33FF', label: 'Major Flooding' },
  moderate: { color: '#FF0000', label: 'Moderate Flooding' },
  minor:    { color: '#FF8C00', label: 'Minor Flooding' },
  action:   { color: '#FFFF00', label: 'Action Stage' },
  normal:   { color: '#00CC00', label: 'Normal' },
  unknown:  { color: '#888888', label: 'No Flood Data' },
};

// ─── State ─────────────────────────────────────────────────
let gaugeCache = { type: 'FeatureCollection', features: [] };
let floodStages = {}; // siteId → { action, minor, moderate, major }
let lastFetch = null;
let fetchCount = 0;
let errorCount = 0;

// ─── Fetch NWS flood stages ───────────────────────────────
async function fetchFloodStages() {
  try {
    const res = await fetch(NWS_AHPS_URL, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    const stages = {};
    const gauges = data.gauges || data || [];
    const list = Array.isArray(gauges) ? gauges : Object.values(gauges);

    for (const g of list) {
      const lid = g.lid || g.gaugeId || '';
      const usgsId = g.usgsSiteId || g.usgsId || '';
      const flood = g.flood || g.floodCategories || {};

      if (usgsId) {
        stages[usgsId] = {
          lid,
          action:   parseFloat(flood.action?.stage || flood.actionStage || 0) || null,
          minor:    parseFloat(flood.minor?.stage || flood.minorStage || 0) || null,
          moderate: parseFloat(flood.moderate?.stage || flood.moderateStage || 0) || null,
          major:    parseFloat(flood.major?.stage || flood.majorStage || 0) || null,
        };
      }
    }

    floodStages = stages;
    console.log(`[MWN-RIVERS] Loaded flood stages for ${Object.keys(stages).length} gauges`);
  } catch (err) {
    console.warn(`[MWN-RIVERS] Flood stage fetch error: ${err.message} (will use cached)`);
  }
}

// ─── Classify flood status ─────────────────────────────────
function classifyFloodStatus(siteId, gageHeight) {
  const stages = floodStages[siteId];
  if (!stages || gageHeight == null) return { status: 'unknown', ...FLOOD_COLORS.unknown };

  if (stages.major && gageHeight >= stages.major)     return { status: 'major', ...FLOOD_COLORS.major, stages };
  if (stages.moderate && gageHeight >= stages.moderate) return { status: 'moderate', ...FLOOD_COLORS.moderate, stages };
  if (stages.minor && gageHeight >= stages.minor)     return { status: 'minor', ...FLOOD_COLORS.minor, stages };
  if (stages.action && gageHeight >= stages.action)   return { status: 'action', ...FLOOD_COLORS.action, stages };
  return { status: 'normal', ...FLOOD_COLORS.normal, stages };
}

// ─── Fetch USGS gauge data ────────────────────────────────
async function fetchGauges() {
  try {
    const res = await fetch(USGS_IV_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    const timeSeries = data?.value?.timeSeries || [];
    const siteMap = new Map();

    for (const ts of timeSeries) {
      const info = ts.sourceInfo || {};
      const siteId = info.siteCode?.[0]?.value || '';
      const siteName = info.siteName || '';
      const lat = parseFloat(info.geoLocation?.geogLocation?.latitude || 0);
      const lon = parseFloat(info.geoLocation?.geogLocation?.longitude || 0);

      if (!siteId || !lat) continue;

      if (!siteMap.has(siteId)) {
        siteMap.set(siteId, {
          siteId,
          siteName,
          lat,
          lon,
          gageHeight: null,
          gageHeightUnit: 'ft',
          discharge: null,
          dischargeUnit: 'cfs',
          dateTime: null,
        });
      }

      const site = siteMap.get(siteId);
      const paramCode = ts.variable?.variableCode?.[0]?.value || '';
      const values = ts.values?.[0]?.value || [];
      const latest = values[values.length - 1];

      if (latest) {
        const val = parseFloat(latest.value);
        if (paramCode === '00065' && val >= 0) {
          site.gageHeight = val;
          site.dateTime = latest.dateTime;
        } else if (paramCode === '00060' && val >= 0) {
          site.discharge = val;
          if (!site.dateTime) site.dateTime = latest.dateTime;
        }
      }
    }

    // Build GeoJSON features
    const features = [];
    for (const site of siteMap.values()) {
      const flood = classifyFloodStatus(site.siteId, site.gageHeight);

      features.push({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [site.lon, site.lat],
        },
        properties: {
          siteId: site.siteId,
          siteName: site.siteName,
          gageHeight: site.gageHeight,
          gageHeightUnit: site.gageHeightUnit,
          discharge: site.discharge,
          dischargeUnit: site.dischargeUnit,
          dateTime: site.dateTime,
          floodStatus: flood.status,
          floodColor: flood.color,
          floodLabel: flood.label,
          floodStages: flood.stages || null,
        },
      });
    }

    // Sort: flooding stations first, then by gage height descending
    features.sort((a, b) => {
      const order = { major: 4, moderate: 3, minor: 2, action: 1, normal: 0, unknown: -1 };
      const diff = (order[b.properties.floodStatus] || 0) - (order[a.properties.floodStatus] || 0);
      if (diff !== 0) return diff;
      return (b.properties.gageHeight || 0) - (a.properties.gageHeight || 0);
    });

    gaugeCache = {
      type: 'FeatureCollection',
      features,
      _mwn_fetched: new Date().toISOString(),
      _mwn_totalGauges: features.length,
      _mwn_floodingCount: features.filter(f => ['major', 'moderate', 'minor'].includes(f.properties.floodStatus)).length,
    };

    lastFetch = new Date().toISOString();
    fetchCount++;
    console.log(`[MWN-RIVERS] Poll #${fetchCount} — ${features.length} gauges, ${gaugeCache._mwn_floodingCount} flooding`);

  } catch (err) {
    console.error(`[MWN-RIVERS] Gauge fetch error: ${err.message}`);
    errorCount++;
  }
}

// ─── Routes ────────────────────────────────────────────────
app.get('/gauges', (req, res) => res.json(gaugeCache));

app.get('/gauges/flooding', (req, res) => {
  res.json({
    type: 'FeatureCollection',
    features: gaugeCache.features.filter(f =>
      ['major', 'moderate', 'minor', 'action'].includes(f.properties.floodStatus)
    ),
    _mwn_fetched: gaugeCache._mwn_fetched,
  });
});

app.get('/gauges/:siteId', (req, res) => {
  const feature = gaugeCache.features.find(f => f.properties.siteId === req.params.siteId);
  if (feature) res.json(feature);
  else res.status(404).json({ error: 'Gauge not found' });
});

app.get('/status', (req, res) => {
  res.json({
    service: 'mwn-usgs-rivers',
    status: 'ok',
    lastFetch,
    fetchCount,
    errorCount,
    totalGauges: gaugeCache.features.length,
    floodingCount: gaugeCache._mwn_floodingCount || 0,
    floodStagesLoaded: Object.keys(floodStages).length,
    pollIntervalMs: POLL_INTERVAL_MS,
  });
});

// ─── Start ─────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`[MWN-RIVERS] USGS River Gauges service on port ${PORT}`);
  await fetchFloodStages();
  await fetchGauges();
  setInterval(fetchGauges, POLL_INTERVAL_MS);
  // Refresh flood stages once per hour
  setInterval(fetchFloodStages, 60 * 60 * 1000);
});
