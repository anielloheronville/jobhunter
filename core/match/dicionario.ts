// Dicionário de competências: reconhece, em um texto, as competências conhecidas.

import { contemTermo, normalizar, prepararParaBusca } from './normalizacao.ts';

export interface CompetenciaDoDicionario {
  id: string;
  rotulo: string;
  area: string;
  termos: string[];
}

export interface DadosDoDicionario {
  versao: number;
  /**
   * Trechos em que uma palavra do dicionário tem outro sentido e não conta, como "to excel" (destacar-se)
   * e "word of mouth" (boca a boca), comuns em anúncios em inglês.
   */
  expressoesIgnoradas?: string[];
  competencias: CompetenciaDoDicionario[];
}

/** Competência que o usuário adicionou e que não existe no dicionário. */
export interface CompetenciaExtra {
  id: string;
  rotulo: string;
}

export const PREFIXO_DE_COMPETENCIA_MANUAL = 'manual:';
export const AREA_DAS_MANUAIS = 'outras';

export interface Dicionario {
  versao: number;
  /**
   * Resumo do conteúdo do dicionário. Muda quando qualquer competência ou termo muda; o motor
   * usa isso para refazer as análises guardadas depois de uma atualização do app.
   */
  marca: string;
  porId(id: string): CompetenciaDoDicionario | undefined;
  /** Encontra a competência cujo nome ou termo é exatamente o texto informado. */
  localizar(texto: string): CompetenciaDoDicionario | undefined;
  /** Ids das competências presentes no texto, na ordem do dicionário, seguidas das extras. */
  identificar(texto: string, extras?: CompetenciaExtra[]): string[];
  /** Nomes de competências que começam com o texto ou o contêm, os que começam primeiro. */
  sugerir(texto: string, limite?: number): string[];
}

export function idDeCompetenciaManual(rotulo: string): string {
  return PREFIXO_DE_COMPETENCIA_MANUAL + normalizar(rotulo);
}

/** Resumo curto de um texto (FNV-1a de 32 bits), suficiente para notar que o conteúdo mudou. */
function resumir(texto: string): string {
  let resumo = 0x811c9dc5;
  for (let indice = 0; indice < texto.length; indice++) {
    resumo ^= texto.charCodeAt(indice);
    resumo = Math.imul(resumo, 0x01000193);
  }
  return (resumo >>> 0).toString(16).padStart(8, '0');
}

export function criarDicionario(dados: DadosDoDicionario): Dicionario {
  const porId = new Map<string, CompetenciaDoDicionario>();
  const porTermo = new Map<string, CompetenciaDoDicionario>();
  // A primeira palavra de cada termo permite descartar quase todos os termos sem
  // percorrer o texto: só os que começam com uma palavra presente são procurados.
  const termos: Array<{ termo: string; primeira: string; id: string }> = [];

  for (const competencia of dados.competencias) {
    porId.set(competencia.id, competencia);
    for (const bruto of [competencia.rotulo, ...competencia.termos]) {
      const termo = normalizar(bruto);
      // O nome da competência serve para localizar, mas só os termos declarados são
      // procurados nos textos: um nome pode ser genérico demais para isso.
      if (termo !== '' && !porTermo.has(termo)) porTermo.set(termo, competencia);
    }
    for (const bruto of competencia.termos) {
      const termo = normalizar(bruto);
      if (termo.length >= 2) termos.push({ termo, primeira: termo.split(' ')[0], id: competencia.id });
    }
  }

  const ignoradas = (dados.expressoesIgnoradas ?? []).map(normalizar).filter((expressao) => expressao !== '');

  /** O texto pronto para a procura, com uma barra no lugar de cada expressão ignorada. */
  function prepararSemIgnoradas(texto: string): string {
    let preparado = prepararParaBusca(texto);
    for (const expressao of ignoradas) preparado = preparado.replaceAll(` ${expressao} `, ' | ');
    return preparado;
  }

  const rotulos = dados.competencias.map((c) => ({ rotulo: c.rotulo, normalizado: normalizar(c.rotulo) }));

  const conteudo = dados.competencias.map((c) => [c.id, c.rotulo, c.area, ...c.termos].join('\u0001')).concat(ignoradas).join('\u0002');

  return {
    versao: dados.versao,
    marca: `${dados.versao}-${dados.competencias.length}-${resumir(conteudo)}`,
    porId: (id) => porId.get(id),
    localizar: (texto) => porTermo.get(normalizar(texto)),

    identificar(texto, extras = []) {
      const preparado = prepararSemIgnoradas(texto);
      const palavras = new Set(preparado.split(' '));
      const encontrados = new Set<string>();
      for (const { termo, primeira, id } of termos) {
        if (palavras.has(primeira) && !encontrados.has(id) && contemTermo(preparado, termo)) encontrados.add(id);
      }
      for (const extra of extras) {
        // O mesmo mínimo dos termos do dicionário: uma letra solta casaria com quase tudo.
        const termo = normalizar(extra.rotulo);
        if (termo.length >= 2 && contemTermo(preparado, termo)) encontrados.add(extra.id);
      }
      return [...encontrados];
    },

    sugerir(texto, limite = 8) {
      const procurado = normalizar(texto);
      if (procurado === '') return [];
      const comecam = rotulos.filter((r) => r.normalizado.startsWith(procurado));
      const contem = rotulos.filter((r) => !r.normalizado.startsWith(procurado) && r.normalizado.includes(procurado));
      return [...comecam, ...contem].slice(0, limite).map((r) => r.rotulo);
    },
  };
}
