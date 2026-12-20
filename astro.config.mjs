import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://2027jichangseo.pro',
  output: 'static',
  trailingSlash: 'always',
  compressHTML: true,
  build: {
    format: 'directory'
  },
  vite: {
    build: {
      sourcemap: false
    }
  }
});
