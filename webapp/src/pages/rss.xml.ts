import type { APIRoute } from 'astro';

export const prerender = true;

const site = 'https://one1game.org';

const postModules = import.meta.glob('../../public/posts/*.json', { eager: true }) as Record<
  string,
  { default: any }
>;
const posts = Object.values(postModules)
  .map((mod) => mod.default ?? mod)
  .sort((a, b) => String(b.dateISO || '').localeCompare(String(a.dateISO || '')));

const escape = (value: string) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

// RFC 822 для <pubDate> в RSS.
const rfc822 = (iso: string) => {
  const date = iso ? new Date(`${iso}T00:00:00Z`) : new Date();
  return Number.isNaN(date.getTime()) ? new Date().toUTCString() : date.toUTCString();
};

const items = posts
  .map((post) => {
    const link = `${site}/news/${post.slug}/`;
    return [
      '    <item>',
      `      <title>${escape(post.title)}</title>`,
      `      <link>${escape(link)}</link>`,
      `      <guid isPermaLink="true">${escape(link)}</guid>`,
      `      <pubDate>${rfc822(post.published || post.dateISO)}</pubDate>`,
      post.category ? `      <category>${escape(post.category)}</category>` : '',
      `      <description>${escape(post.excerpt)}</description>`,
      '    </item>',
    ]
      .filter(Boolean)
      .join('\n');
  })
  .join('\n');

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>One1Game</title>
    <link>${site}/</link>
    <description>Новости игр, гайды, обзоры, фильмы по играм и обои</description>
    <language>ru</language>
    <atom:link href="${site}/rss.xml" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;

export const GET: APIRoute = () =>
  new Response(xml, {
    headers: {
      'content-type': 'application/rss+xml; charset=utf-8',
    },
  });
