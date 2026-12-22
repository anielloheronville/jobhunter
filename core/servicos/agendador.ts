// Regras de agendamento das buscas automáticas. São funções puras: recebem a
// configuração, a última busca e a hora atual, e devolvem quando deve ser a próxima.
// Quem chama verifica isso de tempos em tempos, o que também recupera buscas perdidas
// enquanto o computador estava desligado ou em suspensão.

import type { Configuracoes } from '../dominio.ts';

const HORAS_POR_FREQUENCIA: Partial<Record<Configuracoes['frequencia'], number>> = { '1h': 1, '3h': 3, '6h': 6 };
/** Intervalo mínimo entre duas buscas automáticas. */
const INTERVALO_MINIMO_MS = 60 * 60 * 1000;

/** O mesmo horário de relógio alguns dias depois (ou antes), mesmo em dia de mudança de fuso. */
function diaSeguinte(data: Date, dias: number): Date {
  const outra = new Date(data);
  outra.setDate(outra.getDate() + dias);
  return outra;
}

/** "08:30" -> { horas: 8, minutos: 30 }; `null` para texto fora do formato. */
export function interpretarHora(texto: string | null | undefined): { horas: number; minutos: number } | null {
  const partes = texto?.match(/^(\d{1,2}):(\d{2})$/);
  if (!partes) return null;
  const horas = Number(partes[1]);
  const minutos = Number(partes[2]);
  return horas <= 23 && minutos <= 59 ? { horas, minutos } : null;
}

/**
 * Quando deve acontecer a próxima busca automática. Uma data igual ou anterior a
 * `agora` significa "já"; `null` significa que não há busca automática.
 */
export function proximaBusca(
  config: Pick<Configuracoes, 'frequencia' | 'horaDiaria'>,
  fimDaUltima: Date | null,
  agora: Date,
): Date | null {
  if (config.frequencia === 'manual') return null;
  if (!fimDaUltima) return agora;

  if (config.frequencia === 'diaria') {
    const hora = interpretarHora(config.horaDiaria) ?? { horas: 8, minutos: 0 };
    const hoje = new Date(agora);
    hoje.setHours(hora.horas, hora.minutos, 0, 0);
    // O horário mais recente que já passou (o de hoje, ou o de ontem se ainda não chegou) e o seguinte.
    const ultimoHorario = agora >= hoje ? hoje : diaSeguinte(hoje, -1);
    const proximoHorario = diaSeguinte(ultimoHorario, 1);
    // Uma busca terminada até uma hora antes de um horário vale por ele: é o intervalo
    // mínimo entre buscas automáticas, que evita duas buscas seguidas ao abrir o app
    // pouco antes do horário ou ao mudar o horário logo depois de uma busca.
    if (fimDaUltima.getTime() < ultimoHorario.getTime() - INTERVALO_MINIMO_MS) return agora;
    if (proximoHorario.getTime() - fimDaUltima.getTime() < INTERVALO_MINIMO_MS) return diaSeguinte(proximoHorario, 1);
    return proximoHorario;
  }

  const horas = HORAS_POR_FREQUENCIA[config.frequencia] ?? 3;
  const proxima = new Date(fimDaUltima.getTime() + horas * 60 * 60 * 1000);
  return proxima <= agora ? agora : proxima;
}

/** Indica se `agora` cai no horário de silêncio, que pode atravessar a meia-noite. */
export function emHorarioDeSilencio(
  config: Pick<Configuracoes, 'silencioInicio' | 'silencioFim'>,
  agora: Date,
): boolean {
  const inicio = interpretarHora(config.silencioInicio);
  const fim = interpretarHora(config.silencioFim);
  if (!inicio || !fim) return false;
  const minutosAgora = agora.getHours() * 60 + agora.getMinutes();
  const minutosInicio = inicio.horas * 60 + inicio.minutos;
  const minutosFim = fim.horas * 60 + fim.minutos;
  if (minutosInicio === minutosFim) return false;
  return minutosInicio < minutosFim
    ? minutosAgora >= minutosInicio && minutosAgora < minutosFim
    : minutosAgora >= minutosInicio || minutosAgora < minutosFim;
}
