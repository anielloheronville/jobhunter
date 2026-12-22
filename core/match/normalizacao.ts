// Normalização de texto usada no match. A mesma função vale para os termos do
// dicionário, o currículo e as vagas, para que a comparação seja entre iguais.

/**
 * Minúsculas, sem acentos, só letras, números, "+" e "#", palavras separadas por um espaço.
 * O "+" e o "#" ficam para reconhecer "C++" e "C#"; quando só unem ou enfeitam palavras
 * ("Python+SQL", "+Python", "#python"), somem. "R$" é moeda, não a linguagem R.
 * scripts/validar-dicionario.mjs tem uma cópia desta função: mude as duas juntas.
 */
export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/r\$/g, ' ')
    .replace(/([a-z0-9])\+(?=[a-z0-9])/g, '$1 ')
    .replace(/(^|[^a-z0-9+#])[+#]+(?=[a-z0-9])/g, '$1')
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim();
}

/** Texto normalizado com um espaço em cada ponta, pronto para busca por palavras inteiras. */
export function prepararParaBusca(texto: string): string {
  return ` ${normalizar(texto)} `;
}

/** Indica se o termo (já normalizado) aparece como palavras inteiras no texto preparado. */
export function contemTermo(textoPreparado: string, termoNormalizado: string): boolean {
  return termoNormalizado !== '' && textoPreparado.includes(` ${termoNormalizado} `);
}

// Palavras que não ajudam a comparar cargos: conectores e indicações de senioridade.
const IGNORADAS_NO_CARGO = new Set([
  'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'para', 'a', 'o', 'as', 'os', 'com', 'ou',
  'jr', 'junior', 'pl', 'pleno', 'sr', 'senior', 'i', 'ii', 'iii', 'iv', 'pessoa', 'vaga',
]);

/** Junta letras soltas vizinhas, que são siglas escritas com pontos: "t i" -> "ti", "r h" -> "rh". */
function juntarSiglas(palavras: string[]): string[] {
  const resultado: string[] = [];
  let sigla = '';
  const fechar = () => {
    if (sigla !== '') resultado.push(sigla);
    sigla = '';
  };
  for (const palavra of palavras) {
    // "a", "e" e "o" soltos costumam ser artigo, conjunção ou a marca de gênero de "Vendedor(a)".
    if (palavra.length === 1 && /[b-df-np-z]/.test(palavra)) {
      sigla += palavra;
    } else if (palavra.length === 1 && sigla !== '') {
      sigla += palavra;
    } else {
      fechar();
      resultado.push(palavra);
    }
  }
  fechar();
  return resultado;
}

export function palavrasDoCargo(texto: string): string[] {
  return juntarSiglas(normalizar(texto).split(' ')).filter(
    (palavra) => palavra.length > 1 && !IGNORADAS_NO_CARGO.has(palavra),
  );
}

/**
 * Tira o plural e a vogal final, para tratar como iguais "analista" e "analistas",
 * "engenheiro" e "engenheira", "desenvolvedor" e "desenvolvedora". Não aproxima
 * palavras diferentes como "analista" e "análise".
 */
function radical(palavra: string): string {
  if (palavra.length <= 3) return palavra;
  let resultado = palavra.endsWith('s') ? palavra.slice(0, -1) : palavra;
  if (resultado.length > 3 && /[aeo]$/.test(resultado)) resultado = resultado.slice(0, -1);
  return resultado;
}

/**
 * Forma de comparar dois cargos inteiros: sem senioridade, conectores, plural e marca de gênero.
 * "Cientista de Dados Sênior" e "cientista dados" têm a mesma chave.
 */
export function chaveDoCargo(cargo: string): string {
  return palavrasDoCargo(cargo).map(radical).join(' ');
}

function mesmaPalavra(a: string, b: string): boolean {
  return a === b || radical(a) === radical(b);
}

/**
 * Semelhança de 0 a 1 entre o título de uma vaga e um cargo pretendido: a fração das
 * palavras do cargo que aparecem no título. Grafias com e sem separação contam como iguais
 * ("Front-end" e "Frontend", "Full Stack" e "Fullstack", "E-commerce" e "Ecommerce").
 */
export function semelhancaDeCargo(tituloDaVaga: string, cargoPretendido: string): number {
  const doCargo = palavrasDoCargo(cargoPretendido);
  if (doCargo.length === 0) return 0;
  const doTitulo = palavrasDoCargo(tituloDaVaga);
  const brutasDoTitulo = normalizar(tituloDaVaga).split(' ');
  const juntasDoTitulo = brutasDoTitulo.slice(0, -1).map((palavra, indice) => palavra + (brutasDoTitulo[indice + 1] ?? ''));

  const noTitulo = (palavra: string) => doTitulo.some((outra) => mesmaPalavra(palavra, outra));
  // No cargo "E-commerce" a letra solta some na limpeza e sobra "commerce"; aqui ela volta,
  // colada à palavra seguinte, para casar com o "Ecommerce" do título.
  const brutasDoCargo = normalizar(cargoPretendido).split(' ');
  const comLetraAnterior = (palavra: string): string | null => {
    const indice = brutasDoCargo.indexOf(palavra);
    return indice > 0 && brutasDoCargo[indice - 1].length === 1 ? brutasDoCargo[indice - 1] + palavra : null;
  };
  const achadas = doCargo.map((palavra) => {
    if (noTitulo(palavra) || juntasDoTitulo.some((outra) => mesmaPalavra(palavra, outra))) return true;
    const colada = comLetraAnterior(palavra);
    return colada !== null && noTitulo(colada);
  });
  // Duas palavras vizinhas do cargo que o título escreve juntas.
  for (let indice = 0; indice < doCargo.length - 1; indice++) {
    if (achadas[indice] && achadas[indice + 1]) continue;
    if (noTitulo(`${doCargo[indice]}${doCargo[indice + 1]}`)) {
      achadas[indice] = true;
      achadas[indice + 1] = true;
    }
  }
  return achadas.filter(Boolean).length / doCargo.length;
}
