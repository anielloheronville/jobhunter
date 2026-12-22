// Vagas em português e em inglês: a sugestão do cargo no outro idioma e o reconhecimento das
// competências em anúncios em inglês. Aqui valem os arquivos de verdade da pasta dados/.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { criarSugestorDeCargos } from '../core/match/cargos.ts';
import type { DadosDosCargos } from '../core/match/cargos.ts';
import { criarDicionario } from '../core/match/dicionario.ts';
import type { DadosDoDicionario } from '../core/match/dicionario.ts';
import { chaveDoCargo, semelhancaDeCargo } from '../core/match/normalizacao.ts';

const ler = <T>(arquivo: string): T => JSON.parse(readFileSync(new URL(`../dados/${arquivo}`, import.meta.url), 'utf8')) as T;
const dadosDosCargos = ler<DadosDosCargos>('cargos.json');
const sugerir = criarSugestorDeCargos(dadosDosCargos);
const dicionario = criarDicionario(ler<DadosDoDicionario>('competencias.json'));

describe('sugestão do cargo no outro idioma', () => {
  test('oferece o nome em inglês para o cargo em português, e o contrário', () => {
    assert.deepEqual(sugerir(['Cientista de Dados']), ['Data Scientist']);
    assert.deepEqual(sugerir(['Data Scientist']), ['Cientista de Dados']);
  });

  test('reconhece o cargo com senioridade, sem acento, no plural e no feminino', () => {
    for (const cargo of ['Cientista de Dados Sênior', 'cientista dados', 'CIENTISTAS DE DADOS', 'Senior Data Scientist']) {
      assert.equal(sugerir([cargo]).length, 1, cargo);
    }
    assert.deepEqual(sugerir(['Engenheira de Dados']), sugerir(['Engenheiro de Dados']));
  });

  test('não sugere o que já está na lista, nem para cargo desconhecido ou incompleto', () => {
    assert.deepEqual(sugerir(['Cientista de Dados', 'data scientist']), []);
    assert.deepEqual(sugerir(['Data Scientist', 'Cientista de Dados Pleno']), []);
    assert.deepEqual(sugerir(['Provador de Nuvens', 'Cientista', '', '  ']), []);
    assert.deepEqual(sugerir([]), []);
  });

  test('espera a palavra terminar de ser digitada', () => {
    for (const cargo of ['Cientista de D', 'Cientista de Dad', 'Cientista de Dado', 'Engenheir de Dados', 'Data Scientis']) {
      assert.deepEqual(sugerir([cargo]), [], cargo);
    }
  });

  test('só oferece o nome em inglês quando há vagas em inglês para o cargo', () => {
    assert.deepEqual(sugerir(['Auxiliar de Almoxarifado', 'Técnico de Enfermagem', 'Pedreiro']), []);
    // De inglês para português, sempre: é o nome que os sites brasileiros usam.
    assert.deepEqual(sugerir(['Warehouse Associate']), ['Auxiliar de Almoxarifado']);
  });

  test('com vários cargos, sugere na ordem deles e sem repetir', () => {
    assert.deepEqual(sugerir(['Cientista de Dados', 'Cientista de Dados Júnior', 'Engenheiro de Dados']), [
      'Data Scientist',
      'Data Engineer',
    ]);
  });

  test('aceitar a sugestão encerra a sugestão, em toda a lista', () => {
    for (const { pt, en, vagasEmIngles } of dadosDosCargos.equivalencias) {
      for (const nome of vagasEmIngles ? [...pt, ...en] : en) {
        const [sugestao, ...outras] = sugerir([nome]);
        assert.ok(sugestao, `sem sugestão para ${nome}`);
        assert.deepEqual(outras, []);
        assert.deepEqual(sugerir([nome, sugestao]), [], `${nome} + ${sugestao}`);
      }
    }
  });

  test('com os dois idiomas cadastrados, o título em qualquer um deles vale a nota cheia de cargo', () => {
    const cargos = ['Cientista de Dados', ...sugerir(['Cientista de Dados'])];
    for (const titulo of ['Cientista de Dados Pleno', 'Senior Data Scientist']) {
      assert.equal(Math.max(...cargos.map((cargo) => semelhancaDeCargo(titulo, cargo))), 1, titulo);
    }
  });
});

describe('dados/cargos.json', () => {
  test('todo nome é um texto limpo que cabe no campo, e cada cargo está em uma equivalência só', () => {
    const donos = new Map<string, string>();
    for (const { pt, en } of dadosDosCargos.equivalencias) {
      assert.ok(pt.length > 0 && en.length > 0, `equivalência incompleta: ${JSON.stringify({ pt, en })}`);
      for (const nome of [...pt, ...en]) {
        assert.equal(nome, nome.replace(/\s+/g, ' ').trim());
        assert.ok(nome.length >= 2 && nome.length <= 60, nome);
        const chave = chaveDoCargo(nome);
        assert.notEqual(chave, '', nome);
        assert.equal(donos.get(chave), undefined, `"${nome}" repete "${donos.get(chave)}"`);
        donos.set(chave, nome);
      }
    }
  });
});

describe('competências em anúncios em inglês', () => {
  const rotulos = (texto: string) => dicionario.identificar(texto).map((id) => dicionario.porId(id)?.rotulo);

  test('reconhece a mesma competência nos dois idiomas', () => {
    const pares: Array<[string, string]> = [
      ['Conhecimento em estatística e machine learning.', 'Solid background in statistics and machine learning.'],
      ['Boa comunicação verbal e escrita.', 'Excellent verbal and written communication.'],
      ['Capacidade de liderança de equipes.', 'Proven leadership skills.'],
    ];
    for (const [portugues, ingles] of pares) {
      const emIngles = rotulos(ingles);
      assert.ok(emIngles.length > 0, ingles);
      for (const rotulo of emIngles) assert.ok(rotulos(portugues).includes(rotulo), `${rotulo}: ${portugues}`);
    }
  });

  test('palavra com outro sentido não conta, e a mesma palavra no sentido certo conta', () => {
    assert.deepEqual(rotulos('Everything you need to excel in your role. React quickly to change. We grew by word of mouth.'), []);
    assert.deepEqual(rotulos('You will coordinate training logistics.'), []);
    const certas = rotulos('To excel at this job you need Microsoft Excel, Word and React.');
    for (const rotulo of ['Excel', 'Word', 'React']) assert.ok(certas.includes(rotulo), rotulo);
    for (const frase of ['Export the reports to Excel.', 'Excel at an advanced level.', 'Excel avançado e Word.']) {
      assert.ok(rotulos(frase).includes('Excel'), frase);
    }
  });

  test('palavras comuns de um anúncio em inglês não viram competência exigida', () => {
    const texto =
      'You will report to our leadership team and work with the sales team. We offer training, support and great benefits. ' +
      'Good communication between offices matters to us, and we value the quality of life of our people.';
    assert.deepEqual(rotulos(texto), []);
  });
});
