// Cloudflare Pages middleware: block public HTTP access to non-dist repository source paths.
// Mirrors .assetsignore so direct-git Cloudflare Pages deployments never serve source, config,
// script, test, or documentation files alongside the static app.

const BLOCKED_DIRS = [
  '/.agents',
  '/.github',
  '/config',
  '/content',
  '/docs',
  '/functions',
  '/scripts',
  '/styles',
  '/tests',
];

const BLOCKED_ROOT_FILES = new Set([
  '/package.json',
  '/.assetsignore',
]);

function normalizePath(rawPathname) {
  let decoded = rawPathname;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    // Keep raw pathname if percent-encoding is malformed.
  }
  return decoded.replace(/\/+/g, '/').toLowerCase();
}

function isBlockedPath(rawPathname) {
  const lower = normalizePath(rawPathname);
  if (BLOCKED_ROOT_FILES.has(lower)) return true;
  if (/^\/[^/]+\.md$/.test(lower)) return true;
  return BLOCKED_DIRS.some(dir => lower === dir || lower.startsWith(`${dir}/`));
}

export async function onRequest(context) {
  const { pathname } = new URL(context.request.url);
  if (isBlockedPath(pathname)) {
    return new Response('Not Found', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
  return context.next();
}
