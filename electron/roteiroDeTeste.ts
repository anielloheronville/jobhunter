// Apoio a testes de interface, usado só fora da versão empacotada.
//
// Quando a variável de ambiente JOBHUNTER_ROTEIRO aponta para um arquivo JSON com uma
// lista de passos, o app executa os passos na própria janela, como um usuário faria,
// e encerra. Código de saída 0 quando todos os passos passam; 1 quando algum falha.
//
// Passos disponíveis:
//   { "ir": "#/alertas" }                       muda de tela
//   { "esperar": "expressão JS", "limite": ms } espera a expressão (ou a promessa) ficar verdadeira
//   { "clicar": "seletor CSS" }
//   { "clicarTexto": "Buscar agora" }           clica no botão, link ou aba com esse texto
//   { "preencher": { "seletor": "...", "valor": "..." } }
//   { "tecla": "Enter" }
//   { "arquivo": { "seletor": "input[name=curriculo]", "caminho": "C:/.../cv.pdf" } }
//   { "js": "expressão" }                       avalia e imprime o resultado
//   { "pausa": ms }
//   { "tema": "dark" }                          tema do sistema: "light", "dark" ou "system"
//   { "capturar": "C:/.../tela.png" }
//   { "tamanho": { "largura": 980, "altura": 620 } }   tamanho da janela
//
// Qualquer passo aceita "opcional": true. Se ele falhar, a falha é registrada e o roteiro segue.

import { app, nativeTheme } from 'electron';
import type { BrowserWindow } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';

type Passo = (
  | { ir: string }
  | { esperar: string; limite?: number }
  | { clicar: string }
  | { clicarTexto: string }
  | { preencher: { seletor: string; valor: string } }
  | { tecla: string }
  | { arquivo: { seletor: string; caminho: string } }
  | { js: string }
  | { pausa: number }
  | { tema: 'light' | 'dark' | 'system' }
  | { capturar: string }
  | { tamanho: { largura: number; altura: number } }
) & { opcional?: boolean };

const LIMITE_PADRAO_MS = 30_000;
const esperar = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function executarPasso(janela: BrowserWindow, passo: Passo): Promise<void> {
  const conteudo = janela.webContents;
  const avaliar = (codigo: string): Promise<unknown> => conteudo.executeJavaScript(codigo, true);

  if ('ir' in passo) {
    await avaliar(`location.hash = ${JSON.stringify(passo.ir)}`);
  } else if ('esperar' in passo) {
    const limite = Date.now() + (passo.limite ?? LIMITE_PADRAO_MS);
    while (!(await avaliar(`(async () => Boolean(await (${passo.esperar})))()`))) {
      if (Date.now() > limite) throw new Error(`a condição não ficou verdadeira: ${passo.esperar}`);
      await esperar(200);
    }
  } else if ('clicar' in passo) {
    const achou = await avaliar(`(() => { const e = document.querySelector(${JSON.stringify(passo.clicar)}); e?.click(); return Boolean(e); })()`);
    if (!achou) throw new Error(`elemento não encontrado: ${passo.clicar}`);
  } else if ('clicarTexto' in passo) {
    const achou = await avaliar(`(() => {
      const alvo = ${JSON.stringify(passo.clicarTexto)};
      const candidatos = [...document.querySelectorAll('button, a, [role="button"], [role="tab"], label')];
      const e = candidatos.find((c) => c.textContent.trim() === alvo) ?? candidatos.find((c) => c.textContent.includes(alvo));
      e?.click();
      return Boolean(e);
    })()`);
    if (!achou) throw new Error(`nenhum botão com o texto: ${passo.clicarTexto}`);
  } else if ('preencher' in passo) {
    const achou = await avaliar(`(() => {
      const e = document.querySelector(${JSON.stringify(passo.preencher.seletor)});
      if (!e) return false;
      const prototipo = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototipo, 'value').set.call(e, ${JSON.stringify(passo.preencher.valor)});
      e.dispatchEvent(new Event('input', { bubbles: true }));
      e.focus();
      return true;
    })()`);
    if (!achou) throw new Error(`campo não encontrado: ${passo.preencher.seletor}`);
  } else if ('tecla' in passo) {
    conteudo.sendInputEvent({ type: 'keyDown', keyCode: passo.tecla });
    if (passo.tecla.length === 1) conteudo.sendInputEvent({ type: 'char', keyCode: passo.tecla });
    conteudo.sendInputEvent({ type: 'keyUp', keyCode: passo.tecla });
  } else if ('arquivo' in passo) {
    // Preenche o campo de arquivo pelo protocolo de depuração, o que dispara os mesmos
    // eventos de uma escolha feita pelo usuário.
    const depurador = conteudo.debugger;
    if (!depurador.isAttached()) depurador.attach('1.3');
    const { root } = (await depurador.sendCommand('DOM.getDocument')) as { root: { nodeId: number } };
    const { nodeId } = (await depurador.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector: passo.arquivo.seletor })) as { nodeId: number };
    if (!nodeId) throw new Error(`campo de arquivo não encontrado: ${passo.arquivo.seletor}`);
    await depurador.sendCommand('DOM.setFileInputFiles', { nodeId, files: [passo.arquivo.caminho] });
  } else if ('js' in passo) {
    console.log(`[roteiro] ${passo.js} =>`, JSON.stringify(await avaliar(passo.js)));
  } else if ('pausa' in passo) {
    await esperar(passo.pausa);
  } else if ('tema' in passo) {
    nativeTheme.themeSource = passo.tema;
  } else if ('capturar' in passo) {
    // Com a janela encoberta por outra, o Chromium só redesenha quando alguém pede a imagem.
    // Algumas capturas seguidas fazem as transições visuais chegarem ao fim antes da imagem final.
    await esperar(350);
    for (let quadro = 0; quadro < 8; quadro++) {
      conteudo.invalidate();
      await conteudo.capturePage();
      await esperar(60);
    }
    await writeFile(passo.capturar, (await conteudo.capturePage()).toPNG());
  } else if ('tamanho' in passo) {
    janela.setSize(passo.tamanho.largura, passo.tamanho.altura);
  }
}

/**
 * Chamado antes de o app ficar pronto: mantém a janela desenhando mesmo encoberta ou sem foco,
 * para as capturas de tela mostrarem o estado atual.
 */
export function prepararRoteiroDeTeste(): void {
  if (!emRoteiroDeTeste()) return;
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
}

/** Indica que o app está sendo conduzido por um roteiro de teste. */
export function emRoteiroDeTeste(): boolean {
  return !app.isPackaged && Boolean(process.env.JOBHUNTER_ROTEIRO);
}

export function executarRoteiroSePedido(janela: BrowserWindow): void {
  const caminho = process.env.JOBHUNTER_ROTEIRO;
  if (!caminho) return;

  janela.webContents.once('did-finish-load', () => {
    void (async () => {
      let codigo = 0;
      let atual = '';
      try {
        const passos = JSON.parse(await readFile(caminho, 'utf8')) as Passo[];
        for (const passo of passos) {
          atual = JSON.stringify(passo);
          try {
            await executarPasso(janela, passo);
          } catch (erro) {
            if (!passo.opcional) throw erro;
            console.log(`[roteiro] passo opcional não cumprido ${atual}:`, erro instanceof Error ? erro.message : erro);
          }
        }
      } catch (erro) {
        console.error(`[roteiro] falhou no passo ${atual}:`, erro instanceof Error ? erro.message : erro);
        codigo = 1;
      }
      app.exit(codigo);
    })();
  });
}
