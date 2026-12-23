// Estrutura do app: pergunta se o app está bloqueado por senha (e, se estiver, mostra só a tela
// de bloqueio), decide entre o assistente de primeiro uso e as telas com barra lateral,
// acompanha o endereço ("#/vagas/12") e mantém os dados que várias telas compartilham.

import { LoaderCircle, RotateCcw, TriangleAlert } from 'lucide-react';
import { Component, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Configuracoes, EstadoBusca, EstadoConector, EstadoDoAcesso, ResumoExecucao, Rota } from '../core/dominio.ts';
import { BarraLateral, Marca } from './componentes/BarraLateral.tsx';
import { Botao, LinkBotao } from './componentes/Botao.tsx';
import { AvisoDeErro, BotaoDeReiniciar } from './componentes/Estados.tsx';
import { ProvedorDeAvisos, useAvisar } from './nucleo/avisos.tsx';
import type { Aviso } from './nucleo/avisos.tsx';
import { ProvedorDeDados } from './nucleo/dadosDoApp.tsx';
import type { DadosDoApp } from './nucleo/dadosDoApp.tsx';
import { ProvedorDeProntidao, useProntidao } from './nucleo/prontidao.tsx';
import { enderecoDe, navegar, ROTAS, useEndereco } from './nucleo/rotas.ts';
import type { Endereco } from './nucleo/rotas.ts';
import { useConsulta } from './nucleo/useConsulta.ts';
import { COMO_ENCERRAR_E_ABRIR_DE_NOVO, PLATAFORMAS, plural } from './textos.ts';
import { Alertas } from './telas/Alertas.tsx';
import { Bloqueio } from './telas/Bloqueio.tsx';
import { prepararFiltroDeVagas } from './telas/filtroDeVagas.ts';
import { Gaps } from './telas/Gaps.tsx';
import { Inicio } from './telas/Inicio.tsx';
import { MeuCurriculo } from './telas/MeuCurriculo.tsx';
import { PrimeiroUso } from './telas/PrimeiroUso.tsx';
import { TelaDeConfiguracoes } from './telas/TelaDeConfiguracoes.tsx';
import { Vagas } from './telas/Vagas.tsx';
import { VagasEmVista } from './telas/VagasEmVista.tsx';

// ---------------------------------------------------------------------------
// Proteção contra falhas de uma tela
// ---------------------------------------------------------------------------

interface PropriedadesDoLimite {
  /** Mostra o atalho para a tela inicial (desnecessário quando a falha é nela mesma). */
  oferecerInicio: boolean;
  children: ReactNode;
}

/** Se uma tela falhar ao ser desenhada, o resto do app continua de pé e a pessoa pode tentar de novo. */
class LimiteDeErro extends Component<PropriedadesDoLimite, { falhou: boolean }> {
  state = { falhou: false };

  static getDerivedStateFromError(): { falhou: boolean } {
    return { falhou: true };
  }

  componentDidCatch(erro: unknown): void {
    console.error('Falha ao desenhar a tela:', erro);
  }

  render(): ReactNode {
    if (!this.state.falhou) return this.props.children;
    return (
      <div className="flex h-full flex-col items-center justify-center px-8 text-center">
        <span className="inline-flex size-12 items-center justify-center rounded-full bg-atencao-suave text-atencao">
          <TriangleAlert size={24} aria-hidden="true" />
        </span>
        <h1 className="mt-4 text-base font-semibold text-texto">Algo deu errado nesta tela</h1>
        <p className="mt-1 max-w-md text-sm text-texto-suave">
          Seus dados estão guardados. Tente de novo; se o problema continuar, reinicie o app.
        </p>
        <div className="mt-5 flex max-w-lg flex-wrap justify-center gap-2">
          <Botao variante="primario" icone={RotateCcw} onClick={() => this.setState({ falhou: false })}>
            Tentar de novo
          </Botao>
          {/* Fechar a janela não reinicia nada (ela só se esconde); por isso o reinício é um botão. */}
          <BotaoDeReiniciar />
          {this.props.oferecerInicio && <LinkBotao href={enderecoDe('inicio')}>Ir para o Início</LinkBotao>}
        </div>
      </div>
    );
  }
}

// ---------------------------------------------------------------------------
// Aviso de fim de busca
// ---------------------------------------------------------------------------

/** Os avisos sobre a busca usam esta chave: o mais recente tira da tela o anterior. */
const CHAVE_DO_AVISO_DA_BUSCA = 'busca';

/** Com a próxima busca automática a até este tempo, o aviso diz "em alguns minutos". */
const EM_ALGUNS_MINUTOS_MS = 20 * 60_000;

/** Com a próxima busca automática a até este tempo, o aviso diz "em cerca de meia hora". */
const EM_CERCA_DE_MEIA_HORA_MS = 40 * 60_000;

/** O que houve com uma plataforma ligada que não pôde ser consultada, em uma frase curta. */
function problemaDoConector(conector: EstadoConector): string | null {
  const plataforma = PLATAFORMAS[conector.plataforma];
  if (conector.situacao === 'falha') return `A consulta ${plataforma.a} não funcionou.`;
  if (conector.situacao === 'suspenso') return `${plataforma.sujeito} está em pausa.`;
  return null;
}

/**
 * Aviso que resume a busca que acabou de terminar (`ultima`). O texto parte de como ela
 * terminou: uma busca que não consultou nenhuma plataforma não é anunciada como concluída.
 */
function avisoDoFimDaBusca(estado: EstadoBusca, ultima: ResumoExecucao): Aviso {
  const chave = CHAVE_DO_AVISO_DA_BUSCA;
  const ligadas = estado.conectores.filter((conector) => conector.situacao !== 'desativado');

  if (ultima.resultado === 'sem-conexao') {
    // Só promete nova tentativa quando há busca automática marcada, e sem dizer "em minutos"
    // quando ela está longe (por exemplo, depois de um "Buscar agora" fora de hora).
    let orientacao = 'Verifique sua internet e tente de novo.';
    if (estado.proximaEm) {
      const falta = new Date(estado.proximaEm).getTime() - Date.now();
      orientacao =
        falta <= EM_ALGUNS_MINUTOS_MS
          ? 'Verifique sua internet; o app tenta de novo em alguns minutos.'
          : 'Verifique sua internet; o app tenta de novo na próxima busca automática.';
    }
    return { tipo: 'erro', chave, mensagem: `A busca não foi concluída por falta de conexão. ${orientacao}` };
  }

  if (ultima.resultado === 'sem-resposta') {
    // Erro passageiro nos sites das plataformas. Como na falta de conexão, só promete nova
    // tentativa quando há busca automática marcada, e só diz o prazo quando ela está perto.
    let orientacao = 'Tente de novo mais tarde.';
    if (estado.proximaEm) {
      const falta = new Date(estado.proximaEm).getTime() - Date.now();
      orientacao =
        falta <= EM_CERCA_DE_MEIA_HORA_MS
          ? 'O app tenta de novo em cerca de meia hora.'
          : 'O app tenta de novo na próxima busca automática.';
    }
    return { tipo: 'erro', chave, mensagem: `A busca não foi concluída: as plataformas não responderam. ${orientacao}` };
  }

  if (ultima.resultado === 'sem-plataforma') {
    if (ligadas.length === 0) {
      return {
        tipo: 'erro',
        chave,
        mensagem: 'A busca não foi feita: todas as plataformas estão desligadas. Ligue ao menos uma em Vagas em Vista.',
        acao: { rotulo: 'Ligar plataformas', executar: () => navegar('perfil') },
      };
    }
    // A mensagem de cada plataforma já vem pronta do motor; a de pausa diz em quanto tempo o app volta a tentar.
    const motivos = ligadas
      .filter((conector) => conector.situacao !== 'ok')
      .map((conector) => conector.mensagem ?? problemaDoConector(conector) ?? '');
    const explicacao = [...new Set(motivos)].filter((motivo) => motivo !== '').join(' ');
    return {
      tipo: 'erro',
      chave,
      mensagem: `A busca não conseguiu consultar nenhuma plataforma. ${explicacao || 'Tente de novo em instantes.'}`,
    };
  }

  // A busca funcionou; se alguma plataforma ligada ficou de fora, o aviso diz qual.
  const pendencias = ligadas.map((conector) => problemaDoConector(conector) ?? '').filter((frase) => frase !== '');
  const complemento = pendencias.length > 0 ? ` ${pendencias.join(' ')}` : '';
  const { vagasNovas, alertasNovos } = ultima;

  if (vagasNovas === 0 && alertasNovos > 0) {
    // Acontece quando uma vaga já guardada passa a merecer alerta no meio da busca: a descrição
    // dela foi lida agora, ou o currículo mudou enquanto a busca rodava.
    return {
      tipo: 'sucesso',
      chave,
      mensagem: `Busca concluída. Nenhuma vaga nova, mas ${plural(alertasNovos, 'alerta novo', 'alertas novos')} em vagas já guardadas.${complemento}`,
      acao: { rotulo: 'Ver alertas', executar: () => navegar('alertas') },
    };
  }
  if (vagasNovas === 0) {
    return { tipo: 'info', chave, mensagem: `Busca concluída. Nenhuma vaga nova desta vez.${complemento}` };
  }
  if (alertasNovos > 0) {
    return {
      tipo: 'sucesso',
      chave,
      mensagem: `Busca concluída: ${plural(vagasNovas, 'vaga nova', 'vagas novas')} e ${plural(alertasNovos, 'alerta', 'alertas')}.${complemento}`,
      acao: { rotulo: 'Ver alertas', executar: () => navegar('alertas') },
    };
  }
  return {
    tipo: 'sucesso',
    chave,
    mensagem: `Busca concluída: ${plural(vagasNovas, 'vaga nova', 'vagas novas')}.${complemento}`,
    acao: {
      rotulo: 'Ver vagas',
      executar: () => {
        // O atalho promete as vagas novas: a lista abre com esse filtro, e não com o da última visita.
        prepararFiltroDeVagas({ status: 'nova' });
        navegar('vagas');
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Telas com barra lateral
// ---------------------------------------------------------------------------

function telaDoEndereco(endereco: Endereco): ReactNode {
  switch (endereco.rota) {
    case 'inicio':
      return <Inicio />;
    case 'alertas':
      return <Alertas />;
    case 'vagas':
      return <Vagas parametro={endereco.parametro} />;
    case 'gaps':
      return <Gaps />;
    case 'curriculo':
      return <MeuCurriculo />;
    case 'perfil':
      return <VagasEmVista />;
    case 'configuracoes':
      return <TelaDeConfiguracoes />;
  }
}

interface PropriedadesDoAplicativo {
  endereco: Endereco;
  configuracoes: Configuracoes;
  definirConfiguracoes: (configuracoes: Configuracoes) => void;
  acesso: EstadoDoAcesso;
  definirAcesso: (acesso: EstadoDoAcesso) => void;
}

function Aplicativo({ endereco, configuracoes, definirConfiguracoes, acesso, definirAcesso }: PropriedadesDoAplicativo) {
  const avisar = useAvisar();
  const resumo = useConsulta(
    () => window.jobhunter.resumoGeral(),
    ['vagas', 'alertas', 'curriculo', 'perfil', 'busca', 'configuracoes'],
  );
  const busca = useConsulta(() => window.jobhunter.estadoDaBusca(), ['busca', 'perfil', 'configuracoes']);
  const atualizacao = useConsulta(() => window.jobhunter.estadoDaAtualizacao(), ['atualizacao']);
  const [iniciandoBusca, setIniciandoBusca] = useState(false);

  // `iniciarBusca` é chamada de vários lugares (inclusive de avisos antigos na tela); por
  // isso consulta sempre os dados mais recentes, guardados nestas referências.
  const atuais = useRef({ resumo, busca, iniciando: false });
  useLayoutEffect(() => {
    atuais.current.resumo = resumo;
    atuais.current.busca = busca;
  });

  const iniciarBusca = useCallback(() => {
    const agora = atuais.current;
    if (agora.iniciando || agora.busca.dados?.emAndamento) return;

    if (agora.resumo.dados && !agora.resumo.dados.temPerfil) {
      avisar({
        tipo: 'info',
        mensagem: 'Antes de buscar, diga quais cargos você procura.',
        acao: { rotulo: 'Definir cargos', executar: () => navegar('perfil') },
      });
      return;
    }

    agora.iniciando = true;
    setIniciandoBusca(true);
    window.jobhunter
      .buscarAgora()
      .then(
        () => atuais.current.busca.recarregar(),
        () =>
          avisar({
            tipo: 'erro',
            chave: CHAVE_DO_AVISO_DA_BUSCA,
            mensagem: 'Não foi possível iniciar a busca. Verifique sua internet e tente de novo em instantes.',
          }),
      )
      .finally(() => {
        atuais.current.iniciando = false;
        setIniciandoBusca(false);
      });
  }, [avisar]);

  // Quando uma busca termina, um aviso resume o resultado. O sinal é a chegada de uma execução
  // nova, e não ter visto a busca em andamento: quando nenhuma plataforma pode ser consultada,
  // a busca começa e termina no mesmo instante, e a pessoa precisa de retorno do mesmo jeito.
  // `undefined` até a primeira leitura; depois, o fim da última execução já vista (`null` sem nenhuma).
  const fimVisto = useRef<string | null | undefined>(undefined);
  const estadoDaBusca = busca.dados;
  useEffect(() => {
    if (!estadoDaBusca) return;
    const fim = estadoDaBusca.ultima?.fim ?? null;
    // Na primeira leitura não há o que anunciar: a última busca terminou antes de a janela abrir.
    if (fimVisto.current === undefined) {
      fimVisto.current = fim;
      return;
    }
    if (estadoDaBusca.emAndamento || fim === fimVisto.current) return;
    fimVisto.current = fim;
    if (estadoDaBusca.ultima) avisar(avisoDoFimDaBusca(estadoDaBusca, estadoDaBusca.ultima));
  }, [estadoDaBusca, avisar]);

  const dados = useMemo<DadosDoApp>(
    () => ({ resumo, busca, atualizacao, configuracoes, definirConfiguracoes, iniciarBusca, iniciandoBusca, acesso, definirAcesso }),
    [resumo, busca, atualizacao, configuracoes, definirConfiguracoes, iniciarBusca, iniciandoBusca, acesso, definirAcesso],
  );

  const conteudo = useRef<HTMLElement>(null);

  return (
    <ProvedorDeDados value={dados}>
      <div className="relative flex h-full">
        {/* Primeiro item ao navegar pelo teclado: leva direto à tela, sem passar pelo menu. */}
        <button
          type="button"
          onClick={() => conteudo.current?.focus()}
          className="absolute top-3 left-3 z-50 -translate-y-20 rounded-lg bg-destaque px-3.5 py-2 text-sm font-medium text-sobre-destaque transition-transform focus-visible:translate-y-0"
        >
          Pular para o conteúdo
        </button>

        <BarraLateral rotaAtual={endereco.rota} />

        <main ref={conteudo} tabIndex={-1} className="min-w-0 flex-1 bg-fundo outline-none">
          {/* A chave reinicia a proteção ao trocar de tela. */}
          <LimiteDeErro key={endereco.rota} oferecerInicio={endereco.rota !== 'inicio'}>
            {telaDoEndereco(endereco)}
          </LimiteDeErro>
        </main>
      </div>
    </ProvedorDeDados>
  );
}

// ---------------------------------------------------------------------------
// Raiz
// ---------------------------------------------------------------------------

/** Tela cheia para os instantes iniciais e para falhas que impedem o app de abrir. */
function TelaCheia({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 bg-fundo px-8 text-center">
      <Marca tamanho="g" />
      {children}
    </div>
  );
}

/** Avisa aos testes automatizados qual tela está na janela e se ela terminou de carregar. */
function marcarRaiz(rota: string, pronto: boolean): void {
  const raiz = document.getElementById('raiz');
  if (!raiz) return;
  raiz.dataset.rota = rota;
  raiz.dataset.pronto = pronto ? 'true' : 'false';
}

interface PropriedadesDoAppAberto {
  acesso: EstadoDoAcesso;
  definirAcesso: (acesso: EstadoDoAcesso) => void;
}

/** O app com a porta aberta: sem senha, ou com a senha já conferida. Só aqui os dados são lidos. */
function AppAberto({ acesso, definirAcesso }: PropriedadesDoAppAberto) {
  const endereco = useEndereco();
  const configuracoes = useConsulta(() => window.jobhunter.obterConfiguracoes(), ['configuracoes']);

  const emPrimeiroUso = configuracoes.dados !== undefined && !configuracoes.dados.primeiroUsoConcluido;
  const nomeDaRota = emPrimeiroUso ? 'primeiro-uso' : endereco.rota;
  const chave = emPrimeiroUso
    ? 'primeiro-uso'
    : endereco.parametro === null
      ? endereco.rota
      : `${endereco.rota}/${endereco.parametro}`;
  const prontidao = useProntidao(chave);

  // Os testes automatizados acompanham estes dois atributos no elemento raiz da página.
  useLayoutEffect(() => marcarRaiz(nomeDaRota, prontidao.pronto), [nomeDaRota, prontidao.pronto]);

  if (configuracoes.dados === undefined) {
    return configuracoes.erro ? (
      <TelaCheia>
        <div className="w-full max-w-lg text-left">
          <AvisoDeErro mensagem="O JobHunter não conseguiu ler suas configurações." aoTentarDeNovo={configuracoes.recarregar} />
        </div>
      </TelaCheia>
    ) : (
      <TelaCheia>
        <p role="status" className="flex items-center gap-2 text-sm text-texto-suave">
          <LoaderCircle size={16} className="animate-spin text-destaque" aria-hidden="true" />
          Abrindo…
        </p>
      </TelaCheia>
    );
  }

  return (
    <ProvedorDeProntidao valor={prontidao.valor}>
      {emPrimeiroUso ? (
        <PrimeiroUso
          configuracoes={configuracoes.dados}
          aoConcluir={configuracoes.definir}
          temSenha={acesso.temSenha}
          aoCriarSenha={definirAcesso}
        />
      ) : (
        <Aplicativo
          endereco={endereco}
          configuracoes={configuracoes.dados}
          definirConfiguracoes={configuracoes.definir}
          acesso={acesso}
          definirAcesso={definirAcesso}
        />
      )}
    </ProvedorDeProntidao>
  );
}

function Raiz() {
  // A primeira pergunta ao processo principal é sempre esta. Enquanto ele disser que o app está
  // bloqueado, nenhuma outra função é chamada: só a tela de bloqueio existe.
  const [acesso, setAcesso] = useState<EstadoDoAcesso | undefined>(undefined);
  const [semResposta, setSemResposta] = useState(false);

  const consultarAcesso = useCallback(() => {
    setSemResposta(false);
    window.jobhunter.estadoDoAcesso().then(setAcesso, () => setSemResposta(true));
  }, []);
  useEffect(consultarAcesso, [consultarAcesso]);

  const bloqueado = acesso?.bloqueado === true;
  const aberto = acesso !== undefined && !bloqueado;

  // A tela de bloqueio não carrega dados: está pronta assim que aparece.
  useLayoutEffect(() => {
    if (bloqueado) marcarRaiz('bloqueio', true);
  }, [bloqueado]);

  // O processo principal pode pedir uma tela, por exemplo ao clicar em uma notificação. Com o
  // app bloqueado (ou antes de se saber se está), o pedido fica guardado e é atendido assim que
  // a senha certa entra.
  const rotaPedida = useRef<Rota | null>(null);
  const abertoAgora = useRef(aberto);
  useLayoutEffect(() => {
    abertoAgora.current = aberto;
  });
  useEffect(
    () =>
      window.jobhunter.aoNavegar((rota) => {
        if (!ROTAS.includes(rota)) return;
        if (abertoAgora.current) navegar(rota);
        else rotaPedida.current = rota;
      }),
    [],
  );
  useEffect(() => {
    if (!aberto || rotaPedida.current === null) return;
    navegar(rotaPedida.current);
    rotaPedida.current = null;
  }, [aberto]);

  // Um arquivo solto fora da área de envio não deve fazer nada (o padrão seria abri-lo na janela).
  useEffect(() => {
    const recusar = (evento: DragEvent) => {
      if (evento.defaultPrevented) return;
      evento.preventDefault();
      if (evento.dataTransfer) evento.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', recusar);
    window.addEventListener('drop', recusar);
    return () => {
      window.removeEventListener('dragover', recusar);
      window.removeEventListener('drop', recusar);
    };
  }, []);

  if (acesso === undefined) {
    return semResposta ? (
      <TelaCheia>
        <div className="w-full max-w-lg text-left">
          <AvisoDeErro mensagem="O JobHunter não conseguiu abrir." aoTentarDeNovo={consultarAcesso} />
        </div>
      </TelaCheia>
    ) : (
      <TelaCheia>
        <p role="status" className="flex items-center gap-2 text-sm text-texto-suave">
          <LoaderCircle size={16} className="animate-spin text-destaque" aria-hidden="true" />
          Abrindo…
        </p>
      </TelaCheia>
    );
  }

  if (bloqueado) {
    return <Bloqueio estado={acesso} aoDesbloquear={() => setAcesso({ ...acesso, bloqueado: false, esperaAte: null })} />;
  }

  return <AppAberto acesso={acesso} definirAcesso={setAcesso} />;
}

export function App() {
  return (
    <ProvedorDeAvisos>
      <Raiz />
    </ProvedorDeAvisos>
  );
}

/** Exibida quando a ponte com o motor local não existe (o app não abriu direito). */
export function SemMotor() {
  return (
    <TelaCheia>
      <div className="max-w-md">
        <h1 className="text-base font-semibold text-texto">O JobHunter não conseguiu iniciar</h1>
        {/* Sem a ponte não há como oferecer um botão de reinício; fechar a janela também não reinicia nada. */}
        <p className="mt-1 text-sm text-texto-suave">
          Fechar esta janela não encerra o app: ele continua aberto perto do relógio. {COMO_ENCERRAR_E_ABRIR_DE_NOVO}
        </p>
        <p className="mt-2 text-sm text-texto-suave">Se o problema continuar, instale novamente a versão mais recente.</p>
      </div>
    </TelaCheia>
  );
}
