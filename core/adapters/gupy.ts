// Conector da Gupy.
//
// Usa o mesmo endereço que a página de busca do portal (portal.gupy.io) chama para
// carregar resultados. Não é uma API documentada pela Gupy e pode mudar sem aviso.
// A resposta já traz a descrição completa, então `detalhar` não faz requisição.

import type { ClienteHttp } from '../coleta/http.ts';
import { ErroColeta } from '../coleta/http.ts';
import { interpretarData, limparTexto, limparTextoLongo, separarFrasesColadas, separarItensColados } from '../coleta/texto.ts';
import type { Adaptador, FiltroBusca, Modalidade, ResultadoBusca, Vaga } from './tipos.ts';

export const CONFIG_GUPY = {
  urlBusca: 'https://portal.gupy.io/api/job-search/jobs',
  porPagina: 12,
};

const MODALIDADE_PARA_GUPY: Record<Modalidade, string> = {
  remoto: 'remote',
  hibrido: 'hybrid',
  presencial: 'on-site',
};

const MODALIDADE_DA_GUPY: Record<string, Modalidade> = {
  remote: 'remoto',
  hybrid: 'hibrido',
  'on-site': 'presencial',
};

interface VagaGupy {
  id: number | string;
  name?: string;
  description?: string;
  careerPageName?: string;
  workplaceType?: string;
  city?: string;
  state?: string;
  publishedDate?: string;
  applicationDeadline?: string;
  jobUrl?: string;
}

interface RespostaGupy {
  data?: VagaGupy[];
  pagination?: { total?: number; limit?: number; offset?: number };
}

// Títulos das seções dos anúncios da Gupy, na ordem em que aparecem. A última é opcional.
const SECOES_DA_GUPY = ['Responsabilidades e atribuições', 'Requisitos e qualificações', 'Informações adicionais'];

/**
 * A Gupy entrega a descrição como texto corrido: os títulos das seções vêm colados ao
 * conteúdo ("Requisitos e qualificaçõesEnsino superior…") e os itens das listas, separados
 * só por ponto e vírgula. Aqui os títulos ganham linha própria e os itens viram lista, o que
 * serve tanto à leitura quanto à análise por seções (core/match/secoes.ts).
 */
export function estruturarDescricaoGupy(bruta: string | null | undefined): string | null {
  let texto = limparTextoLongo(bruta);
  if (!texto) return null;
  for (const secao of SECOES_DA_GUPY) {
    // Como título, o texto vem seguido de quebra de linha ou colado ao conteúdo (letra,
    // número, marcador ou emoji); no meio de uma frase, viria seguido de espaço ou pontuação.
    const titulo = new RegExp(`\\s*${secao}(?:[ \\t]*\\n\\s*|(?=[^\\s.,;:!?)])|$)`, 'g');
    texto = texto.replace(titulo, `\n\n${secao}\n`);
  }
  return limparTextoLongo(separarItensColados(separarFrasesColadas(texto)));
}

export function montarUrlBuscaGupy(filtro: FiltroBusca): string {
  const pagina = Math.max(filtro.pagina ?? 1, 1);
  const parametros = new URLSearchParams({
    jobName: filtro.termo,
    limit: String(CONFIG_GUPY.porPagina),
    offset: String((pagina - 1) * CONFIG_GUPY.porPagina),
  });
  if (filtro.modalidade) parametros.set('workplaceType', MODALIDADE_PARA_GUPY[filtro.modalidade]);
  return `${CONFIG_GUPY.urlBusca}?${parametros}`;
}

export function interpretarBuscaGupy(resposta: unknown): ResultadoBusca {
  const corpo = resposta as RespostaGupy;
  if (!corpo || !Array.isArray(corpo.data)) {
    throw new ErroColeta('formato', 'A resposta da Gupy não tem a lista de vagas esperada', CONFIG_GUPY.urlBusca);
  }

  const vagas: Vaga[] = [];
  for (const item of corpo.data) {
    const titulo = limparTexto(item.name);
    // Sem identificador, título ou link não há como exibir nem deduplicar a vaga.
    if (item.id === undefined || item.id === null || !titulo || !item.jobUrl) continue;
    const local = [limparTexto(item.city), limparTexto(item.state)].filter(Boolean).join(' / ');
    vagas.push({
      plataforma: 'gupy',
      idExterno: String(item.id),
      url: item.jobUrl,
      titulo,
      empresa: limparTexto(item.careerPageName) ?? 'Empresa não informada',
      local: local === '' ? null : local,
      modalidade: MODALIDADE_DA_GUPY[item.workplaceType ?? ''] ?? null,
      nivel: null,
      publicadaEm: interpretarData(item.publishedDate),
      prazo: interpretarData(item.applicationDeadline),
      salario: null,
      resumo: null,
      descricao: estruturarDescricaoGupy(item.description),
    });
  }

  const total = corpo.pagination?.total ?? null;
  const offset = corpo.pagination?.offset ?? 0;
  const temMais = total !== null ? offset + corpo.data.length < total : corpo.data.length >= CONFIG_GUPY.porPagina;
  return { vagas, total, temMais };
}

export function criarAdaptadorGupy(http: ClienteHttp): Adaptador {
  return {
    plataforma: 'gupy',
    async buscar(filtro) {
      const resposta = await http.obterJson(montarUrlBuscaGupy(filtro));
      return interpretarBuscaGupy(resposta);
    },
    async detalhar(vaga) {
      return vaga;
    },
  };
}
