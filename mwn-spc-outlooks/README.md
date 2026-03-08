# MWN SPC Convective Outlooks

Polls SPC for Day 1–3 categorical and probabilistic convective outlooks, serves as clean GeoJSON.

## Endpoints

| Route | Description |
|-------|-------------|
| `GET /outlooks` | All cached outlook products |
| `GET /outlooks/day1` | Day 1 categorical |
| `GET /outlooks/day2` | Day 2 categorical |
| `GET /outlooks/day3` | Day 3 categorical |
| `GET /outlooks/day1/torn` | Day 1 tornado probabilistic |
| `GET /outlooks/day1/hail` | Day 1 hail probabilistic |
| `GET /outlooks/day1/wind` | Day 1 wind probabilistic |
| `GET /outlooks/day2/torn` | Day 2 tornado probabilistic |
| `GET /outlooks/day2/hail` | Day 2 hail probabilistic |
| `GET /outlooks/day2/wind` | Day 2 wind probabilistic |
| `GET /status` | Service health |

## Deploy on Render

1. Create a new **Web Service**
2. Connect this GitHub repo/folder
3. Build command: `npm install`
4. Start command: `npm start`
5. Node 18+ required (uses native `fetch`)

## Polling

- SPC outlooks polled every **5 minutes**
- Features enriched with `_mwn_color` and `_mwn_label` for SPC risk levels
- Failed fetches retain previous cache (no data loss)
