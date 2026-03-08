# MWN WPC Excessive Rainfall Outlooks

Polls WPC for Day 1–3 Excessive Rainfall Outlooks (ERO) as GeoJSON polygons, plus QPF image URLs.

## Endpoints

| Route | Description |
|-------|-------------|
| `GET /ero` | All ERO outlooks + color scale |
| `GET /ero/day1` | Day 1 ERO (GeoJSON) |
| `GET /ero/day2` | Day 2 ERO |
| `GET /ero/day3` | Day 3 ERO |
| `GET /qpf` | QPF image URLs (Day 1-3 + 5-day) |
| `GET /status` | Service health |

## Features

- ERO risk levels: Marginal → Slight → Moderate → High
- Standard WPC color scheme applied to features
- Priority-sorted (higher risk drawn on top)
- QPF direct image URLs for overlay rendering
- 10-minute polling (EROs update 2-3x daily)

## Deploy on Render

1. Create a new **Web Service**
2. Build command: `npm install`
3. Start command: `npm start`
4. Node 18+ required, no API key needed
