import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';

// https://docs.astro.build/en/guides/integrations-guide/vercel/
export default defineConfig({
  site: 'https://souparno.com',
  output: 'server',
  adapter: vercel(),
});
