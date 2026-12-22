// Explicação do match de uma vaga: a nota com as três partes do cálculo e a análise de
// gaps (o que a pessoa já tem e o que falta), com acesso a cursos para cada gap.

import { Check, CircleAlert, CircleCheck, FileUp, Info, Plus, X } from 'lucide-react';
import { useState } from 'react';
import type { AnaliseMatch } from '../../core/dominio.ts';
import { useAdicionarCompetencia } from '../nucleo/acoesDeVaga.ts';
import { enderecoDe } from '../nucleo/rotas.ts';
import { listar } from '../textos.ts';
import { AnelDeMatch, COR_DA_FAIXA, faixaDoMatch, percentualInteiro, ROTULO_DA_FAIXA } from './AnelDeMatch.tsx';
import type { FaixaDeMatch } from './AnelDeMatch.tsx';
import { Botao, LinkBotao } from './Botao.tsx';
import { Cartao } from './Estados.tsx';
import { Etiqueta, EtiquetaDeCompetencia } from './Etiquetas.tsx';
import { MenuDeCursos } from './MenuDeCursos.tsx';

const FRASE_DA_FAIXA: Record<FaixaDeMatch, string> = {
  alto: 'Seu currículo combina bem com esta vaga. Vale a pena se candidatar.',
  medio: 'Você atende boa parte do que a vaga pede. Veja abaixo o que falta.',
  baixo: 'Seu currículo cobre pouco do que esta vaga pede. Veja abaixo o que falta para chegar lá.',
};

/**
 * Frase do resumo. Com palavra obrigatória ausente, a vaga de nota alta não é apresentada
 * como boa candidata: a ausência é explicada logo abaixo, em `AvisoDeObrigatorias`.
 */
function fraseDoResumo(faixa: FaixaDeMatch, faltamObrigatorias: boolean): string {
  if (faixa === 'alto' && faltamObrigatorias) {
    return 'Seu currículo combina bem com esta vaga, mas falta nela algo que você marcou como obrigatório.';
  }
  return FRASE_DA_FAIXA[faixa];
}

/** Diz quais palavras obrigatórias do perfil não aparecem na vaga e o que isso muda. */
function AvisoDeObrigatorias({ faltantes, preliminar }: { faltantes: string[]; preliminar: boolean }) {
  const palavras = listar(faltantes.map((palavra) => `"${palavra}"`));
  // Na análise preliminar só o título e o resumo foram lidos: a palavra ainda pode aparecer na descrição.
  const onde = preliminar ? 'no trecho já lido desta vaga' : 'nesta vaga';
  return (
    <p className="mt-2 flex items-start gap-1.5 text-sm text-texto">
      <CircleAlert size={15} className="mt-0.5 shrink-0 text-atencao" aria-hidden="true" />
      <span>
        {faltantes.length === 1
          ? `Não aparece ${onde} a palavra obrigatória ${palavras}.`
          : `Não aparecem ${onde} as palavras obrigatórias ${palavras}.`}{' '}
        Vagas sem todas as palavras obrigatórias não geram alerta.
      </span>
    </p>
  );
}

interface ParteDoCalculo {
  chave: keyof AnaliseMatch['componentes'];
  nome: string;
  explicacao: string;
  /** Texto exibido quando a parte não entra no cálculo. */
  semValor: string;
}

const PARTES: ParteDoCalculo[] = [
  {
    chave: 'competencias',
    nome: 'Competências',
    explicacao: 'Quanto do que a vaga pede está no seu currículo. É a parte que mais pesa.',
    semValor: 'A vaga traz poucas competências que o app reconhece.',
  },
  {
    chave: 'cargo',
    nome: 'Cargo',
    explicacao: 'Semelhança entre o título da vaga e os cargos que você procura.',
    semValor: 'Você ainda não informou os cargos que procura.',
  },
  {
    chave: 'obrigatorias',
    nome: 'Palavras obrigatórias',
    explicacao:
      'Quantas das palavras obrigatórias do seu perfil aparecem no texto da vaga. É a parte que menos pesa na nota, mas sem todas elas a vaga não gera alerta.',
    semValor: 'Você não definiu palavras obrigatórias.',
  },
];

function LinhaDaParte({ parte, valor }: { parte: ParteDoCalculo; valor: number | null }) {
  const percentual = valor === null ? null : percentualInteiro(valor);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <dt className="text-sm font-medium text-texto">{parte.nome}</dt>
        <dd className="text-sm font-semibold text-texto tabular-nums">
          {percentual === null ? <span className="font-normal text-texto-apagado">Não se aplica</span> : `${percentual}%`}
        </dd>
      </div>
      <div aria-hidden="true" className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-realce-forte">
        {percentual !== null && (
          <div className="h-full rounded-full bg-destaque transition-[width] duration-500" style={{ width: `${percentual}%` }} />
        )}
      </div>
      <p className="mt-1 text-xs text-texto-apagado">{percentual === null ? parte.semValor : parte.explicacao}</p>
    </div>
  );
}

/** Cartão com o anel de match e as três partes do cálculo. */
export function ResumoDoMatch({ match }: { match: AnaliseMatch | null }) {
  if (match === null) {
    return (
      <Cartao className="flex flex-col items-start gap-4 p-5 @md:flex-row @md:items-center">
        <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-destaque-suave text-destaque">
          <FileUp size={24} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-texto">Carregue seu currículo para ver o match</h3>
          <p className="mt-0.5 text-sm text-texto-suave">
            Com o currículo, o JobHunter calcula a compatibilidade desta vaga com você e mostra o que você já tem e o
            que falta.
          </p>
        </div>
        <LinkBotao href={enderecoDe('curriculo')} variante="primario" icone={FileUp}>
          Carregar currículo
        </LinkBotao>
      </Cartao>
    );
  }

  const faixa = match.score === null ? null : faixaDoMatch(percentualInteiro(match.score));
  const faltamObrigatorias = match.obrigatoriasFaltantes.length > 0;

  return (
    <Cartao className="p-5">
      <div className="flex flex-col gap-5 @md:flex-row @md:items-start">
        <div className="flex shrink-0 justify-center @md:pt-1">
          <AnelDeMatch score={match.score} tamanho="g" comRotulo={false} />
        </div>

        <div className="min-w-0 flex-1">
          <h3 className={`text-base font-semibold ${faixa ? COR_DA_FAIXA[faixa] : 'text-texto'}`}>
            {faixa ? ROTULO_DA_FAIXA[faixa] : 'Dados insuficientes'}
          </h3>
          <p className="mt-0.5 text-sm text-texto-suave">
            {faixa
              ? fraseDoResumo(faixa, faltamObrigatorias)
              : 'A descrição desta vaga traz poucas competências que o app reconhece. Em vez de mostrar uma nota que poderia enganar você, preferimos não calcular.'}
          </p>

          {faltamObrigatorias && <AvisoDeObrigatorias faltantes={match.obrigatoriasFaltantes} preliminar={match.parcial} />}

          {match.parcial && (
            <p className="mt-2 flex items-start gap-1.5 text-xs text-texto-apagado">
              <Info size={14} className="mt-px shrink-0" aria-hidden="true" />
              <span>
                <span className="font-semibold text-texto-suave">Análise preliminar.</span> Feita só com o resumo da vaga;
                a nota pode mudar quando a descrição completa for lida.
              </span>
            </p>
          )}

          <h4 className="mt-5 text-xs font-semibold tracking-wider text-texto-apagado uppercase">Como chegamos a essa nota</h4>
          <dl className="mt-3 space-y-4">
            {PARTES.map((parte) => (
              <LinhaDaParte key={parte.chave} parte={parte} valor={match.componentes[parte.chave]} />
            ))}
          </dl>
        </div>
      </div>
    </Cartao>
  );
}

function Contagem({ valor }: { valor: number }) {
  return (
    <span className="rounded-full bg-realce px-1.5 text-xs leading-5 font-semibold text-texto-suave tabular-nums">{valor}</span>
  );
}

/** Linha de uma competência que falta, com os atalhos "Já tenho" e "Cursos". */
function LinhaDeGap({ competencia }: { competencia: string }) {
  const adicionar = useAdicionarCompetencia();
  const [enviando, setEnviando] = useState(false);

  async function marcarComoMinha() {
    setEnviando(true);
    await adicionar(competencia);
    setEnviando(false);
  }

  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-2">
      <span className="flex min-w-0 flex-1 basis-36 items-center gap-2">
        <CircleAlert size={15} className="shrink-0 text-atencao" aria-hidden="true" />
        <span className="truncate text-sm font-medium text-texto" title={competencia}>
          <span className="sr-only">Falta: </span>
          {competencia}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        <Botao
          variante="fantasma"
          tamanho="p"
          icone={Plus}
          carregando={enviando}
          onClick={() => void marcarComoMinha()}
          aria-label={`Já tenho ${competencia}: adicionar ao meu currículo`}
          title="Adicionar às competências do seu currículo"
        >
          Já tenho
        </Botao>
        <MenuDeCursos competencia={competencia} rotulo="Cursos" />
      </span>
    </li>
  );
}

/** Análise de gaps de uma vaga: competências atendidas x faltantes e palavras obrigatórias. */
export function GapsDaVaga({ match }: { match: AnaliseMatch }) {
  const { competenciasAtendidas, competenciasFaltantes, obrigatoriasAtendidas, obrigatoriasFaltantes } = match;
  const semCompetencias = competenciasAtendidas.length === 0 && competenciasFaltantes.length === 0;
  const temObrigatorias = obrigatoriasAtendidas.length + obrigatoriasFaltantes.length > 0;

  return (
    <Cartao className="p-5">
      <h3 className="text-[15px] font-semibold text-texto">Análise de gaps desta vaga</h3>
      <p className="mt-0.5 text-sm text-texto-suave">O que a vaga pede, comparado com o que está no seu currículo.</p>

      {semCompetencias ? (
        <p className="mt-4 rounded-lg bg-realce px-3.5 py-3 text-sm text-texto-suave">
          Não identificamos competências na descrição desta vaga, então não há o que comparar. Leia a descrição completa
          logo abaixo.
        </p>
      ) : (
        <div className="mt-4 grid gap-5 @2xl:grid-cols-2">
          <div>
            <h4 className="flex items-center gap-1.5 text-sm font-semibold text-texto">
              <CircleCheck size={16} className="text-sucesso" aria-hidden="true" />
              Você já tem
              <Contagem valor={competenciasAtendidas.length} />
            </h4>
            {competenciasAtendidas.length > 0 ? (
              <ul className="mt-2.5 flex flex-wrap gap-1.5">
                {competenciasAtendidas.map((competencia) => (
                  <li key={competencia} className="max-w-full">
                    <EtiquetaDeCompetencia rotulo={competencia} situacao="atendida" />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-texto-suave">
                Nenhuma competência do seu currículo apareceu nesta vaga. Se você tem alguma das que faltam, use "Já tenho".
              </p>
            )}
          </div>

          <div>
            <h4 className="flex items-center gap-1.5 text-sm font-semibold text-texto">
              <CircleAlert size={16} className="text-atencao" aria-hidden="true" />
              O que falta
              <Contagem valor={competenciasFaltantes.length} />
            </h4>
            {competenciasFaltantes.length > 0 ? (
              <>
                <ul className="mt-2.5 divide-y divide-borda rounded-lg border border-borda">
                  {competenciasFaltantes.map((competencia) => (
                    <LinhaDeGap key={competencia} competencia={competencia} />
                  ))}
                </ul>
                <p className="mt-2 text-xs text-texto-apagado">
                  "Cursos" abre uma busca no seu navegador. O app não envia nada do seu currículo.
                </p>
              </>
            ) : (
              <p className="mt-2 text-sm text-texto-suave">
                Nada! Seu currículo cobre{' '}
                {competenciasAtendidas.length === 1 ? 'a competência' : 'todas as competências'} que identificamos nesta
                vaga.
              </p>
            )}
          </div>
        </div>
      )}

      {temObrigatorias && (
        <div className="mt-5 border-t border-borda pt-4">
          <h4 className="text-sm font-semibold text-texto">Palavras obrigatórias do seu perfil</h4>
          <dl className="mt-2.5 space-y-2">
            {obrigatoriasAtendidas.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <dt className="mr-1 text-sm text-texto-suave">Aparecem na vaga:</dt>
                {obrigatoriasAtendidas.map((palavra) => (
                  <dd key={palavra} className="max-w-full">
                    <Etiqueta tom="sucesso" icone={Check}>
                      {palavra}
                    </Etiqueta>
                  </dd>
                ))}
              </div>
            )}
            {obrigatoriasFaltantes.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <dt className="mr-1 text-sm text-texto-suave">Não aparecem:</dt>
                {obrigatoriasFaltantes.map((palavra) => (
                  <dd key={palavra} className="max-w-full">
                    <Etiqueta tom="atencao" icone={X}>
                      {palavra}
                    </Etiqueta>
                  </dd>
                ))}
              </div>
            )}
          </dl>
          {obrigatoriasFaltantes.length > 0 && (
            <p className="mt-2.5 text-xs text-texto-apagado">
              Sem todas as palavras obrigatórias, uma vaga não gera alerta. Ela continua na lista, com match menor.
            </p>
          )}
        </div>
      )}
    </Cartao>
  );
}
