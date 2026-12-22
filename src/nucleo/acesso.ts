// Apoio às telas que lidam com a senha do app: confere o que foi digitado antes de enviar, lê
// as recusas que vêm do processo principal e pede o bloqueio. Quem decide de verdade é sempre o
// processo principal; aqui só se evita uma ida e volta para erros que já dá para ver na tela.

import { dicaEntregaASenha } from '../../core/dicaDaSenha.ts';
import { LIMITES_DA_SENHA } from '../textos.ts';
import { enviarPendencias } from './pendencias.ts';

export interface ValoresDaNovaSenha {
  nova: string;
  /** A senha digitada pela segunda vez, para pegar erro de digitação. */
  repetida: string;
  dica: string;
}

export const NOVA_SENHA_VAZIA: ValoresDaNovaSenha = { nova: '', repetida: '', dica: '' };

/** Letras com acento contam como um caractere só, como no processo principal. */
const tamanho = (texto: string): number => [...texto.normalize('NFC')].length;

/**
 * Explica o que impede a senha nova de ser aceita, ou devolve `null` quando está tudo certo.
 * São as mesmas regras do processo principal, mais a comparação entre as duas digitações.
 */
export function problemaDaNovaSenha({ nova, repetida, dica }: ValoresDaNovaSenha): string | null {
  if (nova === '') return 'Digite a nova senha.';
  if (tamanho(nova) < LIMITES_DA_SENHA.minimo) return `A senha precisa ter pelo menos ${LIMITES_DA_SENHA.minimo} caracteres.`;
  if (tamanho(nova) > LIMITES_DA_SENHA.maximo) return `A senha pode ter no máximo ${LIMITES_DA_SENHA.maximo} caracteres.`;
  if (repetida === '') return 'Digite a senha mais uma vez, no campo "Repetir a senha".';
  if (nova !== repetida) return 'As duas senhas não são iguais. Digite de novo.';

  const lembrete = dica.trim();
  if (tamanho(lembrete) > LIMITES_DA_SENHA.dica) return `A dica pode ter no máximo ${LIMITES_DA_SENHA.dica} caracteres.`;
  if (lembrete !== '' && dicaEntregaASenha(lembrete, nova)) return 'A dica não pode conter a senha.';
  return null;
}

/**
 * Bloqueia o app na hora. Antes, o que as telas ainda esperavam para gravar é enviado: quando o
 * bloqueio dá certo, o processo principal recarrega a janela, e o que estivesse esperando nesta
 * página se perderia.
 */
export async function bloquearApp(): Promise<void> {
  await enviarPendencias();
  await window.jobhunter.bloquearAgora();
}

/** Nome com que o processo principal marca as recusas escritas para a pessoa ler (ver core/acesso.ts). */
const MARCA_DA_RECUSA = 'ErroDeAcesso: ';

/**
 * Texto de uma recusa do processo principal, quando ela foi escrita para a pessoa ler ("A senha
 * atual não confere…"). O erro chega com um prefixo técnico do Electron; só interessa o que vem
 * depois da marca. Qualquer outro erro é falha do app, e aí vale a mensagem `padrao`.
 */
export function mensagemDaRecusa(erro: unknown, padrao: string): string {
  const texto = erro instanceof Error ? erro.message : '';
  const inicio = texto.indexOf(MARCA_DA_RECUSA);
  if (inicio < 0) return padrao;
  return texto.slice(inicio + MARCA_DA_RECUSA.length).trim() || padrao;
}
