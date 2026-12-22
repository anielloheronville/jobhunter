// Testes do motor completo, com banco em memória e conectores simulados.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Adaptador, Plataforma, Vaga } from '../core/adapters/tipos.ts';
import { ErroColeta } from '../core/coleta/http.ts';
import { abrirBanco } from '../core/database/banco.ts';
import { criarRepositorio } from '../core/database/repositorio.ts';
import type { Alerta, AssuntoDeMudanca } from '../core/dominio.ts';
import { criarDicionario } from '../core/match/dicionario.ts';
import { criarMotor } from '../core/motor.ts';
import type { DependenciasDoMotor } from '../core/motor.ts';
import { DICIONARIO_DE_TESTE } from './apoio.ts';

function vaga(plataforma: Plataforma, idExterno: string, mudancas: Partial<Vaga> = {}): Vaga {
  return {
    plataforma,
    idExterno,
    url: plataforma === 'gupy' ? `https://empresa.gupy.io/job/${idExterno}` : `https://www.vagas.com.br/vagas/v${idExterno}/x`,
    titulo: 'Analista de Dados',
    empresa: `Empresa ${idExterno}`,
    local: 'São Paulo / SP',
    modalidade: null,
    nivel: null,
    publicadaEm: '2026-12-20',
    prazo: null,
    salario: null,
    resumo: null,
    descricao: null,
    ...mudancas,
  };
}

interface Simulado extends Adaptador {
  buscas: Array<{ termo: string; pagina: number }>;
  detalhes: string[];
}

function simular(plataforma: Plataforma, vagas: Vaga[] | (() => Vaga[]), descricoes: Record<string, string> = {}): Simulado {
  const simulado: Simulado = {
    plataforma,
    buscas: [],
    detalhes: [],
    async buscar(filtro) {
      simulado.buscas.push({ termo: filtro.termo, pagina: filtro.pagina ?? 1 });
      const lista = typeof vagas === 'function' ? vagas() : vagas;
      return { vagas: (filtro.pagina ?? 1) === 1 ? lista : [], total: lista.length, temMais: false };
    },
    async detalhar(v) {
      if (v.descricao) return v;
      simulado.detalhes.push(v.idExterno);
      return { ...v, descricao: descricoes[v.idExterno] ?? null };
    },
  };
  return simulado;
}

function montar(adaptadores: Adaptador[], inicio = new Date(2026, 11, 22, 10, 0)) {
  const relogio = { agora: inicio };
  const mudancas: AssuntoDeMudanca[] = [];
  const notificados: Alerta[][] = [];
  const abertos: string[] = [];
  const repositorio = criarRepositorio(abrirBanco(':memory:'));
  const motor = criarMotor({
    repositorio,
    dicionario: DICIONARIO_DE_TESTE,
    adaptadores,
    abrirExterno: (url) => {
      abertos.push(url);
      return true;
    },
    aoMudar: (assunto) => mudancas.push(assunto),
    aoAlertar: (alertas) => notificados.push(alertas),
    agora: () => relogio.agora,
  });
  return { motor, repositorio, relogio, mudancas, notificados, abertos };
}

const CURRICULO = { nomeArquivo: 'curriculo.pdf', texto: 'Analista com experiência em SQL, Python e Excel avançado.' };

test('fluxo completo: busca, deduplicação, descrição, match, alerta e notificação', async () => {
  const gupy = simular('gupy', [
    vaga('gupy', '1', { empresa: 'Acme', descricao: 'Requisitos: SQL, Python e Excel. Diferencial: Power BI.' }),
    vaga('gupy', '2', { empresa: 'Beta', titulo: 'Motorista', descricao: 'Gestão de projetos, C# e Node.js são necessários.' }),
  ]);
  const vagas = simular(
    'vagas',
    [
      vaga('vagas', '10', { empresa: 'ACME', local: 'São Paulo / São Paulo', resumo: 'SQL e Python...' }),
      vaga('vagas', '11', { empresa: 'Gama', resumo: 'Descrição: SQL, Python...' }),
    ],
    { '11': 'Buscamos pessoa com SQL, Python e Excel avançado.' },
  );
  const { motor, notificados, mudancas } = montar([gupy, vagas]);

  await motor.salvarCurriculo(CURRICULO);
  await motor.salvarPerfil({ cargos: ['Analista de Dados'], obrigatorias: [], excluir: [], modalidades: [], plataformas: ['gupy', 'vagas'] });
  await motor.executarBusca();

  const lista = await motor.listarVagas();
  assert.equal(lista.length, 3, 'a vaga da Acme aparece nas duas plataformas e vira uma só');

  const acme = lista.find((v) => v.empresa === 'Acme')!;
  assert.deepEqual(acme.origens.map((o) => o.plataforma).sort(), ['gupy', 'vagas']);
  // competências 3 de 4 = 75 (peso 60) e cargo 100 (peso 30) -> 83
  assert.equal(acme.match?.score, 83);
  assert.deepEqual(acme.match?.competenciasFaltantes, ['Power BI']);
  assert.equal(acme.match?.parcial, false);

  const gama = lista.find((v) => v.empresa === 'Gama')!;
  assert.deepEqual(vagas.detalhes, ['11'], 'só a vaga sem descrição é detalhada');
  assert.equal(gama.match?.score, 100);
  assert.equal((await motor.obterVaga(gama.id))?.descricao, 'Buscamos pessoa com SQL, Python e Excel avançado.');

  assert.deepEqual(lista.map((v) => v.empresa), ['Gama', 'Acme', 'Beta'], 'ordenadas pelo match');

  const alertas = await motor.listarAlertas();
  assert.deepEqual(alertas.map((a) => [a.vaga.empresa, a.score, a.lido]).sort(), [['Acme', 83, false], ['Gama', 100, false]]);
  assert.equal(notificados.length, 1);
  assert.deepEqual(notificados[0].map((a) => a.score), [100, 83], 'a notificação recebe a melhor vaga primeiro');
  assert.deepEqual(alertas.map((a) => a.score), [100, 83], 'e a Central lista os alertas da mesma busca pelo match');

  const estado = await motor.estadoDaBusca();
  assert.equal(estado.emAndamento, false);
  assert.deepEqual(estado.ultima && [estado.ultima.vagasNovas, estado.ultima.alertasNovos], [3, 2]);
  assert.deepEqual(estado.conectores.map((c) => c.situacao), ['ok', 'ok']);
  assert.ok(mudancas.includes('vagas') && mudancas.includes('alertas') && mudancas.includes('busca'));

  const resumo = await motor.resumoGeral();
  assert.deepEqual(
    [resumo.totalVagas, resumo.vagasNovas, resumo.matchAlto, resumo.alertasNaoLidos, resumo.temCurriculo, resumo.temPerfil],
    [3, 3, 2, 2, true, true],
  );

  // Uma segunda busca com as mesmas vagas não cria nada novo nem repete alertas.
  await motor.executarBusca();
  assert.equal((await motor.listarVagas()).length, 3);
  assert.equal((await motor.listarAlertas()).length, 2);
  assert.equal(notificados.length, 1);
});

test('sem currículo as vagas ficam sem match e sem alerta; carregar o currículo recalcula', async () => {
  const gupy = simular('gupy', [vaga('gupy', '1', { descricao: 'SQL, Python e Excel.' })]);
  const { motor, notificados } = montar([gupy]);
  await motor.salvarPerfil({ cargos: ['Analista de Dados'], obrigatorias: [], excluir: [], modalidades: [], plataformas: ['gupy'] });
  await motor.executarBusca();

  assert.equal((await motor.listarVagas())[0].match, null);
  assert.equal((await motor.listarAlertas()).length, 0);
  const gapsSemCurriculo = await motor.analiseDeGaps();
  assert.equal(gapsSemCurriculo.vagasAnalisadas, 1);
  assert.equal(gapsSemCurriculo.cobertura, null);

  const curriculo = await motor.salvarCurriculo(CURRICULO);
  assert.deepEqual(curriculo.competencias.map((c) => c.rotulo), ['Excel', 'Python', 'SQL']);
  assert.equal((await motor.listarVagas())[0].match?.score, 100);
  assert.equal((await motor.listarAlertas()).length, 1, 'o alerta é registrado');
  assert.equal(notificados.length, 0, 'mas sem notificação fora de uma busca');
  assert.equal((await motor.analiseDeGaps()).cobertura, 100);
});

test('palavras a excluir e modalidade tiram a vaga da lista e dos alertas', async () => {
  const gupy = simular('gupy', [
    vaga('gupy', '1', { titulo: 'Estágio em Análise de Dados', descricao: 'SQL, Python e Excel.' }),
    vaga('gupy', '2', { modalidade: 'presencial', descricao: 'SQL, Python e Excel.' }),
    vaga('gupy', '3', { modalidade: 'remoto', descricao: 'SQL, Python e Excel.' }),
    vaga('gupy', '4', { modalidade: null, descricao: 'SQL, Python e Excel.' }),
  ]);
  const { motor } = montar([gupy]);
  await motor.salvarCurriculo(CURRICULO);
  await motor.salvarPerfil({ cargos: ['Analista de Dados'], obrigatorias: [], excluir: ['estagio'], modalidades: ['remoto'], plataformas: ['gupy'] });
  await motor.executarBusca();

  assert.deepEqual((await motor.listarVagas()).map((v) => v.empresa).sort(), ['Empresa 3', 'Empresa 4']);
  assert.deepEqual((await motor.listarAlertas()).map((a) => a.vaga.empresa).sort(), ['Empresa 3', 'Empresa 4']);
});

test('conector bloqueado é suspenso por 24 horas e os outros continuam', async () => {
  const gupy = simular('gupy', [vaga('gupy', '1', { descricao: 'SQL, Python e Excel.' })]);
  const vagas = simular('vagas', () => {
    throw new ErroColeta('bloqueio', 'Acesso recusado (403)', 'https://www.vagas.com.br', 403);
  });
  const { motor, relogio } = montar([gupy, vagas]);
  await motor.salvarPerfil({ cargos: ['Analista de Dados'], obrigatorias: [], excluir: [], modalidades: [], plataformas: ['gupy', 'vagas'] });

  await motor.executarBusca();
  assert.equal((await motor.listarVagas()).length, 1);
  const [estadoGupy, estadoVagas] = (await motor.estadoDaBusca()).conectores;
  assert.equal(estadoGupy.situacao, 'ok');
  assert.equal(estadoVagas.situacao, 'suspenso');
  assert.match(estadoVagas.mensagem ?? '', /24 horas/);

  await motor.executarBusca();
  assert.equal(vagas.buscas.length, 1, 'suspenso não é consultado de novo');

  relogio.agora = new Date(relogio.agora.getTime() + 25 * 60 * 60 * 1000);
  assert.equal((await motor.estadoDaBusca()).conectores[1].situacao, 'ok', 'a suspensão venceu');
  await motor.executarBusca();
  assert.equal(vagas.buscas.length, 2);
});

test('abrir uma vaga sem descrição segue as regras da coleta', async () => {
  // O pedido da descrição roda em segundo plano; isto espera ele terminar.
  const assentar = () => new Promise<void>((resolve) => setImmediate(resolve));
  const MEIA_HORA_E_POUCO = 31 * 60 * 1000;

  let recusar = false;
  const vagas = simular('vagas', [vaga('vagas', '11', { resumo: 'SQL e Python...' })]);
  vagas.detalhar = async (v) => {
    vagas.detalhes.push(v.idExterno);
    if (recusar) throw new ErroColeta('bloqueio', 'Acesso recusado (403)', v.url, 403);
    throw new ErroColeta('rede', 'Sem conexão', v.url);
  };
  const { motor, relogio } = montar([vagas]);
  const perfil = { cargos: ['Analista de Dados'], obrigatorias: [], excluir: [], modalidades: [], plataformas: ['vagas' as const] };
  await motor.salvarPerfil(perfil);
  await motor.executarBusca();
  const [{ id }] = await motor.listarVagas();
  assert.equal(vagas.detalhes.length, 1, 'a busca pediu a descrição e a conexão falhou');

  await motor.obterVaga(id);
  await assentar();
  assert.equal(vagas.detalhes.length, 2, 'abrir a vaga tenta de novo');
  await motor.obterVaga(id);
  await assentar();
  assert.equal(vagas.detalhes.length, 2, 'mas não repete o pedido a cada leitura da vaga');

  relogio.agora = new Date(relogio.agora.getTime() + MEIA_HORA_E_POUCO);
  await motor.salvarPerfil({ ...perfil, plataformas: [] });
  await motor.obterVaga(id);
  await assentar();
  assert.equal(vagas.detalhes.length, 2, 'plataforma desligada não é consultada');

  await motor.salvarPerfil(perfil);
  recusar = true;
  await motor.obterVaga(id);
  await assentar();
  assert.equal(vagas.detalhes.length, 3);
  assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'suspenso', 'a recusa do site suspende o conector');

  relogio.agora = new Date(relogio.agora.getTime() + MEIA_HORA_E_POUCO);
  await motor.obterVaga(id);
  await assentar();
  assert.equal(vagas.detalhes.length, 3, 'conector suspenso não é consultado');
});

test('abrir a vaga marca como visualizada e lê o alerta; status inválido é recusado', async () => {
  const gupy = simular('gupy', [vaga('gupy', '1', { descricao: 'SQL, Python e Excel.' })]);
  const { motor, abertos } = montar([gupy]);
  await motor.salvarCurriculo(CURRICULO);
  await motor.salvarPerfil({ cargos: ['Analista de Dados'], obrigatorias: [], excluir: [], modalidades: [], plataformas: ['gupy'] });
  await motor.executarBusca();
  const [{ id }] = await motor.listarVagas();

  assert.equal(await motor.abrirVaga(id), true);
  assert.deepEqual(abertos, ['https://empresa.gupy.io/job/1']);
  assert.equal((await motor.obterVaga(id))?.status, 'visualizada');
  assert.equal((await motor.listarAlertas())[0].lido, true);
  assert.equal(await motor.abrirVaga(9999), false);

  await motor.definirStatusDaVaga(id, 'candidatado');
  assert.equal((await motor.resumoGeral()).candidaturas, 1);
  await motor.definirStatusDaVaga(id, 'ignorada');
  assert.equal((await motor.listarVagas()).length, 0);
  assert.equal((await motor.listarVagas({ status: ['ignorada'] })).length, 1);
  await assert.rejects(motor.definirStatusDaVaga(id, 'apagada' as never));
});

test('competência adicionada à mão entra no match e sobrevive à troca do arquivo', async () => {
  const gupy = simular('gupy', [vaga('gupy', '1', { descricao: 'SQL, Python, Power BI e auditoria interna.' })]);
  const { motor } = montar([gupy]);
  await motor.salvarCurriculo(CURRICULO);
  await motor.salvarPerfil({ cargos: [], obrigatorias: [], excluir: [], modalidades: [], plataformas: ['gupy'] });
  await motor.salvarPerfil({ cargos: ['Analista de Dados'], obrigatorias: [], excluir: [], modalidades: [], plataformas: ['gupy'] });
  await motor.executarBusca();
  assert.deepEqual((await motor.listarVagas())[0].match?.competenciasFaltantes, ['Power BI']);

  await motor.adicionarCompetencia('powerbi');
  let curriculo = await motor.adicionarCompetencia('Auditoria Interna');
  assert.deepEqual(curriculo.competencias.filter((c) => c.origem === 'manual').map((c) => c.rotulo), ['Auditoria Interna', 'Power BI']);
  const analise = (await motor.listarVagas())[0].match!;
  assert.deepEqual(analise.competenciasFaltantes, []);
  assert.deepEqual(analise.competenciasAtendidas, ['SQL', 'Python', 'Power BI', 'Auditoria Interna']);

  assert.deepEqual(await motor.sugerirCompetencias('p'), ['Proatividade', 'Gestão de Projetos'], 'não sugere o que já está no currículo');

  curriculo = await motor.salvarCurriculo({ nomeArquivo: 'novo.docx', texto: 'Somente SQL.' });
  assert.deepEqual(curriculo.competencias.map((c) => [c.rotulo, c.origem]), [['Auditoria Interna', 'manual'], ['Power BI', 'manual'], ['SQL', 'extraida']]);

  curriculo = await motor.removerCompetencia('power-bi');
  assert.equal(curriculo.competencias.length, 2);
  await motor.removerCurriculo();
  assert.equal(await motor.obterCurriculo(), null);
  assert.equal((await motor.listarVagas())[0].match, null);
});

test('perfil e configurações são validados antes de gravar', async () => {
  const { motor } = montar([simular('gupy', [])]);

  const perfil = await motor.salvarPerfil({
    cargos: ['  Analista   de Dados ', 'analista de dados', '', 'a', 'b', 'c', 'd', 'e'],
    obrigatorias: ['SQL', 42 as never],
    excluir: ['Estágio'],
    modalidades: ['remoto', 'lua' as never],
    plataformas: ['gupy', 'linkedin' as never],
  });
  assert.deepEqual(perfil.cargos, ['Analista de Dados', 'a', 'b', 'c', 'd']);
  assert.deepEqual(perfil.obrigatorias, ['SQL']);
  assert.deepEqual(perfil.modalidades, ['remoto']);
  assert.deepEqual(perfil.plataformas, ['gupy']);

  const config = await motor.salvarConfiguracoes({
    frequencia: 'sempre' as never,
    limiteAlerta: 10,
    horaDiaria: '25:00',
    silencioInicio: '22:00',
    silencioFim: '07:00',
    notificacoes: false,
  });
  assert.equal(config.frequencia, '3h');
  assert.equal(config.limiteAlerta, 50);
  assert.equal(config.horaDiaria, '08:00');
  assert.deepEqual([config.silencioInicio, config.silencioFim, config.notificacoes], ['22:00', '07:00', false]);
  assert.equal((await motor.salvarConfiguracoes({ silencioInicio: null, silencioFim: null })).silencioInicio, null);
});

test('agenda: só busca depois do primeiro uso, quando há cargo e chegou a hora', async () => {
  const gupy = simular('gupy', [vaga('gupy', '1', { descricao: 'SQL, Python e Excel.' })]);
  const { motor, relogio } = montar([gupy]);

  await motor.verificarAgenda();
  assert.equal(gupy.buscas.length, 0, 'primeiro uso não concluído');

  await motor.salvarConfiguracoes({ primeiroUsoConcluido: true, frequencia: '1h' });
  await motor.verificarAgenda();
  assert.equal(gupy.buscas.length, 0, 'sem cargo pretendido');
  assert.equal((await motor.estadoDaBusca()).proximaEm, null);

  await motor.salvarPerfil({ cargos: ['Analista de Dados'], obrigatorias: [], excluir: [], modalidades: [], plataformas: ['gupy'] });
  await motor.verificarAgenda();
  assert.equal(gupy.buscas.length, 1, 'primeira busca: para na primeira página, que informa não haver mais resultados');

  await motor.verificarAgenda();
  assert.equal(gupy.buscas.length, 1, 'ainda não passou uma hora');
  assert.equal((await motor.estadoDaBusca()).proximaEm, new Date(relogio.agora.getTime() + 60 * 60 * 1000).toISOString());

  relogio.agora = new Date(relogio.agora.getTime() + 61 * 60 * 1000);
  await motor.verificarAgenda();
  assert.equal(gupy.buscas.length, 2);
});

test('horário de silêncio e notificações desligadas: o alerta é criado sem notificar', async () => {
  const gupy = simular('gupy', [vaga('gupy', '1', { descricao: 'SQL, Python e Excel.' })]);
  const { motor, notificados } = montar([gupy], new Date(2026, 11, 22, 23, 0));
  await motor.salvarCurriculo(CURRICULO);
  await motor.salvarConfiguracoes({ silencioInicio: '22:00', silencioFim: '07:00' });
  await motor.salvarPerfil({ cargos: ['Analista de Dados'], obrigatorias: [], excluir: [], modalidades: [], plataformas: ['gupy'] });
  await motor.executarBusca();

  assert.equal((await motor.listarAlertas()).length, 1);
  assert.equal(notificados.length, 0);
});

test('atalhos externos: LinkedIn e cursos montam o endereço certo', async () => {
  const { motor, abertos } = montar([simular('gupy', [])]);
  assert.equal(await motor.abrirBuscaNoLinkedin('Analista de Dados'), true);
  assert.equal(await motor.abrirCursos('Power BI', 'youtube'), true);
  assert.equal(await motor.abrirCursos('Power BI', 'coursera'), true);
  assert.equal(await motor.abrirCursos('Power BI', 'site-qualquer' as never), false);
  assert.equal(await motor.abrirBuscaNoLinkedin('   '), false);
  assert.deepEqual(abertos, [
    'https://www.linkedin.com/jobs/search/?keywords=Analista+de+Dados&location=Brasil',
    'https://www.youtube.com/results?search_query=curso+de+Power+BI',
    'https://www.coursera.org/search?query=Power+BI',
  ]);
});

const PERFIL = { cargos: ['Analista de Dados'], obrigatorias: [], excluir: [], modalidades: [], plataformas: ['gupy' as const, 'vagas' as const] };
const vezes = (lista: string[], item: string) => lista.filter((outro) => outro === item).length;
const UM_DIA = 24 * 60 * 60 * 1000;

test('descrições: uma página fora do ar não trava a fila e deixa de ser pedida depois de duas tentativas', async () => {
  const vagas = simular(
    'vagas',
    [
      vaga('vagas', '1', { resumo: 'SQL, Python e Excel...' }),
      vaga('vagas', '2', { resumo: 'SQL e Python...' }),
      vaga('vagas', '3', { resumo: 'SQL...' }),
    ],
    { '2': 'Requisitos: SQL, Python e Excel.', '3': 'Requisitos: SQL, Python e Power BI.' },
  );
  const detalharNormal = vagas.detalhar;
  vagas.detalhar = async (v) => {
    if (v.idExterno !== '1') return detalharNormal(v);
    vagas.detalhes.push(v.idExterno);
    throw new ErroColeta('http', 'Resposta 404', v.url, 404);
  };
  const { motor } = montar([vagas]);
  await motor.salvarCurriculo(CURRICULO);
  await motor.salvarPerfil(PERFIL);

  await motor.executarBusca();
  assert.deepEqual([...vagas.detalhes].sort(), ['1', '2', '3'], 'as vagas depois da página fora do ar também foram lidas');
  const lista = await motor.listarVagas();
  assert.deepEqual(lista.map((v) => v.match?.parcial).sort(), [false, false, true]);
  assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'ok', 'uma vaga fora do ar não é falha da plataforma');

  await motor.executarBusca();
  assert.equal(vezes(vagas.detalhes, '1'), 2, 'segunda e última tentativa');
  await motor.executarBusca();
  assert.equal(vezes(vagas.detalhes, '1'), 2, 'depois disso a página não é mais pedida');
  await motor.obterVaga(lista.find((v) => v.match?.parcial)!.id);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(vezes(vagas.detalhes, '1'), 2, 'nem ao abrir a vaga');
});

test('descrições: várias páginas seguidas fora do formato são tratadas como mudança no site', async () => {
  const seis = ['1', '2', '3', '4', '5', '6'].map((id) => vaga('vagas', id, { resumo: 'SQL e Python...' }));
  const vagas = simular('vagas', seis);
  vagas.detalhar = async (v) => {
    vagas.detalhes.push(v.idExterno);
    throw new ErroColeta('formato', 'A página não traz a descrição no formato esperado', v.url);
  };
  const { motor } = montar([vagas]);
  await motor.salvarPerfil(PERFIL);

  await motor.executarBusca();
  assert.equal(vagas.detalhes.length, 5, 'para na quinta página seguida sem proveito');
  const [conector] = (await motor.estadoDaBusca()).conectores;
  assert.equal(conector.situacao, 'falha');
  assert.match(conector.mensagem ?? '', /formato/);

  // Cada página fora do formato gasta uma tentativa da vaga. Com a contagem no limite, a busca
  // seguinte pede uma página só: é o bastante para saber se o site continua diferente.
  await motor.executarBusca();
  assert.equal(vagas.detalhes.length, 6, 'a busca seguinte para na primeira página que falhar');
  assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'falha', 'e o conector continua em falha');
});

test('busca sem internet não conta como feita e é repetida em dez minutos', async () => {
  let semRede = true;
  const gupy = simular('gupy', () => {
    if (semRede) throw new ErroColeta('rede', 'Falha de rede', 'https://portal.gupy.io');
    return [vaga('gupy', '1', { descricao: 'SQL, Python e Excel.' })];
  });
  const { motor, relogio } = montar([gupy], new Date(2026, 11, 22, 9, 0));
  await motor.salvarConfiguracoes({ primeiroUsoConcluido: true, frequencia: 'diaria', horaDiaria: '08:00' });
  await motor.salvarPerfil({ ...PERFIL, plataformas: ['gupy'] });

  await motor.verificarAgenda();
  let estado = await motor.estadoDaBusca();
  assert.equal(estado.ultima?.resultado, 'sem-conexao');
  assert.equal(estado.conectores[0].situacao, 'falha');
  assert.equal(estado.proximaEm, new Date(2026, 11, 22, 9, 10).toISOString(), 'nova tentativa em dez minutos, não no dia seguinte');

  await motor.verificarAgenda();
  assert.equal(gupy.buscas.length, 1, 'ainda não passaram os dez minutos');

  relogio.agora = new Date(2026, 11, 22, 9, 11);
  semRede = false;
  await motor.verificarAgenda();
  estado = await motor.estadoDaBusca();
  assert.equal(gupy.buscas.length, 2);
  assert.equal(estado.ultima?.resultado, 'ok');
  assert.equal(estado.ultima?.vagasNovas, 1);
  assert.equal(estado.proximaEm, new Date(2026, 11, 23, 8, 0).toISOString());
});

test('busca em que nenhuma plataforma pôde ser consultada fica registrada como tal', async () => {
  const gupy = simular('gupy', () => {
    throw new ErroColeta('bloqueio', 'Acesso recusado (403)', 'https://portal.gupy.io', 403);
  });
  const { motor, relogio } = montar([gupy]);
  await motor.salvarPerfil({ ...PERFIL, plataformas: ['gupy'] });

  await motor.executarBusca();
  assert.equal((await motor.estadoDaBusca()).ultima?.resultado, 'sem-plataforma');

  // Com a plataforma em pausa, a busca seguinte não consulta nada; a mensagem acompanha o relógio.
  relogio.agora = new Date(relogio.agora.getTime() + 20 * 60 * 60 * 1000);
  await motor.executarBusca();
  const estado = await motor.estadoDaBusca();
  assert.equal(gupy.buscas.length, 1);
  assert.equal(estado.ultima?.resultado, 'sem-plataforma');
  assert.match(estado.conectores[0].mensagem ?? '', /cerca de 4 horas/);
});

test('palavra obrigatória ausente: a vaga aparece com match alto, mas não gera alerta', async () => {
  const gupy = simular('gupy', [
    vaga('gupy', '1', { descricao: 'SQL, Python e Excel. Inglês avançado.' }),
    vaga('gupy', '2', { descricao: 'SQL, Python e Excel.' }),
  ]);
  const { motor } = montar([gupy]);
  await motor.salvarCurriculo(CURRICULO);
  await motor.salvarPerfil({ ...PERFIL, obrigatorias: ['Inglês'] });
  await motor.executarBusca();

  const lista = await motor.listarVagas();
  assert.deepEqual(lista.map((v) => [v.empresa, v.match?.score]), [['Empresa 1', 100], ['Empresa 2', 90]]);
  assert.deepEqual((await motor.listarAlertas()).map((a) => a.vaga.empresa), ['Empresa 1']);
});

test('filtro de match mínimo e indicador de match alto só contam análises completas', async () => {
  const vagas = simular('vagas', [
    vaga('vagas', '1', { resumo: 'SQL, Python e Excel...' }),
    vaga('vagas', '2', { resumo: 'SQL, Python e Excel...' }),
  ], { '1': 'Requisitos: SQL, Python e Excel.' });
  const { motor } = montar([vagas]);
  await motor.salvarCurriculo(CURRICULO);
  await motor.salvarPerfil(PERFIL);
  await motor.executarBusca();

  assert.equal((await motor.listarVagas()).length, 2);
  const acimaDoLimite = await motor.listarVagas({ scoreMinimo: 80, status: ['nova', 'visualizada', 'salva'] });
  assert.deepEqual(acimaDoLimite.map((v) => v.empresa), ['Empresa 1'], 'a nota preliminar da outra vaga não conta');
  assert.equal((await motor.resumoGeral()).matchAlto, acimaDoLimite.length, 'o indicador e a lista mostram o mesmo conjunto');
});

test('análise de gaps considera só as vagas dos cargos pretendidos', async () => {
  const deDados = ['1', '2', '3', '4', '5'].map((id) => vaga('gupy', id, { descricao: 'SQL, Python e Excel.' }));
  const deOutroCargo = vaga('gupy', '6', { titulo: 'Analista de Logística', descricao: 'Gestão de projetos, C# e Node.js.' });
  const gupy = simular('gupy', [...deDados, deOutroCargo]);
  const { motor } = montar([gupy]);
  await motor.salvarPerfil({ ...PERFIL, plataformas: ['gupy'] });
  await motor.executarBusca();

  let gaps = await motor.analiseDeGaps();
  assert.equal(gaps.vagasAnalisadas, 5, 'a vaga de logística veio na busca, mas não é do cargo');
  assert.deepEqual(gaps.competencias.map((item) => item.rotulo), ['Excel', 'Python', 'SQL']);

  // Com poucas vagas com o título do cargo, entram as de título parecido.
  await motor.salvarPerfil({ ...PERFIL, cargos: ['Analista de Logística'], plataformas: ['gupy'] });
  gaps = await motor.analiseDeGaps();
  assert.equal(gaps.vagasAnalisadas, 6);

  // Trocar para um cargo sem relação não reaproveita as vagas do cargo antigo.
  await motor.salvarPerfil({ ...PERFIL, cargos: ['Enfermeiro'], plataformas: ['gupy'] });
  assert.equal((await motor.analiseDeGaps()).vagasAnalisadas, 0);
});

test('encerrar o app pela interface chama o encerramento de verdade', async () => {
  let encerrou = 0;
  const repositorio = criarRepositorio(abrirBanco(':memory:'));
  const motor = criarMotor({
    repositorio,
    dicionario: DICIONARIO_DE_TESTE,
    adaptadores: [],
    abrirExterno: () => true,
    encerrar: () => {
      encerrou++;
    },
  });
  await motor.encerrarApp();
  assert.equal(encerrou, 1);
  assert.equal((await motor.obterConfiguracoes()).avisoDaBandejaMostrado, false);
  assert.equal((await motor.salvarConfiguracoes({ avisoDaBandejaMostrado: true })).avisoDaBandejaMostrado, true);
});

// --- Regras acrescentadas depois da revisão ------------------------------------

const PERFIL_GUPY = { ...PERFIL, plataformas: ['gupy' as const] };

/** Outro motor sobre o mesmo banco: é o que acontece quando o app é fechado e aberto de novo. */
function motorSobre(repositorio: ReturnType<typeof criarRepositorio>, adaptadores: Adaptador[], outras: Partial<DependenciasDoMotor> = {}) {
  return criarMotor({ repositorio, dicionario: DICIONARIO_DE_TESTE, adaptadores, abrirExterno: () => true, ...outras });
}

test('descrições: páginas fora do formato deixam de ser pedidas e voltam quando o app é atualizado', async () => {
  const seis = ['1', '2', '3', '4', '5', '6'].map((id) => vaga('vagas', id, { resumo: 'SQL e Python...' }));
  const vagas = simular('vagas', seis);
  vagas.detalhar = async (v) => {
    vagas.detalhes.push(v.idExterno);
    throw new ErroColeta('formato', 'A página não traz a descrição no formato esperado', v.url);
  };
  const repositorio = criarRepositorio(abrirBanco(':memory:'));
  const motor = motorSobre(repositorio, [vagas], { versaoDoApp: '1.0.0' });
  await motor.salvarPerfil(PERFIL);

  for (let busca = 0; busca < 5; busca++) await motor.executarBusca();
  assert.equal(vagas.detalhes.length, 9, 'cinco páginas na primeira busca e uma em cada busca seguinte');
  for (let busca = 0; busca < 5; busca++) await motor.executarBusca();
  assert.equal(vagas.detalhes.length, 12, 'cada página é pedida no máximo duas vezes');
  for (const id of ['1', '2', '3', '4', '5', '6']) assert.equal(vezes(vagas.detalhes, id), 2);
  assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'falha', 'sem página para pedir, o conector não volta a "ok" sozinho');

  const reaberto = motorSobre(repositorio, [vagas], { versaoDoApp: '1.0.0' });
  await reaberto.executarBusca();
  assert.equal(vagas.detalhes.length, 12, 'reabrir o app na mesma versão não muda nada');
  assert.equal((await reaberto.estadoDaBusca()).conectores[0].situacao, 'falha');

  // A versão nova pode ter o conector corrigido: as páginas ganham nova chance.
  await motorSobre(repositorio, [vagas], { versaoDoApp: '1.0.1' }).executarBusca();
  assert.equal(vagas.detalhes.length, 17);
});

test('descrições: erro do servidor em uma página só conta contra ela; dois seguidos encerram a rodada', async () => {
  const quatro = ['1', '2', '3', '4'].map((id) => vaga('vagas', id, { resumo: 'SQL e Python...' }));
  const descricoes = { '1': 'Requisitos: SQL.', '2': 'Requisitos: SQL.', '3': 'Requisitos: SQL.', '4': 'Requisitos: SQL.' };
  const comErro = new Set<string>();
  const preparar = () => {
    const vagas = simular('vagas', quatro, descricoes);
    const detalharNormal = vagas.detalhar;
    vagas.detalhar = async (v) => {
      if (!comErro.has(v.idExterno)) return detalharNormal(v);
      vagas.detalhes.push(v.idExterno);
      throw new ErroColeta('http', 'Resposta 500', v.url, 500);
    };
    return vagas;
  };
  const semDescricao = async (motor: ReturnType<typeof montar>['motor']) => {
    const faltando: string[] = [];
    for (const v of await motor.listarVagas()) if ((await motor.obterVaga(v.id))?.descricao === null) faltando.push(v.empresa);
    return faltando.sort();
  };

  // Uma página com erro e as outras boas: a fila segue e a página perde uma tentativa.
  comErro.add('4');
  let vagas = preparar();
  const primeiro = montar([vagas]);
  let { motor } = primeiro;
  const { relogio } = primeiro;
  await motor.salvarPerfil(PERFIL);
  await motor.executarBusca();
  assert.deepEqual(vagas.detalhes, ['4', '3', '2', '1']);
  assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'ok');
  // Sozinha na fila, a página não tem vizinha que diga se o erro é dela ou do site: a tentativa
  // não conta, e o erro fica anotado uma vez por dia. No terceiro dia com erro ela sai da fila.
  for (let dia = 0; dia < 4; dia++) {
    relogio.agora = new Date(relogio.agora.getTime() + UM_DIA);
    await motor.executarBusca();
  }
  assert.equal(vezes(vagas.detalhes, '4'), 3, 'a página que sempre dá erro é pedida em três dias e não mais');

  // Duas páginas seguidas com erro: o problema é do site. A rodada para e ninguém perde tentativa.
  comErro.clear();
  comErro.add('4').add('3');
  vagas = preparar();
  ({ motor } = montar([vagas]));
  await motor.salvarPerfil(PERFIL);
  await motor.executarBusca();
  assert.deepEqual(vagas.detalhes, ['4', '3']);
  assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'falha');
  comErro.clear();
  await motor.executarBusca();
  await motor.executarBusca();
  assert.deepEqual(await semDescricao(motor), [], 'quando o site volta, todas as descrições são lidas');
});

test('vaga reaberta meses depois é uma vaga nova; anúncio repetido em poucos dias é a mesma', async () => {
  const dia = 24 * 60 * 60 * 1000;
  let anuncios = [vaga('gupy', '1001', { empresa: 'Acme', descricao: 'SQL, Python e Excel.' })];
  const gupy = simular('gupy', () => anuncios);
  const { motor, relogio, abertos } = montar([gupy]);
  await motor.salvarCurriculo(CURRICULO);
  await motor.salvarPerfil(PERFIL_GUPY);
  await motor.executarBusca();
  const [primeira] = await motor.listarVagas();

  // Dez dias depois a empresa publica o mesmo anúncio com outro número: continua sendo a mesma vaga.
  relogio.agora = new Date(relogio.agora.getTime() + 10 * dia);
  anuncios = [vaga('gupy', '1002', { empresa: 'Acme', descricao: 'SQL, Python e Excel.' })];
  await motor.executarBusca();
  assert.equal((await motor.listarVagas()).length, 1);
  assert.equal((await motor.estadoDaBusca()).ultima?.vagasNovas, 0);
  await motor.abrirVaga(primeira.id, 'gupy');
  assert.deepEqual(abertos, ['https://empresa.gupy.io/job/1002'], 'abre o anúncio mais recente');

  // A pessoa ignora a vaga. Três meses depois ela é reaberta: é outra oportunidade.
  await motor.definirStatusDaVaga(primeira.id, 'ignorada');
  relogio.agora = new Date(relogio.agora.getTime() + 90 * dia);
  anuncios = [vaga('gupy', '2001', { empresa: 'Acme', descricao: 'SQL, Python e Excel.' })];
  await motor.executarBusca();
  const lista = await motor.listarVagas();
  assert.equal(lista.length, 1);
  assert.notEqual(lista[0].id, primeira.id);
  assert.equal(lista[0].status, 'nova');
  assert.deepEqual(lista[0].origens.map((o) => o.url), ['https://empresa.gupy.io/job/2001']);
  assert.equal((await motor.estadoDaBusca()).ultima?.vagasNovas, 1);
  assert.equal((await motor.obterVaga(primeira.id))?.status, 'ignorada', 'o registro antigo guarda o histórico');
  assert.equal((await motor.listarAlertas())[0].vaga.id, lista[0].id, 'a vaga reaberta gera o seu próprio alerta');

  // O anúncio novo continua sendo reconhecido nas buscas seguintes.
  await motor.executarBusca();
  assert.equal((await motor.listarVagas()).length, 1);
  assert.equal((await motor.estadoDaBusca()).ultima?.vagasNovas, 0);
});

test('dicionário novo: currículo e vagas guardadas são relidos no primeiro início', async () => {
  const ampliado = criarDicionario({
    versao: 1,
    competencias: [
      { id: 'sql', rotulo: 'SQL', area: 'dados', termos: ['sql'] },
      { id: 'python', rotulo: 'Python', area: 'tecnologia', termos: ['python'] },
      { id: 'excel', rotulo: 'Excel', area: 'ferramentas', termos: ['excel'] },
      { id: 'dbt', rotulo: 'dbt', area: 'dados', termos: ['dbt'] },
      { id: 'tableau', rotulo: 'Tableau', area: 'dados', termos: ['tableau'] },
    ],
  });
  const repositorio = criarRepositorio(abrirBanco(':memory:'));
  const gupy = simular('gupy', [vaga('gupy', '1', { descricao: 'Requisitos: SQL, Python, Excel e dbt.' })]);

  const antigo = motorSobre(repositorio, [gupy]);
  await antigo.salvarCurriculo({ nomeArquivo: 'cv.pdf', texto: 'Experiência com SQL, Python e dbt.' });
  await antigo.adicionarCompetencia('Tableau');
  await antigo.salvarPerfil(PERFIL_GUPY);
  await antigo.executarBusca();
  let [guardada] = await antigo.listarVagas();
  // 2 de 3 competências (67, peso 60) e cargo 100 (peso 30) -> 78: abaixo do limite, sem alerta.
  assert.equal(guardada.match?.score, 78);
  assert.equal((await antigo.listarAlertas()).length, 0);

  const novo = motorSobre(repositorio, [gupy], { dicionario: ampliado });
  const curriculo = await novo.obterCurriculo();
  assert.deepEqual(
    curriculo?.competencias.map((c) => [c.id, c.origem]),
    [['dbt', 'extraida'], ['python', 'extraida'], ['sql', 'extraida'], ['tableau', 'manual']],
    'o currículo é relido e a competência adicionada à mão passa a ser a do dicionário',
  );
  [guardada] = await novo.listarVagas();
  // Agora 3 de 4 (75) -> 83, com o dbt reconhecido na vaga e no currículo.
  assert.equal(guardada.match?.score, 83);
  assert.deepEqual(guardada.match?.competenciasFaltantes, ['Excel']);
  assert.equal((await novo.listarAlertas()).length, 1, 'a vaga que passou do limite ganha alerta');

  // Abrir de novo com o mesmo dicionário não refaz nada.
  const mesmo = motorSobre(repositorio, [gupy], { dicionario: ampliado });
  assert.equal((await mesmo.listarAlertas()).length, 1);
  assert.equal((await mesmo.obterCurriculo())?.competencias.length, 4);
});

test('alerta criado no meio da busca, por mudança no currículo, entra na notificação da busca', async () => {
  const gupy = simular('gupy', [vaga('gupy', '1', { descricao: 'Requisitos: SQL, Python e Excel.' })]);
  const vagas = simular('vagas', [vaga('vagas', '2', { resumo: 'SQL...' })], { '2': 'Requisitos: SQL, Python e Excel.' });
  const { motor, notificados } = montar([gupy, vagas]);
  await motor.salvarCurriculo({ nomeArquivo: 'cv.pdf', texto: 'Experiência com SQL e Python.' });
  await motor.salvarPerfil(PERFIL);

  // Enquanto a busca lê as descrições, a pessoa acrescenta uma competência: a vaga 1 passa do limite.
  const detalharNormal = vagas.detalhar;
  vagas.detalhar = async (v) => {
    await motor.adicionarCompetencia('Excel');
    return detalharNormal(v);
  };
  await motor.executarBusca();

  assert.equal(notificados.length, 1);
  assert.deepEqual(notificados[0].map((a) => a.vaga.empresa).sort(), ['Empresa 1', 'Empresa 2']);
  assert.equal((await motor.estadoDaBusca()).ultima?.alertasNovos, 2);
});

test('fora do perfil: vagas excluídas não contam como novas nem aparecem nos alertas', async () => {
  const anuncios = [
    vaga('gupy', '1', { descricao: 'SQL, Python e Excel.' }),
    vaga('gupy', '2', { titulo: 'Analista de Dados Sênior', descricao: 'SQL, Python e Excel.' }),
    vaga('gupy', '3', { titulo: 'Estágio em Análise de Dados', descricao: 'SQL, Python e Excel.' }),
  ];
  const semFiltro = montar([simular('gupy', anuncios)]);
  await semFiltro.motor.salvarCurriculo(CURRICULO);
  await semFiltro.motor.salvarPerfil(PERFIL_GUPY);
  await semFiltro.motor.executarBusca();
  assert.equal((await semFiltro.motor.estadoDaBusca()).ultima?.vagasNovas, 3);
  assert.equal((await semFiltro.motor.listarAlertas()).length, 3);

  // A pessoa passa a excluir os dois títulos: os alertas dessas vagas somem junto com elas.
  await semFiltro.motor.salvarPerfil({ ...PERFIL_GUPY, excluir: ['Sênior', 'Estágio'] });
  assert.deepEqual((await semFiltro.motor.listarAlertas()).map((a) => a.vaga.titulo), ['Analista de Dados']);
  assert.equal((await semFiltro.motor.resumoGeral()).alertasNaoLidos, 1);

  // Com o filtro já ligado antes da busca, o número de vagas novas é o que a lista mostra.
  const comFiltro = montar([simular('gupy', anuncios)]);
  await comFiltro.motor.salvarPerfil({ ...PERFIL_GUPY, excluir: ['Sênior', 'Estágio'] });
  await comFiltro.motor.executarBusca();
  assert.equal((await comFiltro.motor.listarVagas()).length, 1);
  assert.equal((await comFiltro.motor.estadoDaBusca()).ultima?.vagasNovas, 1);
  assert.equal((await comFiltro.motor.resumoGeral()).vagasNovas, 1);
});

test('currículo: nome de uma letra é recusado e desfazer uma remoção devolve a competência como era', async () => {
  let reiniciou = 0;
  const motor = motorSobre(criarRepositorio(abrirBanco(':memory:')), [], { reiniciar: () => void reiniciou++ });
  await motor.salvarCurriculo(CURRICULO);

  await assert.rejects(motor.adicionarCompetencia('X'), /duas letras/);
  await assert.rejects(motor.adicionarCompetencia('!!!'), /duas letras/);
  const comCSharp = await motor.adicionarCompetencia('C#');
  assert.equal(comCSharp.competencias.find((c) => c.id === 'csharp')?.origem, 'manual');

  // Desfazer a remoção de uma competência lida do arquivo não a transforma em "adicionada à mão".
  const python = comCSharp.competencias.find((c) => c.id === 'python')!;
  await motor.removerCompetencia('python');
  const restaurado = await motor.restaurarCompetencia(python);
  assert.equal(restaurado.competencias.find((c) => c.id === 'python')?.origem, 'extraida');
  const outroArquivo = await motor.salvarCurriculo({ nomeArquivo: 'novo.pdf', texto: 'Experiência com SQL e Excel.' });
  assert.equal(outroArquivo.competencias.some((c) => c.id === 'python'), false, 'por isso ela some quando o arquivo novo não a traz');
  assert.equal(outroArquivo.competencias.some((c) => c.id === 'csharp'), true, 'a adicionada à mão continua');

  // A que foi adicionada à mão volta como adicionada à mão.
  const tableau = (await motor.adicionarCompetencia('Tableau')).competencias.find((c) => c.rotulo === 'Tableau')!;
  await motor.removerCompetencia(tableau.id);
  assert.equal((await motor.restaurarCompetencia(tableau)).competencias.find((c) => c.rotulo === 'Tableau')?.origem, 'manual');
  await assert.rejects(motor.restaurarCompetencia(null as never));

  await motor.reiniciarApp();
  assert.equal(reiniciou, 1);
  assert.deepEqual((await motor.salvarPerfil({ ...PERFIL, cargos: ['---', 'Analista de Dados', '  '] })).cargos, ['Analista de Dados']);
});

test('competência fora do dicionário passa a ser procurada nas vagas já guardadas', async () => {
  const gupy = simular('gupy', [vaga('gupy', '1', { descricao: 'Requisitos: SQL, Python, Excel e Tableau.' })]);
  const { motor } = montar([gupy]);
  await motor.salvarCurriculo(CURRICULO);
  await motor.salvarPerfil(PERFIL_GUPY);
  await motor.executarBusca();
  assert.deepEqual((await motor.listarVagas())[0].match?.competenciasAtendidas.sort(), ['Excel', 'Python', 'SQL']);

  const { competencias } = await motor.adicionarCompetencia('Tableau');
  assert.deepEqual((await motor.listarVagas())[0].match?.competenciasAtendidas.sort(), ['Excel', 'Python', 'SQL', 'Tableau']);

  // Mudar o perfil reaproveita o que já foi identificado em cada vaga e só refaz a nota.
  await motor.salvarPerfil({ ...PERFIL_GUPY, obrigatorias: ['Tableau'] });
  const [comObrigatoria] = await motor.listarVagas();
  assert.deepEqual(comObrigatoria.match?.obrigatoriasAtendidas, ['Tableau']);
  assert.deepEqual(comObrigatoria.match?.competenciasAtendidas.sort(), ['Excel', 'Python', 'SQL', 'Tableau']);

  await motor.removerCompetencia(competencias.find((c) => c.rotulo === 'Tableau')!.id);
  assert.deepEqual((await motor.listarVagas())[0].match?.competenciasAtendidas.sort(), ['Excel', 'Python', 'SQL']);
});

// --- Regras acrescentadas depois da segunda revisão ------------------------------

/** O dicionário de teste com competências a mais: a marca muda, como em uma versão nova do app. */
function dicionarioCom(...extras: string[]) {
  return criarDicionario({
    versao: 1,
    competencias: [
      { id: 'sql', rotulo: 'SQL', area: 'dados', termos: ['sql'] },
      { id: 'python', rotulo: 'Python', area: 'tecnologia', termos: ['python'] },
      { id: 'excel', rotulo: 'Excel', area: 'ferramentas', termos: ['excel', 'excel avançado'] },
      ...extras.map((nome) => ({ id: nome.toLowerCase(), rotulo: nome, area: 'dados', termos: [nome.toLowerCase()] })),
    ],
  });
}

const assentar = () => new Promise<void>((resolve) => setImmediate(resolve));
const idsDoCurriculo = async (motor: ReturnType<typeof motorSobre>) => (await motor.obterCurriculo())?.competencias.map((c) => c.id);

test('currículo: competência removida não volta quando o texto é relido', async () => {
  const repositorio = criarRepositorio(abrirBanco(':memory:'));
  const gupy = simular('gupy', [vaga('gupy', '1', { descricao: 'Requisitos: SQL, Python e Excel.' })]);

  const primeiro = motorSobre(repositorio, [gupy], { dicionario: dicionarioCom() });
  await primeiro.salvarCurriculo(CURRICULO);
  await primeiro.removerCompetencia('python');
  await primeiro.salvarPerfil(PERFIL_GUPY);
  await primeiro.executarBusca();
  // 2 de 3 competências (67, peso 60) e cargo 100 (peso 30) -> 78: abaixo do limite, sem alerta.
  assert.equal((await primeiro.listarVagas())[0].match?.score, 78);
  assert.equal((await primeiro.listarAlertas()).length, 0);

  // Dicionário novo: o texto do currículo é relido, e ele continua citando Python.
  const segundo = motorSobre(repositorio, [gupy], { dicionario: dicionarioCom('dbt') });
  assert.deepEqual(await idsDoCurriculo(segundo), ['excel', 'sql'], 'o que a pessoa removeu continua removido');
  assert.deepEqual((await segundo.listarVagas())[0].match?.competenciasFaltantes, ['Python']);
  assert.equal((await segundo.listarAlertas()).length, 0, 'e nenhum alerta nasce de uma competência que ela não tem');

  // Removida, adicionada de novo à mão e removida outra vez: na última remoção a origem é "manual".
  const removidas = () => repositorio.lerDocumento<{ removidas?: string[] }>('curriculo')?.removidas;
  assert.deepEqual(removidas(), ['python']);
  await segundo.adicionarCompetencia('Python');
  assert.deepEqual(removidas(), [], 'a que voltou para o currículo deixa de constar como removida');
  await segundo.removerCompetencia('python');
  // Desfazer uma remoção, ao contrário, apaga a marca: a competência volta a valer.
  const excel = (await segundo.obterCurriculo())!.competencias.find((c) => c.id === 'excel')!;
  await segundo.removerCompetencia('excel');
  await segundo.restaurarCompetencia(excel);
  const terceiro = motorSobre(repositorio, [gupy], { dicionario: dicionarioCom('dbt', 'Tableau') });
  assert.deepEqual(await idsDoCurriculo(terceiro), ['excel', 'sql']);

  // Um arquivo novo recomeça do zero: o que ele traz vale, mesmo que tenha sido removido antes.
  await terceiro.salvarCurriculo({ nomeArquivo: 'novo.pdf', texto: 'Experiência com SQL e Python.' });
  assert.deepEqual(await idsDoCurriculo(terceiro), ['python', 'sql']);
  assert.deepEqual(await idsDoCurriculo(motorSobre(repositorio, [gupy], { dicionario: dicionarioCom() })), ['python', 'sql']);
});

test('versão nova do app: currículo e vagas guardadas são relidos mesmo com o mesmo dicionário', async () => {
  const banco = abrirBanco(':memory:');
  const repositorio = criarRepositorio(banco);
  const gupy = simular('gupy', [vaga('gupy', '1', { descricao: 'Requisitos: SQL, Python e Excel.' })]);

  const antigo = motorSobre(repositorio, [gupy], { versaoDoApp: '1.0.0' });
  await antigo.salvarCurriculo(CURRICULO);
  await antigo.removerCompetencia('excel');
  await antigo.salvarPerfil(PERFIL_GUPY);
  await antigo.executarBusca();
  assert.equal((await antigo.listarVagas())[0].match?.score, 78);

  // A vaga e o currículo como uma versão com outra regra de leitura dos textos os teria deixado.
  banco.prepare("UPDATE vagas SET competencias = '[]', score = NULL, analise = NULL").run();
  repositorio.gravarDocumento('curriculo', { ...repositorio.lerDocumento<object>('curriculo'), competencias: [] });

  // Na mesma versão nada é refeito, nem ao salvar o perfil (que reaproveita o que já foi identificado).
  const mesmaVersao = motorSobre(repositorio, [gupy], { versaoDoApp: '1.0.0' });
  await mesmaVersao.salvarPerfil(PERFIL_GUPY);
  assert.deepEqual(await idsDoCurriculo(mesmaVersao), []);
  assert.equal((await mesmaVersao.listarVagas())[0].match?.score, null);

  const novo = motorSobre(repositorio, [gupy], { versaoDoApp: '1.0.1' });
  assert.deepEqual(await idsDoCurriculo(novo), ['python', 'sql'], 'o currículo é relido, sem devolver o que a pessoa removeu');
  const [relida] = await novo.listarVagas();
  assert.equal(relida.match?.score, 78);
  assert.deepEqual(relida.match?.competenciasFaltantes, ['Excel']);
});

test('descrições: mudança de formato do site é percebida mesmo com poucas vagas por busca', async () => {
  const ids = ['1', '2', '3'];
  let foraDoFormato = true;
  const vagas = simular('vagas', () => ids.map((id) => vaga('vagas', id, { resumo: 'SQL e Python...' })));
  vagas.detalhar = async (v) => {
    vagas.detalhes.push(v.idExterno);
    if (foraDoFormato) throw new ErroColeta('formato', 'A página não traz a descrição no formato esperado', v.url);
    return { ...v, descricao: 'Requisitos: SQL.' };
  };
  const { motor } = montar([vagas]);
  await motor.salvarPerfil(PERFIL);
  const conector = async () => (await motor.estadoDaBusca()).conectores[0];

  await motor.executarBusca();
  assert.equal(vagas.detalhes.length, 3);
  assert.equal((await conector()).situacao, 'ok', 'três páginas ainda não bastam para dizer que o site mudou');

  // A contagem continua de uma busca para a outra: com mais duas páginas, são cinco seguidas.
  ids.push('4', '5');
  await motor.executarBusca();
  assert.deepEqual(vagas.detalhes.slice(3), ['5', '4']);
  assert.equal((await conector()).situacao, 'falha');
  assert.match((await conector()).mensagem ?? '', /formato/);

  ids.push('6', '7');
  await motor.executarBusca();
  assert.deepEqual(vagas.detalhes.slice(5), ['7'], 'uma página por busca enquanto nada muda');
  assert.equal((await conector()).situacao, 'falha', 'e o conector não volta a "ok" só porque a listagem funcionou');

  // O site volta a responder no formato conhecido: a primeira página lida zera a contagem.
  foraDoFormato = false;
  await motor.executarBusca();
  assert.equal((await conector()).situacao, 'ok');
  const semDescricao: string[] = [];
  for (const v of await motor.listarVagas()) if ((await motor.obterVaga(v.id))?.descricao === null) semDescricao.push(v.empresa);
  assert.deepEqual(semDescricao, [], 'as vagas que ainda tinham tentativa são lidas');

  // Daí em diante, uma página isolada fora do formato volta a ser só uma vaga com defeito.
  foraDoFormato = true;
  ids.push('8');
  await motor.executarBusca();
  assert.equal((await conector()).situacao, 'ok');
});

test('descrições: a página lida ao abrir uma vaga também zera a contagem de páginas fora do formato', async () => {
  const ids = ['1', '2', '3', '4', '5'];
  let foraDoFormato = true;
  const vagas = simular('vagas', () => ids.map((id) => vaga('vagas', id, { resumo: 'SQL e Python...' })));
  vagas.detalhar = async (v) => {
    vagas.detalhes.push(v.idExterno);
    if (foraDoFormato) throw new ErroColeta('formato', 'A página não traz a descrição no formato esperado', v.url);
    return { ...v, descricao: 'Requisitos: SQL.' };
  };
  const { motor } = montar([vagas]);
  await motor.salvarPerfil(PERFIL);
  await motor.executarBusca();
  assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'falha');

  // As páginas voltam ao formato conhecido, e a pessoa abre uma vaga antes da busca seguinte.
  foraDoFormato = false;
  const [aberta] = await motor.listarVagas();
  await motor.obterVaga(aberta.id);
  await assentar();
  assert.notEqual((await motor.obterVaga(aberta.id))?.descricao, null);

  // Uma página nova fora do formato, na busca seguinte, é a primeira da contagem, e não a sexta.
  ids.push('6');
  const detalharComoAntes = vagas.detalhar;
  vagas.detalhar = async (v) => {
    if (v.idExterno !== '6') return detalharComoAntes(v);
    vagas.detalhes.push(v.idExterno);
    throw new ErroColeta('formato', 'A página não traz a descrição no formato esperado', v.url);
  };
  await motor.executarBusca();
  assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'ok');
  assert.equal(vagas.detalhes.length, 5 + 1 + 5, 'e a fila segue depois dela: a página 6 e as quatro que faltavam');
});

test('descrições: vagas da Gupy que chegam sem texto não viram "mudança de formato" enquanto outras chegam com ele', async () => {
  // Na Gupy a descrição vem na listagem; só a vaga sem texto passa pela fila, e falha sempre.
  const anuncios = [vaga('gupy', '1', { descricao: 'Requisitos: SQL, Python e Excel.' })];
  const gupy = simular('gupy', () => anuncios);
  const { motor } = montar([gupy]);
  await motor.salvarPerfil(PERFIL_GUPY);

  for (const id of ['2', '3', '4', '5', '6']) {
    anuncios.push(vaga('gupy', id));
    await motor.executarBusca();
    assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'ok');
  }
  assert.equal(gupy.detalhes.length, 9, 'cada vaga sem texto gastou as suas tentativas');
});

test('descrições: páginas com erro permanente saem da fila depois de três dias e deixam as outras passar', async () => {
  const quatro = ['1', '2', '3', '4'].map((id) => vaga('vagas', id, { resumo: 'SQL e Python...' }));
  const comErro = new Map<string, number>([['4', 500], ['3', 500]]);
  const vagas = simular('vagas', quatro);
  vagas.detalhar = async (v) => {
    vagas.detalhes.push(v.idExterno);
    const status = comErro.get(v.idExterno);
    if (status) throw new ErroColeta('http', `Resposta ${status}`, v.url, status);
    return { ...v, descricao: 'Requisitos: SQL.' };
  };
  const { motor, relogio, repositorio } = montar([vagas]);
  await motor.salvarPerfil(PERFIL);
  const comDescricao = async () => {
    const lidas: string[] = [];
    for (const v of await motor.listarVagas()) if ((await motor.obterVaga(v.id))?.descricao) lidas.push(v.empresa);
    return lidas.sort();
  };

  // Duas páginas vizinhas com erro do servidor: para o app é o site que está fora, e a rodada
  // para. Sem a anotação por dia, a mesma cena se repetiria em toda busca.
  for (let dia = 1; dia <= 3; dia++) {
    await motor.executarBusca();
    assert.deepEqual(vagas.detalhes.splice(0), ['4', '3'], `dia ${dia}`);
    assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'falha');
    if (dia === 1) {
      // Outra busca no mesmo dia não conta de novo: uma indisponibilidade de horas não tira ninguém da fila.
      for (let repeticao = 0; repeticao < 3; repeticao++) await motor.executarBusca();
      assert.deepEqual(vagas.detalhes.splice(0), ['4', '3', '4', '3', '4', '3']);
    }
    relogio.agora = new Date(relogio.agora.getTime() + UM_DIA);
  }
  await motor.executarBusca();
  assert.deepEqual(vagas.detalhes.splice(0), ['2', '1'], 'com erro em três dias diferentes, as duas páginas saíram da fila');
  assert.deepEqual(await comDescricao(), ['Empresa 1', 'Empresa 2']);
  assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'ok');

  // Uma versão nova do app dá outra chance às duas, como faz com as páginas fora do formato.
  await motorSobre(repositorio, [vagas], { versaoDoApp: '1.0.1', agora: () => relogio.agora }).executarBusca();
  assert.deepEqual(vagas.detalhes.splice(0), ['4', '3']);
});

test('descrições: erro 4xx que não é de página removida conta contra a página quando o site responde em seguida', async () => {
  const tres = ['1', '2', '3'].map((id) => vaga('vagas', id, { resumo: 'SQL e Python...' }));
  const vagas = simular('vagas', tres, { '1': 'Requisitos: SQL.', '2': 'Requisitos: SQL.' });
  const detalharNormal = vagas.detalhar;
  vagas.detalhar = async (v) => {
    if (v.idExterno !== '3') return detalharNormal(v);
    vagas.detalhes.push(v.idExterno);
    throw new ErroColeta('http', 'Resposta 400', v.url, 400);
  };
  const { motor } = montar([vagas]);
  await motor.salvarPerfil(PERFIL);

  await motor.executarBusca();
  assert.deepEqual(vagas.detalhes, ['3', '2', '1'], 'a fila não para na página com erro');
  assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'ok');

  // Na busca seguinte chega uma vaga nova: com outra resposta para comparar, a segunda tentativa conta.
  tres.push(vaga('vagas', '4', { resumo: 'SQL e Python...', descricao: null }));
  vagas.detalhes.length = 0;
  await motor.executarBusca();
  assert.deepEqual(vagas.detalhes, ['4', '3']);
  await motor.executarBusca();
  assert.equal(vezes(vagas.detalhes, '3'), 1, 'depois de duas tentativas a página não é mais pedida');
});

test('descrições: erro do servidor na única vaga da fila não gasta as tentativas dela', async () => {
  let foraDoAr = true;
  const vagas = simular('vagas', [vaga('vagas', '1', { resumo: 'SQL, Python e Excel...' })]);
  vagas.detalhar = async (v) => {
    vagas.detalhes.push(v.idExterno);
    if (foraDoAr) throw new ErroColeta('http', 'Resposta 503', v.url, 503);
    return { ...v, descricao: 'Requisitos: SQL, Python e Excel.' };
  };
  const { motor, relogio } = montar([vagas]);
  await motor.salvarCurriculo(CURRICULO);
  await motor.salvarPerfil(PERFIL);

  // O site fica fora do ar durante duas buscas seguidas.
  await motor.executarBusca();
  relogio.agora = new Date(relogio.agora.getTime() + 60 * 60 * 1000);
  await motor.executarBusca();
  assert.equal((await motor.listarAlertas()).length, 0);

  foraDoAr = false;
  relogio.agora = new Date(relogio.agora.getTime() + 60 * 60 * 1000);
  await motor.executarBusca();
  assert.equal(vagas.detalhes.length, 3, 'a vaga continuou na fila');
  assert.equal((await motor.listarVagas())[0].match?.parcial, false);
  assert.equal((await motor.listarAlertas()).length, 1, 'e gera o alerta quando o site volta');
});

test('descrições: recusa na página de uma vaga, em três dias diferentes, tira a vaga da fila', async () => {
  const tres = ['1', '2', '3'].map((id) => vaga('vagas', id, { resumo: 'SQL e Python...' }));
  const vagas = simular('vagas', tres, { '1': 'Requisitos: SQL.', '2': 'Requisitos: SQL.' });
  const detalharNormal = vagas.detalhar;
  vagas.detalhar = async (v) => {
    if (v.idExterno !== '3') return detalharNormal(v);
    vagas.detalhes.push(v.idExterno);
    throw new ErroColeta('bloqueio', 'Acesso recusado (403)', v.url, 403);
  };
  const { motor, relogio } = montar([vagas]);
  await motor.salvarPerfil(PERFIL);

  // A recusa suspende a plataforma por 24 horas. Se a culpa fosse só daquela página, ela
  // voltaria ao começo da fila depois de cada pausa e a plataforma nunca mais seria lida.
  for (let vez = 1; vez <= 3; vez++) {
    await motor.executarBusca();
    assert.deepEqual(vagas.detalhes.splice(0), ['3'], `recusa ${vez}`);
    assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'suspenso');
    relogio.agora = new Date(relogio.agora.getTime() + UM_DIA + 60 * 1000);
  }
  await motor.executarBusca();
  assert.deepEqual(vagas.detalhes, ['2', '1'], 'na quarta busca a página recusada ficou de fora e as outras foram lidas');
  assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'ok');
});

test('abrir a vaga: a recusa conta para a vaga, e a página que a busca já está pedindo não é pedida de novo', async () => {
  const MEIA_HORA_E_POUCO = 31 * 60 * 1000;
  let resposta: 'rede' | 'recusa' | 'ok' = 'rede';
  let aoPedir: (() => Promise<void>) | null = null;
  const vagas = simular('vagas', [vaga('vagas', '1', { resumo: 'SQL e Python...' })]);
  vagas.detalhar = async (v) => {
    vagas.detalhes.push(v.idExterno);
    const antes = aoPedir;
    aoPedir = null;
    await antes?.();
    if (resposta === 'rede') throw new ErroColeta('rede', 'Sem conexão', v.url);
    if (resposta === 'recusa') throw new ErroColeta('bloqueio', 'Acesso recusado (403)', v.url, 403);
    return { ...v, descricao: 'Requisitos: SQL.' };
  };
  const { motor, relogio } = montar([vagas]);
  await motor.salvarPerfil(PERFIL);
  await motor.executarBusca();
  const [{ id }] = await motor.listarVagas();
  assert.equal(vagas.detalhes.length, 1, 'a busca pediu a página e a conexão falhou: nada é contado');

  // Enquanto a busca espera a resposta da página, a pessoa abre a vaga.
  aoPedir = async () => {
    await motor.obterVaga(id);
    await assentar();
  };
  await motor.executarBusca();
  assert.equal(vagas.detalhes.length, 2, 'a página foi pedida uma vez só');

  // E o contrário: a pessoa abriu a vaga, o pedido está em curso e a busca chega nela.
  let liberar = () => {};
  aoPedir = () => new Promise<void>((resolve) => (liberar = resolve));
  relogio.agora = new Date(relogio.agora.getTime() + MEIA_HORA_E_POUCO);
  await motor.obterVaga(id);
  await motor.executarBusca();
  assert.equal(vagas.detalhes.length, 3, 'a busca não repetiu o pedido em curso');
  liberar();
  await assentar();

  // Aberta em três dias diferentes com a página recusando: a vaga deixa de ser pedida.
  resposta = 'recusa';
  for (let vez = 1; vez <= 3; vez++) {
    relogio.agora = new Date(relogio.agora.getTime() + UM_DIA + 60 * 1000);
    await motor.obterVaga(id);
    await assentar();
    assert.equal(vagas.detalhes.length, 3 + vez);
    assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'suspenso');
  }
  resposta = 'ok';
  relogio.agora = new Date(relogio.agora.getTime() + UM_DIA + 60 * 1000);
  await motor.obterVaga(id);
  await assentar();
  await motor.executarBusca();
  assert.equal(vagas.detalhes.length, 6, 'nem ao abrir a vaga, nem na busca');
});

test('descrições: vaga das duas plataformas que chega sem texto na Gupy é lida no Vagas.com na mesma busca', async () => {
  // As duas filas começam pela mesma vaga. O pedido em curso de uma plataforma não pode fazer a
  // outra pular a vaga: a página do Vagas.com é outra página.
  const gupy = simular('gupy', [vaga('gupy', '1', { empresa: 'Acme' })]);
  const vagas = simular('vagas', [vaga('vagas', '10', { empresa: 'ACME', resumo: 'SQL e Python...' })], { '10': 'Requisitos: SQL e Python.' });
  const { motor } = montar([gupy, vagas]);
  await motor.salvarPerfil(PERFIL);
  await motor.executarBusca();

  const lista = await motor.listarVagas();
  assert.equal(lista.length, 1);
  assert.deepEqual(vagas.detalhes, ['10']);
  assert.equal((await motor.obterVaga(lista[0].id))?.descricao, 'Requisitos: SQL e Python.');
});

test('descrições: o limite por busca é de 15 no Vagas.com e de 25 na Gupy, começando pelo maior match', async () => {
  const trinta = Array.from({ length: 30 }, (_, indice) => String(indice + 1));
  const descricoes = Object.fromEntries(trinta.map((id) => [id, 'Requisitos: SQL.']));
  // As cinco últimas têm o resumo mais próximo do currículo: são as primeiras da fila.
  const resumo = (id: string) => (Number(id) > 25 ? 'SQL, Python e Excel...' : 'Gestão de projetos, C# e Node.js...');
  const vagas = simular('vagas', trinta.map((id) => vaga('vagas', id, { resumo: resumo(id) })), descricoes);
  const gupy = simular('gupy', trinta.map((id) => vaga('gupy', id, { empresa: `Outra ${id}`, resumo: resumo(id) })), descricoes);
  const { motor } = montar([gupy, vagas]);
  await motor.salvarCurriculo(CURRICULO);
  await motor.salvarPerfil(PERFIL);

  await motor.executarBusca();
  assert.equal(vagas.detalhes.length, 15);
  assert.equal(gupy.detalhes.length, 25);
  assert.deepEqual(vagas.detalhes.slice(0, 5).sort(), ['26', '27', '28', '29', '30']);

  await motor.executarBusca();
  assert.equal(vagas.detalhes.length, 30, 'o restante fica para a busca seguinte');
  assert.equal(gupy.detalhes.length, 30);
});

test('agenda: com todas as plataformas em pausa, a busca espera a pausa acabar e é retomada nessa hora', async () => {
  let recusar = false;
  const gupy = simular('gupy', () => {
    if (recusar) throw new ErroColeta('bloqueio', 'Acesso recusado (403)', 'https://portal.gupy.io', 403);
    return [vaga('gupy', '1', { descricao: 'SQL, Python e Excel.' })];
  });
  const { motor, relogio } = montar([gupy], new Date(2026, 11, 20, 8, 0));
  await motor.salvarConfiguracoes({ primeiroUsoConcluido: true, frequencia: 'diaria', horaDiaria: '08:00' });
  await motor.salvarPerfil(PERFIL_GUPY);
  await motor.verificarAgenda();
  assert.equal(gupy.buscas.length, 1);

  // O computador é ligado às 09:00 do dia 22; a busca atrasada roda e a Gupy recusa.
  recusar = true;
  relogio.agora = new Date(2026, 11, 22, 9, 0);
  await motor.verificarAgenda();
  let estado = await motor.estadoDaBusca();
  assert.equal(estado.ultima?.resultado, 'sem-plataforma');
  assert.equal(estado.proximaEm, new Date(2026, 11, 23, 9, 0).toISOString(), 'a próxima busca fica para o fim da pausa');

  // Às 08:00 do dia 23 a pausa ainda vale: uma busca agora não consultaria nada e valeria pelo dia.
  recusar = false;
  relogio.agora = new Date(2026, 11, 23, 8, 0, 30);
  await motor.verificarAgenda();
  estado = await motor.estadoDaBusca();
  assert.equal(gupy.buscas.length, 2);
  assert.equal(estado.ultima?.fim, new Date(2026, 11, 22, 9, 0).toISOString(), 'nenhuma busca vazia foi registrada');

  relogio.agora = new Date(2026, 11, 23, 9, 0, 30);
  await motor.verificarAgenda();
  estado = await motor.estadoDaBusca();
  assert.equal(gupy.buscas.length, 3, 'a plataforma é consultada quando a pausa vence');
  assert.equal(estado.ultima?.resultado, 'ok');
  assert.equal(estado.proximaEm, new Date(2026, 11, 24, 8, 0).toISOString());
});

test('agenda: a plataforma que estava em pausa na hora da busca diária é consultada assim que a pausa vence', async () => {
  let recusar = false;
  const gupy = simular('gupy', () => {
    if (recusar) throw new ErroColeta('bloqueio', 'Acesso recusado (403)', 'https://portal.gupy.io', 403);
    return [vaga('gupy', '1', { descricao: 'SQL, Python e Excel.' })];
  });
  const vagas = simular('vagas', []);
  const { motor, relogio } = montar([gupy, vagas], new Date(2026, 11, 21, 8, 0, 10));
  await motor.salvarConfiguracoes({ primeiroUsoConcluido: true, frequencia: 'diaria', horaDiaria: '08:00' });
  await motor.salvarPerfil(PERFIL);
  await motor.verificarAgenda();

  // A recusa chega na busca das 08:00 do dia 22; a pausa vai até as 08:00:10 do dia 23.
  recusar = true;
  relogio.agora = new Date(2026, 11, 22, 8, 0, 10);
  await motor.verificarAgenda();
  assert.deepEqual([gupy.buscas.length, vagas.buscas.length], [2, 2]);
  assert.equal((await motor.estadoDaBusca()).ultima?.resultado, 'ok', 'o Vagas.com respondeu');

  // No dia 23 a agenda é conferida segundos antes de a pausa vencer: a busca roda sem a Gupy.
  recusar = false;
  relogio.agora = new Date(2026, 11, 23, 8, 0, 5);
  await motor.verificarAgenda();
  assert.deepEqual([gupy.buscas.length, vagas.buscas.length], [2, 3]);

  // Na conferência seguinte a pausa já venceu: a busca é retomada, em vez de esperar o dia 24.
  relogio.agora = new Date(2026, 11, 23, 8, 0, 35);
  await motor.verificarAgenda();
  assert.equal(gupy.buscas.length, 3);
  assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'ok');

  relogio.agora = new Date(2026, 11, 23, 8, 1, 5);
  await motor.verificarAgenda();
  assert.equal(gupy.buscas.length, 3, 'e a retomada acontece uma vez só');
  assert.equal((await motor.estadoDaBusca()).proximaEm, new Date(2026, 11, 24, 8, 0).toISOString());
});

test('busca em que os sites respondem com erro do servidor não conta como feita e é repetida em meia hora', async () => {
  let foraDoAr = false;
  const vagas = simular('vagas', () => {
    if (foraDoAr) throw new ErroColeta('http', 'Resposta 503', 'https://www.vagas.com.br', 503);
    return [vaga('vagas', '1', { descricao: 'SQL, Python e Excel.' })];
  });
  const { motor, relogio } = montar([vagas], new Date(2026, 11, 21, 8, 0));
  await motor.salvarConfiguracoes({ primeiroUsoConcluido: true, frequencia: 'diaria', horaDiaria: '08:00' });
  await motor.salvarPerfil(PERFIL);
  await motor.verificarAgenda();

  foraDoAr = true;
  relogio.agora = new Date(2026, 11, 22, 8, 0);
  await motor.verificarAgenda();
  let estado = await motor.estadoDaBusca();
  assert.equal(estado.ultima?.resultado, 'sem-resposta');
  assert.equal(estado.conectores[0].situacao, 'falha');
  assert.equal(estado.proximaEm, new Date(2026, 11, 22, 8, 30).toISOString(), 'nova tentativa em meia hora, não no dia seguinte');

  relogio.agora = new Date(2026, 11, 22, 8, 20);
  await motor.verificarAgenda();
  assert.equal(vagas.buscas.length, 2, 'ainda não passou a meia hora');

  foraDoAr = false;
  relogio.agora = new Date(2026, 11, 22, 8, 31);
  await motor.verificarAgenda();
  estado = await motor.estadoDaBusca();
  assert.equal(vagas.buscas.length, 3);
  assert.equal(estado.ultima?.resultado, 'ok');
  assert.equal(estado.proximaEm, new Date(2026, 11, 23, 8, 0).toISOString());
});

test('sites fora do ar por muito tempo: depois de três tentativas a busca volta ao intervalo normal', async () => {
  let foraDoAr = false;
  const vagas = simular('vagas', () => {
    if (foraDoAr) throw new ErroColeta('http', 'Resposta 503', 'https://www.vagas.com.br', 503);
    return [vaga('vagas', '1', { descricao: 'SQL, Python e Excel.' })];
  });
  const { motor, relogio } = montar([vagas], new Date(2026, 11, 21, 8, 0));
  await motor.salvarConfiguracoes({ primeiroUsoConcluido: true, frequencia: 'diaria', horaDiaria: '08:00' });
  await motor.salvarPerfil(PERFIL);
  await motor.verificarAgenda();

  foraDoAr = true;
  const proximaEm = async () => (await motor.estadoDaBusca()).proximaEm;
  relogio.agora = new Date(2026, 11, 22, 8, 0);
  await motor.verificarAgenda();
  assert.equal(await proximaEm(), new Date(2026, 11, 22, 8, 30).toISOString());
  relogio.agora = new Date(2026, 11, 22, 8, 30);
  await motor.verificarAgenda();
  assert.equal(await proximaEm(), new Date(2026, 11, 22, 9, 0).toISOString());
  relogio.agora = new Date(2026, 11, 22, 9, 0);
  await motor.verificarAgenda();
  assert.equal(vagas.buscas.length, 4, 'uma busca feita e três tentativas sem resposta');
  assert.equal(await proximaEm(), new Date(2026, 11, 23, 8, 0).toISOString(), 'a quarta tentativa fica para o horário normal');

  relogio.agora = new Date(2026, 11, 22, 9, 31);
  await motor.verificarAgenda();
  assert.equal(vagas.buscas.length, 4, 'sem nova tentativa meia hora depois');

  // No dia seguinte o site continua fora do ar: uma tentativa no horário, e a próxima só no outro dia.
  relogio.agora = new Date(2026, 11, 23, 8, 0);
  await motor.verificarAgenda();
  assert.equal(vagas.buscas.length, 5);
  assert.equal(await proximaEm(), new Date(2026, 11, 24, 8, 0).toISOString());

  // O site volta: a busca é feita e, se cair de novo, as tentativas de meia em meia hora recomeçam.
  foraDoAr = false;
  relogio.agora = new Date(2026, 11, 24, 8, 0);
  await motor.verificarAgenda();
  assert.equal((await motor.estadoDaBusca()).ultima?.resultado, 'ok');
  foraDoAr = true;
  relogio.agora = new Date(2026, 11, 25, 8, 0);
  await motor.verificarAgenda();
  assert.equal(await proximaEm(), new Date(2026, 11, 25, 8, 30).toISOString());
});

test('vaga que continua no ar não vira reabertura por causa da ordem em que os anúncios chegam', async () => {
  const requisitos = 'Requisitos: SQL, Python e Excel.';
  const anuncioAntigo = vaga('vagas', '77', { empresa: 'Acme', descricao: requisitos });
  const anuncioNovo = vaga('gupy', '9001', { empresa: 'Acme', descricao: requisitos });

  for (const primeira of ['gupy', 'vagas'] as const) {
    let naGupy: Vaga[] = [];
    const gupy = simular('gupy', () => naGupy);
    const vagas = simular('vagas', [anuncioAntigo]);
    // A plataforma que responde por último só é atendida depois de a primeira ter sido registrada.
    let liberar = () => {};
    let primeiraRespondeu = Promise.resolve();
    const [antes, depois] = primeira === 'gupy' ? [gupy, vagas] : [vagas, gupy];
    const buscarAntes = antes.buscar;
    const buscarDepois = depois.buscar;
    antes.buscar = async (filtro) => {
      const resposta = await buscarAntes(filtro);
      setImmediate(liberar);
      return resposta;
    };
    depois.buscar = async (filtro) => {
      await primeiraRespondeu;
      return buscarDepois(filtro);
    };
    const novaRodada = () => (primeiraRespondeu = new Promise<void>((resolve) => (liberar = resolve)));

    const { motor, relogio, notificados } = montar([gupy, vagas]);
    await motor.salvarCurriculo(CURRICULO);
    await motor.salvarPerfil(PERFIL);
    novaRodada();
    await motor.executarBusca();
    const [guardada] = await motor.listarVagas();
    await motor.definirStatusDaVaga(guardada.id, 'candidatado');
    assert.equal(notificados.length, 1);

    // Cinquenta dias sem busca. O anúncio do Vagas.com continua no ar, e a empresa publicou a
    // mesma vaga também na Gupy.
    relogio.agora = new Date(relogio.agora.getTime() + 50 * UM_DIA);
    naGupy = [anuncioNovo];
    novaRodada();
    await motor.executarBusca();

    const lista = await motor.listarVagas({ status: ['nova', 'visualizada', 'salva', 'candidatado', 'ignorada'] });
    assert.equal(lista.length, 1, `um registro só (${primeira} responde primeiro)`);
    assert.equal(lista[0].id, guardada.id);
    assert.equal(lista[0].status, 'candidatado');
    assert.deepEqual(lista[0].origens.map((o) => o.plataforma).sort(), ['gupy', 'vagas']);
    const estado = await motor.estadoDaBusca();
    assert.deepEqual([estado.ultima?.vagasNovas, estado.ultima?.alertasNovos], [0, 0]);
    assert.deepEqual((await motor.listarAlertas()).map((a) => [a.vaga.id, a.lido]), [[guardada.id, true]], 'nenhum alerta novo');
    assert.equal(notificados.length, 1, 'nem notificação');

    // O anúncio da Gupy continua sendo reconhecido nas buscas seguintes.
    novaRodada();
    await motor.executarBusca();
    assert.equal((await motor.estadoDaBusca()).ultima?.vagasNovas, 0);
  }
});

test('alertas: o contador de não lidos olha para os mesmos alertas que a Central lista', async () => {
  const { motor, repositorio } = montar([]);
  for (let numero = 1; numero <= 250; numero++) {
    const momento = new Date(Date.UTC(2026, 10, 1) + numero * 60 * 60 * 1000).toISOString();
    const { id } = repositorio.registrarVaga(vaga('gupy', String(numero), { descricao: 'SQL, Python e Excel.' }), momento);
    repositorio.criarAlerta(id, 85, momento);
  }

  const lista = await motor.listarAlertas();
  assert.equal(lista.length, 200, 'a Central mostra os 200 mais recentes');
  assert.equal((await motor.resumoGeral()).alertasNaoLidos, lista.filter((alerta) => !alerta.lido).length);

  // Lidos, um a um, os alertas que a tela mostra, o contador zera: não sobra não lido escondido.
  for (const alerta of lista) await motor.marcarAlertaComoLido(alerta.id);
  assert.equal((await motor.resumoGeral()).alertasNaoLidos, 0);
});

// --- Ajustes pedidos pela verificação das correções ------------------------------

test('descrições: a página pedida pela segunda vez não soma de novo na contagem de páginas fora do formato', async () => {
  // Três anúncios com a página fora do formato (encerrados, por exemplo) e nenhuma vaga nova por
  // um tempo. Cada página é pedida duas vezes, mas são três páginas com defeito, e não seis.
  const ids = ['1', '2', '3'];
  const vagas = simular('vagas', () => ids.map((id) => vaga('vagas', id, { resumo: 'SQL e Python...' })));
  vagas.detalhar = async (v) => {
    vagas.detalhes.push(v.idExterno);
    throw new ErroColeta('formato', 'A página não traz a descrição no formato esperado', v.url);
  };
  const { motor } = montar([vagas]);
  await motor.salvarPerfil(PERFIL);
  const situacao = async () => (await motor.estadoDaBusca()).conectores[0].situacao;

  for (let busca = 1; busca <= 4; busca++) {
    await motor.executarBusca();
    assert.equal(await situacao(), 'ok', `busca ${busca}: três vagas com defeito não são mudança no site`);
  }
  assert.deepEqual(vagas.detalhes.splice(0), ['3', '2', '1', '3', '2', '1'], 'cada página foi pedida duas vezes');

  // As três continuam na contagem: com mais duas páginas novas fora do formato, são cinco.
  ids.push('4');
  await motor.executarBusca();
  assert.equal(await situacao(), 'ok');
  ids.push('5');
  await motor.executarBusca();
  assert.deepEqual(vagas.detalhes, ['4', '5']);
  assert.equal(await situacao(), 'falha');
});

test('descrições: com a contagem no limite, página removida ou com erro do servidor não devolve o conector a "ok"', async () => {
  const ids = ['1', '2', '3', '4', '5'];
  const respostas = new Map<string, number | 'lida'>();
  const vagas = simular('vagas', () => ids.map((id) => vaga('vagas', id, { resumo: 'SQL e Python...' })));
  vagas.detalhar = async (v) => {
    vagas.detalhes.push(v.idExterno);
    const resposta = respostas.get(v.idExterno);
    if (resposta === 'lida') return { ...v, descricao: 'Requisitos: SQL.' };
    if (resposta) throw new ErroColeta('http', `Resposta ${resposta}`, v.url, resposta);
    throw new ErroColeta('formato', 'A página não traz a descrição no formato esperado', v.url);
  };
  const { motor } = montar([vagas]);
  await motor.salvarPerfil(PERFIL);
  const conector = async () => (await motor.estadoDaBusca()).conectores[0];

  // Cinco páginas fora do formato; nas cinco buscas seguintes cada uma gasta a segunda tentativa.
  for (let busca = 1; busca <= 6; busca++) await motor.executarBusca();
  assert.equal(vagas.detalhes.splice(0).length, 10);
  assert.equal((await conector()).situacao, 'falha');

  // Chega uma vaga cujo anúncio já saiu do ar. A rodada termina sem página fora do formato, mas
  // também sem nenhuma lida: nada indica que as descrições voltaram.
  ids.push('6');
  respostas.set('6', 404);
  for (let busca = 1; busca <= 2; busca++) {
    await motor.executarBusca();
    assert.deepEqual(vagas.detalhes.splice(0), ['6']);
    assert.equal((await conector()).situacao, 'falha', `página removida, busca ${busca}`);
    assert.match((await conector()).mensagem ?? '', /formato/);
  }

  // O mesmo com erro do servidor na única página da fila.
  ids.push('7');
  respostas.set('7', 500);
  await motor.executarBusca();
  assert.deepEqual(vagas.detalhes.splice(0), ['7']);
  assert.equal((await conector()).situacao, 'falha', 'erro do servidor');
  assert.match((await conector()).mensagem ?? '', /formato/);

  // Só a página lida zera a contagem e devolve o conector a "ok".
  respostas.set('7', 'lida');
  await motor.executarBusca();
  assert.equal((await conector()).situacao, 'ok');
});

test('agenda: religar uma plataforma cuja pausa venceu há dias não dispara busca fora de hora', async () => {
  let recusar = true;
  const gupy = simular('gupy', () => {
    if (recusar) throw new ErroColeta('bloqueio', 'Acesso recusado (403)', 'https://portal.gupy.io', 403);
    return [vaga('gupy', '1', { descricao: 'SQL, Python e Excel.' })];
  });
  const vagas = simular('vagas', []);
  const { motor, relogio } = montar([gupy, vagas], new Date(2026, 11, 20, 8, 0, 10));
  await motor.salvarConfiguracoes({ primeiroUsoConcluido: true, frequencia: 'diaria', horaDiaria: '08:00' });
  await motor.salvarPerfil(PERFIL);

  // A Gupy recusa a busca do dia 20 (pausa até as 08:00:10 do dia 21) e a pessoa a desliga.
  await motor.verificarAgenda();
  assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'suspenso');
  recusar = false;
  relogio.agora = new Date(2026, 11, 20, 9, 0);
  await motor.salvarPerfil({ ...PERFIL, plataformas: ['vagas'] });
  for (let dia = 21; dia <= 24; dia++) {
    relogio.agora = new Date(2026, 11, dia, 8, 0, 10);
    await motor.verificarAgenda();
  }
  assert.deepEqual([gupy.buscas.length, vagas.buscas.length], [1, 5]);

  // Religada às 14:00 do dia 24, com a pausa vencida há três dias, a Gupy entra na busca do dia
  // seguinte, como qualquer plataforma religada: a busca do dia já foi feita.
  relogio.agora = new Date(2026, 11, 24, 14, 0);
  await motor.salvarPerfil(PERFIL);
  assert.equal((await motor.estadoDaBusca()).proximaEm, new Date(2026, 11, 25, 8, 0).toISOString());
  relogio.agora = new Date(2026, 11, 24, 14, 0, 30);
  await motor.verificarAgenda();
  assert.deepEqual([gupy.buscas.length, vagas.buscas.length], [1, 5], 'nenhuma busca fora do horário');

  relogio.agora = new Date(2026, 11, 25, 8, 0, 10);
  await motor.verificarAgenda();
  assert.deepEqual([gupy.buscas.length, vagas.buscas.length], [2, 6]);
  assert.equal((await motor.estadoDaBusca()).conectores[0].situacao, 'ok');
});

test('agenda: a busca do horário que termina depois de a pausa vencer não impede a retomada', async () => {
  let recusar = false;
  let demora = 0;
  const gupy = simular('gupy', () => {
    if (recusar) throw new ErroColeta('bloqueio', 'Acesso recusado (403)', 'https://portal.gupy.io', 403);
    return [vaga('gupy', '1', { descricao: 'SQL, Python e Excel.' })];
  });
  const vagas = simular('vagas', []);
  const { motor, relogio } = montar([gupy, vagas], new Date(2026, 11, 21, 8, 0, 5));
  // A resposta do Vagas.com leva algum tempo: a busca começa em um momento e termina em outro.
  const buscarNoVagas = vagas.buscar;
  vagas.buscar = async (filtro) => {
    relogio.agora = new Date(relogio.agora.getTime() + demora);
    return buscarNoVagas(filtro);
  };
  await motor.salvarConfiguracoes({ primeiroUsoConcluido: true, frequencia: 'diaria', horaDiaria: '08:00' });
  await motor.salvarPerfil(PERFIL);
  await motor.verificarAgenda();

  // A Gupy recusa a busca do dia 22: pausa até as 08:00:05 do dia 23.
  recusar = true;
  relogio.agora = new Date(2026, 11, 22, 8, 0, 5);
  await motor.verificarAgenda();
  assert.deepEqual([gupy.buscas.length, vagas.buscas.length], [2, 2]);

  // No dia 23 a busca começa às 08:00:00, ainda sem a Gupy, e só termina às 08:00:20.
  recusar = false;
  demora = 20_000;
  relogio.agora = new Date(2026, 11, 23, 8, 0, 0);
  await motor.verificarAgenda();
  assert.deepEqual([gupy.buscas.length, vagas.buscas.length], [2, 3]);
  assert.equal((await motor.estadoDaBusca()).ultima?.fim, new Date(2026, 11, 23, 8, 0, 20).toISOString());

  // A pausa venceu durante essa busca, depois de ela ter começado: a Gupy é consultada em seguida.
  demora = 0;
  relogio.agora = new Date(2026, 11, 23, 8, 0, 30);
  await motor.verificarAgenda();
  assert.equal(gupy.buscas.length, 3);
});

test('vaga que continua no ar: o registro antigo aproveita a descrição que o anúncio novo trouxe', async () => {
  const requisitos = 'Requisitos: SQL, Python e Excel.';

  for (const curriculoMudaNoMeio of [false, true]) {
    let naGupy: Vaga[] = [];
    const gupy = simular('gupy', () => naGupy);
    // O anúncio antigo, no Vagas.com, só tem o resumo, e a página dele está fora do ar.
    const vagas = simular('vagas', [vaga('vagas', '77', { empresa: 'Acme', resumo: 'SQL...' })]);
    vagas.detalhar = async (v) => {
      vagas.detalhes.push(v.idExterno);
      throw new ErroColeta('http', 'Resposta 404', v.url, 404);
    };
    // O Vagas.com só responde depois de o anúncio da Gupy ter sido registrado.
    let antesDeResponder: (() => Promise<unknown>) | null = null;
    const buscarNoVagas = vagas.buscar;
    vagas.buscar = async (filtro) => {
      await assentar();
      await antesDeResponder?.();
      return buscarNoVagas(filtro);
    };

    const { motor, relogio, notificados } = montar([gupy, vagas]);
    await motor.salvarCurriculo(curriculoMudaNoMeio ? { nomeArquivo: 'cv.pdf', texto: 'Experiência com SQL e Python.' } : CURRICULO);
    await motor.salvarPerfil(PERFIL);
    await motor.executarBusca();
    await motor.executarBusca();
    const [antiga] = await motor.listarVagas();
    assert.equal(vagas.detalhes.length, 2, 'a página fora do ar gastou as duas tentativas');
    assert.equal(antiga.match?.parcial, true);
    assert.equal((await motor.listarAlertas()).length, 0);

    // Cinquenta dias depois a empresa publica a mesma vaga na Gupy, com a descrição completa, e
    // a Gupy responde primeiro: o anúncio chega como reabertura e é juntado ao registro antigo.
    relogio.agora = new Date(relogio.agora.getTime() + 50 * UM_DIA);
    naGupy = [vaga('gupy', '9001', { empresa: 'Acme', descricao: requisitos })];
    if (curriculoMudaNoMeio) {
      // Antes de o anúncio antigo reaparecer, a pessoa acrescenta uma competência, e o registro
      // criado para o anúncio novo ganha um alerta. Ele some junto com o registro.
      antesDeResponder = () => {
        antesDeResponder = null;
        return motor.adicionarCompetencia('Excel');
      };
    }
    await motor.executarBusca();

    const nome = curriculoMudaNoMeio ? 'com mudança no currículo no meio da busca' : 'sem mexer no currículo';
    const lista = await motor.listarVagas();
    assert.equal(lista.length, 1, `um registro só (${nome})`);
    assert.equal(lista[0].id, antiga.id);
    assert.deepEqual(lista[0].origens.map((o) => o.plataforma).sort(), ['gupy', 'vagas']);
    assert.equal((await motor.obterVaga(antiga.id))?.descricao, requisitos, 'a descrição do anúncio novo fica no registro antigo');
    assert.deepEqual([lista[0].match?.score, lista[0].match?.parcial], [100, false], 'e ele é analisado de novo, agora com a descrição');

    const estado = await motor.estadoDaBusca();
    assert.deepEqual([estado.ultima?.vagasNovas, estado.ultima?.alertasNovos], [0, 1], nome);
    assert.deepEqual((await motor.listarAlertas()).map((a) => a.vaga.id), [antiga.id]);
    assert.deepEqual(notificados.map((alertas) => alertas.map((a) => a.vaga.id)), [[antiga.id]], 'a notificação só traz o registro que existe');
  }
});

test('descrições: erro anotado com o relógio adiantado não trava a contagem depois que a hora é corrigida', async () => {
  const vagas = simular('vagas', [vaga('vagas', '1', { resumo: 'SQL e Python...' })]);
  vagas.detalhar = async (v) => {
    vagas.detalhes.push(v.idExterno);
    throw new ErroColeta('http', 'Resposta 500', v.url, 500);
  };
  const { motor, relogio } = montar([vagas]);
  await motor.salvarPerfil(PERFIL);
  const horaCerta = relogio.agora.getTime();

  // O relógio do computador está dez dias adiantado quando o primeiro erro é anotado.
  relogio.agora = new Date(horaCerta + 10 * UM_DIA);
  await motor.executarBusca();

  // Corrigida a hora, a anotação ficou com data no futuro. Se ela valesse como referência,
  // nenhum erro seria contado até essa data chegar e a página seria pedida em toda busca.
  for (let dia = 0; dia < 4; dia++) {
    relogio.agora = new Date(horaCerta + dia * UM_DIA);
    await motor.executarBusca();
  }
  assert.equal(vagas.detalhes.length, 3, 'o erro seguinte é contado, e no terceiro a página sai da fila');
});
