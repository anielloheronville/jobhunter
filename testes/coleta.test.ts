// Testes da validação de links abertos no navegador.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linkPermitido } from '../core/coleta/links.ts';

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

test('links: aceita as buscas de cursos e recusa outros endereços', () => {
  assert.equal(linkPermitido('https://www.google.com/search?q=curso+de+power+bi'), true);
  assert.equal(linkPermitido('https://www.youtube.com/results?search_query=curso+de+power+bi'), true);
  assert.equal(linkPermitido('https://www.coursera.org/search?query=power%20bi'), true);
  assert.equal(linkPermitido('https://www.udemy.com/courses/search/?q=power%20bi'), true);

  assert.equal(linkPermitido('https://cursos-gratis.exemplo.com/power-bi'), false);
  assert.equal(linkPermitido('https://www.google.com.site-falso.com/search?q=curso'), false);
});
