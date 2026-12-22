// Envio do currículo: área de arrastar e soltar, botão de escolher arquivo e os estados de
// leitura. Usado na tela "Meu Currículo" e no assistente de primeiro uso.

import { CircleAlert, CloudUpload, LoaderCircle, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import type { Curriculo } from '../../core/dominio.ts';
import { Botao } from '../componentes/Botao.tsx';
import { useAvisar } from '../nucleo/avisos.tsx';
import { avisoDeCurriculoCarregado } from '../textos.ts';
import { extrairTextoDoArquivo } from './extrairTexto.ts';

type Fase =
  | { nome: 'parado' }
  | { nome: 'lendo'; arquivo: string }
  | { nome: 'analisando'; arquivo: string }
  | { nome: 'erro'; mensagem: string };

interface Propriedades {
  /**
   * Chamado com o currículo já guardado e com as competências identificadas. Se a pessoa sair
   * da tela antes de a leitura terminar, o currículo é guardado do mesmo jeito e o resultado
   * aparece em um aviso, sem passar por aqui.
   */
  aoCarregar: (curriculo: Curriculo) => void;
  /** "ampla" para o primeiro envio; "compacta" para trocar um currículo já carregado. */
  variante?: 'ampla' | 'compacta';
  /** Avisa quando um envio começa (`true`) e quando termina (`false`). */
  aoMudarOcupado?: (ocupado: boolean) => void;
}

function arrastandoArquivo(evento: DragEvent<HTMLElement>): boolean {
  return Array.from(evento.dataTransfer.types).includes('Files');
}

export function EnvioDeCurriculo({ aoCarregar, variante = 'ampla', aoMudarOcupado }: Propriedades) {
  const avisar = useAvisar();
  const entrada = useRef<HTMLInputElement>(null);
  const montado = useRef(true);
  /** Entradas e saídas do arraste sobre os elementos internos; só zero significa que saiu da área. */
  const profundidade = useRef(0);
  const [fase, setFase] = useState<Fase>({ nome: 'parado' });
  const [arrastando, setArrastando] = useState(false);

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  const ocupado = fase.nome === 'lendo' || fase.nome === 'analisando';

  useEffect(() => {
    aoMudarOcupado?.(ocupado);
  }, [ocupado, aoMudarOcupado]);

  /**
   * A leitura segue até o fim mesmo que a pessoa saia da tela no meio do caminho: o currículo
   * escolhido é guardado de qualquer forma. `montado` só decide onde o resultado aparece: aqui
   * mesmo, enquanto o componente está na tela, ou em um aviso, depois que ele saiu.
   */
  async function processar(arquivo: File) {
    if (ocupado) return;
    setFase({ nome: 'lendo', arquivo: arquivo.name });

    const falhar = (mensagem: string) => {
      if (montado.current) setFase({ nome: 'erro', mensagem });
      else avisar({ tipo: 'erro', mensagem: `O currículo "${arquivo.name}" não foi carregado. ${mensagem}` });
    };

    let texto: string;
    try {
      texto = await extrairTextoDoArquivo(arquivo);
    } catch (erro) {
      falhar(
        erro instanceof Error && erro.message !== ''
          ? erro.message
          : 'Não foi possível ler o arquivo. Tente de novo com outro arquivo em PDF ou DOCX.',
      );
      return;
    }

    if (montado.current) setFase({ nome: 'analisando', arquivo: arquivo.name });

    let curriculo: Curriculo;
    try {
      curriculo = await window.jobhunter.salvarCurriculo({ nomeArquivo: arquivo.name, texto });
    } catch {
      falhar(
        montado.current
          ? 'O arquivo foi lido, mas não foi possível guardar o currículo. Tente enviar de novo.'
          : 'O arquivo foi lido, mas não foi possível guardar o currículo. Envie de novo em Meu Currículo.',
      );
      return;
    }

    if (montado.current) {
      setFase({ nome: 'parado' });
      aoCarregar(curriculo);
    } else {
      // As telas abertas se atualizam sozinhas: o motor avisa que o currículo mudou.
      avisar({ tipo: 'sucesso', mensagem: avisoDeCurriculoCarregado(curriculo.competencias, 'em Meu Currículo') });
    }
  }

  function aoEscolher(evento: ChangeEvent<HTMLInputElement>) {
    const arquivo = evento.target.files?.[0];
    // Limpar o campo permite escolher o mesmo arquivo outra vez.
    evento.target.value = '';
    if (arquivo) void processar(arquivo);
  }

  function aoEntrar(evento: DragEvent<HTMLDivElement>) {
    if (!arrastandoArquivo(evento)) return;
    evento.preventDefault();
    profundidade.current += 1;
    setArrastando(true);
  }

  function aoPassar(evento: DragEvent<HTMLDivElement>) {
    if (!arrastandoArquivo(evento)) return;
    evento.preventDefault();
    evento.dataTransfer.dropEffect = ocupado ? 'none' : 'copy';
  }

  function aoSair(evento: DragEvent<HTMLDivElement>) {
    if (!arrastandoArquivo(evento)) return;
    profundidade.current = Math.max(0, profundidade.current - 1);
    if (profundidade.current === 0) setArrastando(false);
  }

  function aoSoltar(evento: DragEvent<HTMLDivElement>) {
    evento.preventDefault();
    profundidade.current = 0;
    setArrastando(false);
    const arquivo = evento.dataTransfer.files[0];
    if (arquivo) void processar(arquivo);
  }

  const compacta = variante === 'compacta';
  const moldura = arrastando && !ocupado ? 'border-destaque bg-destaque-suave' : 'border-borda-forte bg-superficie';

  return (
    <div>
      <div
        onDragEnter={aoEntrar}
        onDragOver={aoPassar}
        onDragLeave={aoSair}
        onDrop={aoSoltar}
        className={`relative rounded-xl border-2 border-dashed transition-colors duration-150 ${moldura} ${
          compacta ? 'px-4 py-4' : 'px-6 py-10'
        }`}
      >
        {/*
          O campo de arquivo fica sempre na página (os testes automatizados o preenchem), mas
          fora da vista: quem usa o app clica no botão "Escolher arquivo".
        */}
        <input
          ref={entrada}
          type="file"
          name="curriculo"
          accept=".pdf,.docx"
          tabIndex={-1}
          aria-label="Arquivo do currículo, em PDF ou DOCX"
          onChange={aoEscolher}
          className="sr-only"
        />

        {ocupado ? (
          <div role="status" className={`flex items-center gap-3 ${compacta ? '' : 'flex-col text-center'}`}>
            <LoaderCircle size={compacta ? 20 : 28} className="shrink-0 animate-spin text-destaque" aria-hidden="true" />
            <div className="min-w-0">
              <p className={`font-semibold text-texto ${compacta ? 'text-sm' : 'text-base'}`}>
                {fase.nome === 'lendo' ? 'Lendo seu currículo…' : 'Identificando suas competências…'}
              </p>
              <p className="mt-0.5 truncate text-sm text-texto-suave">{fase.arquivo}</p>
            </div>
          </div>
        ) : compacta ? (
          <div className="flex flex-wrap items-center gap-3">
            <CloudUpload size={20} className="shrink-0 text-texto-apagado" aria-hidden="true" />
            <p className="min-w-0 flex-1 basis-48 text-sm text-texto-suave">
              {arrastando ? 'Solte o arquivo para trocar o currículo.' : 'Para trocar, arraste o novo arquivo para cá ou escolha no computador.'}
            </p>
            <Botao icone={Upload} onClick={() => entrada.current?.click()}>
              Escolher outro arquivo
            </Botao>
          </div>
        ) : (
          <div className="flex flex-col items-center text-center">
            <span className="inline-flex size-14 items-center justify-center rounded-full bg-destaque-suave text-destaque">
              <CloudUpload size={28} aria-hidden="true" />
            </span>
            <p className="mt-4 text-base font-semibold text-texto">
              {arrastando ? 'Pode soltar o arquivo' : 'Arraste seu currículo para cá'}
            </p>
            <p className="mt-1 text-sm text-texto-suave">ou escolha o arquivo no seu computador. Aceitamos PDF e DOCX de até 10 MB.</p>
            <Botao variante="primario" icone={Upload} className="mt-5" onClick={() => entrada.current?.click()}>
              Escolher arquivo
            </Botao>
          </div>
        )}
      </div>

      {fase.nome === 'erro' && (
        <div role="alert" className="mt-3 flex items-start gap-3 rounded-xl border border-perigo-borda bg-perigo-suave px-4 py-3">
          <CircleAlert size={18} className="mt-0.5 shrink-0 text-perigo" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-texto">Não conseguimos usar este arquivo</p>
            <p className="mt-0.5 text-sm text-texto-suave">{fase.mensagem}</p>
          </div>
        </div>
      )}
    </div>
  );
}
