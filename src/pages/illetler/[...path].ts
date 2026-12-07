// İlletler: a password-protected static page.
//
// The files live in private/illetler/ (not public/), so nothing is reachable
// without passing through this route. The password is the ILLETLER_PASSWORD
// environment variable; with it unset, the page refuses everyone.
import type { APIRoute } from 'astro';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

export const prerender = false;

const COOKIE = 'illetler_auth';
const COOKIE_DAYS = 30;
// Ranged replies are streamed; the cap only bounds a single reply, and is set
// above the size of the scroll film so it arrives in one request.
const MAX_RANGE_BYTES = 16 * 1024 * 1024;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
};

function password(): string {
  return process.env.ILLETLER_PASSWORD || import.meta.env.ILLETLER_PASSWORD || '';
}

function tokenFor(pw: string): string {
  return createHash('sha256').update(`illetler:${pw}`).digest('hex');
}

function same(a: string, b: string): boolean {
  const x = createHash('sha256').update(a).digest();
  const y = createHash('sha256').update(b).digest();
  return timingSafeEqual(x, y);
}

function filesRoot(): string | undefined {
  const candidates = [path.join(process.cwd(), 'private', 'illetler')];
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    candidates.push(path.join(dir, 'private', 'illetler'));
    dir = path.dirname(dir);
  }
  return candidates.find(candidate => existsSync(path.join(candidate, 'index.html')));
}

const baseHeaders = {
  'X-Robots-Tag': 'noindex, nofollow',
  'Cache-Control': 'private, no-store',
};

function loginPage(message = '', status = 401): Response {
  const html = `<!DOCTYPE html>
<html lang="tr"><head><meta charset="utf-8"/><meta content="width=device-width, initial-scale=1" name="viewport"/>
<meta name="robots" content="noindex, nofollow"/><meta content="#f1eee7" name="theme-color"/><title>İlletler</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100svh;display:grid;place-items:center;padding:24px;background:#f1eee7;color:#292824;font:16px/1.5 ui-monospace,'SF Mono',Menlo,Consolas,monospace;-webkit-font-smoothing:antialiased}
form{width:min(320px,100%);display:grid;gap:14px}
h1{font-size:11px;font-weight:400;letter-spacing:.14em;margin:0 0 10px}
label{font-size:11px;color:#777166}
input{width:100%;font:inherit;font-size:16px;padding:10px 12px;border:1px solid #d1ccc1;border-radius:2px;background:#faf8f3;color:inherit}
button{font:inherit;font-size:12px;letter-spacing:.08em;padding:11px 12px;border:1px solid #292824;border-radius:2px;background:#292824;color:#f1eee7;cursor:pointer}
input:focus-visible,button:focus-visible{outline:2px solid #8c6152;outline-offset:2px}
p{margin:0;font-size:12px;color:#9a2f3f;min-height:1.5em}
</style></head><body>
<form method="post" action="/illetler/">
<h1>İLLETLER</h1>
<label for="pw">Bu sayfa şifreyle korunuyor.</label>
<input id="pw" name="password" type="password" autocomplete="current-password" autofocus required aria-describedby="msg"/>
<button type="submit">GİR</button>
<p id="msg" role="alert">${message}</p>
</form></body></html>`;
  return new Response(html, {
    status,
    headers: { ...baseHeaders, 'Content-Type': 'text/html; charset=utf-8' },
  });
}

function authorised(cookies: Parameters<APIRoute>[0]['cookies']): boolean {
  const pw = password();
  if (!pw) return false;
  const value = cookies.get(COOKIE)?.value;
  return !!value && same(value, tokenFor(pw));
}

export const POST: APIRoute = async ({ request, cookies, url }) => {
  const pw = password();
  if (!pw) return loginPage('Sayfa şu an kapalı.', 503);

  let given = '';
  try {
    given = String((await request.formData()).get('password') ?? '');
  } catch {
    return loginPage('', 400);
  }
  if (!same(given, pw)) {
    await new Promise(resolve => setTimeout(resolve, 600));
    return loginPage('Şifre yanlış.');
  }

  cookies.set(COOKIE, tokenFor(pw), {
    path: '/illetler',
    httpOnly: true,
    secure: url.protocol === 'https:',
    sameSite: 'lax',
    maxAge: COOKIE_DAYS * 24 * 60 * 60,
  });
  return new Response(null, { status: 303, headers: { ...baseHeaders, Location: '/illetler/' } });
};

export const GET: APIRoute = async ({ request, cookies, url, params }) => {
  // Relative links in the page need the trailing slash.
  if (url.pathname === '/illetler') {
    return new Response(null, { status: 308, headers: { ...baseHeaders, Location: '/illetler/' } });
  }

  const wanted = params.path || 'index.html';
  const isPage = wanted === 'index.html';

  if (!password()) return loginPage('Sayfa şu an kapalı.', 503);
  if (!authorised(cookies)) {
    return isPage ? loginPage() : new Response('Unauthorized', { status: 401, headers: baseHeaders });
  }

  const root = filesRoot();
  if (!root) return new Response('Not found', { status: 404, headers: baseHeaders });

  const file = path.resolve(root, wanted);
  const type = TYPES[path.extname(file).toLowerCase()];
  const hidden = wanted.split('/').some(part => part.startsWith('.'));
  if (!file.startsWith(root + path.sep) || hidden || !type) {
    return new Response('Not found', { status: 404, headers: baseHeaders });
  }

  let size: number;
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error('not a file');
    size = info.size;
  } catch {
    return new Response('Not found', { status: 404, headers: baseHeaders });
  }

  const headers: Record<string, string> = {
    'X-Robots-Tag': 'noindex, nofollow',
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    // Text is rechecked every visit; media is kept by the visitor's browser only.
    'Cache-Control': /^(image|video)\//.test(type) ? 'private, max-age=86400' : 'private, no-cache',
  };

  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
  if (range && (range[1] || range[2])) {
    let start: number;
    let end: number;
    if (range[1]) {
      start = Number(range[1]);
      end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    } else {
      start = Math.max(0, size - Number(range[2]));
      end = size - 1;
    }
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
    }
    end = Math.min(end, start + MAX_RANGE_BYTES - 1);
    const body = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
    return new Response(body, {
      status: 206,
      headers: {
        ...headers,
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Content-Length': String(end - start + 1),
      },
    });
  }

  const body = Readable.toWeb(createReadStream(file)) as ReadableStream;
  return new Response(body, { status: 200, headers: { ...headers, 'Content-Length': String(size) } });
};
