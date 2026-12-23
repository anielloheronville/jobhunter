import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import pacote from './package.json' with { type: 'json' };

// Na versão empacotada a interface só pode carregar recursos do próprio app.
// No modo de desenvolvimento a política fica de fora, porque o recarregamento
// automático do Vite depende de scripts embutidos e de WebSocket.
const POLITICA_DE_CONTEUDO =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

function politicaDeConteudo(): Plugin {
  return {
    name: 'jobhunter-politica-de-conteudo',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: POLITICA_DE_CONTEUDO },
        injectTo: 'head-prepend',
      },
    ],
  };
}

export default defineConfig({
  // Caminhos relativos: a versão empacotada é aberta a partir de um arquivo local.
  base: './',
  plugins: [react(), tailwindcss(), politicaDeConteudo()],
  // A versão mostrada junto da marca. Vai pronta na interface para aparecer até quando o motor não abre.
  define: { __VERSAO_DO_APP__: JSON.stringify(pacote.version) },
  // As licenças das bibliotecas da interface vão no instalador (ver extraFiles em electron-builder.yml).
  build: { outDir: 'dist', emptyOutDir: true, license: { fileName: 'licencas.md' } },
  server: { port: 5173, strictPort: true },
});
