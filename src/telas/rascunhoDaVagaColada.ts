// O que a pessoa já preencheu em "Analisar uma vaga". Fica guardado fora da tela: quem sai para
// copiar mais um trecho do anúncio, ou para carregar o currículo, encontra tudo no lugar ao voltar.

/** Complemento do endereço da tela de Vagas em que o painel aparece: "#/vagas/analisar". */
export const PARAMETRO_DE_ANALISAR = 'analisar';

export interface RascunhoDaVagaColada {
  texto: string;
  /** `null` enquanto a pessoa não mexe no título: vale a sugestão tirada do texto. */
  titulo: string | null;
  empresa: string;
  local: string;
  url: string;
}

export const RASCUNHO_VAZIO: RascunhoDaVagaColada = { texto: '', titulo: null, empresa: '', local: '', url: '' };

let guardado: RascunhoDaVagaColada = RASCUNHO_VAZIO;

export function rascunhoDaVagaColada(): RascunhoDaVagaColada {
  return guardado;
}

export function guardarRascunhoDaVagaColada(rascunho: RascunhoDaVagaColada): void {
  guardado = rascunho;
}
