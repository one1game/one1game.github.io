// Копирует собранный dist в /app рядом с корнем сайта.
// Cloudflare Pages раздаёт папку как есть, поэтому в URL попадает /app/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DIST = path.join(ROOT, 'dist');
const TARGET = path.resolve(ROOT, '..', 'app');

if (!fs.existsSync(DIST)) {
  console.error('нет webapp/dist — сначала собери проект');
  process.exit(1);
}

fs.rmSync(TARGET, { recursive: true, force: true });
fs.cpSync(DIST, TARGET, { recursive: true });

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((sum, e) => {
  const p = path.join(dir, e.name);
  return sum + (e.isDirectory() ? walk(p) : fs.statSync(p).size);
}, 0);

const files = fs.readdirSync(TARGET).length;
const kb = (walk(TARGET) / 1024).toFixed(1);

// Корневая карта сайта: тот же список URL, но без индекса и без серверной
// прослойки /app/. Поисковикам проще забрать один прямой sitemap.
const SITEMAP_SRC = path.join(TARGET, 'sitemap.xml');
const SITEMAP_ROOT = path.resolve(ROOT, '..', 'sitemap.xml');
if (fs.existsSync(SITEMAP_SRC)) {
  fs.copyFileSync(SITEMAP_SRC, SITEMAP_ROOT);
  console.log('sitemap.xml обновлён в корне сайта');
}

// Список реально собранных страниц для functions/_middleware.js: старые URL
// ведём только туда, что существует в /app/. Никаких новых страниц не создаём.
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'data', 'catalog.json'), 'utf8'));
const movies = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'data', 'movies.json'), 'utf8'));
const oboi = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'data', 'oboi.json'), 'utf8'));
const appPages = {
  articles: catalog.items.map((item) => item.slug),
  movies: movies.items.map((movie) => String(movie.id)),
  oboi: oboi.categories.filter((category) => category.key !== 'all').map((category) => category.key),
};
fs.writeFileSync(
  path.resolve(ROOT, '..', 'functions', '_app-pages.js'),
  `// Сгенерировано webapp/scripts/publish.mjs. Не редактировать вручную.\nexport default ${JSON.stringify(appPages, null, 2)};\n`,
);

console.log(`опубликовано в app/: ${files} записей верхнего уровня, ${kb} КБ всего`);
