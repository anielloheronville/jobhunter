import type { ApiJobHunter } from '../electron/api.ts';

declare global {
  interface Window {
    /** Funções expostas pelo preload do Electron. */
    jobhunter: ApiJobHunter;
  }
}
