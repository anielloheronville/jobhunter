// Regras da vaga colada pela pessoa ("Analisar uma vaga"), usadas pela interface, para avisar
// enquanto ela digita, e pelo motor, que confere tudo de novo antes de gravar. O link informado
// serve só para reabrir o anúncio: o app nunca baixa a página dele.

import { lerLinkSeguro, linkPermitido } from './coleta/links.ts';
import { textoDeDescricao } from './coleta/texto.ts';
import { empresaIdentificada } from './database/deduplicacao.ts';
import type { OrigemDaVaga, VagaColada, VagaRegistro } from './dominio.ts';
import { normalizar } from './match/normalizacao.ts';

export const LIMITES_DA_VAGA_COLADA = {
  /** Menos letras do que isto não é um anúncio, e não daria para comparar com o currículo. */
  minimoDoTexto: 50,
  texto: 50_000,
  titulo: 150,
  empresa: 120,
  local: 120,
  link: 2000,
} as const;

/** Tamanho a partir do qual a primeira linha do texto é cortada para virar sugestão de título. */
const TAMANHO_DO_TITULO_SUGERIDO = 100;
/** Começo de cada linha em que o título é procurado: o que vem depois seria cortado de todo modo. */
const COMECO_DA_LINHA = 300;

const emUmaLinha = (texto: string): string => texto.replace(/\s+/g, ' ').trim();

// O que abre um nome (".NET", "(Remoto) Analista") e o que o fecha ("C#", "C++", "(PcD)") fica.
const ENFEITE_NO_COMECO = /^(?:(?![.([]\p{L})[^\p{L}\p{N}])+/u;
const ENFEITE_NO_FIM = /[^\p{L}\p{N})\]#+%.!?"”'’ªº]+$/u;

/** Primeira linha com letras ou números, sem o que a enfeita. */
function primeiraLinha(texto: string): string {
  for (const bruta of texto.split('\n')) {
    const linha = emUmaLinha(bruta.slice(0, COMECO_DA_LINHA)).replace(ENFEITE_NO_COMECO, '').replace(ENFEITE_NO_FIM, '');
    if (linha !== '') return linha;
  }
  return '';
}

/**
 * Sugere o título a partir da primeira linha com letras ou números do texto colado, sem o
 * marcador de lista, os emojis e os sinais de negrito das mensagens ("*Vaga de Caixa*"). O texto
 * passa antes pela limpeza das descrições: no código de uma página, vale o que ela mostra.
 */
export function sugerirTitulo(texto: string): string {
  const linha = primeiraLinha(textoDeDescricao(texto.slice(0, LIMITES_DA_VAGA_COLADA.texto)) ?? '');
  if (linha.length <= TAMANHO_DO_TITULO_SUGERIDO) return linha;
  // Corta em um espaço, para não deixar uma palavra pela metade.
  const inicio = linha.slice(0, TAMANHO_DO_TITULO_SUGERIDO + 1);
  const espaco = inicio.lastIndexOf(' ');
  return (espaco > 0 ? inicio.slice(0, espaco) : linha.slice(0, TAMANHO_DO_TITULO_SUGERIDO)).replace(/[\s,;:.–—-]+$/, '');
}

const SIGLAS_DOS_ESTADOS = new Set(
  'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '),
);

/**
 * "Recife - PE", "Recife, pe" e "Recife/PE" -> "Recife / PE", o formato das outras vagas. É o
 * que permite reconhecer que a vaga colada é a mesma que uma busca já trouxe.
 */
export function normalizarLocal(texto: string): string | null {
  const local = emUmaLinha(texto).slice(0, LIMITES_DA_VAGA_COLADA.local).trim();
  if (local === '') return null;
  const partes = local.match(/^(.*[^\s/,(–—-])\s*[/,(–—-]\s*([a-z]{2})\s*\)?$/i);
  const sigla = partes?.[2].toUpperCase();
  return partes && sigla && SIGLAS_DOS_ESTADOS.has(sigla) ? `${partes[1]} / ${sigla}` : local;
}

/**
 * Lê o link informado pela pessoa. Devolve o endereço por extenso, como o navegador o entende
 * (é ele que aparece na confirmação e é ele que abre), ou `null` quando não serve.
 */
export function lerLinkColado(texto: string): string | null {
  const informado = texto.trim();
  if (informado.length > LIMITES_DA_VAGA_COLADA.link) return null;
  return lerLinkSeguro(informado)?.href ?? null;
}

export interface ProblemaDaVagaColada {
  campo: 'texto' | 'titulo' | 'url';
  mensagem: string;
}

/** Explica o que falta para a vaga poder ser analisada, ou devolve `null` quando está tudo certo. */
export function problemaDaVagaColada({ texto, titulo, url }: { texto: string; titulo: string; url: string }): ProblemaDaVagaColada | null {
  if (texto.trim() === '') return { campo: 'texto', mensagem: 'Cole o texto da vaga.' };
  if (texto.length > LIMITES_DA_VAGA_COLADA.texto) {
    return { campo: 'texto', mensagem: 'O texto passa do limite de 50 mil caracteres. Deixe só o anúncio da vaga.' };
  }
  // A conta é sobre as letras e os números, que são o que o app compara.
  if (normalizar(texto).length < LIMITES_DA_VAGA_COLADA.minimoDoTexto) {
    return { campo: 'texto', mensagem: 'O texto está curto demais para analisar. Cole o anúncio inteiro, com os requisitos.' };
  }
  if (!/[\p{L}\p{N}]/u.test(titulo)) return { campo: 'titulo', mensagem: 'Informe o título da vaga.' };
  if (emUmaLinha(titulo).length > LIMITES_DA_VAGA_COLADA.titulo) {
    return { campo: 'titulo', mensagem: `O título pode ter no máximo ${LIMITES_DA_VAGA_COLADA.titulo} caracteres.` };
  }
  if (url.trim() !== '' && lerLinkColado(url) === null) {
    return { campo: 'url', mensagem: 'Este link não serve. Use o endereço completo do anúncio, começando com https://, ou deixe o campo vazio.' };
  }
  return null;
}

interface VagaComOrigens {
  origens: ReadonlyArray<OrigemDaVaga>;
}

/** O link que a pessoa informou ao colar a vaga (o mais recente, se colou mais de uma vez). */
export function linkDaVagaColada(vaga: VagaComOrigens): string | null {
  return vaga.origens.filter((origem) => origem.plataforma === 'manual' && origem.url !== null).at(-1)?.url ?? null;
}

/**
 * O que a pessoa informou ao colar a vaga, para ela corrigir. `null` quando a vaga também veio de
 * uma busca: aí valem os dados da plataforma.
 */
export function dadosParaCorrigir(vaga: VagaRegistro): Required<VagaColada> | null {
  if (vaga.descricao === null || vaga.origens.some((origem) => origem.plataforma !== 'manual')) return null;
  return {
    texto: vaga.descricao,
    titulo: vaga.titulo,
    empresa: empresaIdentificada(vaga.empresa) ? vaga.empresa : '',
    local: vaga.local ?? '',
    url: linkDaVagaColada(vaga) ?? '',
  };
}

/**
 * Como a página original da vaga pode ser aberta. "direto": veio de uma plataforma, ou o link
 * colado é de um site conhecido. "confirmar": o link colado é de um site que o app não conhece, e
 * só abre depois de a pessoa ver o endereço inteiro. "sem-link": foi colada sem link.
 */
export function comoAbrirAVaga(vaga: VagaComOrigens): 'direto' | 'confirmar' | 'sem-link' {
  if (vaga.origens.some((origem) => origem.plataforma !== 'manual')) return 'direto';
  const link = linkDaVagaColada(vaga);
  if (link === null) return 'sem-link';
  return linkPermitido(link) ? 'direto' : 'confirmar';
}
