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
  Laptop,
  MapPin,
  SearchX,
  Send,
} from 'lucide-react';
import { Fragment, useEffect, useId, useMemo, useRef } from 'react';
import type { StatusVaga, VagaListada } from '../../core/dominio.ts';
import { ehTituloDeSecao } from '../../core/match/secoes.ts';
import { GapsDaVaga, ResumoDoMatch } from '../componentes/AnaliseDaVaga.tsx';
import { Botao, LinkBotao } from '../componentes/Botao.tsx';
import { AvisoDeErro, Cartao, Esqueleto, EstadoVazio } from '../componentes/Estados.tsx';
import { Etiqueta, EtiquetaDeStatus } from '../componentes/Etiquetas.tsx';
import { MOTIVO_DE_NAO_SALVAR, useAcoesDeVaga } from '../nucleo/acoesDeVaga.ts';
import { useTelaPronta } from '../nucleo/prontidao.tsx';
import { enderecoDe } from '../nucleo/rotas.ts';
import { useAgora } from '../nucleo/useAgora.ts';
import { useConsulta } from '../nucleo/useConsulta.ts';
import {
  listar,
  NOME_DA_MODALIDADE,
  PLATAFORMAS,
  plataformasDaVaga,
  publicadaHa,
  situacaoDoPrazo,
  tempoRelativoEmFrase,
} from '../textos.ts';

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
  const publicada = publicadaHa(vaga.publicadaEm, agora);
  const prazo = situacaoDoPrazo(vaga.prazo, agora);
  const descricao = completa?.descricao ?? null;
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
            Encontrada {tempoRelativoEmFrase(vaga.vistaPrimeiroEm, agora)}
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
          {plataformas.length <= 1 ? (
            <Botao
              variante="primario"
              iconeNoFim={ExternalLink}
              disabled={plataformas.length === 0}
              title={plataformas[0] ? `Abre ${PLATAFORMAS[plataformas[0]].em}, no seu navegador` : undefined}
              onClick={() => void acoes.abrir(vaga.id, plataformas[0])}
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

          <span className="mx-1 hidden h-6 w-px bg-borda @lg/detalhe:block" aria-hidden="true" />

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
        </div>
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
