/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { MUSHAF_SHA256 } from './src/lib/mushaf-sha';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // Мусхаф (2.6 МБ) и шрифт листа не в precache (лимит 2 МБ): кешируются при первой загрузке после входа (AC-35).
      // Новая версия данных — новый ?v= в URL и новое имя кеша.
      workbox: {
        globIgnores: ['mushaf/**', 'fonts/**'],
        runtimeCaching: [
          {
            urlPattern: /\/mushaf\/mushaf-data\.js/,
            handler: 'CacheFirst',
            options: {
              cacheName: `mushaf-${MUSHAF_SHA256.slice(0, 8)}`,
              expiration: { maxEntries: 2 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /\/fonts\/.*\.woff2$/,
            handler: 'CacheFirst',
            options: { cacheName: 'fonts-v1', expiration: { maxEntries: 2 }, cacheableResponse: { statuses: [0, 200] } },
          },
        ],
      },
      includeAssets: ['apple-touch-icon.png'],
      manifest: {
        name: 'Kazyk · Хифз',
        short_name: 'Хифз',
        description: 'Трекер чтения и заучивания Корана',
        lang: 'ru',
        // Цвета темы «Бумага» (--bg в src/styles/index.css): тема по умолчанию при светлом телефоне
        theme_color: '#efe6cf',
        background_color: '#efe6cf',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        // Библиотеки — отдельными чанками: меняются реже кода приложения, дольше живут в кеше браузера,
        // и ни один чанк не больше 500 КБ (ревью: основной чанк был ~590 КБ).
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom|@remix-run)\//.test(id)) return 'react';
          if (id.includes('node_modules/@supabase/')) return 'supabase';
          if (id.includes('node_modules/@tanstack/')) return 'query';
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
  },
});
