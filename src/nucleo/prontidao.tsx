// Controle do atributo `data-pronto` do elemento raiz, usado pelos testes automatizados
// para saber quando a tela atual terminou a primeira carga de dados.
//
// Cada parte da tela que carrega dados chama `useTelaPronta(carregou)`. A tela está pronta
// quando todas as partes que se registraram para o endereço atual terminaram.

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

interface Registro {
  /** Endereço para o qual o registro vale; registros de outro endereço são ignorados. */
  chave: string;
  pronto: boolean;
}

interface ValorDoContexto {
  chave: string;
  marcar: (id: string, chave: string, pronto: boolean | null) => void;
}

const Contexto = createContext<ValorDoContexto | null>(null);

export interface Prontidao {
  /** `true` quando a tela do endereço atual terminou a primeira carga. */
  pronto: boolean;
  valor: ValorDoContexto;
}

/** Usado uma vez, no topo do app. `chave` identifica o endereço atual (por exemplo "vagas/12"). */
export function useProntidao(chave: string): Prontidao {
  const [registros, setRegistros] = useState<ReadonlyMap<string, Registro>>(() => new Map());

  const marcar = useCallback((id: string, chaveDoRegistro: string, pronto: boolean | null) => {
    setRegistros((anteriores) => {
      const atual = anteriores.get(id);
      if (pronto === null) {
        if (!atual) return anteriores;
        const semEle = new Map(anteriores);
        semEle.delete(id);
        return semEle;
      }
      if (atual && atual.chave === chaveDoRegistro && atual.pronto === pronto) return anteriores;
      return new Map(anteriores).set(id, { chave: chaveDoRegistro, pronto });
    });
  }, []);

  let algum = false;
  let todos = true;
  for (const registro of registros.values()) {
    if (registro.chave !== chave) continue;
    algum = true;
    if (!registro.pronto) todos = false;
  }

  const valor = useMemo(() => ({ chave, marcar }), [chave, marcar]);
  return { pronto: algum && todos, valor };
}

export function ProvedorDeProntidao({ valor, children }: { valor: ValorDoContexto; children: ReactNode }) {
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

/** Informa se esta parte da tela já terminou a primeira carga de dados. */
export function useTelaPronta(pronto: boolean): void {
  const contexto = useContext(Contexto);
  const id = useId();
  const chave = contexto?.chave;
  const marcar = contexto?.marcar;

  useEffect(() => {
    if (marcar && chave !== undefined) marcar(id, chave, pronto);
  }, [marcar, chave, id, pronto]);

  useEffect(() => {
    if (!marcar) return undefined;
    return () => marcar(id, '', null);
  }, [marcar, id]);
}
