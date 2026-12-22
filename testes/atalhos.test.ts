// Testes dos atalhos de busca: o endereço montado para cada site e a recusa do que não está na tabela.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ATALHOS_DE_BUSCA, enderecoDaBusca } from '../core/coleta/atalhos.ts';
import { linkPermitido } from '../core/coleta/links.ts';
import type { SiteDeBusca } from '../core/dominio.ts';
import { LISTA_DE_SITES_DE_ATALHO, SITES_DE_ATALHO } from '../src/textos.ts';

const SITES = Object.keys(ATALHOS_DE_BUSCA) as SiteDeBusca[];

test('atalhos: cada site recebe o cargo no formato do endereço dele', () => {
  const enderecos = Object.fromEntries(SITES.map((site) => [site, enderecoDaBusca(site, 'Técnico de Logística')]));
  assert.deepEqual(enderecos, {
    linkedin: 'https://www.linkedin.com/jobs/search/?keywords=T%C3%A9cnico%20de%20Log%C3%ADstica&location=Brasil&geoId=106057199',
    indeed: 'https://br.indeed.com/jobs?q=T%C3%A9cnico%20de%20Log%C3%ADstica',
    catho: 'https://www.catho.com.br/vagas/tecnico-de-logistica/',
    infojobs: 'https://www.infojobs.com.br/vagas-de-emprego-T%C3%A9cnico+de+Log%C3%ADstica.aspx',
    google: 'https://www.google.com/search?q=vagas+T%C3%A9cnico+de+Log%C3%ADstica',
    trampos: 'https://trampos.co/oportunidades?tr=T%C3%A9cnico%20de%20Log%C3%ADstica',
    remotar: 'https://remotar.com.br/search/jobs?q=T%C3%A9cnico%20de%20Log%C3%ADstica',
    geekhunter: 'https://www.geekhunter.com/pt/vagas?searchTerm=T%C3%A9cnico%20de%20Log%C3%ADstica',
    sine: 'https://servicos.mte.gov.br/#/busca-emprego',
    ciee: 'https://portal.ciee.org.br/quero-uma-vaga/',
  });
});

test('atalhos: o cargo não consegue mudar o endereço, e todo endereço montado é aceito', () => {
  const cargos = [
    'Desenvolvedor C# / .NET & Node.js',
    'Analista + Consultor (Pleno)',
    '100% remoto?x=1#fim',
    '../../sair',
    'https://outro-site.exemplo/',
    '@outro-site.exemplo',
    'Vendedor "externo" <b>',
    'Agente d’Água 日本',
    '#',
    '\ud800',
  ];
  for (const site of SITES) {
    const modelo = new URL(enderecoDaBusca(site, 'Vendedor') ?? '');
    for (const cargo of cargos) {
      const endereco = enderecoDaBusca(site, cargo);
      assert.ok(endereco !== null && linkPermitido(endereco), `${site}: ${cargo}`);
      const url = new URL(endereco);
      assert.equal(url.host, modelo.host, `${site}: ${cargo}`);
      // Nenhum parâmetro a mais nem a menos, e nada do cargo escapa para depois do "#".
      assert.deepEqual([...url.searchParams.keys()], [...modelo.searchParams.keys()], `${site}: ${cargo}`);
      assert.equal(url.hash, modelo.hash, `${site}: ${cargo}`);
      assert.equal(url.pathname.split('/').length, site === 'catho' && !/[a-z0-9]/i.test(cargo) ? 3 : modelo.pathname.split('/').length, `${site}: ${cargo}`);
    }
  }
  // O site recebe de volta exatamente o que a pessoa escreveu.
  assert.equal(new URL(enderecoDaBusca('linkedin', cargos[0]) ?? '').searchParams.get('keywords'), cargos[0]);
  assert.equal(new URL(enderecoDaBusca('indeed', cargos[1]) ?? '').searchParams.get('q'), cargos[1]);
  assert.equal(new URL(enderecoDaBusca('google', cargos[1]) ?? '').searchParams.get('q'), `vagas ${cargos[1]}`);
});

test('atalhos: a Catho usa o cargo no caminho, sem acentos nem sinais', () => {
  assert.equal(enderecoDaBusca('catho', '  Auxiliar   Administrativo '), 'https://www.catho.com.br/vagas/auxiliar-administrativo/');
  assert.equal(enderecoDaBusca('catho', 'Enfermeiro(a)'), 'https://www.catho.com.br/vagas/enfermeiro-a/');
  assert.equal(enderecoDaBusca('catho', '***'), 'https://www.catho.com.br/vagas/');
});

test('atalhos: site fora da tabela, cargo vazio e argumentos de outro tipo são recusados', () => {
  for (const site of ['', 'LinkedIn', 'exemplo', 'toString', 'constructor', '__proto__', null, undefined, 3, ['linkedin'], {}]) {
    assert.equal(enderecoDaBusca(site, 'Vendedor'), null, String(site));
  }
  for (const cargo of ['', '   ', '\n\t', null, undefined, 7, {}, ['Vendedor']]) {
    assert.equal(enderecoDaBusca('linkedin', cargo), null, String(cargo));
    // Estes dois abrem sempre a mesma página: o cargo é digitado lá.
    assert.equal(enderecoDaBusca('sine', cargo), 'https://servicos.mte.gov.br/#/busca-emprego');
    assert.equal(enderecoDaBusca('ciee', cargo), 'https://portal.ciee.org.br/quero-uma-vaga/');
  }
  const comprido = new URL(enderecoDaBusca('indeed', 'a'.repeat(5000)) ?? '').searchParams.get('q');
  assert.equal(comprido?.length, 100);
});

test('atalhos: a tela oferece os mesmos sites da tabela e sabe quais recebem o cargo', () => {
  assert.deepEqual([...LISTA_DE_SITES_DE_ATALHO].sort(), [...SITES].sort());
  for (const site of SITES) assert.equal(SITES_DE_ATALHO[site].levaCargo, ATALHOS_DE_BUSCA[site].levaCargo, site);
});
