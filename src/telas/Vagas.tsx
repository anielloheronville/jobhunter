// Vagas: lista com busca, filtros e ordenação à esquerda; à direita, o detalhe da vaga escolhida
// ou o painel "Analisar uma vaga". Em janelas estreitas aparece uma coisa de cada vez (a lista ou
// o que estaria à direita).

import { ArrowRight, Briefcase, Check, ClipboardPaste, FileUp, MousePointerClick, RefreshCw, Search, SearchX, SlidersHorizontal, Target } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import type { Modalidade, Plataforma, VagaListada } from '../../core/dominio.ts';
import { AnelDeMatch } from '../componentes/AnelDeMatch.tsx';
import { Botao, LinkBotao } from '../componentes/Botao.tsx';
import { CLASSES_DO_CAMPO, Seletor } from '../componentes/Controles.tsx';
import { AvisoDeErro, Esqueleto, EstadoVazio } from '../componentes/Estados.tsx';
import { EtiquetaDeStatus } from '../componentes/Etiquetas.tsx';
import { Tela } from '../componentes/Tela.tsx';
import { useDadosDoApp } from '../nucleo/dadosDoApp.tsx';
import { useTelaPronta } from '../nucleo/prontidao.tsx';
import { enderecoDe } from '../nucleo/rotas.ts';
import { useAgora } from '../nucleo/useAgora.ts';
import { useConsulta } from '../nucleo/useConsulta.ts';
import {
  fontesDaVaga,
  linhaDeApoioDaVaga,
  LISTA_DE_FONTES_DE_VAGAS,
  LISTA_DE_MODALIDADES,
  NOME_DA_MODALIDADE,
  nomeDaFonteDaVaga,
  plural,
  tempoRelativo,
} from '../textos.ts';
import { AnalisarVaga } from './AnalisarVaga.tsx';
import { DetalheDaVaga } from './DetalheDaVaga.tsx';
import {
  aoPrepararFiltroDeVagas,
  contarFiltrosExtras,
  FILTRO_PADRAO,
  filtroEstaNoPadrao,
  filtroGuardado,
  guardarFiltro,
  paraFiltroDaApi,
} from './filtroDeVagas.ts';
import type { FiltroDaTela, FiltroDeStatus } from './filtroDeVagas.ts';
import { PARAMETRO_DE_ANALISAR } from './rascunhoDaVagaColada.ts';

/** Limite padrão do motor para uma lista; ao atingi-lo, avisamos que pode haver mais vagas. */
const LIMITE_DA_LISTA = 200;

const ESPERA_DA_BUSCA_POR_TEXTO_MS = 250;

const OPCOES_DE_STATUS: Array<{ valor: FiltroDeStatus; rotulo: string }> = [
  { valor: 'ativas', rotulo: 'Todas (menos ignoradas)' },
  { valor: 'sem-candidatura', rotulo: 'Sem candidatura enviada' },
  { valor: 'nova', rotulo: 'Novas' },
  { valor: 'visualizada', rotulo: 'Visualizadas' },
  { valor: 'salva', rotulo: 'Salvas' },
  { valor: 'candidatado', rotulo: 'Candidaturas enviadas' },
  { valor: 'ignorada', rotulo: 'Ignoradas' },
];

/** Devolve a lista com o item incluído ou retirado. */
function alternarItem<T>(lista: readonly T[], item: T): T[] {
  return lista.includes(item) ? lista.filter((atual) => atual !== item) : [...lista, item];
}

function OpcaoDeFiltro({ ativa, aoAlternar, children }: { ativa: boolean; aoAlternar: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={ativa}
      onClick={aoAlternar}
      className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors select-none ${
        ativa
          ? 'border-destaque bg-destaque-suave text-destaque'
          : 'border-borda-forte bg-superficie text-texto-suave hover:bg-realce'
      }`}
    >
      {ativa && <Check size={12} aria-hidden="true" />}
      {children}
    </button>
  );
}

function ItemDaLista({ vaga, selecionada, agora }: { vaga: VagaListada; selecionada: boolean; agora: number }) {
  const nova = vaga.status === 'nova';
  const detalhes = [
    vaga.modalidade ? NOME_DA_MODALIDADE[vaga.modalidade] : null,
    fontesDaVaga(vaga).map(nomeDaFonteDaVaga).join(' + '),
    tempoRelativo(vaga.vistaPrimeiroEm, agora),
  ].filter(Boolean);

  return (
    <li>
      <a
        href={enderecoDe('vagas', vaga.id)}
        data-vaga={vaga.id}
        aria-current={selecionada ? 'true' : undefined}
        className={`flex gap-1.5 rounded-lg py-2.5 pr-3 pl-1 transition-colors duration-150 ${
          selecionada ? 'bg-destaque-suave ring-1 ring-destaque-borda ring-inset' : 'hover:bg-realce'
        }`}
      >
        <AnelDeMatch
          score={vaga.match?.score ?? null}
          semCurriculo={vaga.match === null}
          preliminar={vaga.match?.parcial ?? false}
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            {nova && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-destaque" />}
            <span className={`truncate text-sm text-texto ${nova ? 'font-bold' : 'font-semibold'}`}>{vaga.titulo}</span>
          </span>
          <span className="mt-0.5 block truncate text-xs text-texto-suave">{linhaDeApoioDaVaga(vaga)}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-texto-apagado">
            {vaga.status !== 'visualizada' && <EtiquetaDeStatus status={vaga.status} />}
            <span className="truncate">{detalhes.join(' · ')}</span>
          </span>
        </span>
      </a>
    </li>
  );
}

export function Vagas({ parametro }: { parametro: string | null }) {
  const { resumo, busca, iniciarBusca, iniciandoBusca } = useDadosDoApp();
  const idSelecionado = parametro !== null && /^\d+$/.test(parametro) ? Number(parametro) : null;
  const analisando = parametro === PARAMETRO_DE_ANALISAR;
  /** O lado direito tem algo a mostrar; em janelas estreitas, ele toma o lugar da lista. */
  const painelAberto = idSelecionado !== null || analisando;

  const [filtro, setFiltro] = useState<FiltroDaTela>(filtroGuardado);
  const [textoDigitado, setTextoDigitado] = useState(filtro.texto);
  // O painel começa fechado mesmo com filtros em uso: o botão já mostra quantos são ("Mais filtros (1)").
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const idDoPainel = useId();
  const agora = useAgora(60_000);

  useEffect(() => {
    guardarFiltro(filtro);
  }, [filtro]);

  // Um atalho de outra parte do app (por exemplo, "Ver vagas" no aviso de fim de busca) pode
  // preparar um filtro com esta tela já aberta. Ele passa a valer na hora, inclusive na caixa de busca.
  useEffect(
    () =>
      aoPrepararFiltroDeVagas(() => {
        const preparado = filtroGuardado();
        setFiltro(preparado);
        setTextoDigitado(preparado.texto);
      }),
    [],
  );

  // O painel de filtros fica no topo da área que rola; ao abrir, a lista volta ao topo para ele aparecer.
  const areaDaLista = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (filtrosAbertos && areaDaLista.current) areaDaLista.current.scrollTop = 0;
  }, [filtrosAbertos]);

  // O texto só vira filtro quando a pessoa para de digitar por um instante.
  useEffect(() => {
    if (textoDigitado === filtro.texto) return undefined;
    const temporizador = window.setTimeout(
      () => setFiltro((atual) => ({ ...atual, texto: textoDigitado })),
      ESPERA_DA_BUSCA_POR_TEXTO_MS,
    );
    return () => window.clearTimeout(temporizador);
  }, [textoDigitado, filtro.texto]);

  const filtroDaApi = useMemo(() => paraFiltroDaApi(filtro), [filtro]);
  const lista = useConsulta(
    () => window.jobhunter.listarVagas(filtroDaApi),
    ['vagas', 'curriculo', 'perfil'],
    [JSON.stringify(filtroDaApi)],
  );
  useTelaPronta(!lista.carregando);

  const vagas = lista.dados;
  const extras = contarFiltrosExtras(filtro);
  const buscando = busca.dados?.emAndamento ?? false;

  function limparFiltros() {
    setTextoDigitado('');
    setFiltro({ ...FILTRO_PADRAO, ordenarPor: filtro.ordenarPor });
  }

  // Ao chegar com uma vaga já escolhida (vinda de um alerta, por exemplo), ela aparece na lista.
  const elementoDaLista = useRef<HTMLUListElement>(null);
  const listaCarregada = vagas !== undefined;
  useEffect(() => {
    if (idSelecionado === null || !listaCarregada) return;
    elementoDaLista.current
      ?.querySelector<HTMLElement>(`a[data-vaga="${idSelecionado}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [idSelecionado, listaCarregada]);

  // Cada vaga aberta (e o painel de analisar) começa a ser lida do topo.
  const painelDoDetalhe = useRef<HTMLElement>(null);
  useEffect(() => {
    if (painelDoDetalhe.current) painelDoDetalhe.current.scrollTop = 0;
  }, [idSelecionado, analisando]);

  function aoTeclarNaLista(evento: KeyboardEvent<HTMLUListElement>) {
    if (evento.key !== 'ArrowDown' && evento.key !== 'ArrowUp') return;
    const itens = Array.from(evento.currentTarget.querySelectorAll<HTMLElement>('a[data-vaga]'));
    const atual = itens.findIndex((item) => item === document.activeElement);
    if (atual === -1) return;
    evento.preventDefault();
    const proximo = Math.max(0, Math.min(itens.length - 1, atual + (evento.key === 'ArrowDown' ? 1 : -1)));
    itens[proximo]?.focus();
  }

  let conteudoDaLista: ReactNode;
  if (lista.carregando) {
    conteudoDaLista = (
      <div role="status" className="space-y-2 p-3">
        <span className="sr-only">Carregando as vagas…</span>
        {Array.from({ length: 6 }, (_, indice) => (
          <Esqueleto key={indice} className="h-[4.5rem] w-full" />
        ))}
      </div>
    );
  } else if (!vagas) {
    conteudoDaLista = (
      <div className="p-3">
        <AvisoDeErro mensagem={lista.erro ?? 'Não foi possível carregar as vagas.'} aoTentarDeNovo={lista.recarregar} />
      </div>
    );
  } else if (vagas.length === 0) {
    const semNenhumaVaga = filtroEstaNoPadrao(filtro) && (resumo.dados?.totalVagas ?? 0) === 0;
    conteudoDaLista = (
      <div className="p-3">
        {!semNenhumaVaga ? (
          <EstadoVazio
            compacto
            icone={SearchX}
            titulo="Nenhuma vaga com esses filtros"
            acoes={
              <Botao variante="primario" onClick={limparFiltros}>
                Limpar filtros
              </Botao>
            }
          >
            Tente outras palavras ou retire algum filtro.
          </EstadoVazio>
        ) : resumo.dados && !resumo.dados.temPerfil ? (
          <EstadoVazio
            compacto
            icone={Target}
            titulo="Diga quais cargos você procura"
            acoes={
              <LinkBotao href={enderecoDe('perfil')} variante="primario">
                Definir cargos
              </LinkBotao>
            }
          >
            Com os cargos definidos, o app busca as vagas e elas aparecem aqui.
          </EstadoVazio>
        ) : (
          <EstadoVazio
            compacto
            icone={Briefcase}
            titulo={buscando ? 'Procurando as primeiras vagas…' : 'Nenhuma vaga por aqui ainda'}
            acoes={
              buscando ? undefined : (
                <Botao variante="primario" icone={RefreshCw} carregando={iniciandoBusca} onClick={iniciarBusca}>
                  Buscar agora
                </Botao>
              )
            }
          >
            {buscando ? 'Elas aparecem aqui assim que a busca terminar.' : 'Faça uma busca para o app trazer as vagas dos cargos que você procura.'}
          </EstadoVazio>
        )}
      </div>
    );
  } else {
    conteudoDaLista = (
      <ul ref={elementoDaLista} onKeyDown={aoTeclarNaLista} className="space-y-0.5 p-2">
        {vagas.map((vaga) => (
          <ItemDaLista key={vaga.id} vaga={vaga} selecionada={vaga.id === idSelecionado} agora={agora} />
        ))}
      </ul>
    );
  }

  return (
    <Tela
      titulo="Vagas"
      apoio="Tudo o que o app encontrou e o que você colou, com o match de cada vaga."
      corpo="livre"
      acoes={
        <LinkBotao
          href={enderecoDe('vagas', PARAMETRO_DE_ANALISAR)}
          variante={analisando ? 'suave' : 'secundario'}
          icone={ClipboardPaste}
          aria-current={analisando ? 'page' : undefined}
        >
          Analisar uma vaga
        </LinkBotao>
      }
    >
      <div className="@container/vagas flex min-h-0 min-w-0 flex-1">
        {/* Lista: some em janelas estreitas quando o painel da direita está em uso. */}
        <section
          aria-label="Lista de vagas"
          className={`min-h-0 w-full flex-col border-borda @3xl/vagas:flex @3xl/vagas:w-[23.5rem] @3xl/vagas:shrink-0 @3xl/vagas:border-r ${
            painelAberto ? 'hidden' : 'flex'
          }`}
        >
          <div className="shrink-0 space-y-2.5 border-b border-borda px-4 py-3">
            <div className="relative">
              <Search
                size={15}
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-texto-apagado"
              />
              <input
                type="search"
                name="busca-de-vagas"
                aria-label="Buscar por cargo ou empresa"
                placeholder="Buscar por cargo ou empresa"
                autoComplete="off"
                spellCheck={false}
                maxLength={100}
                value={textoDigitado}
                onChange={(evento) => setTextoDigitado(evento.target.value)}
                className={`${CLASSES_DO_CAMPO} w-full pl-9`}
              />
            </div>

            {/*
              Lado a lado só quando a lista ocupa a janela e há largura para os dois. Na coluna estreita
              (lista ao lado do detalhe) ficam um sobre o outro, para os rótulos caberem inteiros.
            */}
            <div className="grid grid-cols-1 gap-2 @lg/vagas:grid-cols-2 @3xl/vagas:grid-cols-1">
              <Seletor
                aria-label="Mostrar vagas com status"
                value={filtro.status}
                onChange={(evento) => setFiltro({ ...filtro, status: evento.target.value as FiltroDeStatus })}
              >
                {OPCOES_DE_STATUS.map((opcao) => (
                  <option key={opcao.valor} value={opcao.valor}>
                    {opcao.rotulo}
                  </option>
                ))}
              </Seletor>
              <Seletor
                aria-label="Ordenar por"
                value={filtro.ordenarPor}
                onChange={(evento) => setFiltro({ ...filtro, ordenarPor: evento.target.value === 'data' ? 'data' : 'match' })}
              >
                <option value="match">Maior match</option>
                <option value="data">Mais recentes</option>
              </Seletor>
            </div>

            <div className="flex items-center justify-between gap-2">
              <Botao
                tamanho="p"
                variante={extras > 0 ? 'suave' : 'secundario'}
                icone={SlidersHorizontal}
                aria-expanded={filtrosAbertos}
                aria-controls={idDoPainel}
                onClick={() => setFiltrosAbertos((abertos) => !abertos)}
              >
                {extras > 0 ? `Mais filtros (${extras})` : 'Mais filtros'}
              </Botao>
              <p className="text-xs text-texto-apagado" aria-live="polite">
                {vagas ? plural(vagas.length, 'vaga', 'vagas') : ''}
                {lista.atualizando && <span className="sr-only"> (atualizando)</span>}
              </p>
            </div>
          </div>

          <div ref={areaDaLista} className="min-h-0 flex-1 overflow-y-auto">
            {/*
              O painel de filtros e o aviso do currículo rolam junto com a lista: fixos no cabeçalho,
              deixavam espaço para uma vaga só na janela mínima.
            */}
            <div
              id={idDoPainel}
              role="group"
              aria-label="Mais filtros"
              hidden={!filtrosAbertos}
              className="mx-4 mt-3 space-y-3 rounded-lg border border-borda bg-fundo p-3"
            >
              <fieldset>
                <legend className="text-xs font-semibold text-texto-suave">Modalidade</legend>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {LISTA_DE_MODALIDADES.map((modalidade: Modalidade) => (
                    <OpcaoDeFiltro
                      key={modalidade}
                      ativa={filtro.modalidades.includes(modalidade)}
                      aoAlternar={() => setFiltro({ ...filtro, modalidades: alternarItem(filtro.modalidades, modalidade) })}
                    >
                      {NOME_DA_MODALIDADE[modalidade]}
                    </OpcaoDeFiltro>
                  ))}
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-xs font-semibold text-texto-suave">Fonte</legend>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {LISTA_DE_FONTES_DE_VAGAS.map((fonte: Plataforma) => (
                    <OpcaoDeFiltro
                      key={fonte}
                      ativa={filtro.plataformas.includes(fonte)}
                      aoAlternar={() => setFiltro({ ...filtro, plataformas: alternarItem(filtro.plataformas, fonte) })}
                    >
                      {nomeDaFonteDaVaga(fonte)}
                    </OpcaoDeFiltro>
                  ))}
                </div>
              </fieldset>

              <div>
                <label htmlFor={`${idDoPainel}-match`} className="flex items-baseline justify-between text-xs font-semibold text-texto-suave">
                  Match mínimo
                  <span className="font-semibold text-texto tabular-nums">
                    {filtro.scoreMinimo > 0 ? `${filtro.scoreMinimo}%` : 'Qualquer'}
                  </span>
                </label>
                <input
                  id={`${idDoPainel}-match`}
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={filtro.scoreMinimo}
                  aria-valuetext={filtro.scoreMinimo > 0 ? `${filtro.scoreMinimo}% ou mais` : 'Qualquer match'}
                  onChange={(evento) => setFiltro({ ...filtro, scoreMinimo: Number(evento.target.value) })}
                  className="mt-1.5 w-full"
                />
              </div>

              {extras > 0 && (
                <Botao tamanho="p" variante="fantasma" onClick={limparFiltros}>
                  Limpar filtros
                </Botao>
              )}
            </div>

            {resumo.dados && !resumo.dados.temCurriculo && (
              <a
                href={enderecoDe('curriculo')}
                className="mx-4 mt-3 flex items-center gap-2 rounded-lg border border-destaque-borda bg-destaque-suave px-3 py-2 text-xs font-medium text-destaque hover:border-destaque"
              >
                <FileUp size={14} className="shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">Carregue seu currículo para ver o match de cada vaga</span>
                <ArrowRight size={14} className="shrink-0" aria-hidden="true" />
              </a>
            )}

            {conteudoDaLista}
            {vagas && vagas.length >= LIMITE_DA_LISTA && (
              <p className="px-4 pt-1 pb-4 text-center text-xs text-texto-apagado">
                Mostrando as {vagas.length} primeiras vagas. Use a busca e os filtros para encontrar as demais.
              </p>
            )}
          </div>
        </section>

        {/* Detalhe ou "Analisar uma vaga": em janelas estreitas ocupa a tela toda. */}
        <section
          ref={painelDoDetalhe}
          aria-label={analisando ? 'Analisar uma vaga' : 'Detalhe da vaga'}
          className={`@container/detalhe min-h-0 min-w-0 flex-1 overflow-y-auto @3xl/vagas:block ${
            painelAberto ? 'block' : 'hidden'
          }`}
        >
          {analisando ? (
            <AnalisarVaga />
          ) : idSelecionado === null ? (
            <div className="flex h-full flex-col items-center justify-center px-8 text-center">
              <span className="inline-flex size-12 items-center justify-center rounded-full bg-realce text-texto-apagado">
                <MousePointerClick size={24} aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-base font-semibold text-texto">Escolha uma vaga na lista</h2>
              <p className="mt-1 max-w-sm text-sm text-texto-suave">
                Aqui aparecem o percentual de match, o que você já tem, o que falta e a descrição completa. Encontrou uma vaga
                em outro lugar?{' '}
                <a
                  href={enderecoDe('vagas', PARAMETRO_DE_ANALISAR)}
                  className="rounded-sm font-medium text-destaque hover:underline"
                >
                  Cole o texto dela
                </a>
                .
              </p>
            </div>
          ) : (
            <DetalheDaVaga
              key={idSelecionado}
              id={idSelecionado}
              resumida={vagas?.find((vaga) => vaga.id === idSelecionado)}
              aoMudar={lista.recarregar}
            />
          )}
        </section>
      </div>
    </Tela>
  );
}
