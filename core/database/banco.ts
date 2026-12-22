// Abertura do banco SQLite local e criação do esquema. Usa o SQLite embutido no Node
// (node:sqlite), que também está presente no Electron, então não há módulo nativo
// para compilar nem para empacotar.

import { DatabaseSync } from 'node:sqlite';

export type Banco = DatabaseSync;

// Cada item é uma etapa de migração. Para mudar o esquema, acrescente uma etapa ao
// fim da lista; nunca altere uma etapa já publicada.
const MIGRACOES: string[] = [
  `
  CREATE TABLE vagas (
    id INTEGER PRIMARY KEY,
    chave TEXT NOT NULL UNIQUE,
    titulo TEXT NOT NULL,
    empresa TEXT NOT NULL,
    titulo_norm TEXT NOT NULL,
    busca_norm TEXT NOT NULL,
    local TEXT,
    modalidade TEXT,
    nivel TEXT,
    publicada_em TEXT,
    prazo TEXT,
    salario TEXT,
    resumo TEXT,
    descricao TEXT,
    status TEXT NOT NULL DEFAULT 'nova',
    competencias TEXT,
    score INTEGER,
    analise TEXT,
    vista_primeiro_em TEXT NOT NULL,
    vista_por_ultimo_em TEXT NOT NULL
  );
  CREATE INDEX vagas_por_status ON vagas (status);
  CREATE INDEX vagas_por_score ON vagas (score);

  CREATE TABLE vaga_origens (
    plataforma TEXT NOT NULL,
    id_externo TEXT NOT NULL,
    vaga_id INTEGER NOT NULL REFERENCES vagas (id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    PRIMARY KEY (plataforma, id_externo)
  );
  CREATE INDEX origens_por_vaga ON vaga_origens (vaga_id);

  CREATE TABLE alertas (
    id INTEGER PRIMARY KEY,
    vaga_id INTEGER NOT NULL UNIQUE REFERENCES vagas (id) ON DELETE CASCADE,
    score INTEGER NOT NULL,
    criado_em TEXT NOT NULL,
    lido INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE execucoes (
    id INTEGER PRIMARY KEY,
    inicio TEXT NOT NULL,
    fim TEXT,
    vagas_novas INTEGER NOT NULL DEFAULT 0,
    alertas_novos INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE conectores (
    plataforma TEXT PRIMARY KEY,
    situacao TEXT NOT NULL,
    mensagem TEXT,
    suspenso_ate TEXT
  );

  CREATE TABLE documentos (
    chave TEXT PRIMARY KEY,
    valor TEXT NOT NULL
  );
  `,
  // Etapa 2: quantas vezes a descrição de cada vaga já foi pedida sem sucesso (para uma página
  // fora do ar não ser pedida para sempre) e como terminou cada busca ("ok", "sem-conexao" ou
  // "sem-plataforma", quando nenhuma plataforma pôde ser consultada).
  `
  ALTER TABLE vagas ADD COLUMN detalhe_tentativas INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE execucoes ADD COLUMN resultado TEXT NOT NULL DEFAULT 'ok';
  `,
  // Etapa 3: erros da página de uma vaga que não dizem se o problema é dela ou do site (5xx,
  // outros 4xx, recusa). Contam no máximo uma vez a cada 20 horas, com a data do último, para
  // uma página que responde assim em dias diferentes sair da fila de descrições.
  `
  ALTER TABLE vagas ADD COLUMN detalhe_erros INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE vagas ADD COLUMN detalhe_erro_em TEXT;
  `,
  // Etapa 4: 1 enquanto a descrição é só o texto que a pessoa colou em "Analisar uma vaga". A de
  // uma plataforma, quando chega, é comparada com ela, e fica a mais completa.
  `
  ALTER TABLE vagas ADD COLUMN descricao_provisoria INTEGER NOT NULL DEFAULT 0;
  `,
];

/** Abre (ou cria) o banco no caminho informado. Use ":memory:" nos testes. */
export function abrirBanco(caminho: string): Banco {
  const banco = new DatabaseSync(caminho);
  banco.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');

  const { user_version: versao } = banco.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let etapa = versao; etapa < MIGRACOES.length; etapa++) {
    banco.exec('BEGIN');
    try {
      banco.exec(MIGRACOES[etapa]);
      banco.exec(`PRAGMA user_version = ${etapa + 1}`);
      banco.exec('COMMIT');
    } catch (erro) {
      banco.exec('ROLLBACK');
      throw erro;
    }
  }
  return banco;
}

/** Executa a função dentro de uma transação; desfaz tudo se ela lançar erro. */
export function emTransacao<T>(banco: Banco, funcao: () => T): T {
  banco.exec('BEGIN');
  try {
    const resultado = funcao();
    banco.exec('COMMIT');
    return resultado;
  } catch (erro) {
    banco.exec('ROLLBACK');
    throw erro;
  }
}
