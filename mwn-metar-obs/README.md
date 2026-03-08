# MWN Surface Observations (METAR)

Real-time decoded METAR observations across the mid-Atlantic region via IEM ASOS networks.

## Endpoints

| Route | Description |
|-------|-------------|
| `GET /obs` | All mid-Atlantic stations (GeoJSON) |
| `GET /obs/md` | Maryland stations only |
| `GET /obs/:stationId` | Single station (e.g., `/obs/KBWI`) |
| `GET /status` | Service health |

## Features

- 7 ASOS networks: MD, VA, PA, DE, WV, DC, NJ
- Computed fields: feels-like (wind chill / heat index), relative humidity, compass wind direction
- Temp (F/C), dewpoint, wind speed/gust (mph + kts), visibility, pressure, sky condition, precip
- Raw METAR string included for each station
- Maryland stations flagged with `isMD: true` for easy filtering

## Deploy on Render

1. Create a new **Web Service**
2. Build command: `npm install`
3. Start command: `npm start`
4. Node 18+ required, no API key needed
