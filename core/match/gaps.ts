// Análise de gaps do cargo pretendido: o que o conjunto das vagas encontradas pede,
// comparado com o que o currículo tem.

import type { AnaliseDeGaps, ItemDeGap } from '../dominio.ts';
import type { Dicionario } from './dicionario.ts';
import { areaDe, MINIMO_DE_COMPETENCIAS } from './score.ts';

export interface VagaParaGaps {
  /** Ids das competências identificadas na vaga. */
  competencias: string[];
  score: number | null;
}

const MAXIMO_DE_ITENS = 40;

export function analisarGaps(
  vagas: VagaParaGaps[],
  /** Id -> nome das competências do currículo; `null` quando não há currículo. */
  curriculo: Map<string, string> | null,
  dicionario: Dicionario,
): AnaliseDeGaps {
  const analisadas = vagas.filter((vaga) => vaga.competencias.length >= MINIMO_DE_COMPETENCIAS);
  if (analisadas.length === 0) {
    return { vagasAnalisadas: 0, cobertura: null, matchMedio: null, competencias: [] };
  }

  const contagem = new Map<string, number>();
  for (const vaga of analisadas) {
    for (const id of new Set(vaga.competencias)) contagem.set(id, (contagem.get(id) ?? 0) + 1);
  }

  const itens: Array<ItemDeGap & { id: string }> = [...contagem.entries()].map(([id, quantidade]) => ({
    id,
    rotulo: dicionario.porId(id)?.rotulo ?? curriculo?.get(id) ?? id,
    area: areaDe(id, dicionario),
    vagas: quantidade,
    percentual: Math.round((quantidade / analisadas.length) * 100),
    noCurriculo: curriculo?.has(id) ?? false,
  }));
  itens.sort((a, b) => b.vagas - a.vagas || a.rotulo.localeCompare(b.rotulo, 'pt-BR'));

  // Cobertura: quanto da demanda total (cada competência pesa pelo número de vagas que
  // a pedem) o currículo atende.
  let cobertura: number | null = null;
  if (curriculo) {
    const demanda = itens.reduce((soma, item) => soma + item.vagas, 0);
    const atendida = itens.reduce((soma, item) => soma + (item.noCurriculo ? item.vagas : 0), 0);
    cobertura = demanda > 0 ? Math.round((atendida / demanda) * 100) : null;
  }

  const notas = analisadas.map((vaga) => vaga.score).filter((nota): nota is number => nota !== null);
  const matchMedio = notas.length > 0 ? Math.round(notas.reduce((a, b) => a + b, 0) / notas.length) : null;

  return {
    vagasAnalisadas: analisadas.length,
    cobertura,
    matchMedio,
    competencias: itens.slice(0, MAXIMO_DE_ITENS).map(({ id: _id, ...item }) => item),
  };
}
