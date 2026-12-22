// Textos e formatações exibidos ao usuário.

import type {
  FonteDeCursos,
  Frequencia,
  Modalidade,
  Plataforma,
  PlataformaDeBusca,
  SiteDeBusca,
  StatusVaga,
} from '../core/dominio.ts';

// Cada plataforma tem gênero próprio em português ("a Gupy", "o Vagas.com"),
// então as formas com artigo ficam escritas por extenso.
interface FormasDoNome {
  nome: string;
  /** "na Gupy", "no Vagas.com" */
  em: string;
  /** "à Gupy", "ao Vagas.com" */
  a: string;
  /** "A Gupy", "O Vagas.com" */
  sujeito: string;
  /** "a Gupy", "o Vagas.com" */
  objeto: string;
  /** O que há de próprio nela, em uma linha: aparece onde a pessoa a liga e desliga. */
  explicacao: string;
}

/** As plataformas que o app consulta sozinho. */
export const PLATAFORMAS: Record<PlataformaDeBusca, FormasDoNome> = {
  gupy: {
    nome: 'Gupy',
    em: 'na Gupy',
    a: 'à Gupy',
    sujeito: 'A Gupy',
    objeto: 'a Gupy',
    explicacao: 'Vagas das empresas que fazem a seleção pela Gupy.',
  },
  vagas: {
    nome: 'Vagas.com',
    em: 'no Vagas.com',
    a: 'ao Vagas.com',
    sujeito: 'O Vagas.com',
    objeto: 'o Vagas.com',
    explicacao: 'Site de vagas de todo o país e de várias áreas.',
  },
  solides: {
    nome: 'Sólides Vagas',
    em: 'na Sólides Vagas',
    a: 'à Sólides Vagas',
    sujeito: 'A Sólides Vagas',
    objeto: 'a Sólides Vagas',
    explicacao: 'Vagas das empresas que fazem a seleção pela Sólides, muitas delas pequenas e médias.',
  },
  empregos: {
    nome: 'Empregos.com.br',
    em: 'no Empregos.com.br',
    a: 'ao Empregos.com.br',
    sujeito: 'O Empregos.com.br',
    objeto: 'o Empregos.com.br',
    explicacao: 'Site de vagas com anúncios de empresas de todo o Brasil.',
  },
  himalayas: {
    nome: 'Himalayas',
    em: 'na Himalayas',
    a: 'à Himalayas',
    sujeito: 'A Himalayas',
    objeto: 'a Himalayas',
    explicacao: 'Só vagas remotas, abertas a quem mora no Brasil. O app consulta cada cargo no máximo a cada 6 horas.',
  },
};

/** Plataformas na ordem em que aparecem nas telas. */
export const LISTA_DE_PLATAFORMAS = Object.keys(PLATAFORMAS) as PlataformaDeBusca[];

/** De onde uma vaga pode ter vindo, para o filtro da lista: as plataformas e as vagas coladas. */
export const LISTA_DE_FONTES_DE_VAGAS: Plataforma[] = [...LISTA_DE_PLATAFORMAS, 'manual'];

/** Nome da fonte de uma vaga: o da plataforma ou, na vaga colada, quem a trouxe. */
export function nomeDaFonteDaVaga(plataforma: Plataforma): string {
  return plataforma === 'manual' ? 'Colada por você' : PLATAFORMAS[plataforma].nome;
}

interface SiteDeAtalho {
  nome: string;
  /** O que convém saber antes de abrir, em poucas palavras. */
  observacao?: string;
  /** `false` quando o site não aceita o cargo no endereço: a pessoa digita lá. */
  levaCargo: boolean;
}

/** Sites que o app não consulta: os atalhos de Vagas em Vista abrem a busca deles no navegador. */
export const SITES_DE_ATALHO: Record<SiteDeBusca, SiteDeAtalho> = {
  linkedin: { nome: 'LinkedIn', levaCargo: true },
  indeed: { nome: 'Indeed', levaCargo: true },
  catho: { nome: 'Catho', levaCargo: true },
  infojobs: { nome: 'InfoJobs', levaCargo: true },
  google: { nome: 'Google', levaCargo: true },
  trampos: { nome: 'Trampos', levaCargo: true },
  remotar: { nome: 'Remotar', observacao: 'remoto', levaCargo: true },
  geekhunter: { nome: 'GeekHunter', observacao: 'tecnologia', levaCargo: true },
  sine: { nome: 'SINE', observacao: 'conta gov.br', levaCargo: false },
  ciee: { nome: 'CIEE', observacao: 'estágio e aprendiz', levaCargo: false },
};

export const LISTA_DE_SITES_DE_ATALHO = Object.keys(SITES_DE_ATALHO) as SiteDeBusca[];

export const NOME_DA_MODALIDADE: Record<Modalidade, string> = {
  remoto: 'Remoto',
  hibrido: 'Híbrido',
  presencial: 'Presencial',
};

export const LISTA_DE_MODALIDADES = Object.keys(NOME_DA_MODALIDADE) as Modalidade[];

export const NOME_DO_STATUS: Record<StatusVaga, string> = {
  nova: 'Nova',
  visualizada: 'Visualizada',
  salva: 'Salva',
  candidatado: 'Candidatura enviada',
  ignorada: 'Ignorada',
};

export const NOME_DA_FONTE: Record<FonteDeCursos, string> = {
  google: 'Google',
  youtube: 'YouTube',
  coursera: 'Coursera',
  udemy: 'Udemy',
};

export const LISTA_DE_FONTES = Object.keys(NOME_DA_FONTE) as FonteDeCursos[];

/**
 * Quantos itens o perfil de busca aceita em cada lista. São os mesmos limites aplicados
 * pelo motor ao salvar; a interface os repete para avisar antes, em vez de a pessoa
 * descobrir depois que um item não foi guardado.
 */
export const LIMITES_DO_PERFIL = { cargos: 5, obrigatorias: 10, excluir: 20 } as const;

export interface OpcaoDeFrequencia {
  valor: Frequencia;
  titulo: string;
  descricao: string;
}

export const FREQUENCIAS: OpcaoDeFrequencia[] = [
  { valor: '1h', titulo: 'A cada hora', descricao: 'Para quem quer saber das vagas assim que elas aparecem.' },
  { valor: '3h', titulo: 'A cada 3 horas', descricao: 'Um bom equilíbrio para o dia a dia.' },
  { valor: '6h', titulo: 'A cada 6 horas', descricao: 'Algumas buscas ao longo do dia.' },
  { valor: 'diaria', titulo: 'Uma vez por dia', descricao: 'Em um horário que você escolhe.' },
  { valor: 'manual', titulo: 'Só quando eu pedir', descricao: 'O app busca apenas quando você clica em "Buscar agora".' },
];

// ---------------------------------------------------------------------------
// Números e listas
// ---------------------------------------------------------------------------

export function plural(quantidade: number, singular: string, pluralizado: string): string {
  return `${quantidade} ${quantidade === 1 ? singular : pluralizado}`;
}

/** ["a", "b", "c"] -> "a, b e c". */
export function listar(itens: string[]): string {
  if (itens.length <= 1) return itens.join('');
  return `${itens.slice(0, -1).join(', ')} e ${itens.at(-1)}`;
}

const FORMATO_DE_NUMERO = new Intl.NumberFormat('pt-BR');

/** 12345 -> "12.345". */
export function numero(valor: number): string {
  return FORMATO_DE_NUMERO.format(valor);
}

/** Minúsculas, sem acentos e sem espaços nas pontas: serve para comparar o que a pessoa digitou. */
export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

// ---------------------------------------------------------------------------
// Datas e horas
// ---------------------------------------------------------------------------

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

const FORMATO_DE_DATA = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const FORMATO_DE_HORA = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const FORMATO_DE_DIA_LONGO = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

function comoData(iso: string): Date | null {
  const data = new Date(iso);
  return Number.isNaN(data.getTime()) ? null : data;
}

/** Meia-noite (hora local) do dia de uma data. */
function inicioDoDia(data: Date): number {
  return new Date(data.getFullYear(), data.getMonth(), data.getDate()).getTime();
}

/** Quantos dias de calendário separam a data de hoje: 0 é hoje, 1 é ontem, -1 é amanhã. */
function diasDeCalendario(data: Date, agora: number): number {
  return Math.round((inicioDoDia(new Date(agora)) - inicioDoDia(data)) / DIA);
}

/** "2026-12-07" -> "07/12/2026". Devolve `null` quando o texto não é uma data. */
export function dataPorExtenso(iso: string | null): string | null {
  const partes = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : null;
}

/** Data (AAAA-MM-DD) no horário local, sem o deslocamento de fuso que `new Date("AAAA-MM-DD")` causaria. */
function dataLocal(iso: string | null): Date | null {
  const partes = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return partes ? new Date(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3])) : null;
}

/** Data e hora ISO -> "22/12/2026 às 09:30". */
export function dataEHora(iso: string): string {
  const data = comoData(iso);
  return data ? `${FORMATO_DE_DATA.format(data)} às ${FORMATO_DE_HORA.format(data)}` : '';
}

/** Data e hora ISO -> "09:30". */
export function horaCurta(iso: string): string {
  const data = comoData(iso);
  return data ? FORMATO_DE_HORA.format(data) : '';
}

/** Há quanto tempo algo aconteceu: "agora mesmo", "há 5 min", "há 2 h", "ontem", "há 3 dias", "07/12/2026". */
export function tempoRelativo(iso: string, agora: number): string {
  const data = comoData(iso);
  if (!data) return '';
  const passado = agora - data.getTime();
  if (passado < MINUTO) return 'agora mesmo';
  if (passado < HORA) return `há ${Math.floor(passado / MINUTO)} min`;
  const dias = diasDeCalendario(data, agora);
  if (dias <= 0 || passado < 6 * HORA) return `há ${Math.floor(passado / HORA)} h`;
  if (dias === 1) return 'ontem';
  if (dias < 7) return `há ${dias} dias`;
  return FORMATO_DE_DATA.format(data);
}

/**
 * O mesmo que `tempoRelativo`, para uso no meio de uma frase: quando o resultado é uma data,
 * leva a preposição ("Encontrada em 07/12/2026", "Encontrada há 2 dias", "Encontrada ontem").
 */
export function tempoRelativoEmFrase(iso: string, agora: number): string {
  const texto = tempoRelativo(iso, agora);
  return /^\d/.test(texto) ? `em ${texto}` : texto;
}

/** Quanto falta para um momento futuro: "em instantes", "em 42 min", "em 2 h 10 min", "amanhã às 09:00". */
export function tempoAte(iso: string, agora: number): string {
  const data = comoData(iso);
  if (!data) return '';
  const falta = data.getTime() - agora;
  if (falta < MINUTO) return 'em instantes';
  const minutos = Math.round(falta / MINUTO);
  if (minutos < 60) return `em ${minutos} min`;
  if (falta < 12 * HORA) {
    const horas = Math.floor(minutos / 60);
    const resto = minutos % 60;
    return resto === 0 ? `em ${horas} h` : `em ${horas} h ${resto} min`;
  }
  const dias = -diasDeCalendario(data, agora);
  const hora = FORMATO_DE_HORA.format(data);
  if (dias === 0) return `hoje às ${hora}`;
  if (dias === 1) return `amanhã às ${hora}`;
  return `em ${FORMATO_DE_DATA.format(data)} às ${hora}`;
}

/** Título de um grupo de itens por dia: "Hoje", "Ontem", "Segunda-feira, 20 de dezembro". */
export function rotuloDoDia(iso: string, agora: number): string {
  const data = comoData(iso);
  if (!data) return 'Sem data';
  const dias = diasDeCalendario(data, agora);
  if (dias <= 0) return 'Hoje';
  if (dias === 1) return 'Ontem';
  const texto = FORMATO_DE_DIA_LONGO.format(data);
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** Data de publicação (AAAA-MM-DD) -> "Publicada hoje", "Publicada ontem", "Publicada há 3 dias", "Publicada em 07/12/2026". */
export function publicadaHa(iso: string | null, agora: number): string | null {
  const data = dataLocal(iso);
  if (!data) return null;
  const dias = diasDeCalendario(data, agora);
  if (dias <= 0) return 'Publicada hoje';
  if (dias === 1) return 'Publicada ontem';
  if (dias <= 30) return `Publicada há ${dias} dias`;
  return `Publicada em ${FORMATO_DE_DATA.format(data)}`;
}

export interface SituacaoDoPrazo {
  texto: string;
  /** `true` quando o prazo já passou ou acaba em até três dias. */
  urgente: boolean;
}

/** Prazo de candidatura (AAAA-MM-DD) -> "Inscrições até 15/01/2027", "Encerra amanhã", "Prazo encerrado". */
export function situacaoDoPrazo(iso: string | null, agora: number): SituacaoDoPrazo | null {
  const data = dataLocal(iso);
  if (!data) return null;
  const faltam = -diasDeCalendario(data, agora);
  if (faltam < 0) return { texto: 'Prazo encerrado', urgente: true };
  if (faltam === 0) return { texto: 'Encerra hoje', urgente: true };
  if (faltam === 1) return { texto: 'Encerra amanhã', urgente: true };
  if (faltam <= 3) return { texto: `Encerra em ${faltam} dias`, urgente: true };
  return { texto: `Inscrições até ${FORMATO_DE_DATA.format(data)}`, urgente: false };
}

/** Duração entre dois momentos ISO: "menos de 1 min", "3 min". */
export function duracao(inicio: string, fim: string): string | null {
  const de = comoData(inicio);
  const ate = comoData(fim);
  if (!de || !ate) return null;
  const minutos = Math.round((ate.getTime() - de.getTime()) / MINUTO);
  if (minutos < 1) return 'menos de 1 min';
  return `${minutos} min`;
}

export function saudacao(agora: number): string {
  const hora = new Date(agora).getHours();
  if (hora < 5) return 'Boa noite';
  if (hora < 12) return 'Bom dia';
  if (hora < 18) return 'Boa tarde';
  return 'Boa noite';
}

// ---------------------------------------------------------------------------
// Buscas e encerramento do app
// ---------------------------------------------------------------------------

/**
 * Por que a última busca terminou sem consultar nenhuma plataforma, em poucas palavras:
 * "sem conexão", "as plataformas não responderam", "plataformas desligadas", "Vagas.com em
 * pausa". Devolve `null` quando a busca consultou alguma plataforma ou quando a situação
 * atual das plataformas já não explica o motivo (por exemplo, a pessoa religou uma delas
 * depois da tentativa).
 */
export function motivoDaBuscaSemConsulta(estado: {
  ultima: { resultado: 'ok' | 'sem-conexao' | 'sem-resposta' | 'sem-plataforma' } | null;
  conectores: ReadonlyArray<{ plataforma: PlataformaDeBusca; situacao: 'ok' | 'falha' | 'suspenso' | 'desativado' }>;
}): string | null {
  const resultado = estado.ultima?.resultado;
  if (resultado === 'sem-conexao') return 'sem conexão';
  if (resultado === 'sem-resposta') return 'as plataformas não responderam';
  if (resultado !== 'sem-plataforma' || estado.conectores.length === 0) return null;

  const ligadas = estado.conectores.filter((conector) => conector.situacao !== 'desativado');
  if (ligadas.length === 0) return 'plataformas desligadas';
  if (ligadas.some((conector) => conector.situacao === 'ok')) return null;

  const emPausa = ligadas.every((conector) => conector.situacao === 'suspenso');
  if (ligadas.length === 1) {
    const { nome, em } = PLATAFORMAS[ligadas[0].plataforma];
    return emPausa ? `${nome} em pausa` : `falha ${em}`;
  }
  return emPausa ? 'plataformas em pausa' : 'falha nas plataformas';
}

/**
 * Como encerrar o app quando não há (ou não funcionou) um botão para isso. Fechar a janela
 * não serve: ela só se esconde e o app continua aberto no ícone perto do relógio.
 */
export const COMO_ENCERRAR_E_ABRIR_DE_NOVO =
  'Clique com o botão direito no ícone do JobHunter, perto do relógio do Windows, e escolha "Sair". Se o ícone não aparecer, clique na seta ao lado do relógio. Depois abra o app de novo.';

// ---------------------------------------------------------------------------
// Senha do app
// ---------------------------------------------------------------------------

/**
 * Tamanhos aceitos para a senha e para a dica. São os mesmos limites aplicados pelo processo
 * principal ao gravar; a interface os repete para avisar antes de a pessoa enviar.
 */
export const LIMITES_DA_SENHA = { minimo: 6, maximo: 128, dica: 80 } as const;

/**
 * O que a senha faz e o que ela não faz, dito do mesmo jeito em todo lugar onde ela é criada.
 * A senha tranca a porta do app; os arquivos de dados continuam legíveis para quem os abrir
 * por fora, e isso precisa estar escrito para ninguém contar com uma proteção que não existe.
 */
export const SOBRE_A_SENHA = {
  oQueFaz: 'A senha impede que outra pessoa abra o JobHunter neste computador.',
  oQueNaoFaz:
    'A senha não criptografa os arquivos do app: quem souber onde eles ficam guardados neste computador ainda consegue ler os dados por fora do JobHunter.',
  semRecuperacao:
    'Não há como recuperar uma senha esquecida. Nesse caso, o único caminho é apagar os dados do app neste computador e começar de novo.',
  /** Confirmação de que a senha foi criada, nas Configurações e no assistente de primeiro uso. */
  criada: 'Senha criada. O JobHunter vai pedir a senha sempre que for aberto.',
} as const;

/** Tempo que falta em uma contagem regressiva: "27 segundos", "1 min 05 s", "15 min 00 s". */
export function tempoRestante(ms: number): string {
  const segundos = Math.max(0, Math.ceil(ms / 1000));
  if (segundos < 60) return segundos === 1 ? '1 segundo' : `${segundos} segundos`;
  return `${Math.floor(segundos / 60)} min ${String(segundos % 60).padStart(2, '0')} s`;
}

/** O mesmo tempo dito uma vez só, para leitores de tela: "30 segundos", "2 minutos". */
export function tempoDeEspera(ms: number): string {
  const segundos = Math.max(1, Math.ceil(ms / 1000));
  if (segundos < 60) return segundos === 1 ? '1 segundo' : `${segundos} segundos`;
  const minutos = Math.ceil(segundos / 60);
  return minutos === 1 ? '1 minuto' : `${minutos} minutos`;
}

// ---------------------------------------------------------------------------
// Vagas
// ---------------------------------------------------------------------------

/** "Empresa · Cidade / UF", sem as partes que a vaga não informa. */
export function linhaDeApoioDaVaga(vaga: { empresa: string; local: string | null }): string {
  return [vaga.empresa, vaga.local].filter(Boolean).join(' · ');
}

interface VagaComFontes {
  origens: ReadonlyArray<{ plataforma: Plataforma }>;
}

/** De onde a vaga veio, sem repetição: as plataformas primeiro e, se foi colada, "manual" no fim. */
export function fontesDaVaga(vaga: VagaComFontes): Plataforma[] {
  const fontes = new Set(vaga.origens.map((origem) => origem.plataforma));
  return LISTA_DE_FONTES_DE_VAGAS.filter((fonte) => fontes.has(fonte));
}

/** Só as plataformas em que a vaga foi encontrada, sem repetição. */
export function plataformasDaVaga(vaga: VagaComFontes): PlataformaDeBusca[] {
  return fontesDaVaga(vaga).filter((fonte) => fonte !== 'manual');
}

/** Nome legível para a área de uma competência ("gestao" -> "Gestão"). */
export function nomeDaArea(area: string): string {
  const conhecidas: Record<string, string> = {
    tecnologia: 'Tecnologia',
    gestao: 'Gestão',
    dados: 'Dados',
    idiomas: 'Idiomas',
    idioma: 'Idiomas',
    comportamental: 'Comportamental',
    comportamentais: 'Comportamental',
    financas: 'Finanças',
    marketing: 'Marketing',
    vendas: 'Vendas',
    design: 'Design',
    administrativo: 'Administrativo',
    administracao: 'Administração',
    atendimento: 'Atendimento',
    saude: 'Saúde',
    educacao: 'Educação',
    engenharia: 'Engenharia',
    industria: 'Indústria',
    juridico: 'Jurídico',
    logistica: 'Logística',
    rh: 'Recursos Humanos',
    ferramentas: 'Ferramentas',
    geral: 'Geral',
  };
  const chave = normalizar(area);
  if (chave === '') return '';
  return conhecidas[chave] ?? area.charAt(0).toUpperCase() + area.slice(1).replace(/[_-]+/g, ' ');
}

// ---------------------------------------------------------------------------
// Currículo
// ---------------------------------------------------------------------------

/**
 * Separa as competências lidas do arquivo das que a pessoa adicionou à mão. Quando um
 * currículo novo é carregado, o app mantém as manuais; só as outras foram "identificadas".
 */
function contarCompetencias(competencias: ReadonlyArray<{ origem: 'extraida' | 'manual' }>): {
  lidas: number;
  manuais: number;
} {
  const manuais = competencias.filter((competencia) => competencia.origem === 'manual').length;
  return { lidas: competencias.length - manuais, manuais };
}

/** "Mantivemos a competência que você adicionou à mão." / "Mantivemos as 3 competências que você adicionou à mão." */
export function fraseDasCompetenciasMantidas(manuais: number): string {
  return manuais === 1
    ? 'Mantivemos a competência que você adicionou à mão.'
    : `Mantivemos as ${manuais} competências que você adicionou à mão.`;
}

/**
 * Aviso de currículo carregado. Se houver competências adicionadas à mão, diz que elas foram
 * mantidas e conta as demais como "além delas": uma competência adicionada à mão continua
 * marcada assim mesmo quando o arquivo também a cita, então a contagem das outras não é o total
 * do que o arquivo traz.
 * @param ondeCompletar Onde a pessoa completa a lista: "logo abaixo", "em Meu Currículo".
 */
export function avisoDeCurriculoCarregado(
  competencias: ReadonlyArray<{ origem: 'extraida' | 'manual' }>,
  ondeCompletar: string,
): string {
  const { lidas, manuais } = contarCompetencias(competencias);
  if (manuais === 0) {
    return lidas > 0
      ? `Currículo carregado. Identificamos ${plural(lidas, 'competência', 'competências')}.`
      : `Currículo carregado. Não identificamos competências automaticamente; adicione as suas ${ondeCompletar}.`;
  }
  const inicio = `Currículo carregado. ${fraseDasCompetenciasMantidas(manuais)} ${manuais === 1 ? 'Além dela' : 'Além delas'},`;
  return lidas > 0
    ? `${inicio} identificamos ${plural(lidas, 'competência', 'competências')} no arquivo.`
    : `${inicio} não identificamos outras competências no arquivo. Se faltar alguma, adicione ${ondeCompletar}.`;
}
