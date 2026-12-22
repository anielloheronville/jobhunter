// Filtro da tela de Vagas. Fica guardado fora da tela para sobreviver à troca de telas e
// para outras telas poderem abrir a lista já filtrada (por exemplo, "Vagas novas" no Início).

import type { FiltroDeVagas, Modalidade, Plataforma, StatusVaga } from '../../core/dominio.ts';

/**
 * "ativas" é o padrão do motor: todos os status, menos as ignoradas.
 * "sem-candidatura" são as vagas em que a pessoa ainda pode se candidatar: novas, visualizadas
 * e salvas. É o conjunto que o indicador "Acima do seu limite" do Início conta.
 */
export type FiltroDeStatus = 'ativas' | 'sem-candidatura' | StatusVaga;

const STATUS_SEM_CANDIDATURA: StatusVaga[] = ['nova', 'visualizada', 'salva'];

export interface FiltroDaTela {
  texto: string;
  status: FiltroDeStatus;
  modalidades: Modalidade[];
  plataformas: Plataforma[];
  /** 0 significa "qualquer match". */
  scoreMinimo: number;
  ordenarPor: 'match' | 'data';
}

export const FILTRO_PADRAO: FiltroDaTela = {
  texto: '',
  status: 'ativas',
  modalidades: [],
  plataformas: [],
  scoreMinimo: 0,
  ordenarPor: 'match',
};

let guardado: FiltroDaTela = FILTRO_PADRAO;

/** Avisados quando outra parte do app prepara um filtro; a tela de Vagas, se estiver aberta, é um deles. */
const interessados = new Set<() => void>();

export function filtroGuardado(): FiltroDaTela {
  return guardado;
}

export function guardarFiltro(filtro: FiltroDaTela): void {
  guardado = filtro;
}

/**
 * Define o filtro com que a tela de Vagas vai abrir: o padrão mais o que for informado
 * (`{}` limpa tudo). Se a tela já estiver aberta, ela passa a usar esse filtro na hora.
 */
export function prepararFiltroDeVagas(parcial: Partial<FiltroDaTela>): void {
  guardado = { ...FILTRO_PADRAO, ...parcial };
  for (const avisar of [...interessados]) avisar();
}

/**
 * Chama `ouvinte` sempre que um filtro é preparado por `prepararFiltroDeVagas`. A tela de Vagas
 * só lê o filtro guardado ao abrir; com isto ela o reaplica também quando já está aberta.
 * Devolve a função que cancela a inscrição.
 */
export function aoPrepararFiltroDeVagas(ouvinte: () => void): () => void {
  interessados.add(ouvinte);
  return () => {
    interessados.delete(ouvinte);
  };
}

/** Quantos filtros além do texto e do status estão em uso. */
export function contarFiltrosExtras(filtro: FiltroDaTela): number {
  return (
    (filtro.modalidades.length > 0 ? 1 : 0) + (filtro.plataformas.length > 0 ? 1 : 0) + (filtro.scoreMinimo > 0 ? 1 : 0)
  );
}

export function filtroEstaNoPadrao(filtro: FiltroDaTela): boolean {
  return filtro.texto.trim() === '' && filtro.status === 'ativas' && contarFiltrosExtras(filtro) === 0;
}

/** Converte o filtro da tela para o formato que o motor entende, sem campos vazios. */
export function paraFiltroDaApi(filtro: FiltroDaTela): FiltroDeVagas {
  const resultado: FiltroDeVagas = { ordenarPor: filtro.ordenarPor };
  const texto = filtro.texto.trim();
  if (texto !== '') resultado.texto = texto;
  if (filtro.status === 'sem-candidatura') resultado.status = [...STATUS_SEM_CANDIDATURA];
  else if (filtro.status !== 'ativas') resultado.status = [filtro.status];
  if (filtro.modalidades.length > 0) resultado.modalidades = filtro.modalidades;
  if (filtro.plataformas.length > 0) resultado.plataformas = filtro.plataformas;
  if (filtro.scoreMinimo > 0) resultado.scoreMinimo = filtro.scoreMinimo;
  return resultado;
}
