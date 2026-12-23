import type { ApiJobHunter } from '../electron/api.ts';

declare global {
  /** Versão do app (a do package.json), escrita na interface pelo Vite. */
  const __VERSAO_DO_APP__: string;

  interface Window {
    /** Funções expostas pelo preload do Electron. */
    jobhunter: ApiJobHunter;
  }
}
