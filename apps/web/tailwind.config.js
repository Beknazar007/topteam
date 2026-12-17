/** @type {import('tailwindcss').Config} */
// Цвета — CSS-переменные темы (src/styles/index.css) через color-mix, чтобы работали модификаторы прозрачности (/50).
const v = (name) => `color-mix(in srgb, var(--${name}) calc(<alpha-value> * 100%), transparent)`;

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: v('bg'),
        surface: v('surface'),
        surface2: v('surface2'),
        line: v('line'),
        text: v('text'),
        muted: v('muted'),
        dim: v('dim'),
        gold: v('gold'),
        teal: v('teal'),
        ok: v('ok'),
        err: v('err'),
        accent: v('accent'),
        onaccent: v('on-accent'),
        sheet: v('sheet'),
        ink: v('ink'),
        frame: v('frame'),
        hl: v('hl'),
        overlay: v('overlay'),
        tg: '#1876AE', // синий Telegram, чуть темнее фирменного #2AABEE: подпись на кнопке ≥ 4.5:1 (AC-65); одинаков в обеих темах
        ontg: '#F4FAFF', // текст на кнопке Telegram: почти белый, чисто белого нет нигде (AC-63)
      },
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
      borderRadius: { card: '20px' },
    },
  },
  plugins: [],
};
