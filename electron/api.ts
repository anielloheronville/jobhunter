// Contrato entre a interface e o processo principal. A interface só enxerga estas
// funções, expostas pelo preload em `window.jobhunter`; ela não tem acesso direto ao
// Node nem ao sistema.

import type {
  Alerta,
  AnaliseDeGaps,
  AssuntoDeMudanca,
  CompetenciaDoCurriculo,
  Configuracoes,
  Curriculo,
  EstadoBusca,
  EstadoDoAcesso,
  FiltroDeVagas,
  FonteDeCursos,
  NovaSenha,
  PerfilBusca,
  Plataforma,
  ResultadoDoDesbloqueio,
  ResumoGeral,
  Rota,
  StatusVaga,
  VagaListada,
  VagaRegistro,
} from '../core/dominio.ts';

export interface ApiJobHunter {
  // Visão geral
  resumoGeral(): Promise<ResumoGeral>;

  // Vagas
  listarVagas(filtro?: FiltroDeVagas): Promise<VagaListada[]>;
  obterVaga(id: number): Promise<VagaRegistro | null>;
  definirStatusDaVaga(id: number, status: StatusVaga): Promise<void>;
  /**
   * Abre a vaga original no navegador padrão e, se ela ainda estava como "nova",
   * passa para "visualizada". Devolve `false` se o link for recusado.
   */
  abrirVaga(id: number, plataforma?: Plataforma): Promise<boolean>;
  /** Abre no navegador a busca de vagas do LinkedIn para o cargo informado. */
  abrirBuscaNoLinkedin(cargo: string): Promise<boolean>;

  // Alertas
  listarAlertas(): Promise<Alerta[]>;
  marcarAlertaComoLido(id: number): Promise<void>;
  marcarTodosOsAlertasComoLidos(): Promise<void>;

  // Currículo
  obterCurriculo(): Promise<Curriculo | null>;
  /** Guarda o texto extraído do arquivo, identifica as competências e recalcula o match das vagas. */
  salvarCurriculo(dados: { nomeArquivo: string; texto: string }): Promise<Curriculo>;
  /** Rejeita, com mensagem para a pessoa, nomes vazios ou de uma letra só que o app não conhece. */
  adicionarCompetencia(rotulo: string): Promise<Curriculo>;
  removerCompetencia(id: string): Promise<Curriculo>;
  /** Desfaz uma remoção: devolve a competência ao currículo como ela era (lida do arquivo ou adicionada à mão). */
  restaurarCompetencia(competencia: CompetenciaDoCurriculo): Promise<Curriculo>;
  removerCurriculo(): Promise<void>;
  /** Nomes de competências conhecidas que começam com ou contêm o texto digitado (até 8). */
  sugerirCompetencias(texto: string): Promise<string[]>;

  // Vagas em Vista
  obterPerfil(): Promise<PerfilBusca>;
  salvarPerfil(perfil: PerfilBusca): Promise<PerfilBusca>;

  // Análise de gaps do cargo pretendido
  analiseDeGaps(): Promise<AnaliseDeGaps>;
  /** Abre no navegador uma busca de cursos sobre a competência, na fonte escolhida. */
  abrirCursos(competencia: string, fonte: FonteDeCursos): Promise<boolean>;

  // Buscas
  estadoDaBusca(): Promise<EstadoBusca>;
  /** Inicia uma busca agora. A promessa resolve quando a busca começa; o andamento chega por `aoMudar`. */
  buscarAgora(): Promise<void>;

  // Configurações
  obterConfiguracoes(): Promise<Configuracoes>;
  salvarConfiguracoes(mudancas: Partial<Configuracoes>): Promise<Configuracoes>;
  /** Encerra o app de verdade. Fechar a janela só o esconde, para as buscas automáticas continuarem. */
  encerrarApp(): Promise<void>;
  /** Encerra o app e o abre de novo. É o que resolve quando algo deixa de responder. */
  reiniciarApp(): Promise<void>;

  // Senha do app (local e opcional: impede abrir o app, não criptografa os arquivos)
  /** Com o app bloqueado, só esta função, `desbloquear` e `apagarTudoERecomecar` são atendidas. */
  estadoDoAcesso(): Promise<EstadoDoAcesso>;
  /** Tenta abrir o app. Depois de várias senhas erradas seguidas, as tentativas entram em pausa. */
  desbloquear(senha: string): Promise<ResultadoDoDesbloqueio>;
  /**
   * Cria a senha ou troca a que existe (aí `atual` é obrigatória). Rejeita, com mensagem para a
   * pessoa, senha fora do tamanho, dica que contém a senha e senha atual errada.
   */
  definirSenha(dados: NovaSenha): Promise<EstadoDoAcesso>;
  /** Desliga a senha. Rejeita, com mensagem para a pessoa, quando a senha atual não confere. */
  removerSenha(atual: string): Promise<EstadoDoAcesso>;
  /** Bloqueia o app na hora: a janela é recarregada e passa a pedir a senha. */
  bloquearAgora(): Promise<void>;
  /**
   * O caminho de quem esqueceu a senha: apaga todos os dados do app neste computador (currículo,
   * vagas, alertas, configurações e a própria senha), desfaz o início junto com o Windows e
   * reinicia o app, que volta ao primeiro uso. Não há como desfazer.
   */
  apagarTudoERecomecar(): Promise<void>;

  // Eventos vindos do processo principal. As duas funções devolvem outra que cancela a inscrição.
  /** Avisa que os dados de um assunto mudaram e devem ser lidos de novo. */
  aoMudar(ouvinte: (assunto: AssuntoDeMudanca) => void): () => void;
  /** Pede para a interface ir a uma tela, por exemplo ao clicar em uma notificação. */
  aoNavegar(ouvinte: (rota: Rota) => void): () => void;
}

/** Nomes dos canais de comunicação. Cada função da API usa o canal de mesmo nome. */
export const CANAL_DE_CHAMADA = 'jobhunter:chamar';
export const CANAL_DE_MUDANCA = 'jobhunter:mudou';
export const CANAL_DE_NAVEGACAO = 'jobhunter:navegar';

/** Funções da API que a interface pode chamar; qualquer outro nome é recusado. */
export const FUNCOES_PERMITIDAS = [
  'resumoGeral',
  'listarVagas',
  'obterVaga',
  'definirStatusDaVaga',
  'abrirVaga',
  'abrirBuscaNoLinkedin',
  'listarAlertas',
  'marcarAlertaComoLido',
  'marcarTodosOsAlertasComoLidos',
  'obterCurriculo',
  'salvarCurriculo',
  'adicionarCompetencia',
  'removerCompetencia',
  'restaurarCompetencia',
  'removerCurriculo',
  'sugerirCompetencias',
  'obterPerfil',
  'salvarPerfil',
  'analiseDeGaps',
  'abrirCursos',
  'estadoDaBusca',
  'buscarAgora',
  'obterConfiguracoes',
  'salvarConfiguracoes',
  'encerrarApp',
  'reiniciarApp',
  'estadoDoAcesso',
  'desbloquear',
  'definirSenha',
  'removerSenha',
  'bloquearAgora',
  'apagarTudoERecomecar',
] as const satisfies ReadonlyArray<keyof ApiJobHunter>;

export type FuncaoDaApi = (typeof FUNCOES_PERMITIDAS)[number];
