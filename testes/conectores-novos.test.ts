// Testes dos conectores da Sólides, do Empregos.com.br e do Himalayas. Não fazem requisições
// de rede: as respostas são inventadas aqui, no formato em que cada site responde. No fim há
// uns poucos testes contra respostas gravadas, pulados quando elas não existem.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { criarAdaptadorEmpregos, interpretarBuscaEmpregos, montarUrlBuscaEmpregos, resolverValorNuxt } from '../core/adapters/empregos.ts';
import { criarAdaptadorHimalayas, interpretarBuscaHimalayas, montarUrlBuscaHimalayas } from '../core/adapters/himalayas.ts';
import {
  CONFIG_SOLIDES,
  criarAdaptadorSolides,
  interpretarBuscaSolides,
  interpretarDetalheSolides,
  lerRespostaDaFerramenta,
  lerResultadoMcp,
} from '../core/adapters/solides.ts';
import type { Vaga } from '../core/adapters/tipos.ts';
import { criarClienteHttp, ErroColeta } from '../core/coleta/http.ts';
import type { ClienteHttp, OpcoesDeEnvio, RespostaHttp } from '../core/coleta/http.ts';
import { linkPermitido } from '../core/coleta/links.ts';
import { dataDeSegundos, formatarSalario, nomeDaEmpresa, separarTitulosColados, textoDeDescricao } from '../core/coleta/texto.ts';
import { chaveDeDeduplicacao } from '../core/database/deduplicacao.ts';
import { textoParaCompetencias } from '../core/match/secoes.ts';

const erroDoTipo = (tipo: string, mensagem?: RegExp) => (erro: unknown) =>
  erro instanceof ErroColeta && erro.tipo === tipo && (mensagem === undefined || mensagem.test(erro.message));

/** Cliente HTTP que falha em tudo o que o teste não prevê. */
function clienteFalso(partes: Partial<ClienteHttp> = {}): ClienteHttp {
  const naoPrevista = async (url: string): Promise<never> => {
    throw new Error(`requisição não prevista no teste: ${url}`);
  };
  return { obterTexto: naoPrevista, obterJson: naoPrevista, enviarJson: naoPrevista, ...partes };
}

const vagaDeTeste = (partes: Partial<Vaga> = {}): Vaga => ({
  plataforma: 'solides',
  idExterno: '101',
  url: 'https://padaria.vagas.solides.com.br/vaga/101?applicationSource=solides-mcp',
  titulo: 'Padeiro',
  empresa: 'Padaria Exemplo',
  local: 'Recife / PE',
  modalidade: null,
  nivel: null,
  publicadaEm: '2026-12-20',
  prazo: null,
  salario: null,
  resumo: 'Trecho da listagem…',
  descricao: null,
  ...partes,
});

// --- Sólides ------------------------------------------------------------------------

interface PedidoMcp {
  id: number;
  method: string;
  params: { name?: string; arguments?: Record<string, unknown>; clientInfo?: unknown; protocolVersion?: string };
}

const comoEvento = (mensagem: unknown) => `id: sessao\nevent: message\ndata: ${JSON.stringify(mensagem)}\n\n`;
const resposta = (texto: string, status = 200, cabecalhos: Record<string, string> = {}): RespostaHttp => ({
  status,
  texto,
  cabecalho: (nome) => cabecalhos[nome.toLowerCase()] ?? null,
});
const conteudo = (id: number, dados: unknown, isError = false) => ({
  jsonrpc: '2.0',
  id,
  result: { content: [{ type: 'text', text: typeof dados === 'string' ? dados : JSON.stringify(dados) }], isError },
});
const SEM_SESSAO = resposta(JSON.stringify({ message: 'Session ID required in mcp-session-id header', stackTrace: [] }), 400);

/** Servidor MCP de mentira: abre sessões numeradas e responde às ferramentas com `atender`. */
function servidorMcp(atender: (pedido: PedidoMcp, sessao: string | undefined) => RespostaHttp | Promise<RespostaHttp>) {
  const pedidos: Array<PedidoMcp & { url: string; sessao: string | undefined; opcoes: OpcoesDeEnvio | undefined }> = [];
  let sessoes = 0;
  const enviarJson: ClienteHttp['enviarJson'] = async (url, corpo, opcoes) => {
    const pedido = corpo as PedidoMcp;
    const sessao = opcoes?.cabecalhos?.['Mcp-Session-Id'];
    pedidos.push({ ...pedido, url, sessao, opcoes });
    if (pedido.method === 'initialize') {
      return resposta(JSON.stringify({ jsonrpc: '2.0', id: pedido.id, result: { protocolVersion: '2025-06-18' } }), 200, {
        'mcp-session-id': `sessao-${++sessoes}`,
      });
    }
    return atender(pedido, sessao);
  };
  return { pedidos, enviarJson, aberturas: () => pedidos.filter((p) => p.method === 'initialize').length };
}

const IDENTIFICACAO = { nome: 'AppDeTeste', versao: '9.8.7' };

const LISTAGEM_SOLIDES = {
  total_vagas: 120,
  total_paginas: 3,
  pagina_atual: 1,
  vagas: [
    {
      id: '101',
      titulo: 'Padeiro(a) &amp; Confeiteiro',
      empresa: 'Padaria Exemplo LTDA',
      local: 'Recife/PE',
      modalidade: 'presencial',
      home_office: false,
      senioridade: 'Junior, Pleno',
      salario: 'Até R$ 2100',
      publicado_em: '2026-12-20',
      link_candidatura: 'https://padaria.vagas.solides.com.br/vaga/101?applicationSource=solides-mcp',
      descricao: 'Produzir pães&nbsp;e  bolos...',
    },
  ],
};

test('sólides: abre a sessão uma vez, com a identificação recebida, e busca com 50 vagas por página', async () => {
  const servidor = servidorMcp((pedido) => resposta(comoEvento(conteudo(pedido.id, LISTAGEM_SOLIDES))));
  const adaptador = criarAdaptadorSolides(clienteFalso(servidor), IDENTIFICACAO);

  const resultado = await adaptador.buscar({ termo: ' padeiro ', pagina: 2, modalidade: 'hibrido' });
  await adaptador.buscar({ termo: 'confeiteiro' });

  assert.deepEqual(servidor.pedidos.map((p) => p.method), ['initialize', 'tools/call', 'tools/call'], 'a sessão é reaproveitada');
  const [abertura, busca, outra] = servidor.pedidos;
  assert.equal(abertura.url, 'https://mcp.solides.com.br/ats/candidate');
  assert.deepEqual(abertura.params.clientInfo, { name: 'AppDeTeste', version: '9.8.7' });
  assert.equal(abertura.params.protocolVersion, '2025-06-18');
  assert.equal(abertura.sessao, undefined);
  assert.equal(busca.opcoes?.cabecalhos?.Accept, 'application/json, text/event-stream');
  assert.deepEqual([busca.sessao, outra.sessao], ['sessao-1', 'sessao-1']);
  assert.equal(busca.params.name, 'buscar_vagas');
  assert.deepEqual(busca.params.arguments, { title: 'padeiro', page: 2, take: 50, jobsType: ['hibrido'] });
  assert.deepEqual(outra.params.arguments, { title: 'confeiteiro', page: 1, take: 50 });
  assert.equal(new Set(servidor.pedidos.map((p) => p.id)).size, 3, 'cada pedido tem o seu id');

  assert.equal(resultado.total, 120);
  assert.equal(resultado.temMais, true);
  assert.deepEqual(resultado.vagas, [
    {
      plataforma: 'solides',
      idExterno: '101',
      url: 'https://padaria.vagas.solides.com.br/vaga/101?applicationSource=solides-mcp',
      titulo: 'Padeiro(a) & Confeiteiro',
      empresa: 'Padaria Exemplo LTDA',
      local: 'Recife / PE',
      modalidade: 'presencial',
      nivel: 'Júnior, Pleno',
      publicadaEm: '2026-12-20',
      prazo: null,
      salario: 'Até R$ 2100',
      resumo: 'Produzir pães e bolos...',
      descricao: null,
    },
  ]);
});

test('sólides: dois pedidos simultâneos esperam pela mesma sessão', async () => {
  const servidor = servidorMcp((pedido) => resposta(JSON.stringify(conteudo(pedido.id, LISTAGEM_SOLIDES))));
  const adaptador = criarAdaptadorSolides(clienteFalso(servidor), IDENTIFICACAO);
  await Promise.all([adaptador.buscar({ termo: 'padeiro' }), adaptador.buscar({ termo: 'confeiteiro' })]);
  assert.equal(servidor.aberturas(), 1);
});

const erroJsonRpc = (message: string, code = -32000) => JSON.stringify({ jsonrpc: '2.0', id: null, error: { code, message } });

test('sólides: sessão perdida (404, ou erro que fala dela) é refeita uma vez, sem virar bloqueio', async () => {
  for (const perdida of [
    SEM_SESSAO,
    resposta('', 404),
    resposta(erroJsonRpc('Bad Request: Server not initialized'), 400),
    resposta(erroJsonRpc('Session not found', -32001)),
  ]) {
    const servidor = servidorMcp((pedido, sessao) =>
      sessao === 'sessao-1' ? perdida : resposta(comoEvento(conteudo(pedido.id, LISTAGEM_SOLIDES))),
    );
    const adaptador = criarAdaptadorSolides(clienteFalso(servidor), IDENTIFICACAO);
    assert.equal((await adaptador.buscar({ termo: 'padeiro' })).vagas.length, 1);
    await adaptador.buscar({ termo: 'padeiro' });
    assert.deepEqual(servidor.pedidos.map((p) => p.sessao), [undefined, 'sessao-1', undefined, 'sessao-2', 'sessao-2']);
  }
});

test('sólides: se a sessão nova também se perde, o app desiste, e a próxima chamada recomeça do zero', async () => {
  for (const perdida of [SEM_SESSAO, resposta('', 404)]) {
    const servidor = servidorMcp(() => perdida);
    const adaptador = criarAdaptadorSolides(clienteFalso(servidor), IDENTIFICACAO);
    // Com o status 404 no erro, o motor daria a vaga por removida; ela não tem nada com isso.
    const semCulpaDaVaga = (erro: unknown) => erroDoTipo('http')(erro) && (erro as ErroColeta).status !== 404;
    await assert.rejects(adaptador.detalhar(vagaDeTeste()), semCulpaDaVaga);
    assert.equal(servidor.pedidos.length, 4, 'duas aberturas e duas chamadas');
    await assert.rejects(adaptador.buscar({ termo: 'padeiro' }), erroDoTipo('http'));
    assert.equal(servidor.pedidos.length, 8);
  }
});

test('sólides: recusa que não fala da sessão não é repetida, mas a chamada seguinte abre outra', async () => {
  const recusas = [resposta(JSON.stringify({ error: { message: 'parâmetro inválido' } }), 400), resposta(erroJsonRpc('Internal error')), resposta('<html></html>')];
  for (const recusa of recusas) {
    let recusar = true;
    const servidor = servidorMcp((pedido) => (recusar ? recusa : resposta(comoEvento(conteudo(pedido.id, LISTAGEM_SOLIDES)))));
    const adaptador = criarAdaptadorSolides(clienteFalso(servidor), IDENTIFICACAO);
    await assert.rejects(adaptador.buscar({ termo: 'padeiro' }), ErroColeta);
    assert.deepEqual(servidor.pedidos.map((p) => p.method), ['initialize', 'tools/call']);
    // O servidor pode ter perdido a sessão sem dizer: mantida, ela falharia até o app ser reaberto.
    recusar = false;
    assert.equal((await adaptador.buscar({ termo: 'padeiro' })).vagas.length, 1);
    assert.deepEqual(servidor.pedidos.slice(2).map((p) => [p.method, p.sessao]), [['initialize', undefined], ['tools/call', 'sessao-2']]);
  }
  const servidor = servidorMcp(() => recusas[0]);
  await assert.rejects(criarAdaptadorSolides(clienteFalso(servidor), IDENTIFICACAO).buscar({ termo: 'padeiro' }), erroDoTipo('http', /parâmetro inválido/));
});

test('sólides: 403 é bloqueio, e uma abertura de sessão que falhou é tentada de novo na chamada seguinte', async () => {
  let recusar = true;
  let chamadas = 0;
  const http = criarClienteHttp({
    intervaloMinMs: 0,
    intervaloMaxMs: 0,
    fetchImpl: (async (_url: unknown, init?: RequestInit) => {
      chamadas++;
      if (recusar) return new Response('', { status: 403 });
      const pedido = JSON.parse(String(init?.body)) as PedidoMcp;
      const mensagem = pedido.method === 'initialize' ? { jsonrpc: '2.0', id: pedido.id, result: {} } : conteudo(pedido.id, LISTAGEM_SOLIDES);
      return new Response(JSON.stringify(mensagem), { status: 200, headers: { 'mcp-session-id': 's' } });
    }) as typeof fetch,
  });
  const adaptador = criarAdaptadorSolides(http, IDENTIFICACAO);
  await assert.rejects(adaptador.buscar({ termo: 'padeiro' }), erroDoTipo('bloqueio'));
  assert.equal(chamadas, 1, 'a recusa não é repetida');
  recusar = false;
  assert.equal((await adaptador.buscar({ termo: 'padeiro' })).vagas.length, 1);
});

test('sólides: lê JSON puro e fluxo de eventos, escolhendo a mensagem com o id do pedido', () => {
  const certa = { jsonrpc: '2.0', id: 7, result: { certo: true } };
  const aviso = { jsonrpc: '2.0', method: 'notifications/message', params: { data: 'buscando' } };
  const outra = { jsonrpc: '2.0', id: 6, result: { certo: false } };
  const linha = (mensagem: unknown) => `data: ${JSON.stringify(mensagem)}`;

  assert.deepEqual(lerResultadoMcp(JSON.stringify(certa), 7), { certo: true });
  assert.deepEqual(lerResultadoMcp(JSON.stringify([outra, certa]), 7), { certo: true });
  // Um evento por mensagem, com quebras de linha do Windows.
  assert.deepEqual(lerResultadoMcp([aviso, outra, certa].map((m) => `event: message\r\n${linha(m)}\r\n\r\n`).join(''), 7), { certo: true });
  // Várias linhas "data:" sem linha em branco entre elas, uma mensagem em cada.
  assert.deepEqual(lerResultadoMcp([outra, aviso, certa].map(linha).join('\n'), 7), { certo: true });
  // Uma mensagem só, dividida em várias linhas "data:".
  const dividida = JSON.stringify(certa, null, 2).split('\n').map((parte) => `data: ${parte}`).join('\n');
  assert.deepEqual(lerResultadoMcp(`: comentário\n${dividida}\n\n`, 7), { certo: true });
  // Um pedido do servidor pode ter o mesmo número do nosso.
  assert.deepEqual(lerResultadoMcp(`${linha({ jsonrpc: '2.0', id: 7, method: 'ping' })}\n\n${linha(certa)}`, 7), { certo: true });

  for (const corpo of ['', '<html>manutenção</html>', 'data: {"jsonrpc":"2.0","id":7,"resu', linha(outra), linha({ id: 7 }), linha({ id: 7, result: null })]) {
    assert.throws(() => lerResultadoMcp(corpo, 7), erroDoTipo('formato'), corpo);
  }
});

test('sólides: erro JSON-RPC e erro da ferramenta viram erro de formato, com a mensagem do servidor', async () => {
  assert.throws(() => lerResultadoMcp('{"jsonrpc":"2.0","id":7,"error":{"code":-32602,"message":"Invalid params"}}', 7), erroDoTipo('formato', /Invalid params/));
  assert.throws(() => lerResultadoMcp('{"jsonrpc":"2.0","id":null,"error":{"message":"Parse error"}}', 7), erroDoTipo('formato', /Parse error/));

  const servidor = servidorMcp((pedido) => resposta(comoEvento(conteudo(pedido.id, 'Serviço de busca indisponível', true))));
  const adaptador = criarAdaptadorSolides(clienteFalso({ ...servidor, obterTexto: async () => '<html></html>' }), IDENTIFICACAO);
  await assert.rejects(adaptador.buscar({ termo: 'padeiro' }), erroDoTipo('formato', /Serviço de busca indisponível/));
  await assert.rejects(adaptador.detalhar(vagaDeTeste()), erroDoTipo('formato', /Serviço de busca indisponível/));

  // Texto que não é JSON, ou JSON sem a lista de vagas.
  for (const dados of ['tudo certo', { ok: true }, [1, 2]]) {
    const estranho = servidorMcp((pedido) => resposta(JSON.stringify(conteudo(pedido.id, dados))));
    await assert.rejects(criarAdaptadorSolides(clienteFalso(estranho), IDENTIFICACAO).buscar({ termo: 'padeiro' }), erroDoTipo('formato'));
  }
});

test('sólides: campos ausentes ou estranhos não derrubam a página, e vaga sem id ou título é pulada', () => {
  const { vagas, total, temMais } = interpretarBuscaSolides({
    vagas: [
      null,
      'texto',
      { titulo: 'Sem id' },
      { id: 1 },
      { id: 2, titulo: 'Só o mínimo' },
      { id: '3', titulo: 'Padeiro', empresa: ['x'], local: 5, modalidade: {}, salario: 'A combinar', publicado_em: 20261220, senioridade: 'Não informado', descricao: 9 },
      { id: '4', titulo: 'Padeiro home office', empresa: 'Confidencial', local: 'Não informado', salario: 'Não informado' },
      { id: '5', titulo: 'Atendente', home_office: true, salario: 'R$ 0' },
    ],
  });
  assert.deepEqual(vagas.map((v) => v.idExterno), ['2', '3', '4', '5']);
  assert.equal(total, null);
  assert.equal(temMais, false);
  assert.deepEqual(vagas[0], {
    plataforma: 'solides', idExterno: '2', url: 'https://vagas.solides.com.br/vaga/2', titulo: 'Só o mínimo',
    empresa: 'Empresa não informada', local: null, modalidade: null, nivel: null, publicadaEm: null, prazo: null,
    salario: null, resumo: null, descricao: null,
  });
  assert.deepEqual([vagas[1].salario, vagas[1].publicadaEm, vagas[1].nivel], [null, null, null]);
  assert.deepEqual([vagas[2].local, vagas[2].salario, vagas[2].modalidade], [null, null, 'remoto']);
  assert.deepEqual([vagas[3].modalidade, vagas[3].salario], ['remoto', null]);

  assert.deepEqual(interpretarBuscaSolides({ total_vagas: 0 }), { vagas: [], total: 0, temMais: false });
  assert.equal(interpretarBuscaSolides({ vagas: [], pagina_atual: 3, total_paginas: 3 }).temMais, false);
});

test('sólides: link fora do padrão dá lugar ao da página da vaga', () => {
  const linkDe = (link_candidatura: unknown) => interpretarBuscaSolides({ vagas: [{ id: '8', titulo: 'Padeiro', link_candidatura }] }).vagas[0].url;
  const daEmpresa = 'https://padaria.vagas.solides.com.br/vaga/8?applicationSource=solides-mcp&copy=1';
  assert.equal(linkDe(daEmpresa), daEmpresa, 'o link é mantido como veio');
  for (const estranho of [
    undefined, 7, 'não é um link', 'javascript:alert(1)',
    'http://padaria.vagas.solides.com.br/vaga/8',
    'https://vagas.solides.com.br.site-falso.com/vaga/8',
    'https://usuario:senha@vagas.solides.com.br/vaga/8',
    // Permitido no app, mas não é um endereço da Sólides.
    'https://www.google.com/search?q=vaga',
  ]) {
    assert.equal(linkDe(estranho), 'https://vagas.solides.com.br/vaga/8');
  }
});

test('sólides: detalhar traz a descrição completa, com habilidades e benefícios em seções próprias', async () => {
  const servidor = servidorMcp((pedido) =>
    resposta(
      comoEvento(
        conteudo(pedido.id, {
          id: '101',
          titulo: 'Padeiro',
          empresa: 'Padaria Exemplo LTDA',
          local: 'Olinda/PE',
          modalidade: 'hibrido',
          salario: 'R$ 2000 - R$ 2500',
          publicado_em: '2026-12-21',
          habilidades: 'Fermentação natural, Domínio de ferramentas, especialmente Excel',
          beneficios: 'Vale transporte, Vale refeição, Vale transporte',
          link_candidatura: 'https://padaria.vagas.solides.com.br/vaga/101',
          descricao: 'Produção diária de pães.    Preparar massas  • Assar  • Embalar. Requisitos: Curso técnico;  Experiência.',
        }),
      ),
    ),
  );
  const adaptador = criarAdaptadorSolides(clienteFalso(servidor), IDENTIFICACAO);
  const resumida = vagaDeTeste();
  const completa = await adaptador.detalhar(resumida);

  assert.deepEqual(servidor.pedidos[1].params, { name: 'detalhar_vaga', arguments: { id: '101' } });
  assert.equal(
    completa.descricao,
    [
      'Produção diária de pães.', '', 'Preparar massas', '• Assar', '• Embalar.', 'Requisitos: Curso técnico;', 'Experiência.', '',
      'Habilidades', '• Fermentação natural', '• Domínio de ferramentas, especialmente Excel', '',
      'Benefícios', '• Vale transporte', '• Vale refeição',
    ].join('\n'),
  );
  assert.equal(completa.url, resumida.url, 'o link da listagem, com a marca de origem, é mantido');
  assert.equal(completa.resumo, resumida.resumo);
  assert.deepEqual([completa.local, completa.modalidade, completa.salario, completa.publicadaEm], ['Olinda / PE', 'hibrido', 'R$ 2000 - R$ 2500', '2026-12-21']);

  // Já completa: nenhum pedido novo.
  assert.equal(await adaptador.detalhar(completa), completa);
  assert.equal(servidor.pedidos.length, 2);
});

test('sólides: sem descrição na resposta, a página da vaga serve de reserva', async () => {
  const pagina = (dados: unknown) =>
    `<html><head><script type="application/ld+json">{malformado</script><script type="application/ld+json">${JSON.stringify(dados)}</script></head></html>`;
  const anuncio = {
    '@type': 'JobPosting',
    description: '<h2>Sobre a vaga</h2><ul><li><div><p>Assar p&atilde;es</p></div></li><li>Atender</li></ul>',
    datePosted: '2026-12-19',
    validThrough: '2027-01-31',
    jobLocation: { address: { addressLocality: 'Recife', addressRegion: 'PE' } },
  };
  for (const dados of [{ id: '101', titulo: 'Padeiro' }, 'Vaga sem detalhes', { id: '999', descricao: 'De outra vaga' }]) {
    const enderecos: string[] = [];
    const servidor = servidorMcp((pedido) => resposta(JSON.stringify(conteudo(pedido.id, dados))));
    const obterTexto = async (url: string) => {
      enderecos.push(url);
      return pagina(anuncio);
    };
    const adaptador = criarAdaptadorSolides(clienteFalso({ ...servidor, obterTexto }), IDENTIFICACAO);
    const completa = await adaptador.detalhar(vagaDeTeste({ local: null, publicadaEm: null }));
    assert.deepEqual(enderecos, ['https://vagas.solides.com.br/vaga/101']);
    assert.equal(completa.descricao, 'Sobre a vaga\n• Assar pães\n• Atender');
    assert.deepEqual([completa.local, completa.publicadaEm, completa.prazo], ['Recife / PE', '2026-12-19', '2027-01-31']);
  }

  // Um erro no lugar da resposta também leva à página, seja da ferramenta ou do servidor.
  for (const erro of [(id: number) => JSON.stringify(conteudo(id, 'Falhou', true)), () => erroJsonRpc('Internal error', -32603), () => '']) {
    const falho = servidorMcp((pedido) => resposta(erro(pedido.id)));
    const adaptador = criarAdaptadorSolides(clienteFalso({ ...falho, obterTexto: async () => pagina(anuncio) }), IDENTIFICACAO);
    assert.match((await adaptador.detalhar(vagaDeTeste())).descricao ?? '', /Assar pães/);
  }

  const servidor = servidorMcp((pedido) => resposta(JSON.stringify(conteudo(pedido.id, {}))));
  const semDados = criarAdaptadorSolides(clienteFalso({ ...servidor, obterTexto: async () => pagina({ '@type': 'Organization' }) }), IDENTIFICACAO);
  await assert.rejects(semDados.detalhar(vagaDeTeste()), erroDoTipo('formato'));

  // Anúncio que saiu do ar: o 404 da página é o que diz isso ao motor.
  const foraDoAr = criarAdaptadorSolides(
    clienteFalso({ ...servidor, obterTexto: async (url) => Promise.reject(new ErroColeta('http', 'Resposta 404', url, 404)) }),
    IDENTIFICACAO,
  );
  await assert.rejects(foraDoAr.detalhar(vagaDeTeste()), (erro) => erroDoTipo('http')(erro) && (erro as ErroColeta).status === 404);
});

test('sólides: cargo sem letras nem números não consulta o servidor', async () => {
  assert.deepEqual(await criarAdaptadorSolides(clienteFalso(), IDENTIFICACAO).buscar({ termo: '---' }), { vagas: [], total: 0, temMais: false });
});

// --- Empregos.com.br -----------------------------------------------------------------

/** Escreve um valor no formato do bloco do Nuxt: uma lista em que cada valor aponta para outro. */
function paraBloco(valor: unknown): unknown[] {
  const bloco: unknown[] = [];
  const guardar = (item: unknown): number => {
    if (item === undefined) return -1;
    const posicao = bloco.push(null) - 1;
    if (Array.isArray(item)) bloco[posicao] = item.map(guardar);
    else if (typeof item === 'object' && item !== null) {
      bloco[posicao] = Object.fromEntries(Object.entries(item).map(([chave, conteudoDoCampo]) => [chave, guardar(conteudoDoCampo)]));
    } else bloco[posicao] = item;
    return posicao;
  };
  // Como no site, a raiz e os dados ficam dentro de invólucros reativos.
  bloco.push(['ShallowReactive', 1]);
  guardar(valor);
  return bloco;
}

const vagaDoSite = (partes: Record<string, unknown> = {}) => ({
  referenceId: 501,
  title: 'Vendedor',
  role: { name: 'Vendedor', hierarchicalLevel: 'Administrativo/ Vendas' },
  description: 'Atender clientes na loja.',
  workplaceTypes: 'Presencial',
  location: [{ city: 'Goiânia', state: 'GO' }],
  company: { name: 'Loja Exemplo' },
  salary: { min: null, max: null, format: null },
  createdAt: '2026-12-20T12:00:00.000',
  applyUrl: 'https://outro-site.test/candidatura',
  ...partes,
});

interface OpcoesDaPagina {
  proxima?: boolean;
  links?: string[];
  busca?: Record<string, unknown>;
}

function paginaDoSite(vagas: unknown, { proxima = true, links, busca = {} }: OpcoesDaPagina = {}): string {
  const ids = (Array.isArray(vagas) ? vagas : []).map((vaga) => (vaga as { referenceId?: unknown } | null)?.referenceId).filter(Boolean);
  const enderecos = links ?? ids.map((id) => `/vaga/${id}/anuncio-${id}`);
  const bloco = paraBloco({ data: { 'fetch-jobs': { jobCollection: vagas, totalJobCount: ids.length, ...busca } } });
  return `<!DOCTYPE html><html><head>${proxima ? '<link rel="next" href="https://www.empregos.com.br/vagas/x/2">' : ''}</head><body>
    ${enderecos.map((href) => `<a href="${href}">Mais detalhes</a>`).join('')}
    <script type="application/json" id="__NUXT_DATA__">${JSON.stringify(bloco).replaceAll('<', '\\u003C')}</script></body></html>`;
}

test('empregos: monta o endereço de busca pelo cargo, sem usar /buscar-vagas', () => {
  assert.equal(montarUrlBuscaEmpregos({ termo: 'Técnico de Enfermagem' }), 'https://www.empregos.com.br/vagas/tecnico-de-enfermagem');
  assert.equal(montarUrlBuscaEmpregos({ termo: 'vendedor', pagina: 2 }), 'https://www.empregos.com.br/vagas/vendedor/2');
  assert.throws(() => montarUrlBuscaEmpregos({ termo: ' - ' }), ErroColeta);
});

test('empregos: lê as vagas do bloco de dados, já com a descrição, e detalhar não faz requisição', async () => {
  const enderecos: string[] = [];
  const obterTexto = async (url: string) => {
    enderecos.push(url);
    return paginaDoSite([
      vagaDoSite({
        title: ' Vendedor&nbsp;Interno ',
        salary: { min: 1800, max: 2500.5, format: 'R$ 1,800.00' },
        workplaceTypes: 'Híbrido',
        description: 'Descrição: Atividades:Repor produtos;Conferir o estoque.Requisitos:Ensino médio.&nbsp;Benefícios: Academia',
      }),
    ]);
  };
  const adaptador = criarAdaptadorEmpregos(clienteFalso({ obterTexto }));
  const { vagas, total, temMais } = await adaptador.buscar({ termo: 'Vendedor' });

  assert.deepEqual(vagas, [
    {
      plataforma: 'empregos',
      idExterno: '501',
      url: 'https://www.empregos.com.br/vaga/501/anuncio-501',
      titulo: 'Vendedor Interno',
      empresa: 'Loja Exemplo',
      local: 'Goiânia / GO',
      modalidade: 'hibrido',
      nivel: 'Administrativo / Vendas',
      publicadaEm: '2026-12-20',
      prazo: null,
      salario: 'R$ 1.800 a R$ 2.500,50',
      resumo: null,
      descricao: 'Atividades:\n• Repor produtos\n• Conferir o estoque.\nRequisitos:\nEnsino médio.\nBenefícios: Academia',
    },
  ]);
  assert.equal(total, null);
  assert.equal(temMais, true);
  assert.equal(await adaptador.detalhar(vagas[0]), vagas[0]);
  assert.deepEqual(enderecos, ['https://www.empregos.com.br/vagas/vendedor']);
});

test('empregos: descrição em HTML vira texto com parágrafos e listas', () => {
  const description = '<p><strong>Requisitos</strong></p><ul><li>Ensino m&eacute;dio</li><li>CNH&nbsp;B</li></ul><p>Venha!</p>';
  const [vaga] = interpretarBuscaEmpregos(paginaDoSite([vagaDoSite({ description })]), 'vendedor').vagas;
  assert.equal(vaga.descricao, 'Requisitos\n• Ensino médio\n• CNH B\n\nVenha!');
});

test('empregos: campos ausentes não derrubam a página; vaga sem id, título ou link é pulada', () => {
  const { vagas } = interpretarBuscaEmpregos(
    paginaDoSite(
      [
        null,
        'texto',
        vagaDoSite({ referenceId: undefined }),
        vagaDoSite({ referenceId: 1, title: undefined }),
        vagaDoSite({ referenceId: 2 }),
        { referenceId: 3, title: 'Vendedor' },
        vagaDoSite({
          referenceId: 4, role: 'x', description: 7, workplaceTypes: { a: 1 }, location: 'Goiânia', company: { name: 'CONFIDENCIAL' },
          salary: { min: 0, max: 0, format: 'R$ 0.00 - R$ 0.00' }, createdAt: 20261221,
        }),
        vagaDoSite({ referenceId: 5, location: [{ city: null, state: null }, { city: 'Anápolis', state: 'GO' }], role: { hierarchicalLevel: 'Outros' } }),
      ],
      { links: ['/vaga/1/a', '/vaga/3/c', '/vaga/4/d', '/vaga/5/e', 'https://site-falso.test/vaga/2/b', '/vagas/vendedor'] },
    ),
    'vendedor',
  );
  assert.deepEqual(vagas.map((v) => v.idExterno), ['3', '4', '5']);
  assert.deepEqual(vagas[0], {
    plataforma: 'empregos', idExterno: '3', url: 'https://www.empregos.com.br/vaga/3/c', titulo: 'Vendedor',
    empresa: 'Empresa não informada', local: null, modalidade: null, nivel: null, publicadaEm: null, prazo: null,
    salario: null, resumo: null, descricao: null,
  });
  assert.deepEqual([vagas[1].empresa, vagas[1].local, vagas[1].salario, vagas[1].publicadaEm], ['Empresa não informada', null, null, null]);
  assert.deepEqual([vagas[2].local, vagas[2].nivel], ['Anápolis / GO', null]);
});

test('empregos: o link da vaga pode vir do próprio bloco, desde que seja do site', () => {
  const linkDe = (campos: Record<string, unknown>) =>
    interpretarBuscaEmpregos(paginaDoSite([vagaDoSite(campos)], { links: ['/vaga/501/do-html'] }), 'vendedor').vagas[0].url;
  assert.equal(linkDe({ href: '/vaga/501/do-bloco' }), 'https://www.empregos.com.br/vaga/501/do-bloco');
  assert.equal(linkDe({ applyUrl: 'https://www.empregos.com.br/vaga/501/do-bloco?origem=x' }), 'https://www.empregos.com.br/vaga/501/do-bloco');
  assert.equal(linkDe({ applyUrl: 'https://site-falso.test/vaga/501/x' }), 'https://www.empregos.com.br/vaga/501/do-html');
  assert.equal(linkDe({ href: '/vaga/999/de-outra' }), 'https://www.empregos.com.br/vaga/501/do-html');
});

test('empregos: descarta os títulos sem relação com o cargo, com folga para sinônimos e para o cargo do site', () => {
  const clusters = JSON.stringify([{ name: 'X', items: [{ name: 'Consultor de Vendas', value: 95 }, { name: 'Operador de Caixa', value: 40 }] }]);
  const titulos = (termo: string, vagas: Array<[string, string]>, proximos: unknown = clusters) =>
    interpretarBuscaEmpregos(
      paginaDoSite(vagas.map(([title, name], indice) => vagaDoSite({ referenceId: 10 + indice, title, role: { name } })), { busca: { clusters: proximos } }),
      termo,
    ).vagas.map((v) => v.titulo);

  assert.deepEqual(
    titulos('Vendedor', [
      ['Vendedora de Loja', 'Outros'],
      ['Atendente de balcão', 'Vendedor'],
      ['Consultor(a) de Vendas Externas', 'Outros'],
      ['Operador de Caixa', 'Operador de Caixa'],
      ['Motorista', 'Motorista'],
    ]),
    ['Vendedora de Loja', 'Atendente de balcão', 'Consultor(a) de Vendas Externas'],
  );
  // Duas funções do mesmo tipo e de áreas diferentes não têm relação; a mesma área, sim.
  assert.deepEqual(
    titulos('Analista de Dados', [
      ['Analista de Dados Pleno', 'Outros'],
      ['Engenheiro de Dados', 'Outros'],
      ['Analista Fiscal', 'Analista Fiscal'],
    ]),
    ['Analista de Dados Pleno', 'Engenheiro de Dados'],
  );
  // Um cargo que é só o tipo de função continua valendo, e um cargo de uma letra não filtra nada.
  assert.deepEqual(titulos('Analista', [['Analista Fiscal', 'Outros'], ['Motorista', 'Motorista']]), ['Analista Fiscal']);
  assert.deepEqual(titulos('C', [['Desenvolvedor', 'Outros']]), ['Desenvolvedor']);
  // A lista de cargos próximos é um extra: em outro formato, é ignorada.
  for (const estranho of ['{quebrado', '7', [1, { items: 'x' }], { a: 1 }, null]) {
    assert.deepEqual(titulos('Vendedor', [['Vendedor', 'Outros'], ['Consultor de Vendas', 'Outros']], estranho), ['Vendedor']);
  }
});

test('empregos: siglas, estágio e aprendiz são reconhecidos escritos de outro jeito, sem ajuda dos cargos próximos', () => {
  const casos: Array<[termo: string, aceitos: string[], recusados: string[]]> = [
    ['Analista de RH', ['Analista de Recursos Humanos', 'Generalista de R.H.'], ['Analista Fiscal', 'Analista de Departamento Pessoal']],
    ['Assistente de Recursos Humanos', ['Assistente de RH'], ['Assistente de Logística']],
    ['Analista de BI', ['Analista de Business Intelligence'], ['Analista de Compras']],
    ['Auxiliar de TI', ['Auxiliar de Tecnologia da Informação', 'Técnico em Informática'], ['Auxiliar de Limpeza']],
    ['Analista de Departamento Pessoal', ['Analista de DP'], ['Analista Contábil']],
    ['Recepcionista', ['Auxiliar de recepção', 'Recepcionista bilíngue'], ['Secretária']],
    ['Estágio em Administração', ['Estagiário Administrativo', 'Estagiária de Administração'], ['Estágio em Direito']],
    ['Estagiário', ['Estágio em Direito'], ['Analista de Direito']],
    ['Jovem Aprendiz', ['Menor Aprendiz', 'Aprendiz Administrativo'], ['Assistente Jovem']],
    ['Engenheiro Civil', ['Engenheira Civil Júnior'], ['Engenheiro de Software']],
  ];
  for (const [termo, aceitos, recusados] of casos) {
    const vagas = [...aceitos, ...recusados].map((title, indice) => vagaDoSite({ referenceId: 10 + indice, title, role: null }));
    assert.deepEqual(interpretarBuscaEmpregos(paginaDoSite(vagas), termo).vagas.map((v) => v.titulo), aceitos, termo);
  }
});

test('empregos: temMais segue o link da próxima página e para quando nenhuma vaga tem relação', () => {
  const relacionada = vagaDoSite();
  const semRelacao = vagaDoSite({ referenceId: 502, title: 'Motorista', role: { name: 'Motorista' } });
  assert.equal(interpretarBuscaEmpregos(paginaDoSite([relacionada, semRelacao]), 'vendedor').temMais, true);
  assert.equal(interpretarBuscaEmpregos(paginaDoSite([relacionada], { proxima: false }), 'vendedor').temMais, false);
  assert.deepEqual(interpretarBuscaEmpregos(paginaDoSite([semRelacao]), 'vendedor'), { vagas: [], total: null, temMais: false });
});

test('empregos: busca sem resultado é lista vazia; bloco ausente, truncado ou irreconhecível é erro de formato', () => {
  const vazio = { vagas: [], total: null, temMais: false };
  assert.deepEqual(interpretarBuscaEmpregos(paginaDoSite([], { proxima: false }), 'vendedor'), vazio);
  assert.deepEqual(interpretarBuscaEmpregos(paginaDoSite(null), 'vendedor'), vazio);
  assert.deepEqual(interpretarBuscaEmpregos(paginaDoSite(undefined, { busca: { totalJobCount: 0 } }), 'vendedor'), vazio);

  const comBloco = (texto: string) => `<html><body><script type="application/json" id="__NUXT_DATA__">${texto}</script></body></html>`;
  const inteiro = JSON.stringify(paraBloco({ jobCollection: [vagaDoSite()] }));
  for (const html of [
    '',
    '<html><body>manutenção</body></html>',
    comBloco(''),
    comBloco(inteiro.slice(0, inteiro.length / 2)),
    comBloco('{"jobCollection":1}'),
    comBloco('[["Reactive",1],{"data":2},{}]'),
    comBloco('[{"jobCollection":99}]'),
    comBloco('[{"jobCollection":1},"texto"]'),
    // Um invólucro que aponta para ele mesmo.
    comBloco('[{"jobCollection":1},["Reactive",1]]'),
    // Várias vagas e nenhuma legível: os campos mudaram de nome.
    paginaDoSite(Array.from({ length: 5 }, () => ({ codigo: 1, cargo: 'Vendedor' }))),
  ]) {
    assert.throws(() => interpretarBuscaEmpregos(html, 'vendedor'), erroDoTipo('formato'), html.slice(0, 200));
  }
});

test('empregos: o leitor do bloco do Nuxt entende os tipos especiais e resiste a dados malformados', () => {
  assert.deepEqual(resolverValorNuxt([['Reactive', 1], [2, 2, -1, 99, 1.5, 'x'], 'ok'], 0), ['ok', 'ok', undefined, undefined, undefined, undefined]);
  assert.equal(resolverValorNuxt([['Date', '2026-12-21T10:00:00.000Z']], 0), '2026-12-21T10:00:00.000Z');
  assert.deepEqual(resolverValorNuxt([['Set', 1, 2], 'a', 'b'], 0), ['a', 'b']);
  assert.deepEqual({ ...(resolverValorNuxt([['Map', 1, 2, 3, 2], 'chave', 5, { a: 2 }], 0) as object) }, { chave: 5 });
  assert.deepEqual({ ...(resolverValorNuxt([['null', 'chave', 1], 5], 0) as object) }, { chave: 5 });
  assert.equal(resolverValorNuxt([['BigInt', '123']], 0), '123');
  assert.equal(resolverValorNuxt([['EmptyRef', 1], '_'], 0), undefined);
  assert.equal(resolverValorNuxt([['ShallowRef', 1], ['Ref', 2], 7], 0), 7);
  assert.equal(resolverValorNuxt([['Reactive']], 0), undefined);

  // O mesmo objeto usado em dois lugares não é uma referência circular.
  assert.deepEqual(resolverValorNuxt([[1, 1], [2], 'x'], 0), [['x'], ['x']]);

  // Referência circular: só o trecho que se repete fica de fora.
  const circular = resolverValorNuxt([{ nome: 1, pai: 0, filhos: 2 }, 'raiz', [0, 1]], 0) as Record<string, unknown>;
  assert.equal(circular.nome, 'raiz');
  assert.equal(circular.pai, undefined);
  assert.deepEqual(circular.filhos, [undefined, 'raiz']);

  // Uma chave "__proto__" vinda do site não alcança os outros objetos.
  const hostil = resolverValorNuxt(JSON.parse('[{"__proto__":1},{"invadido":2},true]') as unknown[], 0) as Record<string, unknown>;
  assert.equal(Object.getPrototypeOf(hostil), null);
  assert.equal(({} as Record<string, unknown>).invadido, undefined);

  // Aninhamento sem fim e listas que se multiplicam a cada nível param nos limites, e depressa.
  const inicio = Date.now();
  let fundo = resolverValorNuxt(Array.from({ length: 50_000 }, (_, i) => [i + 1]), 0);
  let niveis = 0;
  for (; Array.isArray(fundo); fundo = fundo[0]) niveis++;
  assert.ok(niveis > 5 && niveis < 50, `${niveis} níveis`);
  assert.ok(Array.isArray(resolverValorNuxt(Array.from({ length: 12 }, (_, i) => Array(1000).fill(i + 1)), 0)));
  assert.ok(Date.now() - inicio < 1000);
});

test('empregos: valores enormes pedidos muitas vezes não prendem a leitura da página', () => {
  const listaDeVagas = Array(200).fill(2);
  const comExtra = (extra: unknown, campos: Record<string, number> = {}) => [
    { jobCollection: 1 }, listaDeVagas, { referenceId: 3, title: 4, url: 5, extra: 6, ...campos }, 501, 'Vendedor', '/vaga/501/a', extra,
  ];
  const casos: Record<string, unknown[]> = {
    // A lista de um tipo especial, copiada a cada vez que é pedida.
    lista: [...comExtra(Array(4000).fill(7)), ['Date', ...Array(500_000).fill(0)]],
    campos: [...comExtra(Array(4000).fill(7)), Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`c${i}`, 99_999_999]))],
    posicoes: comExtra(Array(1_000_000).fill(-1)),
    texto: [...comExtra(Array(4000).fill(7), { description: 7, workplaceTypes: 6, location: 6 }), 'Atender clientes. '.repeat(5000)],
    titulo: comExtra(null, { title: 6 }).with(6, 'vendedor '.repeat(10_000)),
  };
  for (const [nome, bloco] of Object.entries(casos)) {
    const inicio = Date.now();
    const { vagas } = interpretarBuscaEmpregos(`<script id="__NUXT_DATA__">${JSON.stringify(bloco)}</script>`, 'vendedor');
    assert.equal(vagas.length, 200, nome);
    assert.ok(Date.now() - inicio < 3000, `${nome}: ${Date.now() - inicio} ms`);
  }
});

test('empregos: uma vaga circular no bloco não impede a leitura das outras', () => {
  const bloco = paraBloco({ jobCollection: [vagaDoSite(), vagaDoSite({ referenceId: 502 })] });
  const posicaoDaPrimeira = bloco.findIndex((valor) => typeof valor === 'object' && valor !== null && 'referenceId' in valor);
  const primeira = bloco[posicaoDaPrimeira] as Record<string, number>;
  Object.assign(primeira, { company: posicaoDaPrimeira, location: posicaoDaPrimeira, description: 10_000 });
  const html = `<a href="/vaga/501/a"></a><a href="/vaga/502/b"></a><script id="__NUXT_DATA__">${JSON.stringify(bloco)}</script>`;
  const { vagas } = interpretarBuscaEmpregos(html, 'vendedor');
  assert.deepEqual(vagas.map((v) => [v.idExterno, v.empresa, v.descricao]), [
    ['501', 'Empresa não informada', null],
    ['502', 'Loja Exemplo', 'Atender clientes na loja.'],
  ]);
});

test('empregos: filtra a modalidade no app, trata o fim da lista e repassa os erros do site', async () => {
  const html = paginaDoSite([
    vagaDoSite({ referenceId: 1, workplaceTypes: 'Remoto' }),
    vagaDoSite({ referenceId: 2, workplaceTypes: 'Presencial' }),
    vagaDoSite({ referenceId: 3, workplaceTypes: null }),
    vagaDoSite({ referenceId: 4, workplaceTypes: ['Presencial', 'Remoto'] }),
    vagaDoSite({ referenceId: 5, workplaceTypes: null, title: 'Vendedor (home office)' }),
  ]);
  const { vagas } = await criarAdaptadorEmpregos(clienteFalso({ obterTexto: async () => html })).buscar({ termo: 'vendedor', modalidade: 'remoto' });
  assert.deepEqual(vagas.map((v) => [v.idExterno, v.modalidade]), [['1', 'remoto'], ['3', null], ['4', null], ['5', 'remoto']]);

  const comStatus = (status: number) =>
    criarAdaptadorEmpregos(criarClienteHttp({ intervaloMinMs: 0, intervaloMaxMs: 0, fetchImpl: (async () => new Response('', { status })) as typeof fetch }));
  await assert.rejects(comStatus(403).buscar({ termo: 'vendedor' }), erroDoTipo('bloqueio'));
  await assert.rejects(comStatus(404).buscar({ termo: 'vendedor' }), erroDoTipo('http'));
  assert.deepEqual(await comStatus(404).buscar({ termo: 'vendedor', pagina: 2 }), { vagas: [], total: null, temMais: false });

  assert.deepEqual(await criarAdaptadorEmpregos(clienteFalso()).buscar({ termo: '---' }), { vagas: [], total: 0, temMais: false });
});

// --- Himalayas -------------------------------------------------------------------------

const AGORA = new Date('2026-12-22T15:00:00Z');
const emSegundos = (data: string) => Date.parse(data) / 1000;

const vagaRemota = (partes: Record<string, unknown> = {}) => ({
  guid: 'https://himalayas.app/companies/exemplo/jobs/analista',
  title: 'Analista de Dados',
  companyName: 'Exemplo &amp; Cia',
  applicationLink: 'https://himalayas.app/companies/exemplo/jobs/analista?utm_source=api&copy=1',
  excerpt: 'Trecho do anúncio.',
  description: '<h3>Requisitos</h3><ul>\n<li>\n<strong>SQL: </strong>avançado</li>\n<li>Python</li>\n</ul><p>Trabalho &amp; aprendizado.<br>Venha!</p>',
  employmentType: 'Full Time',
  seniority: ['Mid-level', 'Senior'],
  minSalary: 5000,
  maxSalary: 7000,
  currency: 'BRL',
  salaryPeriod: 'monthly',
  locationRestrictions: ['Brazil'],
  pubDate: emSegundos('2026-12-20T12:00:00Z'),
  expiryDate: emSegundos('2027-02-18T12:00:00Z'),
  ...partes,
});

test('himalayas: consulta só a primeira página, sem chave, e detalhar não faz requisição', async () => {
  const enderecos: string[] = [];
  const obterJson = async <T>(url: string) => {
    enderecos.push(url);
    return { totalCount: 61, offset: 0, limit: 20, jobs: [vagaRemota({ expiryDate: Date.now() / 1000 + 3600 })] } as T;
  };
  const adaptador = criarAdaptadorHimalayas(clienteFalso({ obterJson }));
  const { vagas, total, temMais } = await adaptador.buscar({ termo: 'gestão & dados', modalidade: 'remoto' });

  const url = new URL(enderecos[0]);
  assert.equal(url.origin + url.pathname, 'https://himalayas.app/jobs/api/search');
  assert.deepEqual([...url.searchParams], [['q', 'gestão & dados'], ['country', 'BR'], ['sort', 'recent']]);
  assert.equal(total, 61);
  assert.equal(temMais, false, 'o robots.txt do site veda os endereços com número de página');
  assert.equal(await adaptador.detalhar(vagas[0]), vagas[0]);

  // Nada a perguntar ao site: outra página, outra modalidade ou cargo vazio.
  for (const filtro of [{ termo: 'dados', pagina: 2 }, { termo: 'dados', modalidade: 'presencial' as const }, { termo: '---' }]) {
    assert.deepEqual((await adaptador.buscar(filtro)).vagas, []);
  }
  assert.equal(enderecos.length, 1);
  assert.equal(montarUrlBuscaHimalayas({ termo: 'dados', pagina: 3 }), montarUrlBuscaHimalayas({ termo: 'dados' }));
});

test('himalayas: lê todos os campos, com o link fornecido pela API', () => {
  assert.deepEqual(interpretarBuscaHimalayas({ jobs: [vagaRemota()] }, AGORA), {
    vagas: [
      {
        plataforma: 'himalayas',
        idExterno: 'https://himalayas.app/companies/exemplo/jobs/analista',
        url: 'https://himalayas.app/companies/exemplo/jobs/analista?utm_source=api&copy=1',
        titulo: 'Analista de Dados',
        empresa: 'Exemplo & Cia',
        local: null,
        modalidade: 'remoto',
        nivel: 'Pleno, Sênior',
        publicadaEm: '2026-12-20',
        prazo: '2027-02-18',
        salario: 'R$ 5.000 a R$ 7.000 por mês',
        resumo: 'Trecho do anúncio.',
        descricao: 'Requisitos\n• SQL: avançado\n• Python\n\nTrabalho & aprendizado.\nVenha!',
      },
    ],
    total: null,
    temMais: false,
  });
});

test('himalayas: vaga vencida não entra, e campos ausentes não derrubam a página', () => {
  const { vagas } = interpretarBuscaHimalayas(
    {
      jobs: [
        null,
        vagaRemota({ guid: 'vencida', expiryDate: emSegundos('2026-12-22T14:59:59Z') }),
        vagaRemota({ guid: undefined }),
        vagaRemota({ guid: 'sem-titulo', title: '' }),
        vagaRemota({ guid: 'sem-link', applicationLink: null }),
        vagaRemota({ guid: 'link-estranho', applicationLink: 'https://site-falso.test/vaga' }),
        { guid: 'minima', title: 'Analista', applicationLink: 'https://himalayas.app/x' },
        vagaRemota({ guid: 'estranha', seniority: 'Senior', pubDate: '2026-12-20', expiryDate: null, description: 5, excerpt: {}, locationRestrictions: 'Brazil', salaryPeriod: 'constructor', companyName: 'Confidential' }),
      ],
    },
    AGORA,
  );
  assert.deepEqual(vagas.map((v) => v.idExterno), ['minima', 'estranha']);
  assert.deepEqual(vagas[0], {
    plataforma: 'himalayas', idExterno: 'minima', url: 'https://himalayas.app/x', titulo: 'Analista', empresa: 'Empresa não informada',
    local: null, modalidade: 'remoto', nivel: null, publicadaEm: null, prazo: null, salario: null, resumo: null, descricao: null,
  });
  assert.deepEqual([vagas[1].publicadaEm, vagas[1].prazo, vagas[1].salario], [null, null, 'R$ 5.000 a R$ 7.000']);

  assert.deepEqual(interpretarBuscaHimalayas({ totalCount: 0, jobs: [] }), { vagas: [], total: 0, temMais: false });
  for (const corpo of [null, [], { erro: 'mudou' }, { jobs: {} }]) {
    assert.throws(() => interpretarBuscaHimalayas(corpo), erroDoTipo('formato'));
  }
});

test('himalayas: o local só aparece quando a vaga aceita outros países; estágio é nível', () => {
  const ler = (partes: Record<string, unknown>) => interpretarBuscaHimalayas({ jobs: [vagaRemota(partes)] }, AGORA).vagas[0];
  assert.equal(ler({ locationRestrictions: [] }).local, null);
  assert.equal(ler({ locationRestrictions: ['Portugal', 'Brazil'] }).local, 'Brasil, Portugal');
  assert.equal(ler({ locationRestrictions: ['Argentina', 'Brazil', 'Chile', 'Peru'] }).local, 'Brasil, Argentina, Chile e mais 1 país');
  assert.equal(ler({ locationRestrictions: ['Argentina', 'Brazil', 'Chile', 'Peru', 'Uruguay'] }).local, 'Brasil, Argentina, Chile e mais 2 países');
  assert.equal(ler({ employmentType: 'Intern', seniority: ['Entry-level'] }).nivel, 'Estágio');
  assert.equal(ler({ seniority: ['Outro nível'] }).nivel, 'Outro nível');
});

// --- Funções de texto --------------------------------------------------------------------

test('texto: salário só com valor e moeda', () => {
  const brl = (minimo: unknown, maximo: unknown, periodo?: string) => formatarSalario({ minimo, maximo, moeda: 'BRL', periodo });
  assert.equal(brl(2300, 2300, 'por mês'), 'R$ 2.300 por mês');
  assert.equal(brl(1500.5, null), 'A partir de R$ 1.500,50');
  assert.equal(brl(0, 3000), 'Até R$ 3.000');
  assert.equal(brl(3000, 2000), 'R$ 2.000 a R$ 3.000');
  for (const [minimo, maximo] of [[null, null], [0, 0], [undefined, '5000'], [Number.NaN, -1]]) assert.equal(brl(minimo, maximo), null);
  assert.equal(formatarSalario({ minimo: 60000, maximo: 75000, moeda: 'EUR', periodo: 'por ano' }), '€ 60.000 a € 75.000 por ano');
  for (const moeda of [null, '', 'reais', 7]) assert.equal(formatarSalario({ minimo: 1000, maximo: 2000, moeda }), null);
});

test('texto: datas em segundos viram AAAA-MM-DD, e valores sem sentido são ignorados', () => {
  assert.equal(dataDeSegundos(emSegundos('2026-12-20T12:00:00Z')), '2026-12-20');
  for (const valor of [null, undefined, '1797782668', 0, -5, Number.NaN, Infinity, 1797782668000, 1e300]) assert.equal(dataDeSegundos(valor), null);
});

test('texto: empresa não identificada fica com o mesmo nome em todos os conectores e não é unificada', () => {
  for (const nome of [null, undefined, '', ' ', 7n, 'Confidencial', 'EMPRESA CONFIDENCIAL', 'Empresa sigilosa', 'Não informado', 'não divulgada']) {
    assert.equal(nomeDaEmpresa(nome), 'Empresa não informada');
  }
  assert.equal(nomeDaEmpresa('Confidencial Segurança LTDA'), 'Confidencial Segurança LTDA');
  const [a, b] = ['1', '2'].map((idExterno) => chaveDeDeduplicacao(vagaDeTeste({ idExterno, empresa: nomeDaEmpresa('Confidencial') })));
  assert.notEqual(a, b);
});

test('texto: descrição em HTML, em texto puro ou em HTML escapado', () => {
  assert.equal(textoDeDescricao('<div>Um</div><div>Dois<br>Três</div>'), 'Um\nDois\nTrês');
  assert.equal(textoDeDescricao('&lt;p&gt;Um&lt;/p&gt;&lt;p&gt;Dois &amp;amp; três&lt;/p&gt;'), 'Um\n\nDois & três');
  assert.equal(textoDeDescricao('Linha um\nLinha&nbsp;dois: salário &lt; 5 mil'), 'Linha um\nLinha dois: salário < 5 mil');
  assert.equal(textoDeDescricao('Linha um\nLinha <b>dois</b>'), 'Linha um\nLinha dois', 'só com negrito, as quebras do texto valem');
  assert.equal(textoDeDescricao('<ul><li></li><li><p>Um</p></li><li>Dois<ul><li>Três</li></ul></li></ul><p>Fim</p>'), '• Um\n• Dois\n• Três\n\nFim');
  assert.equal(textoDeDescricao('<p>A<!-- nota > interna --></p><script>roubar("<p>x</p>")</script><style>p{}</style><p title="a > b">B</p>'), 'A\n\nB');
  assert.equal(textoDeDescricao('Ex\u00adcel\u200b e SQL'), 'Excel e SQL');
  for (const nada of [null, undefined, 7, ['a'], '', ' ', '<p> </p>', '<ul><li></li></ul>']) assert.equal(textoDeDescricao(nada), null);

  // Marcação hostil: aninhada sem fim, comentários e atributos que nunca fecham.
  const inicio = Date.now();
  for (const trecho of ['<div>', '<li>', '<!--', '<p "', '<script>', '<a ', '<p']) textoDeDescricao(trecho.repeat(50_000));
  assert.ok(Date.now() - inicio < 5000, `${Date.now() - inicio} ms`);
});

test('texto: títulos no meio da linha passam a começar uma, e os benefícios saem da análise', () => {
  assert.equal(
    separarTitulosColados('Vender muito! Principais Desafios: crescer. REQUISITOS: CNH, Benefícios: academia'),
    'Vender muito!\nPrincipais Desafios: crescer.\nREQUISITOS: CNH,\nBenefícios: academia',
  );
  assert.equal(separarTitulosColados('Ensino médioBenefícios: academiaHorário: 8h'), 'Ensino médio\nBenefícios: academia\nHorário: 8h');
  // No meio de uma frase, a mesma palavra não é título.
  for (const frase of ['Conheça os requisitos: SQL.', 'Atende aos Requisitos da norma. Benefícios variados.', 'Definir desafios e responsabilidades: rotina']) {
    assert.equal(separarTitulosColados(frase), frase);
  }
  const texto = separarTitulosColados('Atender clientes. Requisitos: Excel e vendas. Benefícios: psicologia e fisioterapia');
  assert.equal(textoParaCompetencias(texto), 'Atender clientes.\nExcel e vendas.');
});

// --- Respostas gravadas ------------------------------------------------------------------

const GRAVACOES = ['solides_initialize.txt', 'solides_busca.txt', 'solides_detalhe.txt', 'empregos_busca.html', 'himalayas_busca.json'];
const temGravacoes = GRAVACOES.every((nome) => existsSync(new URL(`./fixtures/${nome}`, import.meta.url)));
const comGravacoes = { skip: temGravacoes ? false : 'as respostas gravadas dos sites não acompanham o repositório' };
const fixture = (nome: string) => readFileSync(new URL(`./fixtures/${nome}`, import.meta.url), 'utf8');

/** O que se exige de qualquer vaga lida de uma resposta real. */
function conferirVaga(vaga: Vaga): void {
  const onde = `${vaga.plataforma} ${vaga.idExterno}`;
  assert.ok(linkPermitido(vaga.url), `link recusado em ${onde}`);
  assert.ok(vaga.titulo.length > 2 && vaga.empresa.length > 1, onde);
  assert.match(vaga.publicadaEm ?? '', /^20\d{2}-\d{2}-\d{2}$/, onde);
  assert.ok(vaga.modalidade !== null, `sem modalidade em ${onde}`);
  for (const texto of [vaga.titulo, vaga.empresa, vaga.local, vaga.nivel, vaga.resumo, vaga.descricao]) {
    assert.doesNotMatch(texto ?? '', /&[a-z]+;|&#\d+;|\u00a0|<\/?[a-z][^>]*>/i, `sobra de HTML em ${onde}`);
  }
}

test('sólides: lê as respostas gravadas do servidor', comGravacoes, () => {
  assert.equal(lerResultadoMcp(fixture('solides_initialize.txt'), 1).protocolVersion, CONFIG_SOLIDES.versaoDoProtocolo);

  const { vagas, total, temMais } = interpretarBuscaSolides(lerRespostaDaFerramenta(lerResultadoMcp(fixture('solides_busca.txt'), 2)).dados);
  assert.equal(vagas.length, 10);
  assert.ok(total !== null && total > 1000);
  assert.equal(temMais, true);
  for (const vaga of vagas) {
    conferirVaga(vaga);
    assert.match(vaga.url, /^https:\/\/[a-z0-9-]+\.vagas\.solides\.com\.br\/vaga\/\d+\?applicationSource=solides-mcp$/);
    assert.match(vaga.local ?? '', /^[^/]+ \/ [A-Z]{2}$/);
    assert.ok((vaga.resumo ?? '').length > 300);
    assert.equal(vaga.descricao, null);
  }
  assert.equal(vagas.filter((v) => v.salario !== null).length, 3);

  const { dados } = lerRespostaDaFerramenta(lerResultadoMcp(fixture('solides_detalhe.txt'), 3));
  const completa = interpretarDetalheSolides(dados, vagas[0]);
  assert.ok(completa);
  conferirVaga(completa);
  assert.equal(completa.url, vagas[0].url);
  const linhas = (completa.descricao ?? '').split('\n');
  assert.ok((completa.descricao ?? '').length > (vagas[0].resumo ?? '').length * 3, 'a descrição completa é bem maior que o trecho');
  assert.ok(linhas.filter((linha) => linha.startsWith('• ')).length > 10, 'as listas têm um item por linha');
  assert.ok(linhas.includes('Benefícios'));
});

test('empregos: lê a página de busca gravada', comGravacoes, () => {
  const { vagas, temMais } = interpretarBuscaEmpregos(fixture('empregos_busca.html'), 'vendedor');
  assert.equal(vagas.length, 20);
  assert.equal(new Set(vagas.map((v) => v.idExterno)).size, 20);
  assert.equal(temMais, true);
  for (const vaga of vagas) {
    conferirVaga(vaga);
    assert.match(vaga.url, new RegExp(`^https://www\\.empregos\\.com\\.br/vaga/${vaga.idExterno}/[a-z0-9-]+$`));
    assert.match(vaga.local ?? '', /^[^/]+ \/ [A-Z]{2}$/);
    assert.ok((vaga.descricao ?? '').length > 100);
    assert.equal(vaga.salario, null, 'o zero do site não é salário');
  }
  // A mesma página, para um cargo de outra área: nada se aproveita e não há por que seguir.
  assert.deepEqual(interpretarBuscaEmpregos(fixture('empregos_busca.html'), 'enfermeiro'), { vagas: [], total: null, temMais: false });
});

test('himalayas: lê a resposta gravada', comGravacoes, () => {
  const { vagas, total, temMais } = interpretarBuscaHimalayas(JSON.parse(fixture('himalayas_busca.json')), AGORA);
  assert.equal(vagas.length, 20);
  assert.ok(total !== null && total >= 20);
  assert.equal(temMais, false);
  for (const vaga of vagas) {
    conferirVaga(vaga);
    assert.match(vaga.url, /^https:\/\/himalayas\.app\/companies\/.+\?utm_source=api$/);
    assert.match(vaga.prazo ?? '', /^2027-\d{2}-\d{2}$/);
    assert.equal(vaga.local, null);
    assert.ok((vaga.descricao ?? '').split('\n').length > 5, 'a descrição mantém os parágrafos e as listas');
  }
  // Depois de todos os prazos, a mesma resposta não tem mais nada a mostrar.
  assert.deepEqual(interpretarBuscaHimalayas(JSON.parse(fixture('himalayas_busca.json')), new Date('2028-01-01')).vagas, []);
});
