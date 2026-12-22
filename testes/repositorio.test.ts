// Testes de `apagarTudo`, o apagamento completo dos dados usado pelo "Esqueci minha senha".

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
import { criarRepositorio } from '../core/database/repositorio.ts';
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
    local: 'São Paulo / SP',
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
