// Dados que a barra lateral e várias telas usam ao mesmo tempo. São lidos uma vez só, no
// topo do app, e compartilhados por contexto.

import { createContext, useContext } from 'react';
import type { Configuracoes, EstadoBusca, EstadoDaAtualizacao, EstadoDoAcesso, ResumoGeral } from '../../core/dominio.ts';
import type { Consulta } from './useConsulta.ts';

export interface DadosDoApp {
  resumo: Consulta<ResumoGeral>;
  busca: Consulta<EstadoBusca>;
  /** Versão em uso e o andamento da versão nova, quando há uma. */
  atualizacao: Consulta<EstadoDaAtualizacao>;
  configuracoes: Configuracoes;
  /** Troca as configurações em uso pela resposta de `salvarConfiguracoes`. */
  definirConfiguracoes: (configuracoes: Configuracoes) => void;
  /** Pede uma busca agora. Avisa a pessoa se faltar algo (por exemplo, o cargo pretendido). */
  iniciarBusca: () => void;
  /** `true` entre o clique em "Buscar agora" e a confirmação de que a busca começou. */
  iniciandoBusca: boolean;
  /** Situação da senha do app. Aqui o app está sempre aberto; interessa saber se há senha. */
  acesso: EstadoDoAcesso;
  /** Troca a situação em uso pela resposta de `definirSenha` ou `removerSenha`. */
  definirAcesso: (acesso: EstadoDoAcesso) => void;
}

const Contexto = createContext<DadosDoApp | null>(null);

export const ProvedorDeDados = Contexto.Provider;

export function useDadosDoApp(): DadosDoApp {
  const dados = useContext(Contexto);
  if (!dados) throw new Error('useDadosDoApp precisa estar dentro de ProvedorDeDados');
  return dados;
}
