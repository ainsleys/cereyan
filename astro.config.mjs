import { defineConfig } from 'astro/config';
import tailwind from '@astrojs/tailwind';
import vercel from '@astrojs/vercel';
import { readdirSync } from 'node:fs';

// /illetler is password-protected: its files sit in private/illetler (never in
// public/) and are bundled with the server function that checks the password.
const illetlerFiles = readdirSync('./private/illetler', { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && !entry.name.startsWith('.'))
  .map(entry => `${entry.parentPath}/${entry.name}`);

export default defineConfig({
  output: 'static',
  adapter: vercel({ includeFiles: illetlerFiles }),
  trailingSlash: 'ignore',
  integrations: [tailwind()],
  i18n: {
    defaultLocale: 'tr',
    locales: ['tr', 'en'],
    routing: {
      prefixDefaultLocale: false
    }
  },
  // The calendar moved from the site root to /takvim (TR) and /en/calendar (EN)
  // on 2026-10-19. Redirects for the old URLs live in vercel.json, because
  // static builds cannot enumerate dynamic redirect routes.
});
