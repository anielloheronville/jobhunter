// Atualização automática do app: quando procurar uma versão nova, quando baixar, o que contar à
// pessoa e quando instalar. Não depende do Electron nem da biblioteca que fala com o GitHub
// (ver fonteDeVersoes.ts), para ser testada sozinha.
//
// Com "Atualizar sozinho" ligado, o app procura, baixa e avisa. Com ele desligado, nada é consultado
// nem baixado sem um clique. Nos dois casos, instalar depende de um clique em "Reiniciar e
// atualizar". O app não instala ao ser encerrado, de propósito: por alguns segundos o instalador
// deixa o computador sem o app, e isso não pode acontecer escondido, com a pessoa desligando o
// Windows ou abrindo o app de novo.

import type { EstadoDaAtualizacao } from '../core/dominio.ts';
import type { FuncaoDaApi } from './api.ts';
import type { Chamada } from './canal.ts';

/** Página em que as versões são publicadas; é a única que a interface pode pedir para abrir aqui. */
export const PAGINA_DAS_VERSOES = 'https://github.com/anielloheronville/jobhunter/releases';

export interface VersaoPublicada {
  versao: string;
  /** Tamanho do instalador em bytes; `null` quando não foi informado. */
  tamanho: number | null;
}

/** De onde vêm as versões novas e quem as instala. Em produção, o GitHub (fonteDeVersoes.ts). */
export interface FonteDeVersoes {
  /** A versão publicada, se for mais nova do que a instalada; `null` se não houver. Para quando `sinal` é abortado. */
  procurar(sinal: AbortSignal): Promise<VersaoPublicada | null>;
  /** Baixa e confere a versão que `procurar` encontrou. Para quando `sinal` é abortado. */
  baixar(aoProgredir: (percentual: number) => void, sinal: AbortSignal): Promise<void>;
  /** Diz se o arquivo baixado continua no computador e igual ao publicado (um antivírus pode tê-lo apagado). */
  arquivoConfere(): Promise<boolean>;
  /** Encerra o app, instala a versão baixada e o abre de novo. */
  instalarEReiniciar(): void;
}

/** Guarda, de uma abertura do app para a outra, qual versão a pessoa mandou instalar. */
export interface MemoriaDaInstalacao {
  ler(): string | null;
  gravar(versao: string | null): void;
}

const MINUTO = 60_000;

export const LIMITES_DA_ATUALIZACAO = {
  /** Ao abrir, o app cuida primeiro do que a pessoa veio fazer. */
  esperaInicial: MINUTO / 2,
  entreConsultas: 6 * 60 * MINUTO,
  depoisDeFalha: 60 * MINUTO,
  /** Uma consulta sem resposta neste tempo conta como falha. */
  consulta: MINUTO,
  /** Um download sem nenhum avanço neste tempo é cancelado. Inclui a conferência do arquivo, no fim. */
  downloadParado: 3 * MINUTO,
  /** Se o app continua aberto este tempo depois do pedido para instalar, a instalação não começou. */
  instalacao: MINUTO / 2,
};

type Etapa = 'consulta' | 'download';

const SEM_CONEXAO =
  /ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|NETWORK_CHANGED|NETWORK_IO_SUSPENDED|CONNECTION_\w+|ADDRESS_UNREACHABLE|TIMED_OUT|PROXY_\w+)|ENOTFOUND|EAI_AGAIN|ECONN(RESET|REFUSED|ABORTED)|ETIMEDOUT|ENETUNREACH/;

/** Explica uma falha para a pessoa. O detalhe técnico fica só no registro do app. */
export function mensagemDaFalha(erro: unknown, etapa: Etapa): string {
  const { code, message } = (erro ?? {}) as { code?: unknown; message?: unknown };
  const texto = `${typeof code === 'string' ? code : ''} ${typeof message === 'string' ? message : ''}`;
  if (/ERR_CHECKSUM_MISMATCH/.test(texto)) {
    return 'O arquivo baixado não é igual ao publicado e foi descartado. Tente baixar de novo mais tarde.';
  }
  if (/ENOSPC/.test(texto)) return 'Não há espaço livre suficiente no computador para baixar a atualização.';
  if (SEM_CONEXAO.test(texto)) return 'Não foi possível falar com o GitHub. Verifique sua internet e tente de novo.';
  return etapa === 'consulta'
    ? 'Não foi possível verificar se há uma versão nova. Tente de novo mais tarde.'
    : 'O download da atualização não terminou. Tente de novo mais tarde.';
}

/** Motivo de um download interrompido porque a pessoa desligou "Atualizar sozinho": não é uma falha. */
const CANCELADO = new Error('Download cancelado');

class TempoEsgotado extends Error {
  readonly code = 'ETIMEDOUT';
}

/** O resultado de `promessa`, ou uma falha com o motivo assim que `sinal` for abortado. */
function ouInterrompido<T>(promessa: Promise<T>, sinal: AbortSignal): Promise<T> {
  const interrompido = new Promise<never>((_resolver, rejeitar) => {
    sinal.addEventListener('abort', () => rejeitar(sinal.reason), { once: true });
  });
  return Promise.race([interrompido, promessa]);
}

const pausa = (ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms));

const INSTALACAO_SEM_FIM =
  'A última tentativa de instalar esta versão não terminou. Tente de novo ou baixe o instalador na página das versões.';

interface OpcoesDoAtualizador {
  versaoAtual: string;
  /** `null` quando o app não tem como se atualizar (fora da versão instalada). */
  fonte: FonteDeVersoes | null;
  /** Chamada a cada mudança do estado. */
  aoMudar: () => void;
  /** Chamada quando uma versão termina de ser baixada e conferida. */
  aoFicarPronta: (versao: string) => void;
  memoria?: MemoriaDaInstalacao;
  agora?: () => Date;
  /** Relógio que só anda para a frente, em milissegundos: acertar a hora do Windows não atrapalha. */
  relogio?: () => number;
  limites?: Partial<typeof LIMITES_DA_ATUALIZACAO>;
}

export function criarAtualizador(opcoes: OpcoesDoAtualizador) {
  const { fonte, aoMudar, aoFicarPronta } = opcoes;
  const agora = opcoes.agora ?? (() => new Date());
  const relogio = opcoes.relogio ?? (() => performance.now());
  const limites = { ...LIMITES_DA_ATUALIZACAO, ...opcoes.limites };

  let estado: EstadoDaAtualizacao = {
    situacao: fonte ? 'sem-consulta' : 'indisponivel',
    versaoAtual: opcoes.versaoAtual,
    versaoNova: null,
    tamanho: null,
    progresso: null,
    consultadaEm: null,
    erro: null,
  };

  // A versão que a pessoa mandou instalar é a que está aberta: deu certo, não há o que lembrar.
  const mandadaInstalar = opcoes.memoria?.ler() ?? null;
  if (mandadaInstalar === opcoes.versaoAtual) opcoes.memoria?.gravar(null);

  /** "Atualizar sozinho". Até as configurações serem lidas, o app não consulta nada. */
  let automatico = false;
  /** O download em andamento foi pedido com um clique, e não pela atualização automática. */
  let pedidoPelaPessoa = false;
  let proximaConsulta = relogio() + limites.esperaInicial;
  let download: AbortController | null = null;

  function mudar(mudancas: Partial<EstadoDaAtualizacao>): void {
    estado = { ...estado, ...mudancas };
    aoMudar();
  }

  /** Pergunta à fonte, com prazo, e marca a próxima consulta. */
  async function consultar(daFonte: FonteDeVersoes): Promise<VersaoPublicada | null> {
    const controle = new AbortController();
    const prazo = setTimeout(() => controle.abort(new TempoEsgotado('A consulta não teve resposta')), limites.consulta);
    try {
      const publicada = await ouInterrompido(daFonte.procurar(controle.signal), controle.signal);
      proximaConsulta = relogio() + limites.entreConsultas;
      return publicada;
    } catch (erro) {
      console.warn('Falha ao procurar atualizações:', erro);
      proximaConsulta = relogio() + limites.depoisDeFalha;
      throw erro;
    } finally {
      clearTimeout(prazo);
    }
  }

  function receber(publicada: VersaoPublicada | null): void {
    mudar({
      situacao: publicada ? 'disponivel' : 'em-dia',
      versaoNova: publicada?.versao ?? null,
      tamanho: publicada?.tamanho ?? null,
      consultadaEm: agora().toISOString(),
      erro: null,
    });
    if (publicada && automatico) void baixar(false);
  }

  async function procurar(): Promise<void> {
    const anterior = estado.situacao;
    if (!fonte || !(anterior === 'sem-consulta' || anterior === 'em-dia' || anterior === 'disponivel')) return;

    mudar({ situacao: 'procurando', erro: null });
    try {
      receber(await consultar(fonte));
    } catch (erro) {
      mudar({ situacao: anterior, erro: mensagemDaFalha(erro, 'consulta') });
    }
  }

  /**
   * Com uma versão já baixada, vê se ela continua sendo a publicada. O app passa dias aberto: nesse
   * meio-tempo pode ter saído uma mais nova, ou esta pode ter sido retirada por um defeito. A
   * conferência não aparece na tela, e uma falha não muda nada.
   */
  async function reconferir(): Promise<void> {
    if (!fonte) return;
    try {
      const publicada = await consultar(fonte);
      if (estado.situacao !== 'pronta') return;
      if (publicada?.versao === estado.versaoNova) mudar({ consultadaEm: agora().toISOString() });
      else receber(publicada);
    } catch {
      // A versão baixada continua valendo; `consultar` já marcou a próxima tentativa.
    }
  }

  async function baixar(porClique: boolean): Promise<void> {
    if (!fonte || estado.situacao !== 'disponivel') return;
    const controle = new AbortController();
    download = controle;
    pedidoPelaPessoa = porClique;
    mudar({ situacao: 'baixando', progresso: 0, erro: null });

    let vigia: ReturnType<typeof setTimeout> | undefined;
    const vigiar = () => {
      clearTimeout(vigia);
      vigia = setTimeout(() => controle.abort(new TempoEsgotado('O download parou de avançar')), limites.downloadParado);
    };
    const progredir = (percentual: number) => {
      if (controle.signal.aborted || !Number.isFinite(percentual)) return;
      vigiar();
      const progresso = Math.min(100, Math.max(0, Math.floor(percentual)));
      if (progresso !== estado.progresso) mudar({ progresso });
    };

    vigiar();
    try {
      await ouInterrompido(fonte.baixar(progredir, controle.signal), controle.signal);
    } catch (erro) {
      proximaConsulta = relogio() + limites.depoisDeFalha;
      const cancelado = erro === CANCELADO;
      if (!cancelado) console.warn('Falha ao baixar a atualização:', erro);
      mudar({ situacao: 'disponivel', progresso: null, erro: cancelado ? null : mensagemDaFalha(erro, 'download') });
      return;
    } finally {
      clearTimeout(vigia);
      download = null;
    }

    mudar({ situacao: 'pronta', progresso: null, erro: estado.versaoNova === mandadaInstalar ? INSTALACAO_SEM_FIM : null });
    if (estado.versaoNova) aoFicarPronta(estado.versaoNova);
  }

  /** Um download pedido com um clique. Se a última tentativa falhou, antes vê o que está publicado agora. */
  async function baixarPorClique(): Promise<void> {
    if (estado.situacao === 'disponivel' && estado.erro !== null) {
      await procurar();
      if (estado.erro !== null) return;
    }
    await baixar(true);
  }

  /** Só termina se algo deu errado (com a explicação no estado): quando dá certo, o app é encerrado antes. */
  async function instalar(): Promise<void> {
    if (!fonte || estado.situacao !== 'pronta') return;
    // Muda antes da conferência do arquivo: um segundo clique não começa outra instalação.
    mudar({ situacao: 'instalando', erro: null });
    if (!(await fonte.arquivoConfere())) {
      mudar({ situacao: 'disponivel', erro: 'O arquivo da atualização foi apagado ou alterado depois de baixado. Baixe de novo.' });
      return;
    }
    // Se o app abrir de novo na versão antiga, é sinal de que a instalação não terminou.
    opcoes.memoria?.gravar(estado.versaoNova);
    fonte.instalarEReiniciar();
    await pausa(limites.instalacao);
    mudar({ situacao: 'pronta', erro: 'A instalação não começou. Se o problema continuar, baixe o instalador na página das versões.' });
  }

  return {
    estado: (): EstadoDaAtualizacao => estado,
    procurar,
    baixar: baixarPorClique,
    instalar,

    /** Recebe a opção "Atualizar sozinho": ao abrir o app e a cada vez que as configurações são salvas. */
    definirAutomatico(ligado: boolean): void {
      if (ligado === automatico) return;
      automatico = ligado;
      if (ligado) {
        if (estado.situacao === 'disponivel') void baixar(false);
        // Quem acabou de ligar a opção não precisa esperar horas pela próxima consulta.
        else if (estado.consultadaEm === null) proximaConsulta = Math.min(proximaConsulta, relogio() + limites.esperaInicial);
      } else if (!pedidoPelaPessoa) {
        download?.abort(CANCELADO);
      }
    },

    /** Chamada de tempos em tempos pelo processo principal: consulta quando chega a hora. */
    async verificarAgenda(): Promise<void> {
      if (!automatico || relogio() < proximaConsulta) return;
      // Uma consulta demorada não pode ser repetida pela próxima passada da agenda.
      proximaConsulta = relogio() + limites.depoisDeFalha;
      await (estado.situacao === 'pronta' ? reconferir() : procurar());
    },
  };
}

export type Atualizador = ReturnType<typeof criarAtualizador>;

/** O que a interface pode pedir sobre atualizações. Nenhuma das funções recebe argumentos. */
export function funcoesDeAtualizacao(atualizador: Atualizador, abrirPagina: (url: string) => boolean) {
  return {
    async estadoDaAtualizacao() {
      return atualizador.estado();
    },
    /** Responde quando a consulta termina. Um download que venha em seguida continua por conta própria. */
    async procurarAtualizacao() {
      await atualizador.procurar();
      return atualizador.estado();
    },
    async baixarAtualizacao() {
      void atualizador.baixar();
      return atualizador.estado();
    },
    async instalarAtualizacao() {
      await atualizador.instalar();
      return atualizador.estado();
    },
    async abrirPaginaDasVersoes() {
      return abrirPagina(PAGINA_DAS_VERSOES);
    },
  } satisfies Partial<Record<FuncaoDaApi, Chamada>>;
}

export type FuncoesDeAtualizacao = ReturnType<typeof funcoesDeAtualizacao>;
