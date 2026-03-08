# MWN NHC Tropical Cyclones

Polls NHC for active Atlantic tropical cyclones. Serves storm positions, forecast tracks, cones of uncertainty, and tropical weather outlooks.

## Endpoints

| Route | Description |
|-------|-------------|
| `GET /tropical` | Active storms summary (name, category, position) |
| `GET /tropical/storms` | Full storm details as GeoJSON FeatureCollection |
| `GET /tropical/:stormId` | Single storm by ID or name |
| `GET /tropical/outlook` | 2-day & 5-day tropical outlook images/GeoJSON |
| `GET /status` | Service health |

## Features

- Saffir-Simpson classification with standard color scale (TD through CAT5)
- Forecast track and cone of uncertainty GeoJSON when available
- Wind speed in knots and mph
- Pressure, movement direction/speed, advisory number
- Tropical Weather Outlook formation probability areas
- Most useful June–November (Atlantic hurricane season)

## Deploy on Render

1. Create a new **Web Service**
2. Build command: `npm install`
3. Start command: `npm start`
4. Node 18+ required, no API key needed
