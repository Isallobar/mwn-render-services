# MWN AirNow / Air Quality

Real-time AQI data, HMS smoke plume polygons, and fire detections for the mid-Atlantic region.

## Endpoints

| Route | Description |
|-------|-------------|
| `GET /aqi` | Current AQI observations (GeoJSON) |
| `GET /aqi/forecast` | AQI forecast for Maryland |
| `GET /smoke` | NOAA HMS smoke plume polygons |
| `GET /fires` | HMS fire detections near mid-Atlantic |
| `GET /status` | Service health |

## Setup

**AQI data requires a free API key:**
1. Register at https://docs.airnowapi.org/account/request/
2. Set `AIRNOW_API_KEY` environment variable in Render

**Smoke & fire data work without any API key.**

## Features

- EPA standard AQI color scale (Good → Hazardous)
- AQI for PM2.5, PM10, and Ozone
- NOAA HMS smoke plume polygons from satellite
- HMS fire detection points filtered to mid-Atlantic region
- 15-minute polling

## Deploy on Render

1. Create a new **Web Service**
2. Build command: `npm install`
3. Start command: `npm start`
4. Set env var: `AIRNOW_API_KEY=your_key_here`
5. Node 18+ required
