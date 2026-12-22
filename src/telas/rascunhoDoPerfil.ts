// Alterações ainda não salvas de Vagas em Vista. Ficam guardadas fora da tela para não se
// perderem se a pessoa visitar outra tela antes de salvar.

import type { PerfilBusca, PlataformaDeBusca } from '../../core/dominio.ts';
import { LISTA_DE_PLATAFORMAS } from '../textos.ts';

let guardado: PerfilBusca | null = null;

export function rascunhoDoPerfil(): PerfilBusca | null {
  return guardado;
}

export function guardarRascunhoDoPerfil(rascunho: PerfilBusca | null): void {
  guardado = rascunho;
}

/**
 * Leva para o rascunho as fontes que a pessoa acabou de ligar em outra tela. Sem isto, salvar
 * depois um rascunho mais antigo as desligaria de novo sem ela perceber.
 */
export function ligarNoRascunhoDoPerfil(plataformas: readonly PlataformaDeBusca[]): void {
  if (!guardado) return;
  const ligadas = new Set([...guardado.plataformas, ...plataformas]);
  guardado = { ...guardado, plataformas: LISTA_DE_PLATAFORMAS.filter((plataforma) => ligadas.has(plataforma)) };
}
