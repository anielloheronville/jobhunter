// Central de Alertas: todas as vagas que atingiram o limite de match, da mais recente para
// a mais antiga. Abrir ou agir sobre um alerta marca como lido.

import { Bell, Bookmark, Check, CheckCheck, ExternalLink, EyeOff, FileUp, RefreshCw, Send } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Alerta, Configuracoes, StatusVaga } from '../../core/dominio.ts';
import { Botao, BotaoDeIcone, LinkBotao } from '../componentes/Botao.tsx';
import { CartaoDeVaga } from '../componentes/CartaoDeVaga.tsx';
import { GrupoDeOpcoes } from '../componentes/Controles.tsx';
import { AvisoDeErro, EsqueletoDeLista, EstadoVazio } from '../componentes/Estados.tsx';
import { Tela } from '../componentes/Tela.tsx';
import { MOTIVO_DE_NAO_SALVAR, useAcoesDeVaga } from '../nucleo/acoesDeVaga.ts';
import { useAvisar } from '../nucleo/avisos.tsx';
import { useDadosDoApp } from '../nucleo/dadosDoApp.tsx';
import { useTelaPronta } from '../nucleo/prontidao.tsx';
import { enderecoDe } from '../nucleo/rotas.ts';
import { useAgora } from '../nucleo/useAgora.ts';
import { useConsulta } from '../nucleo/useConsulta.ts';
import { horaCurta, plural, rotuloDoDia, tempoRelativo } from '../textos.ts';
import { esquecerExibicaoPedidaDeAlertas, exibicaoPedidaDeAlertas } from './exibicaoDeAlertas.ts';
import type { ExibicaoDeAlertas } from './exibicaoDeAlertas.ts';

type Exibicao = ExibicaoDeAlertas;

interface GrupoDoDia {
  rotulo: string;
  alertas: Alerta[];
}

/** Separa os alertas por dia ("Hoje", "Ontem"…), mantendo a ordem do mais recente para o mais antigo. */
function agruparPorDia(alertas: readonly Alerta[], agora: number): GrupoDoDia[] {
  const ordenados = [...alertas].sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));
  const grupos: GrupoDoDia[] = [];
  for (const alerta of ordenados) {
    const rotulo = rotuloDoDia(alerta.criadoEm, agora);
    const ultimo = grupos.at(-1);
    if (ultimo && ultimo.rotulo === rotulo) ultimo.alertas.push(alerta);
    else grupos.push({ rotulo, alertas: [alerta] });
  }
  return grupos;
}

function LinkParaConfiguracoes() {
  return (
    <a href={enderecoDe('configuracoes')} className="rounded-sm font-medium text-destaque hover:underline">
      Configurações
    </a>
  );
}

interface PropriedadesDoTextoSemAlertas {
  configuracoes: Configuracoes;
  /** O perfil tem palavras obrigatórias: sem todas elas, uma vaga não gera alerta. */
  temObrigatorias: boolean;
  /** Há uma busca automática agendada. */
  temProximaBusca: boolean;
}

/**
 * Explica quando um alerta aparece, conforme o que está ligado: só promete o aviso do Windows
 * e a busca automática quando eles de fato vão acontecer.
 */
function TextoSemAlertas({ configuracoes, temObrigatorias, temProximaBusca }: PropriedadesDoTextoSemAlertas) {
  const { limiteAlerta, notificacoes, frequencia, silencioInicio, silencioFim } = configuracoes;
  const temSilencio = silencioInicio !== null && silencioFim !== null;
  const condicao = `Quando uma vaga nova atingir ${limiteAlerta}% de match${
    temObrigatorias ? ' e trouxer todas as suas palavras obrigatórias' : ''
  }, ela aparece aqui`;

  return (
    <>
      <p>
        {notificacoes ? (
          `${condicao} e você recebe um aviso do Windows${temSilencio ? ', menos no horário de silêncio' : ''}.`
        ) : (
          <>
            {condicao}. As notificações do Windows estão desligadas: para receber também o aviso, ligue em{' '}
            <LinkParaConfiguracoes />.
          </>
        )}
      </p>
      {frequencia === 'manual' ? (
        <p className="mt-2">
          As buscas automáticas estão desligadas: o app só procura vagas quando você clica em "Buscar agora". Para ele
          procurar sozinho, escolha uma frequência em <LinkParaConfiguracoes />.
        </p>
      ) : (
        temProximaBusca && <p className="mt-2">O app continua procurando sozinho.</p>
      )}
    </>
  );
}

export function Alertas() {
  const { resumo, configuracoes, busca, iniciarBusca, iniciandoBusca } = useDadosDoApp();
  const consulta = useConsulta(() => window.jobhunter.listarAlertas(), ['alertas', 'vagas']);
  // Só para o texto de quando não há alertas: as palavras obrigatórias entram na condição.
  const perfil = useConsulta(() => window.jobhunter.obterPerfil(), ['perfil']);
  useTelaPronta(!consulta.carregando);

  const avisar = useAvisar();
  const agora = useAgora(60_000);
  const acoes = useAcoesDeVaga(consulta.recarregar);
  const idDoMotivoDeNaoSalvar = useId();
  // Abre em "Todos", a não ser que o indicador do Início tenha pedido só os não lidos.
  const [exibicao, setExibicao] = useState<Exibicao>(exibicaoPedidaDeAlertas);
  useEffect(() => esquecerExibicaoPedidaDeAlertas(), []);
  const [marcandoTodos, setMarcandoTodos] = useState(false);

  const alertas = consulta.dados;
  const naoLidos = alertas?.filter((alerta) => !alerta.lido).length ?? 0;
  const visiveis = useMemo(
    () => (alertas ?? []).filter((alerta) => exibicao === 'todos' || !alerta.lido),
    [alertas, exibicao],
  );
  const grupos = useMemo(() => agruparPorDia(visiveis, agora), [visiveis, agora]);

  function marcarComoLido(alerta: Alerta) {
    if (alerta.lido || !alertas) return;
    // A tela muda na hora; se o motor recusar, a lista é lida de novo.
    consulta.definir(alertas.map((atual) => (atual.id === alerta.id ? { ...atual, lido: true } : atual)));
    window.jobhunter.marcarAlertaComoLido(alerta.id).then(resumo.recarregar, consulta.recarregar);
  }

  async function marcarTodosComoLidos() {
    if (!alertas || naoLidos === 0) return;
    setMarcandoTodos(true);
    try {
      await window.jobhunter.marcarTodosOsAlertasComoLidos();
      consulta.definir(alertas.map((alerta) => ({ ...alerta, lido: true })));
      resumo.recarregar();
      avisar({ tipo: 'sucesso', mensagem: 'Todos os alertas foram marcados como lidos.' });
    } catch {
      avisar({ tipo: 'erro', mensagem: 'Não foi possível marcar os alertas como lidos. Tente de novo.' });
    } finally {
      setMarcandoTodos(false);
    }
  }

  function agir(alerta: Alerta, status: StatusVaga) {
    // O status é um só: salvar uma vaga com candidatura registrada apagaria essa marcação.
    if (status === 'salva' && alerta.vaga.status === 'candidatado') return;
    marcarComoLido(alerta);
    // Clicar de novo em um botão já marcado desfaz a marcação.
    const novo = alerta.vaga.status === status ? 'visualizada' : status;
    void acoes.definirStatus(alerta.vaga, novo);
  }

  function acoesDoAlerta(alerta: Alerta) {
    const { status } = alerta.vaga;
    const jaCandidatada = status === 'candidatado';
    return (
      <>
        <Botao
          tamanho="p"
          variante="suave"
          iconeNoFim={ExternalLink}
          onClick={() => {
            marcarComoLido(alerta);
            void acoes.abrir(alerta.vaga.id);
          }}
        >
          Abrir vaga
        </Botao>
        <Botao
          tamanho="p"
          icone={Bookmark}
          aria-pressed={status === 'salva'}
          disabled={jaCandidatada}
          title={jaCandidatada ? MOTIVO_DE_NAO_SALVAR : undefined}
          aria-describedby={jaCandidatada ? idDoMotivoDeNaoSalvar : undefined}
          onClick={() => agir(alerta, 'salva')}
        >
          {status === 'salva' ? 'Salva' : 'Salvar'}
        </Botao>
        <Botao tamanho="p" icone={Send} aria-pressed={status === 'candidatado'} onClick={() => agir(alerta, 'candidatado')}>
          {status === 'candidatado' ? 'Candidatura enviada' : 'Marcar como candidatado'}
        </Botao>
        <Botao
          tamanho="p"
          variante="fantasma"
          icone={EyeOff}
          aria-pressed={status === 'ignorada'}
          onClick={() => agir(alerta, 'ignorada')}
        >
          {status === 'ignorada' ? 'Ignorada' : 'Ignorar'}
        </Botao>
        {!alerta.lido && (
          <BotaoDeIcone
            rotulo={`Marcar como lido: ${alerta.vaga.titulo}`}
            icone={Check}
            className="ml-auto"
            onClick={() => marcarComoLido(alerta)}
          />
        )}
      </>
    );
  }

  const limite = configuracoes.limiteAlerta;
  const buscando = busca.dados?.emAndamento ?? false;

  let conteudo: ReactNode;
  if (consulta.carregando) {
    conteudo = <EsqueletoDeLista itens={4} altura="h-32" />;
  } else if (!alertas) {
    conteudo = <AvisoDeErro mensagem={consulta.erro ?? 'Não foi possível carregar os alertas.'} aoTentarDeNovo={consulta.recarregar} />;
  } else if (alertas.length === 0) {
    conteudo =
      resumo.dados && !resumo.dados.temCurriculo ? (
        <EstadoVazio
          icone={FileUp}
          titulo="Carregue seu currículo para receber alertas"
          acoes={
            <LinkBotao href={enderecoDe('curriculo')} variante="primario" icone={FileUp}>
              Carregar currículo
            </LinkBotao>
          }
        >
          Os alertas avisam quando uma vaga nova combina com o seu currículo. Sem ele, o app não tem como calcular o match.
        </EstadoVazio>
      ) : (
        <EstadoVazio
          icone={Bell}
          titulo="Nenhum alerta por enquanto"
          acoes={
            <>
              <Botao
                variante="primario"
                icone={RefreshCw}
                carregando={iniciandoBusca}
                disabled={buscando}
                onClick={iniciarBusca}
              >
                {buscando ? 'Buscando…' : 'Buscar agora'}
              </Botao>
              <LinkBotao href={enderecoDe('configuracoes')}>Ajustar o limite</LinkBotao>
            </>
          }
        >
          <TextoSemAlertas
            configuracoes={configuracoes}
            temObrigatorias={(perfil.dados?.obrigatorias.length ?? 0) > 0}
            temProximaBusca={Boolean(busca.dados?.proximaEm)}
          />
        </EstadoVazio>
      );
  } else if (visiveis.length === 0) {
    conteudo = (
      <EstadoVazio
        icone={CheckCheck}
        titulo="Tudo em dia"
        acoes={<Botao onClick={() => setExibicao('todos')}>Ver todos os alertas</Botao>}
      >
        Você já viu todos os alertas. Os próximos aparecem aqui em destaque.
      </EstadoVazio>
    );
  } else {
    conteudo = (
      <div className="space-y-6">
        {grupos.map((grupo) => (
          <section key={grupo.rotulo} aria-label={grupo.rotulo}>
            <h2 className="mb-2.5 text-xs font-semibold tracking-wider text-texto-apagado uppercase">{grupo.rotulo}</h2>
            <ul className="space-y-3">
              {grupo.alertas.map((alerta) => (
                <CartaoDeVaga
                  key={alerta.id}
                  vaga={alerta.vaga}
                  notaDoAlerta={alerta.score}
                  naoLido={!alerta.lido}
                  momento={
                    grupo.rotulo === 'Hoje' ? tempoRelativo(alerta.criadoEm, agora) : `às ${horaCurta(alerta.criadoEm)}`
                  }
                  aoAbrirDetalhe={() => marcarComoLido(alerta)}
                  acoes={acoesDoAlerta(alerta)}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    );
  }

  return (
    <Tela
      titulo="Alertas"
      apoio={
        <>
          Vagas novas com {limite}% de match ou mais.{' '}
          <a href={enderecoDe('configuracoes')} className="rounded-sm font-medium text-destaque hover:underline">
            Mudar o limite
          </a>
        </>
      }
      acoes={
        alertas && alertas.length > 0 ? (
          <>
            <GrupoDeOpcoes
              nome="exibicao-de-alertas"
              rotulo="Quais alertas mostrar"
              valor={exibicao}
              aoMudar={setExibicao}
              opcoes={[
                { valor: 'todos', rotulo: `Todos (${alertas.length})` },
                { valor: 'nao-lidos', rotulo: `Não lidos (${naoLidos})` },
              ]}
            />
            <Botao
              icone={CheckCheck}
              carregando={marcandoTodos}
              disabled={naoLidos === 0}
              onClick={() => void marcarTodosComoLidos()}
            >
              Marcar todos como lidos
            </Botao>
          </>
        ) : undefined
      }
    >
      <p className="sr-only" aria-live="polite">
        {alertas ? (naoLidos === 0 ? 'Nenhum alerta não lido.' : plural(naoLidos, 'alerta não lido.', 'alertas não lidos.')) : ''}
      </p>
      {/* Explicação do botão "Salvar" desabilitado, lida por leitores de tela junto de cada um deles. */}
      <span id={idDoMotivoDeNaoSalvar} hidden>
        {MOTIVO_DE_NAO_SALVAR}
      </span>
      {conteudo}
    </Tela>
  );
}
