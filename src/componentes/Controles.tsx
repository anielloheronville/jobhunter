// Controles de formulário com a aparência do app: interruptor, grupo de opções e seletor.

import { ChevronDown } from 'lucide-react';
import type { ReactNode, SelectHTMLAttributes } from 'react';

/** Aparência comum dos campos de texto, hora e seleção. */
export const CLASSES_DO_CAMPO =
  'h-9 rounded-lg border border-borda-controle bg-superficie px-3 text-sm text-texto transition-colors hover:border-texto-apagado focus:border-destaque focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-destaque/40 disabled:cursor-not-allowed disabled:opacity-50';

interface PropriedadesDoInterruptor {
  ligado: boolean;
  aoMudar: (ligado: boolean) => void;
  /** `id` do elemento que serve de rótulo (o título da linha de configuração). */
  rotuladoPor: string;
  /** `id` do texto de apoio, quando houver. */
  descritoPor?: string;
  disabled?: boolean;
}

/** Liga e desliga uma opção. O estado aparece também em texto, não só na cor. */
export function Interruptor({ ligado, aoMudar, rotuladoPor, descritoPor, disabled = false }: PropriedadesDoInterruptor) {
  return (
    <span className="inline-flex shrink-0 items-center gap-2.5">
      <span aria-hidden="true" className="w-16 text-right text-xs text-texto-suave">
        {ligado ? 'Ligado' : 'Desligado'}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={ligado}
        aria-labelledby={rotuladoPor}
        aria-describedby={descritoPor}
        disabled={disabled}
        onClick={() => aoMudar(!ligado)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
          ligado ? 'bg-destaque' : 'bg-texto-apagado'
        }`}
      >
        <span
          aria-hidden="true"
          className={`inline-block size-5 rounded-full bg-superficie shadow-sm transition-transform duration-150 ${
            ligado ? 'translate-x-[1.375rem]' : 'translate-x-0.5'
          }`}
        />
      </button>
    </span>
  );
}

export interface Opcao<T extends string> {
  valor: T;
  rotulo: string;
}

interface PropriedadesDoGrupo<T extends string> {
  /** Nome do grupo de botões de rádio; precisa ser único na tela. */
  nome: string;
  /** Nome acessível do grupo. */
  rotulo: string;
  opcoes: ReadonlyArray<Opcao<T>>;
  valor: T;
  aoMudar: (valor: T) => void;
  className?: string;
}

/** Escolha de uma entre poucas opções, lado a lado. Por baixo são botões de rádio comuns. */
export function GrupoDeOpcoes<T extends string>({ nome, rotulo, opcoes, valor, aoMudar, className = '' }: PropriedadesDoGrupo<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={rotulo}
      className={`inline-flex max-w-full flex-wrap gap-0.5 rounded-lg border border-borda bg-fundo p-0.5 ${className}`}
    >
      {opcoes.map((opcao) => (
        <label
          key={opcao.valor}
          className="relative flex h-8 cursor-pointer items-center rounded-md px-3 text-sm font-medium whitespace-nowrap text-texto-suave transition-colors select-none hover:text-texto has-checked:bg-destaque-suave has-checked:font-semibold has-checked:text-destaque has-checked:ring-1 has-checked:ring-destaque-borda has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-destaque"
        >
          <input
            type="radio"
            name={nome}
            value={opcao.valor}
            checked={valor === opcao.valor}
            onChange={() => aoMudar(opcao.valor)}
            className="sr-only"
          />
          {opcao.rotulo}
        </label>
      ))}
    </div>
  );
}

interface PropriedadesDoSeletor extends SelectHTMLAttributes<HTMLSelectElement> {
  children: ReactNode;
}

/** Lista de seleção nativa do sistema, com a moldura do app. */
export function Seletor({ className = '', children, ...resto }: PropriedadesDoSeletor) {
  return (
    <span className={`relative inline-flex min-w-0 ${className}`}>
      <select className={`${CLASSES_DO_CAMPO} w-full min-w-0 appearance-none truncate pr-8`} {...resto}>
        {children}
      </select>
      <ChevronDown
        size={15}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-texto-apagado"
      />
    </span>
  );
}

interface PropriedadesDoMarcador {
  marcado: boolean;
  aoMudar: (marcado: boolean) => void;
  children: ReactNode;
  /** Texto de apoio abaixo do rótulo. */
  descricao?: string;
}

/** Opção de marcar em forma de cartão: a área toda é clicável. Por baixo é uma caixa de seleção comum. */
export function CartaoMarcavel({ marcado, aoMudar, children, descricao }: PropriedadesDoMarcador) {
  return (
    <label className="relative flex cursor-pointer items-start gap-3 rounded-xl border border-borda bg-superficie p-3.5 transition-colors select-none hover:border-borda-forte has-checked:border-destaque has-checked:bg-destaque-suave has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-destaque">
      <input
        type="checkbox"
        checked={marcado}
        onChange={(evento) => aoMudar(evento.target.checked)}
        className="mt-0.5 size-4 shrink-0 accent-destaque"
      />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-texto">{children}</span>
        {descricao && <span className="mt-0.5 block text-xs text-texto-suave">{descricao}</span>}
      </span>
    </label>
  );
}

interface PropriedadesDaLinha {
  titulo: string;
  descricao?: ReactNode;
  /** `id` aplicado ao título, para o controle se referir a ele (`aria-labelledby`). */
  idDoTitulo?: string;
  /** `id` aplicado à descrição (`aria-describedby`). */
  idDaDescricao?: string;
  /** O controle da linha: interruptor, campo, etiqueta… */
  children?: ReactNode;
}

/** Linha de ajuste no estilo das Configurações do Windows: texto à esquerda, controle à direita. */
export function LinhaDeAjuste({ titulo, descricao, idDoTitulo, idDaDescricao, children }: PropriedadesDaLinha) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 px-5 py-4">
      <div className="min-w-0 flex-1 basis-60">
        <p id={idDoTitulo} className="text-sm font-medium text-texto">
          {titulo}
        </p>
        {descricao && (
          <p id={idDaDescricao} className="mt-0.5 text-sm text-texto-suave">
            {descricao}
          </p>
        )}
      </div>
      {children}
    </div>
  );
}
