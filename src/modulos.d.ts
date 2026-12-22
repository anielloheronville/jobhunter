// Tipagem dos módulos de terceiros que não trazem declarações próprias.
// Este arquivo não tem `import` nem `export` no topo, para valer como declaração global.

/** Versão do mammoth feita para navegador (a versão padrão depende do Node). */
declare module 'mammoth/mammoth.browser.js' {
  interface MensagemDoMammoth {
    type: 'warning' | 'error';
    message: string;
  }

  interface ResultadoDoMammoth {
    /** Texto extraído do documento. */
    value: string;
    messages: MensagemDoMammoth[];
  }

  interface Mammoth {
    extractRawText(entrada: { arrayBuffer: ArrayBuffer }): Promise<ResultadoDoMammoth>;
  }

  const mammoth: Mammoth;
  export default mammoth;
}

/**
 * Código do "worker" do PDF.js. Ao ser importado na thread principal ele se registra em
 * `globalThis.pdfjsWorker`, e o PDF.js passa a usá-lo sem abrir um arquivo de worker separado.
 */
declare module 'pdfjs-dist/build/pdf.worker.mjs' {
  export const WorkerMessageHandler: unknown;
}

/** Onde o PDF.js procura o leitor quando ele roda na thread principal. */
declare var pdfjsWorker: { WorkerMessageHandler: unknown } | undefined;
