import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  powerMonitor,
  session,
  shell,
  Tray,
} from 'electron';
import type { IpcMainInvokeEvent, MenuItemConstructorOptions } from 'electron';
import path from 'node:path';
import { chamadaPermitida, criarAcesso } from '../core/acesso.ts';
import type { Acesso } from '../core/acesso.ts';
import { criarAdaptadorEmpregos } from '../core/adapters/empregos.ts';
import { criarAdaptadorGupy } from '../core/adapters/gupy.ts';
import { criarAdaptadorHimalayas } from '../core/adapters/himalayas.ts';
import { criarAdaptadorSolides } from '../core/adapters/solides.ts';
import { criarAdaptadorVagas } from '../core/adapters/vagas.ts';
import { criarClienteHttp, USER_AGENT_PADRAO } from '../core/coleta/http.ts';
import { lerLinkSeguro, linkPermitido } from '../core/coleta/links.ts';
import { abrirBanco } from '../core/database/banco.ts';
import type { Banco } from '../core/database/banco.ts';
import { criarRepositorio } from '../core/database/repositorio.ts';
import type { Repositorio } from '../core/database/repositorio.ts';
import type { Alerta, AssuntoDeMudanca, Rota } from '../core/dominio.ts';
import { criarDicionario } from '../core/match/dicionario.ts';
import type { DadosDoDicionario } from '../core/match/dicionario.ts';
import { criarMotor } from '../core/motor.ts';
import type { Motor } from '../core/motor.ts';
import { emHorarioDeSilencio } from '../core/servicos/agendador.ts';
import dadosDoDicionario from '../dados/competencias.json';
import { CANAL_DE_CHAMADA, CANAL_DE_MUDANCA, CANAL_DE_NAVEGACAO } from './api.ts';
import { criarAtualizador, funcoesDeAtualizacao } from './atualizacao.ts';
import type { Atualizador, FonteDeVersoes } from './atualizacao.ts';
import { criarAtendente, criarTrava, funcoesDeAcesso, montarTabela } from './canal.ts';
import type { Trava } from './canal.ts';
import { criarFonteDeVersoes } from './fonteDeVersoes.ts';
import { criarRegistroDeNotificacoes, horaDeAvisarDaVersao, textoDoAvisoDeAtualizacao, textoDoAvisoDeVagas } from './notificacoes.ts';
import type { AvisoDeVersao, TextoDeNotificacao } from './notificacoes.ts';
import { emRoteiroDeTeste, executarRoteiroSePedido, prepararReinicioEmRoteiro, prepararRoteiroDeTeste } from './roteiroDeTeste.ts';

const ID_DO_APP = 'app.jobhunter.desktop';
const URL_DE_DESENVOLVIMENTO = app.isPackaged ? undefined : process.env.VITE_DEV_SERVER_URL;
const INTERVALO_DA_AGENDA_MS = 30_000;
const ARGUMENTO_OCULTO = '--oculto';
/** Depois de apagar os dados, o app não espera mais do que isto pela limpeza do navegador embutido antes de reiniciar. */
const ESPERA_PELA_LIMPEZA_MS = 3000;

// Fora da versão empacotada, os dados podem ir para outra pasta (testes e desenvolvimento).
if (!app.isPackaged && process.env.JOBHUNTER_DADOS) {
  app.setPath('userData', path.resolve(process.env.JOBHUNTER_DADOS));
}

prepararRoteiroDeTeste();

/**
 * A barra de menus fica escondida e aparece com Alt. O menu padrão do Electron é em inglês e
 * traz itens de desenvolvedor (recarregar a janela, abrir o console); este tem só o que serve
 * a quem usa o app: sair e mudar o tamanho do texto, que ajuda quem enxerga pouco.
 */
function definirMenu(): void {
  const deDesenvolvimento: MenuItemConstructorOptions[] = app.isPackaged
    ? []
    : [{ type: 'separator' }, { role: 'reload', label: 'Recarregar' }, { role: 'toggleDevTools', label: 'Ferramentas de desenvolvimento' }];
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: 'Arquivo', submenu: [{ label: 'Sair', click: sair }] },
      {
        label: 'Exibir',
        submenu: [
          { role: 'zoomIn', label: 'Aumentar o texto' },
          { role: 'zoomOut', label: 'Diminuir o texto' },
          { role: 'resetZoom', label: 'Tamanho normal' },
          ...deDesenvolvimento,
        ],
      },
    ]),
  );
}

let janela: BrowserWindow | null = null;
let bandeja: Tray | null = null;
let banco: Banco | null = null;
let repositorio: Repositorio | null = null;
let motor: Motor | null = null;
let acesso: Acesso | null = null;
let atualizador: Atualizador | null = null;
/**
 * Guarda o estado "bloqueado": `true` enquanto o app espera a senha. O estado mora só aqui, no
 * processo principal: a interface pergunta e mostra a tela de bloqueio, mas quem recusa as
 * chamadas é o canal (ver `registrarCanal` e canal.ts).
 */
let trava: Trava | null = null;
/** Passa a `true` quando os dados foram apagados e o app está reiniciando: nada mais é atendido. */
let recomecando = false;
let agenda: ReturnType<typeof setInterval> | undefined;
let encerrando = false;
/** Tela que o clique na notificação mais recente deve abrir. */
let rotaDaNotificacao: Rota | undefined;
// As notificações emitidas ficam guardadas aqui: sem isso o coletor de lixo pode levá-las, e é
// por aqui que elas são recolhidas quando o app é bloqueado.
const notificacoesEmitidas = criarRegistroDeNotificacoes();

const caminhoDoIcone = () => path.join(__dirname, '..', 'recursos', 'icone.png');

function abrirNoNavegador(url: string): boolean {
  // Em testes automatizados o endereço só é registrado: nada abre no navegador de quem testa.
  if (emRoteiroDeTeste()) {
    console.log('[roteiro] abriria no navegador =>', url);
    return true;
  }
  void shell.openExternal(url);
  return true;
}

/** Abre no navegador os endereços dos sites que o app conhece; qualquer outro é recusado. */
function abrirExterno(url: string): boolean {
  return linkPermitido(url) && abrirNoNavegador(url);
}

/**
 * A única saída para um site desconhecido. O endereço vem do motor, que o lê da vaga colada
 * gravada no banco, depois de a pessoa ver o endereço inteiro na tela e confirmar.
 */
function abrirLinkConfirmado(url: string): boolean {
  const link = lerLinkSeguro(url);
  return link !== null && abrirNoNavegador(link.href);
}

function mostrarJanela(rota?: Rota): void {
  if (!janela) janela = criarJanela();
  if (janela.isMinimized()) janela.restore();
  janela.show();
  janela.focus();
  if (rota) irPara(janela, rota);
}

/** Pede à interface para abrir uma tela. Se ela ainda estiver carregando, espera ficar pronta. */
function irPara(alvo: BrowserWindow, rota: Rota): void {
  const enviar = () => {
    if (!alvo.isDestroyed()) alvo.webContents.send(CANAL_DE_NAVEGACAO, rota);
  };
  if (!alvo.webContents.isLoading()) return enviar();
  // Acontece quando o app é aberto pelo clique em uma notificação antiga. O pequeno intervalo
  // dá tempo de a interface começar a ouvir os pedidos depois de carregada.
  alvo.webContents.once('did-finish-load', () => setTimeout(enviar, 800));
}

function criarJanela(): BrowserWindow {
  const nova = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 620,
    title: 'JobHunter',
    icon: caminhoDoIcone(),
    // Mesma cor de fundo da interface (src/index.css), para a janela não piscar ao abrir.
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f172a' : '#f8fafc',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
      // O corretor ortográfico do Chromium pode baixar dicionários de um servidor externo;
      // desligado, o app só faz as conexões que a pessoa conhece (as plataformas de vagas e a
      // página de versões no GitHub).
      spellcheck: false,
    },
  });

  // A janela do app nunca navega para fora nem abre outras janelas: links externos
  // vão para o navegador padrão, e só os de sites conhecidos.
  nova.webContents.setWindowOpenHandler(({ url }) => {
    abrirExterno(url);
    return { action: 'deny' };
  });
  nova.webContents.on('will-navigate', (evento, url) => {
    if (URL_DE_DESENVOLVIMENTO && url.startsWith(URL_DE_DESENVOLVIMENTO)) return;
    evento.preventDefault();
  });

  // Fechar a janela mantém o app na bandeja, para as buscas automáticas continuarem.
  // Sem o ícone da bandeja não haveria como reabrir nem encerrar; nesse caso fechar encerra.
  nova.on('close', (evento) => {
    if (encerrando || !bandeja) return;
    evento.preventDefault();
    nova.hide();
    // Com senha, a janela fechada fica bloqueada: quem a reabrir pela bandeja precisa da senha.
    bloquear();
    void avisarQueContinuaAberto();
  });
  nova.on('closed', () => {
    if (janela === nova) janela = null;
    // A janela deixou de existir sem passar pelo fechamento acima e o app segue na bandeja:
    // a próxima janela também começa pedindo a senha.
    if (!encerrando) bloquear();
  });

  if (URL_DE_DESENVOLVIMENTO) {
    void nova.loadURL(URL_DE_DESENVOLVIMENTO);
  } else {
    void nova.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
  return nova;
}

function sair(): void {
  encerrando = true;
  app.quit();
}

function reiniciar(): void {
  // O app que volta herda as variáveis de ambiente deste; em teste, não deve repetir o roteiro.
  prepararReinicioEmRoteiro();
  // Quem pede para reiniciar quer ver a janela de novo: sem isto, o app aberto pelo Windows
  // no login (com --oculto) voltaria escondido no ícone perto do relógio.
  app.relaunch({ args: process.argv.slice(1).filter((argumento) => argumento !== ARGUMENTO_OCULTO) });
  sair();
}

/**
 * Bloqueia o app, se houver senha definida: daqui em diante o canal só atende a tela de bloqueio.
 * As buscas automáticas seguem normalmente.
 */
function bloquear(): void {
  trava?.bloquear();
}

/** Diz se há senha definida. Depois de os dados serem apagados não há mais o que consultar. */
function temSenha(): boolean {
  return acesso?.estado().temSenha ?? false;
}

/** `true` enquanto o app espera a senha. Sem a trava (antes de iniciar, ou com os dados apagados), conta como bloqueado. */
function estaBloqueado(): boolean {
  return trava?.bloqueado() ?? true;
}

/**
 * O que acontece a cada bloqueio. Os avisos emitidos com o app aberto mostram título de vaga e
 * empresa, e continuariam na central de notificações do Windows: são recolhidos. A janela é
 * recarregada pelo processo principal, para nada do que estava na tela (vagas, currículo,
 * alertas) continuar na memória da interface; ao voltar, ela pergunta o estado e mostra só o
 * pedido de senha.
 */
function aoBloquear(): void {
  notificacoesEmitidas.recolherAsQueMostramDados();
  if (janela && !janela.isDestroyed()) janela.webContents.reload();
}

/**
 * "Buscar vagas agora", no menu do ícone perto do relógio. Passa pelo mesmo portão das chamadas
 * da interface: com o app bloqueado, quem não sabe a senha não dispara buscas (elas gravam vagas
 * e, repetidas, podem levar uma plataforma a recusar as consultas). O clique mostra a janela,
 * que pede a senha.
 */
function buscarPelaBandeja(): void {
  if (!chamadaPermitida('buscarAgora', estaBloqueado())) {
    mostrarJanela();
    return;
  }
  void motor?.buscarAgora();
}

async function atualizarBandeja(): Promise<void> {
  if (!bandeja || !motor) return;
  const { alertasNaoLidos } = await motor.resumoGeral();
  const sufixo = alertasNaoLidos === 0 ? '' : alertasNaoLidos === 1 ? ' - 1 alerta novo' : ` - ${alertasNaoLidos} alertas novos`;
  bandeja.setToolTip(`JobHunter${sufixo}`);
}

function criarBandeja(): void {
  const icone = nativeImage.createFromPath(caminhoDoIcone());
  if (icone.isEmpty()) {
    // Sem o ícone o app funciona, mas fechar a janela passa a encerrá-lo (ver criarJanela).
    console.warn('Ícone da bandeja não encontrado em', caminhoDoIcone());
    return;
  }
  bandeja = new Tray(icone.resize({ width: 16, height: 16 }));
  definirMenuDaBandeja();
  bandeja.on('click', () => mostrarJanela());
  void atualizarBandeja();
}

/** Com uma versão nova pronta, o menu do ícone também leva a ela. */
let menuOfereceAtualizacao: boolean | null = null;

function definirMenuDaBandeja(): void {
  const oferecer = atualizador?.estado().situacao === 'pronta';
  if (!bandeja || oferecer === menuOfereceAtualizacao) return;
  menuOfereceAtualizacao = oferecer;
  // Leva ao botão da janela, em vez de instalar daqui: é lá que o app avisa do que não foi salvo.
  const deAtualizacao: MenuItemConstructorOptions[] = oferecer
    ? [{ label: 'Atualização pronta…', click: () => mostrarJanela('configuracoes') }, { type: 'separator' }]
    : [];
  bandeja.setContextMenu(
    Menu.buildFromTemplate([
      ...deAtualizacao,
      { label: 'Abrir o JobHunter', click: () => mostrarJanela() },
      { label: 'Ver alertas', click: () => mostrarJanela('alertas') },
      { label: 'Buscar vagas agora', click: buscarPelaBandeja },
      { type: 'separator' },
      { label: 'Sair', click: sair },
    ]),
  );
}

/**
 * Mostra uma notificação do Windows. Clicar nela abre o app, na tela indicada. `mostraDados`
 * marca os avisos que trazem título de vaga ou empresa, recolhidos quando o app é bloqueado.
 */
function mostrarNotificacao(texto: TextoDeNotificacao, rota?: Rota, mostraDados = false): void {
  // Em testes automatizados a notificação só é registrada, para não aparecer na área de trabalho.
  if (emRoteiroDeTeste()) {
    console.log('[roteiro] notificação =>', JSON.stringify(texto));
    notificacoesEmitidas.guardar({ close: () => console.log('[roteiro] notificação recolhida =>', JSON.stringify(texto.title)) }, mostraDados);
    return;
  }
  if (!Notification.isSupported()) return;

  const notificacao = new Notification(texto);
  // Os avisos que ficam na central de notificações abrem todos a mesma tela: um aviso sem tela
  // própria não muda a dos que já estavam lá.
  if (rota) rotaDaNotificacao = rota;
  // O evento "close" não solta a notificação: no Windows ele também vem quando o aviso só saiu
  // da tela e foi para a central de notificações, de onde ainda precisa poder ser recolhido.
  notificacoesEmitidas.guardar(notificacao, mostraDados);
  notificacao.on('failed', () => notificacoesEmitidas.esquecer(notificacao));
  // No Windows o clique chega por `Notification.handleActivation`, registrado na inicialização,
  // que vale também para avisos já guardados na central de notificações.
  if (process.platform !== 'win32') notificacao.on('click', () => mostrarJanela(rota));
  notificacao.show();
}

/** Uma notificação por busca, resumindo o que foi encontrado. Clicar abre a Central de Alertas. */
function notificar(alertas: Alerta[]): void {
  // Com o app bloqueado, o texto é genérico (ver textoDoAvisoDeVagas).
  const bloqueado = estaBloqueado();
  const texto = textoDoAvisoDeVagas(alertas, bloqueado);
  if (texto) mostrarNotificacao(texto, 'alertas', !bloqueado);
}

/**
 * Na primeira vez em que a janela é fechada, explica que o app continua funcionando perto do
 * relógio e como encerrá-lo. Sem isso, quem fecha a janela acha que o app parou.
 */
async function avisarQueContinuaAberto(): Promise<void> {
  if (!motor) return;
  try {
    if ((await motor.obterConfiguracoes()).avisoDaBandejaMostrado) return;
    await motor.salvarConfiguracoes({ avisoDaBandejaMostrado: true });
    mostrarNotificacao({
      title: 'O JobHunter continua funcionando',
      body: 'Ele fica no ícone perto do relógio, buscando vagas. Para encerrar, clique no ícone com o botão direito e escolha Sair.',
    }, 'inicio');
  } catch (erro) {
    console.error('Não foi possível mostrar o aviso da bandeja:', erro);
  }
}

/** Documento com o último aviso de versão nova (`AvisoDeVersao`). */
const CHAVE_DO_AVISO_DE_VERSAO = 'avisoDeVersao';

/** Documento com a versão que a pessoa mandou instalar, até ela ser vista funcionando. */
const CHAVE_DA_INSTALACAO = 'instalacaoPedida';

/**
 * Avisa que há uma versão pronta para instalar e lembra dela de vez em quando. Chamada também pela
 * agenda: um aviso que cairia no horário de silêncio sai quando ele termina. Clicar abre a janela,
 * que mostra o cartão da atualização em qualquer tela.
 */
async function avisarVersaoPronta(): Promise<void> {
  const { situacao, versaoNova } = atualizador?.estado() ?? {};
  if (!motor || !repositorio || situacao !== 'pronta' || !versaoNova) return;
  try {
    const agora = new Date();
    if (!horaDeAvisarDaVersao(versaoNova, repositorio.lerDocumento<AvisoDeVersao>(CHAVE_DO_AVISO_DE_VERSAO), agora)) return;
    const configuracoes = await motor.obterConfiguracoes();
    // Com a janela na frente, a pessoa já está vendo o cartão: conta como avisada.
    const vendo = janela?.isFocused() === true && !estaBloqueado();
    if (!vendo && (!configuracoes.notificacoes || emHorarioDeSilencio(configuracoes, agora))) return;
    repositorio?.gravarDocumento(CHAVE_DO_AVISO_DE_VERSAO, { versao: versaoNova, em: agora.toISOString() } satisfies AvisoDeVersao);
    if (!vendo) mostrarNotificacao(textoDoAvisoDeAtualizacao(versaoNova));
  } catch (erro) {
    console.error('Não foi possível avisar da versão nova:', erro);
  }
}

/**
 * De onde vêm as versões novas; `null` quando o app não foi instalado. Fora da versão empacotada,
 * JOBHUNTER_VERSOES aponta para um arquivo no formato de app-update.yml e permite testar a
 * consulta e o download, sem instalar.
 */
function fonteDeVersoes(): FonteDeVersoes | null {
  if (process.platform !== 'win32') return null;
  const configuracaoDeTeste = app.isPackaged ? undefined : process.env.JOBHUNTER_VERSOES;
  if (!app.isPackaged && !configuracaoDeTeste) return null;
  try {
    return criarFonteDeVersoes({ configuracaoDeTeste });
  } catch (erro) {
    // Sem poder se atualizar, o app continua servindo para todo o resto.
    console.error('A atualização do app não está disponível:', erro);
    return null;
  }
}

function definirInicioAutomatico(ligado: boolean): void {
  // Em desenvolvimento isso registraria o executável do Electron, não o do app.
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: ligado, args: [ARGUMENTO_OCULTO] });
}

/**
 * O caminho de quem esqueceu a senha: apaga todos os dados do app neste computador (inclusive a
 * senha), desfaz o início junto com o Windows e reinicia o app, que volta ao primeiro uso. Não
 * confere senha nenhuma, de propósito; por isso a interface pede duas confirmações antes.
 */
async function apagarTudoERecomecar(): Promise<void> {
  if (!banco || !repositorio) throw new Error('Os dados do app não estão disponíveis');
  repositorio.apagarTudo();

  // Daqui em diante nada mais é lido nem gravado. Com o banco fechado, uma busca que estava em
  // andamento falha na próxima gravação, em vez de devolver vagas ao arquivo recém-apagado.
  recomecando = true;
  clearInterval(agenda);
  banco.close();
  banco = null;
  repositorio = null;
  motor = null;
  acesso = null;
  // Os avisos do Windows sobre as vagas apagadas saem junto, da tela e da central de notificações.
  notificacoesEmitidas.recolherTodas();

  definirInicioAutomatico(false);
  // O que o navegador embutido guardou em disco sai junto (por exemplo, páginas de vagas lidas
  // pela rede do Chromium, quando há proxy). É um complemento: se demorar, o reinício não espera.
  const sessoes = [session.defaultSession, session.fromPartition('coleta')];
  await Promise.race([
    Promise.allSettled(sessoes.flatMap((sessao) => [sessao.clearStorageData(), sessao.clearCache()])),
    new Promise((resolver) => setTimeout(resolver, ESPERA_PELA_LIMPEZA_MS)),
  ]);
  reiniciar();
}

/**
 * As consultas saem direto pela rede do Node. Quando o Windows está configurado para usar um
 * proxy (comum em empresas e universidades), a rede do Node não o enxerga; nesse caso a
 * requisição vai pela rede do Chromium, em uma sessão própria e sem cookies.
 */
const buscarNaRede: typeof fetch = async (entrada, opcoes) => {
  const endereco = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
  let rota = 'DIRECT';
  try {
    rota = await session.defaultSession.resolveProxy(endereco);
  } catch {
    // Sem a resposta do sistema, segue pela conexão direta.
  }
  if (rota.trim().toUpperCase().startsWith('DIRECT')) return fetch(entrada, opcoes);
  return session.fromPartition('coleta').fetch(endereco, { ...opcoes, credentials: 'omit' } as RequestInit) as Promise<Response>;
};

function criarMotorDoApp(repositorioDoApp: Repositorio): Motor {
  // O app se identifica pelo nome e pela versão. Só fora da versão empacotada (testes e
  // desenvolvimento) a identificação pode ser trocada por uma variável de ambiente.
  const identificacaoDeTeste = app.isPackaged ? undefined : process.env.JOBHUNTER_UA;
  const userAgent = identificacaoDeTeste || `${USER_AGENT_PADRAO}/${app.getVersion()}`;
  const http = criarClienteHttp({ userAgent, fetchImpl: buscarNaRede });
  // A Sólides pede o nome e a versão também no corpo do pedido: são os mesmos do cabeçalho.
  const [, nome = USER_AGENT_PADRAO, versao = app.getVersion()] = /^\s*([^\s/]+)(?:\/(\S+))?/.exec(userAgent) ?? [];
  return criarMotor({
    repositorio: repositorioDoApp,
    dicionario: criarDicionario(dadosDoDicionario as DadosDoDicionario),
    adaptadores: [
      criarAdaptadorGupy(http),
      criarAdaptadorVagas(http),
      criarAdaptadorSolides(http, { nome, versao }),
      criarAdaptadorEmpregos(http),
      criarAdaptadorHimalayas(http),
    ],
    abrirExterno,
    abrirLinkConfirmado,
    aoMudar: (assunto: AssuntoDeMudanca) => {
      janela?.webContents.send(CANAL_DE_MUDANCA, assunto);
      if (assunto === 'alertas') void atualizarBandeja();
    },
    aoAlertar: notificar,
    aoMudarConfiguracoes: (configuracoes) => {
      definirInicioAutomatico(configuracoes.iniciarComWindows);
      atualizador?.definirAutomatico(configuracoes.atualizarSozinho);
    },
    encerrar: sair,
    reiniciar,
    versaoDoApp: app.getVersion(),
  });
}

function registrarCanal(motorDoApp: Motor, acessoDoApp: Acesso, travaDoApp: Trava, atualizadorDoApp: Atualizador): void {
  // Uma tabela só com tudo o que a interface pode chamar: as funções do motor, as de acesso e as
  // da atualização do app.
  const tabela = montarTabela(
    motorDoApp,
    funcoesDeAcesso({ acesso: acessoDoApp, trava: travaDoApp, apagarTudoERecomecar }),
    funcoesDeAtualizacao(atualizadorDoApp, abrirNoNavegador),
  );
  const atender = criarAtendente({ tabela, bloqueado: travaDoApp.bloqueado, encerrado: () => recomecando });

  ipcMain.handle(CANAL_DE_CHAMADA, (evento: IpcMainInvokeEvent, nome: unknown, argumentos: unknown) =>
    // Só a janela do app pode chamar. O resto das conferências (nome, argumentos, bloqueio) é do atendente.
    atender(janela !== null && evento.sender === janela.webContents, nome, argumentos),
  );
}

// Uma única instância: abrir o app de novo traz a janela existente para a frente.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId(ID_DO_APP);
  app.on('second-instance', () => mostrarJanela());
  app.on('before-quit', () => {
    encerrando = true;
    // Com senha, o app volta bloqueado da próxima vez: os avisos com dados de vagas não ficam
    // para trás na central de notificações.
    if (temSenha()) notificacoesEmitidas.recolherAsQueMostramDados();
  });

  const iniciar = (): void => {
    banco = abrirBanco(path.join(app.getPath('userData'), 'jobhunter.db'));
    repositorio = criarRepositorio(banco);
    acesso = criarAcesso({ documentos: repositorio });
    // Com senha definida, o app sempre começa bloqueado.
    trava = criarTrava({ temSenha, aoBloquear });
    motor = criarMotorDoApp(repositorio);
    atualizador = criarAtualizador({
      versaoAtual: app.getVersion(),
      fonte: fonteDeVersoes(),
      aoMudar: () => {
        janela?.webContents.send(CANAL_DE_MUDANCA, 'atualizacao' satisfies AssuntoDeMudanca);
        definirMenuDaBandeja();
      },
      aoFicarPronta: () => void avisarVersaoPronta(),
      memoria: {
        ler: () => repositorio?.lerDocumento<string>(CHAVE_DA_INSTALACAO) ?? null,
        gravar: (versao) => repositorio?.gravarDocumento(CHAVE_DA_INSTALACAO, versao),
      },
    });
    registrarCanal(motor, acesso, trava, atualizador);
    definirMenu();
    criarBandeja();
    janela = criarJanela();

    // O clique em qualquer notificação do app, inclusive nas já guardadas na central de
    // notificações do Windows, abre a janela na tela que a notificação indicou.
    if (process.platform === 'win32') Notification.handleActivation(() => mostrarJanela(rotaDaNotificacao ?? 'alertas'));

    // Iniciado junto com o Windows, o app fica só na bandeja até ser chamado. Sem o ícone
    // da bandeja a janela é a única forma de chegar ao app, então ela sempre aparece.
    const iniciarOculto = process.argv.includes(ARGUMENTO_OCULTO) && bandeja !== null;
    if (!iniciarOculto) janela.once('ready-to-show', () => janela?.show());

    // Bloquear a tela do Windows (Win + L, tampa fechada, tempo sem uso) bloqueia também o app.
    powerMonitor.on('lock-screen', bloquear);

    // As buscas automáticas não dependem da janela nem da senha: continuam com o app bloqueado.
    const verificar = () => {
      void motor?.verificarAgenda().catch((erro) => console.error('Falha ao verificar a agenda:', erro));
      void atualizador?.verificarAgenda();
      void avisarVersaoPronta();
    };
    void motor.obterConfiguracoes().then(({ atualizarSozinho }) => atualizador?.definirAutomatico(atualizarSozinho));
    verificar();
    agenda = setInterval(verificar, INTERVALO_DA_AGENDA_MS);

    if (!app.isPackaged) executarRoteiroSePedido(janela);
  };

  void app.whenReady().then(() => {
    try {
      iniciar();
    } catch (erro) {
      // Sem o motor (por exemplo, com o arquivo de dados danificado) não há o que mostrar:
      // o app explica o que houve e encerra, em vez de ficar aberto sem janela.
      console.error('Falha ao iniciar:', erro);
      dialog.showErrorBox(
        'O JobHunter não conseguiu abrir',
        `Não foi possível ler os dados guardados neste computador.\n\nPasta dos dados: ${app.getPath('userData')}\n\nDetalhe: ${erro instanceof Error ? erro.message : String(erro)}`,
      );
      app.exit(1);
    }
  });

  // Sem janelas o app continua na bandeja; só o item "Sair" encerra.
  app.on('window-all-closed', () => {
    if (!bandeja) sair();
  });
}
