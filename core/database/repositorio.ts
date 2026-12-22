// Todas as leituras e gravações do banco passam por aqui.

import type { Vaga } from '../adapters/tipos.ts';
import type {
  Alerta,
  AnaliseMatch,
  EstadoConector,
  FiltroDeVagas,
  OrigemDaVaga,
  PerfilBusca,
  Plataforma,
  ResultadoDaExecucao,
  ResumoExecucao,
  StatusVaga,
  VagaListada,
  VagaRegistro,
} from '../dominio.ts';
import { normalizar, prepararParaBusca } from '../match/normalizacao.ts';
import { emTransacao } from './banco.ts';
import type { Banco } from './banco.ts';
import { chaveDeDeduplicacao } from './deduplicacao.ts';

type Valor = string | number | null;

/** Quantas vezes a página de uma vaga pode falhar antes de o app desistir da descrição completa. */
const MAXIMO_DE_TENTATIVAS_DE_DETALHE = 2;

/**
 * Erros que não dizem se o problema é da página ou do site (erro do servidor, recusa) contam à
 * parte, no máximo uma vez a cada 20 horas: uma indisponibilidade de algumas horas não tira
 * a vaga da fila, e a página que responde assim em três dias diferentes sai dela.
 */
const MAXIMO_DE_ERROS_DE_DETALHE = 3;
const ESPERA_ENTRE_ERROS_DE_DETALHE_MS = 20 * 60 * 60 * 1000;

/** Quantos alertas a Central mostra; o contador de não lidos olha para os mesmos. */
const LIMITE_DE_ALERTAS_LISTADOS = 200;

/**
 * Um anúncio igual (mesma empresa, título e cidade) que aparece depois de o anterior ter
 * ficado todo esse tempo sem ser visto é tratado como vaga reaberta, e não como a mesma vaga.
 */
const PRAZO_PARA_VAGA_REABERTA_MS = 45 * 24 * 60 * 60 * 1000;

interface LinhaDeVaga {
  id: number;
  titulo: string;
  empresa: string;
  local: string | null;
  modalidade: string | null;
  nivel: string | null;
  publicada_em: string | null;
  prazo: string | null;
  salario: string | null;
  resumo: string | null;
  descricao?: string | null;
  status: string;
  analise: string | null;
  vista_primeiro_em: string;
  origens: string;
}

const COLUNAS_DA_LISTAGEM = `
  v.id, v.titulo, v.empresa, v.local, v.modalidade, v.nivel, v.publicada_em, v.prazo, v.salario,
  v.resumo, v.status, v.analise, v.vista_primeiro_em,
  (SELECT json_group_array(json_object('plataforma', o.plataforma, 'url', o.url) ORDER BY o.rowid)
     FROM vaga_origens o WHERE o.vaga_id = v.id) AS origens`;

function paraVagaListada(linha: LinhaDeVaga): VagaListada {
  return {
    id: linha.id,
    titulo: linha.titulo,
    empresa: linha.empresa,
    local: linha.local,
    modalidade: linha.modalidade as VagaListada['modalidade'],
    nivel: linha.nivel,
    publicadaEm: linha.publicada_em,
    prazo: linha.prazo,
    salario: linha.salario,
    resumo: linha.resumo,
    status: linha.status as StatusVaga,
    origens: JSON.parse(linha.origens) as OrigemDaVaga[],
    match: linha.analise ? (JSON.parse(linha.analise) as AnaliseMatch) : null,
    vistaPrimeiroEm: linha.vista_primeiro_em,
  };
}

/**
 * Condições que tiram da vista as vagas fora do perfil de busca: título com palavra a
 * excluir, ou modalidade conhecida e diferente das escolhidas.
 */
function condicoesDoPerfil(perfil: PerfilBusca): { sql: string[]; valores: Valor[] } {
  const sql: string[] = [];
  const valores: Valor[] = [];
  for (const palavra of perfil.excluir) {
    const normalizada = normalizar(palavra);
    if (normalizada === '') continue;
    sql.push('v.titulo_norm NOT LIKE ?');
    valores.push(`% ${normalizada} %`);
  }
  if (perfil.modalidades.length > 0) {
    sql.push(`(v.modalidade IS NULL OR v.modalidade IN (${perfil.modalidades.map(() => '?').join(', ')}))`);
    valores.push(...perfil.modalidades);
  }
  return { sql, valores };
}

export interface ResultadoDoRegistro {
  id: number;
  /** `true` quando a vaga não existia no banco. */
  nova: boolean;
}

export interface VagaParaAnalise {
  id: number;
  titulo: string;
  resumo: string | null;
  descricao: string | null;
  competencias: string[] | null;
}

export interface VagaSemDescricao {
  id: number;
  /** Quantas vezes a página desta vaga já foi pedida sem servir. */
  tentativas: number;
  vaga: Vaga;
}

export function criarRepositorio(banco: Banco) {
  const origemExistente = banco.prepare('SELECT vaga_id FROM vaga_origens WHERE plataforma = ? AND id_externo = ?');
  const vagaPorChave = banco.prepare('SELECT id, vista_por_ultimo_em FROM vagas WHERE chave = ?');
  const trocarChave = banco.prepare('UPDATE vagas SET chave = ? WHERE id = ?');
  const inserirVaga = banco.prepare(`
    INSERT INTO vagas (chave, titulo, empresa, titulo_norm, busca_norm, local, modalidade, nivel, publicada_em,
                       prazo, salario, resumo, descricao, vista_primeiro_em, vista_por_ultimo_em)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const inserirOrigem = banco.prepare('INSERT INTO vaga_origens (plataforma, id_externo, vaga_id, url) VALUES (?, ?, ?, ?)');
  // Uma segunda origem ou uma nova passagem só completa o que estava vazio.
  const completarVaga = banco.prepare(`
    UPDATE vagas SET
      local = COALESCE(local, ?), modalidade = COALESCE(modalidade, ?), nivel = COALESCE(nivel, ?),
      publicada_em = COALESCE(publicada_em, ?), prazo = COALESCE(prazo, ?), salario = COALESCE(salario, ?),
      resumo = COALESCE(resumo, ?), descricao = COALESCE(descricao, ?), vista_por_ultimo_em = ?
    WHERE id = ?`);

  function registrarVaga(vaga: Vaga, agora: string): ResultadoDoRegistro {
    return emTransacao(banco, () => {
      const completar = (id: number) =>
        completarVaga.run(vaga.local, vaga.modalidade, vaga.nivel, vaga.publicadaEm, vaga.prazo, vaga.salario,
          vaga.resumo, vaga.descricao, agora, id);

      const conhecida = origemExistente.get(vaga.plataforma, vaga.idExterno) as { vaga_id: number } | undefined;
      if (conhecida) {
        completar(conhecida.vaga_id);
        return { id: conhecida.vaga_id, nova: false };
      }

      const chave = chaveDeDeduplicacao(vaga);
      const mesma = vagaPorChave.get(chave) as { id: number; vista_por_ultimo_em: string } | undefined;
      if (mesma) {
        const parada = new Date(agora).getTime() - new Date(mesma.vista_por_ultimo_em).getTime() > PRAZO_PARA_VAGA_REABERTA_MS;
        if (!parada) {
          inserirOrigem.run(vaga.plataforma, vaga.idExterno, mesma.id, vaga.url);
          completar(mesma.id);
          return { id: mesma.id, nova: false };
        }
        // A vaga foi reaberta com outro anúncio. O registro antigo fica com o seu histórico
        // (situação, alerta, descrição da época) e libera a chave para o anúncio novo.
        trocarChave.run(`${chave}#anterior#${mesma.id}`, mesma.id);
      }

      const { lastInsertRowid } = inserirVaga.run(
        chave, vaga.titulo, vaga.empresa, prepararParaBusca(vaga.titulo),
        prepararParaBusca(`${vaga.titulo} ${vaga.empresa}`), vaga.local, vaga.modalidade, vaga.nivel,
        vaga.publicadaEm, vaga.prazo, vaga.salario, vaga.resumo, vaga.descricao, agora, agora,
      );
      const id = Number(lastInsertRowid);
      inserirOrigem.run(vaga.plataforma, vaga.idExterno, id, vaga.url);
      return { id, nova: true };
    });
  }

  /**
   * Desfaz as reaberturas decididas cedo demais. `registrarVaga` trata como reaberta a vaga
   * cujo registro ficou muito tempo sem ser visto, mas decide isso quando o anúncio novo chega;
   * se o anúncio antigo reaparece depois, na mesma busca, a vaga nunca tinha saído do ar. O
   * registro criado para o anúncio novo é então juntado ao antigo, que recupera a chave e
   * mantém a situação e o alerta que já tinha. Devolve os pares desfeitos.
   */
  function desfazerReaberturas(inicioDaBusca: string): Array<{ removida: number; mantida: number }> {
    return emTransacao(banco, () => {
      // Parte dos registros antigos vistos nesta busca (chave terminada em "#anterior#<id>") e
      // procura, pela chave sem esse final, o registro novo criado nesta busca. Escrita assim a
      // consulta usa o índice da chave; comparando "chave nova + final" com a chave antiga ela
      // cruzaria a tabela inteira com ela mesma a cada busca.
      const pares = banco
        .prepare(`
          SELECT n.id AS removida, a.id AS mantida, n.chave
          FROM vagas a
          JOIN vagas n ON n.chave = substr(a.chave, 1, length(a.chave) - length('#anterior#' || a.id))
          WHERE a.vista_por_ultimo_em >= ? AND a.chave LIKE '%#anterior#' || a.id AND n.vista_primeiro_em >= ?
          ORDER BY a.vista_por_ultimo_em DESC, a.id DESC`)
        .all(inicioDaBusca, inicioDaBusca) as unknown as Array<{ removida: number; mantida: number; chave: string }>;
      const desfeitos: Array<{ removida: number; mantida: number }> = [];
      for (const par of pares) {
        if (desfeitos.some((desfeito) => desfeito.removida === par.removida)) continue;
        // O que o anúncio novo trouxe e faltava no antigo é aproveitado, como em uma segunda origem.
        // As colunas do registro alterado levam o nome da tabela: sem ele, o SQLite não sabe se
        // "local" é a do registro antigo ou a do novo.
        banco
          .prepare(`
            UPDATE vagas SET
              local = COALESCE(vagas.local, n.local), modalidade = COALESCE(vagas.modalidade, n.modalidade),
              nivel = COALESCE(vagas.nivel, n.nivel), publicada_em = COALESCE(vagas.publicada_em, n.publicada_em),
              prazo = COALESCE(vagas.prazo, n.prazo), salario = COALESCE(vagas.salario, n.salario),
              resumo = COALESCE(vagas.resumo, n.resumo), descricao = COALESCE(vagas.descricao, n.descricao)
            FROM (SELECT * FROM vagas WHERE id = ?) AS n WHERE vagas.id = ?`)
          .run(par.removida, par.mantida);
        banco.prepare('UPDATE vaga_origens SET vaga_id = ? WHERE vaga_id = ?').run(par.mantida, par.removida);
        banco.prepare('DELETE FROM vagas WHERE id = ?').run(par.removida);
        trocarChave.run(par.chave, par.mantida);
        desfeitos.push({ removida: par.removida, mantida: par.mantida });
      }
      return desfeitos;
    });
  }

  function listarVagas(filtro: FiltroDeVagas, perfil: PerfilBusca): VagaListada[] {
    const { sql, valores } = condicoesDoPerfil(perfil);

    const status = filtro.status ?? (['nova', 'visualizada', 'salva', 'candidatado'] satisfies StatusVaga[]);
    if (status.length === 0) return [];
    sql.push(`v.status IN (${status.map(() => '?').join(', ')})`);
    valores.push(...status);

    const texto = normalizar(filtro.texto ?? '');
    if (texto !== '') {
      sql.push('v.busca_norm LIKE ?');
      valores.push(`%${texto}%`);
    }
    if (filtro.modalidades && filtro.modalidades.length > 0) {
      sql.push(`v.modalidade IN (${filtro.modalidades.map(() => '?').join(', ')})`);
      valores.push(...filtro.modalidades);
    }
    if (filtro.plataformas && filtro.plataformas.length > 0) {
      sql.push(`EXISTS (SELECT 1 FROM vaga_origens o WHERE o.vaga_id = v.id
                        AND o.plataforma IN (${filtro.plataformas.map(() => '?').join(', ')}))`);
      valores.push(...filtro.plataformas);
    }
    if (typeof filtro.scoreMinimo === 'number' && filtro.scoreMinimo > 0) {
      // Nota preliminar (só com o resumo da listagem) não conta: costuma ser otimista.
      sql.push('v.score >= ?', "json_extract(v.analise, '$.parcial') = 0");
      valores.push(Math.round(filtro.scoreMinimo));
    }

    const ordem =
      filtro.ordenarPor === 'data'
        ? 'v.publicada_em IS NULL, v.publicada_em DESC, v.id DESC'
        : 'v.score IS NULL, v.score DESC, v.publicada_em DESC, v.id DESC';
    const limite = Math.min(Math.max(Math.round(filtro.limite ?? 200), 1), 1000);

    const linhas = banco
      .prepare(`SELECT ${COLUNAS_DA_LISTAGEM} FROM vagas v WHERE ${sql.join(' AND ')} ORDER BY ${ordem} LIMIT ?`)
      .all(...valores, limite) as unknown as LinhaDeVaga[];
    return linhas.map(paraVagaListada);
  }

  function obterVaga(id: number): VagaRegistro | null {
    const linha = banco
      .prepare(`SELECT ${COLUNAS_DA_LISTAGEM}, v.descricao FROM vagas v WHERE v.id = ?`)
      .get(id) as unknown as LinhaDeVaga | undefined;
    return linha ? { ...paraVagaListada(linha), descricao: linha.descricao ?? null } : null;
  }

  /**
   * Dados de uma origem no formato usado pelos conectores, para baixar a descrição que falta.
   * Devolve uma lista vazia quando a vaga já tem descrição ou quando as tentativas se esgotaram.
   */
  function vagaParaDetalhar(id: number): VagaSemDescricao[] {
    const linhas = banco
      .prepare(`
        SELECT v.id, v.titulo, v.empresa, v.local, v.modalidade, v.nivel, v.publicada_em, v.prazo, v.salario,
               v.resumo, v.detalhe_tentativas, o.plataforma, o.id_externo, o.url
        FROM vagas v JOIN vaga_origens o ON o.vaga_id = v.id
        WHERE v.id = ? AND v.descricao IS NULL AND v.detalhe_tentativas < ? AND v.detalhe_erros < ?`)
      .all(id, MAXIMO_DE_TENTATIVAS_DE_DETALHE, MAXIMO_DE_ERROS_DE_DETALHE) as unknown as LinhaParaDetalhar[];
    return linhas.map(paraVagaSemDescricao);
  }

  /**
   * Vagas ativas de uma plataforma que ainda não têm a descrição completa. Vêm primeiro as de
   * maior match preliminar: a nota calculada só com o resumo costuma ser otimista, e são essas
   * as que mais importa confirmar com a descrição completa. Vagas cuja página já falhou
   * algumas vezes (fora do ar, fora do formato ou com erro em dias diferentes) ficam de fora,
   * para não ocupar a fila.
   */
  function vagasSemDescricao(plataforma: Plataforma, limite: number): VagaSemDescricao[] {
    const linhas = banco
      .prepare(`
        SELECT v.id, v.titulo, v.empresa, v.local, v.modalidade, v.nivel, v.publicada_em, v.prazo, v.salario,
               v.resumo, v.detalhe_tentativas, o.plataforma, o.id_externo, o.url
        FROM vagas v JOIN vaga_origens o ON o.vaga_id = v.id
        WHERE o.plataforma = ? AND v.descricao IS NULL AND v.status != 'ignorada' AND v.detalhe_tentativas < ?
          AND v.detalhe_erros < ?
        ORDER BY v.score DESC NULLS LAST, v.vista_primeiro_em DESC, v.id DESC LIMIT ?`)
      .all(plataforma, MAXIMO_DE_TENTATIVAS_DE_DETALHE, MAXIMO_DE_ERROS_DE_DETALHE, limite) as unknown as LinhaParaDetalhar[];
    return linhas.map(paraVagaSemDescricao);
  }

  /** Registra que a descrição da vaga foi pedida e a página não serviu (fora do ar ou fora do formato). */
  function registrarTentativaDeDetalhe(id: number): void {
    banco.prepare('UPDATE vagas SET detalhe_tentativas = detalhe_tentativas + 1 WHERE id = ?').run(id);
  }

  /**
   * Registra que a página da vaga respondeu com um erro que pode ser dela ou do site. Só conta
   * se o último erro contado tem mais de 20 horas (ou uma data adiante do relógio, que já não
   * serve de referência): várias buscas no mesmo dia valem por uma.
   */
  function registrarErroDeDetalhe(id: number, agora: string): void {
    const limite = new Date(new Date(agora).getTime() - ESPERA_ENTRE_ERROS_DE_DETALHE_MS).toISOString();
    banco
      .prepare(`UPDATE vagas SET detalhe_erros = detalhe_erros + 1, detalhe_erro_em = ?
                WHERE id = ? AND (detalhe_erro_em IS NULL OR detalhe_erro_em <= ? OR detalhe_erro_em > ?)`)
      .run(agora, id, limite, agora);
  }

  /** Dá uma nova chance às vagas que ficaram sem descrição (chamado quando o app é atualizado). */
  function zerarTentativasDeDetalhe(): void {
    banco.exec(`UPDATE vagas SET detalhe_tentativas = 0, detalhe_erros = 0, detalhe_erro_em = NULL
                WHERE descricao IS NULL AND (detalhe_tentativas > 0 OR detalhe_erros > 0)`);
  }

  function gravarDetalhe(id: number, vaga: Vaga): void {
    banco
      .prepare(`
        UPDATE vagas SET descricao = ?, local = COALESCE(?, local), modalidade = COALESCE(?, modalidade),
                         publicada_em = COALESCE(?, publicada_em), prazo = COALESCE(?, prazo),
                         salario = COALESCE(?, salario)
        WHERE id = ?`)
      .run(vaga.descricao, vaga.local, vaga.modalidade, vaga.publicadaEm, vaga.prazo, vaga.salario, id);
  }

  function vagasParaAnalise(ids?: number[]): VagaParaAnalise[] {
    const filtro = ids ? `WHERE id IN (${ids.map(() => '?').join(', ')})` : '';
    if (ids && ids.length === 0) return [];
    const linhas = banco
      .prepare(`SELECT id, titulo, resumo, descricao, competencias FROM vagas ${filtro}`)
      .all(...(ids ?? [])) as unknown as Array<Omit<VagaParaAnalise, 'competencias'> & { competencias: string | null }>;
    return linhas.map((linha) => ({
      ...linha,
      competencias: linha.competencias ? (JSON.parse(linha.competencias) as string[]) : null,
    }));
  }

  const gravarAnaliseSql = banco.prepare('UPDATE vagas SET competencias = ?, score = ?, analise = ? WHERE id = ?');
  function gravarAnalise(id: number, competencias: string[], analise: AnaliseMatch | null): void {
    gravarAnaliseSql.run(JSON.stringify(competencias), analise?.score ?? null, analise ? JSON.stringify(analise) : null, id);
  }

  function definirStatus(id: number, status: StatusVaga): void {
    banco.prepare('UPDATE vagas SET status = ? WHERE id = ?').run(status, id);
  }

  /** Título, competências e nota das vagas ativas dentro do perfil, para a análise de gaps. */
  function vagasParaGaps(perfil: PerfilBusca): Array<{ titulo: string; competencias: string[]; score: number | null }> {
    const { sql, valores } = condicoesDoPerfil(perfil);
    sql.push("v.status != 'ignorada'", 'v.competencias IS NOT NULL');
    const linhas = banco
      .prepare(`SELECT v.titulo, v.competencias, v.score FROM vagas v WHERE ${sql.join(' AND ')}`)
      .all(...valores) as unknown as Array<{ titulo: string; competencias: string; score: number | null }>;
    return linhas.map((linha) => ({
      titulo: linha.titulo,
      competencias: JSON.parse(linha.competencias) as string[],
      score: linha.score,
    }));
  }

  /** Quantas das vagas informadas estão dentro do perfil de busca (as que a lista mostra). */
  function contarDentroDoPerfil(ids: number[], perfil: PerfilBusca): number {
    if (ids.length === 0) return 0;
    const { sql, valores } = condicoesDoPerfil(perfil);
    sql.push(`v.id IN (${ids.map(() => '?').join(', ')})`);
    const linha = banco.prepare(`SELECT COUNT(*) AS n FROM vagas v WHERE ${sql.join(' AND ')}`).get(...valores, ...ids) as { n: number };
    return linha.n;
  }

  function contar(perfil: PerfilBusca, limiteDeMatch: number) {
    const { sql, valores } = condicoesDoPerfil(perfil);
    const dentroDoPerfil = sql.length > 0 ? `AND ${sql.join(' AND ')}` : '';
    const linha = banco
      .prepare(`
        SELECT
          COUNT(*) FILTER (WHERE v.status != 'ignorada') AS total,
          COUNT(*) FILTER (WHERE v.status = 'nova') AS novas,
          COUNT(*) FILTER (WHERE v.status IN ('nova', 'visualizada', 'salva') AND v.score >= ?
                                 AND json_extract(v.analise, '$.parcial') = 0) AS match_alto,
          COUNT(*) FILTER (WHERE v.status = 'candidatado') AS candidaturas
        FROM vagas v WHERE 1 = 1 ${dentroDoPerfil}`)
      .get(limiteDeMatch, ...valores) as { total: number; novas: number; match_alto: number; candidaturas: number };
    return { total: linha.total, novas: linha.novas, matchAlto: linha.match_alto, candidaturas: linha.candidaturas };
  }

  // --- Alertas -------------------------------------------------------------

  /**
   * Vagas que merecem alerta e ainda não têm um: novas, dentro do perfil, com a
   * descrição completa já analisada, match igual ou acima do limite e todas as
   * palavras obrigatórias do perfil presentes.
   */
  function vagasParaAlertar(perfil: PerfilBusca, limiteDeMatch: number): Array<{ id: number; score: number }> {
    const { sql, valores } = condicoesDoPerfil(perfil);
    sql.push("v.status = 'nova'", 'v.score >= ?', "json_extract(v.analise, '$.parcial') = 0",
      "json_array_length(v.analise, '$.obrigatoriasFaltantes') = 0",
      'NOT EXISTS (SELECT 1 FROM alertas a WHERE a.vaga_id = v.id)');
    return banco
      .prepare(`SELECT v.id, v.score FROM vagas v WHERE ${sql.join(' AND ')} ORDER BY v.score DESC, v.id`)
      .all(...valores, limiteDeMatch) as unknown as Array<{ id: number; score: number }>;
  }

  /** Cria o alerta da vaga, se ainda não existir. Devolve `true` quando criou. */
  function criarAlerta(vagaId: number, score: number, agora: string): boolean {
    const { changes } = banco
      .prepare('INSERT OR IGNORE INTO alertas (vaga_id, score, criado_em) VALUES (?, ?, ?)')
      .run(vagaId, score, agora);
    return Number(changes) > 0;
  }

  /** Alertas das vagas que continuam dentro do perfil de busca, do mais recente para o mais antigo. */
  function listarAlertas(perfil: PerfilBusca, limite = LIMITE_DE_ALERTAS_LISTADOS): Alerta[] {
    const { sql, valores } = condicoesDoPerfil(perfil);
    const dentroDoPerfil = sql.length > 0 ? `WHERE ${sql.join(' AND ')}` : '';
    const linhas = banco
      .prepare(`
        SELECT a.id AS alerta_id, a.score AS alerta_score, a.criado_em, a.lido, ${COLUNAS_DA_LISTAGEM}
        FROM alertas a JOIN vagas v ON v.id = a.vaga_id ${dentroDoPerfil}
        ORDER BY a.criado_em DESC, a.score DESC, a.id DESC LIMIT ?`)
      .all(...valores, limite) as unknown as Array<LinhaDeVaga & { alerta_id: number; alerta_score: number; criado_em: string; lido: number }>;
    return linhas.map((linha) => ({
      id: linha.alerta_id,
      criadoEm: linha.criado_em,
      lido: linha.lido === 1,
      score: linha.alerta_score,
      vaga: paraVagaListada(linha),
    }));
  }

  function marcarAlertaComoLido(id: number): void {
    banco.prepare('UPDATE alertas SET lido = 1 WHERE id = ?').run(id);
  }

  function marcarAlertasDaVagaComoLidos(vagaId: number): void {
    banco.prepare('UPDATE alertas SET lido = 1 WHERE vaga_id = ?').run(vagaId);
  }

  function marcarTodosOsAlertasComoLidos(): void {
    banco.exec('UPDATE alertas SET lido = 1 WHERE lido = 0');
  }

  /**
   * Alertas não lidos entre os que `listarAlertas` devolve por padrão: mesmo perfil, mesma
   * ordem e mesmo limite. Um não lido que a Central não mostra não teria como ser lido.
   */
  function contarAlertasNaoLidos(perfil: PerfilBusca): number {
    const { sql, valores } = condicoesDoPerfil(perfil);
    const dentroDoPerfil = sql.length > 0 ? `WHERE ${sql.join(' AND ')}` : '';
    const linha = banco
      .prepare(`
        SELECT COUNT(*) AS n FROM (
          SELECT a.lido FROM alertas a JOIN vagas v ON v.id = a.vaga_id ${dentroDoPerfil}
          ORDER BY a.criado_em DESC, a.score DESC, a.id DESC LIMIT ?
        ) WHERE lido = 0`)
      .get(...valores, LIMITE_DE_ALERTAS_LISTADOS) as { n: number };
    return linha.n;
  }

  // --- Execuções e conectores ----------------------------------------------

  function iniciarExecucao(inicio: string): number {
    return Number(banco.prepare('INSERT INTO execucoes (inicio) VALUES (?)').run(inicio).lastInsertRowid);
  }

  function concluirExecucao(id: number, fim: string, vagasNovas: number, alertasNovos: number, resultado: ResultadoDaExecucao): void {
    banco.prepare('UPDATE execucoes SET fim = ?, vagas_novas = ?, alertas_novos = ?, resultado = ? WHERE id = ?')
      .run(fim, vagasNovas, alertasNovos, resultado, id);
  }

  /** Quantas das buscas mais recentes, uma depois da outra, terminaram com esse resultado. */
  function execucoesSeguidasCom(resultado: ResultadoDaExecucao): number {
    const linha = banco
      .prepare(`SELECT COUNT(*) AS n FROM execucoes
                WHERE fim IS NOT NULL AND resultado = ?
                  AND id > COALESCE((SELECT MAX(id) FROM execucoes WHERE fim IS NOT NULL AND resultado <> ?), 0)`)
      .get(resultado, resultado) as { n: number };
    return linha.n;
  }

  /**
   * A busca mais recente já terminada. Com `soComConexao`, ignora as que não saíram do lugar
   * por falta de internet ou porque os sites não responderam: é a referência para agendar a
   * próxima busca.
   */
  function ultimaExecucao(soComConexao = false): ResumoExecucao | null {
    const filtro = soComConexao ? "AND resultado NOT IN ('sem-conexao', 'sem-resposta')" : '';
    const linha = banco
      .prepare(`SELECT inicio, fim, vagas_novas, alertas_novos, resultado FROM execucoes
                WHERE fim IS NOT NULL ${filtro} ORDER BY id DESC LIMIT 1`)
      .get() as { inicio: string; fim: string; vagas_novas: number; alertas_novos: number; resultado: ResultadoDaExecucao } | undefined;
    return linha
      ? {
          inicio: linha.inicio,
          fim: linha.fim,
          vagasNovas: linha.vagas_novas,
          alertasNovos: linha.alertas_novos,
          resultado: linha.resultado,
        }
      : null;
  }

  function definirConector(plataforma: Plataforma, situacao: EstadoConector['situacao'], mensagem: string | null, suspensoAte: string | null): void {
    banco
      .prepare(`
        INSERT INTO conectores (plataforma, situacao, mensagem, suspenso_ate) VALUES (?, ?, ?, ?)
        ON CONFLICT (plataforma) DO UPDATE SET situacao = excluded.situacao, mensagem = excluded.mensagem,
                                               suspenso_ate = excluded.suspenso_ate`)
      .run(plataforma, situacao, mensagem, suspensoAte);
  }

  function conectores(): Array<EstadoConector & { suspensoAte: string | null }> {
    const linhas = banco.prepare('SELECT plataforma, situacao, mensagem, suspenso_ate FROM conectores').all() as unknown as Array<{
      plataforma: Plataforma;
      situacao: EstadoConector['situacao'];
      mensagem: string | null;
      suspenso_ate: string | null;
    }>;
    return linhas.map((l) => ({ plataforma: l.plataforma, situacao: l.situacao, mensagem: l.mensagem, suspensoAte: l.suspenso_ate }));
  }

  // --- Documentos (currículo, perfil, configurações) -------------------------

  function lerDocumento<T>(chave: string): T | null {
    const linha = banco.prepare('SELECT valor FROM documentos WHERE chave = ?').get(chave) as { valor: string } | undefined;
    return linha ? (JSON.parse(linha.valor) as T) : null;
  }

  function gravarDocumento(chave: string, valor: unknown): void {
    banco
      .prepare('INSERT INTO documentos (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor')
      .run(chave, JSON.stringify(valor));
  }

  function apagarDocumento(chave: string): void {
    banco.prepare('DELETE FROM documentos WHERE chave = ?').run(chave);
  }

  // --- Apagar tudo -----------------------------------------------------------

  /**
   * Apaga todos os dados do app: as linhas de todas as tabelas, inclusive das que vierem a
   * existir. O esquema fica, e o app volta ao primeiro uso.
   *
   * Apagar uma linha só marca o espaço dela como livre; o texto continuaria no arquivo. Por isso
   * o que está nas tabelas é trocado por zeros ao ser apagado (`secure_delete`), o arquivo é
   * refeito sem as páginas livres (`VACUUM`) e o arquivo auxiliar de gravações (WAL) é
   * esvaziado: o currículo e as vagas não sobram no conteúdo de nenhum dos dois.
   *
   * O que isto não garante: o texto que já estava em páginas livres (apagado ou trocado em outro
   * momento) sai do arquivo quando ele é encurtado, sem passar pelos zeros; e, em SSD, mesmo um
   * trecho sobrescrito pode continuar em blocos antigos do disco, fora do alcance do app.
   *
   * Lança erro quando outro programa está com o banco aberto e impede a limpeza do arquivo. As
   * linhas já foram apagadas, mas o texto ainda pode estar no arquivo; chamar de novo, com o
   * banco livre, termina o serviço.
   */
  function apagarTudo(): void {
    banco.exec('PRAGMA secure_delete = ON');
    const tabelas = banco
      .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as unknown as Array<{ name: string }>;
    emTransacao(banco, () => {
      for (const { name } of tabelas) banco.exec(`DELETE FROM "${name.replaceAll('"', '""')}"`);
    });
    // Os comandos a seguir não podem rodar dentro de uma transação.
    // Os zeros do apagamento estão, por enquanto, só no arquivo auxiliar. Eles precisam chegar ao
    // arquivo principal antes do VACUUM: ele encurta o arquivo, e o trecho cortado voltaria para
    // o disco ainda com o texto antigo.
    esvaziarArquivoAuxiliar();
    banco.exec('VACUUM');
    esvaziarArquivoAuxiliar();
  }

  /**
   * Passa para o arquivo principal o que está no arquivo auxiliar de gravações (WAL) e o esvazia.
   * Quando outra conexão está usando o banco, o SQLite não consegue terminar e diz isso na
   * resposta, sem lançar erro. Aqui vira erro: o conteúdo apagado continuaria no arquivo.
   */
  function esvaziarArquivoAuxiliar(): void {
    const { busy: ocupado } = banco.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get() as { busy: number };
    if (ocupado !== 0) throw new Error('O arquivo de dados está em uso por outro programa e não pôde ser limpo');
  }

  return {
    registrarVaga, desfazerReaberturas, listarVagas, obterVaga, vagaParaDetalhar, vagasSemDescricao,
    registrarTentativaDeDetalhe, registrarErroDeDetalhe, zerarTentativasDeDetalhe, gravarDetalhe, vagasParaAnalise,
    gravarAnalise, definirStatus, vagasParaGaps, contar, contarDentroDoPerfil,
    vagasParaAlertar, criarAlerta, listarAlertas, marcarAlertaComoLido, marcarAlertasDaVagaComoLidos, marcarTodosOsAlertasComoLidos,
    contarAlertasNaoLidos,
    iniciarExecucao, concluirExecucao, ultimaExecucao, execucoesSeguidasCom, definirConector, conectores,
    lerDocumento, gravarDocumento, apagarDocumento, apagarTudo,
    emTransacao: <T>(funcao: () => T) => emTransacao(banco, funcao),
  };
}

export type Repositorio = ReturnType<typeof criarRepositorio>;

interface LinhaParaDetalhar {
  id: number;
  titulo: string;
  empresa: string;
  local: string | null;
  modalidade: string | null;
  nivel: string | null;
  publicada_em: string | null;
  prazo: string | null;
  salario: string | null;
  resumo: string | null;
  detalhe_tentativas: number;
  plataforma: Plataforma;
  id_externo: string;
  url: string;
}

function paraVagaSemDescricao(linha: LinhaParaDetalhar): VagaSemDescricao {
  return {
    id: linha.id,
    tentativas: linha.detalhe_tentativas,
    vaga: {
      plataforma: linha.plataforma,
      idExterno: linha.id_externo,
      url: linha.url,
      titulo: linha.titulo,
      empresa: linha.empresa,
      local: linha.local,
      modalidade: linha.modalidade as Vaga['modalidade'],
      nivel: linha.nivel,
      publicadaEm: linha.publicada_em,
      prazo: linha.prazo,
      salario: linha.salario,
      resumo: linha.resumo,
      descricao: null,
    },
  };
}
