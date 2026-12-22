// Testes do match, dos gaps, da deduplicação e do agendamento. Usam um dicionário
// pequeno e fixo, para não depender do conteúdo de dados/competencias.json.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chaveDeDeduplicacao, cidadeNormalizada } from '../core/database/deduplicacao.ts';
import type { PerfilBusca } from '../core/dominio.ts';
import { idDeCompetenciaManual } from '../core/match/dicionario.ts';
import { analisarGaps } from '../core/match/gaps.ts';
import { normalizar, semelhancaDeCargo } from '../core/match/normalizacao.ts';
import { calcularMatch } from '../core/match/score.ts';
import { dividirEmSecoes, ehTituloDeSecao, textoParaCompetencias } from '../core/match/secoes.ts';
import { emHorarioDeSilencio, proximaBusca } from '../core/servicos/agendador.ts';
import { DICIONARIO_DE_TESTE } from './apoio.ts';


const perfil = (mudancas: Partial<PerfilBusca> = {}): PerfilBusca => ({
  cargos: [],
  obrigatorias: [],
  excluir: [],
  modalidades: [],
  plataformas: ['gupy', 'vagas'],
  ...mudancas,
});

const curriculo = (...ids: string[]) => ({
  competencias: new Map(ids.map((id) => [id, DICIONARIO_DE_TESTE.porId(id)?.rotulo ?? id])),
});

test('normalização: tira acentos e pontuação, preserva + e #', () => {
  assert.equal(normalizar('  Gestão de Projetos (PMO) '), 'gestao de projetos pmo');
  assert.equal(normalizar('C#, C++ e Node.js'), 'c# c++ e node js');
});

test('dicionário: reconhece termos como palavras inteiras, com variações', () => {
  const ids = DICIONARIO_DE_TESTE.identificar('Experiência com Gerenciamento de Projetos, SQL, PowerBI, C# e Node.js.');
  assert.deepEqual(ids.sort(), ['csharp', 'gestao-de-projetos', 'node', 'power-bi', 'sql']);
});

test('dicionário: não confunde parte de palavra com o termo', () => {
  assert.deepEqual(DICIONARIO_DE_TESTE.identificar('Atuação em mysqlserver e excelência operacional'), []);
});

test('dicionário: reconhece competências adicionadas pelo usuário', () => {
  const extra = { id: idDeCompetenciaManual('Auditoria Interna'), rotulo: 'Auditoria Interna' };
  assert.deepEqual(DICIONARIO_DE_TESTE.identificar('Vivência em auditoria interna e SQL', [extra]), ['sql', 'manual:auditoria interna']);
});

test('dicionário: localiza por nome ou termo e sugere por prefixo', () => {
  assert.equal(DICIONARIO_DE_TESTE.localizar('gerenciamento de projetos')?.id, 'gestao-de-projetos');
  assert.equal(DICIONARIO_DE_TESTE.localizar('POWER BI')?.id, 'power-bi');
  assert.equal(DICIONARIO_DE_TESTE.localizar('culinária'), undefined);
  assert.deepEqual(DICIONARIO_DE_TESTE.sugerir('p'), ['Python', 'Power BI', 'Proatividade', 'Gestão de Projetos']);
  assert.deepEqual(DICIONARIO_DE_TESTE.sugerir(''), []);
});

test('cargo: compara ignorando senioridade, plural e gênero', () => {
  assert.equal(semelhancaDeCargo('Analista de Dados Sênior', 'analista de dados'), 1);
  assert.equal(semelhancaDeCargo('Engenheira de Software Pleno', 'Engenheiro de Software'), 1);
  assert.equal(semelhancaDeCargo('Analistas Financeiros', 'Analista Financeiro'), 1);
  assert.equal(semelhancaDeCargo('Analista de Marketing', 'Analista de Dados'), 0.5);
  assert.equal(semelhancaDeCargo('Análise de Dados', 'Analista de Dados'), 0.5);
  assert.equal(semelhancaDeCargo('Motorista', 'Analista de Dados'), 0);
});

test('match: nota ponderada com atendidas e faltantes', () => {
  const analise = calcularMatch(
    { titulo: 'Analista de Dados', texto: 'SQL, Python, Power BI e Excel', competencias: ['sql', 'python', 'power-bi', 'excel'], parcial: false },
    curriculo('sql', 'excel', 'power-bi'),
    perfil({ cargos: ['Analista de Dados'], obrigatorias: ['Python', 'Tableau'] }),
    DICIONARIO_DE_TESTE,
  );
  // competências 75 (peso 60), cargo 100 (peso 30), obrigatórias 50 (peso 10) -> 80
  assert.equal(analise.score, 80);
  assert.deepEqual(analise.componentes, { competencias: 75, cargo: 100, obrigatorias: 50 });
  assert.deepEqual(analise.competenciasAtendidas, ['SQL', 'Power BI', 'Excel']);
  assert.deepEqual(analise.competenciasFaltantes, ['Python']);
  assert.deepEqual(analise.obrigatoriasAtendidas, ['Python']);
  assert.deepEqual(analise.obrigatoriasFaltantes, ['Tableau']);
  assert.equal(analise.parcial, false);
});

test('match: partes que não se aplicam saem da conta', () => {
  const analise = calcularMatch(
    { titulo: 'Analista', texto: 'SQL, Python e Excel', competencias: ['sql', 'python', 'excel'], parcial: true },
    curriculo('sql', 'python'),
    perfil(),
    DICIONARIO_DE_TESTE,
  );
  assert.equal(analise.score, 67);
  assert.deepEqual(analise.componentes, { competencias: 67, cargo: null, obrigatorias: null });
  assert.equal(analise.parcial, true);
});

test('match: menos de três competências identificadas não gera nota', () => {
  const analise = calcularMatch(
    { titulo: 'Analista de Dados', texto: 'SQL e Python', competencias: ['sql', 'python'], parcial: false },
    curriculo('sql', 'python'),
    perfil({ cargos: ['Analista de Dados'] }),
    DICIONARIO_DE_TESTE,
  );
  assert.equal(analise.score, null);
  assert.equal(analise.componentes.competencias, null);
  assert.deepEqual(analise.competenciasAtendidas, ['SQL', 'Python']);
});

test('match: competência comportamental pesa metade', () => {
  const analise = calcularMatch(
    { titulo: 'Analista', texto: null, competencias: ['sql', 'python', 'proatividade'], parcial: false },
    curriculo('sql', 'python'),
    perfil(),
    DICIONARIO_DE_TESTE,
  );
  // atendido 2 de um total ponderado de 2,5
  assert.equal(analise.score, 80);
  assert.deepEqual(analise.competenciasFaltantes, ['Proatividade']);
});

test('gaps: conta a demanda, marca o que o currículo tem e calcula a cobertura', () => {
  const analise = analisarGaps(
    [
      { competencias: ['sql', 'python', 'excel'], score: 60 },
      { competencias: ['sql', 'power-bi', 'excel'], score: 80 },
      { competencias: ['sql', 'python', 'power-bi', 'gestao-de-projetos'], score: null },
      { competencias: ['sql'], score: 90 },
    ],
    new Map([['sql', 'SQL'], ['excel', 'Excel']]),
    DICIONARIO_DE_TESTE,
  );
  assert.equal(analise.vagasAnalisadas, 3, 'a vaga com uma só competência fica de fora');
  assert.equal(analise.matchMedio, 70);
  assert.deepEqual(analise.competencias[0], { rotulo: 'SQL', area: 'dados', vagas: 3, percentual: 100, noCurriculo: true });
  assert.deepEqual(
    analise.competencias.map((c) => [c.rotulo, c.vagas, c.noCurriculo]),
    [['SQL', 3, true], ['Excel', 2, true], ['Power BI', 2, false], ['Python', 2, false], ['Gestão de Projetos', 1, false]],
  );
  // demanda total 10, atendida 5
  assert.equal(analise.cobertura, 50);
});

test('gaps: sem currículo mostra a demanda, sem cobertura; sem vagas devolve vazio', () => {
  const semCurriculo = analisarGaps([{ competencias: ['sql', 'python', 'excel'], score: null }], null, DICIONARIO_DE_TESTE);
  assert.equal(semCurriculo.cobertura, null);
  assert.equal(semCurriculo.matchMedio, null);
  assert.equal(semCurriculo.competencias.every((c) => !c.noCurriculo), true);

  assert.deepEqual(analisarGaps([], null, DICIONARIO_DE_TESTE), { vagasAnalisadas: 0, cobertura: null, matchMedio: null, competencias: [] });
});

test('deduplicação: mesma empresa, título e cidade formam a mesma chave', () => {
  const base = { plataforma: 'gupy' as const, idExterno: '1', empresa: 'Empresa Ágil S.A.', titulo: 'Analista de Dados', local: 'São Paulo / São Paulo' };
  const outra = { plataforma: 'vagas' as const, idExterno: '99', empresa: 'EMPRESA AGIL S.A', titulo: 'Analista de dados', local: 'São Paulo / SP' };
  assert.equal(chaveDeDeduplicacao(base), chaveDeDeduplicacao(outra));
  assert.notEqual(chaveDeDeduplicacao(base), chaveDeDeduplicacao({ ...outra, local: 'Campinas / SP' }));
  assert.equal(cidadeNormalizada(null), '');
});

test('deduplicação: empresa confidencial não é unificada entre anúncios', () => {
  const a = { plataforma: 'gupy' as const, idExterno: '1', empresa: 'Confidencial', titulo: 'Analista', local: 'Recife / PE' };
  const b = { ...a, idExterno: '2' };
  assert.notEqual(chaveDeDeduplicacao(a), chaveDeDeduplicacao(b));
});

test('agenda: intervalo em horas, com recuperação de busca perdida', () => {
  const agora = new Date(2026, 11, 22, 12, 0);
  const config = { frequencia: '3h' as const, horaDiaria: '08:00' };
  assert.equal(proximaBusca({ ...config, frequencia: 'manual' }, null, agora), null);
  assert.deepEqual(proximaBusca(config, null, agora), agora, 'sem busca anterior, busca já');
  assert.deepEqual(proximaBusca(config, new Date(2026, 11, 22, 10, 0), agora), new Date(2026, 11, 22, 13, 0));
  assert.deepEqual(proximaBusca(config, new Date(2026, 11, 21, 23, 0), agora), agora, 'busca atrasada roda já');
});

test('agenda: busca diária no horário escolhido', () => {
  const config = { frequencia: 'diaria' as const, horaDiaria: '08:00' };
  const dezHoras = new Date(2026, 11, 22, 10, 0);
  assert.deepEqual(proximaBusca(config, new Date(2026, 11, 22, 8, 5), dezHoras), new Date(2026, 11, 23, 8, 0));
  assert.deepEqual(proximaBusca(config, new Date(2026, 11, 21, 8, 5), dezHoras), dezHoras, 'a de hoje ainda não rodou');
  const seteHoras = new Date(2026, 11, 22, 7, 0);
  assert.deepEqual(proximaBusca(config, new Date(2026, 11, 21, 8, 5), seteHoras), new Date(2026, 11, 22, 8, 0));
  assert.deepEqual(proximaBusca(config, new Date(2026, 11, 20, 8, 5), seteHoras), seteHoras, 'a de ontem foi perdida');
});

test('agenda: busca diária respeita o intervalo mínimo de uma hora', () => {
  const config = { frequencia: 'diaria' as const, horaDiaria: '08:00' };
  const amanha = new Date(2026, 11, 23, 8, 0);

  // O app foi aberto às 07:50 depois de dias fechado e fez a busca atrasada, que terminou às 07:52.
  const recuperada = new Date(2026, 11, 22, 7, 52);
  assert.deepEqual(proximaBusca(config, recuperada, new Date(2026, 11, 22, 7, 55)), amanha, 'a busca das 08:00 de hoje já foi feita');
  assert.deepEqual(proximaBusca(config, recuperada, new Date(2026, 11, 22, 8, 0)), amanha, 'e não se repete quando o horário chega');

  // Mais de uma hora antes do horário, a busca do dia continua valendo.
  const cedo = new Date(2026, 11, 22, 6, 50);
  assert.deepEqual(proximaBusca(config, cedo, new Date(2026, 11, 22, 7, 30)), new Date(2026, 11, 22, 8, 0));
  const oitoEUm = new Date(2026, 11, 22, 8, 1);
  assert.deepEqual(proximaBusca(config, cedo, oitoEUm), oitoEUm);

  // Mudar o horário para logo depois de uma busca não dispara outra em seguida.
  const mudado = { frequencia: 'diaria' as const, horaDiaria: '08:10' };
  const terminou = new Date(2026, 11, 22, 8, 5);
  assert.deepEqual(proximaBusca(mudado, terminou, new Date(2026, 11, 22, 8, 6)), new Date(2026, 11, 23, 8, 10));
  assert.deepEqual(proximaBusca(mudado, terminou, new Date(2026, 11, 22, 8, 10)), new Date(2026, 11, 23, 8, 10));
});

test('agenda: horário de silêncio, inclusive atravessando a meia-noite', () => {
  const noite = { silencioInicio: '22:00', silencioFim: '07:00' };
  assert.equal(emHorarioDeSilencio(noite, new Date(2026, 11, 22, 23, 30)), true);
  assert.equal(emHorarioDeSilencio(noite, new Date(2026, 11, 22, 6, 59)), true);
  assert.equal(emHorarioDeSilencio(noite, new Date(2026, 11, 22, 7, 0)), false);
  assert.equal(emHorarioDeSilencio({ silencioInicio: '12:00', silencioFim: '14:00' }, new Date(2026, 11, 22, 13, 0)), true);
  assert.equal(emHorarioDeSilencio({ silencioInicio: null, silencioFim: null }, new Date(2026, 11, 22, 13, 0)), false);
});

const ANUNCIO = [
  'Quem somos?',
  'Somos uma empresa com forte cultura de Excel e gestão de projetos.',
  '',
  'Responsabilidades e atribuições',
  '• Criar consultas em SQL para acompanhar os resultados das áreas de negócio',
  '• Montar painéis em Power BI e apresentá-los às lideranças todo mês',
  '',
  'Quais são os requisitos?',
  '• Python para automatizar rotinas de coleta e de tratamento das informações',
  'Diferenciais: C#',
  '',
  'Nossos benefícios',
  '• Curso de Excel',
  '• Plano de saúde',
  '',
  'Etapas do processo seletivo:',
  '• Teste de Python',
].join('\n');

test('seções: reconhece os títulos comuns e ignora frases parecidas', () => {
  for (const titulo of ['Benefícios', 'BENEFÍCIOS:', 'Nossos benefícios', 'O que oferecemos?', 'Informações adicionais', 'Sobre a Acme', 'Quais são os requisitos?', 'Principais atividades:', 'Requisitos e qualificações', '• Pré-requisitos obrigatórios']) {
    assert.equal(ehTituloDeSecao(titulo), true, titulo);
  }
  for (const frase of ['Experiência com SQL, Python e bancos de dados relacionais', 'Benefícios como vale-refeição e plano de saúde,', 'Excel avançado', 'Requisitos.']) {
    assert.equal(ehTituloDeSecao(frase), false, frase);
  }
});

test('seções: divide o anúncio e separa o título do conteúdo na mesma linha', () => {
  const secoes = dividirEmSecoes(ANUNCIO);
  assert.deepEqual(
    secoes.map((secao) => [secao.titulo, secao.tipo, secao.linhas.length]),
    [
      ['Quem somos?', 'ignorada', 1],
      ['Responsabilidades e atribuições', 'conteudo', 2],
      ['Quais são os requisitos?', 'conteudo', 1],
      ['Diferenciais', 'conteudo', 1],
      ['Nossos benefícios', 'ignorada', 2],
      ['Etapas do processo seletivo:', 'ignorada', 1],
    ],
  );
});

test('seções: benefícios, empresa e processo seletivo não contam como requisitos', () => {
  const util = textoParaCompetencias(ANUNCIO);
  assert.deepEqual(DICIONARIO_DE_TESTE.identificar(util).sort(), ['csharp', 'power-bi', 'python', 'sql']);
  // Sem a filtragem, o Excel dos benefícios e a gestão de projetos da apresentação entrariam.
  assert.deepEqual(DICIONARIO_DE_TESTE.identificar(ANUNCIO).sort(), ['csharp', 'excel', 'gestao-de-projetos', 'power-bi', 'python', 'sql']);
});

test('seções: anúncio fora do padrão é analisado inteiro', () => {
  const soBeneficios = 'Benefícios\n' + 'Trabalhamos com SQL, Python e Excel em projetos variados para clientes de vários setores. '.repeat(4);
  assert.equal(textoParaCompetencias(soBeneficios), soBeneficios);
  assert.equal(textoParaCompetencias(null), '');
  assert.equal(textoParaCompetencias('Texto sem títulos, com SQL.'), 'Texto sem títulos, com SQL.');
});

test('seções: requisito curto que começa com palavra de título continua na análise', () => {
  for (const linha of [
    'Experiência com SQL',
    '• Experiência em Power BI',
    '- Conhecimentos em Excel avançado',
    'Habilidades em Python',
    '• Formação em Administração',
    'Desejável inglês avançado',
    '• Benefícios flexíveis de saúde',
  ]) {
    assert.equal(ehTituloDeSecao(linha), false, linha);
  }
  for (const linha of ['Requisitos técnicos', '• Requisitos', 'Responsabilidades do cargo', 'Conhecimentos desejáveis', '1. Formação acadêmica']) {
    assert.equal(ehTituloDeSecao(linha), true, linha);
  }

  const anuncio = [
    'Requisitos e qualificações',
    '• Experiência com SQL',
    '• Experiência em Power BI',
    '• Conhecimentos em Excel avançado',
    '• Habilidades em Python',
    'Benefícios',
    '• Gestão de projetos sociais para a comunidade',
  ].join('\n');
  assert.deepEqual(
    DICIONARIO_DE_TESTE.identificar(textoParaCompetencias(anuncio)).sort(),
    ['excel', 'power-bi', 'python', 'sql'],
    'os quatro requisitos contam e o benefício não',
  );
});

/** Tipo da seção que a linha abre, ou `null` quando ela não é título. */
const tipoDoTitulo = (linha: string) => dividirEmSecoes(linha).find((secao) => secao.titulo !== null)?.tipo ?? null;

const resumoDasSecoes = (texto: string) => dividirEmSecoes(texto).map((secao) => [secao.titulo, secao.tipo, secao.linhas.length]);

test('seções: títulos de requisitos com complemento ou em forma de frase abrem seção de conteúdo', () => {
  for (const titulo of [
    'O que esperamos de você',
    'Requisitos imprescindíveis:',
    'Perfil do candidato',
    'Suas principais responsabilidades serão:',
    'Para se dar bem nessa vaga',
    'Quem buscamos para o time',
    'Como será o seu dia a dia aqui',
    'Escolaridade mínima',
  ]) {
    assert.equal(ehTituloDeSecao(titulo), true, titulo);
    assert.equal(tipoDoTitulo(titulo), 'conteudo', titulo);
  }
  // "Você precisa ter" e "Buscamos profissionais" costumam abrir o próprio requisito, e uma
  // frase com marcador de lista é item, não título, seja de requisitos, seja de benefícios.
  for (const linha of [
    'Você precisa ter experiência com SQL',
    'Buscamos profissionais com Power BI',
    '• O que esperamos de você',
    '• O que oferecemos para você',
    'Experiência mínima de 2 anos',
    'Perfil analítico',
  ]) {
    assert.equal(ehTituloDeSecao(linha), false, linha);
  }
  // Sem o marcador, a mesma frase de benefícios é título, e de seção ignorada.
  assert.equal(tipoDoTitulo('O que oferecemos para você'), 'ignorada');
  const requisitosEmFrase = ['Requisitos', 'Você precisa ter experiência com SQL', 'Buscamos profissionais com Power BI'].join('\n');
  assert.deepEqual(DICIONARIO_DE_TESTE.identificar(textoParaCompetencias(requisitosEmFrase)).sort(), ['power-bi', 'sql']);

  // Quando o título vem depois de uma seção ignorada, não reconhecê-lo deixa os requisitos nela.
  const depoisDaEmpresa = [
    'Quem somos',
    'Somos uma consultoria de gestão de projetos.',
    'O que esperamos de você',
    '• Experiência com SQL e Power BI',
    '• Excel avançado',
    'O que oferecemos',
    '• Curso de C#',
  ].join('\n');
  assert.deepEqual(resumoDasSecoes(depoisDaEmpresa), [
    ['Quem somos', 'ignorada', 1],
    ['O que esperamos de você', 'conteudo', 2],
    ['O que oferecemos', 'ignorada', 1],
  ]);
  assert.deepEqual(DICIONARIO_DE_TESTE.identificar(textoParaCompetencias(depoisDaEmpresa)).sort(), ['excel', 'power-bi', 'sql']);

  const depoisDosBeneficios = [
    'Principais atividades',
    '• Montar painéis para as áreas de negócio',
    'Benefícios',
    '• Curso de Excel para toda a equipe',
    'Requisitos imprescindíveis:',
    '• SQL avançado',
    '• Power BI',
    '• Python',
  ].join('\n');
  assert.deepEqual(resumoDasSecoes(depoisDosBeneficios), [
    ['Principais atividades', 'conteudo', 1],
    ['Benefícios', 'ignorada', 1],
    ['Requisitos imprescindíveis:', 'conteudo', 3],
  ]);
  assert.deepEqual(DICIONARIO_DE_TESTE.identificar(textoParaCompetencias(depoisDosBeneficios)).sort(), ['power-bi', 'python', 'sql']);
});

test('seções: "Sobre a vaga de Analista" descreve o trabalho e "Sobre a Acme" apresenta a empresa', () => {
  for (const titulo of ['Sobre a vaga', 'Sobre a vaga de Analista', 'Sobre a oportunidade na Acme', 'Sobre o cargo de Vendedor', 'Sobre a posição de Analista']) {
    assert.equal(tipoDoTitulo(titulo), 'conteudo', titulo);
  }
  // "Sobre a Vagas" é a apresentação de uma empresa cujo nome começa como "vaga".
  for (const titulo of ['Sobre a Acme', 'Sobre o Grupo Exemplo', 'Sobre nós', 'Sobre o time', 'Sobre a empresa', 'Sobre a Vagas']) {
    assert.equal(tipoDoTitulo(titulo), 'ignorada', titulo);
  }

  const anuncio = [
    'Sobre a Acme',
    'Somos uma consultoria de gestão de projetos com forte cultura de Excel.',
    'Sobre a vaga de Analista',
    'Você vai criar consultas em SQL e montar painéis em Power BI para as áreas de negócio.',
    'Requisitos',
    '• Python',
    'Benefícios',
    '• Curso de C#',
  ].join('\n');
  assert.deepEqual(resumoDasSecoes(anuncio), [
    ['Sobre a Acme', 'ignorada', 1],
    ['Sobre a vaga de Analista', 'conteudo', 1],
    ['Requisitos', 'conteudo', 1],
    ['Benefícios', 'ignorada', 1],
  ]);
  assert.deepEqual(DICIONARIO_DE_TESTE.identificar(textoParaCompetencias(anuncio)).sort(), ['power-bi', 'python', 'sql']);
});

test('seções: com título de requisitos reconhecido, só os requisitos contam, mesmo em anúncio curto', () => {
  const beneficiosEEmpresa = [
    'Benefícios',
    '• Plano de saúde e odontológico',
    '• Vale-refeição e vale-alimentação',
    '• Curso de Excel avançado para toda a equipe',
    '',
    'Sobre a empresa',
    'Somos uma consultoria de gestão de projetos com 20 anos de mercado, que desenvolve sistemas em C# e Node.js para empresas de logística, contabilidade e marketing digital em todo o Brasil.',
  ].join('\n');
  const anuncio = `Requisitos\n• SQL avançado\n• Python\n• Power BI\n\n${beneficiosEEmpresa}`;

  const util = textoParaCompetencias(anuncio);
  assert.equal(util, '• SQL avançado\n• Python\n• Power BI');
  // É pouco texto (menos de 200 caracteres e menos de 30% do anúncio), e mesmo assim vale só ele.
  assert.equal(util.length < 200 && util.length < anuncio.length * 0.3, true);
  assert.deepEqual(DICIONARIO_DE_TESTE.identificar(util).sort(), ['power-bi', 'python', 'sql']);
  // Sem a filtragem, o Excel dos benefícios e o que a empresa diz de si entrariam.
  assert.deepEqual(
    DICIONARIO_DE_TESTE.identificar(anuncio).sort(),
    ['csharp', 'excel', 'gestao-de-projetos', 'node', 'power-bi', 'python', 'sql'],
  );

  // Título e conteúdo na mesma linha também formam uma seção de conteúdo com título.
  assert.equal(textoParaCompetencias(`Diferenciais: Python\n${beneficiosEEmpresa}`), 'Python');

  // Sem seção de conteúdo com título (ou com o título sem nada embaixo), o anúncio continua
  // fora do padrão e é analisado inteiro.
  const semTitulo = `Vaga para atuar com SQL.\n${beneficiosEEmpresa}`;
  assert.equal(textoParaCompetencias(semTitulo), semTitulo);
  const tituloVazio = `Requisitos\n${beneficiosEEmpresa}`;
  assert.equal(textoParaCompetencias(tituloVazio), tituloVazio);
  // Um traço embaixo do título, ou na mesma linha, é o mesmo que nada.
  const soTraco = `Requisitos\n-\n${beneficiosEEmpresa}`;
  assert.equal(textoParaCompetencias(soTraco), soTraco);
  const tracoNaMesmaLinha = `Requisitos: -\n${beneficiosEEmpresa}`;
  assert.equal(textoParaCompetencias(tracoNaMesmaLinha), tracoNaMesmaLinha);
});

test('seções: campo obrigatório preenchido só com traço ou marcador não conta como seção de requisitos', () => {
  // Na Gupy, "Responsabilidades e atribuições" e "Requisitos e qualificações" são obrigatórios;
  // há empresa que os preenche com um traço e escreve tudo em "Informações adicionais".
  const anuncioCom = (enchimento: string) => [
    'Venha fazer parte do nosso time!',
    'Responsabilidades e atribuições',
    enchimento,
    'Requisitos e qualificações',
    enchimento,
    'Informações adicionais',
    'Atuação com consultas em SQL, painéis em Power BI e automações em Python para as áreas de negócio.',
    'Necessário Excel avançado.',
    'Oferecemos vale-refeição, plano de saúde e auxílio para cursos.',
  ].join('\n');

  for (const enchimento of ['-', '--', '—', '•', '*', '_', '#', '+']) {
    const anuncio = anuncioCom(enchimento);
    assert.equal(textoParaCompetencias(anuncio), anuncio, enchimento);
    assert.deepEqual(DICIONARIO_DE_TESTE.identificar(textoParaCompetencias(anuncio)).sort(), ['excel', 'power-bi', 'python', 'sql'], enchimento);
  }

  // Uma letra e um sinal já são um requisito: a seção vale, e as informações adicionais não entram.
  assert.equal(textoParaCompetencias(anuncioCom('C#')), 'Venha fazer parte do nosso time!\nC#\nC#');
  // A linha de enfeite embaixo do título não tira o valor dos requisitos que vêm depois dela.
  const comEnfeite = [
    'Requisitos',
    '----------',
    '• SQL avançado',
    'Benefícios',
    '• Curso de Excel avançado para toda a equipe',
    '• Plano de saúde e odontológico',
    '• Vale-refeição e vale-alimentação',
  ].join('\n');
  assert.equal(textoParaCompetencias(comEnfeite), '----------\n• SQL avançado');
  // Basta um dos campos estar preenchido de verdade para valer só o que as seções trazem.
  const umCampoPreenchido = [
    'Responsabilidades e atribuições',
    '-',
    'Requisitos e qualificações',
    '• Python',
    'Informações adicionais',
    'Curso de Excel e plano de saúde para toda a equipe, com reembolso de até 80% das despesas.',
  ].join('\n');
  assert.equal(textoParaCompetencias(umCampoPreenchido), '-\n• Python');
});

test('normalização: "+" e "#" que só unem ou enfeitam palavras, moeda e siglas com pontos', () => {
  assert.equal(normalizar('Python+SQL, Excel+Power BI'), 'python sql excel power bi');
  assert.equal(normalizar('Stack: #python #sql; C++, C# e F#'), 'stack python sql c++ c# e f#');
  assert.equal(normalizar('+Python +SQL (+5 anos), Notepad++ e C++11'), 'python sql 5 anos notepad++ e c++11');
  assert.equal(normalizar('Salário: R$ 3.200,00'), 'salario 3 200 00');
  assert.deepEqual(DICIONARIO_DE_TESTE.identificar('Vale de R$ 35,00', [{ id: 'manual:r', rotulo: 'R' }]), [], 'uma letra solta não é procurada');

  assert.equal(semelhancaDeCargo('Desenvolvedor Frontend Pleno', 'Desenvolvedor Front-end'), 1);
  assert.equal(semelhancaDeCargo('Desenvolvedor Front-end', 'Desenvolvedor Frontend'), 1);
  assert.equal(semelhancaDeCargo('Analista de T.I.', 'Analista de TI'), 1);
  assert.equal(semelhancaDeCargo('Analista de RH', 'Analista de R.H.'), 1);
  assert.equal(semelhancaDeCargo('Pessoa Desenvolvedora Full Stack', 'Desenvolvedor Fullstack'), 1);
  assert.equal(semelhancaDeCargo('Vendedor(a) Externo', 'Vendedor'), 1);
  assert.equal(semelhancaDeCargo('Analista de E-commerce', 'Analista de Ecommerce'), 1);
  assert.equal(semelhancaDeCargo('Analista de Ecommerce Pleno', 'Analista de E-commerce'), 1);
  assert.equal(semelhancaDeCargo('Analista de Logística', 'Analista de Dados'), 0.5);
});

test('deduplicação: vaga remota sem cidade em uma plataforma e "Home Office" na outra é a mesma vaga', () => {
  const base = { plataforma: 'gupy' as const, idExterno: '1', empresa: 'Acme Tecnologia', titulo: 'Analista de Dados' };
  assert.equal(
    chaveDeDeduplicacao({ ...base, local: null }),
    chaveDeDeduplicacao({ ...base, plataforma: 'vagas', idExterno: '9', local: '100% Home Office' }),
  );
  assert.notEqual(chaveDeDeduplicacao({ ...base, local: null }), chaveDeDeduplicacao({ ...base, local: 'Recife / PE' }));
});
