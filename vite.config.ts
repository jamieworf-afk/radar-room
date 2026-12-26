import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The dev server proxies ADS-B requests to adsb.lol so the browser never
// hits CORS. In production, run proxy/adsb-proxy.mjs (or your host's
// equivalent rewrite) and point VITE_ADSB_BASE at it.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/adsb': {
        target: 'https://api.adsb.lol',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/adsb/, '/v2'),
        headers: { 'User-Agent': 'radar-room/0.1 (personal project)' },
      },
      '/iss': {
        target: 'https://api.wheretheiss.at',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/iss/, '/v1'),
      },
    },
  },
});
