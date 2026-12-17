// What the review's server (server.mjs) and the home's (home.mjs) serve
// alike: the page's shell and its policy, and their JSON answers.

/** @param {string} value */
const escapeHtml = (value) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/**
 * The page's shell: the bundle draws everything in #root, the home when
 * #root says so. The theme the settings pick is on `<html>` from the start,
 * so nothing flashes. `base`: where the app serves this review
 * (`/reviews/<id>`), which the page's script, its chunks and its every
 * request start from; `back`, the app's home, which the page links to.
 * @param {{ title: string, theme: 'light' | 'dark' | 'system', home?: boolean, base?: string, back?: string }} options
 */
export const shell = ({ title, theme, home = false, base = '', back }) =>
  [
    '<!doctype html>',
    `<html lang="en"${theme === 'system' ? '' : ` data-theme="${theme}"`}>`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>Tranchant · ${escapeHtml(title)}</title>`,
    '<link rel="icon" href="data:,">',
    '</head>',
    '<body>',
    `<div id="root"${home ? ' data-mode="home"' : ''}${base ? ` data-base="${escapeHtml(base)}"` : ''}${back ? ` data-back="${escapeHtml(back)}"` : ''}></div>`,
    `<script type="module" src="${escapeHtml(base)}/page.js"></script>`,
    '</body>',
    '</html>',
    '',
  ].join('\n')

// The page draws inline SVG the producer wrote: a script in it, missed by the
// page's sanitizer, would still not run.
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ')

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 * @param {import('node:http').OutgoingHttpHeaders} [headers]
 */
export function send(res, status, body, headers = {}) {
  const json = body === undefined ? '' : JSON.stringify(body)
  res.writeHead(status, {
    ...headers,
    ...(json && { 'content-type': 'application/json' }),
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
  })
  res.end(json)
}
