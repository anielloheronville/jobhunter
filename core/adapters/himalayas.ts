// Conector do Himalayas: vagas remotas abertas a quem mora no Brasil.
//
// Usa a API pública e documentada do site, sem chave. Os termos de uso permitem mostrar as
// vagas em um app próprio, com o crédito e o link fornecido pela API, e pedem para não coletar
// em massa; o robots.txt veda os endereços com número de página. Por isso o conector lê só a
// primeira página de cada cargo. A resposta já traz a descrição completa, então `detalhar` não
// faz requisição.

import type { ClienteHttp } from '../coleta/http.ts';
import { ErroColeta } from '../coleta/http.ts';
import { linkPermitido } from '../coleta/links.ts';
import {
  comoCodigo,
  comoObjeto,
  comoTexto,
  dataDeSegundos,
  formatarSalario,
  nomeDaEmpresa,
  paraSlug,
  textoDeDescricao,
} from '../coleta/texto.ts';
import type { Adaptador, FiltroBusca, ResultadoBusca, Vaga } from './tipos.ts';

export const CONFIG_HIMALAYAS = {
  urlBusca: 'https://himalayas.app/jobs/api/search',
  pais: 'BR',
};

const NIVEIS = new Map([
  ['entry-level', 'Júnior'],
  ['mid-level', 'Pleno'],
  ['senior', 'Sênior'],
  ['manager', 'Gerência'],
  ['director', 'Diretoria'],
  ['executive', 'Executivo'],
]);

const PERIODOS = new Map([
  ['hourly', 'por hora'],
  ['daily', 'por dia'],
  ['weekly', 'por semana'],
  ['monthly', 'por mês'],
  ['annual', 'por ano'],
]);

/** Países citados por nome no local; os demais entram só na contagem. */
const MAXIMO_DE_PAISES = 3;

export function montarUrlBuscaHimalayas(filtro: FiltroBusca): string {
  return `${CONFIG_HIMALAYAS.urlBusca}?q=${encodeURIComponent(filtro.termo.trim())}&country=${CONFIG_HIMALAYAS.pais}&sort=recent`;
}

const textosDaLista = (valor: unknown): string[] =>
  (Array.isArray(valor) ? valor : []).map(comoTexto).filter((texto): texto is string => texto !== null);

/**
 * A vaga é sempre remota: o local só diz algo quando ela aceita pessoas de outros países além
 * do Brasil. Algumas trazem dezenas deles.
 */
function localDaVaga(restricoes: unknown): string | null {
  const paises = textosDaLista(restricoes).map((pais) => (/^bra[sz]il$/i.test(pais) ? 'Brasil' : pais));
  const outros = paises.filter((pais) => pais !== 'Brasil');
  if (outros.length === 0) return null;
  const emOrdem = outros.length < paises.length ? ['Brasil', ...outros] : outros;
  const aMais = emOrdem.length - MAXIMO_DE_PAISES;
  const citados = emOrdem.slice(0, MAXIMO_DE_PAISES).join(', ');
  return aMais > 0 ? `${citados} e mais ${aMais} ${aMais === 1 ? 'país' : 'países'}` : citados;
}

function nivelDaVaga(item: Record<string, unknown>): string | null {
  if (comoTexto(item.employmentType)?.toLowerCase() === 'intern') return 'Estágio';
  const niveis = textosDaLista(item.seniority).map((nivel) => NIVEIS.get(nivel.toLowerCase()) ?? nivel);
  return niveis.length > 0 ? niveis.join(', ') : null;
}

export function interpretarBuscaHimalayas(resposta: unknown, agora: Date = new Date()): ResultadoBusca {
  const corpo = comoObjeto(resposta);
  if (!Array.isArray(corpo.jobs)) {
    throw new ErroColeta('formato', 'A resposta do Himalayas não tem a lista de vagas esperada', CONFIG_HIMALAYAS.urlBusca);
  }

  const vagas: Vaga[] = [];
  for (const bruta of corpo.jobs) {
    const item = comoObjeto(bruta);
    const idExterno = comoCodigo(item.guid);
    const titulo = comoTexto(item.title);
    // Os termos de uso exigem o link fornecido pela API: nada o substitui, nem o identificador,
    // que também é um endereço. Sem ele, ou com um que o app não abriria, a vaga fica de fora.
    const url = comoCodigo(item.applicationLink);
    if (!idExterno || !titulo || !url || !linkPermitido(url)) continue;
    // Os termos pedem também para não mostrar vaga vencida.
    if (typeof item.expiryDate === 'number' && item.expiryDate * 1000 <= agora.getTime()) continue;

    vagas.push({
      plataforma: 'himalayas',
      idExterno,
      url,
      titulo,
      empresa: nomeDaEmpresa(item.companyName),
      local: localDaVaga(item.locationRestrictions),
      modalidade: 'remoto',
      nivel: nivelDaVaga(item),
      publicadaEm: dataDeSegundos(item.pubDate),
      prazo: dataDeSegundos(item.expiryDate),
      salario: formatarSalario({
        minimo: item.minSalary,
        maximo: item.maxSalary,
        moeda: item.currency,
        periodo: PERIODOS.get(comoTexto(item.salaryPeriod)?.toLowerCase() ?? ''),
      }),
      resumo: comoTexto(item.excerpt),
      descricao: textoDeDescricao(item.description),
    });
  }

  return { vagas, total: typeof corpo.totalCount === 'number' ? corpo.totalCount : null, temMais: false };
}

export function criarAdaptadorHimalayas(http: ClienteHttp): Adaptador {
  return {
    plataforma: 'himalayas',
    async buscar(filtro) {
      // Não há o que perguntar ao site: todas as vagas são remotas, só a primeira página é lida,
      // e um cargo sem letras nem números traria vagas quaisquer.
      const soOutraModalidade = filtro.modalidade !== undefined && filtro.modalidade !== 'remoto';
      if (soOutraModalidade || (filtro.pagina ?? 1) > 1 || paraSlug(filtro.termo) === '') {
        return { vagas: [], total: null, temMais: false };
      }
      return interpretarBuscaHimalayas(await http.obterJson(montarUrlBuscaHimalayas(filtro)));
    },
    async detalhar(vaga) {
      return vaga;
    },
  };
}
