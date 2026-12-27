import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.webmanifest', 'application/manifest+json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.ico', 'image/x-icon'],
  ['.woff2', 'font/woff2']
]);
const BLOCKED_ROOTS = new Set([
  '.git', '.github', '.devcontainer', 'backend', 'tests', 'node_modules', 'docs'
]);

function safeEqual(actual, expected) {
  const a = Buffer.from(String(actual));
  const b = Buffer.from(String(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}

function hasValidCredentials(header, username, password) {
  if (typeof header !== 'string' || !header.startsWith('Basic ')) return false;
  let supplied;
  try {
    supplied = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8');
  } catch {
    return false;
  }
  const separator = supplied.indexOf(':');
  if (separator < 1) return false;
  return safeEqual(supplied.slice(0, separator), username) &&
    safeEqual(supplied.slice(separator + 1), password);
}

function send(res, status, message, headers = {}) {
  const body = Buffer.from(String(message));
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...headers
  });
  res.end(res.req?.method === 'HEAD' ? undefined : body);
}

function secureHeaders() {
  return {
    'Cache-Control': 'private, no-store, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=()',
    'Cross-Origin-Opener-Policy': 'same-origin'
  };
}

export function createPreviewServer(options = {}) {
  const root = path.resolve(options.root ?? ROOT);
  const username = String(options.username ?? process.env.PREVIEW_USERNAME ?? 'szlakownik-test');
  const password = String(options.password ?? process.env.PREVIEW_PASSWORD ?? '');
  if (!username.trim()) throw new Error('PREVIEW_USERNAME cannot be empty.');
  if (password.length < 20) {
    throw new Error('Set PREVIEW_PASSWORD to a unique password with at least 20 characters.');
  }

  return createServer(async (req, res) => {
    res.req = req;
    const headers = secureHeaders();

    if (req.url === '/health' || req.url === '/health/') {
      if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405, 'Method not allowed', headers);
      res.writeHead(200, {
        ...headers,
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': '2'
      });
      return res.end(req.method === 'HEAD' ? undefined : 'ok');
    }

    if (!['GET', 'HEAD'].includes(req.method)) {
      return send(res, 405, 'Method not allowed', { ...headers, Allow: 'GET, HEAD' });
    }

    if (!hasValidCredentials(req.headers.authorization, username, password)) {
      return send(res, 401, 'Private Szlakownik preview. Sign in to continue.', {
        ...headers,
        'WWW-Authenticate': 'Basic realm="Szlakownik - prywatny test panoramy", charset="UTF-8"'
      });
    }

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://preview.local').pathname);
    } catch {
      return send(res, 400, 'Invalid URL.', headers);
    }
    if (pathname.includes('\\') || pathname.includes('\0')) {
      return send(res, 404, 'Not found.', headers);
    }

    const segments = pathname.split('/').filter(Boolean);
    if (segments.some(segment => segment.startsWith('.') || BLOCKED_ROOTS.has(segment))) {
      return send(res, 404, 'Not found.', headers);
    }

    const relativePath = segments.length ? segments.join(path.sep) : 'index.html';
    let filePath = path.resolve(root, relativePath);
    if (filePath !== root && !filePath.startsWith(root + path.sep)) {
      return send(res, 404, 'Not found.', headers);
    }

    try {
      let info = await stat(filePath);
      if (info.isDirectory()) {
        filePath = path.join(filePath, 'index.html');
        info = await stat(filePath);
      }
      if (!info.isFile()) return send(res, 404, 'Not found.', headers);
      const extension = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES.get(extension);
      if (!contentType) return send(res, 404, 'Not found.', headers);

      res.writeHead(200, {
        ...headers,
        'Content-Type': contentType,
        'Content-Length': info.size
      });
      if (req.method === 'HEAD') return res.end();
      const stream = createReadStream(filePath);
      stream.on('error', () => {
        if (!res.headersSent) send(res, 500, 'Unable to read preview file.', headers);
        else res.destroy();
      });
      stream.pipe(res);
    } catch (error) {
      if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
        return send(res, 404, 'Not found.', headers);
      }
      return send(res, 500, 'Preview server error.', headers);
    }
  });
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath && pathToFileURL(invokedPath).href === import.meta.url) {
  const port = Number(process.env.PORT) || 4173;
  const server = createPreviewServer();
  server.listen(port, '0.0.0.0', () => {
    console.log('Protected Szlakownik panorama preview listening on port ' + port);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => server.close(() => process.exit(0)));
  }
}
