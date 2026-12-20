// Cloudflare Pages Function (middleware).
//
// Сайт один: приложение живёт в корне (https://one1game.org/...), один и тот же
// статический HTML получают и люди, и поисковые роботы. Никакого разделения
// по User-Agent и никаких разных ответов для бота и человека.
//
// Задачи middleware:
//   1. www.one1game.org → one1game.org (301).
//   2. Старые адреса приложения /app/... → соответствующий корневой адрес (301).
//   3. Старые адреса сайта (/archive/<slug>, /kino/..., /oboi/...) → новые
//      корневые страницы (301), чтобы не терять переходы из поиска.
//   4. Всё остальное (статика, /api/, /go/, страницы, 404) отдаётся как есть.

const SITE = 'https://one1game.org';

// Никаких новых страниц: ниже только те адреса, которые реально собраны.
// Файл обновляется при каждой сборке (webapp/scripts/publish.mjs).
import APP_PAGES from './_app-pages.js';

const APP_ARTICLES = new Set(APP_PAGES.articles);
const APP_MOVIES = new Set(APP_PAGES.movies);
const APP_OBOI = new Set(APP_PAGES.oboi);

const ASSET_EXT =
  /\.(?:avif|bmp|csv|css|gif|ico|jpe?g|js|json|map|mjs|mp3|mp4|ogg|otf|pdf|png|svg|ttf|txt|wav|webm|webmanifest|webp|woff2?|xml)$/i;

const KEEP = new Set([
  '/robots.txt',
  '/sitemap.xml',
  '/rss.xml',
  '/favicon.ico',
  '/sw.js',
  '/googlee56722acc2e581a3.html',
  '/yandex_9af622e1d1878e9b.html',
  '/yandex_c55eb898fbfaf74b.html',
]);

// /app/путь → корневой путь. Обратное преобразование для 301 старых ссылок.
function rootFromApp(pathname) {
  if (pathname === '/app' || pathname === '/app/') return '/';
  if (!pathname.startsWith('/app/')) return '';
  const rest = pathname.slice(4);
  // Файлы (/img/..., /_assets/...) переносим без завершающего слэша.
  if (/\.[a-z0-9]+$/i.test(rest)) return rest;
  return rest.endsWith('/') ? rest : `${rest}/`;
}

// Старый сайт жил по адресам /archive/<slug>, /kino/..., /oboi/... и т. п.
// Поисковики до сих пор приводят на них людей, поэтому ведём не на главную,
// а на соответствующую новую страницу.
function legacyTarget(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;

  // Старые статьи: /archive/<slug> → /news/<slug>/.
  const article = path.match(/^\/archive\/([^/]+)$/);
  if (article && APP_ARTICLES.has(article[1])) return `/news/${article[1]}/`;

  // Обои, музыка, кино.
  if (path === '/oboi') return '/oboi/';
  const oboi = path.match(/^\/oboi\/([^/]+)$/);
  if (oboi && APP_OBOI.has(oboi[1])) return `/oboi/${oboi[1]}/`;
  if (path === '/music' || /^\/music\/[^/]+$/.test(path)) return '/music/';
  if (path === '/kino') return '/movie/';
  const kino = path.match(/^\/kino\/([^/]+)$/);
  if (kino) {
    const slug = kino[1].replace(/\.html$/, '');
    const id = (slug.match(/-(\d+)$/) || [])[1];
    return id && APP_MOVIES.has(id) ? `/movie/${id}/` : '/movie/';
  }

  // Разделы старого сайта.
  if (path === '/archive' || path === '/archive.html') return '/';
  if (path === '/skidki-na-igry' || path === '/skidki-na-igry.html') return '/';
  if (path === '/vo-chto-poigrat' || path === '/vo-chto-poigrat.html') return '/';
  if (path === '/triad-duel' || path === '/triad-duel.html') return '/';
  if (path === '/besplatnye-igry' || path === '/besplatnye-igry.html') return '/';

  // Подборки игр для слабых ПК.
  if (/^\/(?:igry-dlya-[^/]+|igry-bez-videokarty|besplatnye-igry-dlya-slabyh-pk|kooperativnye-igry-dlya-slabyh-pk|gonochnye-igry-dlya-slabyh-noutbukov|rpg-igry-dlya-slabyh-noutbukov|shuter-igry-dlya-slabyh-noutbukov|potyanet-li-[^/]+)(?:\.html)?$/.test(path)) {
    return '/';
  }

  const category = path.match(/^\/category\/([^/]+)$/);
  if (category) {
    const names = {
      'ii-i-tehnologii': 'ИИ и технологии',
      gajdy: 'Гайды',
      razrabotka: 'Разработка',
      obzory: 'Обзоры',
      'kino-i-igry': 'Кино и игры',
      analitika: 'Аналитика',
      konsoli: 'Консоли',
      trendy: 'Тренды',
      mnenie: 'Мнение',
    };
    if (names[category[1]]) return `/?cat=${encodeURIComponent(names[category[1]])}`;
  }

  return '';
}

export async function onRequest(context) {
  const url = new URL(context.request.url);

  if (url.hostname === 'www.one1game.org') {
    return Response.redirect('https://one1game.org' + url.pathname + url.search, 301);
  }

  const path = url.pathname;

  // Старые ссылки приложения (/app/...) ведут на те же страницы в корне.
  if (path === '/app' || path.startsWith('/app/')) {
    if (path === '/app/download') return Response.redirect(`${SITE}/download${url.search}`, 301);
    const root = rootFromApp(path);
    return Response.redirect(`${SITE}${root || '/'}${url.search}`, 301);
  }

  // Статика, служебные файлы, прокси скачивания и мини-игры /go/ не трогаем.
  if (KEEP.has(path)) return context.next();
  if (path === '/download') return context.next();
  if (path.startsWith('/api/')) return context.next();
  if (ASSET_EXT.test(path)) return context.next();
  if (path === '/go' || path.startsWith('/go/')) return context.next();

  // Канонические страницы сайта отдаём как есть, без редиректов.
  const canonicalPage =
    path === '/' ||
    /^\/news\/[^/]+\/$/.test(path) ||
    path === '/movie/' ||
    /^\/movie\/[^/]+\/$/.test(path) ||
    path === '/oboi/' ||
    /^\/oboi\/[^/]+\/$/.test(path) ||
    path === '/music/' ||
    /^\/music\/[a-z0-9-]+\/$/.test(path) ||
    path === '/games/';
  if (canonicalPage) return context.next();

  const legacy = legacyTarget(path);
  if (legacy) {
    const target = new URL(legacy, SITE);
    if (!target.search) target.search = url.search;
    return Response.redirect(target.toString(), 301);
  }

  // Существующие страницы и статику отдаёт Pages; неизвестный путь — его 404.
  return context.next();
}
