// Собирает данные для приложения из общего articles-data.js сайта.
// В демо попадают только страницы, открытые от индекса: 47 статей + 38 игр.
//
// На выходе два слоя:
//   1) src/data/catalog.json — лёгкий индекс для сетки и поиска (~56 КБ);
//   2) public/posts/<slug>.json — тело материала, грузится по требованию.
// Так приложение не тянет мегабайты разметки при старте: открыли карточку —
// приехал один файл, дальше он живёт в кэше service worker'а.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SITE = path.resolve(ROOT, '..');
const SOURCE = path.join(SITE, 'articles-data.js');
const OUT = path.join(ROOT, 'src', 'data', 'catalog.json');
const POSTS = path.join(ROOT, 'public', 'posts');
const MUSIC_SRC = path.join(SITE, 'music', 'data.json');
// Небольшой снимок каталога на случай, если API Audius недоступен.
const MUSIC_OUT = path.join(ROOT, 'public', 'music.json');
// Обложки для «обоев» вкладки «Музыка» (без загрузки всего снимка).
const MUSIC_ART_OUT = path.join(ROOT, 'src', 'data', 'music-art.json');
// Обои: страница oboi/ основного сайта. Категории — маленький файл для чипов,
// сами картинки — отдельный JSON в public, грузится при открытии вкладки.
const OBOI_SRC = path.join(SITE, 'oboi', 'data.json');
const OBOI_CATS_OUT = path.join(ROOT, 'src', 'data', 'oboi.json');
const OBOI_ITEMS_OUT = path.join(ROOT, 'public', 'oboi.json');
// Фильмы по играм: хаб kino/ основного сайта + страницы каждого фильма.
const KINO_DIR = path.join(SITE, 'kino');
const KINO_HUB = path.join(KINO_DIR, 'index.html');
const MOVIES_OUT = path.join(ROOT, 'src', 'data', 'movies.json');
const MOVIE_DETAILS = path.join(ROOT, 'public', 'movies');

// Разделы музыки: ключ группы в music/data.json → подпись в приложении.
const MUSIC_CATEGORIES = [
  ['lofi', 'Lo-Fi'],
  ['electronic', 'Electronic'],
  ['hip-hop', 'Hip-Hop'],
  ['rock', 'Rock'],
  ['chill', 'Chill'],
  ['sleep', 'Для сна'],
  ['relax', 'Релакс'],
  ['study', 'Для учёбы'],
  ['gaming', 'Для игр'],
  ['workout', 'Для тренировок'],
  ['dance', 'Танцевальная'],
  ['classical', 'Классическая'],
  ['soundtrack', 'Из фильмов'],
  ['drive', 'В дорогу'],
  ['dlya-dushi', 'Для души'],
  ['fun', 'Весёлая'],
];

const MONTHS = {
  января: '01', февраля: '02', марта: '03', апреля: '04', мая: '05', июня: '06',
  июля: '07', августа: '08', сентября: '09', октября: '10', ноября: '11', декабря: '12',
};

function toISO(value) {
  const v = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const m = v.match(/^(\d{1,2})\s+([а-яё]+)\s+(\d{4})$/i);
  if (m && MONTHS[m[2].toLowerCase()]) {
    return `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${String(m[1]).padStart(2, '0')}`;
  }
  return '';
}

// ── вырезание блоков по классу ──
// Внутри тела статьи живут реклама, форма подписки и дубли «похожих».
// Их в приложении быть не должно: вырезаем вместе с содержимым,
// считая вложенность одноимённых тегов, чтобы не оборвать разметку.
function cutBlock(html, tag, className) {
  const openRe = new RegExp(`<${tag}\\b[^>]*class="[^"]*\\b${className}\\b[^"]*"[^>]*>`, 'i');
  let out = html;
  for (;;) {
    const m = openRe.exec(out);
    if (!m) return out;

    const start = m.index;
    const scan = new RegExp(`<${tag}\\b|</${tag}\\s*>`, 'gi');
    scan.lastIndex = start + m[0].length;
    let depth = 1;
    let end = -1;
    let t;
    while ((t = scan.exec(out))) {
      if (t[0][1] === '/') {
        depth--;
        if (depth === 0) {
          end = scan.lastIndex;
          break;
        }
      } else if (!/\/>$/.test(t[0])) {
        depth++;
      }
    }
    if (end === -1) return out;
    out = out.slice(0, start) + out.slice(end);
  }
}

// Тело материала лежит в <article class="article-body">…</article>.
// Один и тот же шаблон у статей и у карточек игр.
function extractBody(slug) {
  const file = path.join(SITE, 'archive', `${slug}.html`);
  if (!fs.existsSync(file)) return '';

  const page = fs.readFileSync(file, 'utf8');
  const openRe = /<article\b[^>]*class="[^"]*\barticle-body\b[^"]*"[^>]*>/i;
  const m = openRe.exec(page);
  if (!m) return '';

  // В статьях иконки подключены через спрайт в <head>:
  //   <svg style="display:none"><symbol id="i-…">…</symbol></svg>
  // Тело статьи ссылается на них как <use href="#i-warning"/>. Без спрайта
  // ссылки остаются битыми, поэтому переносим symbols внутрь тела.
  const symbols = Array.from(page.matchAll(/<symbol\b[^>]*id="[^"]+"[^>]*>[\s\S]*?<\/symbol>/gi))
    .map((match) => match[0])
    .join('');
  const sprite = symbols
    ? `<svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true" focusable="false">${symbols}</svg>`
    : '';

  const from = m.index + m[0].length;
  // Внутри article-body встречаются вложенные <article> (карточки фильмов
  // с id-якорями). Простой indexOf('</article>') обрывал тело на первой
  // карточке и терял остальную статью, поэтому ищем закрывающий тег
  // с учётом вложенности.
  let to = -1;
  {
    const scan = /<article\b|<\/article\s*>/gi;
    scan.lastIndex = from;
    let depth = 1;
    let t;
    while ((t = scan.exec(page))) {
      if (t[0][1] === '/') {
        depth--;
        if (depth === 0) {
          to = t.index;
          break;
        }
      } else if (!/\/>$/.test(t[0])) {
        depth++;
      }
    }
  }
  if (to === -1) return '';
  let body = page.slice(from, to);

  body = body.replace(/<script[\s\S]*?<\/script>/gi, '');
  body = cutBlock(body, 'a', 'av-ad');
  body = cutBlock(body, 'a', 'av-banner');
  body = cutBlock(body, 'div', 'ad-banner-wrap');
  body = cutBlock(body, 'div', 'newsletter-box');
  // В части старых статей обёртка newsletter-box потерялась: блок подписки
  // остался прямо в теле (комментарий <!-- Подписка --> + форма). Вырезаем его
  // целиком, иначе в приложении показывается форма без стилей.
  body = body.replace(/<!--\s*Подписка\s*-->[\s\S]*?<div\s+class="newsletter-msg"[^>]*>\s*<\/div>/gi, '');
  body = cutBlock(body, 'form', 'newsletter-form');
  body = cutBlock(body, 'div', 'newsletter-msg');
  body = body.replace(/<p>\s*Аналитика индустрии, редкие цифры[\s\S]*?<\/p>/i, '');
  body = cutBlock(body, 'div', 'related-inline');
  body = cutBlock(body, 'div', 'game-movies');
  body = cutBlock(body, 'div', 'comments-section');
  body = cutBlock(body, 'div', 'reactions-section');

  // Осиротевшие закрывающие </div> (следствие вырезанных блоков) ломают
  // вёрстку статьи — вычищаем лишние закрывающие теги с конца.
  for (let excess = countTags(body, 'div'); excess > 0; excess--) {
    const last = body.lastIndexOf('</div>');
    if (last === -1) break;
    body = body.slice(0, last) + body.slice(last + '</div>'.length);
  }

  // Широкие таблицы на телефоне обрезались бы по краю: оборачиваем каждую
  // таблицу без готовой обёртки в прокручиваемый .table-wrap.
  body = body.replace(
    /(<div class="table-wrap">\s*<table\b[\s\S]*?<\/table>\s*<\/div>)|(<table\b[\s\S]*?<\/table>)/gi,
    (all, wrapped, bare) => wrapped || `<div class="table-wrap">${bare}</div>`,
  );

  return (sprite + body.replace(/\n{3,}/g, '\n\n').trim()).trim();
}

// Сколько закрывающих div лишних: >0 — не хватает открывающих.
function countTags(html, tag) {
  const open = (html.match(new RegExp(`<${tag}\\b`, 'gi')) || []).length;
  const close = (html.match(new RegExp(`</${tag}\\s*>`, 'gi')) || []).length;
  return close - open;
}

// Относительные ссылки и картинки в статьях указывают на основной сайт.
// В приложении такой путь дал бы 404 (/app/img/...), поэтому делаем абсолютным.
const SITE_URL = 'https://one1game.org';
function absoluteLinks(html) {
  return html
    .replace(/(\s(?:href|src|poster)=")\/(?!\/)/gi, `$1${SITE_URL}/`)
    .replace(/(\s(?:srcset|data-srcset)=")([^"]+)"/gi, (all, head, list) =>
      `${head}${String(list).replace(/(^|,\s*)\/(?!\/)/g, `$1${SITE_URL}/`)}"`);
}

// Категории старого сайта: путь → подпись в приложении (для фильтра ?cat=).
const LEGACY_CATEGORIES = {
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

// Внутренние ссылки старых статей ведут на адреса основного сайта, которые
// middleware перенаправляет на главную. Переписываем их на актуальные
// страницы сайта: человек не теряет статью, а робот — вес ссылки.
function appLinks(html, appSlugs) {
  return html.replace(/href="https:\/\/one1game\.org([^"#]*)(#[^"]*)?"/gi, (all, pathname, hash = '') => {
    const clean = pathname.replace(/\/+$/, '') || '/';
    let target = '';

    const article = clean.match(/^\/(?:archive|news)\/([^/]+)$/);
    if (article && appSlugs.has(article[1])) {
      target = `/news/${article[1]}/`;
    } else if (clean === '/kino') {
      target = '/movie/';
    } else if (clean === '/oboi') {
      target = '/oboi/';
    } else if (/^\/oboi\/[^/]+$/.test(clean)) {
      target = `/oboi/${clean.split('/').pop()}/`;
    } else if (clean === '/music' || /^\/music\/[^/]+$/.test(clean)) {
      target = '/music/';
    } else if (clean === '/archive' || clean === '/archive.html') {
      target = '/';
    } else if (clean === '/skidki-na-igry' || clean === '/skidki-na-igry.html') {
      target = '/';
    } else if (clean === '/vo-chto-poigrat' || clean === '/vo-chto-poigrat.html') {
      target = '/';
    } else if (clean === '/triad-duel' || clean === '/triad-duel.html' || clean === '/go') {
      target = '/';
    } else if (/^\/(?:igry-dlya-[^/]+|igry-bez-videokarty|besplatnye-igry-dlya-slabyh-pk|kooperativnye-igry-dlya-slabyh-pk|gonochnye-igry-dlya-slabyh-noutbukov|rpg-igry-dlya-slabyh-noutbukov|shuter-igry-dlya-slabyh-noutbukov|potyanet-li-[^/]+)(?:\.html)?$/.test(clean)) {
      target = '/';
    } else {
      const category = clean.match(/^\/category\/([^/]+)$/);
      if (category && LEGACY_CATEGORIES[category[1]]) {
        target = `/?cat=${encodeURIComponent(LEGACY_CATEGORIES[category[1]])}`;
      }
    }

    return target ? `href="${SITE_URL}${target}${hash}"` : all;
  });
}

function wordCount(html) {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1).length;
}

// ── подбор «Читать дальше» ──
// Прошлый вариант брал просто свежие материалы той же рубрики: в статье
// про Sega соседями оказывались нейросети и монетизация. Теперь сравниваем
// темы по словам заголовка и описания, рубрика даёт лишь небольшой бонус.
const STOP_WORDS = new Set([
  'этот', 'этого', 'этом', 'этой', 'этих', 'котор', 'котора', 'которы', 'которые',
  'чтобы', 'можно', 'нужно', 'будет', 'будут', 'есть', 'было', 'были', 'очень',
  'также', 'после', 'перед', 'через', 'между', 'свои', 'своих', 'своего', 'это',
  'обзор', 'обзоры', 'игра', 'игры', 'играх', 'игре', 'игру', 'игрок', 'игрока',
  'новый', 'новая', 'новое', 'новые', 'какой', 'какая', 'какие', 'почему',
  'лучшие', 'лучший', 'теперь', 'просто', 'более', 'менее', 'самый', 'самые',
  'the', 'and', 'with', 'for', 'that', 'this', 'from', 'game', 'games',
]);

// Грубый стемминг: сравниваем первые пять символов, чтобы «игровой»,
// «игровая» и «игровые» считались одним словом.
function topicKeys(item) {
  const text = `${item.title} ${item.excerpt}`.toLowerCase().replace(/[^a-zа-яё0-9-]+/gi, ' ');
  const keys = new Set();
  for (const word of text.split(/\s+/)) {
    if (word.length < 4 || STOP_WORDS.has(word)) continue;
    keys.add(word.slice(0, 5));
  }
  return keys;
}

const topicIndex = new Map();
function keysOf(item) {
  if (!topicIndex.has(item.slug)) topicIndex.set(item.slug, topicKeys(item));
  return topicIndex.get(item.slug);
}

function pickRelated(item) {
  const bySlug = new Map(items.map((o) => [o.slug, o]));
  const chosen = [];
  const seen = new Set([item.slug]);

  // 1. Ручной список автора — он важнее любого алгоритма.
  for (const slug of item.relatedSlugs) {
    const hit = bySlug.get(slug);
    if (hit && !seen.has(hit.slug)) {
      chosen.push(hit);
      seen.add(hit.slug);
    }
  }

  // 2. Похожие по теме: минимум два общих слова. Одиночное совпадение
  //    («игра», «начать») тянет случайные материалы, поэтому его отсекаем.
  const mine = keysOf(item);
  const scored = items
    .filter((o) => !seen.has(o.slug))
    .map((o) => {
      const keys = keysOf(o);
      let overlap = 0;
      for (const key of keys) if (mine.has(key)) overlap++;
      return { item: o, overlap };
    })
    .filter((entry) => entry.overlap >= 2)
    .sort(
      (a, b) =>
        b.overlap - a.overlap ||
        Number(b.item.category === item.category) - Number(a.item.category === item.category) ||
        (b.item.dateISO || '').localeCompare(a.item.dateISO || ''),
    );

  for (const entry of scored) {
    if (chosen.length >= 6) break;
    chosen.push(entry.item);
    seen.add(entry.item.slug);
  }

  // 3. Подстраховка: если тема редкая, добираем свежим из той же рубрики,
  //    чтобы блок не оставался с одной карточкой.
  if (chosen.length < 4) {
    for (const o of items) {
      if (chosen.length >= 4) break;
      if (seen.has(o.slug) || o.category !== item.category) continue;
      chosen.push(o);
      seen.add(o.slug);
    }
  }

  return chosen.slice(0, 6).map((o) => ({
    slug: o.slug,
    title: o.title,
    category: o.category,
    date: o.date,
    image: o.image,
  }));
}


const raw = fs.readFileSync(SOURCE, 'utf8');
const start = raw.indexOf('= [');
const end = raw.lastIndexOf('];');
const all = JSON.parse(raw.slice(start + 2, end + 1));

const items = all
  .filter((a) => a && a.url && !a.noindex)
  .map((a) => {
    const isGame = a.category === 'Обзоры';
    return {
      slug: a.url.split('/').filter(Boolean).pop() || '',
      url: `https://one1game.org${a.url}`,
      path: a.url,
      title: a.title || '',
      excerpt: a.excerpt || '',
      category: a.category || '',
      date: a.date || '',
      dateISO: toISO(a.updated) || toISO(a.date),
      // Даты публикации и правки по отдельности: по ним считается бейдж
      // «DROP» (новая публикация) и «ОБНОВЛЕНО» (правка старой).
      published: toISO(a.date),
      updatedISO: toISO(a.updated) || toISO(a.date),
      // Обложки своего сайта храним путём от корня (/img/...): тогда они
      // работают и на локальном сервере, и на продакшене. Внешние — как есть.
      image: a.image ? String(a.image).replace(/^https?:\/\/one1game\.org(?=\/)/i, '') : '',
      // Автор может вручную задать «Читать дальше» — эти ссылки идут первыми.
      relatedSlugs: Array.isArray(a.related) ? a.related : [],
      game: isGame,
      read: Math.max(1, Math.round(((a.excerpt || '').split(/\s+/).length || 0) / 40)) || 1,
    };
  })
  // Лента — строго по дате публикации (так на карточках и написано).
  // Дата правки идёт только вторым ключом, чтобы не поднимать старые
  // материалы наверх из-за обновления текста.
  .sort(
    (a, b) =>
      (b.published || '').localeCompare(a.published || '') ||
      (b.dateISO || '').localeCompare(a.dateISO || ''),
  );

// ── тела материалов ──
fs.rmSync(POSTS, { recursive: true, force: true });
fs.mkdirSync(POSTS, { recursive: true });

let bodies = 0;
let bytes = 0;
const appSlugs = new Set(items.map((item) => item.slug));
for (const item of items) {
  const html = appLinks(absoluteLinks(extractBody(item.slug)), appSlugs);
  if (!html) {
    item.read = 1;
    continue;
  }
  bodies++;

  const words = wordCount(html);
  item.read = Math.max(1, Math.round(words / 180));

  const related = pickRelated(item);

  const json = JSON.stringify({
    slug: item.slug,
    title: item.title,
    excerpt: item.excerpt,
    category: item.category,
    date: item.date,
    dateISO: item.dateISO,
    published: item.published,
    updatedISO: item.updatedISO,
    image: item.image,
    read: item.read,
    words,
    html,
    related,
  });
  fs.writeFileSync(path.join(POSTS, `${item.slug}.json`), json, 'utf8');
  bytes += Buffer.byteLength(json);
}

// ── бейджи свежести ──
// DROP — материал опубликован недавно, ОБНОВЛЕНО — у старого обновили текст.
// Оба живут ровно три календарных дня от своей даты, потом исчезают.
// Даты в articles-data.js ставятся по календарю автора, а сервер считает дни
// по UTC, поэтому один день «вперёд» тоже считаем свежим — иначе статья,
// опубликованная вечером в часовом поясе впереди UTC, осталась бы без бейджа.
const DAY_MS = 86400000;
const nowDay = Math.floor(Date.now() / DAY_MS);
const dayNumber = (iso) => {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(t) ? null : Math.floor(t / DAY_MS);
};
const isFresh = (diff) => diff >= -1 && diff < 3;

for (const item of items) {
  const pubDiff = item.published ? nowDay - dayNumber(item.published) : Infinity;
  const updDiff = item.updatedISO ? nowDay - dayNumber(item.updatedISO) : Infinity;
  const isNew = isFresh(pubDiff);
  const isUpdated = !isNew && item.updatedISO !== item.published && isFresh(updDiff);
  item.badge = isNew ? 'new' : isUpdated ? 'updated' : '';
}

const categories = [...new Set(items.map((i) => i.category))];
const stats = {
  total: items.length,
  articles: items.filter((i) => !i.game).length,
  games: items.filter((i) => i.game).length,
  categories: categories.length,
  generated: new Date().toISOString().slice(0, 10),
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ stats, categories, items }, null, 0), 'utf8');

const kb = (fs.statSync(OUT).size / 1024).toFixed(1);
const mb = (bytes / 1024 / 1024).toFixed(2);
console.log(
  `каталог: ${stats.total} материалов (${stats.articles} статей, ${stats.games} игр), ${kb} КБ → src/data/catalog.json`
);
console.log(`тела: ${bodies} файлов, ${mb} МБ → public/posts/ (грузятся по одному)`);

// ── музыка ──
// Треки берём из общего каталога сайта. В приложении нужен только лёгкий
// индекс: обложка, название, артист и группы, в которых трек встречается.
if (fs.existsSync(MUSIC_SRC)) {
  const source = JSON.parse(fs.readFileSync(MUSIC_SRC, 'utf8'));
  const groups = source.genres || {};
  const byId = new Map();

  const musicCategories = MUSIC_CATEGORIES
    .filter(([key]) => Array.isArray(groups[key]) && groups[key].length)
    .map(([key, label]) => {
      let count = 0;
      for (const track of groups[key]) {
        if (!track || !track.id || track.is_delete || track.is_unlisted || track.is_streamable === false) continue;
        if (track.access && track.access.stream === false) continue;

        let item = byId.get(track.id);
        if (!item) {
          item = {
            id: track.id,
            title: track.title || '',
            artist: (track.user && track.user.name) || '',
            genre: track.genre || '',
            duration: Number(track.duration) || 0,
            plays: Number(track.play_count) || 0,
            art: (track.artwork && (track.artwork['480x480'] || track.artwork['1000x1000'])) || '',
            date: track.release_date || '',
            groups: [],
          };
          byId.set(track.id, item);
        }
        item.groups.push(key);
        count++;
      }
      return { key, label, count };
    });

  const tracks = [...byId.values()]
    .map((track) => ({ ...track, groups: [...new Set(track.groups)] }))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  fs.writeFileSync(MUSIC_OUT, JSON.stringify({
    generated: new Date().toISOString().slice(0, 10),
    categories: musicCategories,
    tracks,
  }), 'utf8');

  const musicKb = (fs.statSync(MUSIC_OUT).size / 1024).toFixed(1);
  console.log(`музыка: ${tracks.length} треков, ${musicKb} КБ → public/music.json`);

  // Обложки для «обоев» категорий музыки. Часть треков лежит на мёртвых
  // нодах Audius — такие обложки отсеиваем, чтобы не было битых картинок.
  const AUDIUS_ART_CACHE = path.join(ROOT, '.cache', 'audius-art.json');
  const AUDIUS_ART_TTL = 7 * 24 * 60 * 60 * 1000;
  let audiusArt = {};
  try {
    audiusArt = JSON.parse(fs.readFileSync(AUDIUS_ART_CACHE, 'utf8')) || {};
  } catch {
    audiusArt = {};
  }

  const audiusArtOk = async (url) => {
    const hit = audiusArt[url];
    if (hit && Date.now() - hit.ts < AUDIUS_ART_TTL) return hit.ok;
    try {
      const res = await fetch(url, {
        method: 'HEAD',
        headers: { 'User-Agent': 'One1GameApp/1.0 (+https://one1game.org)' },
        signal: AbortSignal.timeout(8000),
      });
      audiusArt[url] = { ok: res.ok, ts: Date.now() };
      return res.ok;
    } catch {
      audiusArt[url] = { ok: false, ts: Date.now() };
      return false;
    }
  };

  const rawArts = [...new Set(tracks.map((track) => track.art).filter(Boolean))].slice(0, 48);
  const liveArts = [];
  for (const url of rawArts) {
    if (await audiusArtOk(url)) liveArts.push(url);
  }
  // Если сети нет совсем — оставляем исходный список, карточки догрузят fallback.
  const pool = liveArts.length ? liveArts : rawArts;
  const arts = Array.from({ length: 48 }, (_, i) => pool[i % (pool.length || 1)]).filter(Boolean);

  fs.writeFileSync(MUSIC_ART_OUT, JSON.stringify({ arts }), 'utf8');
  fs.mkdirSync(path.dirname(AUDIUS_ART_CACHE), { recursive: true });
  fs.writeFileSync(AUDIUS_ART_CACHE, JSON.stringify(audiusArt), 'utf8');
}

// HTML-сущности в текстах статей и описаниях.
const decode = (value) => String(value || '')
  .replace(/&#39;|&apos;/g, "'")
  .replace(/&quot;/g, '"')
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));

// ── обои (страница oboi/ основного сайта) ───────────────────────────
// Данные уже собраны генератором сайта: 24 картинки на главной и по 24
// в каждой подборке. Переносим их без изменений, оставляя только поля,
// которые нужны карточке и просмотрщику.
const OBOI_LABELS = [
  ['games', 'Игры'],
  ['neon', 'Неон'],
  ['cyberpunk', 'Киберпанк'],
  ['anime', 'Аниме'],
  ['dark', 'Тёмные'],
  ['retro', 'Ретро'],
  ['fantasy', 'Фэнтези'],
  ['4k', '4K'],
  ['1920x1080', '1920×1080'],
  ['2560x1440', '2560×1440'],
  ['phone', 'Телефон'],
  ['ultrawide', 'Ultrawide'],
  ['cyberpunk-2077', 'Cyberpunk 2077'],
  ['elden-ring', 'Elden Ring'],
  ['genshin-impact', 'Genshin Impact'],
  ['gta-5', 'GTA V'],
  ['minecraft', 'Minecraft'],
  ['counter-strike', 'Counter-Strike'],
  ['valorant', 'Valorant'],
  ['the-witcher-3', 'The Witcher 3'],
  ['star-wars', 'Star Wars'],
  ['dota-2', 'Dota 2'],
  ['league-of-legends', 'League of Legends'],
  ['fortnite', 'Fortnite'],
  ['dark-souls', 'Dark Souls'],
  ['god-of-war', 'God of War'],
  ['red-dead-redemption-2', 'RDR 2'],
  ['hollow-knight', 'Hollow Knight'],
];

if (fs.existsSync(OBOI_SRC)) {
  const source = JSON.parse(fs.readFileSync(OBOI_SRC, 'utf8'));
  const wall = (item) => ({
    id: item.id,
    thumb: item.thumb,
    full: item.full,
    page: item.page,
    w: item.width,
    h: item.height,
    res: item.res,
    ratio: Number(item.ratio) || (item.width && item.height ? item.width / item.height : 0),
    size: Number(item.file_size) || 0,
  });

  const items = { all: (source.home || []).map(wall) };
  const categories = [{
    key: 'all',
    label: 'Все',
    count: source.total || items.all.length,
    cover: items.all[0]?.thumb || '',
  }];

  for (const [key, label] of OBOI_LABELS) {
    const page = source.pages?.[key];
    if (!page || !Array.isArray(page.items) || !page.items.length) continue;
    items[key] = page.items.map(wall);
    categories.push({
      key,
      label,
      count: source.presets?.[key] || page.total || items[key].length,
      cover: items[key][0]?.thumb || '',
    });
  }

  fs.writeFileSync(OBOI_CATS_OUT, JSON.stringify({
    updated: String(source.generatedAt || '').slice(0, 10),
    total: source.total || items.all.length,
    categories,
  }), 'utf8');

  // Прокси сайта упирается в лимит Wallhaven (45 запросов в минуту на общий
  // IP), поэтому архив собираем заранее напрямую: по каждой подборке —
  // популярные, новые и топ за месяц. Приложение берёт API, а при 429
  // показывает этот архив с теми же сортировками.
  const WALLHAVEN_API = 'https://wallhaven.cc/api/v1/search';
  const WALLHAVEN_UA = 'One1GameApp/1.0 (+https://one1game.org)';
  const WALLHAVEN_CACHE = path.join(ROOT, '.cache', 'wallhaven-v2.json');
  const WALLHAVEN_TTL = 7 * 24 * 60 * 60 * 1000;
  const WALL_SORTS = ['favorites', 'date_added', 'toplist'];
  const WALL_FILTERS = {
    all: {},
    games: { q: 'game' },
    neon: { q: 'neon' },
    cyberpunk: { q: 'cyberpunk' },
    anime: { q: 'anime' },
    dark: { q: 'dark' },
    retro: { q: 'retro' },
    fantasy: { q: 'fantasy' },
    '4k': { atleast: '3840x2160', ratios: '16x9' },
    '1920x1080': { resolutions: '1920x1080', ratios: '16x9' },
    '2560x1440': { resolutions: '2560x1440', ratios: '16x9' },
    phone: { atleast: '1080x1920', ratios: '9x16' },
    ultrawide: { atleast: '3440x1440', ratios: '21x9' },
    'cyberpunk-2077': { q: 'cyberpunk 2077' },
    'elden-ring': { q: 'elden ring' },
    'genshin-impact': { q: 'genshin impact' },
    'gta-5': { q: 'gta 5' },
    minecraft: { q: 'minecraft' },
    'counter-strike': { q: 'counter strike' },
    valorant: { q: 'valorant' },
    'the-witcher-3': { q: 'the witcher 3' },
    'star-wars': { q: 'star wars' },
    'dota-2': { q: 'dota 2' },
    'league-of-legends': { q: 'league of legends' },
    fortnite: { q: 'fortnite' },
    'dark-souls': { q: 'dark souls' },
    'god-of-war': { q: 'god of war' },
    'red-dead-redemption-2': { q: 'red dead redemption 2' },
    'hollow-knight': { q: 'hollow knight' },
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const wallFromApi = (item) => ({
    id: item.id,
    thumb: item.thumbs?.large || item.thumbs?.original || item.path,
    full: item.path,
    page: item.url,
    w: Number(item.dimension_x) || 0,
    h: Number(item.dimension_y) || 0,
    res: item.resolution,
    ratio: Number(item.ratio) || (item.dimension_x ? item.dimension_x / item.dimension_y : 0),
    size: Number(item.file_size) || 0,
  });

  async function wallPage(key, sorting, page) {
    const params = new URLSearchParams({
      categories: '110',
      purity: '100',
      sorting,
      page: String(page),
    });
    if (sorting === 'toplist') params.set('topRange', '1y');
    const filter = WALL_FILTERS[key] || {};
    for (const [name, value] of Object.entries(filter)) params.set(name, value);
    if (!filter.q && !filter.atleast && !filter.resolutions) params.set('atleast', '1920x1080');

    const res = await fetch(`${WALLHAVEN_API}?${params.toString()}`, {
      headers: { 'User-Agent': WALLHAVEN_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`Wallhaven ${res.status}`);
    return res.json();
  }

  let cache = null;
  try {
    cache = JSON.parse(fs.readFileSync(WALLHAVEN_CACHE, 'utf8'));
  } catch {
    cache = null;
  }

  let sorts = cache?.sorts || {};
  if (!cache || Date.now() - Number(cache.saved || 0) > WALLHAVEN_TTL) {
    const previous = sorts;
    sorts = {};
    const keys = ['all', ...OBOI_LABELS.map(([key]) => key)];
    let fetched = 0;
    let failed = 0;

    for (const key of keys) {
      sorts[key] = {};
      for (const sorting of WALL_SORTS) {
        // Для «Все» берём три страницы — 72 картинки на каждую сортировку.
        const pages = key === 'all' ? 3 : 1;
        const list = [];
        for (let page = 1; page <= pages; page++) {
          try {
            const json = await wallPage(key, sorting, page);
            for (const item of json.data || []) list.push(wallFromApi(item));
            fetched++;
          } catch (error) {
            failed++;
            console.warn(`  обои: ${key}/${sorting}/${page} — ${error.message}`);
            break;
          }
          // Лимит Wallhaven — 45 запросов в минуту: держимся около 38.
          await sleep(1600);
        }
        const seen = new Set();
        const unique = list.filter((item) => item.id && !seen.has(item.id) && seen.add(item.id));
        // Неудачная страница не должна обнулять прошлый удачный архив.
        sorts[key][sorting] = unique.length ? unique : previous[key]?.[sorting] || [];
      }
    }

    fs.mkdirSync(path.dirname(WALLHAVEN_CACHE), { recursive: true });
    fs.writeFileSync(WALLHAVEN_CACHE, JSON.stringify({ saved: Date.now(), sorts }), 'utf8');
    console.log(`  wallhaven: ${fetched} страниц, ошибок ${failed}`);
  }

  // Основной список — популярные; сортировки «новые» и «топ» лежат рядом.
  const archive = { ...items };
  for (const [key, value] of Object.entries(sorts)) {
    if (value.favorites?.length) archive[key] = value.favorites;
  }

  fs.writeFileSync(OBOI_ITEMS_OUT, JSON.stringify({ items: archive, sorts }), 'utf8');

  const walls = Object.values(archive).reduce((sum, list) => sum + list.length, 0);
  console.log(`обои: ${categories.length - 1} подборок, ${walls} картинок → src/data/oboi.json + public/oboi.json`);
}

// ── фильмы по играм (kino/ основного сайта) ─────────────────────────
// Индекс хаба — карточки и две секции; по каждому фильму отдельный JSON
// с постером, фактами, сюжетом, актёрами, трейлером и интересными фактами.
if (fs.existsSync(KINO_HUB)) {
  const decode = (value) => String(value || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
  const text = (value) => decode(String(value || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

  const hub = fs.readFileSync(KINO_HUB, 'utf8');
  const updated = (hub.match(/обновлено\s+(\d{4}-\d{2}-\d{2})/) || [])[1] || '';
  const items = [];

  // Режем хаб по заголовкам секций и разбираем карточки в каждой.
  const chunks = hub.split(/<div class="section-header">/).slice(1);
  for (const chunk of chunks) {
    const heading = text((chunk.match(/^([\s\S]*?)<\/div>/) || [])[1]);
    const section = heading.includes('Скоро') ? 'upcoming' : heading.includes('вышли') ? 'released' : '';
    if (!section) continue;
    const body = chunk.split(/<div class="section-header">/)[0];

    const cardRe = /<article class="mv-card">([\s\S]*?)<\/article>/g;
    let card;
    while ((card = cardRe.exec(body))) {
      const block = card[1];
      const href = (block.match(/<a class="mv-poster" href="([^"]+)"/)
        || block.match(/<b><a href="([^"]+)"/) || [])[1] || '';
      const title = text((block.match(/<b><a href="[^"]+">([\s\S]*?)<\/a><\/b>/) || [])[1]);
      const date = text((block.match(/<small>([\s\S]*?)<\/small>/) || [])[1]);
      const overview = text((block.match(/<p>([\s\S]*?)<\/p>/) || [])[1]);
      const poster = (block.match(/<img src="([^"]+)"/) || [])[1] || '';
      const slug = (href.split('/').pop() || '').replace(/\.html$/, '');
      const id = (slug.match(/-(\d+)$/) || [])[1] || slug;
      if (!slug || !title) continue;
      items.push({ id, slug, title, date, poster, overview, section, genres: '', rating: '' });
    }
  }

  fs.mkdirSync(MOVIE_DETAILS, { recursive: true });
  for (const movie of items) {
    const file = path.join(KINO_DIR, `${movie.slug}.html`);
    if (!fs.existsSync(file)) continue;
    const page = fs.readFileSync(file, 'utf8');

    const sectionHtml = (name) => {
      const re = new RegExp(`<h2>${name}</h2>([\\s\\S]*?)(?=<h2>|<a class="mv-back"|$)`, 'i');
      return (page.match(re) || [])[1] || '';
    };

    const tagline = text((page.match(/<p class="mv-film-tagline">([\s\S]*?)<\/p>/) || [])[1]).replace(/^«|»$/g, '');
    const poster = (page.match(/<div class="mv-film-poster"><img src="([^"]+)"/) || [])[1] || movie.poster;
    const overview = text((page.match(/<p class="mv-film-overview">([\s\S]*?)<\/p>/) || [])[1]) || movie.overview;
    const factsHtml = (page.match(/<div class="mv-facts">([\s\S]*?)<\/div>/) || [])[1] || '';
    const facts = Array.from(factsHtml.matchAll(/<span>([\s\S]*?)<\/span>/g))
      .map((match) => text(match[1]))
      .filter(Boolean);
    const trailer = (page.match(/youtube-nocookie\.com\/embed\/([A-Za-z0-9_-]+)/) || [])[1] || '';
    // Кадр для фона карточки: обложка трейлера (1280×720). У фильмов без
    // трейлера остаётся размытый постер.
    const backdrop = trailer ? `https://i.ytimg.com/vi/${trailer}/maxresdefault.jpg` : '';
    const plot = text(sectionHtml('Сюжет'));
    const factsList = Array.from(sectionHtml('Факты о фильме').matchAll(/<li>([\s\S]*?)<\/li>/g))
      .map((match) => text(match[1]))
      .filter(Boolean);
    const trivia = Array.from(sectionHtml('Интересные факты').matchAll(/<li>([\s\S]*?)<\/li>/g))
      .map((match) => text(match[1]))
      .filter(Boolean);
    const cast = Array.from(sectionHtml('В ролях').matchAll(/<div><b>([\s\S]*?)<\/b>([\s\S]*?)<\/div>/g))
      .map((match) => ({ name: text(match[1]), role: text(match[2]) }))
      .filter((person) => person.name);

    movie.genres = (facts.find((fact) => /^Жанры:/i.test(fact)) || '').replace(/^Жанры:\s*/i, '');
    movie.rating = (facts.find((fact) => /^Рейтинг:/i.test(fact)) || '').replace(/^Рейтинг:\s*/i, '');
    movie.backdrop = backdrop;

    fs.writeFileSync(path.join(MOVIE_DETAILS, `${movie.id}.json`), JSON.stringify({
      id: movie.id,
      slug: movie.slug,
      title: movie.title,
      section: movie.section,
      date: movie.date,
      tagline,
      poster,
      overview,
      facts,
      plot,
      factsList,
      cast,
      trivia,
      trailer,
      backdrop,
      updated,
    }), 'utf8');
  }

  // Страницы, которые уже собраны в public/movies/, но пропали из секций хаба:
  // не теряем их — добавляем в каталог из сохранённых деталей, иначе они
  // остаются сиротами вне сетки и sitemap.
  const knownIds = new Set(items.map((movie) => movie.id));
  for (const file of fs.readdirSync(MOVIE_DETAILS)) {
    if (!file.endsWith('.json')) continue;
    const id = file.replace(/\.json$/, '');
    if (knownIds.has(id)) continue;
    try {
      const detail = JSON.parse(fs.readFileSync(path.join(MOVIE_DETAILS, file), 'utf8'));
      if (!detail?.title) continue;
      const facts = Array.isArray(detail.facts) ? detail.facts : [];
      items.push({
        id: String(detail.id || id),
        slug: detail.slug || '',
        title: detail.title,
        date: detail.date || '',
        poster: detail.poster || '',
        backdrop: detail.backdrop || (detail.trailer
          ? `https://i.ytimg.com/vi/${detail.trailer}/maxresdefault.jpg`
          : ''),
        overview: detail.overview || '',
        section: detail.section === 'upcoming' ? 'upcoming' : 'released',
        genres: ((facts.find((fact) => /^Жанры:/i.test(fact)) || '').replace(/^Жанры:\s*/i, '')),
        rating: ((facts.find((fact) => /^Рейтинг:/i.test(fact)) || '').replace(/^Рейтинг:\s*/i, '')),
      });
      knownIds.add(id);
    } catch {
      // Битый JSON не должен ломать каталог.
    }
  }

  // Дата решает секцию: премьера, которая уже прошла, переезжает в «Уже вышли».
  const now = new Date();
  const todayISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  for (const movie of items) {
    movie.dateISO = movie.dateISO || toISO(movie.date);
    if (movie.section === 'upcoming' && movie.dateISO && movie.dateISO < todayISO) {
      movie.section = 'released';
    }
    const rating = String(movie.rating || '').match(/(\d+(?:[.,]\d+)?)/);
    movie.ratingNum = rating ? Number(rating[1].replace(',', '.')) : 0;
  }

  // Порядок по умолчанию: ближайшие премьеры сверху, вышедшие — от новых к старым.
  items.sort((a, b) => {
    if (a.section !== b.section) return a.section === 'upcoming' ? -1 : 1;
    const da = a.dateISO || '';
    const db = b.dateISO || '';
    return a.section === 'upcoming' ? da.localeCompare(db) : db.localeCompare(da);
  });

  const sections = [
    { key: 'released', label: 'Уже вышли' },
    { key: 'upcoming', label: 'Скоро на экранах' },
  ].map((section) => ({
    ...section,
    count: items.filter((movie) => movie.section === section.key).length,
  }));

  fs.writeFileSync(MOVIES_OUT, JSON.stringify({ updated, sections, items }), 'utf8');
  console.log(`фильмы: ${items.length} экранизаций → src/data/movies.json + public/movies/`);
}
