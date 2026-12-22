// Testes da senha local do app: regras, contagem de tentativas com relógio simulado e a lista
// de funções que continuam atendendo com o app bloqueado.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  calcularHashDaSenha,
  chamadaPermitida,
  criarAcesso,
  ErroDeAcesso,
  FUNCOES_LIBERADAS_COM_BLOQUEIO,
  pausaDepoisDe,
  TETO_DA_PAUSA_MS,
} from '../core/acesso.ts';
import type { FuncaoDeHash } from '../core/acesso.ts';
import { abrirBanco } from '../core/database/banco.ts';
import { criarRepositorio } from '../core/database/repositorio.ts';
import { dicaEntregaASenha } from '../core/dicaDaSenha.ts';
import { FUNCOES_PERMITIDAS } from '../electron/api.ts';

const SEGUNDO = 1000;
const MINUTO = 60 * SEGUNDO;

const SENHA = 'girassol-2026';
const ERRADA = 'girassol-2027';

/**
 * Conta rápida no lugar do scrypt, para os testes de contagem não levarem segundos. Depende da
 * senha, do sal e do tamanho pedido, como a de verdade.
 */
const hashRapido: FuncaoDeHash = async (senha, sal, _parametros, bytes) =>
  createHash('sha256').update(sal).update(senha).digest().subarray(0, bytes);

interface DocumentoDaSenha {
  sal: string;
  hash: string;
  n: number;
  r: number;
  p: number;
  dica: string | null;
  criadaEm: string;
}

interface DocumentoDasTentativas {
  erros: number;
  bloqueadoAte: string | null;
}

function montar({ comScrypt = false, inicio = new Date(2026, 11, 22, 10, 0) } = {}) {
  // `agora` é a data do computador. `desvio` é o quanto ela foi mexida: o relógio firme, que só
  // anda para a frente, é a data menos o desvio, e por isso não sente a mexida.
  const relogio = { agora: inicio, desvio: 0 };
  const banco = abrirBanco(':memory:');
  const repositorio = criarRepositorio(banco);
  const contas = { feitas: 0 };
  const calcularHash: FuncaoDeHash = (...argumentos) => {
    contas.feitas += 1;
    return (comScrypt ? calcularHashDaSenha : hashRapido)(...argumentos);
  };
  /** Um "início do app": outro controle de acesso sobre os mesmos dados, sem a memória do anterior. */
  const iniciar = () =>
    criarAcesso({
      documentos: repositorio,
      agora: () => relogio.agora,
      relogioFirme: () => relogio.agora.getTime() - relogio.desvio,
      calcularHash,
    });
  /** O tempo passa de verdade: a data e o relógio firme andam juntos. */
  const avancar = (ms: number) => {
    relogio.agora = new Date(relogio.agora.getTime() + ms);
  };
  /** Alguém muda a data do computador: só ela anda (para a frente ou para trás). */
  const mexerNaData = (ms: number) => {
    relogio.agora = new Date(relogio.agora.getTime() + ms);
    relogio.desvio += ms;
  };
  const daqui = (ms: number) => new Date(relogio.agora.getTime() + ms).toISOString();
  const tentativas = () => repositorio.lerDocumento<DocumentoDasTentativas>('acessoTentativas');
  /** Tudo o que está gravado na tabela de documentos, como texto. */
  const gravado = () => JSON.stringify(banco.prepare('SELECT chave, valor FROM documentos').all());
  return { acesso: iniciar(), iniciar, repositorio, relogio, contas, avancar, mexerNaData, daqui, tentativas, gravado };
}

/** Erra a senha `vezes` seguidas, esperando o fim de cada pausa antes da tentativa seguinte. */
async function errar(cenario: ReturnType<typeof montar>, vezes: number) {
  let ultimo = await cenario.acesso.verificar(ERRADA);
  for (let feitas = 1; feitas < vezes; feitas++) {
    if (ultimo.esperaAte) cenario.relogio.agora = new Date(ultimo.esperaAte);
    ultimo = await cenario.acesso.verificar(ERRADA);
  }
  return ultimo;
}

const recusa = (trecho: RegExp) => (erro: unknown) => {
  assert.ok(erro instanceof ErroDeAcesso, `esperava um ErroDeAcesso, veio ${String(erro)}`);
  assert.match(erro.message, trecho);
  return true;
};

// --- Criar e conferir ----------------------------------------------------------

test('senha: sem senha o app não pede nada', async () => {
  const { acesso, contas } = montar();
  assert.deepEqual(acesso.estado(), { temSenha: false, dica: null, esperaAte: null });
  assert.deepEqual(await acesso.verificar('qualquer coisa'), { ok: true, esperaAte: null, tentativasRestantes: 5 });
  assert.deepEqual(await acesso.removerSenha('qualquer coisa'), { temSenha: false, dica: null, esperaAte: null });
  assert.equal(contas.feitas, 0);
});

test('senha: criar, conferir a certa e recusar a errada (com o scrypt de verdade)', async () => {
  const { acesso } = montar({ comScrypt: true });
  assert.deepEqual(await acesso.definirSenha({ nova: SENHA, dica: 'a flor do quintal' }), {
    temSenha: true,
    dica: 'a flor do quintal',
    esperaAte: null,
  });
  assert.deepEqual(acesso.estado(), { temSenha: true, dica: 'a flor do quintal', esperaAte: null });

  assert.deepEqual(await acesso.verificar(ERRADA), { ok: false, esperaAte: null, tentativasRestantes: 4 });
  assert.deepEqual(await acesso.verificar(SENHA.toUpperCase()), { ok: false, esperaAte: null, tentativasRestantes: 3 });
  assert.deepEqual(await acesso.verificar(''), { ok: false, esperaAte: null, tentativasRestantes: 2 });
  assert.deepEqual(await acesso.verificar(SENHA), { ok: true, esperaAte: null, tentativasRestantes: 5 });
});

test('senha: o documento gravado traz sal, hash e parâmetros, e nunca a senha', async () => {
  const cenario = montar({ comScrypt: true });
  await cenario.acesso.definirSenha({ nova: SENHA, dica: 'a flor do quintal' });

  const documento = cenario.repositorio.lerDocumento<DocumentoDaSenha>('acesso');
  assert.ok(documento);
  assert.deepEqual(Object.keys(documento).sort(), ['criadaEm', 'dica', 'hash', 'n', 'p', 'r', 'sal']);
  assert.deepEqual({ n: documento.n, r: documento.r, p: documento.p }, { n: 32768, r: 8, p: 1 });
  assert.equal(Buffer.from(documento.sal, 'base64').length, 16);
  assert.equal(Buffer.from(documento.hash, 'base64').length, 32);
  assert.equal(documento.dica, 'a flor do quintal');
  assert.equal(documento.criadaEm, cenario.relogio.agora.toISOString());

  // O hash guardado é o scrypt da senha com o sal e os parâmetros gravados ao lado.
  const refeito = await calcularHashDaSenha(SENHA, Buffer.from(documento.sal, 'base64'), documento, 32);
  assert.equal(refeito.toString('base64'), documento.hash);

  // Nem a senha criada nem as tentativas erradas aparecem em nenhum documento, em forma nenhuma.
  await cenario.acesso.verificar(ERRADA);
  const tudo = cenario.gravado();
  for (const texto of [SENHA, ERRADA]) {
    assert.ok(!tudo.includes(texto), 'a senha aparece em texto puro');
    assert.ok(!tudo.includes(Buffer.from(texto).toString('base64')), 'a senha aparece em base64');
    assert.ok(!tudo.includes(Buffer.from(texto).toString('hex')), 'a senha aparece em hexadecimal');
  }

  // A mesma senha criada de novo ganha outro sal e, com ele, outro hash.
  await cenario.acesso.definirSenha({ nova: SENHA, atual: SENHA });
  const segundo = cenario.repositorio.lerDocumento<DocumentoDaSenha>('acesso');
  assert.notEqual(segundo?.sal, documento.sal);
  assert.notEqual(segundo?.hash, documento.hash);
});

test('senha: letras com acento valem igual, venham inteiras ou em pedaços', async () => {
  const inteira = 'coração-ação'.normalize('NFC');
  const emPedacos = inteira.normalize('NFD');
  assert.notEqual(inteira, emPedacos);

  const { acesso, iniciar } = montar();
  await acesso.definirSenha({ nova: emPedacos });
  assert.equal((await acesso.verificar(inteira)).ok, true);
  assert.equal((await iniciar().verificar(emPedacos)).ok, true);
});

test('senha: um registro que o app não gravaria não confere com senha nenhuma', async () => {
  const cenario = montar({ comScrypt: true });
  await cenario.acesso.definirSenha({ nova: SENHA });
  const original = cenario.repositorio.lerDocumento<DocumentoDaSenha>('acesso');
  assert.ok(original);

  for (const alterado of [{ ...original, n: 3 }, { ...original, n: 2 ** 30 }, { ...original, r: 0 }, { ...original, hash: '' }, { ...original, sal: 7 }]) {
    cenario.repositorio.gravarDocumento('acesso', alterado);
    cenario.repositorio.apagarDocumento('acessoTentativas');
    assert.equal(cenario.acesso.estado().temSenha, true);
    assert.deepEqual(await cenario.acesso.verificar(SENHA), { ok: false, esperaAte: null, tentativasRestantes: 4 });
  }
});

test('senha: números de custo altos demais no registro são recusados sem fazer a conta', async () => {
  const cenario = montar();
  const { acesso, contas, repositorio } = cenario;
  await acesso.definirSenha({ nova: SENHA });
  const original = repositorio.lerDocumento<DocumentoDaSenha>('acesso');
  assert.ok(original);
  const contasAntes = contas.feitas;

  // Com o primeiro destes, a conta de verdade levaria um minuto e meio e pediria vários GB.
  const altosDemais = [
    { n: 2 ** 20, r: 32, p: 16 },
    { n: 2 ** 20, r: 8, p: 1 },
    { n: 2 ** 18, r: 8, p: 1 },
    { n: 32768, r: 17, p: 1 },
    { n: 32768, r: 32, p: 1 },
    { n: 32768, r: 8, p: 5 },
    { n: 32768, r: 8, p: 16 },
    { n: 32768, r: 8, p: 1.5 },
    { n: 40000, r: 8, p: 1 },
  ];
  for (const parametros of altosDemais) {
    repositorio.gravarDocumento('acesso', { ...original, ...parametros });
    repositorio.apagarDocumento('acessoTentativas');
    assert.deepEqual(await acesso.verificar(SENHA), { ok: false, esperaAte: null, tentativasRestantes: 4 }, JSON.stringify(parametros));
  }
  assert.equal(contas.feitas, contasAntes, 'a conta foi feita com números fora da faixa');

  // O que o app grava hoje e o teto da faixa (folga para uma versão futura) são aceitos.
  for (const parametros of [{ n: 32768, r: 8, p: 1 }, { n: 2 ** 17, r: 16, p: 4 }]) {
    repositorio.gravarDocumento('acesso', { ...original, ...parametros });
    repositorio.apagarDocumento('acessoTentativas');
    assert.equal((await acesso.verificar(SENHA)).ok, true, JSON.stringify(parametros));
  }
  assert.equal(contas.feitas, contasAntes + 2);
});

// --- Regras ---------------------------------------------------------------------

test('regras: a senha tem de 6 a 128 caracteres', async () => {
  const { acesso, repositorio } = montar();

  await assert.rejects(acesso.definirSenha({ nova: '' }), recusa(/Digite a nova senha/));
  await assert.rejects(acesso.definirSenha({ nova: 'abc12' }), recusa(/pelo menos 6 caracteres/));
  await assert.rejects(acesso.definirSenha({ nova: 'a'.repeat(129) }), recusa(/no máximo 128 caracteres/));
  await assert.rejects(acesso.definirSenha({ nova: 'a'.repeat(100_000) }), recusa(/no máximo 128 caracteres/));
  await assert.rejects(acesso.definirSenha({ nova: 123456 as unknown as string }), recusa(/Digite a nova senha/));
  // Cinco letras com acento continuam sendo cinco, mesmo quando chegam com o acento separado.
  await assert.rejects(acesso.definirSenha({ nova: 'áéíóú'.normalize('NFD') }), recusa(/pelo menos 6 caracteres/));
  assert.equal(repositorio.lerDocumento('acesso'), null);
  assert.equal(acesso.estado().temSenha, false);

  assert.equal((await acesso.definirSenha({ nova: 'abc123' })).temSenha, true);
  assert.equal((await acesso.definirSenha({ nova: 'a'.repeat(128), atual: 'abc123' })).temSenha, true);
  assert.equal((await acesso.verificar('a'.repeat(128))).ok, true);
  // Seis letras com acento separado: seis caracteres para quem vê, doze para o computador.
  assert.equal((await acesso.definirSenha({ nova: 'áéíóúã'.normalize('NFD'), atual: 'a'.repeat(128) })).temSenha, true);
});

test('regras: uma senha maior que o limite está errada sem precisar da conta', async () => {
  const { acesso, contas } = montar();
  await acesso.definirSenha({ nova: SENHA });
  const antes = contas.feitas;

  assert.deepEqual(await acesso.verificar('a'.repeat(129)), { ok: false, esperaAte: null, tentativasRestantes: 4 });
  assert.deepEqual(await acesso.verificar('a'.repeat(1_000_000)), { ok: false, esperaAte: null, tentativasRestantes: 3 });
  assert.equal(contas.feitas, antes);
});

test('regras: a dica é opcional, tem até 80 caracteres e não pode conter a senha', async () => {
  const { acesso, repositorio } = montar();

  await assert.rejects(acesso.definirSenha({ nova: SENHA, dica: 'x'.repeat(81) }), recusa(/dica pode ter no máximo 80/));
  await assert.rejects(acesso.definirSenha({ nova: SENHA, dica: `é ${SENHA}!` }), recusa(/dica não pode conter a senha/));
  await assert.rejects(acesso.definirSenha({ nova: SENHA, dica: `É ${SENHA.toUpperCase()}!` }), recusa(/dica não pode conter a senha/));
  await assert.rejects(acesso.definirSenha({ nova: ` ${SENHA} `, dica: SENHA }), recusa(/dica não pode conter a senha/));
  await assert.rejects(acesso.definirSenha({ nova: SENHA, dica: 42 as unknown as string }), recusa(/dica precisa ser um texto/));
  assert.equal(repositorio.lerDocumento('acesso'), null);

  assert.equal((await acesso.definirSenha({ nova: SENHA })).dica, null);
  assert.equal((await acesso.definirSenha({ nova: SENHA, atual: SENHA, dica: null })).dica, null);
  assert.equal((await acesso.definirSenha({ nova: SENHA, atual: SENHA, dica: '   ' })).dica, null);
  assert.equal((await acesso.definirSenha({ nova: SENHA, atual: SENHA, dica: '  a flor  ' })).dica, 'a flor');
  assert.equal((await acesso.definirSenha({ nova: SENHA, atual: SENHA, dica: 'x'.repeat(80) })).dica, 'x'.repeat(80));
  // Uma parte da senha pode aparecer; a senha inteira, não.
  assert.equal((await acesso.definirSenha({ nova: SENHA, atual: SENHA, dica: 'girassol e o ano' })).dica, 'girassol e o ano');
});

test('regras: a dica também não pode conter a senha com outros acentos, espaços ou pontuação', async () => {
  const { acesso, repositorio } = montar();

  const entregam: Array<[senha: string, dica: string]> = [
    ['coração1', 'coracao1'],
    ['coracao1', 'meu Coração 1'],
    ['abc 123', 'abc123'],
    ['abc123', 'a.b.c-1 2 3'],
    [SENHA, 'girassol 2026'],
    [SENHA, 'Girassol, 2026!'],
    ['Sabiá*Verde5', 'sabia verde 5'],
    // Letras de largura dupla e acento separado da letra também não escondem nada.
    ['abc123', 'ａｂｃ１２３'],
    ['coração1', 'coração1'.normalize('NFD')],
  ];
  for (const [senha, dica] of entregam) {
    assert.equal(dicaEntregaASenha(dica, senha), true, `${dica} / ${senha}`);
    await assert.rejects(acesso.definirSenha({ nova: senha, dica }), recusa(/dica não pode conter a senha/), `${dica} / ${senha}`);
  }
  assert.equal(repositorio.lerDocumento('acesso'), null);

  const naoEntregam: Array<[senha: string, dica: string]> = [
    [SENHA, 'a flor do quintal e o ano'],
    [SENHA, 'girassol e o ano'],
    [SENHA, '2026 girassol'],
    // Senha quase só de símbolos: sem eles sobraria "1", e qualquer dica com um "1" seria barrada.
    ['1!!!!!', 'meu 1º cachorro'],
    ['ab!!!!', 'abacaxi'],
    ['!!!!!!', 'seis vezes a mesma tecla'],
  ];
  for (const [senha, dica] of naoEntregam) assert.equal(dicaEntregaASenha(dica, senha), false, `${dica} / ${senha}`);
  // A senha escrita igual continua barrada mesmo quando é feita só de símbolos.
  assert.equal(dicaEntregaASenha('é !!!!!! mesmo', '!!!!!!'), true);
  assert.equal(dicaEntregaASenha('1!!!!!', '1!!!!!'), true);

  assert.equal((await acesso.definirSenha({ nova: '1!!!!!', dica: 'meu 1º cachorro' })).dica, 'meu 1º cachorro');
});

// --- Tentativas e pausas ---------------------------------------------------------

test('pausas: nenhuma até a quarta senha errada; 30 s na quinta, dobrando até o teto de 15 min', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(pausaDepoisDe), [0, 0, 0, 0, 0]);
  assert.deepEqual(
    [5, 6, 7, 8, 9, 10, 11, 12].map(pausaDepoisDe),
    [30 * SEGUNDO, MINUTO, 2 * MINUTO, 4 * MINUTO, 8 * MINUTO, 15 * MINUTO, 15 * MINUTO, 15 * MINUTO],
  );
  // Um contador absurdo (arquivo alterado por fora) continua no teto, sem estourar a conta.
  assert.equal(pausaDepoisDe(5000), TETO_DA_PAUSA_MS);
  assert.equal(TETO_DA_PAUSA_MS, 15 * MINUTO);
});

test('tentativas: as quatro primeiras erradas são livres e a quinta abre a pausa de 30 s', async () => {
  const cenario = montar();
  const { acesso } = cenario;
  await acesso.definirSenha({ nova: SENHA });

  for (const restantes of [4, 3, 2, 1]) {
    assert.deepEqual(await acesso.verificar(ERRADA), { ok: false, esperaAte: null, tentativasRestantes: restantes });
    assert.equal(acesso.estado().esperaAte, null);
  }
  const fim = cenario.daqui(30 * SEGUNDO);
  assert.deepEqual(await acesso.verificar(ERRADA), { ok: false, esperaAte: fim, tentativasRestantes: 0 });
  assert.equal(acesso.estado().esperaAte, fim);
  assert.deepEqual(cenario.tentativas(), { erros: 5, bloqueadoAte: fim });
});

test('tentativas: durante a pausa nem a senha certa é conferida, e a tentativa não conta', async () => {
  const cenario = montar();
  const { acesso, contas } = cenario;
  await acesso.definirSenha({ nova: SENHA });
  const { esperaAte } = await errar(cenario, 5);
  assert.ok(esperaAte);
  const contasAntes = contas.feitas;

  cenario.avancar(29 * SEGUNDO);
  assert.deepEqual(await acesso.verificar(SENHA), { ok: false, esperaAte, tentativasRestantes: 0 });
  assert.deepEqual(await acesso.verificar(ERRADA), { ok: false, esperaAte, tentativasRestantes: 0 });
  assert.equal(contas.feitas, contasAntes, 'a conta foi feita durante a pausa');
  assert.deepEqual(cenario.tentativas(), { erros: 5, bloqueadoAte: esperaAte });

  // No instante em que a pausa acaba, a senha certa entra.
  cenario.avancar(1 * SEGUNDO);
  assert.equal(acesso.estado().esperaAte, null);
  assert.deepEqual(await acesso.verificar(SENHA), { ok: true, esperaAte: null, tentativasRestantes: 5 });
  assert.equal(contas.feitas, contasAntes + 1);
});

test('tentativas: a pausa dobra a cada novo erro e para em 15 minutos', async () => {
  const cenario = montar();
  await cenario.acesso.definirSenha({ nova: SENHA });
  await errar(cenario, 4);

  const esperadas = [30 * SEGUNDO, MINUTO, 2 * MINUTO, 4 * MINUTO, 8 * MINUTO, 15 * MINUTO, 15 * MINUTO, 15 * MINUTO];
  for (const [indice, pausa] of esperadas.entries()) {
    const fim = cenario.daqui(pausa);
    assert.deepEqual(await cenario.acesso.verificar(ERRADA), { ok: false, esperaAte: fim, tentativasRestantes: 0 });
    assert.deepEqual(cenario.tentativas(), { erros: 5 + indice, bloqueadoAte: fim });
    // Um instante antes do fim ainda é pausa.
    cenario.avancar(pausa - 1);
    assert.equal(cenario.acesso.estado().esperaAte, fim);
    cenario.avancar(1);
    assert.equal(cenario.acesso.estado().esperaAte, null);
  }
});

test('tentativas: o contador fica gravado e vale depois de reiniciar o app', async () => {
  const cenario = montar();
  await cenario.acesso.definirSenha({ nova: SENHA });
  await errar(cenario, 3);

  // Reiniciar o app não devolve as tentativas livres.
  const depois = cenario.iniciar();
  assert.deepEqual(await depois.verificar(ERRADA), { ok: false, esperaAte: null, tentativasRestantes: 1 });
  const fim = cenario.daqui(30 * SEGUNDO);
  assert.deepEqual(await depois.verificar(ERRADA), { ok: false, esperaAte: fim, tentativasRestantes: 0 });

  // Nem encurta a pausa em curso.
  cenario.avancar(10 * SEGUNDO);
  const maisUmaVez = cenario.iniciar();
  assert.equal(maisUmaVez.estado().esperaAte, fim);
  assert.deepEqual(await maisUmaVez.verificar(SENHA), { ok: false, esperaAte: fim, tentativasRestantes: 0 });

  // Passada a pausa, o erro seguinte continua a escada: 1 minuto.
  cenario.avancar(20 * SEGUNDO);
  assert.deepEqual(await cenario.iniciar().verificar(ERRADA), {
    ok: false,
    esperaAte: cenario.daqui(MINUTO),
    tentativasRestantes: 0,
  });
});

test('tentativas: a senha certa zera o contador', async () => {
  const cenario = montar();
  const { acesso } = cenario;
  await acesso.definirSenha({ nova: SENHA });

  await errar(cenario, 4);
  assert.deepEqual(cenario.tentativas(), { erros: 4, bloqueadoAte: null });
  assert.deepEqual(await acesso.verificar(SENHA), { ok: true, esperaAte: null, tentativasRestantes: 5 });
  assert.equal(cenario.tentativas(), null);

  // Depois de acertar, as quatro tentativas livres estão de volta, inclusive depois de uma pausa.
  assert.deepEqual(await errar(cenario, 4), { ok: false, esperaAte: null, tentativasRestantes: 1 });
  const pausa = await acesso.verificar(ERRADA);
  assert.equal(pausa.esperaAte, cenario.daqui(30 * SEGUNDO));
  cenario.avancar(30 * SEGUNDO);
  assert.equal((await acesso.verificar(SENHA)).ok, true);
  assert.deepEqual(await acesso.verificar(ERRADA), { ok: false, esperaAte: null, tentativasRestantes: 4 });
});

test('tempo que passa: a pausa acaba, mas o contador continua de onde estava', async () => {
  const cenario = montar();
  await cenario.acesso.definirSenha({ nova: SENHA });
  await errar(cenario, 5);

  cenario.avancar(24 * 60 * MINUTO);
  assert.equal(cenario.acesso.estado().esperaAte, null);
  assert.deepEqual(await cenario.acesso.verificar(ERRADA), {
    ok: false,
    esperaAte: cenario.daqui(MINUTO),
    tentativasRestantes: 0,
  });
});

test('data adiantada: com o app aberto, a pausa continua pelo tempo que falta de verdade', async () => {
  const cenario = montar();
  const { acesso, contas } = cenario;
  await acesso.definirSenha({ nova: SENHA });
  await errar(cenario, 5);
  const contasAntes = contas.feitas;

  // Dez segundos de pausa já passaram quando a data do computador é adiantada em um dia.
  cenario.avancar(10 * SEGUNDO);
  cenario.mexerNaData(24 * 60 * MINUTO);
  const fim = cenario.daqui(20 * SEGUNDO);
  assert.equal(acesso.estado().esperaAte, fim);
  assert.deepEqual(await acesso.verificar(SENHA), { ok: false, esperaAte: fim, tentativasRestantes: 0 });
  assert.equal(contas.feitas, contasAntes, 'a conta foi feita durante a pausa');
  // O fim da pausa é regravado na data nova, e o contador não muda.
  assert.deepEqual(cenario.tentativas(), { erros: 5, bloqueadoAte: fim });

  // Passados os 20 segundos que faltavam, a senha certa entra.
  cenario.avancar(19 * SEGUNDO);
  assert.equal(acesso.estado().esperaAte, fim);
  cenario.avancar(1 * SEGUNDO);
  assert.equal(acesso.estado().esperaAte, null);
  assert.equal((await acesso.verificar(SENHA)).ok, true);
});

test('data adiantada: adiantar a cada pausa não rende palpites enquanto o app está aberto', async () => {
  const cenario = montar();
  const { acesso, contas } = cenario;
  await acesso.definirSenha({ nova: SENHA });
  await errar(cenario, 5);
  const contasAntes = contas.feitas;

  // Quinze minutos para a frente antes de cada palpite, 200 vezes: nenhum chega a ser conferido.
  for (let palpite = 0; palpite < 200; palpite++) {
    cenario.mexerNaData(15 * MINUTO);
    const resultado = await acesso.verificar(palpite === 199 ? SENHA : ERRADA);
    assert.deepEqual(resultado, { ok: false, esperaAte: cenario.daqui(30 * SEGUNDO), tentativasRestantes: 0 });
  }
  assert.equal(contas.feitas, contasAntes);
  assert.equal(cenario.tentativas()?.erros, 5);
});

test('data adiantada: a pausa vista ao abrir o app também não é encurtada depois', async () => {
  const cenario = montar();
  await cenario.acesso.definirSenha({ nova: SENHA });
  await errar(cenario, 6);

  // O app é reiniciado no meio da pausa de 1 minuto e a encontra pela data gravada.
  cenario.avancar(15 * SEGUNDO);
  const depois = cenario.iniciar();
  const fim = cenario.daqui(45 * SEGUNDO);
  assert.equal(depois.estado().esperaAte, fim);

  cenario.mexerNaData(60 * MINUTO);
  assert.equal(depois.estado().esperaAte, cenario.daqui(45 * SEGUNDO));
  cenario.avancar(45 * SEGUNDO);
  assert.equal(depois.estado().esperaAte, null);
});

test('data adiantada com o app fechado: a pausa acaba, mas o contador continua (limite conhecido)', async () => {
  const cenario = montar();
  await cenario.acesso.definirSenha({ nova: SENHA });
  await errar(cenario, 5);

  // Quem fecha o app, adianta a data e abre de novo escapa da pausa: o relógio firme só existe
  // enquanto o app está aberto. O contador gravado continua, e o erro seguinte custa mais.
  cenario.mexerNaData(24 * 60 * MINUTO);
  const depois = cenario.iniciar();
  assert.equal(depois.estado().esperaAte, null);
  assert.deepEqual(await depois.verificar(ERRADA), { ok: false, esperaAte: cenario.daqui(MINUTO), tentativasRestantes: 0 });
});

test('data atrasada: a pausa que passa do teto é encurtada para 15 minutos a partir de agora', async () => {
  const cenario = montar();
  const { acesso, contas } = cenario;
  await acesso.definirSenha({ nova: SENHA });
  await errar(cenario, 5);

  // A data volta dois dias: a pausa de 30 s terminaria daqui a dois dias.
  cenario.mexerNaData(-2 * 24 * 60 * MINUTO);
  const fim = cenario.daqui(15 * MINUTO);
  assert.equal(acesso.estado().esperaAte, fim);
  assert.deepEqual(cenario.tentativas(), { erros: 5, bloqueadoAte: fim });

  // O novo fim fica gravado: a espera anda, em vez de recomeçar a cada consulta.
  cenario.avancar(5 * MINUTO);
  assert.equal(acesso.estado().esperaAte, fim);
  const contasAntes = contas.feitas;
  assert.deepEqual(await acesso.verificar(SENHA), { ok: false, esperaAte: fim, tentativasRestantes: 0 });
  assert.equal(contas.feitas, contasAntes);

  cenario.avancar(10 * MINUTO);
  assert.equal(acesso.estado().esperaAte, null);
  assert.equal((await acesso.verificar(SENHA)).ok, true);
});

test('data mexida: um fim de pausa absurdo gravado no arquivo também cai para o teto', async () => {
  const cenario = montar();
  await cenario.acesso.definirSenha({ nova: SENHA });
  cenario.repositorio.gravarDocumento('acessoTentativas', { erros: 7, bloqueadoAte: '2099-01-01T00:00:00.000Z' });

  const fim = cenario.daqui(15 * MINUTO);
  assert.deepEqual(await cenario.acesso.verificar(SENHA), { ok: false, esperaAte: fim, tentativasRestantes: 0 });
  assert.deepEqual(cenario.tentativas(), { erros: 7, bloqueadoAte: fim });

  // Um contador que não é número conta como zero, e uma data ilegível como ausência de pausa.
  cenario.repositorio.gravarDocumento('acessoTentativas', { erros: 'muitos', bloqueadoAte: 'amanhã' });
  assert.equal(cenario.acesso.estado().esperaAte, null);
  assert.deepEqual(await cenario.acesso.verificar(ERRADA), { ok: false, esperaAte: null, tentativasRestantes: 4 });
});

// --- Trocar e remover ---------------------------------------------------------------

test('trocar a senha exige a senha atual', async () => {
  const cenario = montar();
  const { acesso } = cenario;
  await acesso.definirSenha({ nova: SENHA, dica: 'a primeira' });
  const nova = 'margarida-2027';

  await assert.rejects(acesso.definirSenha({ nova }), recusa(/Digite a senha atual/));
  await assert.rejects(acesso.definirSenha({ nova, atual: '' }), recusa(/Digite a senha atual/));
  // Pedir sem dizer a atual não gasta tentativa; dizer a errada, sim.
  assert.equal(cenario.tentativas(), null);
  await assert.rejects(acesso.definirSenha({ nova, atual: ERRADA }), recusa(/senha atual não confere.*4 tentativas/));
  assert.deepEqual(cenario.tentativas(), { erros: 1, bloqueadoAte: null });
  assert.equal((await acesso.verificar(nova)).ok, false);
  assert.equal(acesso.estado().dica, 'a primeira');

  // Uma senha nova fora das regras é recusada antes de a atual ser conferida: não gasta tentativa.
  await assert.rejects(acesso.definirSenha({ nova: 'curta', atual: ERRADA }), recusa(/pelo menos 6 caracteres/));
  assert.deepEqual(cenario.tentativas(), { erros: 2, bloqueadoAte: null });

  assert.deepEqual(await acesso.definirSenha({ nova, atual: SENHA, dica: 'a segunda' }), {
    temSenha: true,
    dica: 'a segunda',
    esperaAte: null,
  });
  // A troca zera o contador; a senha antiga deixa de valer e a nova passa a valer.
  assert.equal(cenario.tentativas(), null);
  assert.deepEqual(await acesso.verificar(SENHA), { ok: false, esperaAte: null, tentativasRestantes: 4 });
  assert.equal((await acesso.verificar(nova)).ok, true);
});

test('remover a senha exige a senha atual', async () => {
  const cenario = montar();
  const { acesso } = cenario;
  await acesso.definirSenha({ nova: SENHA, dica: 'a flor' });

  await assert.rejects(acesso.removerSenha(''), recusa(/Digite a senha atual/));
  await assert.rejects(acesso.removerSenha(ERRADA), recusa(/senha atual não confere.*4 tentativas/));
  await assert.rejects(acesso.removerSenha(ERRADA), recusa(/senha atual não confere.*3 tentativas/));
  assert.equal(acesso.estado().temSenha, true);

  assert.deepEqual(await acesso.removerSenha(SENHA), { temSenha: false, dica: null, esperaAte: null });
  assert.equal(cenario.repositorio.lerDocumento('acesso'), null);
  assert.equal(cenario.tentativas(), null);
  assert.equal(cenario.gravado(), '[]');
  assert.equal((await acesso.verificar('qualquer coisa')).ok, true);

  // Sem senha, criar outra não pede a atual.
  assert.equal((await acesso.definirSenha({ nova: 'margarida-2027' })).temSenha, true);
});

test('trocar e remover usam a mesma contagem e a mesma pausa do desbloqueio', async () => {
  const cenario = montar();
  const { acesso, contas } = cenario;
  await acesso.definirSenha({ nova: SENHA });

  // Erros de três caminhos diferentes somam no mesmo contador.
  await acesso.verificar(ERRADA);
  await acesso.verificar(ERRADA);
  await assert.rejects(acesso.removerSenha(ERRADA), recusa(/2 tentativas/));
  await assert.rejects(acesso.definirSenha({ nova: 'margarida-2027', atual: ERRADA }), recusa(/1 tentativa antes/));
  await assert.rejects(acesso.removerSenha(ERRADA), recusa(/senha atual não confere\. Espere 30 segundos/));
  const fim = cenario.daqui(30 * SEGUNDO);
  assert.equal(acesso.estado().esperaAte, fim);

  // Durante a pausa, nem com a senha certa: a conta não é feita e nada muda.
  cenario.avancar(10 * SEGUNDO);
  const contasAntes = contas.feitas;
  await assert.rejects(acesso.removerSenha(SENHA), recusa(/Muitas tentativas.*Espere 20 segundos/));
  await assert.rejects(acesso.definirSenha({ nova: 'margarida-2027', atual: SENHA }), recusa(/Muitas tentativas.*Espere 20 segundos/));
  assert.equal(contas.feitas, contasAntes);
  assert.equal(acesso.estado().temSenha, true);
  assert.deepEqual(cenario.tentativas(), { erros: 5, bloqueadoAte: fim });

  cenario.avancar(20 * SEGUNDO);
  assert.equal((await acesso.removerSenha(SENHA)).temSenha, false);
});

// --- Chamadas ao mesmo tempo ------------------------------------------------------------

test('chamadas simultâneas: são conferidas uma de cada vez e não burlam a contagem', async () => {
  const cenario = montar();
  const { acesso, contas } = cenario;
  await acesso.definirSenha({ nova: SENHA });
  const contasAntes = contas.feitas;

  // Doze senhas erradas e a certa por último, todas disparadas no mesmo instante.
  const resultados = await Promise.all([...Array.from({ length: 12 }, () => acesso.verificar(ERRADA)), acesso.verificar(SENHA)]);
  const fim = cenario.daqui(30 * SEGUNDO);

  assert.deepEqual(
    resultados.slice(0, 5).map((resultado) => resultado.tentativasRestantes),
    [4, 3, 2, 1, 0],
  );
  // A quinta abre a pausa; dali em diante (a certa inclusive) ninguém mais é conferido.
  for (const resultado of resultados.slice(4)) assert.deepEqual(resultado, { ok: false, esperaAte: fim, tentativasRestantes: 0 });
  assert.equal(contas.feitas, contasAntes + 5);
  assert.deepEqual(cenario.tentativas(), { erros: 5, bloqueadoAte: fim });
});

test('chamadas simultâneas: caminhos diferentes entram na mesma fila', async () => {
  const cenario = montar();
  const { acesso } = cenario;
  await acesso.definirSenha({ nova: SENHA });

  const resultados = await Promise.allSettled([
    acesso.verificar(ERRADA),
    acesso.removerSenha(ERRADA),
    acesso.definirSenha({ nova: 'margarida-2027', atual: ERRADA }),
    acesso.verificar(ERRADA),
    acesso.removerSenha(ERRADA),
    // Com a pausa aberta pelos cinco erros acima, estes dois não chegam a ser conferidos.
    acesso.removerSenha(SENHA),
    acesso.verificar(SENHA),
  ]);
  assert.deepEqual(
    resultados.map((resultado) => resultado.status),
    ['fulfilled', 'rejected', 'rejected', 'fulfilled', 'rejected', 'rejected', 'fulfilled'],
  );
  assert.deepEqual(cenario.tentativas(), { erros: 5, bloqueadoAte: cenario.daqui(30 * SEGUNDO) });
  assert.equal(acesso.estado().temSenha, true);

  // Uma operação que falha não trava a fila: a seguinte é atendida normalmente.
  cenario.avancar(30 * SEGUNDO);
  assert.equal((await acesso.verificar(SENHA)).ok, true);
});

test('chamadas simultâneas: a senha certa no meio zera a contagem para as seguintes', async () => {
  const cenario = montar();
  const { acesso } = cenario;
  await acesso.definirSenha({ nova: SENHA });

  const resultados = await Promise.all([acesso.verificar(ERRADA), acesso.verificar(ERRADA), acesso.verificar(SENHA), acesso.verificar(ERRADA)]);
  assert.deepEqual(
    resultados.map((resultado) => [resultado.ok, resultado.tentativasRestantes]),
    [[false, 4], [false, 3], [true, 5], [false, 4]],
  );
});

// --- Portão das chamadas ------------------------------------------------------------------

test('portão: com o app aberto, toda função permitida é atendida', () => {
  assert.ok(FUNCOES_PERMITIDAS.length > 0);
  for (const nome of FUNCOES_PERMITIDAS) assert.equal(chamadaPermitida(nome, false), true, nome);
});

test('portão: com o app bloqueado, só passam as três funções da tela de bloqueio', () => {
  const liberadas = ['estadoDoAcesso', 'desbloquear', 'apagarTudoERecomecar'];
  assert.deepEqual([...FUNCOES_LIBERADAS_COM_BLOQUEIO].sort(), [...liberadas].sort());
  // Toda função liberada existe na API; do contrário a lista liberaria um nome que ninguém atende.
  for (const nome of liberadas) assert.ok((FUNCOES_PERMITIDAS as readonly string[]).includes(nome), nome);

  for (const nome of FUNCOES_PERMITIDAS) {
    assert.equal(chamadaPermitida(nome, true), liberadas.includes(nome), nome);
  }
  // As que mexem na senha ou mostram dados ficam de fora, uma a uma.
  for (const nome of ['definirSenha', 'removerSenha', 'bloquearAgora', 'obterCurriculo', 'listarVagas', 'listarAlertas', 'obterConfiguracoes', 'salvarConfiguracoes', 'reiniciarApp', 'encerrarApp']) {
    assert.equal(chamadaPermitida(nome, true), false, nome);
  }
  // Nomes que não são da API também não passam.
  for (const nome of ['', 'toString', 'constructor', '__proto__', 'hasOwnProperty', 'ESTADODOACESSO', ' desbloquear']) {
    assert.equal(chamadaPermitida(nome, true), false, JSON.stringify(nome));
  }
});
