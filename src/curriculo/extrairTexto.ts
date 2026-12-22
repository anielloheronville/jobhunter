// Leitura do currículo, feita inteiramente na interface: o arquivo é aberto e lido aqui,
// e só o texto extraído segue para o motor local. Nada sai do computador.
//
// As bibliotecas (PDF.js e mammoth) são grandes, por isso entram por `import()` dinâmico:
// só são carregadas quando a pessoa envia um arquivo.

const TAMANHO_MAXIMO_EM_BYTES = 10 * 1024 * 1024;

/** Abaixo disto consideramos que o arquivo não tem texto de verdade (PDF feito de imagem). */
const MINIMO_DE_CARACTERES = 200;

export type MotivoDaFalha = 'formato' | 'tamanho' | 'ilegivel' | 'sem-texto';

/** Falha de leitura com a mensagem já pronta para exibir à pessoa. */
export class ErroDeLeitura extends Error {
  motivo: MotivoDaFalha;

  constructor(motivo: MotivoDaFalha, mensagem: string) {
    super(mensagem);
    this.name = 'ErroDeLeitura';
    this.motivo = motivo;
  }
}

type Formato = 'pdf' | 'docx';

const TIPO_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function formatoDoArquivo(arquivo: File): Formato | null {
  const nome = arquivo.name.toLowerCase();
  if (nome.endsWith('.pdf')) return 'pdf';
  if (nome.endsWith('.docx')) return 'docx';
  // Sem extensão reconhecida, vale o tipo informado pelo sistema.
  if (arquivo.type === 'application/pdf') return 'pdf';
  if (arquivo.type === TIPO_DOCX) return 'docx';
  return null;
}

/** Uniformiza espaços e quebras de linha sem juntar parágrafos diferentes. */
function limparTexto(texto: string): string {
  return texto
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\t\f\v]/g, ' ')
    .replace(/ {2,}/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Parte do item de texto do PDF.js que interessa aqui. */
interface TrechoDoPdf {
  str: string;
  hasEOL: boolean;
  height: number;
  transform: unknown[];
}

function ehTrecho(item: object): item is TrechoDoPdf {
  return 'str' in item && typeof item.str === 'string';
}

/**
 * Junta os trechos de uma página na ordem em que o PDF os entrega. O PDF.js marca o fim de
 * cada linha (`hasEOL`); como garantia, uma mudança clara de altura também vira quebra de linha.
 */
function montarTextoDaPagina(itens: readonly object[]): string {
  let texto = '';
  let alturaAnterior: number | null = null;

  for (const item of itens) {
    if (!ehTrecho(item)) continue;

    const posicao = item.transform[5];
    const altura = typeof posicao === 'number' && Number.isFinite(posicao) ? posicao : null;
    const mudouDeLinha =
      altura !== null &&
      alturaAnterior !== null &&
      Math.abs(altura - alturaAnterior) > Math.max(2, (item.height || 0) * 0.5);

    if (mudouDeLinha && texto !== '' && !texto.endsWith('\n')) texto += '\n';
    texto += item.str;
    if (item.hasEOL) texto += '\n';
    if (altura !== null && item.str.trim() !== '') alturaAnterior = altura;
  }

  return texto;
}

async function extrairDoPdf(dados: Uint8Array): Promise<string> {
  const [pdfjs, moduloDoWorker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.mjs'),
  ]);

  // Com `globalThis.pdfjsWorker` preenchido, o PDF.js roda o leitor nesta mesma thread e não
  // tenta abrir um arquivo de worker (o que a política de conteúdo do app bloquearia). O módulo
  // já se registra ao ser importado; a atribuição explícita só deixa a dependência visível.
  globalThis.pdfjsWorker = { WorkerMessageHandler: moduloDoWorker.WorkerMessageHandler };

  const tarefa = pdfjs.getDocument({
    data: dados,
    // Nada de rede nem de recursos externos: só o texto interessa.
    useWorkerFetch: false,
    useWasm: false,
    disableFontFace: true,
    useSystemFonts: false,
    disableAutoFetch: true,
    disableRange: true,
    disableStream: true,
    disableWorkerRendering: true,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    enableXfa: false,
    stopAtErrors: false,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  });

  try {
    const documento = await tarefa.promise;
    const paginas: string[] = [];
    for (let numero = 1; numero <= documento.numPages; numero++) {
      const pagina = await documento.getPage(numero);
      const conteudo = await pagina.getTextContent();
      paginas.push(montarTextoDaPagina(conteudo.items));
      pagina.cleanup();
    }
    return limparTexto(paginas.join('\n\n'));
  } finally {
    await tarefa.destroy().catch(() => undefined);
  }
}

async function extrairDoDocx(dados: ArrayBuffer): Promise<string> {
  const modulo = await import('mammoth/mammoth.browser.js');
  // O arquivo é um pacote no formato antigo (CommonJS): conforme o empacotador, as funções
  // chegam em `default` ou direto no módulo.
  const mammoth = modulo.default ?? (modulo as unknown as typeof modulo.default);
  const resultado = await mammoth.extractRawText({ arrayBuffer: dados });
  return limparTexto(resultado.value);
}

function explicarFalha(erro: unknown, formato: Formato): string {
  const nome = erro instanceof Error ? erro.name : '';
  if (nome === 'PasswordException') {
    return 'Este PDF está protegido por senha. Salve uma cópia sem senha e envie de novo.';
  }
  const tipo = formato === 'pdf' ? 'PDF' : 'documento do Word';
  return `Não foi possível ler este ${tipo}. Ele pode estar protegido ou corrompido. Tente salvar o currículo de novo em PDF ou DOCX e envie outra vez.`;
}

/**
 * Extrai o texto de um currículo em PDF ou DOCX.
 * Em caso de falha, lança um `ErroDeLeitura` cuja mensagem pode ser exibida como está.
 */
export async function extrairTextoDoArquivo(arquivo: File): Promise<string> {
  const formato = formatoDoArquivo(arquivo);
  if (!formato) {
    const ehWordAntigo = arquivo.name.toLowerCase().endsWith('.doc');
    throw new ErroDeLeitura(
      'formato',
      ehWordAntigo
        ? 'Arquivos .doc (Word antigo) não são aceitos. Abra o currículo no Word, use "Salvar como" e escolha DOCX ou PDF.'
        : 'Este tipo de arquivo não é aceito. Envie o currículo em PDF ou DOCX.',
    );
  }

  if (arquivo.size > TAMANHO_MAXIMO_EM_BYTES) {
    throw new ErroDeLeitura(
      'tamanho',
      'O arquivo tem mais de 10 MB. Envie uma versão menor: um currículo só com texto costuma ter menos de 1 MB.',
    );
  }

  let dados: ArrayBuffer;
  try {
    dados = await arquivo.arrayBuffer();
  } catch {
    throw new ErroDeLeitura(
      'ilegivel',
      'Não foi possível abrir o arquivo. Confira se ele ainda está no mesmo lugar e tente de novo.',
    );
  }

  let texto: string;
  try {
    texto = formato === 'pdf' ? await extrairDoPdf(new Uint8Array(dados)) : await extrairDoDocx(dados);
  } catch (erro) {
    throw new ErroDeLeitura('ilegivel', explicarFalha(erro, formato));
  }

  if (texto.length < MINIMO_DE_CARACTERES) {
    throw new ErroDeLeitura(
      'sem-texto',
      formato === 'pdf'
        ? 'Este PDF parece ser uma imagem (um currículo escaneado ou fotografado), então não há texto para ler. Envie a versão em texto, exportada do Word ou do Google Docs, ou adicione suas competências manualmente na tela Meu Currículo.'
        : 'Encontramos pouco texto neste documento. Confira se é o arquivo certo ou adicione suas competências manualmente na tela Meu Currículo.',
    );
  }

  return texto;
}
