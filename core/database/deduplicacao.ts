// A mesma vaga costuma aparecer em mais de uma plataforma. A chave de deduplicação
// junta empresa, título e cidade normalizados; anúncios com a mesma chave são tratados
// como uma vaga só, com várias origens.

import type { Vaga } from '../adapters/tipos.ts';
import { normalizar } from '../match/normalizacao.ts';

// Nomes que não identificam uma empresa: duas vagas "confidenciais" com o mesmo título
// podem ser de empresas diferentes, então não são unificadas entre plataformas.
const EMPRESAS_SEM_IDENTIFICACAO = new Set(['', 'confidencial', 'empresa confidencial', 'empresa nao informada', 'sigiloso']);

// Textos que os sites escrevem no lugar da cidade quando a vaga é remota ou não tem endereço.
const LOCAL_QUE_NAO_E_CIDADE = /\b(?:home office|remot[oa]|teletrabalho|anywhere|todo o brasil|qualquer lugar|nao informad[oa])\b|^brasil$/;

/**
 * "São Paulo / SP" e "São Paulo / São Paulo" -> "sao paulo". "100% Home Office", "Remoto" e
 * parecidos viram cidade vazia, como a vaga remota que outra plataforma publica sem local.
 */
export function cidadeNormalizada(local: string | null): string {
  if (!local) return '';
  const cidade = normalizar(local.split('/')[0]);
  return LOCAL_QUE_NAO_E_CIDADE.test(cidade) ? '' : cidade;
}

export function chaveDeDeduplicacao(vaga: Pick<Vaga, 'plataforma' | 'idExterno' | 'empresa' | 'titulo' | 'local'>): string {
  const empresa = normalizar(vaga.empresa);
  if (EMPRESAS_SEM_IDENTIFICACAO.has(empresa)) return `${vaga.plataforma}#${vaga.idExterno}`;
  return [empresa, normalizar(vaga.titulo), cidadeNormalizada(vaga.local)].join('|');
}
