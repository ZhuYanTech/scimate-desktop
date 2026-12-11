import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { shellFor } from '../source/packages/landing/scripts/route-shell.mjs';

// The published Pages site is the canonical origin until a different public origin is configured.
export function buildShareLinks(root) {
  const base = new URL(process.env.SCIMATE_SITE_URL ?? 'https://zhuyantech.github.io/scimate-desktop/');
  if (!base.pathname.endsWith('/')) throw new Error('SCIMATE_SITE_URL must end with a slash');
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.html')) continue;
    const path = join(entry.parentPath, entry.name);
    const route = relative(root, path).split(sep).join('/').replace(/(^|\/)index\.html$/, '$1');
    const html = readFileSync(path, 'utf8');
    const title = /<title>([^<]*)<\/title>/.exec(html)?.[1];
    if (!title) throw new Error(`Missing title in ${route}`);
    const summary = /<meta\s+name="description"\s+content="([^"]*)"/m.exec(html)?.[1] ?? title;
    const tags = `<link rel="canonical" href=""><meta property="og:url" content=""><meta property="og:title" content="${title.replaceAll('"', '&quot;')}"><meta property="og:description" content="${summary}">`;
    writeFileSync(path, shellFor(html.replace('</head>', tags + '</head>'), new URL(route, base).href));
  }
}
