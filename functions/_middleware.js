// Cloudflare Pages Function (middleware).
//
// Два правила сайта:
//   1. Публичная версия только одна — /app/. Всё за её пределами отдаёт
//      301 на https://one1game.org/app/ (и человеку, и роботу).
//   2. Человек получает приложение (HTML + клиентские скрипты), робот —
//      HTML-версию приложения: тот же серверный контент, но без единого
//      исполняемого скрипта. Структурированные данные (application/ld+json)
//      роботу остаются.
//
// Исключения из правила 1 — только то, без чего не живёт приложение:
// статика (картинки /img/..., css, js, json, шрифты, медиа), /api/,
// robots.txt, sitemap.xml, favicon, sw.js, подтверждения поисковиков
// и витрина мини-игр /go/.

const APP_HOME = 'https://one1game.org/app/';

// Никаких новых страниц: ниже только те адреса, которые уже собраны в /app/.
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
  '/favicon.ico',
  '/sw.js',
  '/googlee56722acc2e581a3.html',
  '/yandex_9af622e1d1878e9b.html',
  '/yandex_c55eb898fbfaf74b.html',
]);

// Поисковые и AI-краулеры, а также превью соцсетей.
const BOT_UA =
  /(?:googlebot|google-inspectiontool|storebot-google|yandex(?:[a-z]*bot|images|webmaster)|bingbot|bingpreview|duckduckbot|baiduspider|applebot|slurp|sogou|exabot|petalbot|bytespider|amazonbot|gptbot|oai-searchbot|chatgpt-user|claude(?:bot|-web)?|anthropic-ai|perplexitybot|youbot|ccbot|diffbot|mj12bot|ahrefsbot|semrushbot|dotbot|seznambot|mail\.ru_bot|stackrambler|facebookexternalhit|twitterbot|linkedinbot|telegrambot|whatsapp|slackbot|discordbot)/i;

function isBot(request) {
  return BOT_UA.test(request.headers.get('user-agent') || '');
}

// Убираем все скрипты (и клиентские данные тоже), оставляем только JSON-LD.
function stripScripts(html) {
  return html
    .replace(/<script\b(?![^>]*application\/ld\+json)[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*\/>/gi, '')
    .replace(/<link\b[^>]*rel=["']modulepreload["'][^>]*>/gi, '');
}

async function htmlForBot(context) {
  const res = await context.next();
  const type = res.headers.get('content-type') || '';
  if (!type.includes('text/html')) return res;

  const html = stripScripts(await res.text());
  const headers = new Headers(res.headers);
  headers.set('content-type', 'text/html; charset=utf-8');
  // Отдаём только роботу и не даём краулерам/кэшу смешать версии.
  headers.set('cache-control', 'private, max-age=0, no-store');
  headers.set('vary', 'User-Agent');
  headers.delete('content-length');
  headers.delete('etag');
  headers.delete('last-modified');

  return new Response(html, { status: res.status, headers });
}

// Старый сайт жил по адресам /archive/<slug>, /kino/..., /oboi/... и т. п.
// Поисковики до сих пор приводят на них людей, поэтому ведём не на главную,
// а на соответствующую страницу приложения: посетитель находит то, что искал,
// а накопленный вес ссылок не сгорает в редиректе на /app/.
function legacyTarget(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;

  // Статьи и обзоры игр: /archive/<slug> или /news/<slug>.
  // Ведём только на реально собранные страницы приложения.
  const article = path.match(/^\/(?:archive|news)\/([^/]+)$/);
  if (article && APP_ARTICLES.has(article[1])) return `/app/news/${article[1]}/`;

  // Обои, музыка, кино.
  if (path === '/oboi') return '/app/oboi/';
  const oboi = path.match(/^\/oboi\/([^/]+)$/);
  if (oboi) return APP_OBOI.has(oboi[1]) ? `/app/oboi/${oboi[1]}/` : '/app/oboi/';
  if (path === '/music' || /^\/music\/[^/]+$/.test(path)) return '/app/music/';
  if (path === '/kino') return '/app/movie/';
  const kino = path.match(/^\/kino\/([^/]+)$/);
  if (kino) {
    const slug = kino[1].replace(/\.html$/, '');
    const id = (slug.match(/-(\d+)$/) || [])[1];
    return id && APP_MOVIES.has(id) ? `/app/movie/${id}/` : '/app/movie/';
  }

  // Разделы старого сайта.
  if (path === '/archive' || path === '/archive.html') return '/app/';
  if (path === '/skidki-na-igry' || path === '/skidki-na-igry.html') return '/app/nav/?cat=deals';
  if (path === '/vo-chto-poigrat' || path === '/vo-chto-poigrat.html') return '/app/nav/?cat=random';
  if (path === '/triad-duel' || path === '/triad-duel.html') {
    return '/app/news/igry-v-telegram-bez-skachivaniya-triad-duel/';
  }
  if (path === '/besplatnye-igry' || path === '/besplatnye-igry.html') return '/app/nav/?cat=giveaways';

  // Подборки игр для слабых ПК.
  if (/^\/(?:igry-dlya-[^/]+|igry-bez-videokarty|besplatnye-igry-dlya-slabyh-pk|kooperativnye-igry-dlya-slabyh-pk|gonochnye-igry-dlya-slabyh-noutbukov|rpg-igry-dlya-slabyh-noutbukov|shuter-igry-dlya-slabyh-noutbukov|potyanet-li-[^/]+)(?:\.html)?$/.test(path)) {
    return '/app/nav/?cat=lowend';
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
    if (names[category[1]]) return `/app/?cat=${encodeURIComponent(names[category[1]])}`;
  }

  return '';
}

export async function onRequest(context) {
  const url = new URL(context.request.url);

  if (url.hostname === 'www.one1game.org') {
    return Response.redirect('https://one1game.org' + url.pathname + url.search, 301);
  }

  const path = url.pathname;
  const inApp = path === '/app' || path.startsWith('/app/');

  if (inApp) {
    return isBot(context.request) ? htmlForBot(context) : context.next();
  }

  if (KEEP.has(path)) return context.next();
  if (path.startsWith('/api/')) return context.next();
  if (ASSET_EXT.test(path)) return context.next();

  // Мини-игры /go/ — отдельная витрина, она остаётся рабочей.
  if (path === '/go' || path.startsWith('/go/')) return context.next();

  const legacy = legacyTarget(path);
  if (legacy) return Response.redirect(`https://one1game.org${legacy}`, 301);

  return Response.redirect(APP_HOME, 301);
}
