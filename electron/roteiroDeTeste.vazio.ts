// Substituto de roteiroDeTeste.ts no pacote de distribuição (`npm run dist`):
// as mesmas funções, sem nenhum código de automação. Assim o instalador não leva
// nada que execute scripts na janela ou use o protocolo de depuração.

import type { BrowserWindow } from 'electron';

export function prepararRoteiroDeTeste(): void {}

export function emRoteiroDeTeste(): boolean {
  return false;
}

export function prepararReinicioEmRoteiro(): void {}

export function executarRoteiroSePedido(_janela: BrowserWindow): void {}
