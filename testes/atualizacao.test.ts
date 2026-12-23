// Testes da atualização do app: quando procurar e baixar, o que acontece quando algo falha, quando
// a versão nova é instalada e o que a biblioteca de atualização faz com os ajustes deste app.

import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { NsisUpdater } from 'electron-updater';
import { ElectronHttpExecutor } from 'electron-updater/out/electronHttpExecutor.js';
import { abrirBanco } from '../core/database/banco.ts';
import { criarRepositorio } from '../core/database/repositorio.ts';
import type { SituacaoDaAtualizacao } from '../core/dominio.ts';
import { criarMotor } from '../core/motor.ts';
import { criarAtualizador, funcoesDeAtualizacao, LIMITES_DA_ATUALIZACAO, mensagemDaFalha, PAGINA_DAS_VERSOES } from '../electron/atualizacao.ts';
import type { FonteDeVersoes, VersaoPublicada } from '../electron/atualizacao.ts';
import { criarFonteDeVersoes } from '../electron/fonteDeVersoes.ts';
import { horaDeAvisarDaVersao, textoDoAvisoDeAtualizacao } from '../electron/notificacoes.ts';
import { DICIONARIO_DE_TESTE } from './apoio.ts';

const NOVA: VersaoPublicada = { versao: '0.2.0', tamanho: 120 * 1024 * 1024 };
const HORA = 60 * 60_000;

/** Deixa as promessas já resolvidas seguirem o seu caminho. */
const respirar = () => new Promise<void>((resolver) => setImmediate(resolver));

function montar({ publicada = NOVA as VersaoPublicada | null, limites = {}, semFonte = false, mandadaInstalar = null as string | null } = {}) {
  const relogio = { ms: 0 };
  const visto: SituacaoDaAtualizacao[] = [];
  const prontas: string[] = [];
  const chamadas: string[] = [];
  const controle = {
    publicada,
    falhaDaConsulta: null as unknown,
    confere: true,
    mandadaInstalar,
    progredir: (_percentual: number): void => undefined,
    terminar: (): void => undefined,
    falhar: (_erro: unknown): void => undefined,
    sinal: null as AbortSignal | null,
    sinalDaConsulta: null as AbortSignal | null,
  };
  const fonte: FonteDeVersoes = {
    async procurar(sinal) {
      chamadas.push('procurar');
      controle.sinalDaConsulta = sinal;
      if (controle.falhaDaConsulta) throw controle.falhaDaConsulta;
      return controle.publicada;
    },
    baixar(aoProgredir, sinal) {
      chamadas.push('baixar');
      controle.progredir = aoProgredir;
      controle.sinal = sinal;
      return new Promise<void>((resolver, rejeitar) => {
        controle.terminar = resolver;
        controle.falhar = rejeitar;
      });
    },
    arquivoConfere: async () => controle.confere,
    instalarEReiniciar() {
      chamadas.push('instalar');
    },
  };
  const atualizador = criarAtualizador({
    versaoAtual: '0.1.2',
    fonte: semFonte ? null : fonte,
    aoMudar: () => {
      const { situacao } = atualizador.estado();
      if (visto.at(-1) !== situacao) visto.push(situacao);
    },
    aoFicarPronta: (versao) => prontas.push(versao),
    memoria: {
      ler: () => controle.mandadaInstalar,
      gravar: (versao) => {
        controle.mandadaInstalar = versao;
      },
    },
    agora: () => new Date('2026-12-23T12:00:00.000Z'),
    relogio: () => relogio.ms,
    limites,
  });
  return { atualizador, controle, chamadas, visto, prontas, relogio };
}

test('atualização automática: procura na hora certa, baixa e fica pronta para instalar', async () => {
  const { atualizador, controle, chamadas, visto, prontas, relogio } = montar();
  atualizador.definirAutomatico(true);

  // Logo depois de abrir, o app ainda não consulta nada.
  await atualizador.verificarAgenda();
  assert.deepEqual(chamadas, []);

  relogio.ms = LIMITES_DA_ATUALIZACAO.esperaInicial;
  await atualizador.verificarAgenda();
  await respirar();
  assert.deepEqual(chamadas, ['procurar', 'baixar']);
  assert.equal(atualizador.estado().situacao, 'baixando');
  assert.equal(atualizador.estado().versaoNova, '0.2.0');

  controle.progredir(41.7);
  assert.equal(atualizador.estado().progresso, 41);
  controle.progredir(Number.NaN);
  controle.progredir(250);
  assert.equal(atualizador.estado().progresso, 100);

  controle.terminar();
  await respirar();
  assert.deepEqual(visto, ['procurando', 'disponivel', 'baixando', 'pronta']);
  assert.deepEqual(prontas, ['0.2.0']);
  assert.equal(atualizador.estado().progresso, null);
  assert.equal(controle.mandadaInstalar, null);
});

test('versão pronta: o app reconfere o que está publicado, sem mexer na tela à toa', async () => {
  const { atualizador, controle, chamadas, visto, prontas, relogio } = montar();
  atualizador.definirAutomatico(true);
  await atualizador.procurar();
  controle.terminar();
  await respirar();
  visto.length = 0;
  chamadas.length = 0;

  // A mesma versão, ou uma consulta que falha: nada muda.
  relogio.ms += 6 * HORA;
  await atualizador.verificarAgenda();
  controle.falhaDaConsulta = new Error('net::ERR_INTERNET_DISCONNECTED');
  relogio.ms += 6 * HORA;
  await atualizador.verificarAgenda();
  assert.deepEqual(chamadas, ['procurar', 'procurar']);
  assert.deepEqual(visto.filter((situacao) => situacao !== 'pronta'), []);
  assert.equal(atualizador.estado().erro, null);

  // Saiu outra mais nova: ela toma o lugar da que estava pronta.
  controle.falhaDaConsulta = null;
  controle.publicada = { versao: '0.2.1', tamanho: null };
  relogio.ms += HORA;
  await atualizador.verificarAgenda();
  assert.equal(atualizador.estado().situacao, 'baixando');
  controle.terminar();
  await respirar();
  assert.equal(atualizador.estado().versaoNova, '0.2.1');
  assert.deepEqual(prontas, ['0.2.0', '0.2.1']);

  // Foi retirada: deixa de ser oferecida.
  controle.publicada = null;
  relogio.ms += 6 * HORA;
  await atualizador.verificarAgenda();
  assert.equal(atualizador.estado().situacao, 'em-dia');
  assert.equal(atualizador.estado().versaoNova, null);
  await atualizador.instalar();
  assert.equal(chamadas.includes('instalar'), false);
});

test('atualização automática: em dia, volta a procurar depois de 6 horas; com falha, depois de 1 hora', async () => {
  const { atualizador, controle, chamadas, relogio } = montar({ publicada: null });
  atualizador.definirAutomatico(true);
  relogio.ms = HORA;
  await atualizador.verificarAgenda();
  assert.equal(atualizador.estado().situacao, 'em-dia');
  assert.equal(atualizador.estado().consultadaEm, '2026-12-23T12:00:00.000Z');

  relogio.ms += 6 * HORA - 1;
  await atualizador.verificarAgenda();
  assert.equal(chamadas.length, 1);
  controle.falhaDaConsulta = new Error('net::ERR_INTERNET_DISCONNECTED');
  relogio.ms += 1;
  await atualizador.verificarAgenda();
  assert.equal(chamadas.length, 2);
  // A falha não apaga o que já se sabia.
  assert.equal(atualizador.estado().situacao, 'em-dia');
  assert.match(atualizador.estado().erro ?? '', /Verifique sua internet/);

  controle.falhaDaConsulta = null;
  relogio.ms += HORA - 1;
  await atualizador.verificarAgenda();
  assert.equal(chamadas.length, 2);
  relogio.ms += 1;
  await atualizador.verificarAgenda();
  assert.equal(chamadas.length, 3);
  assert.equal(atualizador.estado().erro, null);
});

test('com "Atualizar sozinho" desligado, nada é consultado nem baixado sem um clique', async () => {
  const { atualizador, controle, chamadas, relogio } = montar();
  relogio.ms = 100 * HORA;
  // Antes de as configurações serem lidas vale o mesmo.
  await atualizador.verificarAgenda();
  atualizador.definirAutomatico(false);
  await atualizador.verificarAgenda();
  assert.deepEqual(chamadas, []);

  await atualizador.procurar();
  await respirar();
  assert.deepEqual(chamadas, ['procurar']);
  assert.equal(atualizador.estado().situacao, 'disponivel');

  void atualizador.baixar();
  controle.terminar();
  await respirar();
  assert.equal(atualizador.estado().situacao, 'pronta');
  // Nem depois de pronta.
  relogio.ms += 100 * HORA;
  await atualizador.verificarAgenda();
  assert.deepEqual(chamadas, ['procurar', 'baixar']);
});

test('desligar a opção cancela o download automático, mas não o que a pessoa pediu', async () => {
  const automatico = montar();
  automatico.atualizador.definirAutomatico(true);
  await automatico.atualizador.procurar();
  assert.equal(automatico.atualizador.estado().situacao, 'baixando');
  automatico.atualizador.definirAutomatico(false);
  await respirar();
  assert.equal(automatico.controle.sinal?.aborted, true);
  assert.equal(automatico.atualizador.estado().situacao, 'disponivel');
  assert.equal(automatico.atualizador.estado().erro, null);
  // Um avanço atrasado do download cancelado não muda nada.
  automatico.controle.progredir(80);
  assert.equal(automatico.atualizador.estado().progresso, null);

  // Ligar de novo retoma o download da versão já encontrada.
  automatico.atualizador.definirAutomatico(true);
  assert.equal(automatico.atualizador.estado().situacao, 'baixando');
  automatico.controle.terminar();
  await respirar();
  automatico.atualizador.definirAutomatico(false);
  assert.equal(automatico.atualizador.estado().situacao, 'pronta');

  const pedido = montar();
  await pedido.atualizador.procurar();
  void pedido.atualizador.baixar();
  pedido.atualizador.definirAutomatico(true);
  pedido.atualizador.definirAutomatico(false);
  assert.equal(pedido.controle.sinal?.aborted, false);
  pedido.controle.terminar();
  await respirar();
  assert.equal(pedido.atualizador.estado().situacao, 'pronta');
});

test('download que falha ou para de avançar volta a ser oferecido, com a explicação', async () => {
  const corrompido = montar();
  corrompido.atualizador.definirAutomatico(true);
  await corrompido.atualizador.procurar();
  corrompido.controle.falhar(Object.assign(new Error('sha512 checksum mismatch'), { code: 'ERR_CHECKSUM_MISMATCH' }));
  await respirar();
  assert.equal(corrompido.atualizador.estado().situacao, 'disponivel');
  assert.match(corrompido.atualizador.estado().erro ?? '', /não é igual ao publicado e foi descartado/);
  assert.deepEqual(corrompido.prontas, []);
  // A próxima tentativa automática é daqui a uma hora, e não em seguida.
  await corrompido.atualizador.verificarAgenda();
  assert.equal(corrompido.chamadas.length, 2);
  corrompido.relogio.ms = HORA;
  await corrompido.atualizador.verificarAgenda();
  assert.deepEqual(corrompido.chamadas, ['procurar', 'baixar', 'procurar', 'baixar']);
  corrompido.controle.terminar();

  const parado = montar({ limites: { downloadParado: 20 } });
  await parado.atualizador.procurar();
  await parado.atualizador.baixar();
  assert.equal(parado.controle.sinal?.aborted, true);
  assert.equal(parado.atualizador.estado().situacao, 'disponivel');
  assert.match(parado.atualizador.estado().erro ?? '', /Verifique sua internet/);

  // Um clique depois de uma falha pergunta de novo o que está publicado: a versão pode ter mudado.
  parado.controle.publicada = { versao: '0.2.1', tamanho: null };
  void parado.atualizador.baixar();
  await respirar();
  assert.deepEqual(parado.chamadas, ['procurar', 'baixar', 'procurar', 'baixar']);
  assert.equal(parado.atualizador.estado().versaoNova, '0.2.1');
  parado.controle.falhar(new Error('x'));
  await respirar();
  parado.controle.falhaDaConsulta = new Error('net::ERR_INTERNET_DISCONNECTED');
  await parado.atualizador.baixar();
  assert.equal(parado.chamadas.at(-1), 'procurar');
  assert.match(parado.atualizador.estado().erro ?? '', /Verifique sua internet/);
});

test('consulta sem resposta conta como falha depois do prazo', async () => {
  const { atualizador, controle } = montar({ limites: { consulta: 20 } });
  Object.defineProperty(controle, 'publicada', { get: () => new Promise(() => undefined) });
  await atualizador.procurar();
  assert.equal(atualizador.estado().situacao, 'sem-consulta');
  assert.match(atualizador.estado().erro ?? '', /Verifique sua internet/);
  assert.equal(controle.sinalDaConsulta?.aborted, true);
});

test('instalar: só com a versão pronta, uma vez só, e avisa quando não começa', async () => {
  const { atualizador, controle, chamadas } = montar({ limites: { instalacao: 20 } });
  await atualizador.instalar();
  await atualizador.procurar();
  await atualizador.instalar();
  assert.deepEqual(chamadas, ['procurar']);

  void atualizador.baixar();
  controle.terminar();
  await respirar();
  const cliques = Promise.all([atualizador.instalar(), atualizador.instalar()]);
  await respirar();
  assert.deepEqual(chamadas, ['procurar', 'baixar', 'instalar']);
  assert.equal(atualizador.estado().situacao, 'instalando');
  assert.equal(controle.mandadaInstalar, '0.2.0');
  // A resposta só vem se a instalação não começou, já com a explicação.
  await cliques;
  assert.equal(atualizador.estado().situacao, 'pronta');
  assert.match(atualizador.estado().erro ?? '', /A instalação não começou/);

  // O antivírus apagou o arquivo: o download volta a ser oferecido.
  controle.confere = false;
  await atualizador.instalar();
  assert.equal(chamadas.filter((nome) => nome === 'instalar').length, 1);
  assert.equal(atualizador.estado().situacao, 'disponivel');
  assert.match(atualizador.estado().erro ?? '', /Baixe de novo/);
});

test('instalação que não terminou: o app volta na versão antiga e explica', async () => {
  const { atualizador, controle } = montar({ mandadaInstalar: '0.2.0' });
  atualizador.definirAutomatico(true);
  await atualizador.procurar();
  controle.terminar();
  await respirar();
  assert.equal(atualizador.estado().situacao, 'pronta');
  assert.match(atualizador.estado().erro ?? '', /não terminou.*página das versões/);

  // Se a versão aberta é a que foi mandada instalar, deu certo: não há o que lembrar.
  assert.equal(montar({ mandadaInstalar: '0.1.2' }).controle.mandadaInstalar, null);
});

test('fora do app instalado, nenhum pedido faz nada', async () => {
  const { atualizador, chamadas, visto } = montar({ semFonte: true });
  atualizador.definirAutomatico(true);
  await atualizador.procurar();
  await atualizador.baixar();
  await atualizador.instalar();
  assert.equal(atualizador.estado().situacao, 'indisponivel');
  assert.deepEqual([chamadas, visto], [[], []]);
});

test('funções da interface: devolvem o estado e só abrem a página das versões', async () => {
  const { atualizador, chamadas } = montar({ publicada: null });
  const abertos: string[] = [];
  const funcoes = funcoesDeAtualizacao(atualizador, (url) => abertos.push(url) > 0);
  assert.equal((await funcoes.estadoDaAtualizacao()).situacao, 'sem-consulta');
  assert.equal((await funcoes.procurarAtualizacao()).situacao, 'em-dia');
  assert.equal((await funcoes.baixarAtualizacao()).situacao, 'em-dia');
  assert.equal((await funcoes.instalarAtualizacao()).situacao, 'em-dia');
  assert.deepEqual(chamadas, ['procurar']);
  assert.equal(await (funcoes.abrirPaginaDasVersoes as (...a: unknown[]) => Promise<boolean>)('https://exemplo.com.br'), true);
  assert.deepEqual(abertos, [PAGINA_DAS_VERSOES]);
});

test('mensagens de falha: em linguagem simples, sem o detalhe técnico', () => {
  assert.match(mensagemDaFalha(new Error('net::ERR_NAME_NOT_RESOLVED'), 'consulta'), /internet/);
  assert.match(mensagemDaFalha(Object.assign(new Error('x'), { code: 'ENOSPC' }), 'download'), /espaço livre/);
  assert.match(mensagemDaFalha(new Error('Cannot find latest.yml ... 404'), 'consulta'), /^Não foi possível verificar/);
  assert.match(mensagemDaFalha(undefined, 'download'), /não terminou/);
  for (const erro of ['net::ERR_FAILED', 'HttpError: 404 https://github.com', null, 42]) {
    assert.doesNotMatch(mensagemDaFalha(erro, 'consulta'), /http|ERR_|404/i);
  }
});

test('aviso do Windows: diz a versão e o que fazer, uma vez, com um lembrete depois de três dias', () => {
  assert.match(textoDoAvisoDeAtualizacao('0.2.0').body, /"Reiniciar e atualizar".*0\.2\.0/);
  const agora = new Date('2026-12-23T12:00:00.000Z');
  const ha = (horas: number) => ({ versao: '0.2.0', em: new Date(agora.getTime() - horas * HORA).toISOString() });
  assert.equal(horaDeAvisarDaVersao('0.2.0', null, agora), true);
  assert.equal(horaDeAvisarDaVersao('0.2.1', ha(1), agora), true);
  assert.equal(horaDeAvisarDaVersao('0.2.0', ha(71), agora), false);
  assert.equal(horaDeAvisarDaVersao('0.2.0', ha(72), agora), true);
  // O relógio do Windows foi acertado para trás, ou o registro está estragado.
  assert.equal(horaDeAvisarDaVersao('0.2.0', ha(-5), agora), true);
  assert.equal(horaDeAvisarDaVersao('0.2.0', { versao: '0.2.0', em: 'x' }, agora), true);
});

test('configuração "Atualizar sozinho": ligada por padrão, inclusive para quem já usava o app', async () => {
  const repositorio = criarRepositorio(abrirBanco(':memory:'));
  repositorio.gravarDocumento('configuracoes', { primeiroUsoConcluido: true, frequencia: '6h' });
  const recebidas: boolean[] = [];
  const motor = criarMotor({
    repositorio,
    dicionario: DICIONARIO_DE_TESTE,
    adaptadores: [],
    abrirExterno: () => true,
    aoMudarConfiguracoes: ({ atualizarSozinho }) => recebidas.push(atualizarSozinho),
  });
  assert.equal((await motor.obterConfiguracoes()).atualizarSozinho, true);
  assert.equal((await motor.salvarConfiguracoes({ atualizarSozinho: false })).atualizarSozinho, false);
  assert.equal((await motor.salvarConfiguracoes({ atualizarSozinho: 'sim' as unknown as boolean })).atualizarSozinho, false);
  assert.equal((await motor.salvarConfiguracoes({ limiteAlerta: 70 })).atualizarSozinho, false);
  assert.deepEqual(recebidas, [false, false, false]);
});

// ---------------------------------------------------------------------------
// Com a biblioteca de verdade: só a rede e o app do Electron são de mentira
// ---------------------------------------------------------------------------

const REPOSITORIO = 'https://github.com/anielloheronville/jobhunter/releases';

/** Um pedido como o do Electron: `abort` não informa erro, e "close" chega antes da resposta. */
class PedidoFalso extends EventEmitter {
  aoEnviar: () => void;
  constructor(aoEnviar: () => void) {
    super();
    this.aoEnviar = aoEnviar;
  }
  abort(): void {
    this.emit('abort');
  }
  end(): void {
    this.emit('close');
    setImmediate(this.aoEnviar);
  }
}

type Resposta = string | Buffer | 'mudo' | { inicio: Buffer };

function montarBiblioteca() {
  const pasta = mkdtempSync(path.join(tmpdir(), 'jobhunter-atualizacao-'));
  const paginas = new Map<string, Resposta>();
  const pedidos: Array<{ url: string; cabecalhos: Record<string, string> }> = [];
  const doApp: string[] = [];
  const app = {
    version: '0.1.2', name: 'jobhunter-teste', isPackaged: true, appUpdateConfigPath: path.join(pasta, 'app-update.yml'), userDataPath: pasta, baseCachePath: pasta,
    whenReady: async () => undefined, relaunch: () => undefined, quit: () => doApp.push('quit'), onQuit: () => doApp.push('onQuit'),
  };
  writeFileSync(app.appUpdateConfigPath, 'provider: github\nowner: anielloheronville\nrepo: jobhunter\n');

  const novo = () => {
    const atualizador = new NsisUpdater(null, app as never);
    const executor = new ElectronHttpExecutor();
    executor.createRequest = ((opcoes: { hostname: string; path: string; headers: Record<string, string> }, responder: (resposta: unknown) => void) => {
      const url = `https://${opcoes.hostname}${opcoes.path}`;
      return new PedidoFalso(() => {
        pedidos.push({ url, cabecalhos: opcoes.headers });
        const pagina = paginas.get(url.replace(/\?.*/, ''));
        if (pagina === 'mudo') return;
        const resposta = Object.assign(new PassThrough(), { statusCode: pagina === undefined ? 404 : 200, statusMessage: '', headers: {} });
        responder(resposta);
        if (typeof pagina === 'object' && 'inicio' in pagina) resposta.write(pagina.inicio);
        else resposta.end(pagina);
      });
    }) as never;
    Object.assign(atualizador, { httpExecutor: executor });
    atualizador.logger = null;
    return atualizador;
  };

  /** Publica as versões na ordem do feed do GitHub: a primeira é a mais recente. */
  const publicar = (...versoes: string[]) => {
    paginas.clear();
    const entradas = versoes.map((versao) => `<entry><title>${versao}</title><link href="${REPOSITORIO}/tag/v${versao}"/><content>x</content></entry>`);
    paginas.set(`${REPOSITORIO}.atom`, `<?xml version="1.0"?><feed>${entradas.join('')}</feed>`);
    for (const versao of versoes) {
      const instalador = randomBytes(300_000);
      const nome = `JobHunter-Setup-${versao}.exe`;
      const sha512 = createHash('sha512').update(instalador).digest('base64');
      paginas.set(`${REPOSITORIO}/download/v${versao}/latest.yml`, `version: ${versao}\nfiles:\n  - url: ${nome}\n    sha512: ${sha512}\n    size: ${instalador.length}\npath: ${nome}\nsha512: ${sha512}\n`);
      paginas.set(`${REPOSITORIO}/download/v${versao}/${nome}`, instalador);
    }
  };
  const instalador = (versao: string) => `${REPOSITORIO}/download/v${versao}/JobHunter-Setup-${versao}.exe`;
  const limpar = () => rmSync(pasta, { recursive: true, force: true });
  return { novo, publicar, instalador, limpar, pasta, paginas, pedidos, doApp };
}

/** A pasta em que a biblioteca guarda o instalador baixado. */
const pastaDoDownload = (pasta: string) => path.join(pasta, 'jobhunter-teste', 'pending');

const semPressa = () => new AbortController().signal;

test('GitHub: acha a versão mais nova entre pré-lançamentos, sem baixar nada e sem identificar o computador', async (t) => {
  const github = montarBiblioteca();
  t.after(github.limpar);
  github.publicar('0.1.3', '0.1.2');

  // Como a biblioteca se comporta sem os ajustes: é o que o app evita.
  const semAjustes = github.novo();
  semAjustes.allowPrerelease = true;
  semAjustes.autoDownload = false;
  await semAjustes.checkForUpdates();
  assert.ok(github.pedidos[0].cabecalhos['x-user-staging-id']);
  assert.ok(existsSync(path.join(github.pasta, '.updaterId')));
  rmSync(path.join(github.pasta, '.updaterId'));
  github.pedidos.length = 0;

  const atualizador = github.novo();
  const fonte = criarFonteDeVersoes({ atualizador });
  assert.deepEqual(await fonte.procurar(semPressa()), { versao: '0.1.3', tamanho: 300_000 });
  await respirar();
  assert.equal(github.pedidos.length, 2);
  for (const { cabecalhos } of github.pedidos) assert.deepEqual(Object.keys(cabecalhos).filter((nome) => /staging|user-id/i.test(nome)), []);
  assert.equal(existsSync(path.join(github.pasta, '.updaterId')), false);

  // A mesma versão, ou uma mais antiga, não é novidade.
  github.publicar('0.1.2');
  assert.equal(await fonte.procurar(semPressa()), null);
  github.publicar('0.1.1');
  assert.equal(await fonte.procurar(semPressa()), null);
});

test('GitHub: baixa, confere o arquivo antes de instalar e nunca instala ao encerrar o app', async (t) => {
  t.mock.method(console, 'warn', () => undefined);
  const github = montarBiblioteca();
  t.after(github.limpar);
  github.publicar('0.1.3');
  const atualizador = github.novo();
  const fonte = criarFonteDeVersoes({ atualizador });
  assert.equal(await fonte.arquivoConfere(), false);

  await fonte.procurar(semPressa());
  await fonte.baixar(() => undefined, semPressa());
  assert.equal(await fonte.arquivoConfere(), true);
  assert.equal(atualizador.autoInstallOnAppQuit, false);
  assert.deepEqual(github.doApp, []);

  // Um arquivo mexido depois de baixado é apagado, e o download seguinte traz outro inteiro.
  const arquivo = path.join(pastaDoDownload(github.pasta), 'JobHunter-Setup-0.1.3.exe');
  writeFileSync(arquivo, 'outro conteúdo');
  assert.equal(await fonte.arquivoConfere(), false);
  assert.equal(existsSync(arquivo), false);
  await fonte.baixar(() => undefined, semPressa());
  assert.equal(await fonte.arquivoConfere(), true);

  // Um instalador diferente do publicado é recusado.
  github.publicar('0.1.4');
  github.paginas.set(github.instalador('0.1.4'), randomBytes(300_000));
  await fonte.procurar(semPressa());
  await assert.rejects(fonte.baixar(() => undefined, semPressa()), { code: 'ERR_CHECKSUM_MISMATCH' });
  assert.equal(await fonte.arquivoConfere(), false);
});

test('GitHub: uma conexão que emudece é encerrada, e a tentativa seguinte funciona', async (t) => {
  t.mock.method(console, 'warn', () => undefined);
  t.mock.method(console, 'error', () => undefined);
  const github = montarBiblioteca();
  t.after(github.limpar);
  const fonte = criarFonteDeVersoes({ atualizador: github.novo() });
  /** Espera a operação começar, cancela e confere que ela terminou em vez de ficar presa. */
  const desistir = async (operacao: (sinal: AbortSignal) => Promise<unknown>) => {
    const controle = new AbortController();
    const emCurso = operacao(controle.signal);
    setTimeout(() => controle.abort(new Error('sem resposta')), 60);
    await assert.rejects(emCurso);
  };

  // Mudo na lista de versões e, depois, no latest.yml (que a biblioteca pede de novo por conta própria).
  for (const pagina of [`${REPOSITORIO}.atom`, `${REPOSITORIO}/download/v0.1.3/latest.yml`]) {
    github.publicar('0.1.3');
    github.paginas.set(pagina, 'mudo');
    await desistir((sinal) => fonte.procurar(sinal));
  }
  github.publicar('0.1.3');
  assert.equal((await fonte.procurar(semPressa()))?.versao, '0.1.3');

  // Mudo antes da resposta e no meio do instalador.
  const inteiro = github.paginas.get(github.instalador('0.1.3')) as Buffer;
  for (const pagina of ['mudo', { inicio: inteiro.subarray(0, 50_000) }] as Resposta[]) {
    github.paginas.set(github.instalador('0.1.3'), pagina);
    await desistir((sinal) => fonte.baixar(() => undefined, sinal));
  }
  github.paginas.set(github.instalador('0.1.3'), inteiro);
  await fonte.baixar(() => undefined, semPressa());
  assert.equal(await fonte.arquivoConfere(), true);
});
