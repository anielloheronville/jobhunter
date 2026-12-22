import { Bookmark, Check, CircleAlert, Eye, EyeOff, Send, Sparkles } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Plataforma, StatusVaga } from '../../core/dominio.ts';
import { nomeDaFonteDaVaga, NOME_DO_STATUS } from '../textos.ts';

export type TomDaEtiqueta = 'neutro' | 'contorno' | 'destaque' | 'sucesso' | 'atencao' | 'perigo';

const TONS: Record<TomDaEtiqueta, string> = {
  neutro: 'bg-realce text-texto-suave',
  contorno: 'border border-borda text-texto-suave',
  destaque: 'bg-destaque-suave text-destaque',
  sucesso: 'bg-sucesso-suave text-sucesso',
  atencao: 'bg-atencao-suave text-atencao',
  perigo: 'bg-perigo-suave text-perigo',
};

interface PropriedadesDaEtiqueta {
  tom?: TomDaEtiqueta;
  icone?: LucideIcon;
  /** Texto lido por leitores de tela antes do conteúdo, quando o ícone carrega significado. */
  prefixoFalado?: string;
  className?: string;
  children: ReactNode;
}

export function Etiqueta({ tom = 'neutro', icone: Icone, prefixoFalado, className = '', children }: PropriedadesDaEtiqueta) {
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${TONS[tom]} ${className}`}
    >
      {Icone && <Icone size={12} className="shrink-0" aria-hidden="true" />}
      {prefixoFalado && <span className="sr-only">{prefixoFalado} </span>}
      <span className="truncate">{children}</span>
    </span>
  );
}

/**
 * Competência pedida por uma vaga. "atendida" está no currículo; "faltante" é um gap.
 * As duas se distinguem por ícone, por cor e pelo texto lido por leitores de tela.
 */
export function EtiquetaDeCompetencia({ rotulo, situacao }: { rotulo: string; situacao: 'atendida' | 'faltante' }) {
  return situacao === 'atendida' ? (
    <Etiqueta tom="sucesso" icone={Check} prefixoFalado="Você tem:">
      {rotulo}
    </Etiqueta>
  ) : (
    <Etiqueta tom="atencao" icone={CircleAlert} prefixoFalado="Falta:">
      {rotulo}
    </Etiqueta>
  );
}

/** De onde a vaga veio: o nome da plataforma ou "Colada por você". */
export function EtiquetaDaFonte({ fonte }: { fonte: Plataforma }) {
  return (
    <Etiqueta tom="contorno" prefixoFalado="Fonte:">
      {nomeDaFonteDaVaga(fonte)}
    </Etiqueta>
  );
}

const APARENCIA_DO_STATUS: Record<StatusVaga, { tom: TomDaEtiqueta; icone: LucideIcon }> = {
  nova: { tom: 'destaque', icone: Sparkles },
  visualizada: { tom: 'neutro', icone: Eye },
  salva: { tom: 'destaque', icone: Bookmark },
  candidatado: { tom: 'sucesso', icone: Send },
  ignorada: { tom: 'neutro', icone: EyeOff },
};

export function EtiquetaDeStatus({ status }: { status: StatusVaga }) {
  const { tom, icone } = APARENCIA_DO_STATUS[status];
  return (
    <Etiqueta tom={tom} icone={icone}>
      {NOME_DO_STATUS[status]}
    </Etiqueta>
  );
}
