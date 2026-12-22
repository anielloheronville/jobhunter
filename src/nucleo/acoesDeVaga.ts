// Ações sobre uma vaga usadas em mais de uma tela (Início, Alertas e Vagas), sempre com
// retorno para a pessoa: confirmação quando dá certo, explicação quando não dá.

import { useCallback, useMemo } from 'react';
import type { FonteDeCursos, Plataforma, StatusVaga } from '../../core/dominio.ts';
import { normalizar as normalizarComoOMotor } from '../../core/match/normalizacao.ts';
import { NOME_DA_FONTE } from '../textos.ts';
import { useAvisar } from './avisos.tsx';

interface VagaAlvo {
  id: number;
  status: StatusVaga;
}

/**
 * Explicação do botão "Salvar" desabilitado. A vaga tem um status só: salvar uma vaga com
 * candidatura registrada apagaria essa marcação, e ela já está guardada entre as candidaturas.
 */
export const MOTIVO_DE_NAO_SALVAR = 'Esta vaga já está guardada nas suas candidaturas enviadas.';

function mensagemDaMudanca(anterior: StatusVaga, novo: StatusVaga): string {
  // O status é um só: qualquer outra marcação em uma vaga com candidatura registrada a desfaz.
  const tinhaCandidatura = anterior === 'candidatado';
  switch (novo) {
    case 'salva':
      return tinhaCandidatura
        ? 'Vaga salva. A marcação de candidatura enviada foi retirada.'
        : 'Vaga salva. Ela fica guardada em Vagas, no filtro "Salvas".';
    case 'candidatado':
      return 'Candidatura registrada. Boa sorte!';
    case 'ignorada':
      // A vaga ignorada sai do Início e da lista de Vagas (fica só no filtro "Ignoradas"), mas o
      // alerta dela não é apagado: continua na Central de Alertas, já marcado como lido.
      return `${
        tinhaCandidatura ? 'Vaga ignorada, e a marcação de candidatura enviada foi retirada.' : 'Vaga ignorada.'
      } Ela sai do Início e da lista de Vagas. O alerta dela, se houver, continua em Alertas.`;
    default:
      if (anterior === 'salva') return 'Vaga retirada das salvas.';
      if (anterior === 'candidatado') return 'Marcação de candidatura desfeita.';
      if (anterior === 'ignorada') return 'Vaga de volta às suas listas.';
      return 'Vaga atualizada.';
  }
}

export interface AcoesDeVaga {
  /** Abre a vaga original no navegador. Devolve `false` se não foi possível. */
  abrir: (id: number, plataforma?: Plataforma) => Promise<boolean>;
  /**
   * Abre o link que a pessoa informou ao colar a vaga, quando ele é de um site que o app não
   * conhece. Só depois de ela ver o endereço inteiro e confirmar.
   */
  abrirLinkColado: (id: number) => Promise<boolean>;
  /** Muda o status e oferece "Desfazer". Devolve `false` se não foi possível. */
  definirStatus: (vaga: VagaAlvo, status: StatusVaga) => Promise<boolean>;
}

/**
 * @param aposMudar Chamado depois de cada mudança de status (inclusive ao desfazer), para a
 * tela reler os dados sem depender só do aviso do processo principal.
 */
export function useAcoesDeVaga(aposMudar?: () => void): AcoesDeVaga {
  const avisar = useAvisar();

  const abrir = useCallback(
    async (id: number, plataforma?: Plataforma) => {
      try {
        const abriu = await window.jobhunter.abrirVaga(id, plataforma);
        if (!abriu) {
          avisar({
            tipo: 'erro',
            mensagem: 'O link desta vaga não pôde ser aberto. Ela pode ter saído do ar na plataforma.',
          });
        }
        return abriu;
      } catch {
        avisar({ tipo: 'erro', mensagem: 'Não foi possível abrir a vaga no navegador. Tente de novo.' });
        return false;
      }
    },
    [avisar],
  );

  const abrirLinkColado = useCallback(
    async (id: number) => {
      const abriu = await window.jobhunter.abrirLinkDaVagaColada(id).catch(() => false);
      if (!abriu) avisar({ tipo: 'erro', mensagem: 'Não foi possível abrir o link desta vaga no navegador. Tente de novo.' });
      return abriu;
    },
    [avisar],
  );

  const definirStatus = useCallback(
    async (vaga: VagaAlvo, status: StatusVaga) => {
      const anterior = vaga.status;
      if (anterior === status) return true;
      try {
        await window.jobhunter.definirStatusDaVaga(vaga.id, status);
      } catch {
        avisar({ tipo: 'erro', mensagem: 'Não foi possível atualizar esta vaga. Tente de novo em instantes.' });
        return false;
      }

      aposMudar?.();
      avisar({
        tipo: 'sucesso',
        mensagem: mensagemDaMudanca(anterior, status),
        acao: {
          rotulo: 'Desfazer',
          executar: () => {
            window.jobhunter.definirStatusDaVaga(vaga.id, anterior).then(
              () => aposMudar?.(),
              () => avisar({ tipo: 'erro', mensagem: 'Não foi possível desfazer. Tente de novo.' }),
            );
          },
        },
      });
      return true;
    },
    [avisar, aposMudar],
  );

  return useMemo(() => ({ abrir, abrirLinkColado, definirStatus }), [abrir, abrirLinkColado, definirStatus]);
}

/** Devolve a função que abre, no navegador, uma busca de cursos sobre uma competência. */
export function useAbrirCursos(): (competencia: string, fonte: FonteDeCursos) => void {
  const avisar = useAvisar();

  return useCallback(
    (competencia: string, fonte: FonteDeCursos) => {
      const falhou = () =>
        avisar({
          tipo: 'erro',
          mensagem: `Não foi possível abrir a busca de cursos (${NOME_DA_FONTE[fonte]}). Tente de novo.`,
        });
      window.jobhunter.abrirCursos(competencia, fonte).then((abriu) => {
        if (!abriu) falhou();
      }, falhou);
    },
    [avisar],
  );
}

/**
 * Mensagem para quando o motor não aceita uma competência nova. Ele recusa nomes de uma letra
 * só que não conhece ("X"), e nesse caso tentar de novo não adianta: é preciso outro nome.
 */
export function explicarFalhaAoAdicionar(rotulo: string): string {
  // A mesma conta do motor: o que sobra do nome sem acentos, espaços e sinais.
  const curto = normalizarComoOMotor(rotulo).replace(/ /g, '').length < 2;
  return curto
    ? `"${rotulo}" é curto demais para o app reconhecer nas vagas. Escreva um nome com pelo menos duas letras, por exemplo "Linguagem R".`
    : `Não foi possível adicionar "${rotulo}" ao seu currículo. Tente de novo.`;
}

/**
 * Devolve a função que acrescenta uma competência ao currículo (o atalho "Já tenho").
 * As telas se atualizam quando o processo principal avisa que o currículo mudou.
 */
export function useAdicionarCompetencia(): (rotulo: string) => Promise<boolean> {
  const avisar = useAvisar();

  return useCallback(
    async (rotulo: string) => {
      try {
        await window.jobhunter.adicionarCompetencia(rotulo);
      } catch {
        avisar({ tipo: 'erro', mensagem: explicarFalhaAoAdicionar(rotulo) });
        return false;
      }
      avisar({ tipo: 'sucesso', mensagem: `"${rotulo}" agora faz parte das suas competências.` });
      return true;
    },
    [avisar],
  );
}
