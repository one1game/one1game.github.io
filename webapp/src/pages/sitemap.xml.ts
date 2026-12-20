import type { APIRoute } from 'astro';
import catalog from '../data/catalog.json';
import movies from '../data/movies.json';
import oboi from '../data/oboi.json';
import music from '../../public/music.json';
import { BROWSER_GAMES_UPDATED } from '../data/games';

export const prerender = true;

const site = 'https://one1game.org';

const postModules = import.meta.glob('../../public/posts/*.json', { eager: true }) as Record<
  string,
  { default: any }
>;
const posts = Object.values(postModules).map((mod) => mod.default ?? mod);

// Страницы фильмов собираются из тех же JSON, что и getStaticPaths.
// В sitemap попадает только то, что реально собрано в movie/.
const movieModules = import.meta.glob('../../public/movies/*.json', { eager: true }) as Record<
  string,
  { default: any }
>;
const moviePages = Object.values(movieModules).map((mod) => mod.default ?? mod);
const moviePageIds = new Set(moviePages.map((movie) => String(movie.id)));

const escape = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

interface Entry {
  loc: string;
  lastmod?: string;
  changefreq?: string;
  priority?: string;
  images?: string[];
}

const abs = (value: string) => {
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  return `${site}${value.startsWith('/') ? '' : '/'}${value}`;
};

// Адреса в карте — корневые: поисковая HTML-версия сайта без префикса /app.
const entries: Entry[] = [
  { loc: `${site}/`, lastmod: catalog.stats.generated, changefreq: 'daily', priority: '1.0' },
  { loc: `${site}/movie/`, lastmod: movies.updated, changefreq: 'weekly', priority: '0.9' },
  { loc: `${site}/oboi/`, lastmod: oboi.updated, changefreq: 'weekly', priority: '0.9' },
  { loc: `${site}/music/`, lastmod: music.generated, changefreq: 'daily', priority: '0.8' },
  { loc: `${site}/games/`, lastmod: BROWSER_GAMES_UPDATED, changefreq: 'weekly', priority: '0.8' },
  // Две браузерные игры, открытые для поиска (robots.txt разрешает именно эти каталоги).
  { loc: `${site}/go/games/utki/`, lastmod: BROWSER_GAMES_UPDATED, changefreq: 'monthly', priority: '0.8' },
  { loc: `${site}/go/games/fishing/`, lastmod: BROWSER_GAMES_UPDATED, changefreq: 'monthly', priority: '0.8' },
];

for (const post of posts) {
  entries.push({
    loc: `${site}/news/${post.slug}/`,
    lastmod: post.dateISO,
    changefreq: 'monthly',
    priority: '0.8',
    images: post.image ? [abs(post.image)] : [],
  });
}

for (const movie of movies.items.filter((movie: any) => moviePageIds.has(String(movie.id)))) {
  entries.push({
    loc: `${site}/movie/${movie.id}/`,
    lastmod: movies.updated,
    changefreq: 'monthly',
    priority: '0.7',
    images: movie.poster ? [abs(movie.poster)] : [],
  });
}

for (const category of oboi.categories.filter((item: any) => item.key !== 'all')) {
  entries.push({
    loc: `${site}/oboi/${category.key}/`,
    lastmod: oboi.updated,
    changefreq: 'weekly',
    priority: '0.7',
  });
}

for (const category of music.categories) {
  entries.push({
    loc: `${site}/music/${category.key}/`,
    lastmod: music.generated,
    changefreq: 'weekly',
    priority: '0.7',
  });
}

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${entries
  .map((entry) => {
    const images = (entry.images || [])
      .filter(Boolean)
      .map((image) => `<image:image><image:loc>${escape(image)}</image:loc></image:image>`)
      .join('');
    return `  <url><loc>${escape(entry.loc)}</loc>${entry.lastmod ? `<lastmod>${entry.lastmod}</lastmod>` : ''}${entry.changefreq ? `<changefreq>${entry.changefreq}</changefreq>` : ''}${entry.priority ? `<priority>${entry.priority}</priority>` : ''}${images}</url>`;
  })
  .join('\n')}
</urlset>
`;

export const GET: APIRoute = () =>
  new Response(xml, {
    headers: {
      'content-type': 'application/xml; charset=utf-8',
    },
  });
