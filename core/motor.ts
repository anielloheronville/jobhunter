// O motor do JobHunter: junta banco, conectores, match e agendamento e oferece as
// operações que a interface chama. Não depende do Electron, então pode ser testado
// sozinho; o processo principal só o liga à janela, à bandeja e às notificações.

import { createHash } from 'node:crypto';
import type { Adaptador, Vaga } from './adapters/tipos.ts';
import { enderecoDaBusca } from './coleta/atalhos.ts';
import { ErroColeta } from './coleta/http.ts';
import { linkPermitido } from './coleta/links.ts';
import {
  inferirModalidade,
  limparTexto,
  limparTextoLongo,
  nomeDaEmpresa,
  separarFrasesColadas,
  separarItensColados,
  separarTitulosColados,
  textoDeDescricao,
} from './coleta/texto.ts';
import { mesmoAnuncio } from './database/deduplicacao.ts';
import type { Repositorio, Visao } from './database/repositorio.ts';
import type {
  Alerta,
  AnaliseDeGaps,
  AssuntoDeMudanca,
  CompetenciaDoCurriculo,
  Configuracoes,
  Curriculo,
  EstadoBusca,
  EstadoConector,
  FiltroDeVagas,
  FonteDeCursos,
  Modalidade,
  PerfilBusca,
  Plataforma,
  PlataformaDeBusca,
  ResultadoDaExecucao,
  ResultadoDaVagaColada,
  ResumoGeral,
  SiteDeBusca,
  StatusVaga,
  VagaColada,
  VagaListada,
  VagaRegistro,
} from './dominio.ts';
import { idDeCompetenciaManual, PREFIXO_DE_COMPETENCIA_MANUAL } from './match/dicionario.ts';
import type { CompetenciaExtra, Dicionario } from './match/dicionario.ts';
import { analisarGaps } from './match/gaps.ts';
import { normalizar, semelhancaDeCargo } from './match/normalizacao.ts';
import { calcularMatch, MINIMO_DE_COMPETENCIAS } from './match/score.ts';
import { textoParaCompetencias } from './match/secoes.ts';
import { emHorarioDeSilencio, interpretarHora, proximaBusca } from './servicos/agendador.ts';
import { lerLinkColado, LIMITES_DA_VAGA_COLADA, linkDaVagaColada, normalizarLocal, problemaDaVagaColada } from './vagaColada.ts';

// --- Limites da coleta -------------------------------------------------------

/**
 * Páginas de resultado lidas por cargo em cada plataforma. A Sólides manda 50 vagas por página. O
 * Empregos.com.br não deve passar de 10 requisições por busca: 2 páginas para até 5 cargos.
 */
const PAGINAS_POR_BUSCA: Record<PlataformaDeBusca, number> = { gupy: 2, vagas: 1, solides: 1, empregos: 2, himalayas: 1 };
/**
 * Descrições completas baixadas em cada busca, por plataforma; o restante fica para a próxima.
 * Zero nas plataformas que já mandam o texto da vaga na listagem e não têm página a pedir.
 * No Vagas.com cada descrição é uma requisição, e em 22/12/2026 o site respondeu 403 depois de
 * cerca de 49 requisições em 72 minutos (dois primeiros usos completos mais sondagens). Com 15
 * por busca o ritmo normal fica bem abaixo disso, e as vagas de maior match preliminar
 * continuam sendo lidas primeiro.
 */
const DETALHES_POR_BUSCA: Record<PlataformaDeBusca, number> = { gupy: 25, vagas: 15, solides: 15, empregos: 0, himalayas: 0 };
/**
 * Tempo mínimo entre duas consultas do mesmo cargo na mesma plataforma, onde ele é maior que o
 * intervalo das buscas. A Himalayas guarda as respostas em cache por horas: perguntar de novo
 * antes disso só gastaria o limite dela. Um cargo novo é consultado na hora.
 */
const ESPERA_ENTRE_CONSULTAS_DO_CARGO_MS: Partial<Record<PlataformaDeBusca, number>> = { himalayas: 6 * 60 * 60 * 1000 };
/**
 * As plataformas que existiam quando os perfis ainda não registravam quais fontes a pessoa
 * conhece. Um perfil daquela época só autorizou o envio dos cargos para estas duas.
 */
const FONTES_DOS_PRIMEIROS_PERFIS: PlataformaDeBusca[] = ['gupy', 'vagas'];
const MAXIMO_DE_CARGOS = 5;
const SUSPENSAO_MS = 24 * 60 * 60 * 1000;
/** Abrir a mesma vaga várias vezes não repete o pedido da descrição antes desse tempo. */
const ESPERA_ENTRE_TENTATIVAS_DE_DETALHE_MS = 30 * 60 * 1000;
const TAMANHO_MAXIMO_DO_CURRICULO = 200_000;
/** Uma busca que não saiu do lugar por falta de internet é repetida depois desse tempo. */
const ESPERA_SEM_CONEXAO_MS = 10 * 60 * 1000;
/**
 * Espera antes de repetir a busca em que as plataformas responderam com erro do servidor. É
 * maior que a da falta de internet, para não insistir em um site que está com problema.
 */
const ESPERA_SEM_RESPOSTA_MS = 30 * 60 * 1000;
/**
 * Buscas seguidas sem resposta dos sites a partir das quais o app para de tentar de meia em
 * meia hora e volta ao intervalo normal das buscas: um site com problema duradouro não deve
 * receber consultas mais vezes do que receberia funcionando.
 */
const TENTATIVAS_SEM_RESPOSTA_SEGUIDAS = 3;
/**
 * Páginas de vaga seguidas fora do formato, sem nenhuma lida entre elas, a partir das quais o
 * problema é tratado como mudança no site, e não como vagas isoladas com defeito. A contagem
 * vale de uma busca para a outra (documento "foraDoFormato"): no uso normal chegam poucas
 * vagas por busca, e uma contagem por busca nunca chegaria ao limite. Cada página conta uma
 * vez só, embora seja pedida duas vezes: três anúncios com defeito não somam seis.
 */
const PAGINAS_FORA_DO_FORMATO_SEGUIDAS = 5;
/** Alertas devolvidos ao procurar os recém-criados; bem acima do que uma busca consegue gerar. */
const LIMITE_DE_ALERTAS_RECENTES = 1000;
/** Com menos vagas do que isto com o título do cargo, a análise de gaps aceita títulos parecidos. */
const MINIMO_DE_VAGAS_PARA_GAPS = 5;

const NOMES: Record<PlataformaDeBusca, { sujeito: string; objeto: string }> = {
  gupy: { sujeito: 'A Gupy', objeto: 'a Gupy' },
  vagas: { sujeito: 'O Vagas.com', objeto: 'o Vagas.com' },
  solides: { sujeito: 'A Sólides Vagas', objeto: 'a Sólides Vagas' },
  empregos: { sujeito: 'O Empregos.com.br', objeto: 'o Empregos.com.br' },
  himalayas: { sujeito: 'A Himalayas', objeto: 'a Himalayas' },
};

const STATUS_VALIDOS: StatusVaga[] = ['nova', 'visualizada', 'salva', 'candidatado', 'ignorada'];
const MODALIDADES_VALIDAS: Modalidade[] = ['remoto', 'hibrido', 'presencial'];
const FREQUENCIAS_VALIDAS: Configuracoes['frequencia'][] = ['manual', '1h', '3h', '6h', 'diaria'];

export const CONFIGURACOES_PADRAO: Configuracoes = {
  frequencia: '3h',
  horaDiaria: '08:00',
  limiteAlerta: 80,
  notificacoes: true,
  silencioInicio: null,
  silencioFim: null,
  iniciarComWindows: false,
  primeiroUsoConcluido: false,
  avisoDaBandejaMostrado: false,
  atualizarSozinho: true,
};

interface CurriculoGuardado {
  nomeArquivo: string | null;
  atualizadoEm: string;
  texto: string;
  competencias: CompetenciaDoCurriculo[];
  /**
   * Competências do dicionário que a pessoa tirou do currículo. Quando o texto guardado é
   * relido (dicionário ou versão nova do app), elas não voltam. Um arquivo novo zera a lista.
   */
  removidas?: string[];
}

/** O perfil como fica guardado: com as fontes que a pessoa já conhece, ligadas ou não. */
interface PerfilGuardado extends PerfilBusca {
  fontesConhecidas: PlataformaDeBusca[];
}

/** Momento (ISO) da última consulta de cada cargo, por plataforma. */
type ConsultasPorCargo = Partial<Record<PlataformaDeBusca, Record<string, string>>>;

export interface DependenciasDoMotor {
  repositorio: Repositorio;
  dicionario: Dicionario;
  adaptadores: Adaptador[];
  /** Abre o endereço no navegador padrão; devolve `false` se o endereço for recusado. */
  abrirExterno: (url: string) => boolean | Promise<boolean>;
  /**
   * Abre um endereço de site desconhecido. Só recebe o link gravado em uma vaga colada, depois de
   * a pessoa ver o endereço inteiro e confirmar.
   */
  abrirLinkConfirmado?: (url: string) => boolean | Promise<boolean>;
  aoMudar?: (assunto: AssuntoDeMudanca) => void;
  /** Chamado ao fim de uma busca com os alertas novos, quando as notificações estão permitidas. */
  aoAlertar?: (alertas: Alerta[]) => void;
  aoMudarConfiguracoes?: (configuracoes: Configuracoes) => void;
  /** Encerra o app de verdade (fechar a janela só o esconde). */
  encerrar?: () => void;
  /** Encerra o app e o abre de novo. */
  reiniciar?: () => void;
  /**
   * Versão do app. Quando muda, as vagas cuja página tinha falhado voltam a ser tentadas, e o
   * currículo e as vagas guardadas são analisados de novo.
   */
  versaoDoApp?: string;
  agora?: () => Date;
}

function listaDeTextos(valor: unknown, maximoDeItens: number, tamanhoMaximo: number, aceitar?: (texto: string) => boolean): string[] {
  if (!Array.isArray(valor)) return [];
  const vistos = new Set<string>();
  const resultado: string[] = [];
  for (const item of valor) {
    if (typeof item !== 'string') continue;
    const texto = item.replace(/\s+/g, ' ').trim().slice(0, tamanhoMaximo);
    const chave = texto.toLocaleLowerCase('pt-BR');
    if (texto === '' || vistos.has(chave) || (aceitar && !aceitar(texto))) continue;
    vistos.add(chave);
    resultado.push(texto);
    if (resultado.length === maximoDeItens) break;
  }
  return resultado;
}

/** AAAA-MM-DD no horário local, o mesmo formato dos prazos das vagas. */
function diaDe(data: Date): string {
  return [data.getFullYear(), String(data.getMonth() + 1).padStart(2, '0'), String(data.getDate()).padStart(2, '0')].join('-');
}

/** Monta a vaga colada pela pessoa no formato das outras, com a mesma limpeza de texto. */
function montarVagaColada(dados: { texto: string; titulo: string; empresa: string; local: string; url: string }): Vaga {
  const texto = textoDeDescricao(dados.texto) ?? '';
  const descricao = limparTextoLongo(separarItensColados(separarTitulosColados(separarFrasesColadas(texto))));
  const titulo = limparTexto(textoDeDescricao(dados.titulo)) ?? '';
  const local = normalizarLocal(dados.local);
  return {
    plataforma: 'manual',
    // O mesmo texto é a mesma vaga, ainda que copiado com outros espaços ou quebras de linha.
    idExterno: createHash('sha256').update(normalizar(descricao ?? '')).digest('hex'),
    url: lerLinkColado(dados.url) ?? '',
    titulo,
    empresa: nomeDaEmpresa(dados.empresa.slice(0, LIMITES_DA_VAGA_COLADA.empresa)),
    local,
    // O título e o lugar são a indicação mais direta ("Analista (Remoto)"); o texto vem depois.
    modalidade: inferirModalidade(titulo) ?? inferirModalidade(local) ?? inferirModalidade(descricao),
    nivel: null,
    publicadaEm: null,
    prazo: null,
    salario: null,
    resumo: null,
    descricao,
  };
}

function explicarFalha(plataforma: PlataformaDeBusca, erro: unknown): { situacao: EstadoConector['situacao']; mensagem: string } {
  const nome = NOMES[plataforma];
  const tipo = erro instanceof ErroColeta ? erro.tipo : 'desconhecido';
  switch (tipo) {
    case 'bloqueio':
    case 'limite':
      return { situacao: 'suspenso', mensagem: `${nome.sujeito} recusou as consultas. O app volta a tentar em 24 horas.` };
    case 'rede':
      return { situacao: 'falha', mensagem: 'Não foi possível conectar. Verifique sua internet.' };
    case 'formato':
      return { situacao: 'falha', mensagem: `${nome.sujeito} mudou o formato das páginas. Uma atualização do app deve corrigir isso.` };
    default:
      return { situacao: 'falha', mensagem: `Não foi possível consultar ${nome.objeto} na última busca.` };
  }
}

/**
 * O anúncio saiu do ar (404 ou 410). A falha diz respeito só a esta vaga; as outras seguem
 * normalmente. Outros códigos 4xx (401, 407 de proxy, 408) não dizem nada sobre a vaga.
 */
function paginaRemovida(erro: unknown): boolean {
  return erro instanceof ErroColeta && erro.tipo === 'http' && (erro.status === 404 || erro.status === 410);
}

const erroDoServidor = (erro: unknown): boolean =>
  erro instanceof ErroColeta && erro.tipo === 'http' && erro.status !== null && erro.status >= 500;

const paginaForaDoFormato = (erro: unknown): boolean => erro instanceof ErroColeta && erro.tipo === 'formato';

/**
 * Erro HTTP na página de uma vaga que não diz se o problema é dela ou do site: os 5xx e os 4xx
 * que não são 404 nem 410 (403 e 429 não entram aqui, porque têm tipo próprio).
 */
const erroIncerto = (erro: unknown): boolean => erro instanceof ErroColeta && erro.tipo === 'http' && !paginaRemovida(erro);

/** O site recusou a consulta (403) ou avisou que o limite de requisições foi atingido (429). */
const recusaDoSite = (erro: unknown): boolean =>
  erro instanceof ErroColeta && (erro.tipo === 'bloqueio' || erro.tipo === 'limite');

export function criarMotor(dependencias: DependenciasDoMotor) {
  const { repositorio: repo, dicionario, adaptadores } = dependencias;
  const agora = dependencias.agora ?? (() => new Date());
  const avisar = (...assuntos: AssuntoDeMudanca[]) => assuntos.forEach((assunto) => dependencias.aoMudar?.(assunto));
  const plataformasConhecidas = adaptadores.map((adaptador) => adaptador.plataforma);

  let emAndamento = false;
  let etapa: string | null = null;
  /**
   * Páginas de vaga que estão sendo pedidas agora, pela busca ou porque a pessoa abriu a vaga
   * (ver `chaveDoDetalhe`). Quem chega depois não pede a mesma página de novo.
   */
  const detalhesEmCurso = new Set<string>();
  /** Momento da última tentativa de baixar, fora de uma busca, a descrição de cada vaga. */
  const detalhesTentados = new Map<number, number>();
  /** Durante uma busca, reúne todos os alertas criados, venham de onde vierem. */
  let alertasDaBusca: Alerta[] | null = null;

  // --- Documentos ----------------------------------------------------------

  function obterConfiguracoes(): Configuracoes {
    return { ...CONFIGURACOES_PADRAO, ...(repo.lerDocumento<Partial<Configuracoes>>('configuracoes') ?? {}) };
  }

  const perfilGuardado = () => repo.lerDocumento<Partial<PerfilGuardado>>('perfil');

  function obterPerfil(): PerfilBusca {
    const guardado = perfilGuardado() ?? {};
    return {
      cargos: guardado.cargos ?? [],
      obrigatorias: guardado.obrigatorias ?? [],
      excluir: guardado.excluir ?? [],
      modalidades: guardado.modalidades ?? [],
      // Quem ainda não tem perfil começa com todas ligadas.
      plataformas: guardado.plataformas ?? [...plataformasConhecidas],
    };
  }

  /**
   * Plataformas que o app ganhou depois de o perfil ser salvo e sobre as quais a pessoa ainda não
   * decidiu. Elas ficam desligadas: ligar é passar a mandar os cargos dela para mais um site, e
   * isso não acontece sem ela saber. Sem perfil salvo não há novidade a anunciar.
   */
  function fontesNovas(): PlataformaDeBusca[] {
    const guardado = perfilGuardado();
    if (!guardado) return [];
    const conhecidas = guardado.fontesConhecidas ?? FONTES_DOS_PRIMEIROS_PERFIS;
    const ligadas = obterPerfil().plataformas;
    return plataformasConhecidas.filter((plataforma) => !conhecidas.includes(plataforma) && !ligadas.includes(plataforma));
  }

  /** Grava o perfil. Só as fontes `aindaNovas` continuam esperando a decisão da pessoa. */
  function gravarPerfil(perfil: PerfilBusca, aindaNovas: PlataformaDeBusca[]): void {
    const guardado: PerfilGuardado = {
      ...perfil,
      fontesConhecidas: plataformasConhecidas.filter((plataforma) => !aindaNovas.includes(plataforma)),
    };
    repo.gravarDocumento('perfil', guardado);
  }

  /** O que as listas e contagens mostram agora: o perfil de busca e o dia de hoje. */
  const visaoAtual = (perfil: PerfilBusca = obterPerfil()): Visao => ({ perfil, hoje: diaDe(agora()) });

  const curriculoGuardado = () => repo.lerDocumento<CurriculoGuardado>('curriculo');

  function paraCurriculo(guardado: CurriculoGuardado): Curriculo {
    return {
      nomeArquivo: guardado.nomeArquivo,
      atualizadoEm: guardado.atualizadoEm,
      caracteres: guardado.texto.length,
      competencias: [...guardado.competencias].sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR')),
    };
  }

  // --- Análise das vagas -----------------------------------------------------

  /**
   * Competências do currículo: as lidas do texto, mais as que a pessoa adicionou à mão. As
   * `removidas` são as que ela tirou e que uma releitura do mesmo texto não deve devolver.
   */
  function competenciasDoCurriculo(texto: string, anteriores: CompetenciaDoCurriculo[], removidas: string[] = []): CompetenciaDoCurriculo[] {
    const manuais = anteriores.filter((c) => c.origem === 'manual');
    const idsManuais = new Set(manuais.map((c) => c.id));
    const extraidas: CompetenciaDoCurriculo[] = dicionario
      .identificar(texto)
      .filter((id) => !idsManuais.has(id) && !removidas.includes(id))
      .map((id) => ({ id, rotulo: dicionario.porId(id)?.rotulo ?? id, origem: 'extraida' }));
    return [...extraidas, ...manuais];
  }

  /**
   * Identifica as competências e recalcula o match das vagas informadas (ou de todas).
   * Roda sempre que muda algo que influencia a nota: currículo, perfil ou texto da vaga.
   * Com `reaproveitar`, usa as competências já identificadas em cada vaga e só refaz a nota:
   * serve quando o texto das vagas e a lista do que se procura nele não mudaram.
   */
  function analisar(ids?: number[], reaproveitar = false): void {
    const curriculo = curriculoGuardado();
    const perfil = obterPerfil();
    const mapaDoCurriculo = curriculo ? new Map(curriculo.competencias.map((c) => [c.id, c.rotulo])) : null;
    const extras: CompetenciaExtra[] = (curriculo?.competencias ?? [])
      .filter((c) => c.id.startsWith(PREFIXO_DE_COMPETENCIA_MANUAL))
      .map((c) => ({ id: c.id, rotulo: c.rotulo }));

    const vagas = repo.vagasParaAnalise(ids);
    repo.emTransacao(() => {
      for (const vaga of vagas) {
        const texto = vaga.descricao ?? vaga.resumo;
        // Benefícios e apresentação da empresa ficam de fora: não são requisitos da vaga.
        const competencias =
          reaproveitar && vaga.competencias
            ? vaga.competencias
            : dicionario.identificar(`${vaga.titulo}\n${textoParaCompetencias(texto)}`, extras);
        const analise = mapaDoCurriculo
          ? calcularMatch(
              { titulo: vaga.titulo, texto, competencias, parcial: vaga.descricao === null },
              { competencias: mapaDoCurriculo },
              perfil,
              dicionario,
            )
          : null;
        repo.gravarAnalise(vaga.id, competencias, analise);
      }
    });
  }

  /** Cria os alertas que estiverem faltando e devolve os recém-criados. */
  function gerarAlertas(): Alerta[] {
    if (!curriculoGuardado()) return [];
    const { limiteAlerta } = obterConfiguracoes();
    const momento = agora().toISOString();
    const criados = new Set<number>();
    for (const candidata of repo.vagasParaAlertar(visaoAtual(), limiteAlerta)) {
      if (repo.criarAlerta(candidata.id, candidata.score, momento)) criados.add(candidata.id);
    }
    if (criados.size === 0) return [];
    const novos = repo.listarAlertas(visaoAtual(), LIMITE_DE_ALERTAS_RECENTES).filter((alerta) => criados.has(alerta.vaga.id));
    alertasDaBusca?.push(...novos);
    return ordenarAlertas(novos);
  }

  /** Do maior match para o menor: quem recebe a lista destaca o primeiro como "a melhor". */
  const ordenarAlertas = (alertas: Alerta[]) => [...alertas].sort((a, b) => b.score - a.score || a.id - b.id);

  // --- Busca -----------------------------------------------------------------

  function adaptadoresAtivos(perfil: PerfilBusca): Adaptador[] {
    const momento = agora().toISOString();
    const suspensos = new Set(
      repo.conectores().filter((c) => c.situacao === 'suspenso' && c.suspensoAte !== null && c.suspensoAte > momento).map((c) => c.plataforma),
    );
    return adaptadores.filter((a) => perfil.plataformas.includes(a.plataforma) && !suspensos.has(a.plataforma));
  }

  function registrarFalha(plataforma: PlataformaDeBusca, erro: unknown): void {
    const { situacao, mensagem } = explicarFalha(plataforma, erro);
    const suspensoAte = situacao === 'suspenso' ? new Date(agora().getTime() + SUSPENSAO_MS).toISOString() : null;
    repo.definirConector(plataforma, situacao, mensagem, suspensoAte);
  }

  function definirEtapa(nova: string | null): void {
    etapa = nova;
    avisar('busca');
  }

  /** O cargo como ele é identificado no registro das consultas. */
  const chaveDoCargo = (cargo: string) => normalizar(cargo) || cargo;

  /** O cargo já foi consultado nesta plataforma há menos tempo do que ela pede entre consultas. */
  function consultadoHaPouco(plataforma: PlataformaDeBusca, cargo: string): boolean {
    const espera = ESPERA_ENTRE_CONSULTAS_DO_CARGO_MS[plataforma];
    if (espera === undefined) return false;
    const ultima = repo.lerDocumento<ConsultasPorCargo>('consultasPorCargo')?.[plataforma]?.[chaveDoCargo(cargo)];
    if (ultima === undefined) return false;
    const passou = agora().getTime() - new Date(ultima).getTime();
    // Uma data adiante do relógio (a hora do computador foi corrigida) não serve de referência.
    return passou >= 0 && passou < espera;
  }

  function anotarConsulta(plataforma: PlataformaDeBusca, cargo: string): void {
    const espera = ESPERA_ENTRE_CONSULTAS_DO_CARGO_MS[plataforma];
    if (espera === undefined) return;
    const consultas = repo.lerDocumento<ConsultasPorCargo>('consultasPorCargo') ?? {};
    // As anotações vencidas saem: sem isto, os cargos que a pessoa deixou de procurar se acumulariam.
    const limite = agora().getTime() - espera;
    const vigentes = Object.entries(consultas[plataforma] ?? {}).filter(([, momento]) => new Date(momento).getTime() > limite);
    repo.gravarDocumento('consultasPorCargo', {
      ...consultas,
      [plataforma]: { ...Object.fromEntries(vigentes), [chaveDoCargo(cargo)]: agora().toISOString() },
    });
  }

  /** Identifica, em `detalhesEmCurso`, a página de uma vaga em uma plataforma. */
  const chaveDoDetalhe = (id: number, plataforma: Plataforma) => `${plataforma}:${id}`;

  /** Quantas páginas de vaga da plataforma vieram fora do formato, uma depois da outra, até agora. */
  function paginasForaDoFormato(plataforma: PlataformaDeBusca): number {
    return repo.lerDocumento<Partial<Record<PlataformaDeBusca, number>>>('foraDoFormato')?.[plataforma] ?? 0;
  }

  function guardarPaginasForaDoFormato(plataforma: PlataformaDeBusca, quantas: number): void {
    const guardadas = repo.lerDocumento<Partial<Record<PlataformaDeBusca, number>>>('foraDoFormato') ?? {};
    if ((guardadas[plataforma] ?? 0) !== quantas) repo.gravarDocumento('foraDoFormato', { ...guardadas, [plataforma]: quantas });
  }

  /**
   * Com a contagem de páginas fora do formato no limite, o conector fica em falha até uma página
   * ser lida. A listagem que funcionou o devolve a "ok" no começo de cada busca; quando a rodada
   * de descrições termina sem nenhuma página lida, nada indica que elas voltaram a ser lidas, e
   * o conector continua em falha, em vez de voltar a "ok" sem que nada tenha mudado.
   */
  function manterFalhaDeFormato(plataforma: PlataformaDeBusca): void {
    if (paginasForaDoFormato(plataforma) >= PAGINAS_FORA_DO_FORMATO_SEGUIDAS) {
      registrarFalha(plataforma, new ErroColeta('formato', 'As últimas páginas de vaga vieram fora do formato', ''));
    }
  }

  /**
   * Baixa a descrição completa das vagas pendentes de um conector, dentro do limite por busca.
   * Uma página que falha por causa dela mesma (anúncio removido, fora do formato, erro isolado
   * do servidor) conta uma tentativa e a fila segue; depois de duas tentativas a vaga fica com
   * a análise preliminar. Falha que diz respeito ao site inteiro encerra a rodada. O erro que
   * pode ser de um ou do outro fica anotado na vaga, no máximo uma vez por dia: a página que
   * responde assim em três dias diferentes também sai da fila.
   */
  async function completarDescricoes(adaptador: Adaptador): Promise<void> {
    const { plataforma } = adaptador;
    const pendentes = repo.vagasSemDescricao(plataforma, DETALHES_POR_BUSCA[plataforma]);
    if (pendentes.length === 0) {
      manterFalhaDeFormato(plataforma);
      return;
    }

    let feitas = 0;
    /** Alguma página respondeu nesta rodada (lida, removida ou fora do formato): o site está no ar. */
    let houveResposta = false;
    /** Página que respondeu com erro incerto, enquanto não se sabe se o problema é dela ou do site. */
    let emDuvida: number | null = null;
    // O site respondeu: o problema da página em dúvida era dela mesma.
    const siteRespondeu = () => {
      houveResposta = true;
      if (emDuvida !== null) repo.registrarTentativaDeDetalhe(emDuvida);
      emDuvida = null;
    };

    for (const pendente of pendentes) {
      const chave = chaveDoDetalhe(pendente.id, plataforma);
      // A pessoa abriu esta vaga e a página dela já está sendo pedida.
      if (detalhesEmCurso.has(chave)) continue;
      detalhesEmCurso.add(chave);
      try {
        const completa = await adaptador.detalhar(pendente.vaga);
        if (!completa.descricao) throw new ErroColeta('formato', 'A página da vaga veio sem descrição', pendente.vaga.url);
        siteRespondeu();
        guardarPaginasForaDoFormato(plataforma, 0);
        repo.gravarDetalhe(pendente.id, completa);
        analisar([pendente.id]);
        if (++feitas % 5 === 0) avisar('vagas');
      } catch (erro) {
        if (paginaRemovida(erro)) {
          siteRespondeu();
          repo.registrarTentativaDeDetalhe(pendente.id);
        } else if (paginaForaDoFormato(erro)) {
          siteRespondeu();
          repo.registrarTentativaDeDetalhe(pendente.id);
          // Várias páginas seguidas sem nenhuma lida entre elas, nesta busca ou nas anteriores:
          // o site mudou. A rodada para aqui, para não pedir páginas que o app não sabe ler, e
          // enquanto a contagem estiver no limite cada busca para na primeira página que falhar.
          // Tudo volta ao normal quando uma página é lida; uma versão nova do app zera a
          // contagem e as tentativas (ver `acompanharVersao`). A página que já tinha falhado
          // em uma busca anterior não soma de novo: ela já foi contada.
          const seguidas = paginasForaDoFormato(plataforma) + (pendente.tentativas === 0 ? 1 : 0);
          guardarPaginasForaDoFormato(plataforma, seguidas);
          if (seguidas >= PAGINAS_FORA_DO_FORMATO_SEGUIDAS) {
            registrarFalha(plataforma, erro);
            return;
          }
        } else if (erroIncerto(erro)) {
          repo.registrarErroDeDetalhe(pendente.id, agora().toISOString());
          if (emDuvida !== null) {
            // Segundo erro incerto seguido: o problema é do site, e a rodada desta plataforma
            // termina. Nenhuma das duas vagas perde tentativa; fica só a anotação do dia.
            registrarFalha(plataforma, erro);
            return;
          }
          emDuvida = pendente.id;
        } else {
          // Recusa do site ou falta de rede: a rodada desta plataforma termina e nenhuma vaga
          // perde tentativa. A recusa fica anotada na vaga: se for desta página, e não do site,
          // ela voltaria ao começo da fila depois de cada pausa e suspenderia a plataforma para
          // sempre; com a anotação, sai da fila na terceira vez.
          if (recusaDoSite(erro)) repo.registrarErroDeDetalhe(pendente.id, agora().toISOString());
          registrarFalha(plataforma, erro);
          return;
        }
      } finally {
        detalhesEmCurso.delete(chave);
      }
    }
    // A fila acabou com uma página em dúvida. Se outra página respondeu nesta rodada, o site
    // estava no ar e a tentativa conta. Se o erro foi a única resposta, não dá para saber de
    // quem é o problema: vale só a anotação do dia, para uma indisponibilidade do site em
    // duas buscas não deixar a vaga sem descrição.
    if (houveResposta) siteRespondeu();
    // A fila acabou sem página fora do formato. Se alguma foi lida, a contagem já está em zero;
    // se só houve anúncio removido ou erro incerto, ela segue no limite e o conector, em falha.
    manterFalhaDeFormato(plataforma);
  }

  async function executarBusca(): Promise<void> {
    if (emAndamento) return;
    const perfil = obterPerfil();
    const cargos = perfil.cargos.slice(0, MAXIMO_DE_CARGOS);
    if (cargos.length === 0) return;

    emAndamento = true;
    alertasDaBusca = [];
    definirEtapa('Preparando a busca…');
    const inicioDaBusca = agora().toISOString();
    const execucao = repo.iniciarExecucao(inicioDaBusca);
    const idsNovos: number[] = [];
    /** Plataformas cuja listagem funcionou; só delas as descrições são pedidas em seguida. */
    const semFalha: Adaptador[] = [];
    let alertasNovos: Alerta[] = [];
    let resultado: ResultadoDaExecucao = 'sem-plataforma';

    try {
      const ativos = adaptadoresAtivos(perfil);
      let algumaRespondeu = false;
      let faltouConexao = false;
      let semResposta = false;
      /** Algum cargo ficou de fora porque a plataforma já tinha respondido a ele há pouco. */
      let algumaEmDia = false;
      const emFalha = new Set(repo.conectores().filter((c) => c.situacao === 'falha').map((c) => c.plataforma));

      // Plataformas diferentes são consultadas ao mesmo tempo; dentro de cada uma,
      // as requisições seguem em fila, com o intervalo definido no cliente HTTP.
      await Promise.all(
        ativos.map(async (adaptador) => {
          let falhou = false;
          let respondeu = false;
          for (const cargo of cargos) {
            // Não é falha: o que a plataforma tinha para este cargo já está guardado. A não ser que
            // a última consulta tenha falhado: aí falta esperar, mas não há nada em dia.
            if (consultadoHaPouco(adaptador.plataforma, cargo)) {
              if (!emFalha.has(adaptador.plataforma)) algumaEmDia = true;
              continue;
            }
            for (let pagina = 1; pagina <= PAGINAS_POR_BUSCA[adaptador.plataforma] && !falhou; pagina++) {
              definirEtapa(`Procurando vagas de “${cargo}”…`);
              try {
                const encontradas = await adaptador.buscar({ termo: cargo, pagina });
                respondeu = true;
                anotarConsulta(adaptador.plataforma, cargo);
                const momento = agora().toISOString();
                const daPagina: number[] = [];
                for (const vaga of encontradas.vagas) {
                  const registro = repo.registrarVaga(vaga, momento);
                  daPagina.push(registro.id);
                  if (registro.nova) idsNovos.push(registro.id);
                }
                // Descrição que já vem na listagem (caso da Gupy) também é página lida. Sem
                // isto, a contagem de uma plataforma cujas descrições nunca passam pela fila
                // só subiria, e umas poucas vagas sem texto a deixariam em falha de vez.
                if (encontradas.vagas.some((vaga) => vaga.descricao)) guardarPaginasForaDoFormato(adaptador.plataforma, 0);
                // Cada página é analisada assim que chega: a vaga já aparece na tela com o match.
                if (daPagina.length > 0) {
                  analisar(daPagina);
                  avisar('vagas');
                }
                if (!encontradas.temMais) break;
              } catch (erro) {
                registrarFalha(adaptador.plataforma, erro);
                falhou = true;
                // Sem rede, ou com o servidor em falha, a consulta não foi atendida, e a agenda a
                // repete em alguns minutos. Qualquer outra falha é uma resposta do site, e vale o
                // mesmo tempo de espera.
                if (erro instanceof ErroColeta && erro.tipo === 'rede') faltouConexao = true;
                else if (erroDoServidor(erro)) semResposta = true;
                else anotarConsulta(adaptador.plataforma, cargo);
              }
            }
            if (falhou) break;
          }
          // Sem nenhuma consulta feita (todos os cargos em dia), a situação da plataforma continua
          // a da última vez em que ela respondeu.
          if (respondeu && !falhou) {
            repo.definirConector(adaptador.plataforma, 'ok', null, null);
            semFalha.push(adaptador);
          }
          if (respondeu) algumaRespondeu = true;
        }),
      );
      // Sem nenhuma resposta, o registro diz por quê e a tela avisa. Se foi falta de internet
      // ou erro passageiro do servidor, a busca não conta como feita e a agenda tenta de novo
      // em alguns minutos; nos outros casos (recusa, formato, tudo em pausa) vale o horário normal.
      // Uma plataforma em dia, que não precisava ser consultada, conta como busca feita.
      if (algumaRespondeu) resultado = 'ok';
      else if (faltouConexao) resultado = 'sem-conexao';
      else if (semResposta) resultado = 'sem-resposta';
      else resultado = algumaEmDia ? 'ok' : 'sem-plataforma';

      // Anúncio novo que chegou antes de o antigo reaparecer nesta mesma busca: é a mesma vaga,
      // e não uma reabertura. O resultado deixa de depender de qual plataforma responde primeiro.
      const desfeitas = repo.desfazerReaberturas(inicioDaBusca);
      if (desfeitas.length > 0) {
        const removidas = new Set(desfeitas.map((desfeita) => desfeita.removida));
        for (let posicao = idsNovos.length - 1; posicao >= 0; posicao--) {
          if (removidas.has(idsNovos[posicao])) idsNovos.splice(posicao, 1);
        }
        // Um alerta criado no meio da busca para o registro que deixou de existir sai junto.
        alertasDaBusca = alertasDaBusca.filter((alerta) => !removidas.has(alerta.vaga.id));
        analisar(desfeitas.map((desfeita) => desfeita.mantida));
        avisar('vagas');
      }

      definirEtapa('Lendo as descrições das vagas…');
      await Promise.all(semFalha.map((adaptador) => completarDescricoes(adaptador)));

      gerarAlertas();
      // Entram também os alertas criados no meio da busca por outros caminhos (por exemplo,
      // quando a pessoa mexe no currículo enquanto a busca roda).
      alertasNovos = ordenarAlertas(alertasDaBusca);
    } finally {
      alertasDaBusca = null;
      // Só contam como novas as vagas que a lista mostra: as de fora do perfil ficam guardadas,
      // mas a pessoa não as vê.
      const vagasNovas = repo.contarVisiveis(idsNovos, visaoAtual());
      repo.concluirExecucao(execucao, agora().toISOString(), vagasNovas, alertasNovos.length, resultado);
      emAndamento = false;
      etapa = null;
      avisar('vagas', 'alertas', 'busca');
    }

    const configuracoes = obterConfiguracoes();
    if (alertasNovos.length > 0 && configuracoes.notificacoes && !emHorarioDeSilencio(configuracoes, agora())) {
      dependencias.aoAlertar?.(alertasNovos);
    }
  }

  function dataDaProximaBusca(): Date | null {
    const perfil = obterPerfil();
    if (perfil.cargos.length === 0) return null;
    // A referência é a última busca que não parou por falta de internet nem por erro passageiro dos sites.
    const referencia = repo.ultimaExecucao(true);
    const normal = proximaBusca(obterConfiguracoes(), referencia ? new Date(referencia.fim) : null, agora());
    if (normal === null) return null;
    /** A última busca terminada, qualquer que tenha sido o resultado. */
    const ultima = repo.ultimaExecucao();

    // Fim das pausas de 24 horas das plataformas ligadas, da que acaba primeiro para a última.
    const ligadas = perfil.plataformas.filter((plataforma) => plataformasConhecidas.includes(plataforma));
    const pausas = repo
      .conectores()
      .filter((c) => ligadas.includes(c.plataforma) && c.situacao === 'suspenso' && c.suspensoAte !== null)
      .map((c) => c.suspensoAte as string)
      .sort();
    if (pausas.length > 0) {
      // Uma pausa venceu depois do começo da última busca, que por isso não consultou a
      // plataforma: a busca é retomada na hora em que a pausa acabou, em vez de esperar o
      // próximo horário (na busca diária, a pausa costuma vencer segundos depois do horário, e
      // a plataforma ficaria mais um dia de fora). A comparação é com o começo da busca, e não
      // com o fim: a busca do horário começa antes de a pausa vencer e pode terminar depois.
      // A pausa que venceu antes disso é antiga (a plataforma estava desligada e foi religada)
      // e não antecipa nada: a plataforma entra na busca do próximo horário.
      const momento = agora().toISOString();
      const vencida = pausas.find((fim) => fim <= momento && (!ultima || fim > ultima.inicio));
      if (vencida) {
        const retomada = new Date(vencida);
        return retomada < normal ? retomada : normal;
      }
      // Todas as plataformas ligadas em pausa: a busca rodaria sem consultar nada e ainda
      // valeria como a do horário. Ela espera a primeira pausa acabar.
      if (pausas.length === ligadas.length) {
        const fimDaPausa = new Date(pausas[0]);
        if (fimDaPausa > normal) return fimDaPausa;
      }
    }

    // Uma busca que não saiu do lugar por falta de internet, ou porque os sites responderam com
    // erro passageiro, é repetida em alguns minutos, em vez de esperar o intervalo inteiro (que
    // na busca diária seria o dia seguinte).
    if (ultima?.resultado === 'sem-resposta' && repo.execucoesSeguidasCom('sem-resposta') >= TENTATIVAS_SEM_RESPOSTA_SEGUIDAS) {
      // Os sites continuam fora do ar depois de várias tentativas: a próxima fica para o
      // intervalo normal, contado a partir da última tentativa.
      return proximaBusca(obterConfiguracoes(), new Date(ultima.fim), agora());
    }
    const espera =
      ultima?.resultado === 'sem-conexao' ? ESPERA_SEM_CONEXAO_MS : ultima?.resultado === 'sem-resposta' ? ESPERA_SEM_RESPOSTA_MS : null;
    if (ultima && espera !== null) {
      const novaTentativa = new Date(new Date(ultima.fim).getTime() + espera);
      return novaTentativa > normal ? novaTentativa : normal;
    }
    return normal;
  }

  /** Chamado periodicamente pelo processo principal: inicia a busca quando chega a hora. */
  async function verificarAgenda(): Promise<void> {
    if (emAndamento || !obterConfiguracoes().primeiroUsoConcluido) return;
    const proxima = dataDaProximaBusca();
    if (proxima && proxima <= agora()) await executarBusca();
  }

  // --- Operações chamadas pela interface -------------------------------------

  /**
   * Refaz a nota de todas as vagas depois de uma mudança no currículo ou no perfil. As
   * competências de cada vaga só são identificadas de novo quando muda o que se procura no
   * texto delas, isto é, quando entra ou sai uma competência que não está no dicionário.
   */
  function recalcularTudo(reidentificar = false): void {
    analisar(undefined, !reidentificar);
    gerarAlertas();
    avisar('vagas', 'alertas');
  }

  const foraDoDicionario = (id: string) => id.startsWith(PREFIXO_DE_COMPETENCIA_MANUAL);

  /**
   * Baixa em segundo plano a descrição de uma vaga aberta pelo usuário antes de a busca chegar nela.
   * Segue as mesmas regras da busca: só consulta plataformas ligadas e não suspensas, e uma
   * recusa do site suspende o conector. Cada vaga é tentada no máximo uma vez a cada meia hora.
   */
  function completarEmSegundoPlano(id: number): void {
    const momento = agora().getTime();
    if (momento - (detalhesTentados.get(id) ?? -Infinity) < ESPERA_ENTRE_TENTATIVAS_DE_DETALHE_MS) return;
    const ativos = adaptadoresAtivos(obterPerfil());
    // Fica de fora a página que já está sendo pedida, pela busca ou por uma abertura anterior da
    // vaga, e a plataforma que manda o texto na listagem: ela não tem página a pedir.
    const comPagina = ativos.filter((a) => DETALHES_POR_BUSCA[a.plataforma] > 0).map((a): Plataforma => a.plataforma);
    const pendentes = repo
      .vagaParaDetalhar(id)
      .filter((p) => comPagina.includes(p.vaga.plataforma) && !detalhesEmCurso.has(chaveDoDetalhe(id, p.vaga.plataforma)));
    if (pendentes.length === 0) return;
    const chaves = pendentes.map((p) => chaveDoDetalhe(id, p.vaga.plataforma));
    chaves.forEach((chave) => detalhesEmCurso.add(chave));
    detalhesTentados.set(id, momento);
    void (async () => {
      let paginaComDefeito = false;
      try {
        for (const pendente of pendentes) {
          // A situação é conferida de novo a cada origem: a anterior pode ter suspendido o conector.
          const adaptador = adaptadoresAtivos(obterPerfil()).find((a) => a.plataforma === pendente.vaga.plataforma);
          if (!adaptador) continue;
          try {
            const completa = await adaptador.detalhar(pendente.vaga);
            if (!completa.descricao) throw new ErroColeta('formato', 'A página da vaga veio sem descrição', pendente.vaga.url);
            guardarPaginasForaDoFormato(adaptador.plataforma, 0);
            repo.gravarDetalhe(id, completa);
            analisar([id]);
            gerarAlertas();
            avisar('vagas', 'alertas');
            return;
          } catch (erro) {
            // Sem a descrição a vaga continua com a análise preliminar; a próxima busca tenta de novo.
            // A recusa do site fica registrada, porque ela suspende as consultas por 24 horas, e
            // fica anotada na vaga, como na busca: se for só desta página, a vaga sai da fila
            // na terceira vez, em vez de suspender a plataforma a cada tentativa.
            if (recusaDoSite(erro)) {
              repo.registrarErroDeDetalhe(id, agora().toISOString());
              registrarFalha(adaptador.plataforma, erro);
              avisar('busca');
            } else if (paginaRemovida(erro) || paginaForaDoFormato(erro)) {
              paginaComDefeito = true;
            }
          }
        }
        // Nenhuma origem serviu e ao menos uma página estava fora do ar ou fora do formato.
        if (paginaComDefeito) repo.registrarTentativaDeDetalhe(id);
      } finally {
        chaves.forEach((chave) => detalhesEmCurso.delete(chave));
      }
    })();
  }

  /** Depois de abrir a página da vaga no navegador: ela passa a vista, e o alerta dela, a lido. */
  function registrarAbertura(vaga: VagaRegistro, abriu: boolean): boolean {
    if (abriu) {
      if (vaga.status === 'nova') repo.definirStatus(vaga.id, 'visualizada');
      repo.marcarAlertasDaVagaComoLidos(vaga.id);
      avisar('vagas', 'alertas');
    }
    return abriu;
  }

  const api = {
    async resumoGeral(): Promise<ResumoGeral> {
      const perfil = obterPerfil();
      const visao = visaoAtual(perfil);
      const temCurriculo = curriculoGuardado() !== null;
      const contagem = repo.contar(visao, obterConfiguracoes().limiteAlerta);
      const recomendadas = repo.listarVagas(
        { status: ['nova', 'visualizada', 'salva'], ordenarPor: temCurriculo ? 'match' : 'data', limite: 6 },
        visao,
      );
      return {
        totalVagas: contagem.total,
        vagasNovas: contagem.novas,
        matchAlto: contagem.matchAlto,
        alertasNaoLidos: repo.contarAlertasNaoLidos(visao),
        candidaturas: contagem.candidaturas,
        temCurriculo,
        temPerfil: perfil.cargos.length > 0,
        recomendadas,
        fontesNovas: fontesNovas(),
      };
    },

    async listarVagas(filtro?: FiltroDeVagas): Promise<VagaListada[]> {
      const recebido = filtro && typeof filtro === 'object' ? filtro : {};
      return repo.listarVagas(
        {
          texto: typeof recebido.texto === 'string' ? recebido.texto.slice(0, 100) : undefined,
          status: Array.isArray(recebido.status) ? recebido.status.filter((s) => STATUS_VALIDOS.includes(s)) : undefined,
          modalidades: Array.isArray(recebido.modalidades) ? recebido.modalidades.filter((m) => MODALIDADES_VALIDAS.includes(m)) : undefined,
          plataformas: Array.isArray(recebido.plataformas) ? recebido.plataformas.filter((p) => p === 'manual' || plataformasConhecidas.includes(p)) : undefined,
          scoreMinimo: Number.isFinite(recebido.scoreMinimo) ? recebido.scoreMinimo : undefined,
          ordenarPor: recebido.ordenarPor === 'data' ? 'data' : 'match',
          limite: Number.isFinite(recebido.limite) ? recebido.limite : undefined,
        },
        visaoAtual(),
      );
    },

    async obterVaga(id: number): Promise<VagaRegistro | null> {
      if (!Number.isInteger(id)) return null;
      const vaga = repo.obterVaga(id);
      if (vaga && vaga.descricao === null) completarEmSegundoPlano(id);
      return vaga;
    },

    async definirStatusDaVaga(id: number, status: StatusVaga): Promise<void> {
      if (!Number.isInteger(id) || !STATUS_VALIDOS.includes(status)) throw new Error('Pedido inválido');
      repo.definirStatus(id, status);
      repo.marcarAlertasDaVagaComoLidos(id);
      avisar('vagas', 'alertas');
    },

    async abrirVaga(id: number, plataforma?: Plataforma): Promise<boolean> {
      const vaga = Number.isInteger(id) ? repo.obterVaga(id) : null;
      if (!vaga) return false;
      const comLink = vaga.origens.filter((o) => o.url !== null);
      // Com mais de um anúncio da mesma plataforma, vale o mais recente: é o que deve estar aberto.
      // Sem plataforma pedida, a página de uma plataforma vem antes do link que a pessoa colou.
      const origem =
        comLink.filter((o) => o.plataforma === plataforma).at(-1) ?? comLink.find((o) => o.plataforma !== 'manual') ?? comLink.at(-1);
      if (!origem?.url) return false;
      // O link colado de um site desconhecido só abre por `abrirLinkDaVagaColada`, com confirmação.
      if (origem.plataforma === 'manual' && !linkPermitido(origem.url)) return false;
      return registrarAbertura(vaga, await dependencias.abrirExterno(origem.url));
    },

    /**
     * Abre o link de uma vaga colada que aponta para um site desconhecido, depois de a pessoa ver o
     * endereço inteiro e confirmar. Recebe só o número da vaga: o endereço é o que está gravado
     * nela, nunca um que venha da interface.
     */
    async abrirLinkDaVagaColada(id: number): Promise<boolean> {
      const vaga = Number.isInteger(id) ? repo.obterVaga(id) : null;
      const link = vaga ? linkDaVagaColada(vaga) : null;
      if (!vaga || link === null || lerLinkColado(link) !== link) return false;
      return registrarAbertura(vaga, (await dependencias.abrirLinkConfirmado?.(link)) ?? false);
    },

    /**
     * Guarda e analisa uma vaga cujo texto a pessoa colou. Ela entra como salva e não gera alerta.
     * O texto já conhecido, ou a vaga que uma busca já trouxe (o mesmo link, o mesmo texto, ou a
     * mesma empresa, título e cidade), leva à vaga que existe, sem mudar a situação dela. Colar de
     * novo uma vaga que só veio da pessoa corrige os dados dela. O app não acessa o link.
     */
    async analisarVagaColada(dados: VagaColada): Promise<ResultadoDaVagaColada> {
      const recebido: Partial<Record<keyof VagaColada, unknown>> = dados && typeof dados === 'object' ? dados : {};
      const { texto, titulo, empresa = '', local = '', url = '' } = recebido;
      if (typeof texto !== 'string' || typeof titulo !== 'string' || typeof empresa !== 'string' || typeof local !== 'string' || typeof url !== 'string') {
        throw new Error('Pedido inválido');
      }
      const problema = problemaDaVagaColada({ texto, titulo, url });
      if (problema) throw new Error(problema.mensagem);

      const vaga = montarVagaColada({ texto, titulo, empresa, local, url });
      // O texto podia ser quase só marcação de página, que a limpeza tira.
      const semTexto = problemaDaVagaColada({ texto: vaga.descricao?.slice(0, LIMITES_DA_VAGA_COLADA.texto) ?? '', titulo: vaga.titulo, url });
      if (semTexto) throw new Error(semTexto.mensagem);

      const resultado = repo.registrarVaga(vaga, agora().toISOString(), 'salva');
      analisar([resultado.id]);
      avisar('vagas');
      return { ...resultado, outroTexto: !mesmoAnuncio(vaga.descricao ?? '', repo.obterVaga(resultado.id)?.descricao ?? '') };
    },

    async abrirBuscaNoSite(site: SiteDeBusca, cargo: string): Promise<boolean> {
      const endereco = enderecoDaBusca(site, cargo);
      return endereco ? dependencias.abrirExterno(endereco) : false;
    },

    async listarAlertas(): Promise<Alerta[]> {
      return repo.listarAlertas(visaoAtual());
    },

    async marcarAlertaComoLido(id: number): Promise<void> {
      if (!Number.isInteger(id)) return;
      repo.marcarAlertaComoLido(id);
      avisar('alertas');
    },

    async marcarTodosOsAlertasComoLidos(): Promise<void> {
      repo.marcarTodosOsAlertasComoLidos();
      avisar('alertas');
    },

    async obterCurriculo(): Promise<Curriculo | null> {
      const guardado = curriculoGuardado();
      return guardado ? paraCurriculo(guardado) : null;
    },

    async salvarCurriculo(dados: { nomeArquivo: string; texto: string }): Promise<Curriculo> {
      if (!dados || typeof dados.texto !== 'string' || typeof dados.nomeArquivo !== 'string') throw new Error('Currículo inválido');
      const texto = dados.texto.slice(0, TAMANHO_MAXIMO_DO_CURRICULO);
      if (texto.trim() === '') throw new Error('Não foi possível ler nenhum texto neste arquivo.');

      const guardado: CurriculoGuardado = {
        nomeArquivo: dados.nomeArquivo.slice(0, 200),
        atualizadoEm: agora().toISOString(),
        texto,
        // As competências que a pessoa adicionou à mão continuam valendo no novo arquivo.
        competencias: competenciasDoCurriculo(texto, curriculoGuardado()?.competencias ?? []),
      };
      repo.gravarDocumento('curriculo', guardado);
      avisar('curriculo');
      recalcularTudo();
      return paraCurriculo(guardado);
    },

    async adicionarCompetencia(rotulo: string): Promise<Curriculo> {
      const digitado = typeof rotulo === 'string' ? rotulo.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
      if (digitado === '') throw new Error('Informe o nome da competência');
      // Uma letra solta ("R", "C") casaria com quase qualquer texto ("R$ 3.000"). Ela só é aceita
      // quando o dicionário a conhece pelo nome completo, como "Linguagem R".
      const curta = normalizar(digitado).replace(/ /g, '').length < 2;
      const conhecida = dicionario.localizar(digitado) ?? (curta ? dicionario.localizar(`linguagem ${digitado}`) : undefined);
      if (!conhecida && curta) throw new Error('Use um nome com pelo menos duas letras.');
      const nova: CompetenciaDoCurriculo = conhecida
        ? { id: conhecida.id, rotulo: conhecida.rotulo, origem: 'manual' }
        : { id: idDeCompetenciaManual(digitado), rotulo: digitado, origem: 'manual' };

      const guardado: CurriculoGuardado =
        curriculoGuardado() ?? { nomeArquivo: null, atualizadoEm: agora().toISOString(), texto: '', competencias: [] };
      if (!guardado.competencias.some((c) => c.id === nova.id)) {
        guardado.competencias.push(nova);
        guardado.removidas = guardado.removidas?.filter((removida) => removida !== nova.id);
        guardado.atualizadoEm = agora().toISOString();
        repo.gravarDocumento('curriculo', guardado);
        avisar('curriculo');
        recalcularTudo(foraDoDicionario(nova.id));
      }
      return paraCurriculo(guardado);
    },

    async removerCompetencia(id: string): Promise<Curriculo> {
      const guardado = curriculoGuardado();
      if (!guardado) throw new Error('Nenhum currículo carregado');
      const restantes = guardado.competencias.filter((c) => c.id !== id);
      if (restantes.length !== guardado.competencias.length) {
        guardado.competencias = restantes;
        // A remoção fica guardada pelo id, qualquer que seja a origem: assim vale também para
        // a competência lida do arquivo que a pessoa tirou, pôs de volta à mão e tirou de novo.
        if (!foraDoDicionario(id)) guardado.removidas = [...new Set([...(guardado.removidas ?? []), id])];
        guardado.atualizadoEm = agora().toISOString();
        repo.gravarDocumento('curriculo', guardado);
        avisar('curriculo');
        recalcularTudo(typeof id === 'string' && foraDoDicionario(id));
      }
      return paraCurriculo(guardado);
    },

    /** Desfaz uma remoção: a competência volta com a origem que tinha, sem virar "adicionada à mão". */
    async restaurarCompetencia(competencia: CompetenciaDoCurriculo): Promise<Curriculo> {
      const recebida = competencia && typeof competencia === 'object' ? competencia : null;
      const id = typeof recebida?.id === 'string' ? recebida.id : '';
      const rotulo = typeof recebida?.rotulo === 'string' ? recebida.rotulo.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
      const conhecida = dicionario.porId(id);
      // Só volta como "lida do arquivo" o que o dicionário conhece; o resto segue o caminho normal.
      if (recebida?.origem !== 'extraida' || !conhecida) return api.adicionarCompetencia(conhecida?.rotulo ?? rotulo);

      const guardado = curriculoGuardado();
      if (!guardado) return api.adicionarCompetencia(conhecida.rotulo);
      if (!guardado.competencias.some((c) => c.id === conhecida.id)) {
        guardado.competencias.push({ id: conhecida.id, rotulo: conhecida.rotulo, origem: 'extraida' });
        guardado.removidas = guardado.removidas?.filter((removida) => removida !== conhecida.id);
        guardado.atualizadoEm = agora().toISOString();
        repo.gravarDocumento('curriculo', guardado);
        avisar('curriculo');
        recalcularTudo();
      }
      return paraCurriculo(guardado);
    },

    async removerCurriculo(): Promise<void> {
      const tinhaForaDoDicionario = (curriculoGuardado()?.competencias ?? []).some((c) => foraDoDicionario(c.id));
      repo.apagarDocumento('curriculo');
      avisar('curriculo');
      recalcularTudo(tinhaForaDoDicionario);
    },

    async sugerirCompetencias(texto: string): Promise<string[]> {
      if (typeof texto !== 'string') return [];
      const jaTem = new Set((curriculoGuardado()?.competencias ?? []).map((c) => c.rotulo));
      // Pede bem mais do que mostra: as que a pessoa já tem saem da lista depois.
      return dicionario.sugerir(texto.slice(0, 60), 60).filter((rotulo) => !jaTem.has(rotulo)).slice(0, 8);
    },

    async obterPerfil(): Promise<PerfilBusca> {
      return obterPerfil();
    },

    async salvarPerfil(perfil: PerfilBusca): Promise<PerfilBusca> {
      if (!perfil || typeof perfil !== 'object') throw new Error('Perfil inválido');
      const limpo: PerfilBusca = {
        // Um cargo sem letra nem número ("---") não tem como ser buscado.
        cargos: listaDeTextos(perfil.cargos, MAXIMO_DE_CARGOS, 80, (texto) => /[\p{L}\p{N}]/u.test(texto)),
        obrigatorias: listaDeTextos(perfil.obrigatorias, 10, 60),
        excluir: listaDeTextos(perfil.excluir, 20, 60),
        modalidades: MODALIDADES_VALIDAS.filter((m) => Array.isArray(perfil.modalidades) && perfil.modalidades.includes(m)),
        plataformas: plataformasConhecidas.filter((p) => Array.isArray(perfil.plataformas) && perfil.plataformas.includes(p)),
      };
      // Salvar os cargos não é decidir sobre as fontes novas: a que continuar desligada continua no
      // aviso do Início. A que foi ligada aqui já está decidida.
      gravarPerfil(limpo, fontesNovas().filter((plataforma) => !limpo.plataformas.includes(plataforma)));
      avisar('perfil', 'busca');
      recalcularTudo();
      return limpo;
    },

    /** Resposta ao aviso de fontes novas: liga todas ou as deixa desligadas. Ele não volta a aparecer. */
    async decidirFontesNovas(ligar: boolean): Promise<PerfilBusca> {
      if (typeof ligar !== 'boolean') throw new Error('Pedido inválido');
      const novas = fontesNovas();
      const perfil = obterPerfil();
      if (novas.length === 0) return perfil;
      const decidido: PerfilBusca = ligar
        ? { ...perfil, plataformas: plataformasConhecidas.filter((p) => perfil.plataformas.includes(p) || novas.includes(p)) }
        : perfil;
      gravarPerfil(decidido, []);
      avisar('perfil', 'busca');
      return decidido;
    },

    async analiseDeGaps(): Promise<AnaliseDeGaps> {
      const curriculo = curriculoGuardado();
      const mapa = curriculo ? new Map(curriculo.competencias.map((c) => [c.id, c.rotulo])) : null;
      const perfil = obterPerfil();
      const todas = repo.vagasParaGaps(visaoAtual(perfil));

      // As plataformas devolvem também vagas só vagamente ligadas ao cargo buscado, e o banco
      // guarda as de cargos que a pessoa já deixou de procurar. A análise fica com as vagas
      // cujo título traz a maior parte das palavras de um dos cargos atuais; se forem poucas,
      // aceita as que têm ao menos uma palavra em comum.
      const semelhanca = (titulo: string) => Math.max(...perfil.cargos.map((cargo) => semelhancaDeCargo(titulo, cargo)));
      const analisaveis = (vagas: typeof todas) => vagas.filter((v) => v.competencias.length >= MINIMO_DE_COMPETENCIAS).length;
      let doCargo = todas;
      if (perfil.cargos.length > 0) {
        doCargo = todas.filter((vaga) => semelhanca(vaga.titulo) > 0.5);
        if (analisaveis(doCargo) < MINIMO_DE_VAGAS_PARA_GAPS) doCargo = todas.filter((vaga) => semelhanca(vaga.titulo) > 0);
      }
      return analisarGaps(doCargo, mapa, dicionario);
    },

    async abrirCursos(competencia: string, fonte: FonteDeCursos): Promise<boolean> {
      const nome = typeof competencia === 'string' ? competencia.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
      if (nome === '') return false;
      const enderecos: Record<FonteDeCursos, string> = {
        google: `https://www.google.com/search?${new URLSearchParams({ q: `curso gratuito de ${nome}` })}`,
        youtube: `https://www.youtube.com/results?${new URLSearchParams({ search_query: `curso de ${nome}` })}`,
        coursera: `https://www.coursera.org/search?${new URLSearchParams({ query: nome })}`,
        udemy: `https://www.udemy.com/courses/search/?${new URLSearchParams({ q: nome })}`,
      };
      const endereco = Object.hasOwn(enderecos, fonte) ? enderecos[fonte] : null;
      return endereco ? dependencias.abrirExterno(endereco) : false;
    },

    async estadoDaBusca(): Promise<EstadoBusca> {
      const perfil = obterPerfil();
      const guardados = new Map(repo.conectores().map((c) => [c.plataforma, c]));
      const momento = agora().toISOString();
      const novas = fontesNovas();
      const conectores: EstadoConector[] = plataformasConhecidas.map((plataforma) => {
        if (!perfil.plataformas.includes(plataforma)) {
          const mensagem = novas.includes(plataforma) ? 'Fonte nova, ainda desligada.' : 'Desativada em Vagas em Vista.';
          return { plataforma, situacao: 'desativado', mensagem };
        }
        const guardado = guardados.get(plataforma);
        // Uma suspensão vencida deixa de valer mesmo antes da próxima busca.
        if (!guardado || (guardado.situacao === 'suspenso' && (guardado.suspensoAte ?? '') <= momento)) {
          return { plataforma, situacao: 'ok', mensagem: null };
        }
        if (guardado.situacao === 'suspenso' && guardado.suspensoAte) {
          // A mensagem acompanha o relógio: "em 24 horas" deixaria de ser verdade horas depois.
          const horas = Math.max(1, Math.ceil((new Date(guardado.suspensoAte).getTime() - agora().getTime()) / 3_600_000));
          const prazo = horas === 1 ? 'cerca de 1 hora' : `cerca de ${horas} horas`;
          return { plataforma, situacao: 'suspenso', mensagem: `${NOMES[plataforma].sujeito} recusou as consultas. O app volta a tentar em ${prazo}.` };
        }
        return { plataforma, situacao: guardado.situacao, mensagem: guardado.mensagem };
      });
      return {
        emAndamento,
        etapa,
        ultima: repo.ultimaExecucao(),
        proximaEm: emAndamento ? null : (dataDaProximaBusca()?.toISOString() ?? null),
        conectores,
      };
    },

    async buscarAgora(): Promise<void> {
      if (emAndamento) return;
      void executarBusca().catch((erro) => console.error('Falha na busca:', erro));
    },

    async obterConfiguracoes(): Promise<Configuracoes> {
      return obterConfiguracoes();
    },

    async salvarConfiguracoes(mudancas: Partial<Configuracoes>): Promise<Configuracoes> {
      const atual = obterConfiguracoes();
      const m = mudancas && typeof mudancas === 'object' ? mudancas : {};
      const hora = (valor: unknown, anterior: string | null): string | null =>
        valor === null ? null : typeof valor === 'string' && interpretarHora(valor) ? valor : anterior;

      const nova: Configuracoes = {
        frequencia: FREQUENCIAS_VALIDAS.includes(m.frequencia as Configuracoes['frequencia']) ? (m.frequencia as Configuracoes['frequencia']) : atual.frequencia,
        horaDiaria: hora(m.horaDiaria, atual.horaDiaria) ?? atual.horaDiaria,
        limiteAlerta: typeof m.limiteAlerta === 'number' && Number.isFinite(m.limiteAlerta)
          ? Math.min(100, Math.max(50, Math.round(m.limiteAlerta)))
          : atual.limiteAlerta,
        notificacoes: typeof m.notificacoes === 'boolean' ? m.notificacoes : atual.notificacoes,
        silencioInicio: 'silencioInicio' in m ? hora(m.silencioInicio, atual.silencioInicio) : atual.silencioInicio,
        silencioFim: 'silencioFim' in m ? hora(m.silencioFim, atual.silencioFim) : atual.silencioFim,
        iniciarComWindows: typeof m.iniciarComWindows === 'boolean' ? m.iniciarComWindows : atual.iniciarComWindows,
        primeiroUsoConcluido: typeof m.primeiroUsoConcluido === 'boolean' ? m.primeiroUsoConcluido : atual.primeiroUsoConcluido,
        avisoDaBandejaMostrado:
          typeof m.avisoDaBandejaMostrado === 'boolean' ? m.avisoDaBandejaMostrado : atual.avisoDaBandejaMostrado,
        atualizarSozinho: typeof m.atualizarSozinho === 'boolean' ? m.atualizarSozinho : atual.atualizarSozinho,
      };
      repo.gravarDocumento('configuracoes', nova);
      dependencias.aoMudarConfiguracoes?.(nova);
      avisar('configuracoes', 'busca');
      // Um limite de alerta menor pode fazer vagas já guardadas merecerem alerta.
      if (nova.limiteAlerta !== atual.limiteAlerta && gerarAlertas().length > 0) avisar('alertas');
      return nova;
    },

    /** Encerra o app. Fechar a janela só o esconde, para as buscas automáticas continuarem. */
    async encerrarApp(): Promise<void> {
      dependencias.encerrar?.();
    },

    async reiniciarApp(): Promise<void> {
      dependencias.reiniciar?.();
    },
  };

  // --- Ao iniciar --------------------------------------------------------------

  /**
   * Uma versão nova do app pode trazer conectores corrigidos, um dicionário de competências
   * diferente e regras novas para ler os textos (que não aparecem na marca do dicionário). No
   * primeiro início depois da troca, as vagas cuja página tinha falhado voltam a ser tentadas,
   * e o currículo e as vagas são relidos. Sem isso, as vagas antigas ficariam com uma análise
   * que as novas, iguais a elas, não têm.
   */
  function acompanharVersao(): void {
    const guardado = repo.lerDocumento<{ app?: string; dicionario?: string }>('versao') ?? {};
    const app = dependencias.versaoDoApp ?? guardado.app;
    const mudouOApp = app !== guardado.app;
    const mudouODicionario = dicionario.marca !== guardado.dicionario;
    if (!mudouOApp && !mudouODicionario) return;

    if (mudouOApp) {
      repo.zerarTentativasDeDetalhe();
      // O conector pode ter sido corrigido: a contagem de páginas fora do formato recomeça.
      repo.apagarDocumento('foraDoFormato');
    }
    const curriculo = curriculoGuardado();
    if (curriculo) {
      // O que a pessoa adicionou à mão é mantido, agora ligado ao dicionário novo: passa a
      // usar a competência do dicionário quando ela existe, e o nome digitado quando não.
      const manuais = new Map<string, CompetenciaDoCurriculo>();
      for (const c of curriculo.competencias.filter((c) => c.origem === 'manual')) {
        const conhecida = (foraDoDicionario(c.id) ? undefined : dicionario.porId(c.id)) ?? dicionario.localizar(c.rotulo);
        const atual: CompetenciaDoCurriculo = conhecida
          ? { id: conhecida.id, rotulo: conhecida.rotulo, origem: 'manual' }
          : { id: idDeCompetenciaManual(c.rotulo), rotulo: c.rotulo, origem: 'manual' };
        manuais.set(atual.id, atual);
      }
      // O que ela removeu continua removido (`removidas` segue no documento).
      const competencias = competenciasDoCurriculo(curriculo.texto, [...manuais.values()], curriculo.removidas);
      repo.gravarDocumento('curriculo', { ...curriculo, competencias });
    }
    analisar();
    gerarAlertas();
    repo.gravarDocumento('versao', { app, dicionario: dicionario.marca });
  }

  acompanharVersao();

  return { ...api, executarBusca, verificarAgenda };
}

export type Motor = ReturnType<typeof criarMotor>;
