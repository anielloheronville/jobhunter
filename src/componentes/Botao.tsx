import { LoaderCircle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode, Ref } from 'react';

export type VarianteDoBotao = 'primario' | 'secundario' | 'suave' | 'fantasma' | 'perigo';
export type TamanhoDoBotao = 'p' | 'm' | 'g';

const BASE =
  'inline-flex shrink-0 items-center justify-center rounded-lg font-medium whitespace-nowrap select-none transition-colors duration-150 disabled:cursor-not-allowed';

// Desativado, o botão principal troca de cores em vez de ficar translúcido como os outros: no
// tema escuro, o rótulo escuro sobre o verde apagado ficava difícil de ler.
const VARIANTES: Record<VarianteDoBotao, string> = {
  primario:
    'bg-destaque text-sobre-destaque enabled:hover:bg-destaque-forte disabled:bg-destaque-inativo disabled:text-sobre-destaque-inativo',
  secundario: 'border border-borda-forte bg-superficie text-texto enabled:hover:bg-realce disabled:opacity-50',
  suave: 'border border-destaque-borda bg-destaque-suave text-destaque enabled:hover:border-destaque disabled:opacity-50',
  fantasma: 'text-texto-suave enabled:hover:bg-realce enabled:hover:text-texto disabled:opacity-50',
  perigo: 'border border-perigo-borda bg-superficie text-perigo enabled:hover:bg-perigo-suave disabled:opacity-50',
};

// Links não têm estado "desativado", então o efeito ao passar o mouse vale sempre.
const VARIANTES_DE_LINK: Record<VarianteDoBotao, string> = {
  primario: 'bg-destaque text-sobre-destaque hover:bg-destaque-forte',
  secundario: 'border border-borda-forte bg-superficie text-texto hover:bg-realce',
  suave: 'border border-destaque-borda bg-destaque-suave text-destaque hover:border-destaque',
  fantasma: 'text-texto-suave hover:bg-realce hover:text-texto',
  perigo: 'border border-perigo-borda bg-superficie text-perigo hover:bg-perigo-suave',
};

const TAMANHOS: Record<TamanhoDoBotao, string> = {
  p: 'h-8 gap-1.5 px-2.5 text-xs',
  m: 'h-9 gap-2 px-3.5 text-sm',
  g: 'h-11 gap-2 px-5 text-sm',
};

const TAMANHO_DO_ICONE: Record<TamanhoDoBotao, number> = { p: 14, m: 16, g: 17 };

interface PropriedadesComuns {
  variante?: VarianteDoBotao;
  tamanho?: TamanhoDoBotao;
  icone?: LucideIcon;
  /** Ícone depois do texto, por exemplo a seta de "abre no navegador". */
  iconeNoFim?: LucideIcon;
  children?: ReactNode;
}

interface PropriedadesDoBotao extends PropriedadesComuns, Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** Mostra o indicador de espera e impede novos cliques. */
  carregando?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Botao({
  variante = 'secundario',
  tamanho = 'm',
  icone: Icone,
  iconeNoFim: IconeNoFim,
  carregando = false,
  className = '',
  type = 'button',
  disabled,
  children,
  ...resto
}: PropriedadesDoBotao) {
  const lado = TAMANHO_DO_ICONE[tamanho];
  return (
    <button
      type={type}
      disabled={disabled || carregando}
      aria-busy={carregando || undefined}
      className={`${BASE} ${VARIANTES[variante]} ${TAMANHOS[tamanho]} ${className}`}
      {...resto}
    >
      {carregando ? (
        <LoaderCircle size={lado} className="animate-spin" aria-hidden="true" />
      ) : (
        Icone && <Icone size={lado} aria-hidden="true" />
      )}
      {children}
      {IconeNoFim && <IconeNoFim size={lado} aria-hidden="true" />}
    </button>
  );
}

interface PropriedadesDoLink extends PropriedadesComuns, Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'children'> {
  /** Endereço interno do app, por exemplo "#/curriculo". */
  href: string;
}

/** Link interno com aparência de botão, para levar a outra tela do app. */
export function LinkBotao({
  variante = 'secundario',
  tamanho = 'm',
  icone: Icone,
  iconeNoFim: IconeNoFim,
  className = '',
  children,
  ...resto
}: PropriedadesDoLink) {
  const lado = TAMANHO_DO_ICONE[tamanho];
  return (
    <a className={`${BASE} ${VARIANTES_DE_LINK[variante]} ${TAMANHOS[tamanho]} ${className}`} {...resto}>
      {Icone && <Icone size={lado} aria-hidden="true" />}
      {children}
      {IconeNoFim && <IconeNoFim size={lado} aria-hidden="true" />}
    </a>
  );
}

interface PropriedadesDoBotaoDeIcone extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> {
  /** Descrição da ação: vira o nome acessível do botão e a dica ao passar o mouse. */
  rotulo: string;
  icone: LucideIcon;
  tamanho?: 'p' | 'm';
}

/** Botão só com ícone. O rótulo é obrigatório para leitores de tela. */
export function BotaoDeIcone({
  rotulo,
  icone: Icone,
  tamanho = 'm',
  className = '',
  type = 'button',
  ...resto
}: PropriedadesDoBotaoDeIcone) {
  return (
    <button
      type={type}
      aria-label={rotulo}
      title={rotulo}
      className={`inline-flex shrink-0 items-center justify-center rounded-lg text-texto-suave transition-colors duration-150 select-none enabled:hover:bg-realce enabled:hover:text-texto disabled:cursor-not-allowed disabled:opacity-50 ${
        tamanho === 'p' ? 'size-7' : 'size-8'
      } ${className}`}
      {...resto}
    >
      <Icone size={tamanho === 'p' ? 14 : 16} aria-hidden="true" />
    </button>
  );
}
