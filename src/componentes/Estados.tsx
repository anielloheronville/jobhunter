// Estados que toda tela precisa além do "com dados": vazio, erro e carregando.

import { CircleAlert, Power, RotateCcw } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { COMO_ENCERRAR_E_ABRIR_DE_NOVO } from '../textos.ts';
import { Botao } from './Botao.tsx';
import type { TamanhoDoBotao } from './Botao.tsx';

interface PropriedadesDoEstadoVazio {
  icone: LucideIcon;
  titulo: string;
  /** O que a pessoa pode fazer em seguida. */
  children?: ReactNode;
  /** Botões ou links para o próximo passo. */
  acoes?: ReactNode;
  /** Versão menor, para caber dentro de um cartão ou painel. */
  compacto?: boolean;
  className?: string;
}

/** Tela ou seção sem conteúdo: sempre diz o que fazer em seguida. */
export function EstadoVazio({ icone: Icone, titulo, children, acoes, compacto = false, className = '' }: PropriedadesDoEstadoVazio) {
  // A versão compacta vive dentro de uma seção que já tem título de segundo nível.
  const Titulo = compacto ? 'h3' : 'h2';
  return (
    <div
      className={`flex flex-col items-center rounded-xl border border-dashed border-borda-forte bg-superficie text-center ${
        compacto ? 'px-5 py-8' : 'px-6 py-14'
      } ${className}`}
    >
      <span
        className={`inline-flex items-center justify-center rounded-full bg-destaque-suave text-destaque ${
          compacto ? 'size-10' : 'size-12'
        }`}
      >
        <Icone size={compacto ? 20 : 24} aria-hidden="true" />
      </span>
      <Titulo className={`mt-4 font-semibold text-texto ${compacto ? 'text-sm' : 'text-base'}`}>{titulo}</Titulo>
      {children && <div className="mt-1 max-w-md text-sm text-texto-suave">{children}</div>}
      {acoes && <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{acoes}</div>}
    </div>
  );
}

/** Se o app continua aberto este tempo depois do pedido de reinício, o pedido não funcionou. */
const ESPERA_PELO_REINICIO_MS = 5000;

/**
 * Encerra o app e o abre de novo. É a saída para quando algo deixa de responder: fechar a
 * janela não adianta, porque ela só se esconde e o app continua o mesmo.
 * Se o reinício não acontecer, o botão dá lugar à explicação de como encerrar pelo ícone
 * perto do relógio.
 */
export function BotaoDeReiniciar({ tamanho = 'm' }: { tamanho?: TamanhoDoBotao }) {
  const [fase, setFase] = useState<'parado' | 'reiniciando' | 'falhou'>('parado');
  const espera = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(espera.current), []);

  function reiniciar() {
    setFase('reiniciando');
    const desistir = () => setFase('falhou');
    window.clearTimeout(espera.current);
    espera.current = window.setTimeout(desistir, ESPERA_PELO_REINICIO_MS);
    window.jobhunter.reiniciarApp().catch(() => {
      window.clearTimeout(espera.current);
      desistir();
    });
  }

  if (fase === 'falhou') {
    return (
      <p role="alert" className="basis-full text-sm text-texto">
        Não foi possível reiniciar o app por aqui. {COMO_ENCERRAR_E_ABRIR_DE_NOVO}
      </p>
    );
  }
  return (
    <Botao tamanho={tamanho} icone={Power} carregando={fase === 'reiniciando'} onClick={reiniciar}>
      Reiniciar o app
    </Botao>
  );
}

interface PropriedadesDoAvisoDeErro {
  /** O que aconteceu, em linguagem simples. */
  mensagem: string;
  /** Tenta de novo a operação que falhou. */
  aoTentarDeNovo?: () => void;
  className?: string;
}

/** Erro ao carregar dados: explica e oferece tentar de novo ou, se o problema continuar, reiniciar o app. */
export function AvisoDeErro({ mensagem, aoTentarDeNovo, className = '' }: PropriedadesDoAvisoDeErro) {
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center gap-3 rounded-xl border border-perigo-borda bg-perigo-suave px-4 py-3 ${className}`}
    >
      <CircleAlert size={18} className="shrink-0 text-perigo" aria-hidden="true" />
      <p className="min-w-0 flex-1 basis-48 text-sm text-texto">
        {mensagem} {aoTentarDeNovo ? 'Tente de novo; se o problema continuar, reinicie o app.' : ''}
      </p>
      {aoTentarDeNovo && (
        <div className="flex flex-wrap items-center gap-2">
          <Botao tamanho="p" icone={RotateCcw} onClick={aoTentarDeNovo}>
            Tentar de novo
          </Botao>
          <BotaoDeReiniciar tamanho="p" />
        </div>
      )}
    </div>
  );
}

/** Bloco cinza pulsante que ocupa o lugar do conteúdo durante a primeira carga. */
export function Esqueleto({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-xl bg-realce-forte/70 ${className}`} />;
}

/** Lista de cartões "fantasma" para a primeira carga de uma lista. */
export function EsqueletoDeLista({ itens = 4, altura = 'h-24' }: { itens?: number; altura?: string }) {
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">Carregando…</span>
      {Array.from({ length: itens }, (_, indice) => (
        <Esqueleto key={indice} className={`w-full ${altura}`} />
      ))}
    </div>
  );
}

/** Cartão padrão: superfície com borda sutil e cantos arredondados. */
export function Cartao({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={`rounded-xl border border-borda bg-superficie ${className}`}>{children}</div>;
}

interface PropriedadesDaSecao {
  titulo: string;
  /** Frase curta de apoio abaixo do título. */
  apoio?: ReactNode;
  /** Ação alinhada à direita do título. */
  acao?: ReactNode;
  className?: string;
  children: ReactNode;
}

/** Seção de uma tela: título de segundo nível, frase de apoio e conteúdo. */
export function Secao({ titulo, apoio, acao, className = '', children }: PropriedadesDaSecao) {
  return (
    <section className={className}>
      <div className="mb-3 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-texto">{titulo}</h2>
          {apoio && <p className="mt-0.5 text-sm text-texto-suave">{apoio}</p>}
        </div>
        {acao && <div className="shrink-0">{acao}</div>}
      </div>
      {children}
    </section>
  );
}
