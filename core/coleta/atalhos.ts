// Atalhos de busca em outros sites: o app monta o endereço da pesquisa e o navegador abre, com a
// conta da própria pessoa. Nenhum destes sites é lido pelo app. Os formatos são os que cada site
// usa nas próprias páginas e podem mudar sem aviso; quando um mudar, o ajuste é só nesta tabela.

import type { SiteDeBusca } from '../dominio.ts';
import { paraSlug } from './texto.ts';

const TAMANHO_MAXIMO_DO_CARGO = 100;

interface Atalho {
  /** `false` nos sites cuja página de busca não aceita o cargo no endereço: abrem sempre a mesma página. */
  levaCargo: boolean;
  montar: (cargo: string) => string;
}

/**
 * "C# & .NET" -> "C%23+%26+.NET". É a codificação dos formulários da web: acentos, "#", "&" e o
 * próprio "+" viram código, e só o espaço vira "+".
 */
const comMais = (cargo: string): string => new URLSearchParams([['', cargo]]).toString().slice(1);

/** O mesmo, com "%20" nos espaços: serve também aos sites que não entendem o "+" como espaço. */
const naConsulta = (cargo: string): string => comMais(cargo).replaceAll('+', '%20');

export const ATALHOS_DE_BUSCA: Readonly<Record<SiteDeBusca, Atalho>> = {
  linkedin: {
    levaCargo: true,
    // O geoId é o do Brasil: só com o nome do lugar o LinkedIn às vezes procura no país da conta.
    montar: (cargo) => `https://www.linkedin.com/jobs/search/?keywords=${naConsulta(cargo)}&location=Brasil&geoId=106057199`,
  },
  indeed: { levaCargo: true, montar: (cargo) => `https://br.indeed.com/jobs?q=${naConsulta(cargo)}` },
  catho: {
    levaCargo: true,
    montar: (cargo) => {
      const slug = paraSlug(cargo);
      // Um cargo sem letras nem números não vira caminho; abre a página geral de vagas.
      return `https://www.catho.com.br/vagas/${slug === '' ? '' : `${slug}/`}`;
    },
  },
  infojobs: { levaCargo: true, montar: (cargo) => `https://www.infojobs.com.br/vagas-de-emprego-${comMais(cargo)}.aspx` },
  google: { levaCargo: true, montar: (cargo) => `https://www.google.com/search?q=vagas+${comMais(cargo)}` },
  trampos: { levaCargo: true, montar: (cargo) => `https://trampos.co/oportunidades?tr=${naConsulta(cargo)}` },
  remotar: { levaCargo: true, montar: (cargo) => `https://remotar.com.br/search/jobs?q=${naConsulta(cargo)}` },
  geekhunter: { levaCargo: true, montar: (cargo) => `https://www.geekhunter.com/pt/vagas?searchTerm=${naConsulta(cargo)}` },
  sine: { levaCargo: false, montar: () => 'https://servicos.mte.gov.br/#/busca-emprego' },
  ciee: { levaCargo: false, montar: () => 'https://portal.ciee.org.br/quero-uma-vaga/' },
};

/**
 * Endereço da busca de um cargo em um dos sites da tabela. Devolve `null` quando o site não é
 * um deles ou quando falta o cargo e o site precisa dele. Os dois argumentos vêm da interface,
 * sem tipo garantido.
 */
export function enderecoDaBusca(site: unknown, cargo: unknown): string | null {
  if (typeof site !== 'string' || !Object.hasOwn(ATALHOS_DE_BUSCA, site)) return null;
  const atalho = ATALHOS_DE_BUSCA[site as SiteDeBusca];
  const termo = typeof cargo === 'string' ? cargo.replace(/\s+/g, ' ').trim().slice(0, TAMANHO_MAXIMO_DO_CARGO).trim() : '';
  if (termo === '' && atalho.levaCargo) return null;
  return atalho.montar(termo);
}
