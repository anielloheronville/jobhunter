// A mesma vaga costuma aparecer em mais de uma plataforma. A chave de deduplicação
// junta empresa, título e cidade normalizados; anúncios com a mesma chave são tratados
// como uma vaga só, com várias origens. A vaga colada pela pessoa pode vir sem a empresa ou a
// cidade, e então é reconhecida pelo texto.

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

export const empresaIdentificada = (empresa: string): boolean => !EMPRESAS_SEM_IDENTIFICACAO.has(normalizar(empresa));

/** Chave que só este anúncio tem: a de quem não pode ser reconhecido pela empresa. */
export const chaveDoAnuncio = ({ plataforma, idExterno }: Pick<Vaga, 'plataforma' | 'idExterno'>): string => `${plataforma}#${idExterno}`;

export function chaveDeDeduplicacao(vaga: Pick<Vaga, 'plataforma' | 'idExterno' | 'empresa' | 'titulo' | 'local'>): string {
  if (!empresaIdentificada(vaga.empresa)) return chaveDoAnuncio(vaga);
  // Na Himalayas toda vaga é remota, e o local são os países de quem pode se candidatar ("Brasil,
  // Portugal"): não é a cidade da vaga.
  const cidade = vaga.plataforma === 'himalayas' ? '' : cidadeNormalizada(vaga.local);
  return [normalizar(vaga.empresa), normalizar(vaga.titulo), cidade].join('|');
}

// --- Comparação de textos ----------------------------------------------------------

const PALAVRAS_POR_TRECHO = 3;
/** Com menos trechos do que isto (umas vinte palavras), só textos iguais são o mesmo anúncio. */
const MINIMO_DE_TRECHOS = 20;
/**
 * Parte do texto mais curto que precisa estar no outro. A folga é para o que muda entre duas
 * cópias do mesmo anúncio, como "publicada há 3 dias" e o número de candidaturas.
 */
const PARTE_EM_COMUM = 0.8;

/** Sequências de três palavras do texto, sem repetição. */
function trechosDe(textoNormalizado: string): Set<string> {
  const palavras = textoNormalizado.split(' ');
  const trechos = new Set<string>();
  for (let inicio = 0; inicio + PALAVRAS_POR_TRECHO <= palavras.length; inicio++) {
    trechos.add(palavras.slice(inicio, inicio + PALAVRAS_POR_TRECHO).join(' '));
  }
  return trechos;
}

/**
 * Diz se dois textos são cópias do mesmo anúncio, ainda que uma delas esteja incompleta ou traga
 * junto o cabeçalho e o rodapé da página de onde saiu.
 */
export function mesmoAnuncio(a: string, b: string): boolean {
  const [textoA, textoB] = [normalizar(a), normalizar(b)];
  if (textoA === textoB) return true;
  const [menor, maior] = [trechosDe(textoA), trechosDe(textoB)].sort((x, y) => x.size - y.size);
  if (menor.size < MINIMO_DE_TRECHOS) return false;
  let emComum = 0;
  for (const trecho of menor) if (maior.has(trecho)) emComum++;
  return emComum / menor.size >= PARTE_EM_COMUM;
}
