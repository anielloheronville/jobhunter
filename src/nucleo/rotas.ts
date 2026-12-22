// Navegação por endereço ("#/vagas", "#/vagas/12"). A tela atual é sempre a que o endereço diz.

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { Rota } from '../../core/dominio.ts';

export const ROTAS: readonly Rota[] = ['inicio', 'alertas', 'vagas', 'gaps', 'curriculo', 'perfil', 'configuracoes'];

export const ROTA_INICIAL: Rota = 'inicio';

export interface Endereco {
  rota: Rota;
  /** Parte depois da rota, por exemplo o identificador da vaga em "#/vagas/12". */
  parametro: string | null;
}

function interpretar(hash: string): Endereco | null {
  const [nome, parametro] = hash
    .replace(/^#\/?/, '')
    .split('/')
    .filter((parte) => parte !== '');
  const rota = ROTAS.find((conhecida) => conhecida === nome);
  if (!rota) return null;

  if (!parametro) return { rota, parametro: null };
  try {
    return { rota, parametro: decodeURIComponent(parametro) };
  } catch {
    return { rota, parametro: null };
  }
}

/** Monta o endereço de uma tela: `enderecoDe('vagas', 12)` -> "#/vagas/12". */
export function enderecoDe(rota: Rota, parametro?: string | number | null): string {
  const complemento = parametro === undefined || parametro === null ? '' : `/${encodeURIComponent(String(parametro))}`;
  return `#/${rota}${complemento}`;
}

export function navegar(rota: Rota, parametro?: string | number | null): void {
  const destino = enderecoDe(rota, parametro);
  if (window.location.hash !== destino) window.location.hash = destino;
}

/** Rota indicada pelo endereço neste instante; endereço vazio ou desconhecido conta como a tela inicial. */
export function rotaDoEndereco(): Rota {
  return interpretar(window.location.hash)?.rota ?? ROTA_INICIAL;
}

function assinar(avisar: () => void): () => void {
  window.addEventListener('hashchange', avisar);
  return () => window.removeEventListener('hashchange', avisar);
}

function lerHash(): string {
  return window.location.hash;
}

/** Tela indicada pelo endereço atual. Endereço vazio ou desconhecido é trocado por "#/inicio". */
export function useEndereco(): Endereco {
  const hash = useSyncExternalStore(assinar, lerHash);
  const endereco = useMemo(() => interpretar(hash), [hash]);

  useEffect(() => {
    if (!endereco) window.location.replace(enderecoDe(ROTA_INICIAL));
  }, [endereco]);

  return endereco ?? { rota: ROTA_INICIAL, parametro: null };
}
