// Avisos de mudança vindos do processo principal.
//
// Várias partes da tela querem saber quando os dados mudam. Em vez de cada uma abrir a sua
// própria inscrição no processo principal, todas compartilham uma só, aberta aqui.

import type { AssuntoDeMudanca } from '../../core/dominio.ts';

type Ouvinte = (assunto: AssuntoDeMudanca) => void;

const ouvintes = new Set<Ouvinte>();
let cancelarInscricao: (() => void) | null = null;

/** Chama `ouvinte` a cada mudança de dados. Devolve a função que cancela a inscrição. */
export function assinarMudancas(ouvinte: Ouvinte): () => void {
  ouvintes.add(ouvinte);
  if (!cancelarInscricao) {
    cancelarInscricao = window.jobhunter.aoMudar((assunto) => {
      for (const atual of [...ouvintes]) atual(assunto);
    });
  }

  return () => {
    ouvintes.delete(ouvinte);
    if (ouvintes.size === 0 && cancelarInscricao) {
      cancelarInscricao();
      cancelarInscricao = null;
    }
  };
}
