// Funções de limpeza de texto usadas pelos conectores.

import { decodeHTML } from 'entities';
import type { Modalidade } from '../adapters/tipos.ts';

/** Decodifica entidades HTML e reduz espaços repetidos. Devolve `null` para texto vazio. */
export function limparTexto(texto: string | null | undefined): string | null {
  // Os dados vêm de páginas de terceiros: um campo pode chegar como número ou lista.
  if (typeof texto !== 'string' || texto === '') return null;
  const limpo = decodeHTML(texto).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  return limpo === '' ? null : limpo;
}

/**
 * Como `limparTexto`, mas preserva as quebras de linha. Usado nas descrições, em que os
 * parágrafos e as listas ajudam tanto a leitura quanto a análise por seções.
 */
export function limparTextoLongo(texto: string | null | undefined): string | null {
  if (typeof texto !== 'string' || texto === '') return null;
  const limpo = decodeHTML(texto)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\t\f\v]/g, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return limpo === '' ? null : limpo;
}

/**
 * Alguns sites entregam a descrição como texto corrido, com as frases de parágrafos vizinhos
 * coladas ("…de São Paulo.Listada na B3…", "Quem somos?A empresa…"). Aqui cada uma volta
 * para a sua linha. Nomes como "Node.JS", "Node.Js", "Asp.Net", ".NET" e "Ph.D" não são tocados.
 */
export function separarFrasesColadas(texto: string): string {
  return texto
    .replace(/([a-zà-ÿ0-9)"”%])([.!?])(?=[A-ZÀ-Ý](?:[a-zà-ÿ]|\s))(?!(?:Js|Net|Io|Br|D)(?![A-Za-zÀ-ÿ]))/g, '$1$2\n')
    // Depois de dois-pontos não há sigla a proteger: "Requisitos:SQL e Excel". Um número
    // antes dos dois-pontos ("relação 1:N") não é título.
    .replace(/([a-zà-ÿ)])(:)(?=[A-ZÀ-Ý])/g, '$1$2\n');
}

/**
 * Listas que chegam em uma única linha, com os itens separados só por ponto e vírgula
 * ("Excel avançado;Power BI;SQL."), viram uma linha por item, com marcador. O marcador que o
 * item já traz ("Você vai ter:- Vale refeição;- Vale transporte") dá lugar ao da lista, e o
 * título colado ao primeiro item fica em uma linha própria.
 */
export function separarItensColados(texto: string): string {
  return texto
    .split('\n')
    .map((linha) => {
      // Com espaço depois do ponto e vírgula, só é item o que começa com marcador
      // ("; - Auxílio educação"); o resto é frase comum, e a linha fica como está.
      const itens = linha.split(/;(?=\S)|;\s+(?=[-–—•·*]\s)/);
      if (itens.length < 2) return linha;
      const [primeiro, ...resto] = itens;
      const comTitulo = primeiro.match(/^(.{3,80}?:)\s*[-–—•·*]\s+(\S.*)$/);
      const cabeca = comTitulo ? `${comTitulo[1]}\n` : '';
      return (
        cabeca +
        [comTitulo ? comTitulo[2] : primeiro, ...resto]
          .map((item) => item.trim().replace(/;$/, '').replace(/^[-–—•·*]\s+/, ''))
          .filter((item) => item !== '')
          .map((item) => `• ${item}`)
          .join('\n')
      );
    })
    .join('\n');
}

/** Minúsculas, sem acentos. */
export function semAcentos(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** "Analista de Dados Sênior" -> "analista-de-dados-senior". */
export function paraSlug(texto: string): string {
  return semAcentos(texto).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function dataIso(data: Date): string {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

/**
 * Converte as datas exibidas pelos sites ("07/12/2026", "Hoje", "Ontem", "Há 3 dias",
 * "2026-12-07T10:00:00Z") para AAAA-MM-DD. Devolve `null` quando não reconhece o formato.
 */
export function interpretarData(texto: string | null | undefined, agora: Date = new Date()): string | null {
  if (typeof texto !== 'string' || texto === '') return null;
  const valor = semAcentos(texto.trim());

  const iso = valor.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const brasileira = valor.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (brasileira) {
    return `${brasileira[3]}-${brasileira[2].padStart(2, '0')}-${brasileira[1].padStart(2, '0')}`;
  }

  const diasAtras = (dias: number) => {
    const data = new Date(agora);
    data.setDate(data.getDate() - dias);
    return dataIso(data);
  };
  if (valor.includes('hoje')) return diasAtras(0);
  if (valor.includes('ontem')) return diasAtras(1);
  const relativa = valor.match(/ha\s+(\d+)\s+dia/);
  if (relativa) return diasAtras(Number(relativa[1]));

  return null;
}

/**
 * Deduz a modalidade a partir do texto da vaga, para plataformas que não a informam em
 * campo próprio. É uma estimativa: devolve `null` quando o texto não menciona o assunto,
 * em vez de supor que a vaga é presencial.
 */
export function inferirModalidade(...textos: Array<string | null | undefined>): Modalidade | null {
  // O ponto entre os textos impede que o "sem" do título ("Estágio sem experiência") negue o
  // regime citado no resumo.
  const texto = semAcentos(textos.filter(Boolean).join(' . '))
    // "Suporte remoto", "acesso remoto" e parecidos falam da tarefa, não do regime de trabalho.
    .replace(USOS_DE_REMOTO_SEM_RELACAO_COM_O_REGIME, ' ')
    .replace(USOS_DE_HIBRIDO_SEM_RELACAO_COM_O_REGIME, ' ')
    .replace(EVENTOS_COM_REGIME, ' ')
    // Antes das negações: estas frases usam "não" ou "sem" para afirmar o trabalho em casa.
    .replace(AFIRMACOES_COM_NEGATIVA, ' . ')
    .replace(NEGACAO_AMBIGUA, ' ')
    // A negação que vem depois do termo ("Home office: não", "trabalho remoto não é permitido")
    // é aplicada primeiro: em "Remoto: não | Presencial: sim" o "não" é do remoto, e a regra
    // da negação que vem antes o usaria para apagar o presencial.
    .replace(REGIME_NEGADO_DEPOIS, ' ')
    .replace(RESPOSTA_NEGATIVA_NA_FICHA, ' ')
    // "Não trabalhamos com home office ou híbrido", "não é híbrido nem remoto": a menção negada não conta.
    .replace(REGIME_NEGADO, ' ');

  if (/\bhibrid[oa]s?\b/.test(texto) || PARTE_DA_SEMANA_EM_CASA.test(texto)) return 'hibrido';
  const remoto = /\bhome[\s-]?office\b|\bremot[oa]s?\b|\bteletrabalho\b/.test(texto);
  const presencial = /\bpresencia(?:l|is)\b/.test(texto);
  // Com os dois regimes citados o texto não decide; a vaga fica sem modalidade, e por isso
  // não é escondida de ninguém pelo filtro de modalidade.
  if (remoto && presencial) return null;
  if (remoto) return 'remoto';
  if (presencial) return 'presencial';
  return null;
}

const REGIME = String.raw`(?:home[\s-]?office|remot[oa]s?|teletrabalho|hibrid[oa]s?|presencia(?:l|is))`;

// O que pode vir entre o conectivo e o regime seguinte: "ou modelo híbrido", "e o trabalho remoto".
const LIGACAO = String.raw`(?:(?:modelo|regime|formato|trabalho|de|em|o|a|no|na)\s+){0,3}`;

// O resto de uma enumeração de regimes: "remoto, híbrido ou home office", "remoto/híbrido". A
// vírgula só conta quando a lista termina em conectivo; em "Não é remoto, presencial em São
// Paulo" o presencial é afirmado.
const RESTO_DA_ENUMERACAO = String.raw`(?:(?:\s*,\s*${LIGACAO}${REGIME}\b)*\s*(?:\/|e\/ou\b|\bou\b|\be\b|\bnem\b)\s*${LIGACAO}${REGIME}\b)*`;

// Inclui o benefício "auxílio home office", que não diz se a vaga é remota ou híbrida.
const USOS_DE_REMOTO_SEM_RELACAO_COM_O_REGIME =
  /\b(?:suporte|acesso|controle|atendimento|monitoramento|sensoriamento|conexao|assistencia|manutencao|area de trabalho|desktop)s?\s+remot[oa]s?\b|\b(?:auxilio|ajuda de custo|subsidio|reembolso|kit)(?:\s+(?:de|do|para))?\s+home[\s-]?office\b/g;

// O adjetivo que pode vir entre o substantivo e "híbrido": "metodologias ágeis e híbridas".
const OUTRO_ADJETIVO = String.raw`(?:[a-z]+\s+(?:e|ou)\s+)?`;

const TECNOLOGIA_NO_FEMININO = 'nuvem|cloud|arquitetura|infraestrutura|aplicacao|solucao|metodologia|abordagem';
const TECNOLOGIA_NO_MASCULINO = 'cloud|aplicativo|app|evento|carro|veiculo|motor|ensino|curso';
const TECNOLOGIA_NO_PLURAL =
  'nuvens|clouds|arquiteturas|infraestruturas|aplicacoes|solucoes|metodologias|abordagens|aplicativos|apps|eventos|carros|veiculos|motores|cursos';

// "Nuvem híbrida", "aplicativos híbridos", "metodologias ágeis e híbridas": tecnologia e método.
// "Ambiente híbrido" fica de fora da lista porque também é como se descreve o regime. No
// singular o adjetivo tem de concordar com o substantivo: em "Analista de Infraestrutura
// Híbrido" e "Arquiteto de Soluções Híbrido" o regime é o da vaga, escrito logo depois do
// cargo. No plural ele nunca é o regime da vaga, e pode concordar com uma palavra anterior
// ("arquiteturas de nuvem híbridas").
const USOS_DE_HIBRIDO_SEM_RELACAO_COM_O_REGIME = new RegExp(
  String.raw`\b(?:` +
    String.raw`(?:${TECNOLOGIA_NO_FEMININO})\s+${OUTRO_ADJETIVO}hibrida` +
    String.raw`|(?:${TECNOLOGIA_NO_MASCULINO})\s+${OUTRO_ADJETIVO}hibrido` +
    String.raw`|(?:${TECNOLOGIA_NO_FEMININO}|${TECNOLOGIA_NO_MASCULINO}|${TECNOLOGIA_NO_PLURAL})\s+${OUTRO_ADJETIVO}hibrid[oa]s` +
    String.raw`)\b`,
  'g',
);

const EVENTO_NO_MASCULINO = 'treinamento|encontro|evento|onboarding|curso';
const EVENTO_NO_FEMININO = 'reuniao|entrevista|integracao|aula|prova|etapa|retirada';
const EVENTO_NO_PLURAL = 'treinamentos|encontros|eventos|cursos|reunioes|entrevistas|integracoes|aulas|provas|etapas|retiradas';

// "Treinamentos presenciais", "entrevista remota": o regime é do evento, não da vaga. A
// enumeração vai junto ("entrevistas presenciais ou remotas"), ou o que sobra dela decidiria.
// "Atendimento" e "visita" não entram: descrevem a tarefa do dia a dia. A concordância vale
// como nos usos de "híbrido": "Desenvolvedor de Integração Remoto" e "Analista de Eventos
// Presencial" dizem o regime da vaga; "sessões de treinamento presenciais", o do evento.
const EVENTOS_COM_REGIME = new RegExp(
  String.raw`\b(?:` +
    String.raw`(?:${EVENTO_NO_MASCULINO})\s+(?:presencial|remoto)` +
    String.raw`|(?:${EVENTO_NO_FEMININO})\s+(?:presencial|remota)` +
    String.raw`|(?:${EVENTO_NO_MASCULINO}|${EVENTO_NO_FEMININO}|${EVENTO_NO_PLURAL})\s+(?:presenciais|remot[oa]s)` +
    String.raw`)\b(?:\s*(?:\/|,|e\/ou\b|\bou\b|\be\b)\s*${REGIME}\b)*`,
  'g',
);

// "Não perca essa oportunidade de trabalho remoto", "sem sair de casa", "não é necessário
// comparecer à empresa". Quem "não precisa ir" só deixa de ir ao presencial: a menção a ele
// na mesma oração sai junto ("não precisa ir ao escritório presencial").
const AFIRMACOES_COM_NEGATIVA =
  /\bnao (?:perca|deixe|fique)\b|\bsem (?:sair de casa|deslocamentos?|transito|precisar sair)\b|\bnao (?:precisa|e necessario|e preciso|e obrigatorio|ha necessidade de|exigimos|exige) (?:sair|ir|comparecer|se deslocar|presenca)\b(?:[^.,;:!?|\n]{0,60}?\bpresencia(?:l|is)\b)?/g;

const TRABALHO_EM_CASA = String.raw`(?:home[\s-]?office|trabalho remoto|teletrabalho|remot[oa])`;
// O que vem depois do "não" quando ele recusa o regime citado antes: "não é permitido".
const RECUSA = String.raw`(?:e |esta |sera )?(?:permitid[oa]|disponivel|oferecid[oa]|possivel)\b`;

const REGIME_NEGADO_DEPOIS = new RegExp(String.raw`\b${TRABALHO_EM_CASA}\s*(?::\s*nao\b|nao ${RECUSA}|indisponivel\b)`, 'g');

// Espaço que não é quebra de linha. Na descrição cada item da ficha fica em uma linha, e a
// regra que junta o fim de uma com o começo da outra lê o que o anúncio não diz.
const ESPACO_NA_LINHA = String.raw`[^\S\n]`;

// "Trabalho remoto: não há atuação presencial" nega o que vem depois dos dois-pontos; "Home
// office: não temos nesta vaga presencial", o que vem antes. Sem como distinguir, a oração
// inteira sai e nenhum dos dois regimes conta. A oração acaba na quebra de linha: em "Home
// office: não" seguido da linha "Atuação 100% presencial", o presencial é afirmado.
const NEGACAO_AMBIGUA = new RegExp(
  String.raw`\b${TRABALHO_EM_CASA}\s*:\s*nao\b(?! ${RECUSA})${ESPACO_NA_LINHA}+[^.,;:!?|\n]{1,60}?${ESPACO_NA_LINHA}${REGIME}\b(?!\s*:)${RESTO_DA_ENUMERACAO}`,
  'g',
);

// "Híbrido: não | Presencial: sim". Para estes dois regimes só vale o "não" que encerra a
// resposta: "Vaga presencial: não temos home office" afirma o presencial.
const RESPOSTA_NEGATIVA_NA_FICHA = /\b(?:hibrid[oa]s?|presencia(?:l|is))\s*:\s*nao\b(?=\s*(?:$|[.,;|)\n\/-]))/g;

const REGIME_NEGADO = new RegExp(String.raw`\b(?:nao|sem|nem)\b[^.,;:!?\n]{0,60}?\b${REGIME}\b${RESTO_DA_ENUMERACAO}`, 'g');

// "Seg. a sexta com um dia de home office", "2x por semana em home office": parte da semana em
// casa é regime híbrido. Só de 1 a 4: "5 dias de home office" é a semana toda, e "contrato de
// 90 dias remoto" não fala da semana. Tudo na mesma linha: "Duração do treinamento: 2 dias"
// seguido da linha "Home office: sim" é vaga remota.
const PARTE_DA_SEMANA_EM_CASA = new RegExp(
  String.raw`\b(?:[1-4]|um|uma|dois|duas|tres|quatro)${ESPACO_NA_LINHA}*(?:x|dias?|vez(?:es)?)(?:${ESPACO_NA_LINHA}+(?:por|na)${ESPACO_NA_LINHA}+semana)?${ESPACO_NA_LINHA}+(?:de${ESPACO_NA_LINHA}+|em${ESPACO_NA_LINHA}+)?(?:home[\s-]?office|remot[oa]s?|teletrabalho)\b`,
);

// --- Campos recebidos dos sites -----------------------------------------------

/** Campo de texto de um site: aceita texto ou número; qualquer outra coisa é ausência de dado. */
export function comoTexto(valor: unknown): string | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? String(valor) : null;
  return typeof valor === 'string' ? limparTexto(valor) : null;
}

/**
 * Identificador ou link recebido de um site, sem decodificar entidades: em um endereço,
 * "&copy=1" é um parâmetro, e não o símbolo ©.
 */
export function comoCodigo(valor: unknown): string | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? String(valor) : null;
  return typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null;
}

/** Objeto recebido de um site. O que não for um objeto vira um objeto sem campos. */
export function comoObjeto(valor: unknown): Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor) ? (valor as Record<string, unknown>) : {};
}

const EMPRESA_SEM_IDENTIFICACAO = /^(?:empresa )?(?:confidencial|sigilos[ao]|nao (?:informad|identificad|divulgad)[ao])$/;

/** Nome da empresa do anúncio. "Confidencial" e parecidos são ausência de dado, não um nome. */
export function nomeDaEmpresa(valor: unknown): string {
  const nome = comoTexto(valor);
  return nome === null || EMPRESA_SEM_IDENTIFICACAO.test(semAcentos(nome)) ? 'Empresa não informada' : nome;
}

/** Converte segundos desde 1970 para AAAA-MM-DD, no fuso do computador. */
export function dataDeSegundos(valor: unknown): string | null {
  if (typeof valor !== 'number' || !(valor > 0)) return null;
  const data = new Date(valor * 1000);
  // Um valor em outra unidade (milissegundos) cairia em um ano sem sentido, ou em data nenhuma.
  return data.getFullYear() <= 9999 ? dataIso(data) : null;
}

export interface FaixaSalarial {
  minimo: unknown;
  maximo: unknown;
  /** Código de três letras ("BRL"). Sem a moeda, o número não diz quanto a vaga paga. */
  moeda: unknown;
  /** Complemento já pronto para exibir ("por mês"). */
  periodo?: string;
}

/** "R$ 2.300 a R$ 3.000 por mês". Devolve `null` quando a vaga não informa valor nenhum. */
export function formatarSalario({ minimo, maximo, moeda, periodo }: FaixaSalarial): string | null {
  if (typeof moeda !== 'string' || !/^[A-Z]{3}$/.test(moeda)) return null;
  const informados = [minimo, maximo].map((valor) => (typeof valor === 'number' && Number.isFinite(valor) && valor > 0 ? valor : null));
  const emDinheiro = (valor: number) =>
    new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: moeda,
      minimumFractionDigits: Number.isInteger(valor) ? 0 : 2,
      maximumFractionDigits: Number.isInteger(valor) ? 0 : 2,
    })
      .format(valor)
      .replace(/\u00a0/g, ' ');

  const [de, ate] = informados;
  let faixa: string;
  if (de !== null && ate !== null) {
    faixa = de === ate ? emDinheiro(de) : `${emDinheiro(Math.min(de, ate))} a ${emDinheiro(Math.max(de, ate))}`;
  } else if (de !== null) faixa = `A partir de ${emDinheiro(de)}`;
  else if (ate !== null) faixa = `Até ${emDinheiro(ate)}`;
  else return null;
  return periodo ? `${faixa} ${periodo}` : faixa;
}

// --- Descrições com marcação HTML ----------------------------------------------

const MARCACAO_DE_BLOCO = /<\/?(?:p|br|ul|ol|li|div|h[1-6]|table|tr)\b[^<>]*>/i;
const MARCACAO = /<\/?(?:p|br|ul|ol|li|div|h[1-6]|table|tr|span|strong|b|em|i|u|a|font)\b[^<>]*>/i;

// Comentário ou marcação de abertura ou fechamento. O tamanho do comentário é limitado para um
// "<!--" que nunca fecha não obrigar a percorrer o texto inteiro a cada ocorrência.
const COMENTARIO_OU_MARCACAO = /<!--[\s\S]{0,5000}?-->|<(\/?)([a-z][a-z0-9]*)\b(?:"[^"]*"|'[^']*'|[^'"<>])*>/gi;

const COM_LINHA_EM_BRANCO_ANTES = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'table']);
const COM_LINHA_PROPRIA = new Set(['div', 'ul', 'ol', 'tr', 'section', 'article', 'header', 'footer', 'hr', 'dl', 'dt', 'dd', 'pre']);

/**
 * Texto de um trecho de HTML, com um parágrafo por linha e os itens de lista com marcador.
 * Percorre a marcação em sequência, sem montar a árvore: o tempo gasto cresce com o tamanho do
 * texto mesmo quando a página traz marcação malformada ou aninhada sem fim.
 */
function textoDeHtml(html: string): string | null {
  // Só com marcação de destaque (negrito, link), as quebras de linha do próprio texto valem.
  const quebrasSaoEspacos = MARCACAO_DE_BLOCO.test(html);
  const linhas = [''];
  let itensAbertos = 0;
  /** `script` ou `style` aberto: o conteúdo não é texto do anúncio. */
  let ignorando: string | null = null;

  const ultima = () => (linhas.at(-1) ?? '').trim();
  const escrever = (trecho: string) => {
    if (ignorando === null) linhas[linhas.length - 1] += quebrasSaoEspacos ? trecho.replace(/\s+/g, ' ') : trecho;
  };
  // Logo depois do marcador de um item não há quebra: o parágrafo dentro do item é o texto dele.
  const quebrar = () => {
    if (ultima() !== '' && ultima() !== '•') linhas.push('');
  };
  const separar = () => {
    quebrar();
    if (itensAbertos === 0 && linhas.length > 1 && (linhas.at(-2) ?? '').trim() !== '') linhas.push('');
  };

  let posicao = 0;
  for (const achada of html.matchAll(COMENTARIO_OU_MARCACAO)) {
    escrever(html.slice(posicao, achada.index));
    posicao = achada.index + achada[0].length;
    const nome = achada[2]?.toLowerCase();
    const fecha = achada[1] === '/';
    if (nome === undefined) continue;
    if (ignorando !== null) {
      if (fecha && nome === ignorando) ignorando = null;
    } else if (nome === 'script' || nome === 'style') {
      if (!fecha) ignorando = nome;
    } else if (nome === 'br') {
      if (ultima() !== '•') linhas.push('');
    } else if (nome === 'li' && !fecha) {
      itensAbertos++;
      quebrar();
      if (ultima() === '') linhas[linhas.length - 1] = '• ';
    } else if (nome === 'li') {
      itensAbertos = Math.max(itensAbertos - 1, 0);
      if (ultima() === '•') linhas[linhas.length - 1] = '';
      quebrar();
    } else if (COM_LINHA_EM_BRANCO_ANTES.has(nome) && !fecha) {
      separar();
    } else if (COM_LINHA_EM_BRANCO_ANTES.has(nome) || COM_LINHA_PROPRIA.has(nome)) {
      quebrar();
    } else if (nome === 'td' || nome === 'th') {
      escrever(' ');
    }
  }
  escrever(html.slice(posicao));
  if (ultima() === '•') linhas.pop();
  return limparTextoLongo(linhas.join('\n'));
}

/**
 * Texto da descrição de uma vaga, venha ela como texto puro, como HTML ou como HTML escapado
 * ("&lt;p&gt;"). Preserva parágrafos e listas.
 */
export function textoDeDescricao(bruta: unknown): string | null {
  if (typeof bruta !== 'string') return null;
  // Caracteres invisíveis que os editores deixam no texto e que atrapalham a busca por palavras.
  const texto = bruta.replace(/[\u00ad\u200b\u2060\ufeff]/g, '');
  if (MARCACAO.test(texto)) return textoDeHtml(texto);
  const decodificado = decodeHTML(texto);
  return MARCACAO.test(decodificado) ? textoDeHtml(decodificado) : limparTextoLongo(texto);
}

const TITULOS_COMUNS = [
  'requisitos', 'pré-requisitos', 'pré requisitos', 'qualificações', 'responsabilidades', 'atribuições', 'atividades',
  'desafios', 'diferenciais', 'benefícios', 'remuneração', 'salário', 'horário', 'escala', 'local de trabalho',
];
const comInicialMaiuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);
const COM_INICIAL = TITULOS_COMUNS.map(comInicialMaiuscula).join('|');
const EM_MAIUSCULAS = TITULOS_COMUNS.map((titulo) => titulo.toUpperCase()).join('|');
const COM_APOIO = `(?:Principais|PRINCIPAIS|Nossos|NOSSOS) (?:${COM_INICIAL}|${EM_MAIUSCULAS}|${TITULOS_COMUNS.join('|')})`;
// O título pode ter complemento ("Requisitos da vaga:"), mas só é título com os dois-pontos.
const FIM_DO_TITULO = '(?: [\\p{L}/]+){0,3} ?:';
const TITULO_NO_MEIO_DA_LINHA = new RegExp(
  `(?<=[.!?;,)])[ \\t]+(?=(?:${COM_APOIO}|${COM_INICIAL}|${EM_MAIUSCULAS})${FIM_DO_TITULO})` +
    // Sem espaço nenhum ("…ensino médioBenefícios: academia"), é a maiúscula que o denuncia.
    `|(?<=[\\p{L}\\p{N})])(?=(?:${COM_INICIAL})${FIM_DO_TITULO})`,
  'gu',
);

/**
 * Anúncios que chegam em uma linha só trazem os títulos no meio dela ("Requisitos: ensino
 * médio. Benefícios: academia"). Cada um passa a começar uma linha: sem isso, a análise por
 * seções (core/match/secoes.ts) tomaria os benefícios por requisitos da vaga.
 */
export function separarTitulosColados(texto: string): string {
  return texto.replace(TITULO_NO_MEIO_DA_LINHA, '\n');
}
