# MWN GOES-19 Satellite Imagery

Indexes available GOES-19 satellite imagery timestamps and serves tile URL templates for client-side rendering. Supports looping animation with frame lists.

## Endpoints

| Route | Description |
|-------|-------------|
| `GET /satellite` | All products + tile URLs + view configs |
| `GET /satellite/visible` | GeoColor visible imagery |
| `GET /satellite/infrared` | Clean IR window (Band 13) |
| `GET /satellite/watervapor` | Upper-level water vapor (Band 08) |
| `GET /satellite/watervapor_mid` | Mid-level water vapor (Band 09) |
| `GET /satellite/shortwave` | Shortwave IR (Band 07) |
| `GET /satellite/snow_ice` | Day snow/ice (Band 05) |
| `GET /satellite/{product}/loop` | Animation-ready frame list |
| `GET /satellite/timestamps` | Available timestamps for all products |
| `GET /status` | Service health |

## Architecture

Like the MRMS service, this indexes tile URLs rather than processing raw GOES data. Two tile sources:

- **SLIDER (RAMMB/CIRA)** — Timestamped tiles for loop animation
- **IEM** — Always-latest tiles for static views

Each product includes Leaflet-ready config and loop builder with recommended frame timing.

## Loop Endpoint

`GET /satellite/visible/loop?frames=12` returns:
```json
{
  "frames": [
    { "index": 0, "timestamp": "2026-03-08T16:00:00Z", "sliderTimestamp": "20260308160000" }
  ],
  "recommendedDelay": 150,
  "lastFrameDelay": 800
}
```

## Deploy on Render

1. Create a new **Web Service**
2. Build command: `npm install`
3. Start command: `npm start`
4. Node 18+ required, no API key needed
