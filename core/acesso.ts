// Senha local, opcional, para abrir o app. Não existe conta nem servidor: o que fica guardado,
// só neste computador, é o resultado de uma conta feita com a senha (scrypt), nunca a senha.
// A senha impede abrir o app; ela não criptografa os arquivos de dados.
//
// Não depende do Electron: recebe de fora onde guardar os documentos e o relógio, então pode
// ser testado sozinho. O processo principal decide o que fazer com o resultado (bloquear,
// liberar a janela).

import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { dicaEntregaASenha } from './dicaDaSenha.ts';
import type { EstadoDoAcesso, NovaSenha, ResultadoDoDesbloqueio } from './dominio.ts';

// --- Regras ------------------------------------------------------------------

export const TAMANHO_MINIMO_DA_SENHA = 6;
export const TAMANHO_MAXIMO_DA_SENHA = 128;
export const TAMANHO_MAXIMO_DA_DICA = 80;

/** Senhas erradas seguidas até a primeira pausa. As anteriores a esta não têm espera nenhuma. */
export const TENTATIVAS_ATE_A_PAUSA = 5;
/** A primeira pausa. Cada novo erro dobra a espera (1 min, 2, 4…), até o teto. */
export const PRIMEIRA_PAUSA_MS = 30_000;
export const TETO_DA_PAUSA_MS = 15 * 60_000;
/**
 * Diferença tolerada entre a data do computador e o relógio que só anda para a frente (ver
 * `relogioFirme`). Os dois nunca andam exatamente juntos; acima disto, a data foi mexida.
 */
const FOLGA_ENTRE_RELOGIOS_MS = 2000;

/**
 * Custo da conta feita com a senha. Os números ficam gravados junto do resultado: se um dia
 * mudarem aqui, as senhas já criadas continuam sendo conferidas com os números da época.
 */
export interface ParametrosDoHash {
  n: number;
  r: number;
  p: number;
}

const PARAMETROS_ATUAIS: ParametrosDoHash = { n: 32768, r: 8, p: 1 };
/** O máximo de memória que a conta de um registro gravado pode pedir: oito vezes a de hoje (32 MB). */
const MEMORIA_MAXIMA_DO_HASH = 256 * 1024 * 1024;
const BYTES_DO_HASH = 32;
const BYTES_DO_SAL = 16;

const CHAVE_DA_SENHA = 'acesso';
const CHAVE_DAS_TENTATIVAS = 'acessoTentativas';

// --- O que fica guardado -------------------------------------------------------

/** Documento "acesso". `sal` e `hash` em base64. */
interface SenhaGuardada {
  sal: string;
  hash: string;
  n: number;
  r: number;
  p: number;
  dica: string | null;
  /** Data e hora (ISO). */
  criadaEm: string;
}

/** Documento "acessoTentativas". */
interface TentativasGuardadas {
  /** Senhas erradas seguidas; volta a zero quando a senha certa entra. */
  erros: number;
  /** Data e hora (ISO) até quando as tentativas estão em pausa; `null` sem pausa. */
  bloqueadoAte: string | null;
}

/** A parte do repositório que este módulo usa. */
export interface DocumentosDoAcesso {
  lerDocumento<T>(chave: string): T | null;
  gravarDocumento(chave: string, valor: unknown): void;
  apagarDocumento(chave: string): void;
}

export type FuncaoDeHash = (senha: string, sal: Buffer, parametros: ParametrosDoHash, bytes: number) => Promise<Buffer>;

export interface DependenciasDoAcesso {
  documentos: DocumentosDoAcesso;
  agora?: () => Date;
  /**
   * Relógio que só anda para a frente, em milissegundos, sem relação com a data do computador:
   * mudar a data não mexe nele. Só os testes trocam.
   */
  relogioFirme?: () => number;
  /** A conta feita com a senha. Só os testes trocam, para contar quantas vezes ela foi feita. */
  calcularHash?: FuncaoDeHash;
}

/** Situação da senha, sem o estado "bloqueado", que pertence ao processo principal. */
export type EstadoDaSenha = Omit<EstadoDoAcesso, 'bloqueado'>;

/**
 * Erro de regra, com a mensagem pronta para a pessoa ler: senha curta, dica que entrega a senha,
 * senha atual errada. Qualquer outro erro é falha do app, e não algo que a pessoa possa corrigir.
 */
export class ErroDeAcesso extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroDeAcesso';
  }
}

// --- Funções puras -------------------------------------------------------------

/** A conta feita com a senha: scrypt, que é lento e gasta memória de propósito. */
export const calcularHashDaSenha: FuncaoDeHash = (senha, sal, { n, r, p }, bytes) =>
  new Promise((resolver, rejeitar) => {
    // O scrypt usa cerca de 128 * N * r bytes. O limite padrão do Node é exatamente esse valor
    // para N = 32768 e r = 8, e a conta é recusada; o dobro dá a folga necessária.
    scrypt(senha, sal, bytes, { N: n, r, p, maxmem: 256 * n * r }, (erro, chave) => (erro ? rejeitar(erro) : resolver(chave)));
  });

/** Quanto esperar depois de tantas senhas erradas seguidas; zero enquanto não há pausa. */
export function pausaDepoisDe(erros: number): number {
  if (erros < TENTATIVAS_ATE_A_PAUSA) return 0;
  return Math.min(PRIMEIRA_PAUSA_MS * 2 ** (erros - TENTATIVAS_ATE_A_PAUSA), TETO_DA_PAUSA_MS);
}

/** Letras com acento contam como um caractere só, do jeito que a pessoa vê. */
const tamanho = (texto: string): number => [...texto].length;

/**
 * Um texto muito maior que o limite nem chega a ser examinado. A folga cobre as letras que o
 * teclado manda em pedaços (letra e acento separados) antes de serem juntadas.
 */
const grandeDemais = (texto: string, limite: number): boolean => texto.length > 8 * limite;

/** "30 segundos", "1 minuto", "15 minutos": o tempo que falta, arredondado para cima. */
function descreverEspera(ms: number): string {
  const segundos = Math.max(1, Math.ceil(ms / 1000));
  if (segundos < 60) return segundos === 1 ? '1 segundo' : `${segundos} segundos`;
  const minutos = Math.ceil(segundos / 60);
  return minutos === 1 ? '1 minuto' : `${minutos} minutos`;
}

/** A senha é guardada e conferida sempre na mesma forma, qualquer que seja o teclado que a digitou. */
function validarSenha(valor: unknown): string {
  if (typeof valor !== 'string' || valor === '') throw new ErroDeAcesso('Digite a nova senha.');
  const senha = grandeDemais(valor, TAMANHO_MAXIMO_DA_SENHA) ? null : valor.normalize('NFC');
  if (senha === null || tamanho(senha) > TAMANHO_MAXIMO_DA_SENHA) {
    throw new ErroDeAcesso(`A senha pode ter no máximo ${TAMANHO_MAXIMO_DA_SENHA} caracteres.`);
  }
  if (tamanho(senha) < TAMANHO_MINIMO_DA_SENHA) {
    throw new ErroDeAcesso(`A senha precisa ter pelo menos ${TAMANHO_MINIMO_DA_SENHA} caracteres.`);
  }
  return senha;
}

/** A dica aparece na tela de bloqueio para quem pedir: não pode entregar a senha. */
function validarDica(valor: unknown, senha: string): string | null {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== 'string') throw new ErroDeAcesso('A dica precisa ser um texto.');
  const dica = grandeDemais(valor, TAMANHO_MAXIMO_DA_DICA) ? null : valor.normalize('NFC').trim();
  if (dica === '') return null;
  if (dica === null || tamanho(dica) > TAMANHO_MAXIMO_DA_DICA) {
    throw new ErroDeAcesso(`A dica pode ter no máximo ${TAMANHO_MAXIMO_DA_DICA} caracteres.`);
  }
  if (dicaEntregaASenha(dica, senha)) throw new ErroDeAcesso('A dica não pode conter a senha.');
  return dica;
}

/**
 * Recusa números que não poderiam ter sido gravados pelo app (arquivo de dados alterado por
 * fora). A faixa cobre o que o app grava hoje, com folga para uma versão futura endurecer a
 * conta, e para aí: números maiores fariam uma única conferência levar mais de um minuto e
 * pedir vários GB de memória, com todas as outras esperando na fila.
 */
function parametrosAceitaveis({ n, r, p }: ParametrosDoHash): boolean {
  const inteiroEntre = (valor: unknown, minimo: number, maximo: number): valor is number =>
    typeof valor === 'number' && Number.isInteger(valor) && valor >= minimo && valor <= maximo;
  return (
    inteiroEntre(n, 1024, 2 ** 17) &&
    (n & (n - 1)) === 0 &&
    inteiroEntre(r, 1, 16) &&
    inteiroEntre(p, 1, 4) &&
    128 * n * r <= MEMORIA_MAXIMA_DO_HASH
  );
}

// --- Funções liberadas com o app bloqueado -------------------------------------

/**
 * Funções da API que continuam atendendo com o app bloqueado: consultar a situação, tentar a
 * senha e o caminho do "Esqueci minha senha". Todas as outras são recusadas.
 */
export const FUNCOES_LIBERADAS_COM_BLOQUEIO = ['estadoDoAcesso', 'desbloquear', 'apagarTudoERecomecar'] as const;

const liberadas: ReadonlySet<string> = new Set(FUNCOES_LIBERADAS_COM_BLOQUEIO);

/** Diz se a chamada à função `nome` da API pode ser atendida agora. */
export function chamadaPermitida(nome: string, bloqueado: boolean): boolean {
  return !bloqueado || liberadas.has(nome);
}

// --- O controle de acesso --------------------------------------------------------

export function criarAcesso(dependencias: DependenciasDoAcesso) {
  const { documentos } = dependencias;
  const agora = dependencias.agora ?? (() => new Date());
  const relogioFirme = dependencias.relogioFirme ?? (() => performance.now());
  const calcularHash = dependencias.calcularHash ?? calcularHashDaSenha;

  const senhaGuardada = () => documentos.lerDocumento<Partial<SenhaGuardada>>(CHAVE_DA_SENHA);

  /**
   * Fim da pausa em curso pelo relógio que só anda para a frente (`relogioFirme`); `null` sem
   * pausa. Existe só na memória: enquanto o app está aberto, adiantar a data do computador não
   * encurta a espera. Não é proteção contra quem controla o relógio: fechando o app antes de
   * mexer na data, resta só a data gravada, e a pausa acaba. O que se ganha é que cada palpite
   * passa a custar também um reinício do app.
   */
  let fimFirmeDaPausa: number | null = null;

  /**
   * Contador de senhas erradas e fim da pausa (em milissegundos, na data do computador). A
   * espera que vale é a maior entre a que a data gravada indica e a que o relógio firme lembra;
   * quando as duas não batem, a data do computador foi mexida, e o fim é regravado:
   * - data atrasada: a pausa terminaria além do teto, contando de agora. É encurtada para o
   *   teto, para a espera andar a partir daqui em vez de nunca acabar;
   * - data adiantada: a pausa já teria acabado. Continua valendo o tempo que falta de verdade.
   */
  function lerTentativas(): { erros: number; bloqueadoAte: number | null } {
    const guardado = documentos.lerDocumento<Partial<TentativasGuardadas>>(CHAVE_DAS_TENTATIVAS);
    const contados = guardado?.erros;
    const erros = typeof contados === 'number' && Number.isInteger(contados) && contados > 0 ? contados : 0;
    const gravado = typeof guardado?.bloqueadoAte === 'string' ? Date.parse(guardado.bloqueadoAte) : Number.NaN;
    // Sem pausa gravada não há o que lembrar: a senha certa entrou, ou os dados foram apagados.
    if (Number.isNaN(gravado)) {
      fimFirmeDaPausa = null;
      return { erros, bloqueadoAte: null };
    }

    const momento = agora().getTime();
    const faltaPeloRelogioFirme = fimFirmeDaPausa === null ? 0 : fimFirmeDaPausa - relogioFirme();
    if (faltaPeloRelogioFirme <= 0) fimFirmeDaPausa = null;

    let falta = gravado - momento;
    let dataMexida = false;
    if (falta > TETO_DA_PAUSA_MS) {
      falta = TETO_DA_PAUSA_MS;
      dataMexida = true;
    }
    if (faltaPeloRelogioFirme > Math.max(falta, 0) + FOLGA_ENTRE_RELOGIOS_MS) {
      falta = Math.ceil(faltaPeloRelogioFirme);
      dataMexida = true;
    }
    // Uma pausa conhecida só pela data gravada (o app foi reiniciado no meio dela) passa a ser
    // contada também pelo relógio firme.
    if (fimFirmeDaPausa === null && falta > 0) fimFirmeDaPausa = relogioFirme() + falta;

    if (!dataMexida) return { erros, bloqueadoAte: gravado };
    const fim = momento + falta;
    documentos.gravarDocumento(CHAVE_DAS_TENTATIVAS, { erros, bloqueadoAte: new Date(fim).toISOString() } satisfies TentativasGuardadas);
    return { erros, bloqueadoAte: fim };
  }

  /** Esquece as senhas erradas e a pausa: a senha certa entrou, foi trocada ou deixou de existir. */
  function zerarTentativas(): void {
    documentos.apagarDocumento(CHAVE_DAS_TENTATIVAS);
    fimFirmeDaPausa = null;
  }

  /** Fim da pausa em curso (em milissegundos), ou `null` quando já se pode tentar. */
  function pausaEmCurso(): number | null {
    const { bloqueadoAte } = lerTentativas();
    return bloqueadoAte !== null && bloqueadoAte > agora().getTime() ? bloqueadoAte : null;
  }

  function estado(): EstadoDaSenha {
    const guardada = senhaGuardada();
    if (!guardada) return { temSenha: false, dica: null, esperaAte: null };
    const fim = pausaEmCurso();
    return {
      temSenha: true,
      dica: typeof guardada.dica === 'string' && guardada.dica !== '' ? guardada.dica : null,
      esperaAte: fim === null ? null : new Date(fim).toISOString(),
    };
  }

  /** Compara a senha digitada com a guardada, sem contar a tentativa. */
  async function senhaConfere(senha: unknown, guardada: Partial<SenhaGuardada>): Promise<boolean> {
    // Nenhuma senha maior que o limite foi aceita ao ser criada: está errada, sem precisar da conta.
    if (typeof senha !== 'string' || grandeDemais(senha, TAMANHO_MAXIMO_DA_SENHA)) return false;
    const digitada = senha.normalize('NFC');
    if (tamanho(digitada) > TAMANHO_MAXIMO_DA_SENHA) return false;

    const parametros = { n: guardada.n, r: guardada.r, p: guardada.p } as ParametrosDoHash;
    const esperado = Buffer.from(typeof guardada.hash === 'string' ? guardada.hash : '', 'base64');
    const sal = Buffer.from(typeof guardada.sal === 'string' ? guardada.sal : '', 'base64');
    // Um registro que o app não gravaria (arquivo alterado por fora) não confere com senha nenhuma.
    if (!parametrosAceitaveis(parametros) || esperado.length < 16 || esperado.length > 64 || sal.length < 8) return false;

    const calculado = await calcularHash(digitada, sal, parametros, esperado.length);
    return calculado.length === esperado.length && timingSafeEqual(calculado, esperado);
  }

  /**
   * Confere a senha e conta a tentativa. Durante a pausa a conta nem é feita: a resposta é a
   * mesma para a senha certa e para a errada, e a tentativa não soma.
   */
  async function conferir(senha: unknown): Promise<ResultadoDoDesbloqueio> {
    const guardada = senhaGuardada();
    if (!guardada) return { ok: true, esperaAte: null, tentativasRestantes: TENTATIVAS_ATE_A_PAUSA };

    const tentativas = lerTentativas();
    if (tentativas.bloqueadoAte !== null && tentativas.bloqueadoAte > agora().getTime()) {
      return { ok: false, esperaAte: new Date(tentativas.bloqueadoAte).toISOString(), tentativasRestantes: 0 };
    }

    if (await senhaConfere(senha, guardada)) {
      zerarTentativas();
      return { ok: true, esperaAte: null, tentativasRestantes: TENTATIVAS_ATE_A_PAUSA };
    }

    const erros = tentativas.erros + 1;
    const pausa = pausaDepoisDe(erros);
    const bloqueadoAte = pausa > 0 ? new Date(agora().getTime() + pausa).toISOString() : null;
    fimFirmeDaPausa = pausa > 0 ? relogioFirme() + pausa : null;
    documentos.gravarDocumento(CHAVE_DAS_TENTATIVAS, { erros, bloqueadoAte } satisfies TentativasGuardadas);
    return { ok: false, esperaAte: bloqueadoAte, tentativasRestantes: Math.max(0, TENTATIVAS_ATE_A_PAUSA - erros) };
  }

  // As operações que conferem a senha passam por esta fila, uma de cada vez. Sem ela, várias
  // chamadas ao mesmo tempo leriam o mesmo contador antes de qualquer uma gravar o seu erro, e
  // todas seriam conferidas como se fossem a primeira.
  let fila: Promise<unknown> = Promise.resolve();
  function emFila<T>(operacao: () => Promise<T>): Promise<T> {
    const resultado = fila.then(operacao);
    fila = resultado.catch(() => undefined);
    return resultado;
  }

  /** Trocar e remover a senha pedem a atual, com a mesma contagem de tentativas do desbloqueio. */
  async function exigirSenhaAtual(atual: unknown): Promise<void> {
    if (!senhaGuardada()) return;
    if (typeof atual !== 'string' || atual === '') throw new ErroDeAcesso('Digite a senha atual.');

    const emPausa = pausaEmCurso();
    if (emPausa !== null) {
      throw new ErroDeAcesso(
        `Muitas tentativas com a senha errada. Espere ${descreverEspera(emPausa - agora().getTime())} e tente de novo.`,
      );
    }

    const resultado = await conferir(atual);
    if (resultado.ok) return;
    if (resultado.esperaAte !== null) {
      const espera = descreverEspera(new Date(resultado.esperaAte).getTime() - agora().getTime());
      throw new ErroDeAcesso(`A senha atual não confere. Espere ${espera} para tentar de novo.`);
    }
    const restantes = resultado.tentativasRestantes;
    throw new ErroDeAcesso(
      `A senha atual não confere. Você ainda tem ${restantes === 1 ? '1 tentativa' : `${restantes} tentativas`} antes de uma pausa.`,
    );
  }

  return {
    estado,

    /** Confere a senha para abrir o app. Uma chamada de cada vez; as outras esperam a vez. */
    verificar(senha: string): Promise<ResultadoDoDesbloqueio> {
      return emFila(() => conferir(senha));
    },

    /** Cria a senha ou troca a que existe (nesse caso, `atual` precisa conferir). */
    definirSenha(pedido: NovaSenha): Promise<EstadoDaSenha> {
      return emFila(async () => {
        // As regras vêm antes da senha atual: um erro de digitação na nova não gasta tentativa.
        const nova = validarSenha(pedido?.nova);
        const dica = validarDica(pedido?.dica, nova);
        await exigirSenhaAtual(pedido?.atual);

        const sal = randomBytes(BYTES_DO_SAL);
        const hash = await calcularHash(nova, sal, PARAMETROS_ATUAIS, BYTES_DO_HASH);
        documentos.gravarDocumento(CHAVE_DA_SENHA, {
          sal: sal.toString('base64'),
          hash: hash.toString('base64'),
          ...PARAMETROS_ATUAIS,
          dica,
          criadaEm: agora().toISOString(),
        } satisfies SenhaGuardada);
        zerarTentativas();
        return estado();
      });
    },

    /** Desliga a senha: o app volta a abrir sem pedir nada. */
    removerSenha(atual: string): Promise<EstadoDaSenha> {
      return emFila(async () => {
        await exigirSenhaAtual(atual);
        documentos.apagarDocumento(CHAVE_DA_SENHA);
        zerarTentativas();
        return estado();
      });
    },
  };
}

export type Acesso = ReturnType<typeof criarAcesso>;
