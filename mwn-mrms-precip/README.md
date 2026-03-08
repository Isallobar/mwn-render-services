# MWN MRMS Precipitation

Smart index for MRMS (Multi-Radar Multi-Sensor) precipitation products. Serves tile URL templates and metadata — actual imagery rendered client-side from IEM tile layers.

## Endpoints

| Route | Description |
|-------|-------------|
| `GET /precip` | All products + tile URLs + color scale |
| `GET /precip/rate` | Current precip rate |
| `GET /precip/1hr` | 1-hour QPE |
| `GET /precip/24hr` | 24-hour QPE |
| `GET /precip/48hr` | 48-hour QPE |
| `GET /precip/72hr` | 72-hour QPE |
| `GET /precip/total` | Storm total |
| `GET /status` | Service health |

## Architecture

Unlike other MWN services that ingest and cache raw data, this service indexes MRMS products and provides ready-to-use tile URL templates. MRMS GRIB2 files are too large for Render free tier processing, so the heavy lifting stays with IEM's tile server.

Each product includes:
- `tileUrl` — Leaflet/MapLibre tile layer URL template
- `wmsUrl` — WMS base URL for regional image crops
- `leafletConfig` — ready-to-use Leaflet L.tileLayer config
- `colorScale` — precipitation color legend

## Deploy on Render

1. Create a new **Web Service**
2. Build command: `npm install`
3. Start command: `npm start`
4. Node 18+ required, no API key needed
