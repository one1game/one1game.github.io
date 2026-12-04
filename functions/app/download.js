// Cloudflare Pages Function: скачивание обоев без service worker.
// Браузер открывает /app/download?url=..., а мы стримим оригинал с Wallhaven
// и отдаём его вложением — иначе картинка просто откроется в новой вкладке.

const ALLOWED = /^https:\/\/(?:[a-z0-9-]+\.)*wallhaven\.cc\//i;

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const target = url.searchParams.get('url') || '';

  if (!ALLOWED.test(target)) {
    return new Response('bad target', { status: 400 });
  }

  try {
    const res = await fetch(target, {
      headers: { 'User-Agent': 'One1Game-Wallpapers/1.0' },
      cf: { cacheEverything: true, cacheTtl: 86400 }
    });

    if (!res.ok) return new Response('', { status: res.status });

    const name = (new URL(target).pathname.split('/').pop() || 'wallpaper.jpg').replace(/[^\w.-]+/g, '');

    return new Response(res.body, {
      status: 200,
      headers: {
        'content-type': res.headers.get('content-type') || 'application/octet-stream',
        'content-disposition': `attachment; filename="one1game-${name}"`,
        'cache-control': 'public, max-age=86400',
        'access-control-allow-origin': '*'
      }
    });
  } catch {
    return new Response('', { status: 502 });
  }
}
