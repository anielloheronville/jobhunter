// Empacota o processo principal e o preload do Electron em dist-electron/.
// As dependências entram no pacote, então a versão instalada não precisa de node_modules.
//
// Com `--distribuicao` (usado por `npm run dist`), o apoio a testes de interface é
// trocado por uma versão vazia: o instalador não leva código de automação.

import { realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const semApoioATestes = {
  name: 'sem-apoio-a-testes',
  setup(construcao) {
    construcao.onResolve({ filter: /[\\/]roteiroDeTeste\.ts$/ }, (pedido) => ({
      path: path.join(pedido.resolveDir, 'roteiroDeTeste.vazio.ts'),
    }));
  },
};

export async function construirElectron({ distribuicao = false } = {}) {
  await build({
    entryPoints: { main: 'electron/main.ts', preload: 'electron/preload.ts' },
    outdir: 'dist-electron',
    outExtension: { '.js': '.cjs' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    sourcemap: true,
    logLevel: 'info',
    plugins: distribuicao ? [semApoioATestes] : [],
  });
}

// Só constrói quando o arquivo é executado diretamente (e não quando é importado pelo modo de desenvolvimento).
// O Node resolve junções e links simbólicos ao carregar o arquivo de entrada, mas guarda em
// process.argv[1] o caminho digitado; sem o caminho real, com o projeto aberto por um link a
// comparação falharia e o comando terminaria sem construir nada e sem avisar.
if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  await construirElectron({ distribuicao: process.argv.includes('--distribuicao') });
}
