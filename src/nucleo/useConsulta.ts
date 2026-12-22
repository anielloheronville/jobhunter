// Leitura de dados do motor local, com recarga automática.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { AssuntoDeMudanca } from '../../core/dominio.ts';
import { assinarMudancas } from './eventos.ts';

export interface Consulta<T> {
  /** Últimos dados recebidos. Continuam disponíveis enquanto uma recarga acontece. */
  dados: T | undefined;
  /** `true` só na primeira carga, enquanto ainda não há dados nem erro para mostrar. */
  carregando: boolean;
  /** `true` enquanto uma recarga acontece com os dados anteriores ainda na tela. */
  atualizando: boolean;
  /** Mensagem pronta para exibir quando a última leitura falhou. */
  erro: string | null;
  recarregar: () => void;
  /** Troca os dados na hora, por exemplo pela resposta de uma ação que já devolve o valor novo. */
  definir: (dados: T) => void;
}

interface Estado<T> {
  dados: T | undefined;
  erro: string | null;
  /** Já houve uma resposta (com dados ou com erro). */
  respondeu: boolean;
  emCurso: boolean;
}

const MENSAGEM_DE_ERRO = 'Não foi possível carregar estas informações.';

/** Vários avisos seguidos (comuns durante uma busca) viram uma única recarga. */
const ESPERA_ENTRE_AVISOS_MS = 120;

/**
 * Carrega dados com `funcao` e recarrega sempre que o processo principal avisa que um dos
 * `assuntos` mudou, ou quando alguma das `dependencias` muda. Durante a recarga os dados
 * anteriores continuam visíveis, para a tela não piscar.
 */
export function useConsulta<T>(
  funcao: () => Promise<T>,
  assuntos: readonly AssuntoDeMudanca[],
  dependencias: readonly unknown[] = [],
): Consulta<T> {
  const [estado, setEstado] = useState<Estado<T>>({
    dados: undefined,
    erro: null,
    respondeu: false,
    emCurso: true,
  });

  // A função e os assuntos costumam ser recriados a cada desenho da tela; as referências
  // guardam sempre a versão mais recente sem disparar recargas.
  const funcaoAtual = useRef(funcao);
  const assuntosAtuais = useRef(assuntos);
  useLayoutEffect(() => {
    funcaoAtual.current = funcao;
    assuntosAtuais.current = assuntos;
  });

  const controle = useRef({
    montado: false,
    /** Muda quando as respostas em andamento deixam de valer (dependências novas, `definir`). */
    versao: 0,
    emCurso: false,
    /** Chegou um pedido de recarga enquanto outro estava em andamento. */
    pendente: false,
    temporizador: undefined as number | undefined,
  });

  const carregar = useCallback(() => {
    const atual = controle.current;
    if (!atual.montado) return;
    if (atual.emCurso) {
      atual.pendente = true;
      return;
    }

    atual.emCurso = true;
    const versao = atual.versao;
    setEstado((anterior) => (anterior.emCurso ? anterior : { ...anterior, emCurso: true }));

    const concluir = (aplicar: (anterior: Estado<T>) => Estado<T>) => {
      atual.emCurso = false;
      if (!atual.montado) return;
      if (versao === atual.versao) setEstado(aplicar);
      if (atual.pendente || versao !== atual.versao) {
        atual.pendente = false;
        carregar();
      }
    };

    let promessa: Promise<T>;
    try {
      promessa = funcaoAtual.current();
    } catch (erro) {
      promessa = Promise.reject(erro);
    }

    promessa.then(
      (dados) => concluir(() => ({ dados, erro: null, respondeu: true, emCurso: false })),
      () => concluir((anterior) => ({ ...anterior, erro: MENSAGEM_DE_ERRO, respondeu: true, emCurso: false })),
    );
  }, []);

  // Primeira carga e recarga quando as dependências mudam.
  useEffect(() => {
    const atual = controle.current;
    atual.montado = true;
    atual.versao += 1;
    carregar();
    return () => {
      atual.montado = false;
      window.clearTimeout(atual.temporizador);
      atual.temporizador = undefined;
    };
    // As dependências são informadas por quem usa o hook, por isso a lista é montada aqui.
  }, [carregar, ...dependencias]);

  // Recarga quando o processo principal avisa que algo mudou.
  useEffect(() => {
    const atual = controle.current;
    return assinarMudancas((assunto) => {
      if (!assuntosAtuais.current.includes(assunto)) return;
      if (atual.temporizador !== undefined) return;
      atual.temporizador = window.setTimeout(() => {
        atual.temporizador = undefined;
        carregar();
      }, ESPERA_ENTRE_AVISOS_MS);
    });
  }, [carregar]);

  const definir = useCallback((dados: T) => {
    controle.current.versao += 1;
    setEstado({ dados, erro: null, respondeu: true, emCurso: false });
  }, []);

  return useMemo(
    () => ({
      dados: estado.dados,
      carregando: !estado.respondeu,
      atualizando: estado.emCurso && estado.respondeu,
      erro: estado.erro,
      recarregar: carregar,
      definir,
    }),
    [estado, carregar, definir],
  );
}
