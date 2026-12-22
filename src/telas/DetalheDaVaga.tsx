// Detalhe de uma vaga: cabeçalho, ações, match com a explicação do cálculo, análise de gaps
// e descrição completa.

import {
  ArrowLeft,
  Banknote,
  Bookmark,
  Briefcase,
  Building2,
  CalendarClock,
  Clock,
  ExternalLink,
  EyeOff,
  Globe,
  Laptop,
  MapPin,
  Pencil,
  SearchX,
  Send,
} from 'lucide-react';
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { StatusVaga, VagaListada } from '../../core/dominio.ts';
import { linkPermitido } from '../../core/coleta/links.ts';
import { ehTituloDeSecao } from '../../core/match/secoes.ts';
import { comoAbrirAVaga, dadosParaCorrigir, linkDaVagaColada } from '../../core/vagaColada.ts';
import { GapsDaVaga, ResumoDoMatch } from '../componentes/AnaliseDaVaga.tsx';
import { Botao, LinkBotao } from '../componentes/Botao.tsx';
import { AvisoDeErro, Cartao, Esqueleto, EstadoVazio } from '../componentes/Estados.tsx';
import { Etiqueta, EtiquetaDeStatus } from '../componentes/Etiquetas.tsx';
import { MOTIVO_DE_NAO_SALVAR, useAcoesDeVaga } from '../nucleo/acoesDeVaga.ts';
import type { AcoesDeVaga } from '../nucleo/acoesDeVaga.ts';
import { useTelaPronta } from '../nucleo/prontidao.tsx';
import { enderecoDe, navegar } from '../nucleo/rotas.ts';
import { useAgora } from '../nucleo/useAgora.ts';
import { useConsulta } from '../nucleo/useConsulta.ts';
import {
  fontesDaVaga,
  listar,
  NOME_DA_MODALIDADE,
  nomeDaFonteDaVaga,
  PLATAFORMAS,
  plataformasDaVaga,
  publicadaHa,
  situacaoDoPrazo,
  tempoRelativoEmFrase,
} from '../textos.ts';
import { guardarRascunhoDaVagaColada, PARAMETRO_DE_ANALISAR } from './rascunhoDaVagaColada.ts';

// ---------------------------------------------------------------------------
// Descrição
// ---------------------------------------------------------------------------

type Bloco =
  | { tipo: 'titulo'; texto: string }
  | { tipo: 'paragrafo'; linhas: string[] }
  | { tipo: 'lista'; itens: string[] };

/** Linha curta que abre uma seção do anúncio: "Requisitos", "O que buscamos:", "Benefícios". */
function ehTitulo(linha: string): boolean {
  return ehTituloDeSecao(linha) || (linha.length <= 60 && /[:?]$/.test(linha));
}

const MARCADOR_DE_LISTA = /^[•·▪◦●■*–—-]\s+(.+)$/;

/** Organiza o texto puro da descrição em parágrafos e listas, para facilitar a leitura. */
function organizarDescricao(texto: string): Bloco[] {
  const blocos: Bloco[] = [];
  for (const trecho of texto.split(/\n\s*\n/)) {
    let paragrafo: string[] | null = null;
    let lista: string[] | null = null;

    for (const bruta of trecho.split('\n')) {
      const linha = bruta.trim();
      if (linha === '') continue;

      const item = linha.match(MARCADOR_DE_LISTA)?.[1];
      if (ehTitulo(linha)) {
        paragrafo = null;
        lista = null;
        blocos.push({ tipo: 'titulo', texto: (item ?? linha).replace(/:$/, '') });
      } else if (item !== undefined) {
        paragrafo = null;
        if (!lista) {
          lista = [];
          blocos.push({ tipo: 'lista', itens: lista });
        }
        lista.push(item);
      } else {
        lista = null;
        if (!paragrafo) {
          paragrafo = [];
          blocos.push({ tipo: 'paragrafo', linhas: paragrafo });
        }
        paragrafo.push(linha);
      }
    }
  }
  return blocos;
}

function Descricao({ texto }: { texto: string }) {
  const blocos = useMemo(() => organizarDescricao(texto), [texto]);
  return (
    <div className="max-w-[72ch] space-y-3 text-sm leading-relaxed break-words text-texto-suave">
      {blocos.map((bloco, indice) =>
        bloco.tipo === 'titulo' ? (
          <h4 key={indice} className="pt-2 text-sm font-semibold text-texto first:pt-0">
            {bloco.texto}
          </h4>
        ) : bloco.tipo === 'lista' ? (
          <ul key={indice} className="list-disc space-y-1 pl-5 marker:text-texto-apagado">
            {bloco.itens.map((item, posicao) => (
              <li key={posicao}>{item}</li>
            ))}
          </ul>
        ) : (
          <p key={indice}>
            {bloco.linhas.map((linha, posicao) => (
              <Fragment key={posicao}>
                {posicao > 0 && <br />}
                {linha}
              </Fragment>
            ))}
          </p>
        ),
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Fonte da vaga
// ---------------------------------------------------------------------------

const CLASSES_DO_LINK_DA_FONTE =
  'inline-flex cursor-pointer items-center gap-1 rounded-sm font-medium text-destaque hover:underline';

/**
 * "Fonte: Gupy, Himalayas": o crédito de cada lugar de onde a vaga veio, com o link para a página
 * original nele. Na vaga colada, o link é o que a pessoa informou, se informou algum.
 */
function FonteDaVaga({ vaga, acoes, aoPedirConfirmacao }: { vaga: VagaListada; acoes: AcoesDeVaga; aoPedirConfirmacao: () => void }) {
  const linkColado = linkDaVagaColada(vaga);
  return (
    <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-texto-suave">
      <span className="inline-flex items-center gap-1.5">
        <Globe size={15} className="text-texto-apagado" aria-hidden="true" />
        Fonte:
      </span>
      {fontesDaVaga(vaga).map((fonte) => {
        const nome = nomeDaFonteDaVaga(fonte);
        if (fonte !== 'manual') {
          return (
            <button
              key={fonte}
              type="button"
              aria-label={`${nome}: abrir a página original no navegador`}
              title={`Abre a página original ${PLATAFORMAS[fonte].em}, no seu navegador`}
              onClick={() => void acoes.abrir(vaga.id, fonte)}
              className={CLASSES_DO_LINK_DA_FONTE}
            >
              {nome}
              <ExternalLink size={13} aria-hidden="true" />
            </button>
          );
        }
        if (linkColado === null) return <span key={fonte}>{nome}</span>;
        return (
          <button
            key={fonte}
            type="button"
            aria-label={`${nome}: abrir o link que você informou`}
            title={linkColado}
            onClick={() => (linkPermitido(linkColado) ? void acoes.abrir(vaga.id, 'manual') : aoPedirConfirmacao())}
            className={CLASSES_DO_LINK_DA_FONTE}
          >
            {nome}
            <ExternalLink size={13} aria-hidden="true" />
          </button>
        );
      })}
    </p>
  );
}

/** O endereço inteiro de um site que o app não conhece, para a pessoa conferir antes de abrir. */
function ConfirmacaoDoLink({ link, aoAbrir, aoCancelar }: { link: string; aoAbrir: () => void; aoCancelar: () => void }) {
  const id = useId();
  const caixa = useRef<HTMLDivElement>(null);
  // Leva o foco (e a leitura em voz alta) para o endereço que precisa ser conferido, e o devolve ao
  // botão de onde ele veio.
  useEffect(() => {
    const anterior = document.activeElement;
    caixa.current?.focus();
    return () => {
      if (anterior instanceof HTMLElement) anterior.focus();
    };
  }, []);
  return (
    <div
      ref={caixa}
      role="group"
      tabIndex={-1}
      aria-labelledby={`${id}-titulo`}
      aria-describedby={`${id}-endereco`}
      onKeyDown={(evento) => {
        if (evento.key === 'Escape') aoCancelar();
      }}
      className="mt-4 animate-surgir rounded-xl border border-atencao-borda bg-atencao-suave p-4 outline-none"
    >
      <p id={`${id}-titulo`} className="text-sm font-semibold text-texto">
        O app não conhece este site. Confira o endereço antes de abrir.
      </p>
      <p id={`${id}-endereco`} className="mt-2 rounded-lg bg-superficie px-3 py-2 text-sm break-all text-texto">
        {link}
      </p>
      <p className="mt-2 text-xs text-texto-suave">
        É o link que você informou ao colar a vaga. Se algo no endereço parecer estranho, não abra.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Botao tamanho="p" iconeNoFim={ExternalLink} onClick={aoAbrir}>
          Abrir este endereço
        </Botao>
        <Botao tamanho="p" variante="fantasma" onClick={aoCancelar}>
          Cancelar
        </Botao>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Detalhe
// ---------------------------------------------------------------------------

interface Propriedades {
  id: number;
  /** A mesma vaga como veio na lista: aparece na hora, enquanto a descrição completa é lida. */
  resumida: VagaListada | undefined;
  /** Chamado depois de uma mudança de status, para a lista se atualizar. */
  aoMudar: () => void;
}

export function DetalheDaVaga({ id, resumida, aoMudar }: Propriedades) {
  const consulta = useConsulta(() => window.jobhunter.obterVaga(id), ['vagas', 'curriculo', 'perfil'], [id]);
  useTelaPronta(!consulta.carregando);

  const { recarregar } = consulta;
  const acoes = useAcoesDeVaga(() => {
    recarregar();
    aoMudar();
  });
  const agora = useAgora(60_000);
  const idDoMotivoDeNaoSalvar = useId();
  /** O link colado é de um site desconhecido e a pessoa pediu para abrir: falta ela conferir o endereço. */
  const [conferindoLink, setConferindoLink] = useState(false);

  const completa = consulta.dados;

  // Ver o detalhe conta como ter visto a vaga: ela deixa de aparecer como "nova".
  const jaMarcada = useRef(false);
  useEffect(() => {
    if (!completa || completa.status !== 'nova' || jaMarcada.current) return;
    jaMarcada.current = true;
    window.jobhunter.definirStatusDaVaga(completa.id, 'visualizada').then(
      () => {
        recarregar();
        aoMudar();
      },
      () => undefined,
    );
    // Só a vaga carregada decide o momento de marcar; `aoMudar` e `recarregar` ficam de fora de propósito.
  }, [completa]);

  const voltar = (
    <LinkBotao href={enderecoDe('vagas')} variante="fantasma" tamanho="p" icone={ArrowLeft} className="mb-3 @3xl/vagas:hidden">
      Voltar para a lista
    </LinkBotao>
  );

  if (completa === null) {
    return (
      <div className="p-6">
        {voltar}
        <EstadoVazio
          icone={SearchX}
          titulo="Esta vaga não está mais disponível"
          acoes={
            <LinkBotao href={enderecoDe('vagas')} variante="primario">
              Ver as outras vagas
            </LinkBotao>
          }
        >
          Ela pode ter sido removida da lista. Escolha outra vaga para ver os detalhes.
        </EstadoVazio>
      </div>
    );
  }

  const vaga = completa ?? resumida;

  if (!vaga) {
    return (
      <div className="p-6">
        {voltar}
        {consulta.erro ? (
          <AvisoDeErro mensagem="Não foi possível carregar esta vaga." aoTentarDeNovo={recarregar} />
        ) : (
          <div role="status" className="space-y-4">
            <span className="sr-only">Carregando a vaga…</span>
            <Esqueleto className="h-7 w-2/3" />
            <Esqueleto className="h-4 w-1/2" />
            <Esqueleto className="h-40 w-full" />
            <Esqueleto className="h-56 w-full" />
          </div>
        )}
      </div>
    );
  }

  const plataformas = plataformasDaVaga(vaga);
  const abertura = comoAbrirAVaga(vaga);
  const linkColado = linkDaVagaColada(vaga);
  const publicada = publicadaHa(vaga.publicadaEm, agora);
  const prazo = situacaoDoPrazo(vaga.prazo, agora);
  const descricao = completa?.descricao ?? null;
  const paraCorrigir = completa ? dadosParaCorrigir(completa) : null;
  // O status é um só: salvar uma vaga com candidatura registrada apagaria essa marcação.
  const jaCandidatada = vaga.status === 'candidatado';

  function alternar(status: StatusVaga) {
    if (!vaga) return;
    if (status === 'salva' && vaga.status === 'candidatado') return;
    void acoes.definirStatus(vaga, vaga.status === status ? 'visualizada' : status);
  }

  return (
    <article className="animate-surgir px-6 py-5" aria-labelledby="titulo-da-vaga">
      {voltar}

      <header>
        <div className="flex flex-wrap items-center gap-2">
          <EtiquetaDeStatus status={vaga.status} />
          <span className="text-xs text-texto-apagado">
            {plataformas.length > 0 ? 'Encontrada' : 'Colada por você'} {tempoRelativoEmFrase(vaga.vistaPrimeiroEm, agora)}
            {plataformas.length > 0 && ` ${listar(plataformas.map((plataforma) => PLATAFORMAS[plataforma].em))}`}
          </span>
        </div>

        <h2 id="titulo-da-vaga" className="mt-2 font-titulo text-xl font-semibold tracking-tight text-texto">
          {vaga.titulo}
        </h2>

        <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-texto-suave">
          <span className="inline-flex items-center gap-1.5">
            <Building2 size={15} className="text-texto-apagado" aria-hidden="true" />
            {vaga.empresa}
          </span>
          {vaga.local && (
            <span className="inline-flex items-center gap-1.5">
              <MapPin size={15} className="text-texto-apagado" aria-hidden="true" />
              {vaga.local}
            </span>
          )}
        </p>

        <FonteDaVaga vaga={vaga} acoes={acoes} aoPedirConfirmacao={() => setConferindoLink(true)} />

        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Informações da vaga">
          {vaga.modalidade && (
            <li>
              <Etiqueta tom="contorno" icone={Laptop}>
                {NOME_DA_MODALIDADE[vaga.modalidade]}
              </Etiqueta>
            </li>
          )}
          {vaga.nivel && (
            <li>
              <Etiqueta tom="contorno" icone={Briefcase}>
                {vaga.nivel}
              </Etiqueta>
            </li>
          )}
          <li>
            <Etiqueta tom="contorno" icone={Banknote}>
              {vaga.salario ?? 'Salário não informado'}
            </Etiqueta>
          </li>
          {publicada && (
            <li>
              <Etiqueta tom="contorno" icone={Clock}>
                {publicada}
              </Etiqueta>
            </li>
          )}
          {prazo && (
            <li>
              <Etiqueta tom={prazo.urgente ? 'atencao' : 'contorno'} icone={CalendarClock}>
                {prazo.texto}
              </Etiqueta>
            </li>
          )}
        </ul>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {abertura === 'sem-link' ? null : plataformas.length <= 1 ? (
            <Botao
              variante="primario"
              iconeNoFim={ExternalLink}
              title={plataformas[0] ? `Abre ${PLATAFORMAS[plataformas[0]].em}, no seu navegador` : (linkColado ?? undefined)}
              onClick={() => (abertura === 'confirmar' ? setConferindoLink(true) : void acoes.abrir(vaga.id, plataformas[0]))}
            >
              Abrir vaga
            </Botao>
          ) : (
            plataformas.map((plataforma, indice) => (
              <Botao
                key={plataforma}
                variante={indice === 0 ? 'primario' : 'secundario'}
                iconeNoFim={ExternalLink}
                onClick={() => void acoes.abrir(vaga.id, plataforma)}
              >
                Abrir {PLATAFORMAS[plataforma].em}
              </Botao>
            ))
          )}

          {abertura !== 'sem-link' && <span className="mx-1 hidden h-6 w-px bg-borda @lg/detalhe:block" aria-hidden="true" />}

          <Botao
            icone={Bookmark}
            aria-pressed={vaga.status === 'salva'}
            disabled={jaCandidatada}
            title={jaCandidatada ? MOTIVO_DE_NAO_SALVAR : undefined}
            aria-describedby={jaCandidatada ? idDoMotivoDeNaoSalvar : undefined}
            onClick={() => alternar('salva')}
          >
            {vaga.status === 'salva' ? 'Salva' : 'Salvar'}
          </Botao>
          {/* Lido por leitores de tela junto do botão desabilitado; quem enxerga vê a dica do botão. */}
          {jaCandidatada && (
            <span id={idDoMotivoDeNaoSalvar} hidden>
              {MOTIVO_DE_NAO_SALVAR}
            </span>
          )}
          <Botao icone={Send} aria-pressed={vaga.status === 'candidatado'} onClick={() => alternar('candidatado')}>
            {vaga.status === 'candidatado' ? 'Candidatura enviada' : 'Marcar como candidatado'}
          </Botao>
          <Botao variante="fantasma" icone={EyeOff} aria-pressed={vaga.status === 'ignorada'} onClick={() => alternar('ignorada')}>
            {vaga.status === 'ignorada' ? 'Ignorada' : 'Ignorar'}
          </Botao>
          {paraCorrigir && (
            <Botao
              variante="fantasma"
              icone={Pencil}
              title="Volta ao que você informou ao colar esta vaga"
              onClick={() => {
                guardarRascunhoDaVagaColada(paraCorrigir);
                navegar('vagas', PARAMETRO_DE_ANALISAR);
              }}
            >
              Corrigir dados
            </Botao>
          )}
        </div>

        {conferindoLink && linkColado !== null && (
          <ConfirmacaoDoLink
            link={linkColado}
            aoAbrir={() => {
              setConferindoLink(false);
              void acoes.abrirLinkColado(vaga.id);
            }}
            aoCancelar={() => setConferindoLink(false)}
          />
        )}
      </header>

      <div className="mt-6 space-y-4">
        <ResumoDoMatch match={vaga.match} />
        {vaga.match && <GapsDaVaga match={vaga.match} />}

        <Cartao className="p-5">
          <h3 className="text-[15px] font-semibold text-texto">Descrição da vaga</h3>
          <div className="mt-3">
            {descricao ? (
              <Descricao texto={descricao} />
            ) : consulta.carregando ? (
              <div role="status" className="space-y-2.5">
                <span className="sr-only">Carregando a descrição…</span>
                <Esqueleto className="h-4 w-full" />
                <Esqueleto className="h-4 w-11/12" />
                <Esqueleto className="h-4 w-4/5" />
              </div>
            ) : (
              <>
                {vaga.resumo && <Descricao texto={vaga.resumo} />}
                <p className={`text-sm text-texto-apagado ${vaga.resumo ? 'mt-3' : ''}`}>
                  {consulta.erro && !completa
                    ? 'Não foi possível carregar a descrição completa agora.'
                    : 'O app ainda não tem a descrição completa desta vaga.'}{' '}
                  Use "Abrir vaga" para ler o anúncio original.
                </p>
              </>
            )}
          </div>
        </Cartao>
      </div>
    </article>
  );
}
