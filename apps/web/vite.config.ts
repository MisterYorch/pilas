import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';
import { BlockList } from 'node:net';
import { MARCA } from './src/marca/paleta.js';

const https = process.env.TLS_CERT && process.env.TLS_KEY
  ? { cert: readFileSync(process.env.TLS_CERT), key: readFileSync(process.env.TLS_KEY) }
  : undefined;
const apiPort = Number(process.env.API_PORT ?? 8787);
if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535) throw new Error('API_PORT inválido.');
const proxy = {
  '/api': { target: `http://127.0.0.1:${apiPort}`, rewrite: (path: string) => path.replace(/^\/api/, '') },
};
const origenReservado = process.env.PILAS_DEMO_ORIGEN;
const redReservada = process.env.PILAS_DEMO_RED;
const cabecerasPublicas = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': [
    "default-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "img-src 'self' blob: data:",
    "style-src 'self' 'unsafe-inline'",
  ].join('; '),
};

export default defineConfig({
  plugins: [
    origenReservado ? {
      name: 'pilas-demo-reservada',
      configurePreviewServer({ httpServer, middlewares }) {
        const pares = new BlockList();
        if (redReservada) {
          const [ip, prefijo] = redReservada.split('/');
          pares.addSubnet(ip, Number(prefijo), 'ipv4');
        } else {
          pares.addAddress('127.0.0.1');
        }
        const origen = new URL(origenReservado);
        httpServer.prependListener('connection', (socket) => {
          const par = socket.remoteAddress;
          if (!par || !pares.check(par, 'ipv4')) socket.destroy();
        });
        middlewares.use((req, res, next) => {
          const host = req.headers[':authority'] ?? req.headers.host;
          if (host !== origen.host
            || (req.headers.origin && req.headers.origin !== origen.origin)) {
            res.statusCode = 403;
            res.end();
            return;
          }
          res.setHeader('Cache-Control', 'no-store');
          next();
        });
      },
    } : null,
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src/sincronizacion',
      filename: 'sw.ts',
      injectRegister: false,
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,webmanifest,png,svg,jpg,jpeg,webp,avif,ico,woff,woff2,ttf,otf}'],
      },
      manifest: {
        id: '/',
        name: MARCA.descriptor, // ADR 0009: distingue a Pilas de su homónimo.
        short_name: MARCA.nombre,
        description: MARCA.descriptor,
        lang: 'es-EC',
        theme_color: '#f8f8f5',
        background_color: '#f8f8f5',
        display: 'standalone',
        start_url: '/trabajos',
        scope: '/',
        icons: [
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: '/pilas-icono-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pilas-icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pilas-icono-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Trabajos', url: '/trabajos' },
          { name: 'Nuevo trabajo', url: '/trabajo/nuevo' },
          { name: 'Línea', url: '/trabajos?vista=linea' },
        ],
      },
    }),
  ],
  server: { https, proxy },
  preview: { https, proxy, cors: false, headers: origenReservado ? undefined : cabecerasPublicas },
});
