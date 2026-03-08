# MWN Render Microservices

Weather data microservices for Maryland Weather Network. Each folder is a standalone Node.js/Express service designed for deployment on Render's free tier.

Same architecture pattern as `mwn-glm-ingest` — GitHub repo → Render Web Service → clean JSON/GeoJSON endpoint.

## Services

| Folder | Service | Poll Rate | API Key? |
|--------|---------|-----------|----------|
| `mwn-spc-outlooks` | SPC Day 1–3 convective outlooks (categorical + probabilistic) | 5 min | No |
| `mwn-spc-watches` | SPC active watches (TOR/SVR) + mesoscale discussions | 1 min | No |
| `mwn-usgs-rivers` | USGS river gauges for MD with flood stage classification | 15 min | No |
| `mwn-metar-obs` | Surface observations (METAR) for mid-Atlantic via IEM | 5 min | No |
| `mwn-mrms-precip` | MRMS precipitation tile URL index (1hr/24hr/storm total) | 5 min | No |
| `mwn-wpc-rainfall` | WPC Excessive Rainfall Outlooks (ERO) Day 1–3 | 10 min | No |
| `mwn-nhc-tropical` | NHC tropical cyclone tracks, cones, outlooks | 10 min | No |
| `mwn-airnow` | AQI + HMS smoke plumes + fire detections | 15 min | **Yes** (AQI only) |
| `mwn-satellite` | GOES-19 satellite tile URL index + loop builder | 5 min | No |

## Deployment (each service)

1. Push folder to its own GitHub repo (or as a subfolder with Render root directory setting)
2. Create a new **Web Service** on Render
3. Build command: `npm install`
4. Start command: `npm start`
5. Instance type: Free tier works fine
6. Node 18+ required (uses native `fetch`)

## API Keys

Only `mwn-airnow` requires an API key:
- Register free at https://docs.airnowapi.org/account/request/
- Set `AIRNOW_API_KEY` environment variable in Render dashboard
- Smoke and fire data work without any key

## Common Patterns

Every service follows the same conventions:
- **Express + CORS** — accessible from any browser source
- **`GET /status`** — health check with fetch count, error count, last poll time
- **GeoJSON output** — compatible with Leaflet, D3.js, MapLibre
- **`cache: 'no-store'`** — prevents stale data in XSplit/OBS
- **Enriched properties** — `_mwn_color`, `_mwn_label` fields for direct rendering
- **Failed fetches retain cache** — no data loss on transient errors

## Existing MWN Services

These new services complement the existing fleet:
- `mwn-glm-ingest` — GOES-19 GLM lightning data (Render, operational)
- IEM radar tiles — N0Q composite (direct client-side fetch)
- IEM SCIT storm attributes — NEXRAD storm cells (direct client-side fetch)
- NWS API — alerts, forecasts (direct client-side fetch)
