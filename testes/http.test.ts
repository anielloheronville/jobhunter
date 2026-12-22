// Testes das regras de coleta do cliente HTTP, com um `fetch` simulado.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { criarClienteHttp, ErroColeta } from '../core/coleta/http.ts';

type Resposta = { status: number; corpo?: string };

function fetchSimulado(respostas: Resposta[]) {
  const chamadas: Array<{ url: string; inicio: number; fim: number; userAgent: string | null }> = [];
  let emAndamento = 0;
  let maximoSimultaneo = 0;
  const fetchImpl = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const inicio = Date.now();
    emAndamento++;
    maximoSimultaneo = Math.max(maximoSimultaneo, emAndamento);
    await new Promise((resolve) => setTimeout(resolve, 15));
    emAndamento--;
    const resposta = respostas[Math.min(chamadas.length, respostas.length - 1)];
    const cabecalhos = new Headers(init?.headers);
    chamadas.push({ url: String(entrada), inicio, fim: Date.now(), userAgent: cabecalhos.get('User-Agent') });
    return new Response(resposta.corpo ?? '', { status: resposta.status });
  }) as typeof fetch;
  return { fetchImpl, chamadas, maximoSimultaneo: () => maximoSimultaneo };
}

test('http: requisições ao mesmo site são feitas uma por vez, com intervalo', async () => {
  const simulado = fetchSimulado([{ status: 200, corpo: 'ok' }]);
  const http = criarClienteHttp({ fetchImpl: simulado.fetchImpl, intervaloMinMs: 60, intervaloMaxMs: 60 });

  await Promise.all([
    http.obterTexto('https://site-a.test/1'),
    http.obterTexto('https://site-a.test/2'),
    http.obterTexto('https://site-a.test/3'),
  ]);

  assert.equal(simulado.maximoSimultaneo(), 1);
  assert.deepEqual(simulado.chamadas.map((c) => c.url), [
    'https://site-a.test/1',
    'https://site-a.test/2',
    'https://site-a.test/3',
  ]);
  for (let i = 1; i < simulado.chamadas.length; i++) {
    const pausa = simulado.chamadas[i].inicio - simulado.chamadas[i - 1].fim;
    assert.ok(pausa >= 55, `pausa de ${pausa} ms entre as requisições ${i} e ${i + 1}`);
  }
});

test('http: sites diferentes não esperam um pelo outro', async () => {
  const simulado = fetchSimulado([{ status: 200, corpo: 'ok' }]);
  const http = criarClienteHttp({ fetchImpl: simulado.fetchImpl, intervaloMinMs: 500, intervaloMaxMs: 500 });

  const inicio = Date.now();
  await Promise.all([http.obterTexto('https://site-a.test/1'), http.obterTexto('https://site-b.test/1')]);
  assert.ok(Date.now() - inicio < 300);
  assert.equal(simulado.maximoSimultaneo(), 2);
});

test('http: 403 vira erro de bloqueio, sem nova tentativa', async () => {
  const simulado = fetchSimulado([{ status: 403 }]);
  const http = criarClienteHttp({ fetchImpl: simulado.fetchImpl, intervaloMinMs: 0, intervaloMaxMs: 0, esperaInicialMs: 1 });

  await assert.rejects(
    http.obterTexto('https://site-a.test/1'),
    (erro) => erro instanceof ErroColeta && erro.tipo === 'bloqueio' && erro.status === 403,
  );
  assert.equal(simulado.chamadas.length, 1);
});

test('http: 429 não é repetido: vira erro de limite na primeira resposta', async () => {
  const simulado = fetchSimulado([{ status: 429 }]);
  const http = criarClienteHttp({
    fetchImpl: simulado.fetchImpl,
    intervaloMinMs: 0,
    intervaloMaxMs: 0,
    esperaInicialMs: 1,
    tentativasExtras: 2,
  });

  await assert.rejects(
    http.obterTexto('https://site-a.test/1'),
    (erro) => erro instanceof ErroColeta && erro.tipo === 'limite',
  );
  assert.equal(simulado.chamadas.length, 1, 'o site pediu menos requisições; insistir seria o contrário');
});

test('http: falha temporária seguida de sucesso devolve o conteúdo', async () => {
  const simulado = fetchSimulado([{ status: 503 }, { status: 200, corpo: '{"ok":true}' }]);
  const http = criarClienteHttp({ fetchImpl: simulado.fetchImpl, intervaloMinMs: 0, intervaloMaxMs: 0, esperaInicialMs: 1 });

  assert.deepEqual(await http.obterJson('https://site-a.test/1'), { ok: true });
  assert.equal(simulado.chamadas.length, 2);
});

test('http: 404 não é tentado de novo', async () => {
  const simulado = fetchSimulado([{ status: 404 }]);
  const http = criarClienteHttp({ fetchImpl: simulado.fetchImpl, intervaloMinMs: 0, intervaloMaxMs: 0, esperaInicialMs: 1 });

  await assert.rejects(
    http.obterTexto('https://site-a.test/1'),
    (erro) => erro instanceof ErroColeta && erro.tipo === 'http' && erro.status === 404,
  );
  assert.equal(simulado.chamadas.length, 1);
});

test('http: resposta que não é JSON gera erro de formato', async () => {
  const simulado = fetchSimulado([{ status: 200, corpo: '<html>manutenção</html>' }]);
  const http = criarClienteHttp({ fetchImpl: simulado.fetchImpl, intervaloMinMs: 0, intervaloMaxMs: 0 });

  await assert.rejects(
    http.obterJson('https://site-a.test/1'),
    (erro) => erro instanceof ErroColeta && erro.tipo === 'formato',
  );
});

test('http: envia o User-Agent configurado', async () => {
  const simulado = fetchSimulado([{ status: 200, corpo: 'ok' }]);
  const http = criarClienteHttp({ fetchImpl: simulado.fetchImpl, intervaloMinMs: 0, intervaloMaxMs: 0, userAgent: 'Teste/1.0' });

  await http.obterTexto('https://site-a.test/1');
  assert.equal(simulado.chamadas[0].userAgent, 'Teste/1.0');
});

test('http: queda no meio do recebimento do conteúdo é falha de rede e é tentada de novo', async () => {
  let chamadas = 0;
  const fetchImpl = (async () => {
    chamadas++;
    if (chamadas === 1) {
      return { status: 200, ok: true, text: () => Promise.reject(new Error('conexão interrompida')) } as unknown as Response;
    }
    return new Response('conteúdo', { status: 200 });
  }) as typeof fetch;
  const http = criarClienteHttp({ fetchImpl, intervaloMinMs: 0, intervaloMaxMs: 0, esperaInicialMs: 1 });

  assert.equal(await http.obterTexto('https://site-a.test/1'), 'conteúdo');
  assert.equal(chamadas, 2);

  const semVolta = criarClienteHttp({
    fetchImpl: (async () => ({ status: 200, ok: true, text: () => Promise.reject(new Error('caiu')) })) as unknown as typeof fetch,
    intervaloMinMs: 0,
    intervaloMaxMs: 0,
    esperaInicialMs: 1,
    tentativasExtras: 1,
  });
  await assert.rejects(semVolta.obterTexto('https://site-a.test/2'), (erro) => erro instanceof ErroColeta && erro.tipo === 'rede');
});

test('http: endereço inválido vira erro de formato, sem requisição', async () => {
  const simulado = fetchSimulado([{ status: 200, corpo: 'ok' }]);
  const http = criarClienteHttp({ fetchImpl: simulado.fetchImpl, intervaloMinMs: 0, intervaloMaxMs: 0 });
  await assert.rejects(http.obterTexto('isto não é um endereço'), (erro) => erro instanceof ErroColeta && erro.tipo === 'formato');
  assert.equal(simulado.chamadas.length, 0);
});
