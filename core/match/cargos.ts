// Cargos em português e em inglês. Os sites procuram o cargo exatamente como foi escrito, e a
// nota compara o título com ele: quem cadastra só "Cientista de Dados" quase não recebe as vagas
// de "Data Scientist". Aqui o app encontra o nome equivalente no outro idioma para oferecê-lo.

import { chaveDoCargo, palavrasDoCargo } from './normalizacao.ts';

/** O mesmo cargo nos dois idiomas. O primeiro nome de cada lista é o sugerido; os outros só são reconhecidos. */
export interface EquivalenciaDeCargo {
  pt: string[];
  en: string[];
  /**
   * `true` quando há anúncios em inglês para o cargo no Brasil ou em vagas remotas. Sem isso, o
   * nome em inglês não é oferecido: ele ocuparia um dos lugares da lista sem trazer vagas. O nome
   * em português é sempre oferecido a quem escreveu em inglês.
   */
  vagasEmIngles?: boolean;
}

export interface DadosDosCargos {
  versao: number;
  equivalencias: EquivalenciaDeCargo[];
}

interface NomeConhecido {
  palavras: string[];
  sugestao: string;
  chavesDoOutroIdioma: string[];
}

/**
 * A chave despreza a vogal final das palavras, então "Cientista de Dad", ainda sendo digitado, tem a
 * mesma chave de "Cientista de Dados". Sugerir ali faria a pessoa guardar o cargo pela metade.
 */
function estaCortado(cargo: string, conhecido: NomeConhecido): boolean {
  return palavrasDoCargo(cargo).some((palavra, indice) => palavra.length < (conhecido.palavras[indice]?.length ?? 0));
}

/**
 * Cria a função que recebe os cargos escolhidos e devolve os nomes que faltam no outro idioma, na
 * ordem dos cargos. Cargo desconhecido, ou que já está nos dois idiomas, não gera sugestão.
 */
export function criarSugestorDeCargos(dados: DadosDosCargos): (cargos: readonly string[]) => string[] {
  const porChave = new Map<string, NomeConhecido>();
  for (const { pt, en, vagasEmIngles = false } of dados.equivalencias) {
    for (const [nomes, outros] of vagasEmIngles ? [[pt, en], [en, pt]] : [[en, pt]]) {
      if (outros.length === 0) continue;
      const chavesDoOutroIdioma = outros.map(chaveDoCargo);
      for (const nome of nomes) {
        const chave = chaveDoCargo(nome);
        if (chave === '' || porChave.has(chave)) continue;
        porChave.set(chave, { palavras: palavrasDoCargo(nome), sugestao: outros[0], chavesDoOutroIdioma });
      }
    }
  }

  return (cargos) => {
    const presentes = new Set(cargos.map(chaveDoCargo));
    const sugestoes: string[] = [];
    for (const cargo of cargos) {
      const conhecido = porChave.get(chaveDoCargo(cargo));
      if (!conhecido || estaCortado(cargo, conhecido)) continue;
      if (conhecido.chavesDoOutroIdioma.some((outra) => presentes.has(outra))) continue;
      if (!sugestoes.includes(conhecido.sugestao)) sugestoes.push(conhecido.sugestao);
    }
    return sugestoes;
  };
}
