// Проверка собранного сайта после публикации.
//
// Сайт один: каждый URL отдаёт один и тот же статический HTML и людям,
// и поисковым роботам. Скрипт следит, чтобы:
//   • каждая страница из sitemap была собрана и лежала в корне;
//   • canonical совпадал с URL из sitemap;
//   • в разметке не осталось контентных ссылок в старый /app/;
//   • в HTML были клиентские скрипты приложения, JSON-LD, title и description;
//   • старый каталог app/ и старые адреса в sitemap/rss не остались;
//   • 404.html была чистой и с noindex.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEBAPP = path.resolve(HERE, '..');
const ROOT = path.resolve(WEBAPP, '..');
const DIST = path.join(WEBAPP, 'dist');
const SITE = 'https://one1game.org';

const errors = [];
const fail = (message) => errors.push(message);

function htmlFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) htmlFiles(full, out);
    else if (entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

const relOf = (file, base) => path.relative(base, file).split(path.sep).join('/');

const distPages = new Set(
  htmlFiles(DIST)
    .map((file) => relOf(file, DIST))
    .filter((rel) => rel.endsWith('index.html')),
);

const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
if (!locs.length) fail('sitemap.xml пуст');
if (sitemap.includes('one1game.org/app/')) fail('в sitemap остались адреса /app/');

const expected = new Set();
let checked = 0;

for (const loc of locs) {
  if (!loc.startsWith(SITE)) {
    fail(`чужой URL в sitemap: ${loc}`);
    continue;
  }
  const pathname = loc.slice(SITE.length);
  // Витрина мини-игр /go/ живёт отдельно и в проверке не участвует.
  if (pathname.startsWith('/go/')) continue;

  const rel = pathname === '/' ? 'index.html' : `${pathname.replace(/^\//, '')}index.html`;
  expected.add(rel);

  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) {
    fail(`нет страницы в корне: /${rel}`);
    continue;
  }
  if (!distPages.has(rel)) fail(`страница не собрана в dist: /${rel}`);

  const html = fs.readFileSync(file, 'utf8');

  const canonical = (html.match(/<link rel="canonical" href="([^"]+)"/) || [])[1];
  if (canonical !== loc) fail(`${pathname}: canonical ${canonical || 'нет'} ≠ ${loc}`);

  if (!/<script\b[^>]*\bsrc=/i.test(html)) fail(`${pathname}: нет клиентских скриптов приложения`);
  if (!/application\/ld\+json/i.test(html)) fail(`${pathname}: нет JSON-LD`);
  if (!/<title>[^<]+<\/title>/i.test(html)) fail(`${pathname}: пустой title`);
  if (!/<meta\s+name=["']description["']\s+content=["'][^"']+["']/i.test(html)) {
    fail(`${pathname}: пустой meta description`);
  }
  if (/http-equiv=["']refresh["']/i.test(html)) fail(`${pathname}: meta refresh вместо контента`);

  // Контентные ссылки должны вести в корень, а не в старый /app/.
  for (const match of html.matchAll(/\bhref="([^"]*\/app\/[^"]*)"/g)) {
    const href = match[1];
    if (/\.(?:css|js|json|svg|png|jpe?g|webp|ico|webmanifest)$/i.test(href)) continue;
    fail(`${pathname}: ссылка в старый /app/: ${href}`);
  }

  checked++;
}

// Каждая собранная страница должна быть в sitemap.
for (const rel of distPages) {
  if (!expected.has(rel)) fail(`страница собрана, но её нет в sitemap: /${rel}`);
}

// Старый каталог /app/ больше не должен существовать.
if (fs.existsSync(path.join(ROOT, 'app'))) fail('старый каталог app/ всё ещё существует');

// RSS-лента: без старых адресов, со ссылками на корень.
const rssFile = path.join(ROOT, 'rss.xml');
if (!fs.existsSync(rssFile)) fail('нет rss.xml');
else {
  const rss = fs.readFileSync(rssFile, 'utf8');
  if (rss.includes('one1game.org/app/')) fail('в rss.xml остались адреса /app/');
  if (!/<item>/.test(rss)) fail('rss.xml пуст');
}

// Страница 404: чистая и noindex.
const notFound = path.join(ROOT, '404.html');
if (!fs.existsSync(notFound)) fail('нет корневой 404.html');
else {
  const html = fs.readFileSync(notFound, 'utf8');
  if (/<script\b/i.test(html)) fail('404.html содержит скрипты');
  if (!/noindex/i.test(html)) fail('404.html без noindex');
}

if (errors.length) {
  console.error(`Проверка провалена (${errors.length}):`);
  for (const message of errors) console.error(`  • ${message}`);
  process.exit(1);
}

console.log(`Проверка ок: ${checked} страниц, один корневой HTML для людей и поиска.`);
