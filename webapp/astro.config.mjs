import { defineConfig } from 'astro/config';

// Приложение живёт в корне сайта: один URL и один HTML для людей и поисковых
// роботов. Старые адреса /app/... middleware перенаправляет 301 сюда же.
export default defineConfig({
  site: 'https://one1game.org',
  base: '/',
  outDir: './dist',
  trailingSlash: 'ignore',
  // Панель разработчика Astro внизу экрана не нужна: она путает с UI приложения.
  devToolbar: { enabled: false },
  build: {
    assets: '_assets',
    inlineStylesheets: 'auto',
  },
});
