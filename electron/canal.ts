// O que decide, no processo principal, se um pedido da interface é atendido: o estado
// "bloqueado", a tabela das funções que existem, as funções da senha do app e quem atende o
// canal de chamadas. Fica fora de main.ts e não depende do Electron, para ser testado sozinho:
// é aqui que a senha vale de fato.

import { chamadaPermitida } from '../core/acesso.ts';
import type { Acesso } from '../core/acesso.ts';
import type { EstadoDoAcesso } from '../core/dominio.ts';
import { FUNCOES_PERMITIDAS } from './api.ts';
import type { FuncaoDaApi } from './api.ts';
import type { FuncoesDeAtualizacao } from './atualizacao.ts';

/** Uma função da API como o canal a enxerga: os argumentos chegam da interface sem tipo garantido. */
export type Chamada = (...parametros: unknown[]) => Promise<unknown>;

// --- O estado "bloqueado" ------------------------------------------------------

interface OpcoesDaTrava {
  /** Diz se há senha definida. Sem senha não há o que trancar. */
  temSenha: () => boolean;
  /** Chamada a cada bloqueio, com o estado já mudado: é a hora de recarregar a janela. */
  aoBloquear: () => void;
}

/**
 * O estado "bloqueado" do app: `true` enquanto ele espera a senha. Mora só no processo principal
 * (a interface pergunta e mostra a tela de bloqueio, mas não decide nada) e começa bloqueado se
 * houver senha. Sem senha definida, nunca passa a `true`.
 */
export function criarTrava({ temSenha, aoBloquear }: OpcoesDaTrava) {
  let bloqueado = temSenha();
  let pedidos = 0;

  return {
    bloqueado: (): boolean => bloqueado,

    /**
     * Quantos bloqueios foram pedidos até agora, atendidos ou não. Conferir a senha leva um
     * instante; quem vai abrir o app depois dessa espera guarda este número antes e o entrega a
     * `abrir`, para um bloqueio pedido no meio do caminho não ser desfeito.
     */
    pedidos: (): number => pedidos,

    /** Bloqueia o app, se houver senha definida. */
    bloquear(): void {
      pedidos += 1;
      if (!temSenha()) return;
      bloqueado = true;
      aoBloquear();
    },

    /**
     * Abre o app depois de a senha certa entrar. Não abre se houve pedido de bloqueio depois de
     * `pedidosAntes` (a janela foi fechada ou a tela do Windows foi bloqueada enquanto a senha
     * era conferida): vale o pedido mais recente. Devolve `true` se abriu.
     */
    abrir(pedidosAntes: number): boolean {
      if (pedidos !== pedidosAntes) return false;
      bloqueado = false;
      return true;
    },

    /** A senha deixou de existir: não há mais o que manter trancado. */
    soltar(): void {
      bloqueado = false;
    },
  };
}

export type Trava = ReturnType<typeof criarTrava>;

// --- Funções da senha do app ----------------------------------------------------

interface DependenciasDasFuncoesDeAcesso {
  acesso: Acesso;
  trava: Trava;
  /** O caminho do "Esqueci minha senha", que mexe no banco, na janela e no próprio app. */
  apagarTudoERecomecar: () => Promise<void>;
}

/**
 * Funções da senha do app. Ficam aqui, e não no motor, porque mexem no estado "bloqueado". Os
 * argumentos são conferidos antes de qualquer uso, e a senha nunca é escrita em registro nenhum
 * (console, arquivo ou roteiro de teste).
 */
export function funcoesDeAcesso({ acesso, trava, apagarTudoERecomecar }: DependenciasDasFuncoesDeAcesso) {
  const estado = (): EstadoDoAcesso => ({ ...acesso.estado(), bloqueado: trava.bloqueado() });

  return {
    async estadoDoAcesso() {
      return estado();
    },

    async desbloquear(senha: unknown) {
      if (typeof senha !== 'string') throw new Error('Pedido inválido');
      const pedidos = trava.pedidos();
      const resultado = await acesso.verificar(senha);
      // Se o app foi bloqueado de novo enquanto a senha era conferida, ele continua bloqueado.
      if (resultado.ok && !trava.abrir(pedidos)) throw new Error('O app está bloqueado');
      return resultado;
    },

    async definirSenha(dados: unknown) {
      if (!dados || typeof dados !== 'object') throw new Error('Pedido inválido');
      const { nova, dica, atual } = dados as Record<string, unknown>;
      const textoOuNada = (valor: unknown): valor is string | undefined => valor === undefined || typeof valor === 'string';
      if (typeof nova !== 'string' || !(dica === null || textoOuNada(dica)) || !textoOuNada(atual)) throw new Error('Pedido inválido');
      const pedidos = trava.pedidos();
      await acesso.definirSenha({ nova, dica, atual });
      // Um bloqueio pedido enquanto a primeira senha ainda era gravada não achou o que trancar.
      // Agora há: o pedido é atendido.
      if (trava.pedidos() !== pedidos && !trava.bloqueado()) trava.bloquear();
      return estado();
    },

    async removerSenha(atual: unknown) {
      if (typeof atual !== 'string') throw new Error('Pedido inválido');
      await acesso.removerSenha(atual);
      // Sem senha, um bloqueio que tenha chegado durante a remoção não tem como ser desfeito
      // pela pessoa; o app fica aberto.
      if (!acesso.estado().temSenha) trava.soltar();
      return estado();
    },

    async bloquearAgora() {
      trava.bloquear();
    },

    apagarTudoERecomecar,
  } satisfies Partial<Record<FuncaoDaApi, Chamada>>;
}

type FuncoesDeAcesso = ReturnType<typeof funcoesDeAcesso>;

/** O que não é do motor: as funções da senha e as da atualização do app. */
type FuncoesDoApp = FuncoesDeAcesso & FuncoesDeAtualizacao;

/** O que o motor precisa atender: todas as outras funções da API. */
type FuncoesDoMotor = Record<Exclude<FuncaoDaApi, keyof FuncoesDoApp>, (...parametros: never[]) => Promise<unknown>>;

// --- O canal de chamadas ---------------------------------------------------------

/**
 * Uma tabela só com tudo o que a interface pode chamar: as funções do motor, as de acesso e as de
 * atualização. Só entram os nomes da lista de funções permitidas; o que mais existir nos objetos
 * fica de fora.
 */
export function montarTabela(motor: FuncoesDoMotor, deAcesso: FuncoesDeAcesso, deAtualizacao: FuncoesDeAtualizacao): Map<string, Chamada> {
  const doApp: FuncoesDoApp = { ...deAcesso, ...deAtualizacao };
  const ehDoApp = (nome: FuncaoDaApi): nome is keyof FuncoesDoApp => Object.hasOwn(doApp, nome);
  const tabela = new Map<string, Chamada>();
  for (const nome of FUNCOES_PERMITIDAS) {
    tabela.set(nome, (ehDoApp(nome) ? doApp[nome] : motor[nome]) as Chamada);
  }
  return tabela;
}

interface OpcoesDoAtendente {
  tabela: ReadonlyMap<string, Chamada>;
  bloqueado: () => boolean;
  /** `true` quando o app deixou de atender: os dados foram apagados e ele está reiniciando. */
  encerrado: () => boolean;
}

/**
 * Monta quem atende o canal de chamadas. Cada pedido passa por estas conferências, nesta ordem:
 * veio da janela do app; pede uma função da tabela, com os argumentos em uma lista; o app ainda
 * está atendendo; e, com o app bloqueado, a função é uma das liberadas para a tela de bloqueio.
 * A última é feita aqui, a cada chamada: esconder as telas na interface não protegeria os dados.
 */
export function criarAtendente({ tabela, bloqueado, encerrado }: OpcoesDoAtendente) {
  return async (daJanelaDoApp: boolean, nome: unknown, argumentos: unknown): Promise<unknown> => {
    if (!daJanelaDoApp) throw new Error('Origem não autorizada');
    const funcao = typeof nome === 'string' ? tabela.get(nome) : undefined;
    if (typeof nome !== 'string' || !funcao || !Array.isArray(argumentos) || encerrado()) {
      throw new Error('Chamada não reconhecida');
    }
    if (!chamadaPermitida(nome, bloqueado())) throw new Error('O app está bloqueado');
    return funcao(...argumentos);
  };
}
