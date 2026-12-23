// Testes do que o processo principal usa para fazer a senha valer: o estado "bloqueado", as
// funções da senha (com a conferência dos argumentos), a tabela e o atendente do canal de
// chamadas, o texto das notificações e o registro dos avisos emitidos.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { criarAcesso, FUNCOES_LIBERADAS_COM_BLOQUEIO } from '../core/acesso.ts';
import type { FuncaoDeHash } from '../core/acesso.ts';
import { abrirBanco } from '../core/database/banco.ts';
import { criarRepositorio } from '../core/database/repositorio.ts';
import type { Alerta } from '../core/dominio.ts';
import { criarMotor } from '../core/motor.ts';
import { FUNCOES_PERMITIDAS } from '../electron/api.ts';
import { criarAtualizador, funcoesDeAtualizacao } from '../electron/atualizacao.ts';
import { criarAtendente, criarTrava, funcoesDeAcesso, montarTabela } from '../electron/canal.ts';
import type { Chamada } from '../electron/canal.ts';
import { criarRegistroDeNotificacoes, textoDoAvisoDeVagas } from '../electron/notificacoes.ts';
import { DICIONARIO_DE_TESTE } from './apoio.ts';

const SENHA = 'girassol-2026';
const ERRADA = 'girassol-2027';

/** Conta rápida no lugar do scrypt; depende da senha, do sal e do tamanho pedido, como a de verdade. */
const hashRapido: FuncaoDeHash = async (senha, sal, _parametros, bytes) =>
  createHash('sha256').update(sal).update(senha).digest().subarray(0, bytes);

/** As funções da atualização, como no app em desenvolvimento: sem de onde baixar versões. */
const DE_ATUALIZACAO = funcoesDeAtualizacao(
  criarAtualizador({ versaoAtual: '1.0.0', fonte: null, aoMudar: () => undefined, aoFicarPronta: () => undefined }),
  () => true,
);

/**
 * O que o processo principal monta ao iniciar: banco, controle de acesso, trava e funções da
 * senha. `segurar()` faz a próxima conta com a senha ficar parada até `soltar()` ser chamada,
 * para o teste agir no meio de uma conferência.
 */
async function montar({ comSenha = true } = {}) {
  const repositorio = criarRepositorio(abrirBanco(':memory:'));
  let espera: Promise<void> | null = null;
  let soltar: () => void = () => undefined;
  let contaComecou: () => void = () => undefined;
  const calcularHash: FuncaoDeHash = async (...argumentos) => {
    contaComecou();
    if (espera) await espera;
    return hashRapido(...argumentos);
  };
  const acesso = criarAcesso({ documentos: repositorio, calcularHash });
  if (comSenha) await acesso.definirSenha({ nova: SENHA, dica: 'a flor' });

  let bloqueios = 0;
  const trava = criarTrava({
    temSenha: () => acesso.estado().temSenha,
    aoBloquear: () => {
      bloqueios += 1;
    },
  });
  let apagamentos = 0;
  const funcoes = funcoesDeAcesso({
    acesso,
    trava,
    apagarTudoERecomecar: async () => {
      apagamentos += 1;
    },
  });
  /** Segura a próxima conta. Devolve uma promessa que resolve quando a conta começar. */
  const segurar = (): Promise<void> => {
    espera = new Promise((resolver) => {
      soltar = () => {
        espera = null;
        resolver();
      };
    });
    return new Promise((resolver) => {
      contaComecou = resolver;
    });
  };
  return {
    repositorio,
    acesso,
    trava,
    funcoes,
    segurar,
    soltar: () => soltar(),
    bloqueios: () => bloqueios,
    apagamentos: () => apagamentos,
    tentativas: () => repositorio.lerDocumento<{ erros: number }>('acessoTentativas'),
  };
}

// --- O estado "bloqueado" ------------------------------------------------------------

test('trava: com senha o app começa bloqueado; sem senha, nunca bloqueia', async () => {
  const comSenha = await montar();
  assert.equal(comSenha.trava.bloqueado(), true);
  assert.equal(comSenha.bloqueios(), 0, 'começar bloqueado não é um pedido de bloqueio');

  const semSenha = await montar({ comSenha: false });
  assert.equal(semSenha.trava.bloqueado(), false);
  semSenha.trava.bloquear();
  await semSenha.funcoes.bloquearAgora();
  assert.equal(semSenha.trava.bloqueado(), false);
  assert.equal(semSenha.bloqueios(), 0, 'a janela foi recarregada sem haver senha');
  assert.deepEqual(await semSenha.funcoes.estadoDoAcesso(), { temSenha: false, bloqueado: false, dica: null, esperaAte: null });
});

test('trava: a senha certa abre, a errada não, e bloquear de novo recarrega a janela', async () => {
  const { funcoes, trava, bloqueios } = await montar();
  assert.deepEqual(await funcoes.estadoDoAcesso(), { temSenha: true, bloqueado: true, dica: 'a flor', esperaAte: null });

  assert.deepEqual(await funcoes.desbloquear(ERRADA), { ok: false, esperaAte: null, tentativasRestantes: 4 });
  assert.equal(trava.bloqueado(), true);
  assert.deepEqual(await funcoes.desbloquear(SENHA), { ok: true, esperaAte: null, tentativasRestantes: 5 });
  assert.equal(trava.bloqueado(), false);
  assert.equal((await funcoes.estadoDoAcesso()).bloqueado, false);

  await funcoes.bloquearAgora();
  assert.equal(trava.bloqueado(), true);
  assert.equal(bloqueios(), 1);
  // Bloquear o que já está bloqueado (a tela do Windows, por exemplo) recarrega a janela outra vez.
  trava.bloquear();
  assert.equal(trava.bloqueado(), true);
  assert.equal(bloqueios(), 2);
});

test('trava: um bloqueio pedido enquanto a senha certa é conferida não é desfeito', async () => {
  const { funcoes, trava, segurar, soltar, bloqueios, tentativas } = await montar();

  const contaEmCurso = segurar();
  const tentativa = funcoes.desbloquear(SENHA);
  await contaEmCurso;
  // A janela é fechada (ou a tela do Windows é bloqueada) no meio da conferência.
  trava.bloquear();
  assert.equal(bloqueios(), 1);
  soltar();

  await assert.rejects(tentativa, /O app está bloqueado/);
  assert.equal(trava.bloqueado(), true);
  // A senha estava certa: a tentativa não conta como erro.
  assert.equal(tentativas(), null);

  // Sem nada no meio do caminho, a mesma senha abre.
  assert.equal((await funcoes.desbloquear(SENHA)).ok, true);
  assert.equal(trava.bloqueado(), false);
});

test('trava: fechar a janela enquanto a primeira senha é gravada bloqueia assim que ela existe', async () => {
  const { funcoes, trava, segurar, soltar, bloqueios } = await montar({ comSenha: false });

  const contaEmCurso = segurar();
  const criacao = funcoes.definirSenha({ nova: SENHA });
  await contaEmCurso;
  // Ainda não há senha: o pedido de bloqueio não tem o que trancar.
  trava.bloquear();
  assert.equal(trava.bloqueado(), false);
  assert.equal(bloqueios(), 0);
  soltar();

  assert.deepEqual(await criacao, { temSenha: true, bloqueado: true, dica: null, esperaAte: null });
  assert.equal(trava.bloqueado(), true);
  assert.equal(bloqueios(), 1);
});

test('trava: criar ou trocar a senha sem pedido de bloqueio no meio não bloqueia nada', async () => {
  const { funcoes, trava, bloqueios } = await montar({ comSenha: false });

  assert.deepEqual(await funcoes.definirSenha({ nova: SENHA, dica: 'a flor' }), { temSenha: true, bloqueado: false, dica: 'a flor', esperaAte: null });
  assert.deepEqual(await funcoes.definirSenha({ nova: 'margarida-2027', atual: SENHA, dica: null }), {
    temSenha: true,
    bloqueado: false,
    dica: null,
    esperaAte: null,
  });
  assert.equal(trava.bloqueado(), false);
  assert.equal(bloqueios(), 0);
});

test('trava: trocar a senha com um bloqueio no meio mantém o bloqueio, sem recarregar duas vezes', async () => {
  const { funcoes, trava, segurar, soltar, bloqueios } = await montar();
  await funcoes.desbloquear(SENHA);

  const contaEmCurso = segurar();
  const troca = funcoes.definirSenha({ nova: 'margarida-2027', atual: SENHA });
  await contaEmCurso;
  trava.bloquear();
  soltar();

  assert.equal((await troca).bloqueado, true);
  assert.equal(bloqueios(), 1);
  // A troca valeu: é a senha nova que abre.
  assert.equal((await funcoes.desbloquear(SENHA)).ok, false);
  assert.equal((await funcoes.desbloquear('margarida-2027')).ok, true);
});

test('trava: remover a senha deixa o app aberto, mesmo com um bloqueio pedido durante a remoção', async () => {
  const { funcoes, trava, segurar, soltar } = await montar();
  await funcoes.desbloquear(SENHA);

  await assert.rejects(funcoes.removerSenha(ERRADA), /senha atual não confere/);
  assert.equal((await funcoes.estadoDoAcesso()).temSenha, true);

  const contaEmCurso = segurar();
  const remocao = funcoes.removerSenha(SENHA);
  await contaEmCurso;
  trava.bloquear();
  assert.equal(trava.bloqueado(), true);
  soltar();

  assert.deepEqual(await remocao, { temSenha: false, bloqueado: false, dica: null, esperaAte: null });
  trava.bloquear();
  assert.equal(trava.bloqueado(), false);
});

// --- Argumentos das funções da senha ---------------------------------------------------

test('funções da senha: argumentos de tipo errado são recusados sem contar tentativa nem gravar nada', async () => {
  const { funcoes, trava, repositorio, tentativas } = await montar();
  const invalido = /^Error: Pedido inválido$/;
  const recusado = (chamada: Promise<unknown>) => assert.rejects(chamada, (erro) => invalido.test(String(erro)));

  for (const valor of [undefined, null, 123456, true, {}, [SENHA], { senha: SENHA }, () => SENHA]) {
    await recusado(funcoes.desbloquear(valor));
    await recusado(funcoes.removerSenha(valor));
  }
  assert.equal(tentativas(), null);
  assert.equal(trava.bloqueado(), true);

  await funcoes.desbloquear(SENHA);
  const antes = JSON.stringify(repositorio.lerDocumento('acesso'));
  for (const dados of [
    undefined,
    null,
    SENHA,
    42,
    [],
    {},
    { nova: 123456 },
    { nova: null, atual: SENHA },
    { nova: 'margarida-2027', atual: 7 },
    { nova: 'margarida-2027', atual: null },
    { nova: 'margarida-2027', atual: SENHA, dica: 5 },
    { nova: 'margarida-2027', atual: SENHA, dica: ['a'] },
  ]) {
    await recusado(funcoes.definirSenha(dados));
  }
  assert.equal(JSON.stringify(repositorio.lerDocumento('acesso')), antes);
  assert.equal(tentativas(), null);

  // As recusas de regra continuam chegando com a mensagem para a pessoa.
  await assert.rejects(funcoes.definirSenha({ nova: 'curta', atual: SENHA }), /pelo menos 6 caracteres/);
  await assert.rejects(funcoes.definirSenha({ nova: 'margarida-2027', atual: ERRADA }), /senha atual não confere/);
});

// --- Tabela e atendente do canal --------------------------------------------------------

/** Uma tabela em que cada função só anota que foi chamada, e com quê. */
function tabelaDeTeste() {
  const chamadas: Array<[nome: string, argumentos: unknown[]]> = [];
  const tabela = new Map<string, Chamada>(
    FUNCOES_PERMITIDAS.map((nome) => [
      nome,
      async (...argumentos: unknown[]) => {
        chamadas.push([nome, argumentos]);
        return `resposta de ${nome}`;
      },
    ]),
  );
  return { tabela, chamadas };
}

test('tabela: atende todas as funções permitidas e nenhuma outra, com as de acesso no lugar certo', async () => {
  const { repositorio, funcoes } = await montar();
  const motor = criarMotor({ repositorio, dicionario: DICIONARIO_DE_TESTE, adaptadores: [], abrirExterno: () => true });
  const tabela = montarTabela(motor, funcoes, DE_ATUALIZACAO);

  assert.deepEqual([...tabela.keys()].sort(), [...FUNCOES_PERMITIDAS].sort());
  for (const nome of FUNCOES_PERMITIDAS) assert.equal(typeof tabela.get(nome), 'function', nome);
  // O motor tem funções que a interface não pode chamar; elas não entram na tabela.
  assert.equal(typeof motor.verificarAgenda, 'function');
  for (const nome of ['verificarAgenda', 'executarBusca', 'toString', 'constructor', '__proto__']) {
    assert.equal(tabela.get(nome), undefined, nome);
  }

  // As funções da senha vêm do controle de acesso, as de atualização, do atualizador; as demais, do motor.
  for (const nome of Object.keys(DE_ATUALIZACAO)) assert.equal(tabela.get(nome), (DE_ATUALIZACAO as Record<string, Chamada>)[nome], nome);
  for (const nome of Object.keys(funcoes)) assert.equal(tabela.get(nome), (funcoes as Record<string, Chamada>)[nome], nome);
  assert.deepEqual(await tabela.get('estadoDoAcesso')?.(), { temSenha: true, bloqueado: true, dica: 'a flor', esperaAte: null });
  assert.deepEqual(await tabela.get('listarVagas')?.(), []);
  // Toda função liberada com o app bloqueado é uma das de acesso, que não mostram dados.
  for (const nome of FUNCOES_LIBERADAS_COM_BLOQUEIO) assert.ok(Object.hasOwn(funcoes, nome), nome);
});

test('atendente: recusa origem estranha, nome fora da tabela e argumentos que não são lista', async () => {
  const { tabela, chamadas } = tabelaDeTeste();
  const atender = criarAtendente({ tabela, bloqueado: () => false, encerrado: () => false });

  await assert.rejects(atender(false, 'listarVagas', []), /Origem não autorizada/);
  await assert.rejects(atender(false, 'estadoDoAcesso', []), /Origem não autorizada/);
  for (const nome of ['', 'naoExiste', 'toString', 'constructor', '__proto__', 'LISTARVAGAS', ' listarVagas', 42, null, undefined, {}, ['listarVagas']]) {
    await assert.rejects(atender(true, nome, []), /Chamada não reconhecida/, JSON.stringify(nome));
  }
  for (const argumentos of [undefined, null, 'texto', 7, {}, { 0: 'a', length: 1 }]) {
    await assert.rejects(atender(true, 'listarVagas', argumentos), /Chamada não reconhecida/, JSON.stringify(argumentos));
  }
  assert.deepEqual(chamadas, []);

  assert.equal(await atender(true, 'obterVaga', [12]), 'resposta de obterVaga');
  assert.equal(await atender(true, 'salvarCurriculo', [{ nomeArquivo: 'cv.pdf', texto: 'SQL' }, 'a mais']), 'resposta de salvarCurriculo');
  assert.deepEqual(chamadas, [
    ['obterVaga', [12]],
    ['salvarCurriculo', [{ nomeArquivo: 'cv.pdf', texto: 'SQL' }, 'a mais']],
  ]);
});

test('atendente: com o app bloqueado, só as três funções da tela de bloqueio são chamadas', async () => {
  const { tabela, chamadas } = tabelaDeTeste();
  let bloqueado = true;
  const atender = criarAtendente({ tabela, bloqueado: () => bloqueado, encerrado: () => false });
  const liberadas: readonly string[] = FUNCOES_LIBERADAS_COM_BLOQUEIO;

  for (const nome of FUNCOES_PERMITIDAS) {
    if (liberadas.includes(nome)) assert.equal(await atender(true, nome, []), `resposta de ${nome}`);
    else await assert.rejects(atender(true, nome, []), /^Error: O app está bloqueado$/, nome);
  }
  assert.deepEqual(chamadas.map(([nome]) => nome).sort(), [...liberadas].sort());

  // O estado é consultado a cada chamada: aberto o app, tudo volta a ser atendido.
  bloqueado = false;
  chamadas.length = 0;
  for (const nome of FUNCOES_PERMITIDAS) assert.equal(await atender(true, nome, ['x']), `resposta de ${nome}`);
  assert.deepEqual(chamadas.map(([nome]) => nome), [...FUNCOES_PERMITIDAS]);

  // E bloqueado de novo, volta a recusar.
  bloqueado = true;
  await assert.rejects(atender(true, 'obterCurriculo', []), /O app está bloqueado/);
});

test('atendente: com os dados apagados e o app reiniciando, nada mais é atendido', async () => {
  const { tabela, chamadas } = tabelaDeTeste();
  let encerrado = false;
  const atender = criarAtendente({ tabela, bloqueado: () => false, encerrado: () => encerrado });

  assert.equal(await atender(true, 'estadoDoAcesso', []), 'resposta de estadoDoAcesso');
  encerrado = true;
  for (const nome of FUNCOES_PERMITIDAS) await assert.rejects(atender(true, nome, []), /Chamada não reconhecida/, nome);
  assert.equal(chamadas.length, 1);
});

test('atendente e trava juntos: os dados só saem depois da senha certa, e deixam de sair ao bloquear', async () => {
  const { repositorio, funcoes, trava, apagamentos } = await montar();
  repositorio.gravarDocumento('curriculo', { nomeArquivo: 'cv.pdf', texto: 'SQL e Python', competencias: [], atualizadoEm: '2026-12-22T13:00:00.000Z' });
  const motor = criarMotor({ repositorio, dicionario: DICIONARIO_DE_TESTE, adaptadores: [], abrirExterno: () => true });
  const atender = criarAtendente({ tabela: montarTabela(motor, funcoes, DE_ATUALIZACAO), bloqueado: trava.bloqueado, encerrado: () => false });

  await assert.rejects(atender(true, 'obterCurriculo', []), /O app está bloqueado/);
  await assert.rejects(atender(true, 'definirSenha', [{ nova: 'margarida-2027', atual: SENHA }]), /O app está bloqueado/);
  await assert.rejects(atender(true, 'removerSenha', [SENHA]), /O app está bloqueado/);
  await assert.rejects(atender(true, 'desbloquear', [{ senha: SENHA }]), /Pedido inválido/);
  assert.deepEqual(await atender(true, 'desbloquear', [ERRADA]), { ok: false, esperaAte: null, tentativasRestantes: 4 });
  await assert.rejects(atender(true, 'obterCurriculo', []), /O app está bloqueado/);

  assert.deepEqual(await atender(true, 'desbloquear', [SENHA]), { ok: true, esperaAte: null, tentativasRestantes: 5 });
  assert.equal((await atender(true, 'obterCurriculo', []) as { nomeArquivo: string }).nomeArquivo, 'cv.pdf');

  await atender(true, 'bloquearAgora', []);
  await assert.rejects(atender(true, 'obterCurriculo', []), /O app está bloqueado/);
  // O caminho do "Esqueci minha senha" continua disponível com o app bloqueado.
  await atender(true, 'apagarTudoERecomecar', []);
  assert.equal(apagamentos(), 1);
});

test('atendente: vaga colada, links, atalhos e fontes novas ficam recusados com o app bloqueado', async () => {
  const { repositorio, funcoes, trava } = await montar();
  // Um perfil de antes das fontes novas, para haver o que decidir.
  repositorio.gravarDocumento('perfil', { cargos: ['Vendedor'], plataformas: ['gupy', 'vagas'] });
  const abertos: string[] = [];
  const abrir = (url: string) => abertos.push(url) > 0;
  const naoUsado = async () => {
    throw new Error('Nenhuma busca neste teste');
  };
  const motor = criarMotor({
    repositorio,
    dicionario: DICIONARIO_DE_TESTE,
    adaptadores: (['gupy', 'vagas', 'solides'] as const).map((plataforma) => ({ plataforma, buscar: naoUsado, detalhar: naoUsado })),
    abrirExterno: abrir,
    abrirLinkConfirmado: abrir,
  });
  const atender = criarAtendente({ tabela: montarTabela(motor, funcoes, DE_ATUALIZACAO), bloqueado: trava.bloqueado, encerrado: () => false });
  const pedido = { texto: 'Requisitos: SQL e Excel. '.repeat(5), titulo: 'Analista', url: 'https://exemplo.com.br/vaga' };
  // Já existe uma vaga colada quando o app é bloqueado: nem o link dela pode ser aberto.
  const { id } = await motor.analisarVagaColada({ ...pedido, titulo: 'Anterior', texto: `${pedido.texto} Outra.` });

  const chamadas: Array<[nome: string, argumentos: unknown[]]> = [
    ['analisarVagaColada', [pedido]],
    ['abrirLinkDaVagaColada', [id]],
    ['abrirBuscaNoSite', ['indeed', 'Vendedor']],
    ['decidirFontesNovas', [true]],
  ];
  for (const [nome, argumentos] of chamadas) await assert.rejects(atender(true, nome, argumentos), /^Error: O app está bloqueado$/, nome);
  assert.deepEqual(abertos, []);
  assert.equal((await motor.listarVagas()).length, 1);
  assert.deepEqual((await motor.obterPerfil()).plataformas, ['gupy', 'vagas']);

  await atender(true, 'desbloquear', [SENHA]);
  const respostas = [];
  for (const [nome, argumentos] of chamadas) respostas.push(await atender(true, nome, argumentos));
  assert.deepEqual(respostas[0], { id: id + 1, nova: true, outroTexto: false });
  assert.deepEqual(respostas.slice(1, 3), [true, true]);
  assert.deepEqual((respostas[3] as { plataformas: string[] }).plataformas, ['gupy', 'vagas', 'solides']);
  assert.deepEqual(abertos, ['https://exemplo.com.br/vaga', 'https://br.indeed.com/jobs?q=Vendedor']);
  // O atalho antigo, só do LinkedIn, deixou de existir.
  await assert.rejects(atender(true, 'abrirBuscaNoLinkedin', ['Vendedor']), /Chamada não reconhecida/);
});

// --- Notificações -----------------------------------------------------------------------

function alerta(id: number, score: number, titulo: string, empresa: string): Alerta {
  return {
    id,
    criadoEm: '2026-12-22T13:00:00.000Z',
    lido: false,
    score,
    vaga: {
      id,
      titulo,
      empresa,
      local: 'São Paulo / SP',
      modalidade: null,
      nivel: null,
      publicadaEm: '2026-12-20',
      prazo: null,
      salario: null,
      resumo: null,
      status: 'nova',
      origens: [],
      match: null,
      vistaPrimeiroEm: '2026-12-22T13:00:00.000Z',
    },
  };
}

test('notificação: com o app aberto, diz a vaga e a empresa; sem alertas, não há aviso', () => {
  const um = [alerta(1, 92, 'Analista de Dados Pleno', 'Padaria Exemplo')];
  const varios = [...um, alerta(2, 85, 'Cientista de Dados', 'Varejo Brasil'), alerta(3, 80, 'Analista de BI', 'Outra')];

  assert.equal(textoDoAvisoDeVagas([], false), null);
  assert.equal(textoDoAvisoDeVagas([], true), null);
  assert.deepEqual(textoDoAvisoDeVagas(um, false), {
    title: 'Nova vaga com 92% de match',
    body: 'Analista de Dados Pleno\nPadaria Exemplo',
  });
  assert.deepEqual(textoDoAvisoDeVagas(varios, false), {
    title: '3 novas vagas compatíveis',
    body: 'A melhor: Analista de Dados Pleno (92%). Clique para ver todas.',
  });
});

test('notificação: com o app bloqueado, o texto é genérico e não traz nada das vagas', () => {
  const um = [alerta(1, 92, 'Analista de Dados Pleno', 'Padaria Exemplo')];
  const varios = [...um, alerta(2, 85, 'Cientista de Dados', 'Varejo Brasil')];
  const generico = { title: 'Há novas vagas compatíveis', body: 'Abra o JobHunter para ver.' };

  for (const alertas of [um, varios]) {
    const texto = textoDoAvisoDeVagas(alertas, true);
    assert.deepEqual(texto, generico);
    const tudo = JSON.stringify(texto);
    for (const dado of ['Analista', 'Cientista', 'Padaria', 'Varejo', '92', '85']) assert.ok(!tudo.includes(dado), dado);
  }
});

test('avisos emitidos: ao bloquear saem os que mostram vagas; ao apagar os dados saem todos', () => {
  const fechadas: string[] = [];
  const aviso = (nome: string) => ({ close: () => void fechadas.push(nome) });
  const registro = criarRegistroDeNotificacoes();

  registro.guardar(aviso('com dados 1'), true);
  registro.guardar(aviso('genérico'), false);
  registro.guardar(aviso('com dados 2'), true);
  const naoApareceu = aviso('falhou ao aparecer');
  registro.guardar(naoApareceu, true);
  registro.esquecer(naoApareceu);
  assert.equal(registro.quantas(), 3);

  registro.recolherAsQueMostramDados();
  assert.deepEqual(fechadas, ['com dados 1', 'com dados 2']);
  assert.equal(registro.quantas(), 1);
  // Bloquear de novo não fecha nada duas vezes.
  registro.recolherAsQueMostramDados();
  assert.deepEqual(fechadas, ['com dados 1', 'com dados 2']);

  registro.guardar(aviso('com dados 3'), true);
  registro.recolherTodas();
  assert.deepEqual(fechadas, ['com dados 1', 'com dados 2', 'genérico', 'com dados 3']);
  assert.equal(registro.quantas(), 0);
});

test('avisos emitidos: passando do limite o mais antigo é recolhido, e um aviso que falha ao fechar não trava os outros', () => {
  const fechadas: string[] = [];
  const registro = criarRegistroDeNotificacoes(3);
  for (const nome of ['a', 'b', 'c', 'd', 'e']) registro.guardar({ close: () => void fechadas.push(nome) }, true);
  assert.deepEqual(fechadas, ['a', 'b']);
  assert.equal(registro.quantas(), 3);

  registro.guardar(
    {
      close: () => {
        throw new Error('o sistema já não conhece este aviso');
      },
    },
    true,
  );
  assert.deepEqual(fechadas, ['a', 'b', 'c']);
  registro.recolherTodas();
  assert.deepEqual(fechadas, ['a', 'b', 'c', 'd', 'e']);
  assert.equal(registro.quantas(), 0);
});
