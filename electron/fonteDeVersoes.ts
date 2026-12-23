// As versões novas do app, publicadas no GitHub. Quem consulta, baixa, confere (SHA-512) e chama
// o instalador é a biblioteca `electron-updater`; o endereço vem do arquivo app-update.yml, que
// o gerador de instaladores grava no pacote a partir de electron-builder.yml.

import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { CancellationToken, NsisUpdater } from 'electron-updater';
import type { ProgressInfo } from 'electron-updater';
import type { FonteDeVersoes } from './atualizacao.ts';

/** O que este arquivo usa de um pedido de rede da biblioteca (um `ClientRequest` do Electron). */
interface PedidoDeRede {
  abort(): void;
  emit(evento: 'error', erro: Error): boolean;
}

type CriarPedido = (opcoes: unknown, responder: unknown) => PedidoDeRede;

/** Partes da biblioteca que ela não oferece para configurar e que este app precisa mudar. */
interface PorDentroDaBiblioteca {
  stagingUserIdPromise: { value: Promise<string> };
  computeFinalHeaders(cabecalhos: Record<string, string>): Record<string, string>;
  httpExecutor: { createRequest: CriarPedido };
}

const CABECALHO_DE_IDENTIFICACAO = 'x-user-staging-id';
const NENHUMA_IDENTIFICACAO = '00000000-0000-0000-0000-000000000000';

/**
 * A biblioteca cria um número único para cada computador, guarda em disco e o envia em toda
 * consulta (serve para liberar versões aos poucos, o que este app não faz). O JobHunter não
 * identifica quem o usa: o número não é criado e o cabeçalho não é enviado.
 */
function semIdentificacao(atualizador: NsisUpdater): void {
  const interno = atualizador as unknown as PorDentroDaBiblioteca;
  interno.stagingUserIdPromise = { value: Promise.resolve(NENHUMA_IDENTIFICACAO) };
  const original = interno.computeFinalHeaders.bind(atualizador);
  interno.computeFinalHeaders = (cabecalhos) => {
    const finais = original(cabecalhos);
    delete finais[CABECALHO_DE_IDENTIFICACAO];
    return finais;
  };
}

/**
 * Permite desistir de verdade do que está em curso. A biblioteca não põe prazo nos pedidos e, no
 * download por partes, ignora o cancelamento: uma conexão que emudece prenderia aquela consulta (e
 * todas as seguintes, que esperam por ela) até o app ser reiniciado. A função devolvida executa uma
 * operação da biblioteca e encerra os pedidos dela quando o sinal é abortado.
 */
function comPedidosCancelaveis(atualizador: NsisUpdater) {
  const { httpExecutor } = atualizador as unknown as PorDentroDaBiblioteca;
  const criarPedido = httpExecutor.createRequest.bind(httpExecutor);
  // Todos os da operação em curso. O evento "close" não serve para tirá-los daqui: no Electron ele
  // chega antes da resposta. Encerrar um pedido que já terminou não faz nada.
  let pedidos: PedidoDeRede[] = [];
  let atual: AbortSignal | null = null;

  function encerrar(pedido: PedidoDeRede): void {
    pedido.abort();
    // `abort` sozinho não basta: a biblioteca só desiste quando o pedido informa um erro.
    pedido.emit('error', new Error('Pedido cancelado'));
  }

  httpExecutor.createRequest = (opcoes, responder) => {
    const pedido = criarPedido(opcoes, responder);
    // Depois de um erro a biblioteca pode tentar de novo por conta própria. Se a operação já foi
    // cancelada, o pedido novo também é encerrado, assim que ela terminar de prepará-lo.
    if (atual?.aborted) setImmediate(encerrar, pedido);
    else pedidos.push(pedido);
    return pedido;
  };

  return async <T>(sinal: AbortSignal, operacao: () => Promise<T>): Promise<T> => {
    const encerrarTodos = () => pedidos.forEach(encerrar);
    atual = sinal;
    sinal.addEventListener('abort', encerrarTodos, { once: true });
    try {
      return await operacao();
    } finally {
      sinal.removeEventListener('abort', encerrarTodos);
      pedidos = [];
    }
  };
}

async function sha512(caminho: string): Promise<string> {
  const resumo = createHash('sha512');
  await pipeline(createReadStream(caminho), resumo);
  return resumo.digest('base64');
}

interface OpcoesDaFonte {
  /**
   * Fora da versão instalada: arquivo com o endereço das versões, no formato de app-update.yml.
   * Serve para testar a consulta e o download; nada é instalado.
   */
  configuracaoDeTeste?: string;
  /** Trocado nos testes automatizados. */
  atualizador?: NsisUpdater;
}

export function criarFonteDeVersoes({ configuracaoDeTeste, atualizador = new NsisUpdater() }: OpcoesDaFonte = {}): FonteDeVersoes {
  if (configuracaoDeTeste !== undefined) {
    atualizador.forceDevUpdateConfig = true;
    atualizador.updateConfigPath = configuracaoDeTeste;
  }

  // Quem decide a hora de baixar e de instalar é o app (ver atualizacao.ts).
  atualizador.autoDownload = false;
  atualizador.autoInstallOnAppQuit = false;
  // As versões do beta são publicadas como pré-lançamento; sem isto nenhuma seria encontrada.
  atualizador.allowPrerelease = true;
  atualizador.allowDowngrade = false;
  atualizador.disableWebInstaller = true;
  atualizador.logger = { info: () => undefined, warn: (texto) => console.warn('[atualização]', texto), error: (texto) => console.error('[atualização]', texto) };
  // Um proxy que pede usuário e senha: sem resposta aqui o pedido ficaria parado; assim ele falha logo.
  atualizador.on('login', (_dados, responder) => (responder as () => void)());
  semIdentificacao(atualizador);
  const cancelavel = comPedidosCancelaveis(atualizador);

  /** O arquivo baixado e o código de verificação publicado para ele. */
  let baixado: { arquivo: string; sha512: string } | null = null;
  let publicado: { sha512: string } | null = null;

  /** Fim da consulta ou do download mais recente, com sucesso ou não. */
  let anterior: Promise<unknown> = Promise.resolve();

  /** Uma operação por vez: a biblioteca devolveria a que está em curso, mesmo já cancelada. */
  async function emSequencia<T>(sinal: AbortSignal, operacao: () => Promise<T>): Promise<T> {
    await anterior;
    sinal.throwIfAborted();
    const emCurso = cancelavel(sinal, operacao);
    anterior = emCurso.catch(() => undefined);
    return emCurso;
  }

  return {
    procurar: (sinal) =>
      emSequencia(sinal, async () => {
        const resultado = await atualizador.checkForUpdates();
        if (!resultado?.isUpdateAvailable) return null;
        const { version, files } = resultado.updateInfo;
        const instalador = files.find(({ url }) => url.endsWith('.exe'));
        publicado = instalador ? { sha512: instalador.sha512 } : null;
        return { versao: version, tamanho: instalador?.size ?? null };
      }),

    baixar: (aoProgredir, sinal) =>
      emSequencia(sinal, async () => {
        const cancelamento = new CancellationToken();
        const cancelar = () => cancelamento.cancel();
        const informar = ({ percent }: ProgressInfo) => aoProgredir(percent);
        const esperado = publicado?.sha512;
        baixado = null;
        sinal.addEventListener('abort', cancelar, { once: true });
        atualizador.on('download-progress', informar);
        try {
          const [arquivo] = await atualizador.downloadUpdate(cancelamento);
          if (arquivo && esperado) baixado = { arquivo, sha512: esperado };
        } finally {
          atualizador.off('download-progress', informar);
          sinal.removeEventListener('abort', cancelar);
        }
      }),

    async arquivoConfere() {
      if (!baixado) return false;
      const { arquivo } = baixado;
      if ((await sha512(arquivo).catch(() => null)) === baixado.sha512) return true;
      // Sem apagar, a biblioteca reaproveitaria o arquivo estragado no próximo download.
      await rm(arquivo, { force: true }).catch(() => undefined);
      return false;
    },

    instalarEReiniciar() {
      if (configuracaoDeTeste !== undefined) {
        console.log('[atualização] instalaria =>', baixado?.arquivo);
        return;
      }
      // Com a janelinha de progresso do instalador, para o app não sumir da tela sem explicação.
      atualizador.quitAndInstall(false, true);
    },
  };
}
