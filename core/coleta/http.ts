// Cliente HTTP único para todos os conectores. Aplica as regras de coleta do projeto:
// uma requisição por vez por site, intervalo aleatório entre elas, tempo limite e
// tratamento explícito de bloqueio (403) e limite de requisições (429). Nenhum dos dois é
// repetido: quem chama suspende as consultas ao site.

export type TipoErroColeta = 'bloqueio' | 'limite' | 'http' | 'rede' | 'formato';

export class ErroColeta extends Error {
  tipo: TipoErroColeta;
  status: number | null;
  url: string;

  constructor(tipo: TipoErroColeta, mensagem: string, url: string, status: number | null = null) {
    super(mensagem);
    this.name = 'ErroColeta';
    this.tipo = tipo;
    this.status = status;
    this.url = url;
  }
}

export interface OpcoesClienteHttp {
  /** Intervalo mínimo entre duas requisições ao mesmo site. */
  intervaloMinMs?: number;
  /** Intervalo máximo entre duas requisições ao mesmo site. */
  intervaloMaxMs?: number;
  tempoLimiteMs?: number;
  /** Novas tentativas em caso de falha de rede ou erro 5xx. */
  tentativasExtras?: number;
  /** Espera antes da primeira nova tentativa; dobra a cada tentativa. */
  esperaInicialMs?: number;
  userAgent?: string;
  fetchImpl?: typeof fetch;
}

export interface RespostaHttp {
  status: number;
  texto: string;
  /** Cabeçalho da resposta, sem diferenciar maiúsculas; `null` quando não veio. */
  cabecalho(nome: string): string | null;
}

export interface OpcoesDeEnvio {
  cabecalhos?: Record<string, string>;
  /**
   * Respostas fora da faixa 2xx que quem chama sabe tratar e quer receber, em vez de um erro.
   * 403 e 429 nunca entram: são o site pedindo para parar.
   */
  statusAceitos?: number[];
}

export interface ClienteHttp {
  /**
   * Envia um corpo JSON (POST) e devolve a resposta com status e cabeçalhos. Só para consultas,
   * que podem ser repetidas sem efeito: vale a mesma regra de novas tentativas do GET.
   */
  enviarJson(url: string, corpo: unknown, opcoes?: OpcoesDeEnvio): Promise<RespostaHttp>;
  obterTexto(url: string, cabecalhos?: Record<string, string>): Promise<string>;
  obterJson<T = unknown>(url: string, cabecalhos?: Record<string, string>): Promise<T>;
}

// Quem cria o cliente acrescenta a versão do app. A página do projeto entra aqui quando o
// repositório existir (decisão da Fase 0).
export const USER_AGENT_PADRAO = 'JobHunterDesktop';

const esperar = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function criarClienteHttp(opcoes: OpcoesClienteHttp = {}): ClienteHttp {
  const intervaloMinMs = opcoes.intervaloMinMs ?? 2000;
  const intervaloMaxMs = Math.max(opcoes.intervaloMaxMs ?? 5000, intervaloMinMs);
  const tempoLimiteMs = opcoes.tempoLimiteMs ?? 20000;
  const tentativasExtras = opcoes.tentativasExtras ?? 2;
  const esperaInicialMs = opcoes.esperaInicialMs ?? 5000;
  const userAgent = opcoes.userAgent ?? USER_AGENT_PADRAO;
  const fetchImpl = opcoes.fetchImpl ?? fetch;

  // Fila por site: cada requisição só começa depois que a anterior terminou e o intervalo passou.
  const filas = new Map<string, Promise<void>>();
  const liberadoEm = new Map<string, number>();

  function naFila<T>(host: string, tarefa: () => Promise<T>): Promise<T> {
    const anterior = filas.get(host) ?? Promise.resolve();
    const execucao = anterior.then(async () => {
      const falta = (liberadoEm.get(host) ?? 0) - Date.now();
      if (falta > 0) await esperar(falta);
      try {
        return await tarefa();
      } finally {
        const intervalo = intervaloMinMs + Math.random() * (intervaloMaxMs - intervaloMinMs);
        liberadoEm.set(host, Date.now() + intervalo);
      }
    });
    filas.set(host, execucao.then(() => undefined, () => undefined));
    return execucao;
  }

  interface Pedido {
    cabecalhos: Record<string, string>;
    /** Corpo já em texto; presente, o pedido vai por POST. */
    corpo?: string;
    statusAceitos?: number[];
  }

  async function requisitar(url: string, { cabecalhos, corpo, statusAceitos = [] }: Pedido): Promise<RespostaHttp> {
    let resposta: Response;
    try {
      resposta = await fetchImpl(url, {
        ...(corpo === undefined ? {} : { method: 'POST', body: corpo }),
        headers: { 'User-Agent': userAgent, 'Accept-Language': 'pt-BR,pt;q=0.9', ...cabecalhos },
        signal: AbortSignal.timeout(tempoLimiteMs),
        redirect: 'follow',
      });
    } catch (causa) {
      const detalhe = causa instanceof Error ? causa.message : String(causa);
      throw new ErroColeta('rede', `Falha de rede ao acessar ${url}: ${detalhe}`, url);
    }
    if (resposta.status === 403) {
      throw new ErroColeta('bloqueio', `Acesso recusado (403) em ${url}`, url, 403);
    }
    if (resposta.status === 429) {
      throw new ErroColeta('limite', `Limite de requisições atingido (429) em ${url}`, url, 429);
    }
    if (!resposta.ok && !statusAceitos.includes(resposta.status)) {
      throw new ErroColeta('http', `Resposta ${resposta.status} em ${url}`, url, resposta.status);
    }
    // A conexão pode cair, ou o tempo limite vencer, no meio do recebimento do conteúdo.
    try {
      const texto = await resposta.text();
      return { status: resposta.status, texto, cabecalho: (nome) => resposta.headers.get(nome) };
    } catch (causa) {
      const detalhe = causa instanceof Error ? causa.message : String(causa);
      throw new ErroColeta('rede', `Falha ao receber o conteúdo de ${url}: ${detalhe}`, url);
    }
  }

  // Um 429 é o site pedindo menos requisições: insistir seria o contrário do pedido.
  function valeTentarDeNovo(erro: ErroColeta): boolean {
    if (erro.tipo === 'rede') return true;
    return erro.tipo === 'http' && erro.status !== null && erro.status >= 500;
  }

  async function pedir(url: string, pedido: Pedido): Promise<RespostaHttp> {
    let host: string;
    try {
      host = new URL(url).host;
    } catch {
      throw new ErroColeta('formato', `Endereço inválido: ${url}`, url);
    }
    let espera = esperaInicialMs;
    for (let tentativa = 0; ; tentativa++) {
      try {
        return await naFila(host, () => requisitar(url, pedido));
      } catch (erro) {
        const repetir = erro instanceof ErroColeta && valeTentarDeNovo(erro) && tentativa < tentativasExtras;
        if (!repetir) throw erro;
        await esperar(espera);
        espera *= 2;
      }
    }
  }

  async function obterTexto(url: string, cabecalhos: Record<string, string> = {}): Promise<string> {
    return (await pedir(url, { cabecalhos })).texto;
  }

  function enviarJson(url: string, corpo: unknown, { cabecalhos = {}, statusAceitos }: OpcoesDeEnvio = {}): Promise<RespostaHttp> {
    return pedir(url, {
      cabecalhos: { 'Content-Type': 'application/json', Accept: 'application/json', ...cabecalhos },
      corpo: JSON.stringify(corpo),
      statusAceitos,
    });
  }

  async function obterJson<T = unknown>(url: string, cabecalhos: Record<string, string> = {}): Promise<T> {
    const texto = await obterTexto(url, { Accept: 'application/json', ...cabecalhos });
    try {
      return JSON.parse(texto) as T;
    } catch {
      throw new ErroColeta('formato', `A resposta de ${url} não é JSON válido`, url);
    }
  }

  return { obterTexto, obterJson, enviarJson };
}
