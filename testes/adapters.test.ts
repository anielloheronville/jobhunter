// Testes dos conectores contra respostas gravadas dos sites (testes/fixtures).
// Não fazem requisições de rede.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { estruturarDescricaoGupy, interpretarBuscaGupy, montarUrlBuscaGupy } from '../core/adapters/gupy.ts';
import { criarAdaptadorVagas, interpretarBuscaVagas, interpretarDetalheVagas, montarUrlBuscaVagas } from '../core/adapters/vagas.ts';
import { ErroColeta } from '../core/coleta/http.ts';
import {
  inferirModalidade,
  interpretarData,
  limparTexto,
  limparTextoLongo,
  paraSlug,
  separarFrasesColadas,
  separarItensColados,
} from '../core/coleta/texto.ts';
import { semelhancaDeCargo } from '../core/match/normalizacao.ts';

const fixture = (nome: string) => readFileSync(new URL(`./fixtures/${nome}`, import.meta.url), 'utf8');

// As respostas gravadas dos sites são cópias de conteúdo de terceiros e não acompanham o
// repositório. Sem elas, os testes que dependem das gravações são pulados; os demais rodam.
const temGravacoes = ['gupy_busca.json', 'vagas_busca.html', 'vagas_detalhe.html'].every((nome) =>
  existsSync(new URL(`./fixtures/${nome}`, import.meta.url)),
);
const comGravacoes = { skip: temGravacoes ? false : 'as respostas gravadas dos sites não acompanham o repositório' };

test('gupy: monta a URL de busca com termo, página e modalidade', () => {
  const url = new URL(montarUrlBuscaGupy({ termo: 'analista de dados', pagina: 3, modalidade: 'remoto' }));
  assert.equal(url.origin + url.pathname, 'https://portal.gupy.io/api/job-search/jobs');
  assert.equal(url.searchParams.get('jobName'), 'analista de dados');
  assert.equal(url.searchParams.get('limit'), '12');
  assert.equal(url.searchParams.get('offset'), '24');
  assert.equal(url.searchParams.get('workplaceType'), 'remote');
});

test('gupy: interpreta a resposta gravada', comGravacoes, () => {
  const gravada = JSON.parse(fixture('gupy_busca.json')) as { data: Array<{ id: number; name: string }> };
  const resultado = interpretarBuscaGupy(gravada);
  assert.equal(resultado.vagas.length, 12);
  assert.equal(resultado.temMais, true);
  assert.ok(resultado.total !== null && resultado.total > 12);

  const modalidades = new Set(resultado.vagas.map((v) => v.modalidade));
  assert.deepEqual([...modalidades].sort(), ['hibrido', 'presencial', 'remoto']);

  for (const vaga of resultado.vagas) {
    assert.equal(vaga.plataforma, 'gupy');
    assert.match(vaga.idExterno, /^\d+$/);
    assert.match(vaga.url, /^https:\/\/[a-z0-9-]+\.gupy\.io\/job\//);
    assert.ok(vaga.titulo.length > 0);
    assert.ok(vaga.empresa.length > 0);
    assert.match(vaga.publicadaEm ?? '', /^\d{4}-\d{2}-\d{2}$/);
    assert.ok((vaga.descricao ?? '').length > 500, `descrição curta demais em ${vaga.idExterno}`);
    assert.doesNotMatch(vaga.descricao ?? '', /&nbsp;|&amp;/);
  }

  assert.deepEqual(resultado.vagas.map((v) => v.idExterno), gravada.data.map((item) => String(item.id)));
  assert.equal(resultado.vagas[0].titulo, limparTexto(gravada.data[0].name));

  // A resposta foi gravada de uma busca real por "analista de dados": os títulos têm de ter
  // relação com o cargo. Se um dia vierem vagas quaisquer, o endereço deixou de filtrar.
  for (const vaga of resultado.vagas) {
    assert.ok(semelhancaDeCargo(vaga.titulo, 'analista de dados') > 0, `"${vaga.titulo}" não tem relação com o cargo buscado`);
  }
});

test('gupy: resposta em formato inesperado gera erro de formato', () => {
  assert.throws(
    () => interpretarBuscaGupy({ erro: 'mudou' }),
    (erro) => erro instanceof ErroColeta && erro.tipo === 'formato',
  );
});

test('gupy: ignora itens sem identificador, título ou link', () => {
  const resultado = interpretarBuscaGupy({
    data: [
      { id: 1, name: 'Vaga boa', jobUrl: 'https://x.gupy.io/job/1' },
      { id: 2, name: 'Sem link' },
      { name: 'Sem id', jobUrl: 'https://x.gupy.io/job/3' },
    ],
    pagination: { total: 3, offset: 0, limit: 12 },
  });
  assert.deepEqual(resultado.vagas.map((v) => v.idExterno), ['1']);
  assert.equal(resultado.temMais, false);
});

test('vagas: monta a URL de busca a partir do termo', () => {
  assert.equal(montarUrlBuscaVagas({ termo: 'Analista de Dados' }), 'https://www.vagas.com.br/vagas-de-analista-de-dados');
  assert.equal(
    montarUrlBuscaVagas({ termo: 'Gestão de Projetos', pagina: 2 }),
    'https://www.vagas.com.br/vagas-de-gestao-de-projetos?pagina=2',
  );
  assert.throws(() => montarUrlBuscaVagas({ termo: '  ' }), ErroColeta);
});

test('vagas: lê todos os campos de um item da lista', () => {
  // A mesma estrutura da página do site, com dados inventados.
  const html = `<ul><li class="vaga odd ">
    <header><div class="informacoes-header">
      <h2 class="cargo"><a class="link-detalhes-vaga" data-id-vaga="901" title="Analista de Padaria III" id="v901" href="/vagas/v901/analista-de-padaria-iii">
        <mark>Analista</mark> de Padaria III
      </a></h2>
      <span class="emprVaga">
        Padaria Exemplo
      </span>
      <div class="nivelQtdVagas"><span class="nivelVaga"> Sênior </span></div>
    </div></header>
    <div class="detalhes"><p>Descrição: Cuidar dos <mark>pães</mark>, de segunda a sexta com um dia de Home office</p></div>
    <footer>
      <div class="vaga-local"><i class="bx bx-map"></i>
        Recife / PE
        <div class="tooltip-place" role="tooltip"><div class="tooltip-text"><div>A empresa aceita candidaturas de Recife e cidades próximas</div></div></div>
      </div>
      <span class="data-publicacao"><i class="bx bx-time-five"></i>07/12/2026</span>
    </footer>
  </li></ul>`;
  assert.deepEqual(interpretarBuscaVagas(html).vagas, [
    {
      plataforma: 'vagas',
      idExterno: '901',
      url: 'https://www.vagas.com.br/vagas/v901/analista-de-padaria-iii',
      titulo: 'Analista de Padaria III',
      empresa: 'Padaria Exemplo',
      local: 'Recife / PE',
      // Um dia por semana em casa é híbrido, não remoto.
      modalidade: 'hibrido',
      nivel: 'Sênior',
      publicadaEm: '2026-12-07',
      prazo: null,
      salario: null,
      resumo: 'Descrição: Cuidar dos pães, de segunda a sexta com um dia de Home office',
      descricao: null,
    },
  ]);
});

test('vagas: interpreta a página de busca gravada', comGravacoes, () => {
  const pagina = fixture('vagas_busca.html');
  const resultado = interpretarBuscaVagas(pagina);
  assert.equal(resultado.vagas.length, 40);
  assert.equal(resultado.temMais, true);

  const ids = new Set(resultado.vagas.map((v) => v.idExterno));
  assert.deepEqual([...ids], [...pagina.matchAll(/data-id-vaga="(\d+)"/g)].map((achado) => achado[1]), 'todas as vagas, na ordem da página');
  for (const vaga of resultado.vagas) {
    assert.match(vaga.url, /^https:\/\/www\.vagas\.com\.br\/vagas\/v\d+\//);
    assert.ok(vaga.empresa.length > 0);
    assert.match(vaga.publicadaEm ?? '', /^\d{4}-\d{2}-\d{2}$/, `data não reconhecida em ${vaga.idExterno}`);
    assert.doesNotMatch(vaga.local ?? '', /aceita candidaturas/);
    assert.ok((vaga.resumo ?? '').length > 0, `sem resumo em ${vaga.idExterno}`);
  }
});

test('vagas: "Localização não informada" vira local vazio', () => {
  const html = `<ul><li class="vaga odd ">
    <a class="link-detalhes-vaga" data-id-vaga="1" title="Gerente de Projetos" href="/vagas/v1/gerente-de-projetos">Gerente</a>
    <span class="emprVaga">Empresa X</span>
    <div class="vaga-local">Localização não informada</div>
    <span class="data-publicacao">11/12/2026</span>
  </li></ul>`;
  const [vaga] = interpretarBuscaVagas(html).vagas;
  assert.equal(vaga.local, null);
  assert.equal(vaga.empresa, 'Empresa X');
});

test('vagas: página sem resultados devolve lista vazia', () => {
  const resultado = interpretarBuscaVagas('<html><body><p>Nenhuma vaga encontrada</p></body></html>');
  assert.deepEqual(resultado, { vagas: [], total: null, temMais: false });
});

test('vagas: completa a vaga com a página de detalhe gravada', comGravacoes, () => {
  const [resumida] = interpretarBuscaVagas(fixture('vagas_busca.html')).vagas;
  const completa = interpretarDetalheVagas(fixture('vagas_detalhe.html'), resumida);

  for (const campo of ['idExterno', 'empresa', 'local', 'publicadaEm'] as const) assert.equal(completa[campo], resumida[campo], campo);
  assert.ok((completa.prazo ?? '') > (completa.publicadaEm ?? ''), 'o prazo vem depois da publicação');
  assert.equal(completa.salario, null, '"a combinar" não conta como salário informado');
  assert.ok((completa.descricao ?? '').length > 3000);
  assert.doesNotMatch(completa.descricao ?? '', /<\/?[a-z][^>]*>/i);
});

test('vagas: página de detalhe sem dados estruturados gera erro de formato', comGravacoes, () => {
  const [resumida] = interpretarBuscaVagas(fixture('vagas_busca.html')).vagas;
  assert.throws(
    () => interpretarDetalheVagas('<html><body>layout novo</body></html>', resumida),
    (erro) => erro instanceof ErroColeta && erro.tipo === 'formato',
  );
});

test('texto: interpreta os formatos de data dos sites', () => {
  const agora = new Date(2026, 11, 22, 9, 0, 0);
  assert.equal(interpretarData('07/12/2026', agora), '2026-12-07');
  assert.equal(interpretarData('Publicada em 7/1/2027', agora), '2027-01-07');
  assert.equal(interpretarData('2026-12-22T11:48:54.223Z', agora), '2026-12-22');
  assert.equal(interpretarData('Hoje', agora), '2026-12-22');
  assert.equal(interpretarData('Ontem', agora), '2026-12-21');
  assert.equal(interpretarData('Há 3 dias', agora), '2026-12-19');
  assert.equal(interpretarData('Há 25 dias', agora), '2026-11-27');
  assert.equal(interpretarData('em breve', agora), null);
  assert.equal(interpretarData(null, agora), null);
});

test('texto: limpa entidades, espaços e gera slug', () => {
  assert.equal(limparTexto('  Gest&atilde;o&nbsp;de   Projetos &amp; Pessoas\n'), 'Gestão de Projetos & Pessoas');
  assert.equal(limparTexto('   '), null);
  assert.equal(paraSlug('  Gestão de Projetos (Sênior) '), 'gestao-de-projetos-senior');
});

test('texto: estima a modalidade sem supor presencial', () => {
  assert.equal(inferirModalidade('Analista de Dados', 'Atuação em modelo híbrido, 3x por semana'), 'hibrido');
  assert.equal(inferirModalidade('Desenvolvedor - 100% Home Office'), 'remoto');
  assert.equal(inferirModalidade('Analista', 'Trabalho remoto'), 'remoto');
  assert.equal(inferirModalidade('Auxiliar', 'Trabalho presencial em Goiânia'), 'presencial');
  assert.equal(inferirModalidade('Analista', 'Sem menção ao local de trabalho'), null);
});

test('texto: a modalidade ignora negações e usos de "remoto" que não falam do regime', () => {
  assert.equal(inferirModalidade('Atuação 100% presencial em Cuiabá. Não trabalhamos com home office.'), 'presencial');
  assert.equal(inferirModalidade('Vaga presencial. Prestar suporte remoto e presencial aos usuários das filiais.'), 'presencial');
  assert.equal(inferirModalidade('Modelo presencial (não é híbrido nem remoto).'), 'presencial');
  assert.equal(inferirModalidade('Operador', 'Controle remoto de drones e acesso remoto a servidores'), null);
  assert.equal(inferirModalidade('Trabalho remoto, sem necessidade de ida ao escritório.'), 'remoto');
  // Dois regimes citados sem dizer qual vale: melhor não classificar do que esconder a vaga de alguém.
  assert.equal(inferirModalidade('Pode ser remoto ou presencial, a combinar.'), null);
  assert.equal(inferirModalidade('Modelo híbrido: dois dias presenciais e três remotos.'), 'hibrido');
  // A negação também aparece depois do termo.
  assert.equal(inferirModalidade('Regime: CLT. Home office: não.'), null);
  assert.equal(inferirModalidade('Atuação presencial. Trabalho remoto não é permitido.'), 'presencial');
  // "Auxílio home office" é um benefício: não diz se a vaga é remota ou híbrida.
  assert.equal(inferirModalidade('Benefícios: vale-refeição e auxílio home office.'), null);
  assert.equal(inferirModalidade('Trabalho remoto. Não exigimos experiência anterior.'), 'remoto');
});

test('texto: a negação alcança a enumeração inteira, e a que vem depois do termo vale primeiro', () => {
  assert.equal(inferirModalidade('Vaga 100% presencial. Não trabalhamos com home office ou híbrido.'), 'presencial');
  assert.equal(inferirModalidade('Trabalho presencial; não há opção de remoto/híbrido.'), 'presencial');
  assert.equal(inferirModalidade('Presencial. Sem possibilidade de remoto, híbrido ou home office.'), 'presencial');
  assert.equal(inferirModalidade('Vaga 100% remota. Não temos modelo presencial ou híbrido.'), 'remoto');
  assert.equal(inferirModalidade('Atuação na sede da empresa. Não é híbrido ou remoto.'), null);
  // Só com vírgula não há enumeração: o segundo regime é afirmado.
  assert.equal(inferirModalidade('Não é remoto, presencial em São Paulo.'), 'presencial');
  assert.equal(inferirModalidade('Vaga presencial. Não é home office e sim presencial.'), 'presencial');

  // O "não" pertence ao termo que vem antes dele.
  assert.equal(inferirModalidade('Remoto: não | Presencial: sim'), 'presencial');
  assert.equal(inferirModalidade('Trabalho remoto não é permitido nesta vaga presencial.'), 'presencial');
  assert.equal(inferirModalidade('O trabalho remoto não está disponível para esta vaga presencial em Campinas.'), 'presencial');
  assert.equal(inferirModalidade('Home office: não temos.'), null);
  assert.equal(inferirModalidade('Home office: não disponível. Atuação presencial.'), 'presencial');
  assert.equal(inferirModalidade('Home office: não disponível para esta vaga presencial.'), 'presencial');
  assert.equal(inferirModalidade('Modalidade: Presencial | Remoto: não | Híbrido: não'), 'presencial');
  assert.equal(inferirModalidade('Presencial: não | Remoto: sim'), 'remoto');
  assert.equal(inferirModalidade('Vaga presencial: não temos home office.'), 'presencial');

  // Depois dos dois-pontos o "não" também pode negar o regime seguinte ("não há atuação
  // presencial"). Sem como saber de quem ele é, nenhum rótulo: o errado esconderia a vaga.
  assert.equal(inferirModalidade('Trabalho remoto: não há atuação presencial em nenhum momento.'), null);
  assert.equal(inferirModalidade('Home office: não temos nesta vaga presencial.'), null);
});

test('texto: frase que afirma o trabalho em casa com "não" ou "sem" não é negação', () => {
  assert.equal(
    inferirModalidade('Home office: não é necessário comparecer à empresa. Integração presencial no primeiro dia.'),
    'remoto',
  );
  assert.equal(
    inferirModalidade('Trabalho remoto: não há necessidade de ir ao escritório. Encontros presenciais apenas no onboarding.'),
    'remoto',
  );
  assert.equal(
    inferirModalidade('Não perca essa oportunidade de trabalho remoto. Treinamento presencial na primeira semana.'),
    'remoto',
  );
  assert.equal(inferirModalidade('Trabalhe sem sair de casa em regime home office. Retirada presencial do equipamento.'), 'remoto');
  assert.equal(inferirModalidade('Não fique de fora dessa: vaga presencial em Goiânia'), 'presencial');
  // O "sem" do título não nega o regime citado no resumo.
  assert.equal(inferirModalidade('Estágio sem experiência', 'Trabalho remoto com bolsa auxílio'), 'remoto');
  // Quem "não precisa ir" deixa de ir ao presencial: a menção a ele continua negada.
  assert.equal(inferirModalidade('Vaga remota, não precisa ir presencial.'), 'remoto');
  assert.equal(inferirModalidade('Não é necessário ir ao presencial.'), null);
});

test('texto: parte da semana em casa é híbrido; tecnologia "híbrida" e evento presencial não decidem', () => {
  assert.equal(inferirModalidade('Local de trabalho: Centro - de segunda a sexta com um dia de home office'), 'hibrido');
  assert.equal(inferirModalidade('Trabalho presencial com 2x por semana em home office.'), 'hibrido');
  // A semana inteira em casa é remoto, e nem todo número fala da semana.
  assert.equal(inferirModalidade('5 dias de home office por semana.'), 'remoto');
  assert.equal(inferirModalidade('Contrato de 90 dias remoto.'), 'remoto');

  assert.equal(inferirModalidade('Experiência com nuvem híbrida (Azure e on-premises). Atuação 100% remota.'), 'remoto');
  assert.equal(inferirModalidade('Desenvolvimento de aplicativos híbridos com Ionic. Trabalho presencial em Curitiba.'), 'presencial');
  assert.equal(inferirModalidade('Vivência com metodologias ágeis e híbridas. Trabalho presencial.'), 'presencial');
  // "Ambiente híbrido" também é como se descreve o regime.
  assert.equal(inferirModalidade('Trabalhamos em ambiente híbrido: 3 dias presenciais no escritório.'), 'hibrido');

  assert.equal(inferirModalidade('Escola de padeiros (treinamentos presenciais/online para toda a equipe).'), null);
  assert.equal(inferirModalidade('Reunião presencial 1x na semana. Residir em São Paulo.'), null);
  // A enumeração sai junto com o evento; "atendimento" é tarefa, e continua sem decidir.
  assert.equal(inferirModalidade('Entrevistas presenciais ou remotas.'), null);
  assert.equal(inferirModalidade('Treinamentos presenciais e remotos ao longo do ano.'), null);
  assert.equal(inferirModalidade('Atendimento presencial e remoto aos usuários.'), null);
  assert.equal(inferirModalidade('Vaga remota. Treinamento presencial em São Paulo na primeira semana.'), 'remoto');
});

test('texto: a modalidade não junta o fim de uma linha com o começo da seguinte', () => {
  // Na descrição cada item da ficha fica em uma linha: o "não" responde só à linha dele, e o
  // regime da linha de baixo é afirmado.
  assert.equal(inferirModalidade('Home office: não\nAtuação 100% presencial na sede'), 'presencial');
  assert.equal(inferirModalidade('Trabalho remoto: não\nModelo híbrido, 3 dias no escritório'), 'hibrido');
  assert.equal(inferirModalidade('Regime: CLT\nHome office: não\n\nTrabalho presencial em Campinas'), 'presencial');
  // Na mesma linha a oração continua sem dono certo.
  assert.equal(inferirModalidade('Regime: CLT\nHome office: não temos nesta vaga presencial\nSalário a combinar'), null);

  // O número que fecha uma linha não conta os dias em casa da linha seguinte.
  assert.equal(inferirModalidade('Duração do treinamento: 2 dias\nHome office: sim'), 'remoto');
  assert.equal(inferirModalidade('Contrato temporário de 3 dias\nRemoto'), 'remoto');
  assert.equal(inferirModalidade('Benefícios:\n1 dia de home office\nVale-refeição'), 'hibrido');
});

test('texto: no singular e sem concordância com a palavra anterior, o regime é o da vaga', () => {
  // O regime vem logo depois do cargo, que termina em palavra das listas de tecnologia e de evento.
  assert.equal(inferirModalidade('Analista de Infraestrutura Híbrido', 'Atuação presencial 3x por semana.'), 'hibrido');
  assert.equal(inferirModalidade('Arquiteto de Soluções Híbrido'), 'hibrido');
  assert.equal(inferirModalidade('Desenvolvedor de Integração Remoto'), 'remoto');
  assert.equal(inferirModalidade('Analista de Eventos Presencial'), 'presencial');
  // Com concordância, tecnologia e evento continuam sem decidir.
  assert.equal(inferirModalidade('Experiência com infraestrutura híbrida e soluções híbridas. Atuação presencial.'), 'presencial');
  assert.equal(inferirModalidade('Abordagem ágil ou híbrida de projetos. Trabalho presencial.'), 'presencial');
  assert.equal(inferirModalidade('Integrações remotas via API. Vaga presencial.'), 'presencial');
  assert.equal(inferirModalidade('Organização de eventos presenciais. Vaga remota.'), 'remoto');
  // No plural o adjetivo não é o regime da vaga, e pode concordar com uma palavra anterior.
  assert.equal(inferirModalidade('Experiência com arquiteturas de nuvem híbridas. Atuação 100% remota.'), 'remoto');
  assert.equal(inferirModalidade('Vivência com soluções de cloud híbridas. Trabalho presencial em Curitiba.'), 'presencial');
  assert.equal(inferirModalidade('Vaga remota. Sessões de treinamento presenciais uma vez por ano.'), 'remoto');
  assert.equal(inferirModalidade('Integração e treinamento presenciais na primeira semana.'), null);
});

test('vagas: a modalidade segue as linhas da descrição e o regime escrito no título', comGravacoes, () => {
  const dados = JSON.stringify({ '@type': 'JobPosting', description: 'x', datePosted: '2026-12-20' });
  const pagina = (corpo: string) =>
    `<html><head><script type="application/ld+json">${dados}</script></head><body><div data-testid="JobDescription">${corpo}</div></body></html>`;

  // O título desta vaga não cita regime: quem decide é a descrição, com um item por linha.
  const [semRegimeNoTitulo] = interpretarBuscaVagas(fixture('vagas_busca.html')).vagas;
  const modalidadeDe = (corpo: string) => interpretarDetalheVagas(pagina(corpo), semRegimeNoTitulo).modalidade;
  assert.equal(modalidadeDe('<ul><li>Regime: CLT</li><li>Home office: não</li><li>Atuação 100% presencial na sede</li></ul>'), 'presencial');
  assert.equal(modalidadeDe('<p>Trabalho remoto: não<br>Modelo híbrido, 3 dias no escritório</p>'), 'hibrido');
  assert.equal(modalidadeDe('<p>Duração do treinamento: 2 dias</p><p>Home office: Sim</p>'), 'remoto');

  const listagem = (titulo: string, resumo: string) => `<ul><li class="vaga">
    <a class="link-detalhes-vaga" data-id-vaga="7" title="${titulo}" href="/vagas/v7/x">${titulo}</a>
    <span class="emprVaga">Empresa X</span>
    <div class="detalhes"><p>${resumo}</p></div>
    <span class="data-publicacao">20/12/2026</span>
  </li></ul>`;
  // Na listagem o título e o resumo são lidos juntos, e dois regimes citados deixam a vaga sem
  // rótulo; na página da vaga o título decide.
  const casos = [
    ['Analista de Infraestrutura Híbrido', 'Atuação presencial 3x por semana em nosso escritório da Paulista.', 'hibrido', 'hibrido'],
    ['Arquiteto de Soluções Híbrido', 'Experiência com AWS e Azure. Requisitos: SQL.', 'hibrido', 'hibrido'],
    ['Analista de Eventos Presencial', 'Apoio à organização de feiras. Possibilidade de home office eventual.', null, 'presencial'],
    ['Desenvolvedor de Integração Remoto', 'Integrações via API REST, com visita presencial ao cliente.', null, 'remoto'],
  ] as const;
  for (const [titulo, texto, naListagem, naPaginaDaVaga] of casos) {
    const [resumida] = interpretarBuscaVagas(listagem(titulo, texto)).vagas;
    assert.equal(resumida.modalidade, naListagem, `listagem de "${titulo}"`);
    assert.equal(interpretarDetalheVagas(pagina(`<p>${texto}</p>`), resumida).modalidade, naPaginaDaVaga, `página de "${titulo}"`);
  }
});

test('vagas: campos em formato inesperado nos dados da página não derrubam a leitura', comGravacoes, async () => {
  const [vaga] = interpretarBuscaVagas(fixture('vagas_busca.html')).vagas;
  const html = `<html><head><script type="application/ld+json">${JSON.stringify({
    '@type': 'JobPosting',
    description: ['texto', 'em lista'],
    datePosted: 20261207,
    hiringOrganization: { name: ['Empresa'] },
    jobLocation: { address: { addressLocality: 123 } },
  })}</script></head><body><div data-testid="JobDescription"><p>Requisitos: SQL e Excel.</p></div></body></html>`;
  const completa = interpretarDetalheVagas(html, vaga);
  assert.equal(completa.descricao, 'Requisitos: SQL e Excel.');
  assert.equal(completa.empresa, vaga.empresa, 'o campo estranho é ignorado e vale o da listagem');
  assert.equal(completa.publicadaEm, vaga.publicadaEm);

  assert.equal(limparTexto(42 as never), null);
  assert.equal(limparTextoLongo(['a'] as never), null);
  assert.equal(interpretarData(20261207 as never), null);

  // Sem descrição em lugar nenhum, a falha é desta página: erro de formato, que o motor sabe tratar.
  const adaptador = criarAdaptadorVagas({
    obterTexto: async () => '<html><body>nada</body></html>',
    obterJson: async () => ({}) as never,
    enviarJson: async () => ({ status: 200, texto: '', cabecalho: () => null }),
  });
  await assert.rejects(adaptador.detalhar(vaga), (erro) => erro instanceof ErroColeta && erro.tipo === 'formato');
});

test('gupy: separa os títulos das seções e os itens das listas, que chegam colados', () => {
  const bruta =
    'Somos uma empresa de tecnologia.Venha crescer com a gente!\n\nResponsabilidades e atribuições\nCriar relatórios;Apoiar a equipe;Documentar processos.' +
    '\n\nRequisitos e qualificaçõesEnsino superior;Excel avançado;Experiência com Node.JS e .NET.\n\nInformações adicionaisVale refeição;Plano de saúde.';
  assert.equal(
    estruturarDescricaoGupy(bruta),
    [
      'Somos uma empresa de tecnologia.',
      'Venha crescer com a gente!',
      '',
      'Responsabilidades e atribuições',
      '• Criar relatórios',
      '• Apoiar a equipe',
      '• Documentar processos.',
      '',
      'Requisitos e qualificações',
      '• Ensino superior',
      '• Excel avançado',
      '• Experiência com Node.JS e .NET.',
      '',
      'Informações adicionais',
      '• Vale refeição',
      '• Plano de saúde.',
    ].join('\n'),
  );

  // No meio de uma frase, o mesmo texto não é título.
  const frase = 'Você terá responsabilidades e atribuições variadas. As Responsabilidades e atribuições do cargo mudam com o tempo.';
  assert.equal(estruturarDescricaoGupy(frase), frase);
  assert.equal(estruturarDescricaoGupy('  '), null);
});

test('gupy: nas descrições gravadas, cada seção fica em uma linha própria', comGravacoes, () => {
  const { vagas } = interpretarBuscaGupy(JSON.parse(fixture('gupy_busca.json')));
  let comAsTres = 0;
  for (const vaga of vagas) {
    const descricao = vaga.descricao ?? '';
    const linhas = descricao.split('\n');
    // Nem todo anúncio preenche "Informações adicionais"; as duas primeiras seções sempre vêm.
    for (const secao of ['Responsabilidades e atribuições', 'Requisitos e qualificações']) {
      assert.ok(linhas.includes(secao), `"${secao}" deveria estar em uma linha própria em "${vaga.titulo}"`);
    }
    if (descricao.includes('Informações adicionais')) {
      assert.ok(linhas.includes('Informações adicionais'), `"Informações adicionais" deveria estar em uma linha própria em "${vaga.titulo}"`);
      comAsTres++;
    }
    assert.ok(!/&[a-z]+;/.test(vaga.descricao ?? ''), 'não deve sobrar entidade HTML');
  }
  assert.ok(comAsTres >= vagas.length / 2, 'a maioria dos anúncios traz as três seções');
});

test('vagas: a descrição mantém parágrafos e listas, e os benefícios vêm em seção própria', comGravacoes, () => {
  const [vaga] = interpretarBuscaVagas(fixture('vagas_busca.html')).vagas;
  assert.ok(vaga);
  const completa = interpretarDetalheVagas(fixture('vagas_detalhe.html'), vaga);
  const linhas = (completa.descricao ?? '').split('\n');

  assert.ok(linhas.length > 30, 'a descrição deve ter uma linha por parágrafo ou item');
  assert.ok(!linhas[0]?.startsWith('Descrição'), 'o rótulo "Descrição:" do site não faz parte do texto');
  assert.ok(linhas.includes('Responsabilidades:'));
  assert.ok(linhas.includes('O QUE BUSCAMOS:'));
  assert.ok(linhas.every((linha) => !/<[a-z]/i.test(linha)), 'não deve sobrar marcação HTML');

  const inicioDosBeneficios = linhas.lastIndexOf('Benefícios');
  assert.ok(inicioDosBeneficios > 0);
  assert.ok(linhas.slice(inicioDosBeneficios + 1).includes('• Assistência médica'));
});

test('vagas: sem o bloco da página, usa o texto dos dados estruturados', comGravacoes, () => {
  const [vaga] = interpretarBuscaVagas(fixture('vagas_busca.html')).vagas;
  assert.ok(vaga);
  const html =
    '<html><body><script type="application/ld+json">' +
    JSON.stringify({ '@type': 'JobPosting', description: 'Descrição: Vaga para analista.Requisitos:SQL e Excel.', datePosted: '2026-12-01' }) +
    '</script></body></html>';
  const completa = interpretarDetalheVagas(html, vaga);
  assert.equal(completa.descricao, 'Vaga para analista.\nRequisitos:\nSQL e Excel.');
});

test('texto: limpeza que preserva as quebras de linha', () => {
  assert.equal(limparTextoLongo('  Primeira&nbsp;linha  \r\n\r\n\n\n  Segunda \t linha  '), 'Primeira linha\n\nSegunda linha');
  assert.equal(limparTextoLongo(' \n '), null);
  assert.equal(limparTextoLongo(null), null);
});

test('texto: separa frases e itens colados sem quebrar siglas', () => {
  assert.equal(separarFrasesColadas('Atuamos em São Paulo.Listada na B3.'), 'Atuamos em São Paulo.\nListada na B3.');
  assert.equal(separarFrasesColadas('Quem somos?A empresa nasceu em 2010!Hoje temos mil pessoas'), 'Quem somos?\nA empresa nasceu em 2010!\nHoje temos mil pessoas');
  assert.equal(separarFrasesColadas('Experiência com Node.JS, ASP.NET e Vue.js.'), 'Experiência com Node.JS, ASP.NET e Vue.js.');
  assert.equal(separarFrasesColadas('Experiência com Node.Js, Vue.Js e Asp.Net Core.'), 'Experiência com Node.Js, Vue.Js e Asp.Net Core.');
  assert.equal(separarFrasesColadas('Mestrado ou Ph.D em Estatística. Contato: rh@empresa.com.Br'), 'Mestrado ou Ph.D em Estatística. Contato: rh@empresa.com.Br');
  assert.equal(separarFrasesColadas('Relação 1:N entre as tabelas.Network e segurança.'), 'Relação 1:N entre as tabelas.\nNetwork e segurança.');
  assert.equal(separarFrasesColadas('Frases normais. Com espaço. Ficam iguais.'), 'Frases normais. Com espaço. Ficam iguais.');

  assert.equal(separarItensColados('Excel avançado;Power BI;SQL.'), '• Excel avançado\n• Power BI\n• SQL.');
  assert.equal(separarItensColados('Uma frase; com ponto e vírgula normal.'), 'Uma frase; com ponto e vírgula normal.');
});

test('texto: item que já traz marcador não ganha outro, e o título da lista fica na linha dele', () => {
  assert.equal(
    separarItensColados('Você vai ter:- Vale Refeição (R$ 30,00);- Auxílio Creche;- Vale Transporte'),
    'Você vai ter:\n• Vale Refeição (R$ 30,00)\n• Auxílio Creche\n• Vale Transporte',
  );
  // Com espaço depois do ponto e vírgula, o marcador é o que indica um item novo.
  assert.equal(
    separarItensColados('Benefícios:- Pão quente;- Auxílio Creche; - Curso de confeitaria;- Vale Transporte'),
    'Benefícios:\n• Pão quente\n• Auxílio Creche\n• Curso de confeitaria\n• Vale Transporte',
  );
  assert.equal(separarItensColados('- Vale Transporte; - Plano de Saúde; - Gympass'), '• Vale Transporte\n• Plano de Saúde\n• Gympass');
  // Hífen que não é marcador, e dois-pontos que não são título de lista.
  assert.equal(separarItensColados('Atuar com vendas; -5% de comissão'), 'Atuar com vendas; -5% de comissão');
  assert.equal(separarItensColados('Seg-Sex: 08-18;Sábado: 08-12'), '• Seg-Sex: 08-18\n• Sábado: 08-12');
  assert.equal(separarItensColados('Idiomas: inglês;espanhol'), '• Idiomas: inglês\n• espanhol');

});

test('gupy: nas descrições gravadas, cada item da lista fica em uma linha, com um marcador só', comGravacoes, () => {
  const gravada = JSON.parse(fixture('gupy_busca.json')) as { data: Array<{ id: number; description: string }> };
  const { vagas } = interpretarBuscaGupy(gravada);
  // Um dos anúncios separa os itens com ";- " e cola o título ao primeiro.
  const colado = gravada.data.find((item) => /:\s*- [^;]+;\s*- /.test(item.description));
  assert.ok(colado, 'a gravação não tem mais um anúncio com itens colados');
  const linhas = (vagas.find((v) => v.idExterno === String(colado.id))?.descricao ?? '').split('\n');
  assert.ok(linhas.some((linha, indice) => linha.endsWith(':') && linhas[indice + 1]?.startsWith('• ')), 'o título fica na linha dele');
  assert.ok(!linhas.some((linha) => /;\s*- /.test(linha)), 'sobraram itens colados');
  for (const vaga of vagas) {
    const comDoisMarcadores = (vaga.descricao ?? '').split('\n').filter((linha) => /^• [-–—•·*]\s/.test(linha));
    assert.deepEqual(comDoisMarcadores, [], `item com dois marcadores em ${vaga.idExterno}`);
  }
});

test('vagas: cargo sem letras nem números fica sem resultados, sem consultar o site', async () => {
  let consultas = 0;
  const http = {
    obterTexto: async () => {
      consultas++;
      return '';
    },
    obterJson: async <T>() => ({}) as T,
    enviarJson: async () => ({ status: 200, texto: '', cabecalho: () => null }),
  };
  const resultado = await criarAdaptadorVagas(http).buscar({ termo: '---' });
  assert.deepEqual(resultado, { vagas: [], total: 0, temMais: false });
  assert.equal(consultas, 0);
});
