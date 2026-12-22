import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, session, shell, Tray } from 'electron';
import type { IpcMainInvokeEvent, MenuItemConstructorOptions } from 'electron';
import path from 'node:path';
import { criarAdaptadorGupy } from '../core/adapters/gupy.ts';
import { criarAdaptadorVagas } from '../core/adapters/vagas.ts';
import { criarClienteHttp, USER_AGENT_PADRAO } from '../core/coleta/http.ts';
import { linkPermitido } from '../core/coleta/links.ts';
import { abrirBanco } from '../core/database/banco.ts';
import { criarRepositorio } from '../core/database/repositorio.ts';
import type { Alerta, AssuntoDeMudanca, Configuracoes, Rota } from '../core/dominio.ts';
import { criarDicionario } from '../core/match/dicionario.ts';
import type { DadosDoDicionario } from '../core/match/dicionario.ts';
import { criarMotor } from '../core/motor.ts';
import type { Motor } from '../core/motor.ts';
import dadosDoDicionario from '../dados/competencias.json';
import { CANAL_DE_CHAMADA, CANAL_DE_MUDANCA, CANAL_DE_NAVEGACAO, FUNCOES_PERMITIDAS } from './api.ts';
import type { FuncaoDaApi } from './api.ts';
import { emRoteiroDeTeste, executarRoteiroSePedido, prepararRoteiroDeTeste } from './roteiroDeTeste.ts';

const ID_DO_APP = 'app.jobhunter.desktop';
const URL_DE_DESENVOLVIMENTO = app.isPackaged ? undefined : process.env.VITE_DEV_SERVER_URL;
const INTERVALO_DA_AGENDA_MS = 30_000;
const ARGUMENTO_OCULTO = '--oculto';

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
let motor: Motor | null = null;
let encerrando = false;
/** Tela que o clique na notificação mais recente deve abrir. */
let rotaDaNotificacao: Rota | undefined;
// As notificações em exibição ficam guardadas aqui; sem isso o coletor de lixo pode levá-las.
const notificacoesAtivas = new Set<Notification>();

const caminhoDoIcone = () => path.join(__dirname, '..', 'recursos', 'icone.png');

function abrirExterno(url: string): boolean {
  if (!linkPermitido(url)) return false;
  void shell.openExternal(url);
  return true;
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
      // desligado, o app só faz as conexões que a pessoa conhece (as plataformas de vagas).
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
    void avisarQueContinuaAberto();
  });
  nova.on('closed', () => {
    if (janela === nova) janela = null;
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
  // Quem pede para reiniciar quer ver a janela de novo: sem isto, o app aberto pelo Windows
  // no login (com --oculto) voltaria escondido no ícone perto do relógio.
  app.relaunch({ args: process.argv.slice(1).filter((argumento) => argumento !== ARGUMENTO_OCULTO) });
  sair();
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
  bandeja.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Abrir o JobHunter', click: () => mostrarJanela() },
      { label: 'Ver alertas', click: () => mostrarJanela('alertas') },
      { label: 'Buscar vagas agora', click: () => void motor?.buscarAgora() },
      { type: 'separator' },
      { label: 'Sair', click: sair },
    ]),
  );
  bandeja.on('click', () => mostrarJanela());
  void atualizarBandeja();
}

/** Mostra uma notificação do Windows. Clicar nela abre o app, na tela indicada. */
function mostrarNotificacao(texto: { title: string; body: string }, rota?: Rota): void {
  // Em testes automatizados a notificação só é registrada, para não aparecer na área de trabalho.
  if (emRoteiroDeTeste()) {
    console.log('[roteiro] notificação =>', JSON.stringify(texto));
    return;
  }
  if (!Notification.isSupported()) return;

  const notificacao = new Notification(texto);
  rotaDaNotificacao = rota;
  notificacoesAtivas.add(notificacao);
  const liberar = () => notificacoesAtivas.delete(notificacao);
  notificacao.on('close', liberar);
  notificacao.on('failed', liberar);
  // No Windows o clique chega por `Notification.handleActivation`, registrado na inicialização,
  // que vale também para avisos já guardados na central de notificações.
  if (process.platform !== 'win32') notificacao.on('click', () => mostrarJanela(rota));
  notificacao.show();
}

/** Uma notificação por busca, resumindo o que foi encontrado. Clicar abre a Central de Alertas. */
function notificar(alertas: Alerta[]): void {
  if (alertas.length === 0) return;
  // A lista chega do maior match para o menor.
  const [melhor] = alertas;
  mostrarNotificacao(
    alertas.length === 1
      ? {
          title: `Nova vaga com ${melhor.score}% de match`,
          body: `${melhor.vaga.titulo}\n${melhor.vaga.empresa}`,
        }
      : {
          title: `${alertas.length} novas vagas compatíveis`,
          body: `A melhor: ${melhor.vaga.titulo} (${melhor.score}%). Clique para ver todas.`,
        },
    'alertas',
  );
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

function aplicarInicioAutomatico(configuracoes: Configuracoes): void {
  // Em desenvolvimento isso registraria o executável do Electron, não o do app.
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: configuracoes.iniciarComWindows, args: [ARGUMENTO_OCULTO] });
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

function criarMotorDoApp(): Motor {
  const repositorio = criarRepositorio(abrirBanco(path.join(app.getPath('userData'), 'jobhunter.db')));
  // O app se identifica pelo nome e pela versão. Só fora da versão empacotada (testes e
  // desenvolvimento) a identificação pode ser trocada por uma variável de ambiente.
  const identificacaoDeTeste = app.isPackaged ? undefined : process.env.JOBHUNTER_UA;
  const http = criarClienteHttp({
    userAgent: identificacaoDeTeste || `${USER_AGENT_PADRAO}/${app.getVersion()}`,
    fetchImpl: buscarNaRede,
  });
  return criarMotor({
    repositorio,
    dicionario: criarDicionario(dadosDoDicionario as DadosDoDicionario),
    adaptadores: [criarAdaptadorGupy(http), criarAdaptadorVagas(http)],
    abrirExterno,
    aoMudar: (assunto: AssuntoDeMudanca) => {
      janela?.webContents.send(CANAL_DE_MUDANCA, assunto);
      if (assunto === 'alertas') void atualizarBandeja();
    },
    aoAlertar: notificar,
    aoMudarConfiguracoes: aplicarInicioAutomatico,
    encerrar: sair,
    reiniciar,
    versaoDoApp: app.getVersion(),
  });
}

function registrarCanal(): void {
  const permitidas: ReadonlySet<string> = new Set(FUNCOES_PERMITIDAS);
  ipcMain.handle(CANAL_DE_CHAMADA, async (evento: IpcMainInvokeEvent, nome: unknown, argumentos: unknown) => {
    // Só a janela do app pode chamar, e só as funções da lista.
    if (!janela || evento.sender !== janela.webContents) throw new Error('Origem não autorizada');
    if (typeof nome !== 'string' || !permitidas.has(nome) || !Array.isArray(argumentos) || !motor) {
      throw new Error('Chamada não reconhecida');
    }
    const funcao = motor[nome as FuncaoDaApi] as (...parametros: unknown[]) => Promise<unknown>;
    return funcao(...argumentos);
  });
}

// Uma única instância: abrir o app de novo traz a janela existente para a frente.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId(ID_DO_APP);
  app.on('second-instance', () => mostrarJanela());
  app.on('before-quit', () => {
    encerrando = true;
  });

  const iniciar = (): void => {
    motor = criarMotorDoApp();
    registrarCanal();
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

    const verificar = () => void motor?.verificarAgenda().catch((erro) => console.error('Falha ao verificar a agenda:', erro));
    verificar();
    setInterval(verificar, INTERVALO_DA_AGENDA_MS);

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
