// Tiny optional proxy: browsers can't call api.adsb.lol directly (no CORS
// headers), so production hosting needs this — or an equivalent rewrite on
// your host (Netlify/Vercel/Cloudflare/nginx). No keys, no secrets.
//
//   node proxy/adsb-proxy.mjs          # listens on PORT or 8787
//   VITE_ADSB_BASE=https://your-proxy.example/adsb npm run build
//
// It only forwards the point/radius endpoint the app uses, caches briefly,
// and identifies itself with a descriptive User-Agent, as adsb.lol asks.

import { createServer } from 'node:http';

const PORT = process.env.PORT ?? 8787;
const cache = new Map(); // url -> { at, body }

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const match = url.pathname.match(
    /^\/adsb\/lat\/(-?[\d.]+)\/lon\/(-?[\d.]+)\/dist\/(\d{1,3})$/,
  );
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (!match) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'not found' }));
  }
  const [, lat, lon, dist] = match;
  const upstream = `https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/${Math.min(Number(dist), 250)}`;
  const hit = cache.get(upstream);
  if (hit && Date.now() - hit.at < 10_000) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(hit.body);
  }
  try {
    const r = await fetch(upstream, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'radar-room/0.1 (personal project; contact via GitHub jamieworf-afk)',
      },
    });
    const body = await r.text();
    if (r.ok) cache.set(upstream, { at: Date.now(), body });
    res.writeHead(r.status, { 'Content-Type': 'application/json' });
    res.end(body);
  } catch {
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'upstream unreachable' }));
  }
}).listen(PORT, () => console.log(`ADS-B proxy on :${PORT}`));
