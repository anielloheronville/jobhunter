// Todas as leituras e gravações do banco passam por aqui.

import type { Vaga } from '../adapters/tipos.ts';
import { lerLinkSeguro } from '../coleta/links.ts';
import type {
  Alerta,
  AnaliseMatch,
  EstadoConector,
  FiltroDeVagas,
  OrigemDaVaga,
  PerfilBusca,
  Plataforma,
  PlataformaDeBusca,
  ResultadoDaExecucao,
  ResumoExecucao,
  StatusVaga,
  VagaListada,
  VagaRegistro,
} from '../dominio.ts';
import { normalizar, prepararParaBusca } from '../match/normalizacao.ts';
import { emTransacao } from './banco.ts';
import type { Banco } from './banco.ts';
import { chaveDeDeduplicacao, chaveDoAnuncio, cidadeNormalizada, empresaIdentificada, mesmoAnuncio } from './deduplicacao.ts';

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

/**
 * Plataformas cujas vagas saem das listas quando o prazo acaba. Na Himalayas o prazo é o dia em
 * que a vaga sai do ar. Nas outras plataformas ele é informado pela empresa, e a vaga continua na
 * lista com o aviso "Prazo encerrado": quem decide se ainda vale abrir o anúncio é a pessoa.
 */
const ENCERRAM_NO_PRAZO: readonly Plataforma[] = ['himalayas'];
const LISTA_DAS_QUE_ENCERRAM = ENCERRAM_NO_PRAZO.map((plataforma) => `'${plataforma}'`).join(', ');

/** A vaga também veio de uma plataforma cujo prazo é informado pela empresa. */
const temPrazoDaEmpresa = (id: string) => `EXISTS (SELECT 1 FROM vaga_origens p
  WHERE p.vaga_id = ${id} AND p.plataforma NOT IN ('manual', ${LISTA_DAS_QUE_ENCERRAM}))`;

/** A vaga só existe porque a pessoa a colou: nenhuma busca a trouxe. */
const SO_COLADA = "NOT EXISTS (SELECT 1 FROM vaga_origens p WHERE p.vaga_id = v.id AND p.plataforma <> 'manual')";

/** O texto da vaga ainda está por vir da página dela: não há nenhum, ou há só o que a pessoa colou. */
const SEM_DESCRICAO = '(v.descricao IS NULL OR v.descricao_provisoria = 1)';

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
  (SELECT json_group_array(json_object('plataforma', o.plataforma, 'url', NULLIF(o.url, '')) ORDER BY o.rowid)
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
 * Endereço de uma página sem o que não a identifica: os parâmetros (de onde veio o clique, por
 * exemplo) e a barra do fim. `null` para a página inicial de um site, que não é a de uma vaga.
 */
function paginaDoLink(url: string): string | null {
  const lido = lerLinkSeguro(url);
  const caminho = lido?.pathname.replace(/\/+$/, '');
  return lido && caminho ? `${lido.origin}${caminho}` : null;
}

/** Vaga guardada com o mesmo título de outra, com o que é preciso para saber se é o mesmo anúncio. */
interface VagaDeMesmoTitulo {
  id: number;
  empresa: string;
  local: string | null;
  texto: string | null;
  so_colada: number;
  /** Links dos anúncios dela, em uma lista JSON. */
  links: string;
}

/** O que decide quais vagas aparecem nas listas e entram nas contagens. */
export interface Visao {
  perfil: PerfilBusca;
  /** Data de hoje no horário local (AAAA-MM-DD), para saber quais prazos já acabaram. */
  hoje: string;
}

/**
 * Condições que tiram vagas da vista. Todas as listas e contagens usam as mesmas.
 *
 * Fora do perfil de busca: título com palavra a excluir, ou modalidade conhecida e diferente das
 * escolhidas. A vaga colada fica de fora desta regra: o perfil filtra o que o app procura, e
 * essa quem trouxe foi a própria pessoa.
 *
 * Prazo encerrado: só as vagas que vieram apenas de plataformas que pedem isso, menos as que a
 * pessoa salvou ou em que se candidatou.
 */
function condicoesDeVista({ perfil, hoje }: Visao): { sql: string[]; valores: Valor[] } {
  const { sql: doPerfil, valores } = condicoesDoPerfil(perfil);
  const sql: string[] = [];
  if (doPerfil.length > 0) {
    sql.push(`((${doPerfil.join(' AND ')})
      OR EXISTS (SELECT 1 FROM vaga_origens m WHERE m.vaga_id = v.id AND m.plataforma = 'manual'))`);
  }
  sql.push(`(v.prazo IS NULL OR v.prazo >= ? OR v.status IN ('salva', 'candidatado')
    OR EXISTS (SELECT 1 FROM vaga_origens p WHERE p.vaga_id = v.id AND p.plataforma NOT IN (${LISTA_DAS_QUE_ENCERRAM})))`);
  return { sql, valores: [...valores, hoje] };
}

/** A parte do perfil de busca nas condições de vista; vazia quando o perfil não filtra nada. */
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
  const vagaPorChave = banco.prepare(`SELECT v.id, v.vista_por_ultimo_em, ${SO_COLADA} AS so_colada FROM vagas v WHERE v.chave = ?`);
  const trocarChave = banco.prepare('UPDATE vagas SET chave = ? WHERE id = ?');
  const inserirVaga = banco.prepare(`
    INSERT INTO vagas (chave, titulo, empresa, titulo_norm, busca_norm, local, modalidade, nivel, publicada_em,
                       prazo, salario, resumo, descricao, descricao_provisoria, vista_primeiro_em, vista_por_ultimo_em, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const inserirOrigem = banco.prepare('INSERT INTO vaga_origens (plataforma, id_externo, vaga_id, url) VALUES (?, ?, ?, ?)');
  // Uma segunda origem ou uma nova passagem só completa o que estava vazio. A descrição e o prazo
  // têm regras próprias, a seguir.
  const completarVaga = banco.prepare(`
    UPDATE vagas SET
      local = COALESCE(local, ?), modalidade = COALESCE(modalidade, ?), nivel = COALESCE(nivel, ?),
      publicada_em = COALESCE(publicada_em, ?), salario = COALESCE(salario, ?), resumo = COALESCE(resumo, ?),
      vista_por_ultimo_em = ?
    WHERE id = ?`);

  // A descrição de uma plataforma toma o lugar do texto que a pessoa colou, que pode ser só um
  // trecho do anúncio, a não ser que o dela seja o mais completo. Depois disso não muda mais.
  const receberDescricao = banco.prepare(`
    UPDATE vagas AS v SET
      descricao = CASE WHEN length(v.descricao) > length(?1) THEN v.descricao ELSE ?1 END, descricao_provisoria = 0
    WHERE v.id = ?2 AND ${SEM_DESCRICAO}`);
  const receberTextoColado = banco.prepare(
    'UPDATE vagas SET descricao = ?, descricao_provisoria = 1 WHERE id = ? AND descricao IS NULL',
  );

  // Onde o prazo tira a vaga da lista, ele é o dia em que o anúncio sai do ar, e não o fim das
  // inscrições. Ele só vale enquanto a vaga não vem de outra plataforma, e vale sempre o mais
  // recente: um anúncio renovado continuaria escondido pela data antiga.
  const trocarPrazoDoAnuncio = banco.prepare(`UPDATE vagas SET prazo = ? WHERE id = ? AND NOT ${temPrazoDaEmpresa('vagas.id')}`);
  const completarPrazo = banco.prepare('UPDATE vagas SET prazo = COALESCE(prazo, ?) WHERE id = ?');
  const esquecerPrazoDoAnuncio = banco.prepare(
    `UPDATE vagas SET prazo = NULL WHERE id = ?1 AND NOT ${temPrazoDaEmpresa('vagas.id')} AND ${temPrazoDaEmpresa('?2')}`,
  );

  const regravarColada = banco.prepare(`
    UPDATE vagas SET titulo = ?, empresa = ?, titulo_norm = ?, busca_norm = ?, local = ?,
                     modalidade = COALESCE(?, modalidade), descricao = ?, descricao_provisoria = 1, vista_por_ultimo_em = ?
    WHERE id = ?`);
  // A chave que já é de outra vaga continua com ela.
  const trocarChaveSeLivre = banco.prepare('UPDATE OR IGNORE vagas SET chave = ? WHERE id = ?');

  const deMesmoTitulo = (condicao: string) =>
    banco.prepare(`
      SELECT v.id, v.empresa, v.local, COALESCE(v.descricao, v.resumo) AS texto, ${SO_COLADA} AS so_colada,
             (SELECT json_group_array(o.url) FROM vaga_origens o WHERE o.vaga_id = v.id) AS links
      FROM vagas v WHERE v.titulo_norm = ? AND v.vista_por_ultimo_em >= ? ${condicao}
      ORDER BY v.vista_por_ultimo_em, v.id`);
  const vagasDeMesmoTitulo = deMesmoTitulo('');
  const coladasDeMesmoTitulo = deMesmoTitulo("AND v.id IN (SELECT vaga_id FROM vaga_origens WHERE plataforma = 'manual')");

  // A mesma página informada pela pessoa e trazida por uma busca é a mesma vaga, ainda que o título
  // ou a empresa tenham sido escritos de outro jeito. `substr` só adianta a triagem; quem decide é
  // `vagaDaMesmaPagina`.
  const linksDasPlataformas = banco.prepare(
    "SELECT vaga_id, url FROM vaga_origens WHERE plataforma <> 'manual' AND substr(url, 1, length(?1)) = ?1 ORDER BY rowid DESC",
  );
  const linksDasColadas = banco.prepare(
    "SELECT vaga_id, url FROM vaga_origens WHERE plataforma = 'manual' AND substr(url, 1, length(?1)) = ?1 ORDER BY rowid DESC",
  );
  const trocarLink = banco.prepare('UPDATE vaga_origens SET url = ? WHERE plataforma = ? AND id_externo = ?');

  /**
   * Procura a vaga pelo endereço da página dela: uma vaga colada, entre as que vieram das
   * plataformas; uma vaga de plataforma, entre as coladas.
   */
  function vagaDaMesmaPagina({ plataforma, url }: Vaga): number | undefined {
    const pagina = paginaDoLink(url);
    if (pagina === null) return undefined;
    const candidatas = (plataforma === 'manual' ? linksDasPlataformas : linksDasColadas).all(pagina) as unknown as Array<{
      vaga_id: number;
      url: string;
    }>;
    return candidatas.find((origem) => paginaDoLink(origem.url) === pagina)?.vaga_id;
  }

  /**
   * Procura a vaga pelo texto do anúncio, para a vaga colada sem a empresa ou a cidade: entre as de
   * mesmo título, a que traz a mesma descrição. Uma vaga de plataforma só é procurada assim entre
   * as coladas; as das outras plataformas são reconhecidas pela chave.
   */
  function vagaDoMesmoAnuncio(vaga: Vaga, agora: string): number | undefined {
    const texto = vaga.descricao ?? vaga.resumo;
    if (texto === null) return undefined;
    const colada = vaga.plataforma === 'manual';
    const cidade = cidadeNormalizada(vaga.local);
    const desde = new Date(new Date(agora).getTime() - PRAZO_PARA_VAGA_REABERTA_MS).toISOString();
    const candidatas = (colada ? vagasDeMesmoTitulo : coladasDeMesmoTitulo)
      .all(prepararParaBusca(vaga.titulo), desde) as unknown as VagaDeMesmoTitulo[];
    const iguais = candidatas.filter((outra) => {
      const cidadeDaOutra = cidadeNormalizada(outra.local);
      const outraCidade = cidade !== '' && cidadeDaOutra !== '' && cidade !== cidadeDaOutra;
      return !outraCidade && outra.texto !== null && mesmoAnuncio(texto, outra.texto);
    });
    const soColadas = iguais.filter((outra) => outra.so_colada === 1);
    if (!colada) return soColadas.at(-1)?.id;

    // A empresa publica o mesmo texto para várias cidades: não há como saber de qual a pessoa copiou.
    const dePlataforma = iguais.filter((outra) => outra.so_colada === 0);
    if (new Set(dePlataforma.map((outra) => cidadeNormalizada(outra.local))).size === 1) return dePlataforma.at(-1)?.id;

    // Entre duas coladas, um texto parecido ainda pode ser de outra empresa ou de outro anúncio dela.
    if (!empresaIdentificada(vaga.empresa)) return undefined;
    const pagina = paginaDoLink(vaga.url);
    return soColadas.findLast((outra) => {
      const paginas = (JSON.parse(outra.links) as string[]).map(paginaDoLink).filter((lida) => lida !== null);
      const outroLink = pagina !== null && paginas.length > 0 && !paginas.includes(pagina);
      return !outroLink && normalizar(outra.empresa) === normalizar(vaga.empresa);
    })?.id;
  }

  /** Procura a vaga pela empresa, pelo título e pela cidade. */
  function vagaDaMesmaChave(vaga: Vaga, agora: string): number | undefined {
    const chave = chaveDeDeduplicacao(vaga);
    const mesma = vagaPorChave.get(chave) as { id: number; vista_por_ultimo_em: string; so_colada: number } | undefined;
    if (!mesma) return undefined;
    // Para duas vagas coladas isto não basta: quem decide é o texto (`vagaDoMesmoAnuncio`). Juntar
    // dois anúncios diferentes descartaria um dos textos que a pessoa quis analisar.
    if (vaga.plataforma === 'manual' && mesma.so_colada === 1) return undefined;
    const parada = new Date(agora).getTime() - new Date(mesma.vista_por_ultimo_em).getTime() > PRAZO_PARA_VAGA_REABERTA_MS;
    if (!parada) return mesma.id;
    // A vaga foi reaberta com outro anúncio. O registro antigo fica com o seu histórico
    // (situação, alerta, descrição da época) e libera a chave para o anúncio novo.
    trocarChave.run(`${chave}#anterior#${mesma.id}`, mesma.id);
    return undefined;
  }

  /**
   * Colar de novo uma vaga que só veio da pessoa é o jeito de corrigi-la: vale o que ela informou
   * por último. O campo opcional deixado em branco não apaga o que já se sabia.
   */
  function atualizarColada(vaga: Vaga, id: number, agora: string): void {
    const atual = banco.prepare('SELECT empresa, local FROM vagas WHERE id = ?').get(id) as { empresa: string; local: string | null };
    const empresa = empresaIdentificada(vaga.empresa) ? vaga.empresa : atual.empresa;
    const local = vaga.local ?? atual.local;
    regravarColada.run(vaga.titulo, empresa, prepararParaBusca(vaga.titulo), prepararParaBusca(`${vaga.titulo} ${empresa}`),
      local, vaga.modalidade, vaga.descricao, agora, id);
    trocarChaveSeLivre.run(chaveDeDeduplicacao({ ...vaga, empresa, local }), id);
  }

  /** Junta um anúncio a uma vaga que já está no banco. */
  function juntar(vaga: Vaga, id: number, agora: string, origemNova: boolean): void {
    const colada = vaga.plataforma === 'manual';
    if (ENCERRAM_NO_PRAZO.includes(vaga.plataforma)) {
      if (vaga.prazo !== null) trocarPrazoDoAnuncio.run(vaga.prazo, id);
    } else {
      // A primeira plataforma com prazo da empresa apaga o que havia, que era só o do anúncio.
      if (origemNova && !colada) trocarPrazoDoAnuncio.run(vaga.prazo, id);
      completarPrazo.run(vaga.prazo, id);
    }

    if (origemNova) inserirOrigem.run(vaga.plataforma, vaga.idExterno, id, vaga.url);
    // O endereço de uma plataforma não muda; o da vaga colada é o último que a pessoa informou.
    else if (colada && vaga.url !== '') trocarLink.run(vaga.url, vaga.plataforma, vaga.idExterno);

    const { so_colada: soColada } = banco.prepare(`SELECT ${SO_COLADA} AS so_colada FROM vagas v WHERE v.id = ?`).get(id) as { so_colada: number };
    if (soColada === 1) {
      atualizarColada(vaga, id, agora);
      return;
    }
    completarVaga.run(vaga.local, vaga.modalidade, vaga.nivel, vaga.publicadaEm, vaga.salario, vaga.resumo, agora, id);
    if (vaga.descricao !== null) (colada ? receberTextoColado : receberDescricao).run(vaga.descricao, id);
  }

  /**
   * Guarda uma vaga, ou junta à que já existe. `status` vale só para a vaga que ainda não estava
   * no banco: a situação de uma vaga conhecida é da pessoa e não muda aqui.
   */
  function registrarVaga(vaga: Vaga, agora: string, status: StatusVaga = 'nova'): ResultadoDoRegistro {
    return emTransacao(banco, () => {
      const conhecida = origemExistente.get(vaga.plataforma, vaga.idExterno) as { vaga_id: number } | undefined;
      const existente =
        conhecida?.vaga_id ?? vagaDaMesmaPagina(vaga) ?? vagaDoMesmoAnuncio(vaga, agora) ?? vagaDaMesmaChave(vaga, agora);
      if (existente !== undefined) {
        juntar(vaga, existente, agora, conhecida === undefined);
        return { id: existente, nova: false };
      }

      // Uma vaga colada pode ter a mesma empresa, título e cidade de outra: ela fica com chave própria.
      const chave = chaveDeDeduplicacao(vaga);
      const { lastInsertRowid } = inserirVaga.run(
        vagaPorChave.get(chave) ? chaveDoAnuncio(vaga) : chave, vaga.titulo, vaga.empresa, prepararParaBusca(vaga.titulo),
        prepararParaBusca(`${vaga.titulo} ${vaga.empresa}`), vaga.local, vaga.modalidade, vaga.nivel,
        vaga.publicadaEm, vaga.prazo, vaga.salario, vaga.resumo, vaga.descricao, vaga.plataforma === 'manual' ? 1 : 0,
        agora, agora, status,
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
        // O prazo que era só o do anúncio dá lugar ao da empresa, se um dos dois registros o tem.
        esquecerPrazoDoAnuncio.run(par.removida, par.mantida);
        esquecerPrazoDoAnuncio.run(par.mantida, par.removida);
        // O que o anúncio novo trouxe e faltava no antigo é aproveitado, como em uma segunda origem.
        // As colunas do registro alterado levam o nome da tabela: sem ele, o SQLite não sabe se
        // "local" é a do registro antigo ou a do novo.
        banco
          .prepare(`
            UPDATE vagas SET
              local = COALESCE(vagas.local, n.local), modalidade = COALESCE(vagas.modalidade, n.modalidade),
              nivel = COALESCE(vagas.nivel, n.nivel), publicada_em = COALESCE(vagas.publicada_em, n.publicada_em),
              prazo = COALESCE(vagas.prazo, n.prazo), salario = COALESCE(vagas.salario, n.salario),
              resumo = COALESCE(vagas.resumo, n.resumo), descricao = COALESCE(vagas.descricao, n.descricao),
              descricao_provisoria = iif(vagas.descricao IS NULL, n.descricao_provisoria, vagas.descricao_provisoria)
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

  function listarVagas(filtro: FiltroDeVagas, visao: Visao): VagaListada[] {
    const { sql, valores } = condicoesDeVista(visao);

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
        WHERE v.id = ? AND ${SEM_DESCRICAO} AND v.detalhe_tentativas < ? AND v.detalhe_erros < ?`)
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
  function vagasSemDescricao(plataforma: PlataformaDeBusca, limite: number): VagaSemDescricao[] {
    const linhas = banco
      .prepare(`
        SELECT v.id, v.titulo, v.empresa, v.local, v.modalidade, v.nivel, v.publicada_em, v.prazo, v.salario,
               v.resumo, v.detalhe_tentativas, o.plataforma, o.id_externo, o.url
        FROM vagas v JOIN vaga_origens o ON o.vaga_id = v.id
        WHERE o.plataforma = ? AND ${SEM_DESCRICAO} AND v.status != 'ignorada' AND v.detalhe_tentativas < ?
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
    banco.exec(`UPDATE vagas AS v SET detalhe_tentativas = 0, detalhe_erros = 0, detalhe_erro_em = NULL
                WHERE ${SEM_DESCRICAO} AND (detalhe_tentativas > 0 OR detalhe_erros > 0)`);
  }

  function gravarDetalhe(id: number, vaga: Vaga): void {
    receberDescricao.run(vaga.descricao, id);
    banco
      .prepare(`
        UPDATE vagas SET local = COALESCE(?, local), modalidade = COALESCE(?, modalidade),
                         publicada_em = COALESCE(?, publicada_em), prazo = COALESCE(?, prazo),
                         salario = COALESCE(?, salario)
        WHERE id = ?`)
      .run(vaga.local, vaga.modalidade, vaga.publicadaEm, vaga.prazo, vaga.salario, id);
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
  function vagasParaGaps(visao: Visao): Array<{ titulo: string; competencias: string[]; score: number | null }> {
    const { sql, valores } = condicoesDeVista(visao);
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

  /** Quantas das vagas informadas a lista mostra (dentro do perfil de busca e do prazo). */
  function contarVisiveis(ids: number[], visao: Visao): number {
    if (ids.length === 0) return 0;
    const { sql, valores } = condicoesDeVista(visao);
    sql.push(`v.id IN (${ids.map(() => '?').join(', ')})`);
    const linha = banco.prepare(`SELECT COUNT(*) AS n FROM vagas v WHERE ${sql.join(' AND ')}`).get(...valores, ...ids) as { n: number };
    return linha.n;
  }

  function contar(visao: Visao, limiteDeMatch: number) {
    const { sql, valores } = condicoesDeVista(visao);
    const linha = banco
      .prepare(`
        SELECT
          COUNT(*) FILTER (WHERE v.status != 'ignorada') AS total,
          COUNT(*) FILTER (WHERE v.status = 'nova') AS novas,
          COUNT(*) FILTER (WHERE v.status IN ('nova', 'visualizada', 'salva') AND v.score >= ?
                                 AND json_extract(v.analise, '$.parcial') = 0) AS match_alto,
          COUNT(*) FILTER (WHERE v.status = 'candidatado') AS candidaturas
        FROM vagas v WHERE ${sql.join(' AND ')}`)
      .get(limiteDeMatch, ...valores) as { total: number; novas: number; match_alto: number; candidaturas: number };
    return { total: linha.total, novas: linha.novas, matchAlto: linha.match_alto, candidaturas: linha.candidaturas };
  }

  // --- Alertas -------------------------------------------------------------

  /**
   * Vagas que merecem alerta e ainda não têm um: novas, dentro do perfil, com a
   * descrição completa já analisada, match igual ou acima do limite e todas as
   * palavras obrigatórias do perfil presentes. A que só existe porque a pessoa a colou não
   * gera alerta: ela já conhece a vaga.
   */
  function vagasParaAlertar(visao: Visao, limiteDeMatch: number): Array<{ id: number; score: number }> {
    const { sql, valores } = condicoesDeVista(visao);
    sql.push("v.status = 'nova'", 'v.score >= ?', "json_extract(v.analise, '$.parcial') = 0",
      "json_array_length(v.analise, '$.obrigatoriasFaltantes') = 0",
      "EXISTS (SELECT 1 FROM vaga_origens o WHERE o.vaga_id = v.id AND o.plataforma <> 'manual')",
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

  /** Alertas das vagas que a lista ainda mostra, do mais recente para o mais antigo. */
  function listarAlertas(visao: Visao, limite = LIMITE_DE_ALERTAS_LISTADOS): Alerta[] {
    const { sql, valores } = condicoesDeVista(visao);
    const linhas = banco
      .prepare(`
        SELECT a.id AS alerta_id, a.score AS alerta_score, a.criado_em, a.lido, ${COLUNAS_DA_LISTAGEM}
        FROM alertas a JOIN vagas v ON v.id = a.vaga_id WHERE ${sql.join(' AND ')}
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
   * Alertas não lidos entre os que `listarAlertas` devolve por padrão: mesmas condições, mesma
   * ordem e mesmo limite. Um não lido que a Central não mostra não teria como ser lido.
   */
  function contarAlertasNaoLidos(visao: Visao): number {
    const { sql, valores } = condicoesDeVista(visao);
    const linha = banco
      .prepare(`
        SELECT COUNT(*) AS n FROM (
          SELECT a.lido FROM alertas a JOIN vagas v ON v.id = a.vaga_id WHERE ${sql.join(' AND ')}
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

  function definirConector(plataforma: PlataformaDeBusca, situacao: EstadoConector['situacao'], mensagem: string | null, suspensoAte: string | null): void {
    banco
      .prepare(`
        INSERT INTO conectores (plataforma, situacao, mensagem, suspenso_ate) VALUES (?, ?, ?, ?)
        ON CONFLICT (plataforma) DO UPDATE SET situacao = excluded.situacao, mensagem = excluded.mensagem,
                                               suspenso_ate = excluded.suspenso_ate`)
      .run(plataforma, situacao, mensagem, suspensoAte);
  }

  function conectores(): Array<EstadoConector & { suspensoAte: string | null }> {
    const linhas = banco.prepare('SELECT plataforma, situacao, mensagem, suspenso_ate FROM conectores').all() as unknown as Array<{
      plataforma: PlataformaDeBusca;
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
    gravarAnalise, definirStatus, vagasParaGaps, contar, contarVisiveis,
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
