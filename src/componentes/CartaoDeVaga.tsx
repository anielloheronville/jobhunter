// Cartão de vaga usado no Início (recomendadas) e na Central de Alertas.
// O título leva ao detalhe da vaga; as ações ficam em botões próprios.

import type { ReactNode } from 'react';
import type { VagaListada } from '../../core/dominio.ts';
import { enderecoDe } from '../nucleo/rotas.ts';
import { linhaDeApoioDaVaga, NOME_DA_MODALIDADE, plataformasDaVaga } from '../textos.ts';
import { AnelDeMatch, percentualInteiro } from './AnelDeMatch.tsx';
import { Etiqueta, EtiquetaDeCompetencia, EtiquetaDePlataforma, EtiquetaDeStatus } from './Etiquetas.tsx';

const MAXIMO_DE_COMPETENCIAS = 4;

interface Propriedades {
  vaga: VagaListada;
  /**
   * Percentual registrado quando o alerta foi gerado (só a Central de Alertas informa). O anel
   * mostra sempre o match atual da vaga; este valor aparece em uma linha à parte, e apenas
   * quando é diferente do atual (o currículo ou o perfil mudaram depois do alerta).
   */
  notaDoAlerta?: number;
  /** Destaca o cartão como ainda não lido. */
  naoLido?: boolean;
  /** Texto curto no canto, por exemplo "há 2 h". */
  momento?: string;
  /** Chamado quando a pessoa segue para o detalhe da vaga. */
  aoAbrirDetalhe?: () => void;
  /** Botões de ação exibidos no rodapé do cartão. */
  acoes?: ReactNode;
}

export function CartaoDeVaga({ vaga, notaDoAlerta, naoLido = false, momento, aoAbrirDetalhe, acoes }: Propriedades) {
  const nota = vaga.match?.score ?? null;
  const notaAntiga = notaDoAlerta === undefined ? null : percentualInteiro(notaDoAlerta);
  const mudouDesdeOAlerta = notaAntiga !== null && (nota === null || percentualInteiro(nota) !== notaAntiga);
  const atendidas = vaga.match?.competenciasAtendidas ?? [];
  const visiveis = atendidas.slice(0, MAXIMO_DE_COMPETENCIAS);
  const restantes = atendidas.length - visiveis.length;

  return (
    <li
      className={`relative rounded-xl border bg-superficie p-4 transition-colors duration-150 ${
        naoLido ? 'border-destaque-borda hover:border-destaque' : 'border-borda hover:border-borda-forte'
      }`}
    >
      {naoLido && <span aria-hidden="true" className="absolute inset-y-4 left-0 w-1 rounded-r-full bg-destaque" />}

      <div className="flex gap-3">
        <AnelDeMatch score={nota} semCurriculo={vaga.match === null} preliminar={vaga.match?.parcial ?? false} />

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <h3 className={`min-w-0 text-sm text-texto ${naoLido ? 'font-bold' : 'font-semibold'}`}>
              {/* O `after` estende a área clicável do título para o cartão inteiro. */}
              <a
                href={enderecoDe('vagas', vaga.id)}
                onClick={aoAbrirDetalhe}
                className="rounded-sm after:absolute after:inset-0 after:rounded-xl hover:text-destaque"
              >
                {naoLido && <span className="sr-only">Não lido: </span>}
                {vaga.titulo}
              </a>
            </h3>
            {momento && <span className="shrink-0 text-xs whitespace-nowrap text-texto-apagado">{momento}</span>}
          </div>

          <p className="mt-0.5 truncate text-sm text-texto-suave">{linhaDeApoioDaVaga(vaga)}</p>
          {mudouDesdeOAlerta && (
            <p className="mt-0.5 text-xs text-texto-apagado">Match de {notaAntiga}% quando o alerta chegou</p>
          )}

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {vaga.status !== 'nova' && vaga.status !== 'visualizada' && <EtiquetaDeStatus status={vaga.status} />}
            {visiveis.map((competencia) => (
              <EtiquetaDeCompetencia key={competencia} rotulo={competencia} situacao="atendida" />
            ))}
            {restantes > 0 && <Etiqueta tom="neutro">+{restantes}</Etiqueta>}
            {vaga.modalidade && <Etiqueta tom="contorno">{NOME_DA_MODALIDADE[vaga.modalidade]}</Etiqueta>}
            {plataformasDaVaga(vaga).map((plataforma) => (
              <EtiquetaDePlataforma key={plataforma} plataforma={plataforma} />
            ))}
          </div>

          {/* `relative z-10` mantém os botões acima da área clicável do título. */}
          {acoes && <div className="relative z-10 mt-3 flex flex-wrap items-center gap-2">{acoes}</div>}
        </div>
      </div>
    </li>
  );
}
