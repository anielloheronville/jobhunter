import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import { CANAL_DE_CHAMADA, CANAL_DE_MUDANCA, CANAL_DE_NAVEGACAO, FUNCOES_PERMITIDAS } from './api.ts';
import type { ApiJobHunter } from './api.ts';

// Cada função da API vira uma chamada ao processo principal, que confere o nome
// contra a mesma lista antes de executar.
const chamadas = Object.fromEntries(
  FUNCOES_PERMITIDAS.map((nome) => [nome, (...argumentos: unknown[]) => ipcRenderer.invoke(CANAL_DE_CHAMADA, nome, argumentos)]),
);

function inscrever<T>(canal: string) {
  return (ouvinte: (valor: T) => void): (() => void) => {
    const tratador = (_evento: IpcRendererEvent, valor: T) => ouvinte(valor);
    ipcRenderer.on(canal, tratador);
    return () => ipcRenderer.removeListener(canal, tratador);
  };
}

const api = {
  ...chamadas,
  aoMudar: inscrever(CANAL_DE_MUDANCA),
  aoNavegar: inscrever(CANAL_DE_NAVEGACAO),
} as unknown as ApiJobHunter;

contextBridge.exposeInMainWorld('jobhunter', api);
