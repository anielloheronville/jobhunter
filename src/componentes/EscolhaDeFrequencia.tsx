// Escolha da frequência das buscas automáticas. Usada nas Configurações e no assistente de
// primeiro uso.

import { useId } from 'react';
import type { Frequencia } from '../../core/dominio.ts';
import { FREQUENCIAS } from '../textos.ts';
import { CLASSES_DO_CAMPO } from './Controles.tsx';

/** Só aceita horários completos, no formato HH:MM. */
export function horarioValido(texto: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(texto);
}

interface Propriedades {
  valor: Frequencia;
  aoMudar: (valor: Frequencia) => void;
  /** Horário da busca diária (HH:MM). */
  horaDiaria: string;
  aoMudarHora: (hora: string) => void;
  /** Opção marcada como recomendada, quando fizer sentido indicar uma. */
  recomendada?: Frequencia;
}

export function EscolhaDeFrequencia({ valor, aoMudar, horaDiaria, aoMudarHora, recomendada }: Propriedades) {
  const id = useId();

  return (
    <fieldset>
      <legend className="sr-only">Frequência das buscas automáticas</legend>
      <div className="divide-y divide-borda">
        {FREQUENCIAS.map((opcao) => (
          <label
            key={opcao.valor}
            className="flex cursor-pointer items-start gap-3 px-5 py-3.5 transition-colors select-none hover:bg-realce has-checked:bg-destaque-suave has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-destaque"
          >
            <input
              type="radio"
              name={`${id}-frequencia`}
              value={opcao.valor}
              checked={valor === opcao.valor}
              onChange={() => aoMudar(opcao.valor)}
              className="mt-0.5 size-4 shrink-0 accent-destaque outline-none"
            />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-texto">
                {opcao.titulo}
                {recomendada === opcao.valor && (
                  <span className="rounded-full bg-destaque px-2 text-[11px] leading-5 font-semibold text-sobre-destaque">
                    Recomendado
                  </span>
                )}
              </span>
              <span className="mt-0.5 block text-sm text-texto-suave">{opcao.descricao}</span>
            </span>
          </label>
        ))}
      </div>

      {valor === 'diaria' && (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-borda px-5 py-3.5">
          <label htmlFor={`${id}-hora`} className="text-sm font-medium text-texto">
            Horário da busca diária
          </label>
          <input
            id={`${id}-hora`}
            type="time"
            required
            value={horaDiaria}
            onChange={(evento) => aoMudarHora(evento.target.value)}
            className={`${CLASSES_DO_CAMPO} w-32 tabular-nums`}
          />
        </div>
      )}
    </fieldset>
  );
}
