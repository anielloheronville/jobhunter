// Testes do repositório: o que as listas mostram (perfil, prazo e vagas coladas), a junção de vagas
// pela chave, pelo link e pelo texto, e `apagarTudo`, o apagamento completo dos dados usado pelo "Esqueci minha senha".

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { Adaptador, Plataforma, Vaga } from '../core/adapters/tipos.ts';
import { criarAcesso } from '../core/acesso.ts';
import { abrirBanco } from '../core/database/banco.ts';
import type { Banco } from '../core/database/banco.ts';
import { mesmoAnuncio } from '../core/database/deduplicacao.ts';
import { criarRepositorio } from '../core/database/repositorio.ts';
import type { PerfilBusca } from '../core/dominio.ts';
import { criarMotor } from '../core/motor.ts';
import { DICIONARIO_DE_TESTE } from './apoio.ts';

const AGORA = '2026-12-22T13:00:00.000Z';

/** Texto que só existe nos dados gravados pelo teste: se sobrar no arquivo, dá para achar. */
const MARCA = 'TEXTO-QUE-NAO-PODE-SOBRAR';

function vaga(plataforma: Plataforma, idExterno: string, mudancas: Partial<Vaga> = {}): Vaga {
  return {
    plataforma,
    idExterno,
    url: plataforma === 'gupy' ? `https://empresa.gupy.io/job/${idExterno}` : `https://www.vagas.com.br/vagas/v${idExterno}/x`,
    titulo: 'Analista de Dados',
    empresa: `Empresa ${idExterno}`,
    // Na Himalayas toda vaga é remota, e o local, quando vem, são países.
    local: plataforma === 'himalayas' ? null : 'São Paulo / SP',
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

const tabelasDe = (banco: Banco): string[] =>
  (banco.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as unknown as Array<{ name: string }>).map(
    (tabela) => tabela.name,
  );

const linhasDe = (banco: Banco, tabela: string): number =>
  (banco.prepare(`SELECT COUNT(*) AS n FROM "${tabela}"`).get() as { n: number }).n;

/** Põe ao menos uma linha em cada tabela do app. */
function preencher(banco: Banco, repositorio: ReturnType<typeof criarRepositorio>, quantasVagas = 3): void {
  for (let numero = 1; numero <= quantasVagas; numero++) {
    const { id } = repositorio.registrarVaga(
      vaga('gupy', String(numero), { titulo: `${MARCA} vaga ${numero}`, descricao: `${MARCA} descrição `.repeat(40) }),
      AGORA,
    );
    repositorio.criarAlerta(id, 90, AGORA);
  }
  repositorio.concluirExecucao(repositorio.iniciarExecucao(AGORA), AGORA, quantasVagas, quantasVagas, 'ok');
  repositorio.definirConector('vagas', 'suspenso', `${MARCA} recusou as consultas`, AGORA);
  repositorio.gravarDocumento('curriculo', { nomeArquivo: 'curriculo.pdf', texto: `${MARCA} currículo `.repeat(400) });
  repositorio.gravarDocumento('configuracoes', { primeiroUsoConcluido: true, iniciarComWindows: true });
  repositorio.gravarDocumento('perfil', { cargos: [`${MARCA} cargo`] });
}

const PERFIL_LIVRE: PerfilBusca = { cargos: [], obrigatorias: [], excluir: [], modalidades: [], plataformas: [] };

test('prazo vencido: tira da vista só a vaga que veio apenas da Himalayas e que a pessoa não guardou', () => {
  const repositorio = criarRepositorio(abrirBanco(':memory:'));
  const registrar = (plataforma: Plataforma, id: string, prazo: string | null, empresa = `${plataforma} ${id}`) =>
    repositorio.registrarVaga(vaga(plataforma, id, { empresa, prazo }), AGORA).id;
  const ids = {
    vencida: registrar('himalayas', '1', '2026-12-21'),
    venceHoje: registrar('himalayas', '2', '2026-12-22'),
    semPrazo: registrar('himalayas', '3', null),
    salva: registrar('himalayas', '4', '2026-12-21'),
    candidatada: registrar('himalayas', '5', '2026-12-21'),
    ignorada: registrar('himalayas', '6', '2026-12-21'),
    gupy: registrar('gupy', '7', '2026-12-21'),
    vagas: registrar('vagas', '8', '2026-12-21'),
    nasDuas: registrar('himalayas', '9', '2026-12-21', 'Nas duas'),
  };
  assert.equal(repositorio.registrarVaga(vaga('gupy', '10', { empresa: 'Nas duas', local: null }), AGORA).id, ids.nasDuas);
  repositorio.definirStatus(ids.salva, 'salva');
  repositorio.definirStatus(ids.candidatada, 'candidatado');
  repositorio.definirStatus(ids.ignorada, 'ignorada');
  for (const id of Object.values(ids)) repositorio.criarAlerta(id, 90, AGORA);

  const visiveisEm = (hoje: string) => {
    const visao = { perfil: PERFIL_LIVRE, hoje };
    const listadas = repositorio.listarVagas({ status: ['nova', 'visualizada', 'salva', 'candidatado', 'ignorada'] }, visao).map((v) => v.id);
    // Lista, alertas e contagens usam a mesma regra.
    assert.deepEqual(repositorio.listarAlertas(visao).map((a) => a.vaga.id).sort(), [...listadas].sort());
    assert.equal(repositorio.contarAlertasNaoLidos(visao), listadas.length);
    assert.equal(repositorio.contarVisiveis(Object.values(ids), visao), listadas.length);
    return listadas.sort((a, b) => a - b);
  };
  const semAsVencidas = Object.values(ids).filter((id) => id !== ids.vencida && id !== ids.ignorada);
  assert.deepEqual(visiveisEm('2026-12-21'), Object.values(ids), 'no último dia do prazo a vaga ainda aparece');
  assert.deepEqual(visiveisEm('2026-12-22'), semAsVencidas);
  assert.deepEqual(visiveisEm('2026-12-23'), semAsVencidas.filter((id) => id !== ids.venceHoje));
});

test('prazo: só a vaga exclusiva da Himalayas troca o prazo pelo mais recente', () => {
  const repositorio = criarRepositorio(abrirBanco(':memory:'));
  const registrar = (plataforma: Plataforma, id: string, empresa: string, prazo: string) =>
    repositorio.registrarVaga(vaga(plataforma, id, { empresa, prazo, local: null }), AGORA).id;
  const renovada = registrar('himalayas', '1', 'Alfa', '2026-12-21');
  registrar('himalayas', '1', 'Alfa', '2027-01-15');
  assert.equal(repositorio.obterVaga(renovada)?.prazo, '2027-01-15');

  const deOutra = registrar('gupy', '2', 'Beta', '2026-12-21');
  registrar('gupy', '2', 'Beta', '2027-01-15');
  assert.equal(registrar('himalayas', '3', 'Beta', '2027-02-15'), deOutra);
  assert.equal(repositorio.obterVaga(deOutra)?.prazo, '2026-12-21');
});

test('prazo: o dia em que o anúncio da Himalayas sai do ar não vira prazo da vaga que outra plataforma também traz', () => {
  const daHimalayas = vaga('himalayas', '1', { empresa: 'Acme', prazo: '2026-12-25' });
  for (const [prazoDaEmpresa, esperado] of [[null, null], ['2027-01-31', '2027-01-31']] as const) {
    const daGupy = vaga('gupy', '1', { empresa: 'Acme', local: null, prazo: prazoDaEmpresa });
    for (const ordem of [[daHimalayas, daGupy], [daGupy, daHimalayas]]) {
      const repositorio = criarRepositorio(abrirBanco(':memory:'));
      const [id, outro] = ordem.map((anuncio) => repositorio.registrarVaga(anuncio, AGORA).id);
      assert.equal(outro, id);
      // As buscas seguintes trazem os dois anúncios de novo, e nada muda.
      for (const anuncio of [...ordem, ...ordem]) {
        repositorio.registrarVaga(anuncio, AGORA);
        assert.equal(repositorio.obterVaga(id)?.prazo, esperado, `${ordem[0].plataforma} primeiro`);
      }
    }
  }

  // A vaga colada não tem prazo próprio, e por isso não apaga o do anúncio.
  const repositorio = criarRepositorio(abrirBanco(':memory:'));
  const { id } = repositorio.registrarVaga(daHimalayas, AGORA);
  assert.equal(repositorio.registrarVaga(vaga('manual', 'a', { empresa: 'Acme', local: null, url: '' }), AGORA).id, id);
  assert.equal(repositorio.obterVaga(id)?.prazo, '2026-12-25');
});

test('Himalayas: os países de quem pode se candidatar não são a cidade da vaga', () => {
  const repositorio = criarRepositorio(abrirBanco(':memory:'));
  const { id } = repositorio.registrarVaga(vaga('gupy', '1', { empresa: 'Acme', local: null, modalidade: 'remoto' }), AGORA);
  const variosPaises = vaga('himalayas', '1', { empresa: 'Acme', local: 'Brasil, Portugal', modalidade: 'remoto' });
  assert.deepEqual(repositorio.registrarVaga(variosPaises, AGORA), { id, nova: false });
});

test('mesmo anúncio: cópias parciais ou com o rodapé da página são reconhecidas; textos parecidos e curtos, não', () => {
  const anuncio =
    'Buscamos pessoa para cuidar do caixa da loja. Atividades: atender clientes, receber pagamentos, conferir o troco e fechar o ' +
    'caixa no fim do dia. Requisitos: ensino médio completo, experiência com atendimento e disponibilidade aos sábados.';
  assert.equal(mesmoAnuncio(anuncio, anuncio.toUpperCase().replaceAll(' ', '  ')), true);
  assert.equal(mesmoAnuncio(`Início > Vagas > Caixa. Publicada há 3 dias. ${anuncio} Compartilhar. Vagas parecidas.`, anuncio), true);
  assert.equal(mesmoAnuncio(anuncio.slice(0, 200), anuncio), true);
  assert.equal(
    mesmoAnuncio(anuncio, 'Buscamos pessoa para a cozinha da loja. Atividades: preparar os pratos, lavar a louça, conferir o estoque e limpar o salão no fim do dia. Requisitos: ensino médio completo e experiência com cozinha.'),
    false,
  );
  // Poucas palavras em comum podem ser só a abertura padrão de uma empresa.
  assert.equal(mesmoAnuncio('Buscamos pessoa para cuidar do caixa da loja.', anuncio), false);
  assert.equal(mesmoAnuncio('', anuncio), false);
});

test('junção pelo texto: a vaga colada sem empresa ou cidade encontra a da plataforma, chegue ela antes ou depois', () => {
  const texto =
    'Cuidar dos relatórios da loja, apresentar os números à diretoria e manter os painéis em dia, com autonomia para propor ' +
    'melhorias. Requisitos: SQL, Python e Excel avançado, com vivência em indicadores de vendas.';
  const daGupy = vaga('gupy', '1', { empresa: 'Acme', descricao: texto });
  const semDados = vaga('manual', 'a', { empresa: 'Empresa não informada', local: null, url: '', descricao: `Vagas > Dados. ${texto}` });

  for (const ordem of [[daGupy, semDados], [semDados, daGupy]]) {
    const repositorio = criarRepositorio(abrirBanco(':memory:'));
    const { id } = repositorio.registrarVaga(ordem[0], AGORA);
    assert.deepEqual(repositorio.registrarVaga(ordem[1], AGORA), { id, nova: false }, `${ordem[0].plataforma} primeiro`);
  }

  const repositorio = criarRepositorio(abrirBanco(':memory:'));
  const deSaoPaulo = repositorio.registrarVaga(daGupy, AGORA).id;
  // Outro título, ou outra cidade: não é a mesma vaga.
  assert.equal(repositorio.registrarVaga({ ...semDados, idExterno: 'b', titulo: 'Outro cargo' }, AGORA).nova, true);
  assert.equal(repositorio.registrarVaga({ ...semDados, idExterno: 'c', local: 'Recife / PE' }, AGORA).nova, true);
  // O mesmo texto publicado para duas cidades: não dá para saber de qual a pessoa copiou, a não ser que ela diga.
  const deRecife = repositorio.registrarVaga({ ...daGupy, idExterno: '2', local: 'Natal / RN' }, AGORA).id;
  assert.notEqual(deRecife, deSaoPaulo);
  assert.equal(repositorio.registrarVaga({ ...semDados, idExterno: 'd' }, AGORA).nova, true);
  assert.deepEqual(repositorio.registrarVaga({ ...semDados, idExterno: 'e', local: 'Natal / RN' }, AGORA), { id: deRecife, nova: false });
});

test('descrição: a da plataforma toma o lugar do texto colado, e a página ainda é pedida enquanto só há ele', () => {
  const repositorio = criarRepositorio(abrirBanco(':memory:'));
  const url = 'https://www.vagas.com.br/vagas/v1/x';
  const trecho = 'Só o começo do anúncio, copiado de uma mensagem.';
  const { id } = repositorio.registrarVaga(vaga('manual', 'a', { url, descricao: trecho }), AGORA);
  assert.deepEqual(repositorio.vagasSemDescricao('vagas', 10), [], 'nenhuma busca a trouxe ainda');

  // A listagem do Vagas.com não traz a descrição: a vaga entra na fila mesmo já tendo o texto colado.
  repositorio.registrarVaga(vaga('vagas', '1', { url }), AGORA);
  assert.deepEqual(repositorio.vagasSemDescricao('vagas', 10).map((v) => v.id), [id]);
  assert.deepEqual(repositorio.vagaParaDetalhar(id).map((v) => v.vaga.plataforma), ['manual', 'vagas']);
  assert.equal(repositorio.obterVaga(id)?.descricao, trecho, 'até lá, vale o que a pessoa colou');

  const completa = `${trecho} Requisitos: SQL e Python.`;
  repositorio.gravarDetalhe(id, vaga('vagas', '1', { url, descricao: completa }));
  assert.equal(repositorio.obterVaga(id)?.descricao, completa);
  assert.deepEqual(repositorio.vagasSemDescricao('vagas', 10), []);
  // Depois disso, nem outra plataforma nem colar de novo mudam a descrição.
  repositorio.registrarVaga(vaga('manual', 'b', { url, descricao: `${completa} E mais um pouco.` }), AGORA);
  assert.equal(repositorio.obterVaga(id)?.descricao, completa);

  // O anúncio inteiro colado pela pessoa não dá lugar a um trecho.
  const outra = 'https://www.vagas.com.br/vagas/v2/x';
  const inteiro = 'Anúncio inteiro. '.repeat(20).trim();
  const segunda = repositorio.registrarVaga(vaga('manual', 'c', { url: outra, titulo: 'Caixa', descricao: inteiro }), AGORA).id;
  repositorio.registrarVaga(vaga('vagas', '2', { url: outra, titulo: 'Caixa', descricao: 'Anúncio.' }), AGORA);
  assert.equal(repositorio.obterVaga(segunda)?.descricao, inteiro);
  assert.deepEqual(repositorio.vagasSemDescricao('vagas', 10), []);
});

test('banco de uma versão anterior: a coluna nova é criada, e as descrições guardadas continuam valendo', (t) => {
  const pasta = mkdtempSync(path.join(tmpdir(), 'jobhunter-teste-'));
  const caminho = path.join(pasta, 'jobhunter.db');
  const banco = abrirBanco(caminho);
  criarRepositorio(banco).registrarVaga(vaga('gupy', '1', { descricao: 'Descrição antiga.' }), AGORA);
  banco.exec('ALTER TABLE vagas DROP COLUMN descricao_provisoria; PRAGMA user_version = 3');
  banco.close();

  const atualizado = abrirBanco(caminho);
  t.after(() => {
    atualizado.close();
    rmSync(pasta, { recursive: true, force: true });
  });
  const repositorio = criarRepositorio(atualizado);
  assert.equal(repositorio.obterVaga(1)?.descricao, 'Descrição antiga.');
  assert.deepEqual(repositorio.vagasSemDescricao('gupy', 10), []);
});

test('junção pelo link: vale a página inteira, e só entre uma vaga colada e uma de plataforma', () => {
  const repositorio = criarRepositorio(abrirBanco(':memory:'));
  const registrar = (plataforma: Plataforma, id: string, url: string) =>
    repositorio.registrarVaga(vaga(plataforma, id, { url }), AGORA);
  const { id } = registrar('vagas', '12', 'https://www.vagas.com.br/vagas/v12/analista?origem=busca');

  const casos: Array<[url: string, mesma: boolean]> = [
    ['https://www.vagas.com.br/vagas/v12/analista', true],
    ['https://www.vagas.com.br/vagas/v12/analista/#descricao', true],
    ['https://www.vagas.com.br/vagas/v12', false],
    ['https://www.vagas.com.br/vagas/v1', false],
    ['https://www.vagas.com.br/', false],
    ['https://www.vagas.com.br', false],
    ['https://www.vagas.com.br/vagas/v12/analista-junior', false],
    ['https://www.exemplo.com.br/vagas/v12/analista', false],
    ['', false],
  ];
  casos.forEach(([url, mesma], indice) => {
    assert.equal(registrar('manual', `texto-${indice}`, url).id === id, mesma, url);
  });

  // Duas vagas coladas com o mesmo link (uma página com várias vagas, por exemplo) não se juntam.
  const uma = registrar('manual', 'a', 'https://empresa.exemplo.com/carreiras');
  const outra = registrar('manual', 'b', 'https://empresa.exemplo.com/carreiras');
  assert.notEqual(uma.id, outra.id);
});

test('apagarTudo: esvazia todas as tabelas, inclusive as que vierem a existir, e o banco continua em uso', () => {
  const banco = abrirBanco(':memory:');
  const repositorio = criarRepositorio(banco);
  preencher(banco, repositorio);
  // Uma tabela que o repositório não conhece, como a de uma versão futura do app.
  banco.exec("CREATE TABLE anotacoes (id INTEGER PRIMARY KEY, texto TEXT NOT NULL); INSERT INTO anotacoes (texto) VALUES ('uma'), ('duas');");

  const tabelas = tabelasDe(banco);
  assert.deepEqual(tabelas, ['alertas', 'anotacoes', 'conectores', 'documentos', 'execucoes', 'vaga_origens', 'vagas']);
  for (const tabela of tabelas) assert.ok(linhasDe(banco, tabela) > 0, `a tabela ${tabela} começou vazia`);
  const versaoDoEsquema = () => (banco.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  const versaoAntes = versaoDoEsquema();

  repositorio.apagarTudo();

  assert.deepEqual(tabelasDe(banco), tabelas, 'o esquema mudou');
  for (const tabela of tabelas) assert.equal(linhasDe(banco, tabela), 0, `sobraram linhas em ${tabela}`);
  assert.equal(versaoDoEsquema(), versaoAntes);
  assert.equal(repositorio.lerDocumento('curriculo'), null);
  assert.equal(repositorio.lerDocumento('configuracoes'), null);
  assert.equal(repositorio.ultimaExecucao(), null);
  assert.deepEqual(repositorio.conectores(), []);

  // O repositório segue funcionando, como em um banco recém-criado.
  assert.deepEqual(repositorio.registrarVaga(vaga('gupy', '1'), AGORA), { id: 1, nova: true });
  repositorio.gravarDocumento('perfil', { cargos: ['Analista de Dados'] });
  assert.deepEqual(repositorio.lerDocumento('perfil'), { cargos: ['Analista de Dados'] });
  // Apagar de novo, já quase sem nada, também funciona.
  repositorio.apagarTudo();
  assert.equal(linhasDe(banco, 'vagas'), 0);
});

test('apagarTudo: leva junto a senha do app e a contagem de tentativas', async () => {
  const repositorio = criarRepositorio(abrirBanco(':memory:'));
  const acesso = criarAcesso({ documentos: repositorio });
  await acesso.definirSenha({ nova: 'girassol-2026', dica: 'a flor' });
  await acesso.verificar('errada');
  assert.equal(acesso.estado().temSenha, true);

  repositorio.apagarTudo();

  assert.deepEqual(acesso.estado(), { temSenha: false, dica: null, esperaAte: null });
  assert.equal(repositorio.lerDocumento('acesso'), null);
  assert.equal(repositorio.lerDocumento('acessoTentativas'), null);
  assert.equal((await acesso.verificar('qualquer coisa')).ok, true);
});

test('apagarTudo: o que foi apagado não sobra no arquivo do banco nem no arquivo auxiliar', (t) => {
  const pasta = mkdtempSync(path.join(tmpdir(), 'jobhunter-teste-'));
  const caminho = path.join(pasta, 'jobhunter.db');
  const banco = abrirBanco(caminho);
  t.after(() => {
    if (banco.isOpen) banco.close();
    rmSync(pasta, { recursive: true, force: true });
  });
  const repositorio = criarRepositorio(banco);
  const sobras = () =>
    ['', '-wal'].filter((sufixo) => {
      try {
        return readFileSync(caminho + sufixo).includes(MARCA);
      } catch {
        // O arquivo auxiliar pode não existir.
        return false;
      }
    });

  preencher(banco, repositorio, 200);
  // Um documento apagado do jeito comum, antes: o texto dele fica em páginas livres do arquivo.
  repositorio.gravarDocumento('rascunho', { texto: `${MARCA} rascunho `.repeat(2000) });
  repositorio.apagarDocumento('rascunho');
  assert.notDeepEqual(sobras(), [], 'o teste não gravou nada que desse para procurar');

  repositorio.apagarTudo();

  assert.deepEqual(sobras(), []);
  assert.equal(readFileSync(`${caminho}-wal`).length, 0, 'o arquivo auxiliar não foi esvaziado');
  // O arquivo continua sendo um banco válido e vazio.
  assert.equal((banco.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check, 'ok');
  assert.equal(linhasDe(banco, 'vagas'), 0);
  assert.equal(linhasDe(banco, 'documentos'), 0);
});

test('apagarTudo: o trecho cortado do arquivo principal já está sem o texto quando é cortado', (t) => {
  const pasta = mkdtempSync(path.join(tmpdir(), 'jobhunter-teste-'));
  const caminho = path.join(pasta, 'jobhunter.db');
  const banco = abrirBanco(caminho);
  t.after(() => {
    if (banco.isOpen) banco.close();
    rmSync(pasta, { recursive: true, force: true });
  });

  // Guarda o arquivo principal como ele está no instante em que o repositório manda o SQLite
  // refazê-lo (VACUUM). Dali em diante o arquivo encolhe, e o fim dele volta para o disco como
  // estiver: se o texto apagado ainda estiver lá, fica ao alcance de quem recupera arquivos.
  let aoEncurtar: Buffer | null = null as Buffer | null;
  const vigiado = new Proxy(banco, {
    get(alvo, nome) {
      const valor: unknown = Reflect.get(alvo, nome, alvo);
      if (typeof valor !== 'function') return valor;
      return (...argumentos: unknown[]) => {
        if ((nome === 'exec' || nome === 'prepare') && /^\s*VACUUM\b/i.test(String(argumentos[0]))) {
          aoEncurtar = readFileSync(caminho);
        }
        return Reflect.apply(valor, alvo, argumentos) as unknown;
      };
    },
  });
  const repositorio = criarRepositorio(vigiado);

  // Um banco do tamanho comum (um currículo e poucas vagas), com tudo já no arquivo principal.
  // Com um banco pequeno assim, o SQLite não esvazia o arquivo auxiliar por conta própria.
  preencher(banco, repositorio);
  banco.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  const bytesAntes = statSync(caminho).size;
  assert.ok(readFileSync(caminho).includes(MARCA), 'o teste não gravou nada que desse para procurar');

  repositorio.apagarTudo();

  const bytesDepois = statSync(caminho).size;
  assert.ok(bytesDepois < bytesAntes, 'o arquivo não encolheu');
  assert.ok(aoEncurtar, 'o teste não viu o arquivo ser refeito');
  assert.equal(aoEncurtar.length, bytesAntes, 'o arquivo encolheu antes da hora');
  assert.equal(aoEncurtar.subarray(bytesDepois).includes(MARCA), false, 'o trecho cortado ainda tinha o texto apagado');
  // O começo do arquivo, que não é cortado, é regravado no lugar e também fica sem o texto.
  assert.equal(readFileSync(caminho).includes(MARCA), false);
});

test('apagarTudo: com outro programa usando o banco, avisa que não terminou; com o banco livre, termina', (t) => {
  const pasta = mkdtempSync(path.join(tmpdir(), 'jobhunter-teste-'));
  const caminho = path.join(pasta, 'jobhunter.db');
  const banco = abrirBanco(caminho);
  const outro = new DatabaseSync(caminho);
  t.after(() => {
    if (outro.isOpen) outro.close();
    if (banco.isOpen) banco.close();
    rmSync(pasta, { recursive: true, force: true });
  });
  // O app espera 3 segundos pela outra conexão; o teste não precisa esperar tanto.
  banco.exec('PRAGMA busy_timeout = 50');
  const repositorio = criarRepositorio(banco);
  preencher(banco, repositorio);
  banco.exec('PRAGMA wal_checkpoint(TRUNCATE)');

  // Outro programa com o mesmo arquivo aberto, no meio de uma leitura.
  outro.exec('BEGIN');
  assert.ok((outro.prepare('SELECT COUNT(*) AS n FROM documentos').get() as { n: number }).n > 0);

  assert.throws(() => repositorio.apagarTudo(), /em uso por outro programa/);
  // As linhas foram apagadas, mas o texto continua no arquivo: é disso que o erro avisa.
  assert.equal(linhasDe(banco, 'documentos'), 0);
  assert.equal(linhasDe(banco, 'vagas'), 0);
  assert.ok(readFileSync(caminho).includes(MARCA));

  // O outro programa termina e a pessoa tenta de novo: agora o arquivo fica limpo.
  outro.exec('COMMIT');
  outro.close();
  repositorio.apagarTudo();

  assert.equal(readFileSync(caminho).includes(MARCA), false);
  assert.equal(readFileSync(`${caminho}-wal`).length, 0, 'o arquivo auxiliar não foi esvaziado');
  assert.equal((banco.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check, 'ok');
});

test('apagarTudo: com o banco fechado em seguida, uma busca em andamento não grava mais nada', async (t) => {
  const pasta = mkdtempSync(path.join(tmpdir(), 'jobhunter-teste-'));
  const caminho = path.join(pasta, 'jobhunter.db');
  const banco = abrirBanco(caminho);
  let reaberto: Banco | null = null;
  t.after(() => {
    if (banco.isOpen) banco.close();
    if (reaberto?.isOpen) reaberto.close();
    rmSync(pasta, { recursive: true, force: true });
  });
  const repositorio = criarRepositorio(banco);

  // Um conector que só responde quando o teste mandar: a busca fica parada no meio do caminho.
  let liberar: (vagas: Vaga[]) => void = () => undefined;
  const pedido = new Promise<Vaga[]>((resolver) => {
    liberar = resolver;
  });
  let chamado: () => void = () => undefined;
  const foiChamado = new Promise<void>((resolver) => {
    chamado = resolver;
  });
  const lento: Adaptador = {
    plataforma: 'gupy',
    async buscar() {
      chamado();
      const vagas = await pedido;
      return { vagas, total: vagas.length, temMais: false };
    },
    async detalhar(encontrada) {
      return encontrada;
    },
  };
  const motor = criarMotor({ repositorio, dicionario: DICIONARIO_DE_TESTE, adaptadores: [lento], abrirExterno: () => true });
  await motor.salvarCurriculo({ nomeArquivo: 'curriculo.pdf', texto: `${MARCA} SQL, Python e Excel avançado.` });
  await motor.salvarPerfil({ cargos: ['Analista de Dados'], obrigatorias: [], excluir: [], modalidades: [], plataformas: ['gupy'] });

  const busca = motor.executarBusca();
  await foiChamado;

  // É o que o processo principal faz no "Esqueci minha senha": apaga tudo e fecha o banco.
  repositorio.apagarTudo();
  banco.close();

  // A resposta do site chega depois do apagamento. A busca falha em vez de gravar.
  liberar([vaga('gupy', '1', { titulo: `${MARCA} vaga que chegou tarde`, descricao: `${MARCA} SQL e Python` })]);
  await assert.rejects(busca);

  reaberto = abrirBanco(caminho);
  for (const tabela of tabelasDe(reaberto)) assert.equal(linhasDe(reaberto, tabela), 0, `sobraram linhas em ${tabela}`);
  assert.equal(readFileSync(caminho).includes(MARCA), false);
});
