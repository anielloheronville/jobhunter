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
