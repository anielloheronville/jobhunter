// Análise de Gaps: o que mais pedem as vagas guardadas com título parecido com os cargos
// pretendidos, comparado com o que o currículo tem. Mostra os gaps prioritários (com acesso a
// cursos) e os pontos fortes.

import { ChartColumn, Check, CircleAlert, FileUp, Info, Plus, RefreshCw, Target } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { AnaliseDeGaps, ItemDeGap } from '../../core/dominio.ts';
import { AnelDeMatch, COR_DA_FAIXA, faixaDoMatch, percentualInteiro, ROTULO_DA_FAIXA } from '../componentes/AnelDeMatch.tsx';
import { Botao, LinkBotao } from '../componentes/Botao.tsx';
import { AvisoDeErro, Cartao, Esqueleto, EstadoVazio, Secao } from '../componentes/Estados.tsx';
import { Etiqueta } from '../componentes/Etiquetas.tsx';
import { LinksDeCursos, MenuDeCursos } from '../componentes/MenuDeCursos.tsx';
import { Tela } from '../componentes/Tela.tsx';
import { useAdicionarCompetencia } from '../nucleo/acoesDeVaga.ts';
import { useDadosDoApp } from '../nucleo/dadosDoApp.tsx';
import { useTelaPronta } from '../nucleo/prontidao.tsx';
import { enderecoDe } from '../nucleo/rotas.ts';
import { useConsulta } from '../nucleo/useConsulta.ts';
import { listar, nomeDaArea, numero, plural } from '../textos.ts';

const GAPS_EM_DESTAQUE = 6;
const PONTOS_FORTES_EM_DESTAQUE = 12;
const COMPETENCIAS_VISIVEIS = 10;

/** "Analista de Dados e Cientista de Dados"; com muitos cargos, cita os dois primeiros e conta o resto. */
function resumirCargos(cargos: readonly string[]): string {
  if (cargos.length <= 3) return listar([...cargos]);
  return `${cargos.slice(0, 2).join(', ')} e outros ${cargos.length - 2} cargos`;
}

function frequencia(item: ItemDeGap, total: number): string {
  return `Pedida em ${item.vagas} de ${plural(total, 'vaga', 'vagas')}`;
}

// ---------------------------------------------------------------------------
// Números gerais
// ---------------------------------------------------------------------------

function CartaoDeVagasAnalisadas({ analise, cargos }: { analise: AnaliseDeGaps; cargos: readonly string[] }) {
  return (
    <Cartao className="p-4">
      <p className="text-sm font-medium text-texto-suave">Vagas analisadas</p>
      <p className="mt-2 font-titulo text-3xl leading-none font-semibold text-texto tabular-nums">
        {numero(analise.vagasAnalisadas)}
      </p>
      <p className="mt-2 text-xs text-texto-apagado">
        {cargos.length > 0
          ? `Vagas guardadas no app com título parecido com ${resumirCargos(cargos)}.`
          : 'Vagas guardadas no app com descrição suficiente para comparar.'}
      </p>
    </Cartao>
  );
}

/** Sem currículo a tela mostra só o que as vagas analisadas pedem; este cartão convida a completar a comparação. */
function IndicadoresSemCurriculo({ analise, cargos }: { analise: AnaliseDeGaps; cargos: readonly string[] }) {
  return (
    <div className="grid gap-3 @2xl:grid-cols-3">
      <CartaoDeVagasAnalisadas analise={analise} cargos={cargos} />
      <Cartao className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 @2xl:col-span-2">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-destaque-suave text-destaque">
          <FileUp size={20} aria-hidden="true" />
        </span>
        <div className="min-w-48 flex-1">
          <p className="text-sm font-semibold text-texto">Carregue seu currículo para ver seus gaps</p>
          <p className="mt-0.5 text-xs text-texto-suave">
            Por enquanto esta tela mostra só o que as vagas analisadas pedem. Com o currículo, o JobHunter marca o que
            você já tem, o que falta e por onde vale a pena começar a estudar.
          </p>
        </div>
        <LinkBotao href={enderecoDe('curriculo')} variante="primario" icone={FileUp}>
          Carregar currículo
        </LinkBotao>
      </Cartao>
    </div>
  );
}

function Indicadores({ analise, cargos }: { analise: AnaliseDeGaps; cargos: readonly string[] }) {
  const cobertura = analise.cobertura === null ? null : percentualInteiro(analise.cobertura);
  const faixaMedia = analise.matchMedio === null ? null : faixaDoMatch(percentualInteiro(analise.matchMedio));

  return (
    <div className="grid gap-3 @2xl:grid-cols-3">
      <CartaoDeVagasAnalisadas analise={analise} cargos={cargos} />

      <Cartao className="p-4">
        <p className="text-sm font-medium text-texto-suave">Cobertura do currículo</p>
        {cobertura === null ? (
          <p className="mt-2 text-base font-semibold text-texto">Dados insuficientes</p>
        ) : (
          <>
            <p className="mt-2 font-titulo text-3xl leading-none font-semibold text-texto tabular-nums">
              {cobertura}
              <span className="ml-0.5 text-lg font-medium text-texto-apagado">%</span>
            </p>
            <div aria-hidden="true" className="mt-3 h-1.5 overflow-hidden rounded-full bg-realce-forte">
              <div className="h-full rounded-full bg-destaque" style={{ width: `${cobertura}%` }} />
            </div>
          </>
        )}
        <p className="mt-2 text-xs text-texto-apagado">
          {cobertura === null
            ? 'Ainda não há vagas suficientes para calcular.'
            : 'Do que essas vagas pedem, é o quanto já está no seu currículo.'}
        </p>
      </Cartao>

      <Cartao className="flex items-center gap-3 p-4">
        <AnelDeMatch score={analise.matchMedio} tamanho="m" comRotulo={false} />
        <div className="min-w-0">
          <p className="text-sm font-medium text-texto-suave">Match médio</p>
          <p className={`mt-0.5 text-base font-semibold ${faixaMedia ? COR_DA_FAIXA[faixaMedia] : 'text-texto'}`}>
            {faixaMedia ? ROTULO_DA_FAIXA[faixaMedia] : 'Dados insuficientes'}
          </p>
          <p className="mt-0.5 text-xs text-texto-apagado">Média das vagas analisadas.</p>
        </div>
      </Cartao>
    </div>
  );
}

// ---------------------------------------------------------------------------
// O que as vagas analisadas mais pedem
// ---------------------------------------------------------------------------

function LinhaDeDemanda({ item, total, semCurriculo }: { item: ItemDeGap; total: number; semCurriculo: boolean }) {
  const percentual = percentualInteiro(item.percentual);
  const area = nomeDaArea(item.area);
  // Sem currículo não há o que comparar: a linha mostra só a demanda, sem "tem" ou "falta".
  const falta = !semCurriculo && !item.noCurriculo;
  return (
    <li className="py-2.5">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-texto" title={item.rotulo}>
          {item.rotulo}
        </span>
        {!semCurriculo &&
          (item.noCurriculo ? (
            <Etiqueta tom="sucesso" icone={Check}>
              No seu currículo
            </Etiqueta>
          ) : (
            <Etiqueta tom="atencao" icone={CircleAlert}>
              Falta
            </Etiqueta>
          ))}
        <span className="w-10 shrink-0 text-right text-sm font-semibold text-texto tabular-nums">{percentual}%</span>
      </div>
      <div aria-hidden="true" className="mt-1.5 h-2 overflow-hidden rounded-full bg-realce-forte">
        <div
          className={`h-full rounded-full ${falta ? 'bg-atencao' : 'bg-destaque'}`}
          style={{ width: `${Math.max(percentual, 2)}%` }}
        />
      </div>
      <div className="mt-1 flex min-h-8 items-center gap-2">
        <p className="min-w-0 flex-1 text-xs text-texto-apagado">
          {frequencia(item, total)}
          {area && ` · ${area}`}
        </p>
        {/* Toda competência que a pessoa pode querer estudar tem o atalho de cursos. */}
        {(falta || semCurriculo) && <MenuDeCursos competencia={item.rotulo} rotulo="Cursos" />}
      </div>
    </li>
  );
}

function Demanda({ competencias, total, semCurriculo }: { competencias: ItemDeGap[]; total: number; semCurriculo: boolean }) {
  const [todas, setTodas] = useState(false);
  const visiveis = todas ? competencias : competencias.slice(0, COMPETENCIAS_VISIVEIS);

  return (
    <Secao
      titulo="O que essas vagas mais pedem"
      apoio="As competências que mais aparecem nas vagas analisadas e o percentual de vagas que pede cada uma."
    >
      <Cartao className="px-5 py-2">
        <ul className="grid gap-x-10 @3xl:grid-cols-2">
          {visiveis.map((item) => (
            <LinhaDeDemanda key={item.rotulo} item={item} total={total} semCurriculo={semCurriculo} />
          ))}
        </ul>
        {competencias.length > COMPETENCIAS_VISIVEIS && (
          <div className="border-t border-borda py-2.5">
            <Botao tamanho="p" variante="fantasma" aria-expanded={todas} onClick={() => setTodas((valor) => !valor)}>
              {todas ? 'Mostrar só as principais' : `Mostrar todas as ${competencias.length} competências`}
            </Botao>
          </div>
        )}
      </Cartao>
    </Secao>
  );
}

// ---------------------------------------------------------------------------
// Gaps prioritários e pontos fortes
// ---------------------------------------------------------------------------

function AvisoSobreCursos() {
  return (
    <p className="flex items-start gap-2 rounded-lg bg-realce px-3.5 py-2.5 text-xs text-texto-suave">
      <Info size={14} className="mt-px shrink-0 text-texto-apagado" aria-hidden="true" />
      <span>
        As sugestões de cursos abrem uma busca no seu navegador (Google, YouTube, Coursera ou Udemy). O JobHunter não tem
        vínculo com esses sites e não envia nada do seu currículo.
      </span>
    </p>
  );
}

function CartaoDeGap({ item, total, aoAdicionar }: { item: ItemDeGap; total: number; aoAdicionar: () => void }) {
  const adicionar = useAdicionarCompetencia();
  const [enviando, setEnviando] = useState(false);
  const percentual = percentualInteiro(item.percentual);

  async function marcarComoMinha() {
    setEnviando(true);
    const adicionou = await adicionar(item.rotulo);
    setEnviando(false);
    if (adicionou) aoAdicionar();
  }

  return (
    <li className="flex flex-col rounded-xl border border-borda bg-superficie p-4">
      <div className="flex items-start gap-3">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-atencao-suave text-atencao">
          <CircleAlert size={18} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold text-texto" title={item.rotulo}>
            {item.rotulo}
          </h3>
          <p className="mt-0.5 text-xs text-texto-suave">{frequencia(item, total)}</p>
        </div>
        <span className="shrink-0 font-titulo text-xl leading-none font-semibold text-texto tabular-nums">{percentual}%</span>
      </div>

      <p className="mt-4 mb-1.5 text-xs font-medium text-texto-suave">Buscar cursos em:</p>
      <LinksDeCursos competencia={item.rotulo} />

      <div className="mt-3 border-t border-borda pt-2.5">
        <Botao
          tamanho="p"
          variante="fantasma"
          icone={Plus}
          carregando={enviando}
          onClick={() => void marcarComoMinha()}
          aria-label={`Já tenho ${item.rotulo}: adicionar ao meu currículo`}
        >
          Já tenho essa competência
        </Botao>
      </div>
    </li>
  );
}

function GapsPrioritarios({ gaps, total, aoAdicionar }: { gaps: ItemDeGap[]; total: number; aoAdicionar: () => void }) {
  const emDestaque = gaps.slice(0, GAPS_EM_DESTAQUE);

  return (
    <Secao
      titulo="Seus gaps prioritários"
      apoio="As competências mais pedidas que ainda não estão no seu currículo. Comece por elas."
    >
      {emDestaque.length === 0 ? (
        <Cartao className="flex items-center gap-3 p-4">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-sucesso-suave text-sucesso">
            <Check size={18} aria-hidden="true" />
          </span>
          <p className="text-sm text-texto-suave">
            <span className="font-semibold text-texto">Nenhum gap encontrado.</span> Seu currículo cobre todas as competências
            que identificamos nessas vagas.
          </p>
        </Cartao>
      ) : (
        <>
          <ul className="grid gap-3 @2xl:grid-cols-2 @5xl:grid-cols-3">
            {emDestaque.map((item) => (
              <CartaoDeGap key={item.rotulo} item={item} total={total} aoAdicionar={aoAdicionar} />
            ))}
          </ul>
          <div className="mt-3">
            <AvisoSobreCursos />
          </div>
        </>
      )}
    </Secao>
  );
}

function PontosFortes({ fortes }: { fortes: ItemDeGap[] }) {
  const emDestaque = fortes.slice(0, PONTOS_FORTES_EM_DESTAQUE);

  return (
    <Secao
      titulo="Seus pontos fortes"
      apoio="As competências mais pedidas que o seu currículo já cobre. Vale destacá-las nas candidaturas."
    >
      <Cartao className="p-4">
        {emDestaque.length === 0 ? (
          <p className="text-sm text-texto-suave">
            Ainda não encontramos, nessas vagas, competências que estejam no seu currículo. Se você tem alguma das listadas
            acima, use "Já tenho essa competência".
          </p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {emDestaque.map((item) => (
              <li key={item.rotulo} className="max-w-full">
                <Etiqueta tom="sucesso" icone={Check}>
                  {item.rotulo}
                  <span className="ml-1.5 font-semibold tabular-nums">{percentualInteiro(item.percentual)}%</span>
                </Etiqueta>
              </li>
            ))}
          </ul>
        )}
      </Cartao>
    </Secao>
  );
}

// ---------------------------------------------------------------------------
// Tela
// ---------------------------------------------------------------------------

function Carregando() {
  return (
    <div role="status" className="space-y-6">
      <span className="sr-only">Carregando a análise…</span>
      <div className="grid gap-3 @2xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, indice) => (
          <Esqueleto key={indice} className="h-28" />
        ))}
      </div>
      <Esqueleto className="h-72" />
    </div>
  );
}

export function Gaps() {
  const { busca, iniciarBusca, iniciandoBusca } = useDadosDoApp();
  const analise = useConsulta(() => window.jobhunter.analiseDeGaps(), ['vagas', 'curriculo', 'perfil']);
  const perfil = useConsulta(() => window.jobhunter.obterPerfil(), ['perfil']);
  const curriculo = useConsulta(() => window.jobhunter.obterCurriculo(), ['curriculo']);

  const carregando = analise.carregando || perfil.carregando || curriculo.carregando;
  useTelaPronta(!carregando);

  const dados = analise.dados;
  const cargos = perfil.dados?.cargos ?? [];
  const buscando = busca.dados?.emAndamento ?? false;
  const semCurriculo = curriculo.dados === null;

  const ordenadas = useMemo(
    () =>
      [...(dados?.competencias ?? [])].sort(
        (a, b) => b.percentual - a.percentual || a.rotulo.localeCompare(b.rotulo, 'pt-BR'),
      ),
    [dados],
  );
  const gaps = useMemo(() => ordenadas.filter((item) => !item.noCurriculo), [ordenadas]);
  const fortes = useMemo(() => ordenadas.filter((item) => item.noCurriculo), [ordenadas]);

  function recarregarTudo() {
    analise.recarregar();
    curriculo.recarregar();
  }

  let conteudo: ReactNode;
  if (carregando) {
    conteudo = <Carregando />;
  } else if (!dados) {
    conteudo = <AvisoDeErro mensagem={analise.erro ?? 'Não foi possível carregar a análise.'} aoTentarDeNovo={analise.recarregar} />;
  } else if (dados.vagasAnalisadas === 0 && perfil.dados && cargos.length === 0) {
    conteudo = (
      <EstadoVazio
        icone={Target}
        titulo="Diga quais cargos você procura"
        acoes={
          <LinkBotao href={enderecoDe('perfil')} variante="primario">
            Definir cargos
          </LinkBotao>
        }
      >
        A análise usa as vagas guardadas no app com título parecido com os cargos que você procura. Informe pelo menos um
        cargo para começar.
      </EstadoVazio>
    );
  } else if (dados.vagasAnalisadas === 0 && semCurriculo && !buscando) {
    conteudo = (
      <EstadoVazio
        icone={FileUp}
        titulo="Carregue seu currículo para ver seus gaps"
        acoes={
          <>
            <LinkBotao href={enderecoDe('curriculo')} variante="primario" icone={FileUp}>
              Carregar currículo
            </LinkBotao>
            <Botao icone={RefreshCw} carregando={iniciandoBusca} onClick={iniciarBusca}>
              Buscar agora
            </Botao>
          </>
        }
      >
        Com o currículo, o JobHunter compara o que você tem com o que as vagas pedem e mostra por onde vale a pena começar a
        estudar. Sem ele, depois da primeira busca esta tela mostra o que mais pedem as vagas com título parecido com os
        seus cargos.
      </EstadoVazio>
    );
  } else if (dados.vagasAnalisadas === 0) {
    conteudo = (
      <EstadoVazio
        icone={ChartColumn}
        titulo={buscando ? 'Analisando as primeiras vagas…' : 'Ainda não há vagas analisadas'}
        acoes={
          buscando ? undefined : (
            <Botao variante="primario" icone={RefreshCw} carregando={iniciandoBusca} onClick={iniciarBusca}>
              Buscar agora
            </Botao>
          )
        }
      >
        {buscando
          ? 'A análise aparece aqui assim que a busca terminar.'
          : 'A análise usa as vagas guardadas no app com título parecido com os cargos de Vagas em Vista. Faça uma busca e volte aqui para ver o resultado.'}
      </EstadoVazio>
    );
  } else {
    conteudo = (
      <div className="space-y-8">
        {semCurriculo ? <IndicadoresSemCurriculo analise={dados} cargos={cargos} /> : <Indicadores analise={dados} cargos={cargos} />}
        {ordenadas.length === 0 ? (
          <Cartao className="p-5">
            <p className="text-sm text-texto-suave">
              As vagas analisadas ainda não trazem competências que o app reconhece. Novas buscas devem preencher esta
              análise.
            </p>
          </Cartao>
        ) : (
          <>
            <Demanda competencias={ordenadas} total={dados.vagasAnalisadas} semCurriculo={semCurriculo} />
            {!semCurriculo && (
              <>
                <GapsPrioritarios gaps={gaps} total={dados.vagasAnalisadas} aoAdicionar={recarregarTudo} />
                <PontosFortes fortes={fortes} />
              </>
            )}
            {semCurriculo && <AvisoSobreCursos />}
          </>
        )}
      </div>
    );
  }

  // Sem currículo não há comparação: a tela mostra só o que as vagas pedem.
  const soADemanda = semCurriculo && !carregando;

  return (
    <Tela
      titulo="Análise de Gaps"
      apoio={`${soADemanda ? 'O que mais pedem' : 'O que pedem'} as vagas guardadas no app${
        cargos.length > 0 ? ' com título parecido com os cargos de Vagas em Vista' : ''
      }${soADemanda ? '.' : ', comparado com o seu currículo.'}`}
    >
      {conteudo}
    </Tela>
  );
}
