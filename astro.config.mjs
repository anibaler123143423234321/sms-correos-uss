// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';

export default defineConfig({
  integrations: [react()],
  build: {
    format: 'file',
    assets: '_correos',
  },
  vite: {
    server: {
      watch: {
        ignored: ['**/whatsapp-server/**', '**/listas-suficiencia/**'],
      },
    },
  },
});
