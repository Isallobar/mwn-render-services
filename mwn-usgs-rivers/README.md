# MWN USGS River Gauges

Real-time Maryland river gauge data with flood stage classification. Combines USGS gage height/discharge data with NWS AHPS flood stage thresholds.

## Endpoints

| Route | Description |
|-------|-------------|
| `GET /gauges` | All MD gauges as GeoJSON |
| `GET /gauges/flooding` | Only gauges at action stage or above |
| `GET /gauges/:siteId` | Single gauge by USGS site ID |
| `GET /status` | Service health |

## Features

- Gage height (ft) and discharge (cfs) for all active MD stations
- Flood stage classification: Major, Moderate, Minor, Action, Normal
- Color-coded flood status for direct map rendering
- Sorted by severity (flooding stations first)
- NWS AHPS flood thresholds refreshed hourly

## Deploy on Render

1. Create a new **Web Service**
2. Build command: `npm install`
3. Start command: `npm start`
4. Node 18+ required

## Polling

- Gauge data: every **15 minutes**
- Flood stages: every **1 hour**
- No API key required
