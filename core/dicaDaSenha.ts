// A regra da dica da senha do app. Vale dos dois lados: no processo principal, que decide
// (core/acesso.ts), e na interface, que avisa antes de enviar (src/nucleo/acesso.ts). Fica em um
// arquivo só, sem depender do Node, para as duas conferências nunca dizerem coisas diferentes.

/**
 * Com menos letras e números do que isto, a senha é feita quase só de símbolos. Compará-la sem
 * eles barraria dicas inocentes: a senha "1!!!!!" recusaria qualquer dica que tivesse um "1".
 */
const MINIMO_PARA_COMPARAR_SEM_SIMBOLOS = 4;

const minusculas = (texto: string): string => texto.normalize('NFC').toLocaleLowerCase('pt-BR');

/** Só as letras e os números, em minúsculas e sem acentos: "Coração 1!" vira "coracao1". */
function soLetrasENumeros(texto: string): string {
  return texto
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * Diz se a dica entrega a senha: se a contém como foi escrita (sem diferenciar maiúsculas) ou
 * com diferenças que não escondem nada, como acentos, espaços e pontuação. "coracao 1" na dica
 * entrega a senha "coração1". A dica aparece na tela de bloqueio para qualquer pessoa.
 */
export function dicaEntregaASenha(dica: string, senha: string): boolean {
  // Espaços nas pontas da senha não contam: "abc123" na dica entrega a senha " abc123".
  const trecho = senha.trim() === '' ? senha : senha.trim();
  if (minusculas(dica).includes(minusculas(trecho))) return true;

  const semSimbolos = soLetrasENumeros(senha);
  return [...semSimbolos].length >= MINIMO_PARA_COMPARAR_SEM_SIMBOLOS && soLetrasENumeros(dica).includes(semSimbolos);
}
