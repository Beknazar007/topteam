import './stand/clock'; // первым: общее «сейчас» стенда для сида и воркеров (hub #18)
import { defineConfig, devices } from '@playwright/test';
import { ANON_KEY, API_URL, WEB_PORT, WEB_URL } from './stand/env';

// Стенд Kazyk · Хифз: сборка фронтенда (vite build → vite preview), направленная на API_URL, где бэкенда нет —
// запросы перехватывает Playwright и выполняет на PGlite со всеми миграциями (stand/backend.ts).
// Прод (topteam-kl7.pages.dev, *.supabase.co), Telegram и внешняя сеть не используются — см. fixtures/app.ts.
const DIST = '../../e2e/.web-dist';

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  reporter: [['list'], ['html', { open: 'never' }]],
  globalSetup: './stand/global-setup.ts',
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'ru-RU',
    timezoneId: 'Asia/Bishkek',
    colorScheme: 'light',
    // Service worker PWA мешает перехвату запросов; тест офлайн-мусхафа (AC-35) включает его сам
    serviceWorkers: 'block',
  },
  projects: [
    // Kazyk · Хифз — телефонное приложение: все тесты в мобильном виде (Pixel 7, ширина экрана 390px — правило CLAUDE.md).
    // Системный Chrome — без скачивания браузеров.
    { name: 'mobile', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, channel: 'chrome' } },
  ],
  webServer: {
    // Сборка в e2e/.web-dist (не трогает apps/web/dist), затем preview: service worker и кеш мусхафа как в проде
    command: `cd ../apps/web && npx vite build --outDir ${DIST} --emptyOutDir && npx vite preview --outDir ${DIST} --port ${WEB_PORT} --strictPort --host 127.0.0.1`,
    url: WEB_URL,
    reuseExistingServer: false,
    timeout: 180_000,
    // Переменные процесса сильнее apps/web/.env.local — фронтенд смотрит в стенд, а не в прод
    env: { VITE_SUPABASE_URL: API_URL, VITE_SUPABASE_ANON_KEY: ANON_KEY, VITE_TELEGRAM_BOT_USERNAME: 'KazykStandBot' },
  },
});
