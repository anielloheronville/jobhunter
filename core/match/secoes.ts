// Seções da descrição de uma vaga.
//
// Os anúncios misturam o que a vaga pede com benefícios e com a apresentação da empresa.
// "Fisioterapia", "psicologia" ou "consultoria jurídica" em uma lista de benefícios não são
// requisitos. Por isso a identificação de competências ignora essas seções: sem isso, a vaga
// ganharia requisitos que não tem e a nota de match cairia sem motivo.
//
// O reconhecimento é pelos títulos mais comuns nos anúncios em português (e alguns em inglês).
// Um título desconhecido não muda de seção: o texto continua como estava.

import { normalizar } from './normalizacao.ts';

export type TipoDeSecao = 'conteudo' | 'ignorada';

export interface Secao {
  /** Título como aparece no anúncio; `null` para o texto que vem antes do primeiro título. */
  titulo: string | null;
  tipo: TipoDeSecao;
  linhas: string[];
}

/** Títulos de seções que não descrevem o trabalho: benefícios, empresa e processo seletivo. */
const TITULOS_IGNORADOS = [
  'beneficios',
  'pacote de beneficios',
  'remuneracao e beneficios',
  'beneficios e remuneracao',
  'salario e beneficios',
  'o que oferecemos',
  'o que a gente oferece',
  'o que nos oferecemos',
  'o que a empresa oferece',
  'o que voce vai encontrar',
  'o que voce encontra',
  'o que temos para voce',
  'o que temos a oferecer',
  'por que trabalhar',
  'porque trabalhar',
  // Na Gupy, é a seção padrão em que as empresas colocam benefícios e etapas do processo.
  'informacoes adicionais',
  'sobre a empresa',
  'sobre nos',
  'quem somos',
  'nossa historia',
  'nossa cultura',
  'nossos valores',
  'nosso proposito',
  'processo seletivo',
  'etapas do processo',
  'como sera o processo',
  'diversidade e inclusao',
  'what we offer',
  'benefits',
  'about us',
  'about the company',
];

/** Títulos de seções que descrevem o trabalho e o que ele pede. */
const TITULOS_DE_CONTEUDO = [
  'descricao',
  'descricao da vaga',
  'sobre a vaga',
  'sobre a oportunidade',
  'sobre a posicao',
  'sobre o cargo',
  'a vaga',
  'a oportunidade',
  'oportunidade',
  'missao',
  'desafio',
  'desafios',
  'responsabilidades',
  'responsabilidades e atribuicoes',
  'atribuicoes',
  'atividades',
  'o que voce vai fazer',
  'o que voce fara',
  'o que voce ira fazer',
  'como sera o seu dia a dia',
  'como sera seu dia a dia',
  'dia a dia',
  'requisitos',
  'requisitos e qualificacoes',
  'pre requisitos',
  'qualificacoes',
  'o que buscamos',
  'o que esperamos',
  'o que procuramos',
  'o que voce precisa',
  'o que precisamos',
  'o que e necessario',
  'o que e preciso',
  'voce precisa ter',
  'para se dar bem',
  'buscamos profissionais',
  'quem buscamos',
  'quem procuramos',
  'perfil',
  'competencias',
  'habilidades',
  'conhecimentos',
  'experiencia',
  'experiencias',
  'formacao',
  'escolaridade',
  'idiomas',
  'diferenciais',
  'diferencial',
  'sera um diferencial',
  'desejavel',
  'desejaveis',
  'nice to have',
  'must have',
  'requirements',
  'responsibilities',
  'qualifications',
  'what you will do',
  'what we are looking for',
  'about the role',
  'about you',
  'skills',
];

// Palavras que costumam vir antes do título sem mudar o sentido ("Nossos benefícios",
// "Quais são os requisitos?", "Principais atividades").
const PALAVRAS_DE_APOIO = new Set([
  'o', 'a', 'os', 'as', 'e', 'nossos', 'nossas', 'nosso', 'nossa', 'principais', 'principal',
  'quais', 'qual', 'sao', 'outros', 'outras', 'seus', 'suas', 'seu', 'sua', 'confira', 'veja',
]);

// Palavras que podem vir depois de um título de conteúdo sem ele deixar de ser título
// ("Requisitos técnicos", "Responsabilidades do cargo", "Conhecimentos desejáveis"). Qualquer
// outra palavra indica um requisito, e não um título: "Experiência com SQL", "Formação em
// Administração" e "Desejável inglês avançado" precisam continuar na análise.
const COMPLEMENTOS_DE_TITULO = new Set([
  'a', 'o', 'e', 'de', 'da', 'do', 'das', 'dos', 'para', 'um', 'sera',
  'vaga', 'cargo', 'posicao', 'funcao', 'area', 'dia',
  'requisitos', 'qualificacoes', 'responsabilidades', 'atribuicoes', 'atividades', 'habilidades',
  'competencias', 'conhecimentos', 'experiencia', 'experiencias', 'formacao', 'diferenciais', 'diferencial',
  'obrigatorios', 'obrigatorias', 'desejaveis', 'desejavel', 'desejados', 'desejadas', 'desejado',
  'necessarios', 'necessarias', 'essenciais', 'minimos', 'minimas', 'basicos', 'basicas',
  'exigidos', 'exigidas', 'esperados', 'esperadas', 'importantes', 'especificos', 'especificas', 'gerais',
  'tecnicos', 'tecnicas', 'comportamentais', 'principais', 'academica', 'profissional', 'profissionais',
  'imprescindiveis', 'indispensaveis', 'fundamentais', 'necessario', 'necessaria', 'desejada',
  'exigido', 'exigida', 'minimo', 'minima', 'requeridos', 'requeridas', 'esperado', 'esperada',
  'candidato', 'candidata', 'perfil', 'serao', 'incluem',
]);

// Títulos de conteúdo em forma de frase ("O que esperamos de você", "Quem buscamos para o time",
// "Para se dar bem nessa vaga"): o que vem depois deles não é requisito, então as palavras são
// livres. "Você precisa ter" e "Buscamos profissionais" ficam de fora de propósito, porque
// costumam abrir o próprio requisito ("Você precisa ter experiência com SQL").
const TITULO_EM_FRASE = /^(?:o que|quem|para se dar bem|como sera) /;

// "Sobre ..." seguido do nome do cargo ou da empresa ("Sobre a vaga de Analista") não casa com a
// lista de títulos, por causa das palavras a mais; este começo diz que a seção fala do trabalho.
const SOBRE_O_TRABALHO =
  /^sobre (?:a vaga|a oportunidade|a posicao|o cargo|a funcao|as atividades|o desafio|os requisitos|as responsabilidades)(?: |$)/;

const MAXIMO_DE_LETRAS_DO_TITULO = 60;
const MINIMO_DE_TEXTO_UTIL = 200;
const MAXIMO_DE_PALAVRAS_A_MAIS = 3;

// Aplicado à linha já normalizada. A normalização preserva "+" e "#" soltos, que sozinhos
// também não dizem nada.
const TEM_LETRA_OU_NUMERO = /[a-z0-9]/;

// Marcador de item de lista. Alguns anúncios o usam também antes dos títulos ("• Requisitos");
// nesse caso só vale como título a linha que não traz nada além do título e de complementos.
const MARCADOR_DE_LISTA = /^\s*(?:[•·●▪◦‣▸►➤➔→✓✔*>–—-]|\d{1,2}[.)])\s+/;

/**
 * Tamanho do maior título da lista que casa com a linha (0 se nenhum casa). As palavras que
 * sobram depois do título precisam ser complementos conhecidos, a não ser nos títulos para os
 * quais `aceitaPalavrasLivres` responde que sim.
 */
function maiorTituloQueCasa(
  linha: string,
  titulos: readonly string[],
  aceitaPalavrasLivres: (titulo: string) => boolean,
): number {
  let maior = 0;
  for (const titulo of titulos) {
    if (linha !== titulo && !linha.startsWith(`${titulo} `)) continue;
    const aMais = linha === titulo ? [] : linha.slice(titulo.length + 1).split(' ');
    // Uma frase longa não é título.
    if (aMais.length > MAXIMO_DE_PALAVRAS_A_MAIS) continue;
    if (!aceitaPalavrasLivres(titulo) && !aMais.every((palavra) => COMPLEMENTOS_DE_TITULO.has(palavra))) continue;
    maior = Math.max(maior, titulo.length);
  }
  return maior;
}

/** Diz que tipo de seção o texto inicia, ou `null` se ele não for um título conhecido. */
function classificarTitulo(bruto: string): TipoDeSecao | null {
  const linha = bruto.trim();
  if (linha.length < 3 || linha.length > MAXIMO_DE_LETRAS_DO_TITULO) return null;
  // Título não termina como frase ou item de lista.
  if (/[.;,]$/.test(linha)) return null;

  const comMarcador = MARCADOR_DE_LISTA.test(linha);
  const normal = normalizar(linha.replace(MARCADOR_DE_LISTA, ''));
  if (normal === '') return null;

  const palavras = normal.split(' ');
  let inicio = 0;
  while (inicio < palavras.length - 1 && PALAVRAS_DE_APOIO.has(palavras[inicio] ?? '')) inicio++;
  const semApoio = palavras.slice(inicio).join(' ');

  // Depois do título, as palavras são livres nas seções ignoradas ("Benefícios oferecidos pela
  // empresa") e nos títulos de conteúdo em forma de frase. Os outros títulos de conteúdo só
  // aceitam complementos conhecidos e, em linha com marcador de lista, isso vale para todos.
  const livreNosIgnorados = () => !comMarcador;
  const livreNosDeConteudo = (titulo: string) => !comMarcador && TITULO_EM_FRASE.test(`${titulo} `);

  for (const candidata of [normal, semApoio]) {
    const ignorado = maiorTituloQueCasa(candidata, TITULOS_IGNORADOS, livreNosIgnorados);
    const conteudo = maiorTituloQueCasa(candidata, TITULOS_DE_CONTEUDO, livreNosDeConteudo);
    if (ignorado > 0 || conteudo > 0) return ignorado > conteudo ? 'ignorada' : 'conteudo';
  }

  if (!comMarcador && /^sobre (a|o|as|os) /.test(normal) && palavras.length <= 6) {
    // "Sobre a vaga de Analista", "Sobre a oportunidade na Acme": continua sendo a descrição do
    // trabalho. "Sobre a Acme", "Sobre o Grupo Exemplo": apresentação da empresa.
    return SOBRE_O_TRABALHO.test(normal) ? 'conteudo' : 'ignorada';
  }
  return null;
}

/** Indica se a linha é um título de seção conhecido (para a tela destacá-lo). */
export function ehTituloDeSecao(linha: string): boolean {
  return classificarTitulo(linha) !== null;
}

// "Benefícios: vale-refeição, plano de saúde" traz o título e o conteúdo na mesma linha.
const TITULO_NA_MESMA_LINHA = /^([^:]{3,60}):\s*(\S.*)$/;

/** Divide a descrição em seções, pelo que os títulos conhecidos indicam. */
export function dividirEmSecoes(texto: string): Secao[] {
  let atual: Secao = { titulo: null, tipo: 'conteudo', linhas: [] };
  const secoes: Secao[] = [atual];

  const abrir = (titulo: string, tipo: TipoDeSecao) => {
    atual = { titulo, tipo, linhas: [] };
    secoes.push(atual);
  };

  for (const bruta of texto.split('\n')) {
    const linha = bruta.trim();
    if (linha === '') continue;

    // Título e conteúdo na mesma linha ("Diferenciais: inglês avançado") vêm primeiro,
    // para o conteúdo não ser tomado por parte do título.
    const partes = linha.match(TITULO_NA_MESMA_LINHA);
    const tipoDoRotulo = partes ? classificarTitulo(partes[1] ?? '') : null;
    if (partes && tipoDoRotulo) {
      abrir((partes[1] ?? '').trim(), tipoDoRotulo);
      atual.linhas.push(partes[2] ?? '');
      continue;
    }

    const tipo = classificarTitulo(linha);
    if (tipo) {
      abrir(linha, tipo);
      continue;
    }

    atual.linhas.push(linha);
  }

  return secoes.filter((secao) => secao.titulo !== null || secao.linhas.length > 0);
}

/**
 * Parte da descrição que vale para identificar competências: tudo, menos as seções de
 * benefícios, de apresentação da empresa e de processo seletivo. Os títulos das seções
 * também ficam de fora ("Experiência", "Idiomas" e "Habilidades" não são requisitos).
 */
export function textoParaCompetencias(texto: string | null | undefined): string {
  if (!texto) return '';
  const deConteudo = dividirEmSecoes(texto).filter((secao) => secao.tipo === 'conteudo');
  const util = deConteudo.flatMap((secao) => secao.linhas).join('\n');
  // Com uma seção de conteúdo reconhecida pelo título, vale o que ela traz, mesmo que seja
  // pouco: uma lista curta de requisitos não é motivo para os benefícios entrarem na análise.
  // A seção sem nenhuma letra ou número não entra nessa conta: é o campo obrigatório preenchido
  // com um traço ou um marcador só para passar, e equivale ao título sem nada embaixo.
  const temTexto = (secao: Secao) => secao.linhas.some((linha) => TEM_LETRA_OU_NUMERO.test(normalizar(linha)));
  if (deConteudo.some((secao) => secao.titulo !== null && temTexto(secao))) return util;
  // Anúncio fora do padrão, sem seção de conteúdo com título e com quase tudo em seções
  // ignoradas: melhor analisar o texto inteiro do que ficar sem dados.
  return util.length >= MINIMO_DE_TEXTO_UTIL || util.length >= texto.length * 0.3 ? util : texto;
}
