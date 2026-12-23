// Empacota o processo principal e o preload do Electron em dist-electron/.
// As dependências entram no pacote, então a versão instalada não precisa de node_modules.
//
// Com `--distribuicao` (usado por `npm run dist`), o apoio a testes de interface é
// trocado por uma versão vazia: o instalador não leva código de automação.

import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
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

/** Junta os avisos de licença das bibliotecas que entraram no pacote: elas pedem que acompanhem as cópias. */
function gravarLicencas(arquivosUsados, destino) {
  const pastas = new Set();
  for (const arquivo of arquivosUsados) {
    // A pasta do pacote mais interno: node_modules/a/node_modules/@b/c/x.js => node_modules/a/node_modules/@b/c
    const pacote = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(arquivo.replaceAll('\\', '/'));
    if (pacote) pastas.add(pacote[0]);
  }
  const partes = [...pastas].sort().map((pasta) => {
    const { name, version, license } = JSON.parse(readFileSync(path.join(pasta, 'package.json'), 'utf8'));
    const aviso = readdirSync(pasta).find((nome) => /^(licen[cs]e|copying)/i.test(nome));
    const texto = aviso ? readFileSync(path.join(pasta, aviso), 'utf8').trim() : 'O pacote não traz o texto da licença.';
    return `## ${name} ${version} (${license})\n\n${texto}\n`;
  });
  writeFileSync(destino, `# Bibliotecas usadas pelo processo principal do JobHunter\n\n${partes.join('\n')}`);
}

export async function construirElectron({ distribuicao = false } = {}) {
  const { metafile } = await build({
    entryPoints: { main: 'electron/main.ts', preload: 'electron/preload.ts' },
    outdir: 'dist-electron',
    outExtension: { '.js': '.cjs' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    sourcemap: true,
    metafile: true,
    logLevel: 'info',
    plugins: distribuicao ? [semApoioATestes] : [],
  });
  gravarLicencas(Object.keys(metafile.inputs), 'dist-electron/licencas.md');
}

// Só constrói quando o arquivo é executado diretamente (e não quando é importado pelo modo de desenvolvimento).
// O Node resolve junções e links simbólicos ao carregar o arquivo de entrada, mas guarda em
// process.argv[1] o caminho digitado; sem o caminho real, com o projeto aberto por um link a
// comparação falharia e o comando terminaria sem construir nada e sem avisar.
if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  await construirElectron({ distribuicao: process.argv.includes('--distribuicao') });
}
