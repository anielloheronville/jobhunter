// Converte recursos/icone.svg em recursos/icone.png (256 x 256, fundo transparente).
// Uso: npx electron scripts/gerar-icone.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.whenReady().then(async () => {
  const raiz = path.join(__dirname, '..', 'recursos');
  const svg = fs.readFileSync(path.join(raiz, 'icone.svg'), 'utf8');
  const janela = new BrowserWindow({ width: 256, height: 256, show: false, frame: false, transparent: true, useContentSize: true,
    webPreferences: { offscreen: true } });
  const pagina = `<html><body style="margin:0;background:transparent;overflow:hidden">${svg.replace('<svg ', '<svg width="256" height="256" ')}</body></html>`;
  await janela.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(pagina));
  await new Promise((resolve) => setTimeout(resolve, 400));
  const imagem = await janela.webContents.capturePage();
  fs.writeFileSync(path.join(raiz, 'icone.png'), imagem.resize({ width: 256, height: 256 }).toPNG());
  app.exit(0);
});
