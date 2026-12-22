// Cálculo do percentual de match e dos gaps de uma vaga em relação ao currículo.
//
// A nota é a média ponderada de até três partes:
//   competências (60%): quanto do que a vaga pede o currículo tem;
//   cargo (30%): quão parecido o título é com um dos cargos pretendidos;
//   palavras obrigatórias (10%): quantas das palavras exigidas no perfil aparecem na vaga.
// Partes que não se aplicam (sem cargo cadastrado, sem palavras obrigatórias) saem da
// conta e os pesos restantes são redistribuídos.

import type { AnaliseMatch, PerfilBusca } from '../dominio.ts';
import { AREA_DAS_MANUAIS } from './dicionario.ts';
import type { Dicionario } from './dicionario.ts';
import { contemTermo, normalizar, prepararParaBusca, semelhancaDeCargo } from './normalizacao.ts';

export const PESOS = { competencias: 60, cargo: 30, obrigatorias: 10 };

/** Com menos competências identificadas do que isto, a vaga não sustenta uma nota. */
export const MINIMO_DE_COMPETENCIAS = 3;

// Competências comportamentais aparecem em quase todo anúncio e raramente no currículo;
// pesam metade para não derrubar a nota de quem atende ao lado técnico.
const PESO_DA_COMPORTAMENTAL = 0.5;

export interface VagaParaMatch {
  titulo: string;
  /** Descrição completa ou, na falta dela, o trecho da listagem. */
  texto: string | null;
  /** Ids das competências identificadas na vaga. */
  competencias: string[];
  /** `true` quando `texto` é só o trecho da listagem. */
  parcial: boolean;
}

export interface CurriculoParaMatch {
  /** Id -> nome para exibir, incluindo as adicionadas manualmente. */
  competencias: Map<string, string>;
}

function pesoDe(id: string, dicionario: Dicionario): number {
  return dicionario.porId(id)?.area === 'comportamental' ? PESO_DA_COMPORTAMENTAL : 1;
}

function rotuloDe(id: string, dicionario: Dicionario, curriculo: CurriculoParaMatch): string {
  return dicionario.porId(id)?.rotulo ?? curriculo.competencias.get(id) ?? id;
}

export function areaDe(id: string, dicionario: Dicionario): string {
  return dicionario.porId(id)?.area ?? AREA_DAS_MANUAIS;
}

export function calcularMatch(
  vaga: VagaParaMatch,
  curriculo: CurriculoParaMatch,
  perfil: PerfilBusca,
  dicionario: Dicionario,
): AnaliseMatch {
  const atendidas: string[] = [];
  const faltantes: string[] = [];
  let pesoTotal = 0;
  let pesoAtendido = 0;
  for (const id of vaga.competencias) {
    const peso = pesoDe(id, dicionario);
    pesoTotal += peso;
    if (curriculo.competencias.has(id)) {
      pesoAtendido += peso;
      atendidas.push(rotuloDe(id, dicionario, curriculo));
    } else {
      faltantes.push(rotuloDe(id, dicionario, curriculo));
    }
  }
  const suficiente = vaga.competencias.length >= MINIMO_DE_COMPETENCIAS && pesoTotal > 0;
  const notaCompetencias = suficiente ? (pesoAtendido / pesoTotal) * 100 : null;

  const notaCargo =
    perfil.cargos.length > 0
      ? Math.max(...perfil.cargos.map((cargo) => semelhancaDeCargo(vaga.titulo, cargo))) * 100
      : null;

  const textoDaVaga = prepararParaBusca(`${vaga.titulo} ${vaga.texto ?? ''}`);
  const obrigatoriasAtendidas: string[] = [];
  const obrigatoriasFaltantes: string[] = [];
  for (const palavra of perfil.obrigatorias) {
    const normalizada = normalizar(palavra);
    if (normalizada === '') continue;
    (contemTermo(textoDaVaga, normalizada) ? obrigatoriasAtendidas : obrigatoriasFaltantes).push(palavra);
  }
  const totalObrigatorias = obrigatoriasAtendidas.length + obrigatoriasFaltantes.length;
  const notaObrigatorias = totalObrigatorias > 0 ? (obrigatoriasAtendidas.length / totalObrigatorias) * 100 : null;

  let score: number | null = null;
  if (notaCompetencias !== null) {
    const partes: Array<[number, number]> = [[notaCompetencias, PESOS.competencias]];
    if (notaCargo !== null) partes.push([notaCargo, PESOS.cargo]);
    if (notaObrigatorias !== null) partes.push([notaObrigatorias, PESOS.obrigatorias]);
    const somaDosPesos = partes.reduce((soma, [, peso]) => soma + peso, 0);
    score = Math.round(partes.reduce((soma, [nota, peso]) => soma + nota * peso, 0) / somaDosPesos);
  }

  const arredondar = (nota: number | null) => (nota === null ? null : Math.round(nota));
  return {
    score,
    competenciasAtendidas: atendidas,
    competenciasFaltantes: faltantes,
    obrigatoriasAtendidas,
    obrigatoriasFaltantes,
    componentes: {
      competencias: arredondar(notaCompetencias),
      cargo: arredondar(notaCargo),
      obrigatorias: arredondar(notaObrigatorias),
    },
    parcial: vaga.parcial,
  };
}
