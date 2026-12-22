import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';

const pagesUrl = process.env.PAGES_ORIGIN || 'https://flanorstudio.ir';
const base = (process.env.PAGES_BASE || '/').replace(/\/?$/, '/');

export default defineConfig({
  output: 'static',
  site: pagesUrl,
  base,
  build: { format: 'directory', inlineStylesheets: 'always' },
  integrations: [
    {
      name: 'preload-island-modules',
      hooks: {
        async 'astro:build:done'({ dir }) {
          const out = fileURLToPath(dir);
          const scripts = (await readdir(`${out}_astro`)).filter(f => f.endsWith('.js')).sort();
          const links = scripts.map(f => `<link rel="modulepreload" href="${base}_astro/${f}">`).join('');
          const index = `${out}index.html`;
          const html = await readFile(index, 'utf8');
          await writeFile(index, html.replace('</head>', `${links}</head>`));
        },
      },
    },
  ],
  vite: {
    // Use the source modules so the renderer and shader data can download separately.
    resolve: { alias: [{ find: /^three$/, replacement: 'three/src/Three.js' }] },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'three-curves', test: /\/three\/src\/extras\/curves\/CatmullRomCurve3\.js$/ },
              { name: 'three-shaders', test: /\/three\/src\/renderers\/shaders\/.*\.glsl\.js$/ },
              { name: 'three-core', test: /\/three\/src\/(?!renderers\/|Three\.)/ },
              { name: 'three-renderer', test: /\/three\/src\/renderers\// },
            ],
          },
        },
      },
    },
  },
  devToolbar: { enabled: false },
});
