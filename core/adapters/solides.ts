// Conector da Sólides (vagas.solides.com.br).
//
// Usa o servidor MCP público que a própria Sólides oferece para a consulta das vagas, sem login:
// mensagens JSON-RPC por HTTP, dentro de uma sessão aberta pelo pedido "initialize". A listagem
// traz só um trecho da descrição; a completa vem de outra ferramenta, uma vaga por vez. Se ela
// não trouxer o texto, a página da vaga serve de reserva: publica os dados no formato
// schema.org/JobPosting, como a do Vagas.com.

import { parse } from 'node-html-parser';
import type { ClienteHttp, RespostaHttp } from '../coleta/http.ts';
import { ErroColeta } from '../coleta/http.ts';
import { linkPermitido } from '../coleta/links.ts';
import {
  comoCodigo,
  comoObjeto,
  comoTexto,
  inferirModalidade,
  interpretarData,
  limparTextoLongo,
  nomeDaEmpresa,
  paraSlug,
  semAcentos,
  separarFrasesColadas,
  separarItensColados,
  separarTitulosColados,
  textoDeDescricao,
} from '../coleta/texto.ts';
import type { Adaptador, FiltroBusca, ResultadoBusca, Vaga } from './tipos.ts';

export const CONFIG_SOLIDES = {
  urlMcp: 'https://mcp.solides.com.br/ats/candidate',
  versaoDoProtocolo: '2025-06-18',
  origemDasVagas: 'https://vagas.solides.com.br',
  porPagina: 50,
};

type Campos = Record<string, unknown>;

// --- Protocolo -------------------------------------------------------------------

function lerJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    return undefined;
  }
}

/**
 * Mensagens JSON-RPC de uma resposta, que vem como JSON puro ou como fluxo de eventos
 * (text/event-stream). No fluxo, o conteúdo de um evento pode ocupar mais de uma linha "data:",
 * e o servidor pode mandar avisos antes do resultado.
 */
function lerMensagens(corpo: string): Campos[] {
  const inteira = lerJson(corpo);
  const lidas =
    inteira !== undefined
      ? [inteira]
      : corpo
          .replace(/\r\n?/g, '\n')
          .split(/\n{2,}/)
          .flatMap((evento) => {
            const linhas = evento
              .split('\n')
              .filter((linha) => linha.startsWith('data:'))
              .map((linha) => linha.slice(5).trim());
            const juntas = lerJson(linhas.join('\n'));
            return juntas !== undefined ? [juntas] : linhas.map(lerJson);
          });
  return lidas.flat().map(comoObjeto);
}

const falhaDeFormato = (mensagem: string) => new ErroColeta('formato', mensagem, CONFIG_SOLIDES.urlMcp);

/** Trecho de uma mensagem do servidor que cabe em um registro de erro. */
const trechoDe = (texto: unknown): string => comoTexto(texto)?.slice(0, 200) ?? 'sem explicação';

/** Resultado do pedido `id` em uma resposta do servidor. */
export function lerResultadoMcp(corpo: string, id: number): Campos {
  // Uma mensagem com "method" é um aviso ou um pedido do servidor, não uma resposta.
  const mensagens = lerMensagens(corpo).filter((mensagem) => mensagem.method === undefined);
  const resposta =
    mensagens.find((mensagem) => String(mensagem.id) === String(id)) ??
    // Quando não consegue ler o pedido, o servidor não sabe a qual deles está respondendo.
    mensagens.find((mensagem) => mensagem.error !== undefined && (mensagem.id ?? null) === null);
  if (!resposta) throw falhaDeFormato('A resposta da Sólides não traz o resultado do pedido');
  if (resposta.error !== undefined) {
    throw falhaDeFormato(`A Sólides respondeu com erro: ${trechoDe(comoObjeto(resposta.error).message)}`);
  }
  if (typeof resposta.result !== 'object' || resposta.result === null) {
    throw falhaDeFormato('A resposta da Sólides não traz o resultado do pedido');
  }
  return comoObjeto(resposta.result);
}

interface RespostaDaFerramenta {
  /** Dados devolvidos, que chegam como JSON dentro de um texto; `null` quando não são JSON. */
  dados: Campos | null;
  /** Preenchido quando a ferramenta avisou que não conseguiu atender ao pedido. */
  falha: ErroColeta | null;
}

export function lerRespostaDaFerramenta(resultado: Campos): RespostaDaFerramenta {
  const textos = (Array.isArray(resultado.content) ? resultado.content : [])
    .map((parte) => comoObjeto(parte).text)
    .filter((texto): texto is string => typeof texto === 'string');
  if (resultado.isError === true) {
    return { dados: null, falha: falhaDeFormato(`A Sólides não atendeu ao pedido: ${trechoDe(textos[0])}`) };
  }
  const dados = textos.map(lerJson).find((lido) => typeof lido === 'object' && lido !== null && !Array.isArray(lido));
  return { dados: dados === undefined ? null : comoObjeto(dados), falha: null };
}

/**
 * O servidor esquece as sessões paradas. Sem a sessão, ele responde 400 pedindo o "Session ID";
 * com uma que já não existe, 404, ou um erro que fala dela ("Session not found", "Server not
 * initialized"). Nada disso é recusa do site.
 */
const sessaoPerdida = (resposta: RespostaHttp, falha: ErroColeta): boolean =>
  resposta.status === 404 || /session|initiali[sz]ed/i.test(resposta.status === 400 ? resposta.texto : falha.message);

function criarClienteMcp(http: ClienteHttp, identificacao: { nome: string; versao: string }) {
  let ultimoId = 0;
  /** Sessão em uso, ou sendo aberta. Pedidos simultâneos esperam pela mesma. */
  let sessao: Promise<string | null> | null = null;

  async function enviar(method: string, params: Campos, idDaSessao: string | null) {
    const id = ++ultimoId;
    const resposta = await http.enviarJson(
      CONFIG_SOLIDES.urlMcp,
      { jsonrpc: '2.0', id, method, params },
      {
        cabecalhos: {
          Accept: 'application/json, text/event-stream',
          ...(idDaSessao === null ? {} : { 'Mcp-Session-Id': idDaSessao }),
        },
        statusAceitos: [400, 404],
      },
    );
    return { id, resposta };
  }

  function recusado({ status, texto }: RespostaHttp): ErroColeta {
    const corpo = comoObjeto(lerJson(texto));
    const mensagem = comoObjeto(corpo.error).message ?? corpo.message;
    // Este 404 fala do endereço do servidor ou da sessão. Com o número no erro, quem chama o
    // tomaria pelo de um anúncio que saiu do ar.
    return new ErroColeta(
      'http',
      `A Sólides recusou o pedido (${status}): ${trechoDe(mensagem)}`,
      CONFIG_SOLIDES.urlMcp,
      status === 404 ? null : status,
    );
  }

  async function abrirSessao(): Promise<string | null> {
    const { id, resposta } = await enviar(
      'initialize',
      {
        protocolVersion: CONFIG_SOLIDES.versaoDoProtocolo,
        capabilities: {},
        clientInfo: { name: identificacao.nome, version: identificacao.versao },
      },
      null,
    );
    if (resposta.status >= 400) throw recusado(resposta);
    lerResultadoMcp(resposta.texto, id);
    return resposta.cabecalho('mcp-session-id');
  }

  return {
    /** Chama uma ferramenta do servidor. Uma sessão perdida é refeita uma única vez por chamada. */
    async chamar(name: string, argumentos: Campos): Promise<RespostaDaFerramenta> {
      for (let tentativa = 1; ; tentativa++) {
        const atual = (sessao ??= abrirSessao());
        let idDaSessao: string | null;
        try {
          idDaSessao = await atual;
        } catch (erro) {
          if (sessao === atual) sessao = null;
          throw erro;
        }
        const { id, resposta } = await enviar('tools/call', { name, arguments: argumentos }, idDaSessao);
        const recusa = resposta.status >= 400;
        let falha: ErroColeta;
        try {
          if (recusa) throw recusado(resposta);
          return lerRespostaDaFerramenta(lerResultadoMcp(resposta.texto, id));
        } catch (erro) {
          if (!(erro instanceof ErroColeta)) throw erro;
          falha = erro;
        }
        // O servidor pode ter perdido a sessão sem dizer: a chamada seguinte abre outra. Uma nova já
        // pode ter sido aberta por outra chamada enquanto esta esperava a resposta.
        if (sessao === atual) sessao = null;
        if (tentativa === 1 && sessaoPerdida(resposta, falha)) continue;
        if (recusa) throw falha;
        return { dados: null, falha };
      }
    },
  };
}

// --- Leitura das vagas ---------------------------------------------------------------

/** "Não informado", "Não especificado" e "A combinar" são ausência de dado. */
function informado(valor: unknown): string | null {
  const texto = comoTexto(valor);
  return texto !== null && /^(?:nao (?:informad|especificad)[ao]|a combinar)$/.test(semAcentos(texto)) ? null : texto;
}

/** Link da vaga no site da Sólides, com a marca de origem que o servidor acrescenta. */
function linkDaVaga(valor: unknown, id: string): string {
  const recebido = comoCodigo(valor);
  if (recebido !== null && linkPermitido(recebido)) {
    const { host } = new URL(CONFIG_SOLIDES.origemDasVagas);
    const { hostname } = new URL(recebido);
    // Cada empresa tem um endereço próprio: "empresa.vagas.solides.com.br".
    if (hostname === host || hostname.endsWith(`.${host}`)) return recebido;
  }
  return enderecoDaPagina(id);
}

const enderecoDaPagina = (id: string) => `${CONFIG_SOLIDES.origemDasVagas}/vaga/${encodeURIComponent(id)}`;

/** Campos que a listagem e o detalhe trazem com o mesmo nome. */
function lerCampos(item: Campos) {
  const salario = informado(item.salario);
  return {
    local: informado(item.local)?.replace(/\s*\/\s*/g, ' / ') ?? null,
    modalidade: inferirModalidade(comoTexto(item.modalidade)) ?? (item.home_office === true ? ('remoto' as const) : null),
    // O servidor escreve os níveis sem acento.
    nivel: informado(item.senioridade)?.replace(/\bJunior\b/g, 'Júnior').replace(/\bSenior\b/g, 'Sênior') ?? null,
    publicadaEm: interpretarData(comoTexto(item.publicado_em)),
    salario: salario !== null && /[1-9]/.test(salario) ? salario : null,
  };
}

export function interpretarBuscaSolides(dados: unknown): ResultadoBusca {
  const corpo = comoObjeto(dados);
  const total = typeof corpo.total_vagas === 'number' ? corpo.total_vagas : null;
  if (!Array.isArray(corpo.vagas)) {
    if (total === 0) return { vagas: [], total, temMais: false };
    throw falhaDeFormato('A resposta da Sólides não tem a lista de vagas esperada');
  }

  const vagas: Vaga[] = [];
  for (const bruta of corpo.vagas) {
    const item = comoObjeto(bruta);
    const idExterno = comoCodigo(item.id);
    const titulo = comoTexto(item.titulo);
    // Sem identificador ou título não há como exibir nem deduplicar a vaga.
    if (!idExterno || !titulo) continue;
    const campos = lerCampos(item);
    const resumo = comoTexto(item.descricao);
    vagas.push({
      plataforma: 'solides',
      idExterno,
      url: linkDaVaga(item.link_candidatura, idExterno),
      titulo,
      empresa: nomeDaEmpresa(item.empresa),
      ...campos,
      modalidade: campos.modalidade ?? inferirModalidade(titulo, resumo),
      prazo: null,
      resumo,
      descricao: null,
    });
  }

  const paginaAtual = typeof corpo.pagina_atual === 'number' ? corpo.pagina_atual : 1;
  const temMais =
    typeof corpo.total_paginas === 'number' ? paginaAtual < corpo.total_paginas : corpo.vagas.length >= CONFIG_SOLIDES.porPagina;
  return { vagas, total, temMais };
}

/**
 * O servidor tira a marcação da descrição e deixa espaços no lugar: três ou mais entre blocos,
 * dois entre itens. Onde havia lista, sobra o marcador no meio da linha.
 */
function estruturarDescricaoSolides(bruta: unknown): string | null {
  if (typeof bruta !== 'string') return null;
  const comLinhas = bruta
    .replace(/[^\S\n]*•[^\S\n]*/g, '\n• ')
    .replace(/[^\S\n]{3,}/g, '\n\n')
    .replace(/(?<=[.!?:;])[^\S\n]{2,}/g, '\n');
  const texto = textoDeDescricao(comLinhas);
  return texto === null ? null : limparTextoLongo(separarItensColados(separarTitulosColados(separarFrasesColadas(texto))));
}

/** Lista que chega em uma linha ("Comissão, Vale refeição"). A vírgula dentro de um item vem seguida de minúscula. */
function secaoDaLista(titulo: string, valor: unknown): string {
  const itens = new Set((informado(valor) ?? '').split(/,\s+(?=[A-ZÀ-Ý0-9])/).filter((item) => item !== ''));
  return itens.size > 0 ? `\n\n${titulo}\n${[...itens].map((item) => `• ${item}`).join('\n')}` : '';
}

/** Completa a vaga com a resposta de `detalhar_vaga`; `null` quando ela não traz a descrição. */
export function interpretarDetalheSolides(dados: unknown, vaga: Vaga): Vaga | null {
  const item = comoObjeto(dados);
  const id = comoCodigo(item.id);
  const corpo = estruturarDescricaoSolides(item.descricao);
  if (corpo === null || (id !== null && id !== vaga.idExterno)) return null;

  // As habilidades e os benefícios, que o anúncio informa em campos separados, entram no fim, em
  // seções próprias: as primeiras contam na análise da vaga, e os segundos não.
  const descricao = corpo + secaoDaLista('Habilidades', item.habilidades) + secaoDaLista('Benefícios', item.beneficios);
  const campos = lerCampos(item);
  return {
    // O link do detalhe vem sem a marca de origem: fica o da listagem.
    ...vaga,
    empresa: comoTexto(item.empresa) === null ? vaga.empresa : nomeDaEmpresa(item.empresa),
    local: campos.local ?? vaga.local,
    modalidade: campos.modalidade ?? vaga.modalidade ?? inferirModalidade(corpo),
    nivel: campos.nivel ?? vaga.nivel,
    publicadaEm: campos.publicadaEm ?? vaga.publicadaEm,
    salario: campos.salario ?? vaga.salario,
    descricao,
  };
}

/** Completa a vaga com os dados estruturados da página dela; `null` quando não estão lá. */
export function interpretarPaginaSolides(html: string, vaga: Vaga): Vaga | null {
  for (const bloco of parse(html).querySelectorAll('script[type="application/ld+json"]')) {
    const anuncio = comoObjeto(lerJson(bloco.rawText));
    if (anuncio['@type'] !== 'JobPosting') continue;
    const descricao = textoDeDescricao(anuncio.description);
    if (descricao === null) continue;
    const endereco = comoObjeto(comoObjeto(anuncio.jobLocation).address);
    const local = [comoTexto(endereco.addressLocality), comoTexto(endereco.addressRegion)].filter(Boolean).join(' / ');
    return {
      ...vaga,
      local: vaga.local ?? (local === '' ? null : local),
      modalidade: vaga.modalidade ?? inferirModalidade(descricao),
      publicadaEm: vaga.publicadaEm ?? interpretarData(comoTexto(anuncio.datePosted)),
      prazo: interpretarData(comoTexto(anuncio.validThrough)) ?? vaga.prazo,
      descricao,
    };
  }
  return null;
}

// --- Conector --------------------------------------------------------------------------

function argumentosDaBusca(filtro: FiltroBusca): Campos {
  return {
    title: filtro.termo.trim(),
    page: Math.max(filtro.pagina ?? 1, 1),
    take: CONFIG_SOLIDES.porPagina,
    // Os valores aceitos pelo servidor são os mesmos do app.
    ...(filtro.modalidade ? { jobsType: [filtro.modalidade] } : {}),
  };
}

export function criarAdaptadorSolides(http: ClienteHttp, identificacao: { nome: string; versao: string }): Adaptador {
  const mcp = criarClienteMcp(http, identificacao);
  return {
    plataforma: 'solides',
    async buscar(filtro) {
      // Sem cargo, o servidor devolveria as vagas mais recentes, de qualquer área.
      if (paraSlug(filtro.termo) === '') return { vagas: [], total: 0, temMais: false };
      const { dados, falha } = await mcp.chamar('buscar_vagas', argumentosDaBusca(filtro));
      if (falha) throw falha;
      return interpretarBuscaSolides(dados);
    },
    async detalhar(vaga) {
      if (vaga.descricao) return vaga;
      const { dados, falha } = await mcp.chamar('detalhar_vaga', { id: vaga.idExterno });
      const completa = interpretarDetalheSolides(dados, vaga);
      if (completa) return completa;

      // Sem a descrição, a página da vaga decide: ou traz o texto, ou responde que o anúncio saiu
      // do ar (404), o que o motor sabe tratar.
      const pagina = enderecoDaPagina(vaga.idExterno);
      const daPagina = interpretarPaginaSolides(await http.obterTexto(pagina), vaga);
      if (daPagina) return daPagina;
      throw falha ?? new ErroColeta('formato', 'Nem o servidor nem a página da vaga trazem a descrição', pagina);
    },
  };
}
