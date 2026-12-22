// Conector do Vagas.com.
//
// A listagem é lida do HTML da página de busca e traz só um trecho da descrição.
// A descrição completa vem da página da vaga, que publica os dados no formato
// schema.org/JobPosting (o mesmo que os buscadores usam), mais estável que o layout.

import { parse } from 'node-html-parser';
import type { HTMLElement } from 'node-html-parser';
import type { ClienteHttp } from '../coleta/http.ts';
import { ErroColeta } from '../coleta/http.ts';
import {
  inferirModalidade,
  interpretarData,
  limparTexto,
  limparTextoLongo,
  paraSlug,
  separarFrasesColadas,
  separarItensColados,
} from '../coleta/texto.ts';
import type { Adaptador, FiltroBusca, ResultadoBusca, Vaga } from './tipos.ts';

// Endereços e seletores ficam reunidos aqui para poderem ser substituídos pela
// configuração remota quando o site mudar de layout.
export const CONFIG_VAGAS = {
  origem: 'https://www.vagas.com.br',
  seletores: {
    item: 'li.vaga',
    link: 'a.link-detalhes-vaga',
    empresa: '.emprVaga',
    nivel: '.nivelVaga',
    resumo: '.detalhes p',
    local: '.vaga-local',
    ignorarNoLocal: '.tooltip-place',
    data: '.data-publicacao',
    maisVagas: '#maisVagas',
    blocoSalario: '.infoVaga li',
    iconeSalario: '.icone-salario',
    descricao: '[data-testid="JobDescription"], .job-description__text',
    beneficios: '.job-benefits__list-item',
  },
};

const textoDe = (elemento: HTMLElement | null): string | null => limparTexto(elemento?.text);

// O site escreve "Localização não informada" no lugar do endereço; isso é ausência de dado.
const localInformado = (texto: string | null): string | null =>
  texto !== null && /n[aã]o informad/i.test(texto) ? null : texto;

/**
 * O endereço de busca do site leva o cargo como "slug", que só aceita letras e números: os
 * símbolos se perdem, e "Desenvolvedor C#" e "Desenvolvedor C++" viram a mesma busca. Enviar o
 * termo literal em um parâmetro "q" não é alternativa: o site recusa essa forma (403), o que
 * suspenderia o conector por um dia.
 */
export function montarUrlBuscaVagas(filtro: FiltroBusca): string {
  const slug = paraSlug(filtro.termo);
  if (slug === '') throw new ErroColeta('formato', 'O termo de busca está vazio', CONFIG_VAGAS.origem);
  const pagina = Math.max(filtro.pagina ?? 1, 1);
  const sufixo = pagina > 1 ? `?pagina=${pagina}` : '';
  return `${CONFIG_VAGAS.origem}/vagas-de-${slug}${sufixo}`;
}

export function interpretarBuscaVagas(html: string, agora: Date = new Date()): ResultadoBusca {
  const raiz = parse(html);
  const s = CONFIG_VAGAS.seletores;
  const vagas: Vaga[] = [];

  for (const item of raiz.querySelectorAll(s.item)) {
    const link = item.querySelector(s.link);
    const idExterno = link?.getAttribute('data-id-vaga');
    const href = link?.getAttribute('href');
    const titulo = limparTexto(link?.getAttribute('title')) ?? textoDe(link);
    // Sem identificador, título ou link não há como exibir nem deduplicar a vaga.
    if (!idExterno || !href || !titulo) continue;

    // O bloco do local traz também um texto de ajuda, que não faz parte do endereço.
    const blocoLocal = item.querySelector(s.local)?.clone() as HTMLElement | undefined;
    blocoLocal?.querySelectorAll(s.ignorarNoLocal).forEach((ajuda) => ajuda.remove());
    const resumo = textoDe(item.querySelector(s.resumo));

    vagas.push({
      plataforma: 'vagas',
      idExterno,
      url: new URL(href, CONFIG_VAGAS.origem).toString(),
      titulo,
      empresa: textoDe(item.querySelector(s.empresa)) ?? 'Empresa não informada',
      local: localInformado(textoDe(blocoLocal ?? null)),
      modalidade: inferirModalidade(titulo, resumo),
      nivel: textoDe(item.querySelector(s.nivel)),
      publicadaEm: interpretarData(item.querySelector(s.data)?.text, agora),
      prazo: null,
      salario: null,
      resumo,
      descricao: null,
    });
  }

  return { vagas, total: null, temMais: raiz.querySelector(s.maisVagas) !== null };
}

interface AnuncioEstruturado {
  '@type'?: string;
  description?: string;
  datePosted?: string;
  validThrough?: string;
  hiringOrganization?: { name?: string };
  jobLocation?: { address?: { addressLocality?: string; addressRegion?: string } };
}

function extrairAnuncioEstruturado(raiz: HTMLElement): AnuncioEstruturado | null {
  for (const bloco of raiz.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const dados = JSON.parse(bloco.text) as AnuncioEstruturado;
      if (dados && dados['@type'] === 'JobPosting') return dados;
    } catch {
      // Bloco malformado: tenta o próximo.
    }
  }
  return null;
}

function extrairSalario(raiz: HTMLElement): string | null {
  const s = CONFIG_VAGAS.seletores;
  const bloco = raiz.querySelectorAll(s.blocoSalario).find((li) => li.querySelector(s.iconeSalario) !== null);
  const valor = textoDe(bloco?.querySelectorAll('span').at(-1) ?? null);
  // "A combinar" não é um valor: o filtro de salário só vale para vagas que informam um.
  return valor !== null && !/combinar/i.test(valor) ? valor : null;
}

/**
 * Descrição com parágrafos e listas. O texto dos dados estruturados vem todo em uma linha;
 * por isso a preferência é pelo bloco da página, que mantém as quebras. Os benefícios, que
 * a página mostra em uma aba separada, entram no fim, em uma seção própria.
 */
function extrairDescricao(raiz: HTMLElement, anuncio: AnuncioEstruturado | null): string | null {
  const s = CONFIG_VAGAS.seletores;
  const daPagina = limparTextoLongo(raiz.querySelector(s.descricao)?.structuredText);
  const dosDados = limparTextoLongo(anuncio?.description);
  const corpo = (daPagina ?? (dosDados ? separarFrasesColadas(dosDados) : null))?.replace(/^Descrição\s*:\s*/i, '');
  if (!corpo) return null;

  const beneficios = raiz
    .querySelectorAll(s.beneficios)
    .map((item) => limparTexto(item.text))
    .filter((item): item is string => item !== null);
  const comBeneficios =
    beneficios.length > 0 ? `${corpo}\n\nBenefícios\n${beneficios.map((item) => `• ${item}`).join('\n')}` : corpo;
  return limparTextoLongo(separarItensColados(comBeneficios));
}

export function interpretarDetalheVagas(html: string, vaga: Vaga): Vaga {
  const raiz = parse(html);
  const anuncio = extrairAnuncioEstruturado(raiz);
  const descricao = extrairDescricao(raiz, anuncio);
  if (!anuncio || !descricao) {
    throw new ErroColeta('formato', 'A página da vaga não traz a descrição no formato esperado', vaga.url);
  }

  const endereco = anuncio.jobLocation?.address;
  const local = [limparTexto(endereco?.addressLocality), limparTexto(endereco?.addressRegion)].filter(Boolean).join(' / ');

  return {
    ...vaga,
    empresa: limparTexto(anuncio.hiringOrganization?.name) ?? vaga.empresa,
    local: local === '' ? vaga.local : local,
    // O título é a indicação mais direta ("Analista (Remoto)"); a descrição vem depois.
    modalidade: inferirModalidade(vaga.titulo) ?? inferirModalidade(descricao) ?? vaga.modalidade,
    publicadaEm: interpretarData(anuncio.datePosted) ?? vaga.publicadaEm,
    prazo: interpretarData(anuncio.validThrough),
    salario: extrairSalario(raiz),
    descricao,
  };
}

export function criarAdaptadorVagas(http: ClienteHttp): Adaptador {
  return {
    plataforma: 'vagas',
    async buscar(filtro) {
      // Um cargo sem letras nem números não tem como virar endereço de busca neste site;
      // ele fica sem resultados aqui, sem atrapalhar os outros cargos.
      if (paraSlug(filtro.termo) === '') return { vagas: [], total: 0, temMais: false };
      const html = await http.obterTexto(montarUrlBuscaVagas(filtro));
      const resultado = interpretarBuscaVagas(html);
      // O site não filtra por modalidade na URL de busca; o filtro é aplicado aqui,
      // sobre a estimativa feita a partir do texto. Vagas sem menção são mantidas.
      if (filtro.modalidade) {
        resultado.vagas = resultado.vagas.filter((v) => v.modalidade === null || v.modalidade === filtro.modalidade);
      }
      return resultado;
    },
    async detalhar(vaga) {
      if (vaga.descricao) return vaga;
      const html = await http.obterTexto(vaga.url);
      try {
        return interpretarDetalheVagas(html, vaga);
      } catch (erro) {
        if (erro instanceof ErroColeta) throw erro;
        // Dado em formato inesperado dentro da página (um campo que veio como lista, por exemplo)
        // é problema desta página, não uma falha do site nem do app.
        throw new ErroColeta('formato', 'A página da vaga traz dados fora do formato esperado', vaga.url);
      }
    },
  };
}
