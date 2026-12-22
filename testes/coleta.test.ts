// Testes da validação de links abertos no navegador e da leitura do que a pessoa cola.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Plataforma } from '../core/adapters/tipos.ts';
import { lerLinkSeguro, linkPermitido } from '../core/coleta/links.ts';
import type { VagaRegistro } from '../core/dominio.ts';
import { comoAbrirAVaga, dadosParaCorrigir, normalizarLocal, sugerirTitulo } from '../core/vagaColada.ts';

test('links: aceita só https das plataformas conhecidas', () => {
  assert.equal(linkPermitido('https://empresa.gupy.io/job/abc?jobBoardSource=gupy_portal'), true);
  assert.equal(linkPermitido('https://www.vagas.com.br/vagas/v1/analista'), true);
  assert.equal(linkPermitido('https://www.linkedin.com/jobs/search/?keywords=analista'), true);

  assert.equal(linkPermitido('http://empresa.gupy.io/job/abc'), false);
  assert.equal(linkPermitido('https://gupy.io.site-falso.com/job/abc'), false);
  assert.equal(linkPermitido('https://site-falso.com/?x=.gupy.io'), false);
  assert.equal(linkPermitido('https://usuario:senha@empresa.gupy.io/job/abc'), false);
  assert.equal(linkPermitido('file:///C:/Windows/System32/calc.exe'), false);
  assert.equal(linkPermitido('javascript:alert(1)'), false);
  assert.equal(linkPermitido('não é um link'), false);
});

test('links: aceita as páginas das plataformas novas e recusa as parecidas', () => {
  assert.equal(linkPermitido('https://vagas.solides.com.br/vaga/123'), true);
  assert.equal(linkPermitido('https://empresa.vagas.solides.com.br/vaga/123'), true);
  assert.equal(linkPermitido('https://www.empregos.com.br/vaga/123/vendedor'), true);
  assert.equal(linkPermitido('https://himalayas.app/companies/exemplo/jobs/analista'), true);

  assert.equal(linkPermitido('https://outravagas.solides.com.br/vaga/123'), false);
  assert.equal(linkPermitido('https://himalayas.app.exemplo.com/companies/exemplo'), false);
  assert.equal(linkPermitido('https://falsohimalayas.app/companies/exemplo'), false);
});

test('links: a leitura segura exige https e recusa usuário ou senha no endereço', () => {
  assert.equal(lerLinkSeguro('https://qualquer-site.exemplo.com/vaga?id=1')?.hostname, 'qualquer-site.exemplo.com');
  for (const endereco of [
    'http://exemplo.com/',
    'https://pessoa@exemplo.com/',
    'https://:senha@exemplo.com/',
    'https://www.vagas.com.br@exemplo.com/',
    'file:///C:/Windows/System32/calc.exe',
    'javascript:alert(1)',
    'ms-settings:privacy',
    'data:text/html,oi',
    'exemplo.com/vaga',
    '',
  ]) {
    assert.equal(lerLinkSeguro(endereco), null, endereco);
  }
});

test('vaga colada: o título sugerido é a primeira linha com texto, sem enfeites', () => {
  assert.equal(sugerirTitulo('\n\n   \r\n  Auxiliar de Cozinha  \nRestaurante'), 'Auxiliar de Cozinha');
  assert.equal(sugerirTitulo('*** \n🚨 *Vaga de Caixa* 🚨\nLoja'), 'Vaga de Caixa');
  assert.equal(sugerirTitulo('- Desenvolvedor C#'), 'Desenvolvedor C#');
  assert.equal(sugerirTitulo('• .NET Developer (PcD) -'), '.NET Developer (PcD)');
  assert.equal(sugerirTitulo('(Remoto) Analista:'), '(Remoto) Analista');
  assert.equal(sugerirTitulo('---\n•\n'), '');
  assert.equal(sugerirTitulo(''), '');
  const longa = sugerirTitulo(`Procuramos uma pessoa ${'muito '.repeat(40)}dedicada`);
  assert.ok(longa.length <= 100 && longa.endsWith('muito'), longa);
  assert.equal(sugerirTitulo('a'.repeat(300)).length, 100);
  // Texto copiado do código de uma página: vale o que ela mostraria.
  assert.equal(sugerirTitulo('<div>\n<h1 class="cargo">Vaga de <b>Caixa</b></h1><p>Loja &amp; mercado</p></div>'), 'Vaga de Caixa');
  assert.equal(sugerirTitulo('Salário < 3 mil e bônus > 10%'), 'Salário < 3 mil e bônus > 10%');

  // Linhas enormes só com enfeites: a sugestão é refeita a cada letra digitada e não pode travar.
  const inicio = Date.now();
  for (const linha of ['=-'.repeat(25_000), `a${'='.repeat(49_000)}b`, `${'* '.repeat(24_000)}b`, '-\n'.repeat(25_000)]) sugerirTitulo(linha);
  assert.ok(Date.now() - inicio < 500);
});

test('vaga colada: só a que ninguém mais trouxe pode ser corrigida, com o que a pessoa informou', () => {
  const vaga: VagaRegistro = {
    id: 1,
    titulo: 'Caixa',
    empresa: 'Empresa não informada',
    local: 'Recife / PE',
    modalidade: null,
    nivel: null,
    publicadaEm: null,
    prazo: null,
    salario: null,
    resumo: null,
    descricao: 'Requisitos: ensino médio.',
    status: 'salva',
    origens: [{ plataforma: 'manual', url: 'https://exemplo.com/vaga' }],
    match: null,
    vistaPrimeiroEm: '2026-12-22T13:00:00.000Z',
  };
  assert.deepEqual(dadosParaCorrigir(vaga), {
    texto: 'Requisitos: ensino médio.',
    titulo: 'Caixa',
    empresa: '',
    local: 'Recife / PE',
    url: 'https://exemplo.com/vaga',
  });
  assert.deepEqual(dadosParaCorrigir({ ...vaga, empresa: 'Loja', local: null, origens: [{ plataforma: 'manual', url: null }] }), {
    texto: 'Requisitos: ensino médio.',
    titulo: 'Caixa',
    empresa: 'Loja',
    local: '',
    url: '',
  });
  assert.equal(dadosParaCorrigir({ ...vaga, origens: [...vaga.origens, { plataforma: 'gupy', url: 'https://empresa.gupy.io/job/1' }] }), null);
});

test('vaga colada: cidade e estado ficam no formato das outras vagas', () => {
  for (const digitado of ['Recife - PE', 'Recife, pe', 'Recife/PE', ' Recife  (PE) ', 'Recife – PE', 'Recife / PE']) {
    assert.equal(normalizarLocal(digitado), 'Recife / PE', digitado);
  }
  assert.equal(normalizarLocal('Embu-Guaçu - SP'), 'Embu-Guaçu / SP');
  assert.equal(normalizarLocal('Embu-Guaçu'), 'Embu-Guaçu');
  assert.equal(normalizarLocal('Santa Bárbara d’Oeste'), 'Santa Bárbara d’Oeste');
  assert.equal(normalizarLocal('Lisboa, XX'), 'Lisboa, XX', 'só vira estado o que é estado');
  assert.equal(normalizarLocal('Remoto'), 'Remoto');
  assert.equal(normalizarLocal('   '), null);
});

test('vaga colada: como abrir depende de onde ela veio e do site do link', () => {
  const origens = (...links: Array<[Plataforma, string | null]>) => ({ origens: links.map(([plataforma, url]) => ({ plataforma, url })) });
  assert.equal(comoAbrirAVaga(origens(['gupy', 'https://empresa.gupy.io/job/1'])), 'direto');
  assert.equal(comoAbrirAVaga(origens(['manual', 'https://www.linkedin.com/jobs/view/1'])), 'direto');
  assert.equal(comoAbrirAVaga(origens(['manual', 'https://exemplo.com/vaga'])), 'confirmar');
  assert.equal(comoAbrirAVaga(origens(['manual', null])), 'sem-link');
  assert.equal(comoAbrirAVaga(origens(['manual', 'https://exemplo.com/vaga'], ['gupy', 'https://empresa.gupy.io/job/1'])), 'direto');
});

test('links: aceita as buscas de cursos e recusa outros endereços', () => {
  assert.equal(linkPermitido('https://www.google.com/search?q=curso+de+power+bi'), true);
  assert.equal(linkPermitido('https://www.youtube.com/results?search_query=curso+de+power+bi'), true);
  assert.equal(linkPermitido('https://www.coursera.org/search?query=power%20bi'), true);
  assert.equal(linkPermitido('https://www.udemy.com/courses/search/?q=power%20bi'), true);

  assert.equal(linkPermitido('https://cursos-gratis.exemplo.com/power-bi'), false);
  assert.equal(linkPermitido('https://www.google.com.site-falso.com/search?q=curso'), false);
});
