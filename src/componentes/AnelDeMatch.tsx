// Percentual de match em forma de anel. A faixa (alto, médio, baixo) aparece sempre com
// cor e com texto, para não depender só da cor.

import { CircleDashed, FileUp } from 'lucide-react';

export type FaixaDeMatch = 'alto' | 'medio' | 'baixo';

export function faixaDoMatch(score: number): FaixaDeMatch {
  if (score >= 80) return 'alto';
  if (score >= 60) return 'medio';
  return 'baixo';
}

export const ROTULO_DA_FAIXA: Record<FaixaDeMatch, string> = {
  alto: 'Match alto',
  medio: 'Match médio',
  baixo: 'Match baixo',
};

const ROTULO_CURTO: Record<FaixaDeMatch, string> = { alto: 'Alto', medio: 'Médio', baixo: 'Baixo' };

const COR_DO_TRACO: Record<FaixaDeMatch, string> = {
  alto: 'stroke-sucesso',
  medio: 'stroke-atencao',
  baixo: 'stroke-texto-apagado',
};

export const COR_DA_FAIXA: Record<FaixaDeMatch, string> = {
  alto: 'text-sucesso',
  medio: 'text-atencao',
  baixo: 'text-texto-suave',
};

type Tamanho = 'p' | 'm' | 'g';

const MEDIDAS: Record<Tamanho, { lado: number; traco: number; numero: string; simbolo: string; icone: number }> = {
  p: { lado: 44, traco: 4, numero: 'text-[13px]', simbolo: 'text-[9px]', icone: 16 },
  m: { lado: 60, traco: 5, numero: 'text-lg', simbolo: 'text-[11px]', icone: 20 },
  g: { lado: 116, traco: 9, numero: 'text-4xl', simbolo: 'text-base', icone: 28 },
};

/** Arredonda e mantém o percentual entre 0 e 100. */
export function percentualInteiro(valor: number): number {
  return Math.max(0, Math.min(100, Math.round(valor)));
}

interface Propriedades {
  /** Percentual de 0 a 100; `null` quando a vaga não traz dados suficientes. */
  score: number | null;
  /** Ainda não há currículo, então não existe match para mostrar. */
  semCurriculo?: boolean;
  /** A nota foi calculada só com o resumo da vaga e pode mudar quando a descrição completa for lida. */
  preliminar?: boolean;
  tamanho?: Tamanho;
  /** Mostra o nome da faixa abaixo do anel. Desligue quando o texto já aparece ao lado. */
  comRotulo?: boolean;
}

export function AnelDeMatch({ score, semCurriculo = false, preliminar = false, tamanho = 'p', comRotulo = true }: Propriedades) {
  const { lado, traco, numero, simbolo, icone } = MEDIDAS[tamanho];
  const centro = lado / 2;
  const raio = (lado - traco) / 2;
  const perimetro = 2 * Math.PI * raio;

  const temNota = !semCurriculo && score !== null;
  const valor = temNota ? percentualInteiro(score) : 0;
  const faixa = temNota ? faixaDoMatch(valor) : null;

  let descricao: string;
  let rotulo: string;
  if (semCurriculo) {
    descricao = 'Match indisponível: carregue seu currículo para ver';
    rotulo = 'Sem currículo';
  } else if (faixa === null) {
    descricao = 'Dados insuficientes para calcular o match';
    rotulo = 'Dados insuficientes';
  } else if (preliminar) {
    descricao = `Match preliminar de ${valor}%, calculado só com o resumo da vaga`;
    rotulo = 'Preliminar';
  } else {
    descricao = `Match de ${valor}%: ${ROTULO_DA_FAIXA[faixa].toLowerCase()}`;
    rotulo = tamanho === 'g' ? ROTULO_DA_FAIXA[faixa] : ROTULO_CURTO[faixa];
  }
  // A nota preliminar aparece em cor neutra e com traço pontilhado: ainda pode mudar.
  const confirmada = faixa !== null && !preliminar;

  return (
    <div
      role="img"
      aria-label={descricao}
      title={descricao}
      className={`flex shrink-0 flex-col items-center gap-1 ${tamanho === 'g' ? '' : 'w-[4.5rem]'}`}
    >
      <div className="relative" style={{ width: lado, height: lado }}>
        <svg width={lado} height={lado} viewBox={`0 0 ${lado} ${lado}`} className="-rotate-90" aria-hidden="true">
          <circle
            cx={centro}
            cy={centro}
            r={raio}
            fill="none"
            strokeWidth={traco}
            strokeDasharray={faixa === null ? '2 5' : undefined}
            strokeLinecap="round"
            className={faixa === null ? 'stroke-borda-forte' : 'stroke-realce-forte'}
          />
          {faixa !== null && valor > 0 && (
            <circle
              cx={centro}
              cy={centro}
              r={raio}
              fill="none"
              strokeWidth={traco}
              strokeLinecap="round"
              strokeDasharray={perimetro}
              strokeDashoffset={perimetro * (1 - valor / 100)}
              className={`${preliminar ? 'stroke-texto-apagado' : COR_DO_TRACO[faixa]} transition-[stroke-dashoffset] duration-500 ease-out`}
            />
          )}
        </svg>

        <div className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
          {faixa !== null ? (
            <span className={`font-titulo font-semibold tabular-nums text-texto ${numero}`}>
              {valor}
              <span className={`ml-px font-medium text-texto-apagado ${simbolo}`}>%</span>
            </span>
          ) : tamanho === 'g' ? (
            <span className="max-w-[5.5rem] text-center text-xs font-medium leading-tight text-texto-suave">{rotulo}</span>
          ) : semCurriculo ? (
            <FileUp size={icone} className="text-texto-apagado" />
          ) : (
            <CircleDashed size={icone} className="text-texto-apagado" />
          )}
        </div>
      </div>

      {comRotulo && tamanho !== 'g' && (
        <span
          aria-hidden="true"
          className={`text-center text-[11px] font-medium leading-tight ${confirmada && faixa ? COR_DA_FAIXA[faixa] : 'text-texto-apagado'}`}
        >
          {rotulo}
        </span>
      )}
    </div>
  );
}
