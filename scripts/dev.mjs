// Modo de desenvolvimento: sobe o servidor do Vite (com recarregamento automático da
// interface), empacota o processo principal e abre o Electron apontando para o servidor.
// Alterações em electron/ ou core/ exigem reiniciar este comando.

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { construirElectron } from './build-electron.mjs';

const require = createRequire(import.meta.url);
const caminhoDoElectron = require('electron');

const servidor = await createServer();
await servidor.listen();
const endereco = servidor.resolvedUrls?.local[0];
if (!endereco) throw new Error('O servidor do Vite não informou o endereço local');

await construirElectron();

const electron = spawn(caminhoDoElectron, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: endereco },
});

electron.on('exit', async (codigo) => {
  await servidor.close();
  process.exit(codigo ?? 0);
});
