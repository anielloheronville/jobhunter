// Conector do Empregos.com.br.
//
// A página de busca de cada cargo (/vagas/{cargo}) traz os dados das vagas em um bloco JSON, que
// o Nuxt (a ferramenta com que o site é feito) usa para montar a tela. É dele que as vagas são
// lidas, já com a descrição completa; por isso `detalhar` não faz requisição. O bloco é um
// formato interno do site e pode mudar sem aviso. O endereço /buscar-vagas é vedado pelo
// robots.txt e não é usado.

import { parse } from 'node-html-parser';
import type { ClienteHttp } from '../coleta/http.ts';
import { ErroColeta } from '../coleta/http.ts';
import { linkPermitido } from '../coleta/links.ts';
import {
  comoCodigo,
  comoObjeto,
  comoTexto,
  formatarSalario,
  inferirModalidade,
  interpretarData,
  limparTextoLongo,
  nomeDaEmpresa,
  paraSlug,
  separarFrasesColadas,
  separarItensColados,
  separarTitulosColados,
  textoDeDescricao,
} from '../coleta/texto.ts';
import { normalizar, palavrasDoCargo, semelhancaDeCargo } from '../match/normalizacao.ts';
import type { Adaptador, FiltroBusca, Modalidade, ResultadoBusca, Vaga } from './tipos.ts';

export const CONFIG_EMPREGOS = {
  origem: 'https://www.empregos.com.br',
  seletores: {
    bloco: 'script#__NUXT_DATA__',
    linkDaVaga: 'a[href*="/vaga/"]',
    proximaPagina: 'link[rel="next"]',
  },
};

type Campos = Record<string, unknown>;

export function montarUrlBuscaEmpregos(filtro: FiltroBusca): string {
  const slug = paraSlug(filtro.termo);
  if (slug === '') throw new ErroColeta('formato', 'O termo de busca está vazio', CONFIG_EMPREGOS.origem);
  const pagina = Math.max(filtro.pagina ?? 1, 1);
  return `${CONFIG_EMPREGOS.origem}/vagas/${slug}${pagina > 1 ? `/${pagina}` : ''}`;
}

// --- Bloco de dados do Nuxt ----------------------------------------------------------

// O bloco da página gravada tem cerca de 70 mil caracteres, e cada vaga, uns 60 valores.
const MAXIMO_DE_CARACTERES_DO_BLOCO = 5_000_000;
const MAXIMO_DE_VAGAS_POR_PAGINA = 200;
const PROFUNDIDADE_MAXIMA = 12;
const MAXIMO_DE_VALORES = 5_000;
/** Soma dos textos de uma vaga. Um anúncio comum não chega a um décimo disto. */
const MAXIMO_DE_TEXTO = 100_000;

/** Nomes dos campos de cada objeto do bloco: o mesmo objeto pode ser pedido milhares de vezes. */
const camposJaListados = new WeakMap<object, string[]>();

function camposDe(objeto: object): string[] {
  let campos = camposJaListados.get(objeto);
  if (!campos) camposJaListados.set(objeto, (campos = Object.keys(objeto)));
  return campos;
}

/**
 * Monta um valor do bloco de dados do Nuxt. O bloco é uma lista única em que os objetos e as
 * listas não guardam os valores, e sim a posição deles; valores repetidos aparecem uma vez só.
 * Uma lista que começa com texto é um tipo especial (["Date", "2026-…"], ["Reactive", 7]).
 *
 * O conteúdo é de terceiros: posição que não existe, referência circular e o que passar dos
 * limites de profundidade, de quantidade e de texto viram `undefined`, sem interromper a leitura
 * do resto. Listas e objetos são lidos no lugar, sem cópia: o limite para a leitura no meio deles.
 */
export function resolverValorNuxt(bloco: readonly unknown[], posicao: unknown): unknown {
  let restantes = MAXIMO_DE_VALORES;
  let textoRestante = MAXIMO_DE_TEXTO;
  const emCurso = new Set<number>();

  function resolver(indice: unknown, nivel: number): unknown {
    // A posição que não existe também conta: uma lista só com elas não teria fim.
    if (restantes <= 0) return undefined;
    restantes--;
    // Posições negativas representam o que o JSON não tem: undefined, NaN, infinito.
    if (typeof indice !== 'number' || !Number.isInteger(indice) || indice < 0 || indice >= bloco.length) return undefined;
    if (nivel > PROFUNDIDADE_MAXIMA || emCurso.has(indice)) return undefined;
    const valor = bloco[indice];
    if (typeof valor === 'string') return textoAteOLimite(valor);
    if (typeof valor !== 'object' || valor === null) return valor;

    emCurso.add(indice);
    const montado = Array.isArray(valor)
      ? typeof valor[0] === 'string'
        ? tipoEspecial(valor[0], valor, nivel)
        : listaDe(valor, 0, nivel)
      : objetoDe(valor as Campos, nivel);
    emCurso.delete(indice);
    return montado;
  }

  function textoAteOLimite(texto: string): string | undefined {
    if (texto.length > textoRestante) return undefined;
    textoRestante -= texto.length;
    return texto;
  }

  function listaDe(indices: unknown[], inicio: number, nivel: number): unknown[] {
    const itens: unknown[] = [];
    for (let i = inicio; i < indices.length && restantes > 0; i++) itens.push(resolver(indices[i], nivel + 1));
    return itens;
  }

  // Sem protótipo: uma chave "__proto__" vinda do site é um campo como outro qualquer.
  const objetoVazio = () => Object.create(null) as Campos;

  function objetoDe(valor: Campos, nivel: number): Campos {
    const objeto = objetoVazio();
    for (const campo of camposDe(valor)) {
      if (restantes <= 0) break;
      objeto[campo] = resolver(valor[campo], nivel + 1);
    }
    return objeto;
  }

  /** `valor` é a lista inteira, com o nome do tipo na primeira posição. */
  function tipoEspecial(tipo: string, valor: unknown[], nivel: number): unknown {
    switch (tipo) {
      // Trazem o próprio valor, e não a posição dele.
      case 'Date':
      case 'BigInt':
      case 'Object':
        return typeof valor[1] === 'string' ? textoAteOLimite(valor[1]) : valor[1];
      case 'Set':
        return listaDe(valor, 1, nivel);
      case 'Map':
      case 'null': {
        // Chave e valor alternados. No "null" (objeto sem protótipo) a chave vem por extenso.
        const objeto = objetoVazio();
        for (let i = 1; i + 1 < valor.length && restantes > 0; i += 2) {
          const chave = tipo === 'Map' ? resolver(valor[i], nivel + 1) : valor[i];
          if (typeof chave === 'string' || typeof chave === 'number') objeto[chave] = resolver(valor[i + 1], nivel + 1);
        }
        return objeto;
      }
      // Valor reativo sem conteúdo (vazio, zero, falso).
      case 'EmptyRef':
      case 'EmptyShallowRef':
      case 'RegExp':
        return undefined;
      // Ref, Reactive, ShallowReactive e os outros invólucros apontam para o valor de verdade.
      default:
        return resolver(valor[1], nivel + 1);
    }
  }

  return resolver(posicao, 0);
}

/** Posições guardadas em uma lista do bloco, sem montar os itens; `null` quando não é uma lista. */
function posicoesDaLista(bloco: readonly unknown[], posicao: unknown): unknown[] | null {
  let indice = posicao;
  for (let nivel = 0; nivel <= PROFUNDIDADE_MAXIMA; nivel++) {
    const valor = typeof indice === 'number' ? bloco[indice] : undefined;
    if (!Array.isArray(valor)) return null;
    if (typeof valor[0] !== 'string') return valor;
    // Invólucro do Nuxt: a lista está na posição para a qual ele aponta.
    indice = valor[1];
  }
  return null;
}

function lerBloco(texto: string | undefined): unknown[] | null {
  if (!texto || texto.length > MAXIMO_DE_CARACTERES_DO_BLOCO) return null;
  try {
    const dados: unknown = JSON.parse(texto);
    return Array.isArray(dados) ? dados : null;
  } catch {
    return null;
  }
}

// --- Relação com o cargo buscado -----------------------------------------------------

// Palavras que dizem o tipo de função, e não a área: sozinhas não aproximam dois cargos.
// "Analista Fiscal" não atende a quem busca "Analista de Dados"; "Engenheiro de Dados", sim.
const TIPOS_DE_FUNCAO =
  'analista assistente auxiliar ajudante agente assessor chefe consultor coordenador diretor encarregado engenheiro ' +
  'especialista estágio gerente jovem líder menor operador supervisor técnico trainee';

// O mesmo cargo escrito de outro jeito. Os nomes já chegam sem acento e em minúsculas.
const OUTRAS_ESCRITAS: ReadonlyArray<[RegExp, string]> = [
  [/\brecursos humanos\b/g, 'rh'],
  [/\bdepartamento pessoal\b/g, 'dp'],
  [/\b(?:tecnologia da informacao|informatica)\b/g, 'ti'],
  [/\bbusiness intelligence\b/g, 'bi'],
  [/\bestagiari[oa]s?\b/g, 'estagio'],
  [/\badministrativ[oa]s?\b/g, 'administracao'],
  [/\brecepcionistas?\b/g, 'recepcao'],
];

/** Parte do nome que entra na comparação: nenhum título de vaga é maior do que isto. */
const TAMANHO_DO_NOME = 200;

const nomeComparavel = (nome: string): string =>
  OUTRAS_ESCRITAS.reduce((texto, [escrita, igualA]) => texto.replace(escrita, igualA), normalizar(nome.slice(0, TAMANHO_DO_NOME)));

/** Proximidade mínima (de 0 a 100), na conta do próprio site, para um cargo valer como sinônimo. */
const PROXIMIDADE_MINIMA = 80;

/** Cargos que o site considera próximos do buscado, publicados no mesmo bloco de dados. */
function cargosProximos(valor: unknown): string[] {
  let grupos = valor;
  if (typeof valor === 'string') {
    try {
      grupos = JSON.parse(valor);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(grupos)) return [];
  return grupos
    .flatMap((grupo) => {
      const { items } = comoObjeto(grupo);
      return Array.isArray(items) ? items.map(comoObjeto) : [];
    })
    .filter((item) => typeof item.value === 'number' && item.value >= PROXIMIDADE_MINIMA)
    .flatMap((item) => comoTexto(item.name) ?? [])
    .slice(0, 50);
}

/**
 * Diz se algum dos nomes da vaga (o título e o cargo em que o site a classificou) tem relação
 * com o cargo buscado: a maior parte das palavras dele, uma palavra que diga a área, ou um dos
 * cargos próximos por inteiro.
 */
function criarFiltroDeCargo(termo: string, proximos: string[]): (nomes: string[]) => boolean {
  const cargo = nomeComparavel(termo);
  const sinonimos = proximos.map(nomeComparavel);
  const palavras = palavrasDoCargo(cargo);
  // Um cargo só com palavras de ligação ou uma letra ("C") não tem com que ser comparado.
  if (palavras.length === 0) return () => true;
  const daArea = palavras.filter((palavra) => semelhancaDeCargo(TIPOS_DE_FUNCAO, palavra) === 0).join(' ');
  return (nomes) =>
    nomes.map(nomeComparavel).some(
      (nome) =>
        semelhancaDeCargo(nome, cargo) > 0.5 ||
        semelhancaDeCargo(nome, daArea) > 0 ||
        sinonimos.some((sinonimo) => semelhancaDeCargo(nome, sinonimo) === 1),
    );
}

// --- Leitura das vagas -----------------------------------------------------------------

// Uma vaga isolada com defeito é pulada; com esta quantidade e nenhuma lida, o site mudou.
const VAGAS_ILEGIVEIS_SEGUIDAS = 5;

const CAMINHO_DA_VAGA = /^(?:https:\/\/www\.empregos\.com\.br)?(\/vaga\/([^/\s?#]+)\/[^/\s?#]+)/;

const lista = (valor: unknown): unknown[] => (Array.isArray(valor) ? valor : [valor]);

/** Endereço da página da vaga no site. O link externo de candidatura não é usado. */
function enderecoDaVaga(item: Campos, id: string, daPagina: Map<string, string>): string | null {
  const noBloco = Object.values(item)
    .map((valor) => (typeof valor === 'string' ? valor.match(CAMINHO_DA_VAGA) : null))
    .find((achado) => achado?.[2] === id)?.[1];
  const caminho = noBloco ?? daPagina.get(id);
  if (caminho === undefined) return null;
  const url = new URL(caminho, CONFIG_EMPREGOS.origem).toString();
  return linkPermitido(url) ? url : null;
}

function localDaVaga(valor: unknown): string | null {
  for (const bruto of lista(valor)) {
    const { city, state } = comoObjeto(bruto);
    const local = [comoTexto(city), comoTexto(state)].filter(Boolean).join(' / ');
    if (local !== '') return local;
  }
  return null;
}

function modalidadeDaVaga(item: Campos, titulo: string, descricao: string | null): Modalidade | null {
  const informada = lista(item.workplaceTypes).map(comoTexto).filter(Boolean).join(', ');
  return inferirModalidade(informada) ?? inferirModalidade(titulo) ?? inferirModalidade(descricao);
}

/** A descrição vem em uma linha só, com frases, títulos e itens colados, e às vezes em HTML. */
function estruturarDescricaoEmpregos(bruta: unknown): string | null {
  const texto = textoDeDescricao(bruta)?.replace(/^Descrição\s*:\s*/i, '');
  return texto ? limparTextoLongo(separarItensColados(separarTitulosColados(separarFrasesColadas(texto)))) : null;
}

function lerVaga(item: Campos, daPagina: Map<string, string>): Vaga | null {
  const idExterno = comoCodigo(item.referenceId);
  const titulo = comoTexto(item.title);
  const url = idExterno === null ? null : enderecoDaVaga(item, idExterno, daPagina);
  // Sem identificador, título ou link não há como exibir nem deduplicar a vaga.
  if (!idExterno || !titulo || !url) return null;

  const descricao = estruturarDescricaoEmpregos(item.description);
  const nivel = comoTexto(comoObjeto(item.role).hierarchicalLevel)?.replace(/\s*\/\s*/g, ' / ') ?? null;
  const salario = comoObjeto(item.salary);
  return {
    plataforma: 'empregos',
    idExterno,
    url,
    titulo,
    empresa: nomeDaEmpresa(comoObjeto(item.company).name),
    local: localDaVaga(item.location),
    modalidade: modalidadeDaVaga(item, titulo, descricao),
    nivel: nivel === 'Outros' ? null : nivel,
    publicadaEm: interpretarData(comoTexto(item.createdAt)),
    prazo: null,
    // O site manda zero no lugar do salário não informado.
    salario: formatarSalario({ minimo: salario.min, maximo: salario.max, moeda: 'BRL' }),
    resumo: null,
    descricao,
  };
}

export function interpretarBuscaEmpregos(html: string, termo: string): ResultadoBusca {
  const raiz = parse(html);
  const s = CONFIG_EMPREGOS.seletores;
  const foraDoFormato = (mensagem: string) => new ErroColeta('formato', mensagem, CONFIG_EMPREGOS.origem);

  const bloco = lerBloco(raiz.querySelector(s.bloco)?.rawText);
  if (!bloco) throw foraDoFormato('A página do Empregos.com.br não traz o bloco de dados esperado');
  const busca = bloco.map(comoObjeto).find((valor) => Object.hasOwn(valor, 'jobCollection'));
  if (!busca) throw foraDoFormato('Os dados do Empregos.com.br não têm a lista de vagas esperada');

  // Busca sem resultado: a lista vem vazia ou nula.
  const semResultado = resolverValorNuxt(bloco, busca.jobCollection) === null || resolverValorNuxt(bloco, busca.totalJobCount) === 0;
  const posicoes = posicoesDaLista(bloco, busca.jobCollection) ?? (semResultado ? [] : null);
  if (!posicoes) throw foraDoFormato('Os dados do Empregos.com.br não têm a lista de vagas esperada');

  const daPagina = new Map<string, string>();
  for (const link of raiz.querySelectorAll(s.linkDaVaga)) {
    const achado = link.getAttribute('href')?.match(CAMINHO_DA_VAGA);
    if (achado) daPagina.set(achado[2], achado[1]);
  }

  // A busca do site é ampla e devolve também vagas de outros cargos. As sem relação ficam de fora.
  const temRelacao = criarFiltroDeCargo(termo, cargosProximos(resolverValorNuxt(bloco, busca.clusters)));
  const vagas: Vaga[] = [];
  let lidas = 0;
  for (const posicao of posicoes.slice(0, MAXIMO_DE_VAGAS_POR_PAGINA)) {
    const item = comoObjeto(resolverValorNuxt(bloco, posicao));
    const vaga = lerVaga(item, daPagina);
    if (!vaga) continue;
    lidas++;
    const cargoNoSite = comoTexto(comoObjeto(item.role).name);
    if (temRelacao(cargoNoSite === null ? [vaga.titulo] : [vaga.titulo, cargoNoSite])) vagas.push(vaga);
  }
  if (lidas === 0 && posicoes.length >= VAGAS_ILEGIVEIS_SEGUIDAS) {
    throw foraDoFormato('As vagas do Empregos.com.br vieram fora do formato esperado');
  }

  // O total do site conta as vagas sem relação com o cargo, e por isso não é informado. Se
  // nenhuma da página serviu, as próximas também não vão servir.
  return { vagas, total: null, temMais: vagas.length > 0 && raiz.querySelector(s.proximaPagina) !== null };
}

export function criarAdaptadorEmpregos(http: ClienteHttp): Adaptador {
  return {
    plataforma: 'empregos',
    async buscar(filtro) {
      // Como no Vagas.com, um cargo sem letras nem números não tem endereço de busca neste site.
      if (paraSlug(filtro.termo) === '') return { vagas: [], total: 0, temMais: false };
      let html: string;
      try {
        html = await http.obterTexto(montarUrlBuscaEmpregos(filtro));
      } catch (erro) {
        // A lista encolheu entre uma página e outra: não é falha, é o fim dela.
        const fimDaLista = (filtro.pagina ?? 1) > 1 && erro instanceof ErroColeta && erro.status === 404;
        if (fimDaLista) return { vagas: [], total: null, temMais: false };
        throw erro;
      }
      const resultado = interpretarBuscaEmpregos(html, filtro.termo);
      // O filtro de modalidade do site não faz parte do endereço de busca; é aplicado aqui.
      // Vagas sem menção são mantidas.
      if (filtro.modalidade) {
        resultado.vagas = resultado.vagas.filter((v) => v.modalidade === null || v.modalidade === filtro.modalidade);
      }
      return resultado;
    },
    async detalhar(vaga) {
      return vaga;
    },
  };
}
