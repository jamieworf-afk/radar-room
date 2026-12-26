# Radar Room

Jay's personal all-in-one radar room: live aircraft, ships, Windy weather and
the ISS on one dark, cockpit-style control-room screen. Built first as a Muse
app on 26 December 2026; this repo is the standalone version, structured so it
can be hosted anywhere or later folded into Tankopedia (tankopedia.co.uk) as a
"Live Radar" page.

## Features

- **✈ Aircraft** — live ADS-B traffic around your centre (default Welling, SE
  London), refreshing every 15 seconds. Military contacts in amber with a
  **Military only** switch (parked/ground military aircraft included), range
  selector (25–250 nm), tap-to-lock contact readout, contact list sorted by
  distance, a guarded **Find military — 250 nm sweep** button, and a clear
  "No military contacts in range" message instead of an empty sweep.
- **⚓ Ships** — VesselFinder AIS map embedded with the full official embed
  parameter set (a bare URL returns `400 Bad request`), a Voyage Radar
  alternate source, and launch links to MarineTraffic and MyShipTracking
  centred on your spot.
- **🌦 Windy** — Windy.com embed layers: wind, rain radar, temperature,
  pressure, waves, clouds.
- **🛰 ISS** — live space-station position with altitude, velocity and
  distance from your centre.
- **Move your centre** — jump-to presets (Thames Estuary, Dover Strait,
  Heathrow, RAF Brize Norton, Portsmouth/Solent), place-name search,
  tap-the-map-to-move mode, "use my location", and saved spots. The centre
  and spots persist in `localStorage`, and every system moves together.
- **Cockpit controls** — riveted panels, chunky toggle switches, guarded
  master buttons, instrument gauges and a radar sweep. Every switch works.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
```

The Vite dev server proxies aircraft requests to adsb.lol (see
`vite.config.ts`), so no keys or setup are needed locally.

## Build / host it

```bash
npm run build      # outputs dist/
npm run preview    # check the production build locally
```

`dist/` is a static site and can be hosted anywhere (Netlify, Vercel,
Cloudflare Pages, GitHub Pages, your own server). One catch: browsers cannot
call the ADS-B API directly (it sends no CORS headers), so production needs
the tiny proxy in [`proxy/adsb-proxy.mjs`](proxy/adsb-proxy.mjs) — or an
equivalent rewrite rule on your host — and the build pointed at it:

```bash
node proxy/adsb-proxy.mjs                       # listens on $PORT or 8787
VITE_ADSB_BASE=https://your-proxy.example/adsb npm run build
```

The ISS feed (wheretheiss.at) is proxied the same way in dev; in production
set `VITE_ISS_BASE` to a proxy path or call the API directly if its CORS
policy allows your origin at the time. No API keys or secrets anywhere —
`.env` files are git-ignored and none are needed.

## Data sources & terms

Check each provider's current terms before any public deployment; this is a
personal project and several feeds are free for personal/non-commercial use
only.

| System | Source | Notes |
| --- | --- | --- |
| Aircraft | [adsb.lol](https://adsb.lol) API (`api.adsb.lol/v2/lat/{lat}/lon/{lon}/dist/{nm}`, max 250 nm) | Free, no key. Data is **ODbL** — attribute adsb.lol contributors. No CORS headers, hence the proxy. Rate limits are dynamic; poll politely (this app: 15 s), send a descriptive User-Agent from the proxy, and contact adsb.lol before production/public use — a feeder-earned key may be required later. `dbFlags` bit 1 = military. Alternatives with the same readsb payload shape: airplanes.live (non-commercial, approval may be required) and adsb.fi opendata (attribution, 1 req/s). |
| Ships | [VesselFinder](https://www.vesselfinder.com/embed) embed; Voyage Radar; links to MarineTraffic / MyShipTracking | VesselFinder's embed is free for informational use on publicly accessible sites **using the official embed code/parameters** — keep their attribution/header. MarineTraffic/MyShipTracking are link-outs only; their data APIs are paid. |
| Weather | [Windy.com](https://www.windy.com) embed (`embed.windy.com/embed2.html`) | Free embed with Windy attribution; check Windy's terms for commercial/public use and layer availability. |
| ISS | [wheretheiss.at](https://wheretheiss.at) (`/v1/satellites/25544`) | Free, no key. |
| Base map | OpenStreetMap data, CARTO dark tiles | Keep the on-map attribution. Respect tile usage policies at scale. |
| Place search | OpenStreetMap Nominatim | Free with attribution; max ~1 request/second, no bulk/autocomplete abuse. |

## Tankopedia integration notes

If this becomes a public "Live Radar" page on Tankopedia:

- **Lazy-load it.** Only load maps/embeds/feeds when a visitor opens the page
  (or clicks "power on"), never on the archive homepage.
- **Bot traffic:** a large share of Tankopedia's measured visitors look like
  crawlers/scrapers. Don't let bots burn ADS-B/proxy quota — gate polling
  behind real interaction, cache proxy responses (the example proxy caches
  10 s), and consider a shared server-side cache so N visitors = 1 upstream
  request per interval.
- **Terms first:** confirm adsb.lol production use, VesselFinder embed
  conditions and Windy embed terms for a public, advertising-supported site
  before launch; budget for a paid AIS/ADS-B feed if free terms don't cover it.
- **Audience:** mostly desktop, China > US > UK — test tile/embed
  availability and performance for those regions, and keep the historical
  archive fast regardless of radar load.
- The React components here (`src/App.tsx`, `src/api.ts`) are deliberately
  framework-light so they can be lifted into the Lovable/Tank Archive codebase
  (Vite + React + TypeScript, same as Jay's other projects) with the proxy
  replaced by a Supabase Edge Function or host rewrite.

## Roadmap

- Lightning strikes layer, satellite passes beyond the ISS, airfield weather
  (METAR) readouts.
- Naval-vessel highlighting if a ship data source with vessel-type data and
  suitable terms is found.
- Alerts: "military contact within X nm" notifications.
- Shared/cached proxy deployment and Tankopedia "Live Radar" page.
