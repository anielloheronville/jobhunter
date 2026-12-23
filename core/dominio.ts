// Tipos de dados compartilhados entre o motor local (processo principal) e a interface.

import type { Modalidade, Plataforma, PlataformaDeBusca } from './adapters/tipos.ts';

export type { Modalidade, Plataforma, PlataformaDeBusca };

// ---------------------------------------------------------------------------
// Vagas
// ---------------------------------------------------------------------------

export type StatusVaga = 'nova' | 'visualizada' | 'salva' | 'candidatado' | 'ignorada';

export interface OrigemDaVaga {
  plataforma: Plataforma;
  /** Página original da vaga. `null` só na vaga colada pela pessoa sem informar o link. */
  url: string | null;
}

/**
 * Comparação entre uma vaga e o currículo do usuário.
 * É a base do percentual de match e da análise de gaps de cada vaga.
 */
export interface AnaliseMatch {
  /** Percentual de 0 a 100. `null` quando a vaga não traz informação suficiente para uma nota honesta. */
  score: number | null;
  /** Competências pedidas pela vaga que estão no currículo (nomes prontos para exibir). */
  competenciasAtendidas: string[];
  /** Competências pedidas pela vaga que não estão no currículo: os gaps. */
  competenciasFaltantes: string[];
  /** Palavras obrigatórias do perfil de busca presentes na vaga. */
  obrigatoriasAtendidas: string[];
  /** Palavras obrigatórias do perfil de busca ausentes na vaga. */
  obrigatoriasFaltantes: string[];
  /** Nota de 0 a 100 de cada parte do cálculo; `null` quando a parte não se aplica. */
  componentes: {
    competencias: number | null;
    cargo: number | null;
    obrigatorias: number | null;
  };
  /** `true` enquanto a análise usa só o trecho da listagem, antes de a descrição completa chegar. */
  parcial: boolean;
}

/** Vaga como aparece nas listas: sem o texto completo da descrição. */
export interface VagaListada {
  id: number;
  titulo: string;
  empresa: string;
  local: string | null;
  modalidade: Modalidade | null;
  nivel: string | null;
  /** AAAA-MM-DD */
  publicadaEm: string | null;
  /** AAAA-MM-DD */
  prazo: string | null;
  salario: string | null;
  resumo: string | null;
  status: StatusVaga;
  /** Uma vaga pode ter sido encontrada em mais de uma plataforma. */
  origens: OrigemDaVaga[];
  /** `null` quando ainda não há currículo carregado. */
  match: AnaliseMatch | null;
  /** Data e hora (ISO) em que o app encontrou a vaga pela primeira vez. */
  vistaPrimeiroEm: string;
}

/** Vaga completa, para a tela de detalhe. */
export interface VagaRegistro extends VagaListada {
  descricao: string | null;
}

export interface FiltroDeVagas {
  /** Texto livre procurado no título e na empresa. */
  texto?: string;
  /** Padrão: todos os status, menos "ignorada". */
  status?: StatusVaga[];
  modalidades?: Modalidade[];
  plataformas?: Plataforma[];
  /**
   * Só vagas com match igual ou acima deste percentual. Notas preliminares (calculadas só com
   * o resumo da listagem) não contam: costumam ser otimistas.
   */
  scoreMinimo?: number;
  /** Padrão: "match". */
  ordenarPor?: 'match' | 'data';
  /** Padrão: 200. */
  limite?: number;
}

/** O que a pessoa informa em "Analisar uma vaga": o texto que ela copiou de qualquer lugar. */
export interface VagaColada {
  texto: string;
  titulo: string;
  empresa?: string;
  /** Cidade e UF, como a pessoa escrever. */
  local?: string;
  /** Link do anúncio, só para reabrir depois: o app nunca baixa essa página. */
  url?: string;
}

export interface ResultadoDaVagaColada {
  id: number;
  /** `false` quando a vaga já estava no app (colada antes, ou encontrada por uma busca). */
  nova: boolean;
  /** `true` quando a vaga encontrada por uma busca já tinha outra descrição: é com ela que o match é feito. */
  outroTexto: boolean;
}

// ---------------------------------------------------------------------------
// Currículo
// ---------------------------------------------------------------------------

export interface CompetenciaDoCurriculo {
  id: string;
  /** Nome pronto para exibir, por exemplo "Gestão de Projetos". */
  rotulo: string;
  /** "extraida": identificada no arquivo. "manual": adicionada pelo usuário. */
  origem: 'extraida' | 'manual';
}

export interface Curriculo {
  nomeArquivo: string | null;
  /** Data e hora (ISO) da última atualização. */
  atualizadoEm: string;
  /** Tamanho do texto extraído do arquivo, em caracteres. */
  caracteres: number;
  competencias: CompetenciaDoCurriculo[];
}

// ---------------------------------------------------------------------------
// Vagas em Vista (perfil de busca)
// ---------------------------------------------------------------------------

export interface PerfilBusca {
  /** Cargos pretendidos, por exemplo ["Analista de Dados", "Cientista de Dados"]. */
  cargos: string[];
  /** Palavras que a vaga deve conter: valem pontos no match, e sem todas elas a vaga não gera alerta. */
  obrigatorias: string[];
  /** Vagas com estas palavras no título não aparecem (por exemplo "Estágio"). */
  excluir: string[];
  /** Lista vazia significa qualquer modalidade. */
  modalidades: Modalidade[];
  /** Plataformas consultadas nas buscas. */
  plataformas: PlataformaDeBusca[];
}

/**
 * Sites em que o app abre uma busca no navegador, com a conta da própria pessoa. Ele só monta o
 * endereço (core/coleta/atalhos.ts); não lê nada desses sites.
 */
export type SiteDeBusca =
  | 'linkedin'
  | 'indeed'
  | 'catho'
  | 'infojobs'
  | 'google'
  | 'trampos'
  | 'remotar'
  | 'geekhunter'
  | 'sine'
  | 'ciee';

// ---------------------------------------------------------------------------
// Alertas
// ---------------------------------------------------------------------------

export interface Alerta {
  id: number;
  /** Data e hora (ISO). */
  criadoEm: string;
  lido: boolean;
  /** Percentual de match no momento em que o alerta foi gerado. */
  score: number;
  vaga: VagaListada;
}

// ---------------------------------------------------------------------------
// Análise de gaps do cargo pretendido
// ---------------------------------------------------------------------------

export interface ItemDeGap {
  /** Nome da competência. */
  rotulo: string;
  /** Área da competência, por exemplo "tecnologia" ou "gestao". */
  area: string;
  /** Em quantas das vagas analisadas a competência aparece. */
  vagas: number;
  /** O mesmo valor, como percentual das vagas analisadas (0 a 100). */
  percentual: number;
  noCurriculo: boolean;
}

/**
 * Visão agregada: o que as vagas encontradas para os cargos pretendidos pedem,
 * comparado com o que o currículo tem.
 */
export interface AnaliseDeGaps {
  /** Vagas com descrição suficiente consideradas na análise. */
  vagasAnalisadas: number;
  /** Percentual (0 a 100) da demanda coberta pelo currículo; `null` sem dados suficientes. */
  cobertura: number | null;
  /** Média do percentual de match das vagas analisadas; `null` sem dados suficientes. */
  matchMedio: number | null;
  /** Competências mais pedidas, da mais frequente para a menos frequente. */
  competencias: ItemDeGap[];
}

/**
 * Onde procurar cursos para uma competência que falta. O app monta o endereço da
 * busca e abre no navegador; não coleta nada desses sites.
 */
export type FonteDeCursos = 'google' | 'youtube' | 'coursera' | 'udemy';

// ---------------------------------------------------------------------------
// Configurações
// ---------------------------------------------------------------------------

export type Frequencia = 'manual' | '1h' | '3h' | '6h' | 'diaria';

export interface Configuracoes {
  frequencia: Frequencia;
  /** Horário da busca diária, no formato HH:MM. Usado quando a frequência é "diaria". */
  horaDiaria: string;
  /** Percentual de match a partir do qual uma vaga nova gera alerta. */
  limiteAlerta: number;
  /** Liga ou desliga as notificações do Windows. Os alertas continuam sendo registrados. */
  notificacoes: boolean;
  /** Início e fim do horário de silêncio (HH:MM); `null` nos dois desliga o recurso. */
  silencioInicio: string | null;
  silencioFim: string | null;
  iniciarComWindows: boolean;
  /** Passa a `true` quando o assistente de primeiro uso é concluído. */
  primeiroUsoConcluido: boolean;
  /**
   * Passa a `true` depois que o app explicou, na primeira vez em que a janela foi fechada,
   * que ele continua funcionando no ícone perto do relógio.
   */
  avisoDaBandejaMostrado: boolean;
  /**
   * O app procura e baixa sozinho as versões novas publicadas no GitHub. Desligado, só faz isso
   * quando a pessoa pede.
   */
  atualizarSozinho: boolean;
}

// ---------------------------------------------------------------------------
// Atualização do app
// ---------------------------------------------------------------------------

/**
 * "indisponivel": o app não foi instalado (desenvolvimento). "sem-consulta": ainda não procurou.
 * "disponivel": há uma versão nova por baixar. "pronta": baixada e conferida, falta instalar.
 */
export type SituacaoDaAtualizacao =
  | 'indisponivel'
  | 'sem-consulta'
  | 'procurando'
  | 'em-dia'
  | 'disponivel'
  | 'baixando'
  | 'pronta'
  | 'instalando';

export interface EstadoDaAtualizacao {
  situacao: SituacaoDaAtualizacao;
  versaoAtual: string;
  /** Versão nova encontrada; `null` quando não há. */
  versaoNova: string | null;
  /** Tamanho do instalador da versão nova, em bytes; `null` quando não se sabe. */
  tamanho: number | null;
  /** De 0 a 100 durante o download; `null` no resto do tempo. */
  progresso: number | null;
  /** Data e hora (ISO) da última consulta que teve resposta. */
  consultadaEm: string | null;
  /** O que impediu a última consulta, download ou instalação, em linguagem simples. */
  erro: string | null;
}

// ---------------------------------------------------------------------------
// Senha do app
// ---------------------------------------------------------------------------

/**
 * Situação da senha local, opcional, que impede abrir o app neste computador. Não existe conta
 * nem servidor, e a senha não criptografa os arquivos de dados.
 */
export interface EstadoDoAcesso {
  temSenha: boolean;
  /** `true` enquanto o app espera a senha: só a tela de bloqueio é atendida. */
  bloqueado: boolean;
  /** Dica escolhida por quem criou a senha; `null` quando não há. */
  dica: string | null;
  /**
   * Data e hora (ISO) até quando as tentativas ficam em pausa, depois de vários erros seguidos;
   * `null` quando não há pausa.
   */
  esperaAte: string | null;
}

export interface ResultadoDoDesbloqueio {
  ok: boolean;
  /** Preenchido quando a tentativa errada abriu uma pausa (ou quando já havia uma). */
  esperaAte: string | null;
  /** Quantas tentativas erradas ainda cabem antes de uma pausa. */
  tentativasRestantes: number;
}

export interface NovaSenha {
  nova: string;
  /** Lembrete opcional, mostrado na tela de bloqueio a quem pedir. */
  dica?: string | null;
  /** Senha em uso. Obrigatória quando já existe uma. */
  atual?: string;
}

// ---------------------------------------------------------------------------
// Estado das buscas e visão geral
// ---------------------------------------------------------------------------

export interface EstadoConector {
  plataforma: PlataformaDeBusca;
  /** "suspenso": bloqueado pelo site, em pausa de 24 horas. "desativado": desligado no perfil. */
  situacao: 'ok' | 'falha' | 'suspenso' | 'desativado';
  /** Explicação em linguagem simples quando a situação não é "ok". */
  mensagem: string | null;
}

/**
 * Como uma busca terminou. "sem-conexao": nenhuma plataforma respondeu por falta de internet
 * (o app tenta de novo em alguns minutos). "sem-resposta": nenhuma respondeu por erro passageiro
 * do servidor delas (o app tenta de novo em cerca de meia hora). "sem-plataforma": nenhuma
 * plataforma pôde ser consultada por outro motivo (todas em pausa, desligadas ou com falha).
 */
export type ResultadoDaExecucao = 'ok' | 'sem-conexao' | 'sem-resposta' | 'sem-plataforma';

export interface ResumoExecucao {
  /** Data e hora (ISO). */
  inicio: string;
  fim: string;
  vagasNovas: number;
  alertasNovos: number;
  resultado: ResultadoDaExecucao;
}

export interface EstadoBusca {
  emAndamento: boolean;
  /** Descrição da etapa atual, por exemplo "Consultando a Gupy…"; `null` quando parado. */
  etapa: string | null;
  ultima: ResumoExecucao | null;
  /** Data e hora (ISO) da próxima busca automática; `null` no modo manual. */
  proximaEm: string | null;
  conectores: EstadoConector[];
}

export interface ResumoGeral {
  /** Vagas guardadas, sem contar as ignoradas. */
  totalVagas: number;
  /** Vagas ainda com status "nova". */
  vagasNovas: number;
  /**
   * Vagas novas, visualizadas ou salvas com match igual ou acima do limite de alerta, já com a
   * descrição completa analisada. É o mesmo conjunto que `listarVagas` devolve com
   * `scoreMinimo` igual ao limite e esses três status.
   */
  matchAlto: number;
  alertasNaoLidos: number;
  candidaturas: number;
  temCurriculo: boolean;
  /** `true` quando há pelo menos um cargo pretendido cadastrado. */
  temPerfil: boolean;
  /** As vagas ativas de maior match, para destaque na tela inicial. */
  recomendadas: VagaListada[];
  /**
   * Plataformas que o app passou a oferecer depois de o perfil ser salvo e sobre as quais a
   * pessoa ainda não decidiu. Ficam desligadas até ela responder (`decidirFontesNovas`).
   */
  fontesNovas: PlataformaDeBusca[];
}

export type AssuntoDeMudanca = 'vagas' | 'alertas' | 'busca' | 'curriculo' | 'perfil' | 'configuracoes' | 'atualizacao';

/** Telas do app, usadas na navegação (endereço "#/<rota>"). */
export type Rota = 'inicio' | 'alertas' | 'vagas' | 'gaps' | 'curriculo' | 'perfil' | 'configuracoes';
