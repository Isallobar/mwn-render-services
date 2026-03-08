# MWN SPC Watches & Mesoscale Discussions

Polls SPC for active tornado/severe thunderstorm watches and mesoscale discussions, serves as GeoJSON.

## Endpoints

| Route | Description |
|-------|-------------|
| `GET /watches` | All active watch boxes |
| `GET /watches/tornado` | Tornado watches only |
| `GET /watches/severe` | Severe thunderstorm watches only |
| `GET /md` | Active mesoscale discussions |
| `GET /status` | Service health |

## Features

- SPC GeoJSON primary source with NWS API fallback for watches
- PDS (Particularly Dangerous Situation) detection for both tornado and severe watches
- Watch type classification with standard MWN colors
- 1-minute polling (watches change fast during active weather)

## Deploy on Render

1. Create a new **Web Service**
2. Connect this GitHub repo/folder
3. Build command: `npm install`
4. Start command: `npm start`
5. Node 18+ required
