// Публикует собранное приложение в корень сайта: один статический HTML
// на одном URL и для людей, и для поисковых роботов.
// Старые адреса /app/... middleware перенаправляет 301 сюда же.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEBAPP = path.resolve(HERE, '..');
const SITE = path.resolve(WEBAPP, '..');
const DIST = path.join(WEBAPP, 'dist');

if (!fs.existsSync(DIST)) {
  console.error('нет webapp/dist — сначала собери проект');
  process.exit(1);
}

// Генерируемые каталоги в корне, которые каждый раз пересобираются целиком.
const GENERATED_DIRS = ['_assets', 'news', 'movie', 'games', 'posts', 'movies'];
// Исходники сборки, лежащие в корне рядом с опубликованными страницами.
const PRESERVE = {
  oboi: new Set(['data.json']),
  music: new Set(['data.json']),
};

for (const dir of GENERATED_DIRS) {
  fs.rmSync(path.join(SITE, dir), { recursive: true, force: true });
}
for (const [dir, keep] of Object.entries(PRESERVE)) {
  const base = path.join(SITE, dir);
  if (!fs.existsSync(base)) continue;
  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (keep.has(entry.name)) continue;
    fs.rmSync(path.join(base, entry.name), { recursive: true, force: true });
  }
}
// Старый каталог /app больше не нужен: адреса /app/... обслуживает middleware.
fs.rmSync(path.join(SITE, 'app'), { recursive: true, force: true });

// dist/img (retro-обложки) докладывается к существующему img/ без затирания.
fs.cpSync(DIST, SITE, { recursive: true, force: true });

// Чистая страница 404: без скриптов, с noindex и ссылками на корень.
const NOT_FOUND_HTML = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, follow">
<title>404 — Страница не найдена | One1Game</title>
<link rel="canonical" href="https://one1game.org/404">
<style>
:root{color-scheme:light dark}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#eef2f5;color:#121b24;font-family:"Golos Text","Segoe UI",system-ui,-apple-system,Arial,sans-serif}
main{max-width:520px;text-align:center}
.code{font:700 84px/1 ui-monospace,"Cascadia Mono",Consolas,monospace;color:#0f7a2e;letter-spacing:-.04em}
h1{margin:18px 0 8px;font-size:26px;line-height:1.2}
p{margin:0 0 24px;color:#5b6672;font-size:15px;line-height:1.55}
.links{display:flex;flex-wrap:wrap;gap:10px;justify-content:center}
a{display:inline-block;padding:10px 18px;border-radius:10px;border:1px solid rgba(18,32,45,.14);color:#121b24;text-decoration:none;font-size:14px;font-weight:600;background:#fff}
a.primary{background:#0f7a2e;border-color:#0f7a2e;color:#fff}
a:hover{opacity:.85}
@media (prefers-color-scheme:dark){body{background:#05080b;color:#e2e8f0}p{color:#8f99a6}a{background:#0d1319;border-color:rgba(214,232,245,.14);color:#e2e8f0}a.primary{background:#5fe97f;border-color:#5fe97f;color:#03140a}}
</style>
</head>
<body>
<main>
  <div class="code">404</div>
  <h1>Страница не найдена</h1>
  <p>Возможно, она была удалена или перемещена. На главной — свежие материалы, фильмы по играм, обои и музыка.</p>
  <div class="links">
    <a class="primary" href="/">На главную</a>
  </div>
</main>
</body>
</html>
`;
fs.writeFileSync(path.join(SITE, '404.html'), NOT_FOUND_HTML, 'utf8');

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((sum, entry) => {
  const full = path.join(dir, entry.name);
  return sum + (entry.isDirectory() ? walk(full) : fs.statSync(full).size);
}, 0);
const countHtml = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((sum, entry) => {
  const full = path.join(dir, entry.name);
  if (entry.isDirectory()) return sum + countHtml(full);
  return sum + (entry.name === 'index.html' ? 1 : 0);
}, 0);

const pages = countHtml(DIST);
const mb = (walk(DIST) / 1024 / 1024).toFixed(2);
console.log(`опубликовано в корень сайта: ${pages} страниц, ${mb} МБ`);

// Список реально собранных страниц для functions/_middleware.js: старые URL
// ведём только туда, что существует. Никаких новых страниц не создаём.
const catalog = JSON.parse(fs.readFileSync(path.join(WEBAPP, 'src', 'data', 'catalog.json'), 'utf8'));
const movies = JSON.parse(fs.readFileSync(path.join(WEBAPP, 'src', 'data', 'movies.json'), 'utf8'));
const oboi = JSON.parse(fs.readFileSync(path.join(WEBAPP, 'src', 'data', 'oboi.json'), 'utf8'));
const appPages = {
  articles: catalog.items.map((item) => item.slug),
  movies: movies.items.map((movie) => String(movie.id)),
  oboi: oboi.categories.filter((category) => category.key !== 'all').map((category) => category.key),
};
fs.writeFileSync(
  path.join(SITE, 'functions', '_app-pages.js'),
  `// Сгенерировано webapp/scripts/publish.mjs. Не редактировать вручную.\nexport default ${JSON.stringify(appPages, null, 2)};\n`,
);
