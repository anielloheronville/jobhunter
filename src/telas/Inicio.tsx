// Tela inicial: o que há de novo, o que o app está fazendo e as vagas que mais combinam.

import {
  ArrowRight,
  Bell,
  Bookmark,
  Briefcase,
  CircleCheck,
  CircleMinus,
  CirclePause,
  ExternalLink,
  FileUp,
  LoaderCircle,
  Radar,
  RefreshCw,
  Send,
  Sparkles,
  Target,
  TrendingUp,
  TriangleAlert,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import type { EstadoBusca, EstadoConector, ResumoGeral, VagaListada } from '../../core/dominio.ts';
import { comoAbrirAVaga } from '../../core/vagaColada.ts';
import { Botao, LinkBotao } from '../componentes/Botao.tsx';
import { CartaoDeVaga } from '../componentes/CartaoDeVaga.tsx';
import { AvisoDeErro, Cartao, Esqueleto, EsqueletoDeLista, EstadoVazio, Secao } from '../componentes/Estados.tsx';
import { Etiqueta } from '../componentes/Etiquetas.tsx';
import type { TomDaEtiqueta } from '../componentes/Etiquetas.tsx';
import { Tela } from '../componentes/Tela.tsx';
import { useAcoesDeVaga } from '../nucleo/acoesDeVaga.ts';
import { useAvisar } from '../nucleo/avisos.tsx';
import { useDadosDoApp } from '../nucleo/dadosDoApp.tsx';
import { useTelaPronta } from '../nucleo/prontidao.tsx';
import { enderecoDe } from '../nucleo/rotas.ts';
import { useAgora } from '../nucleo/useAgora.ts';
import {
  dataEHora,
  duracao,
  listar,
  motivoDaBuscaSemConsulta,
  numero,
  PLATAFORMAS,
  plural,
  saudacao,
  tempoAte,
  tempoRelativo,
} from '../textos.ts';
import { prepararExibicaoDeAlertas } from './exibicaoDeAlertas.ts';
import { prepararFiltroDeVagas } from './filtroDeVagas.ts';
import { ligarNoRascunhoDoPerfil } from './rascunhoDoPerfil.ts';

// ---------------------------------------------------------------------------
// Indicadores
// ---------------------------------------------------------------------------

interface PropriedadesDoIndicador {
  icone: LucideIcon;
  rotulo: string;
  valor: number;
  detalhe: string;
  href: string;
  /** Destaca o número quando há algo esperando a atenção da pessoa. */
  emDestaque?: boolean;
  aoClicar?: () => void;
}

function Indicador({ icone: Icone, rotulo, valor, detalhe, href, emDestaque = false, aoClicar }: PropriedadesDoIndicador) {
  return (
    <li>
      <a
        href={href}
        onClick={aoClicar}
        className="group flex h-full flex-col rounded-xl border border-borda bg-superficie p-4 transition-colors duration-150 hover:border-borda-forte"
      >
        <span className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-texto-suave">{rotulo}</span>
          <span
            className={`inline-flex size-8 shrink-0 items-center justify-center rounded-lg ${
              emDestaque && valor > 0 ? 'bg-destaque-suave text-destaque' : 'bg-realce text-texto-apagado'
            }`}
          >
            <Icone size={16} aria-hidden="true" />
          </span>
        </span>
        <span className="mt-2 font-titulo text-3xl leading-none font-semibold text-texto tabular-nums">{numero(valor)}</span>
        <span className="mt-2 flex items-center gap-1 text-xs text-texto-apagado">
          {detalhe}
          <ArrowRight
            size={12}
            aria-hidden="true"
            className="opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
          />
        </span>
      </a>
    </li>
  );
}

function Indicadores({ resumo, limiteAlerta }: { resumo: ResumoGeral; limiteAlerta: number }) {
  return (
    <ul className="grid grid-cols-2 gap-3 @3xl:grid-cols-4" aria-label="Resumo">
      <Indicador
        icone={Sparkles}
        rotulo="Vagas novas"
        valor={resumo.vagasNovas}
        detalhe="Ainda não vistas"
        href={enderecoDe('vagas')}
        aoClicar={() => prepararFiltroDeVagas({ status: 'nova' })}
        emDestaque
      />
      {/*
        O limite é o que a pessoa escolheu em Configurações (de 50% a 100%), e não a faixa "Match alto"
        do anel, que é fixa. O número conta as vagas sem candidatura enviada; o atalho abre esse mesmo conjunto.
      */}
      <Indicador
        icone={TrendingUp}
        rotulo="Acima do seu limite"
        valor={resumo.matchAlto}
        detalhe={`${limiteAlerta}% de match ou mais`}
        href={enderecoDe('vagas')}
        aoClicar={() => prepararFiltroDeVagas({ scoreMinimo: limiteAlerta, status: 'sem-candidatura' })}
        emDestaque
      />
      <Indicador
        icone={Bell}
        rotulo="Alertas não lidos"
        valor={resumo.alertasNaoLidos}
        detalhe="Na Central de Alertas"
        href={enderecoDe('alertas')}
        // Havendo não lidos, a Central abre só com eles: o mesmo conjunto que o número conta.
        aoClicar={() => prepararExibicaoDeAlertas(resumo.alertasNaoLidos > 0 ? 'nao-lidos' : 'todos')}
        emDestaque
      />
      <Indicador
        icone={Send}
        rotulo="Candidaturas"
        valor={resumo.candidaturas}
        detalhe="Vagas em que você se candidatou"
        href={enderecoDe('vagas')}
        aoClicar={() => prepararFiltroDeVagas({ status: 'candidatado' })}
      />
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Próximos passos (quando falta currículo ou cargo pretendido)
// ---------------------------------------------------------------------------

function Passo({
  icone: Icone,
  titulo,
  descricao,
  rotuloDoBotao,
  href,
}: {
  icone: LucideIcon;
  titulo: string;
  descricao: string;
  rotuloDoBotao: string;
  href: string;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5">
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-destaque-suave text-destaque">
        <Icone size={20} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1 basis-56">
        <h3 className="text-sm font-semibold text-texto">{titulo}</h3>
        <p className="mt-0.5 text-sm text-texto-suave">{descricao}</p>
      </div>
      <LinkBotao href={href} variante="primario" iconeNoFim={ArrowRight}>
        {rotuloDoBotao}
      </LinkBotao>
    </li>
  );
}

function ProximosPassos({ resumo }: { resumo: ResumoGeral }) {
  if (resumo.temCurriculo && resumo.temPerfil) return null;
  return (
    <Secao titulo="Para começar" apoio="Com estes dados o JobHunter encontra e avalia as vagas certas para você.">
      <Cartao>
        <ul className="divide-y divide-borda">
          {!resumo.temPerfil && (
            <Passo
              icone={Target}
              titulo="Diga quais cargos você procura"
              descricao="O app usa esses cargos para buscar vagas nas plataformas."
              rotuloDoBotao="Definir cargos"
              href={enderecoDe('perfil')}
            />
          )}
          {!resumo.temCurriculo && (
            <Passo
              icone={FileUp}
              titulo="Carregue seu currículo"
              descricao="Com ele cada vaga ganha um percentual de match e a lista do que você já tem e do que falta."
              rotuloDoBotao="Carregar currículo"
              href={enderecoDe('curriculo')}
            />
          )}
        </ul>
      </Cartao>
    </Secao>
  );
}

// ---------------------------------------------------------------------------
// Fontes novas
// ---------------------------------------------------------------------------

/**
 * Aviso de que o app passou a oferecer outras plataformas. Elas ficam desligadas até a pessoa
 * decidir, porque ligar é passar a mandar os cargos dela para mais sites. Qualquer uma das duas
 * respostas encerra o assunto; depois, a escolha fica em Vagas em Vista.
 */
function FontesNovas({ resumo }: { resumo: ResumoGeral }) {
  const { resumo: consultaDoResumo, busca, iniciarBusca } = useDadosDoApp();
  const avisar = useAvisar();
  const [respondendo, setRespondendo] = useState<'ligar' | 'agora-nao' | null>(null);
  const fontes = resumo.fontesNovas;
  if (fontes.length === 0) return null;
  const nomes = listar(fontes.map((fonte) => PLATAFORMAS[fonte].nome));

  async function decidir(ligar: boolean) {
    if (respondendo) return;
    setRespondendo(ligar ? 'ligar' : 'agora-nao');
    try {
      await window.jobhunter.decidirFontesNovas(ligar);
      if (ligar) ligarNoRascunhoDoPerfil(fontes);
      avisar(
        ligar
          ? {
              tipo: 'sucesso',
              mensagem: `Pronto. As próximas buscas também consultam ${listar(fontes.map((fonte) => PLATAFORMAS[fonte].objeto))}.`,
              acao: resumo.temPerfil ? { rotulo: 'Buscar agora', executar: iniciarBusca } : undefined,
            }
          : { tipo: 'info', mensagem: 'Tudo bem. Se mudar de ideia, ligue as fontes novas em Vagas em Vista.' },
      );
    } catch {
      avisar({ tipo: 'erro', mensagem: 'Não foi possível guardar sua escolha. Tente de novo em instantes.' });
    } finally {
      setRespondendo(null);
      consultaDoResumo.recarregar();
      busca.recarregar();
    }
  }

  return (
    <section
      aria-labelledby="fontes-novas"
      className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-borda bg-superficie px-4 py-3"
    >
      <Radar size={18} className="shrink-0 text-destaque" aria-hidden="true" />
      <div className="min-w-0 flex-1 basis-72">
        <h2 id="fontes-novas" className="text-sm font-medium text-texto">
          {fontes.length === 1 ? 'Nova fonte' : 'Novas fontes'} de vagas: {nomes}
        </h2>
        <p className="mt-0.5 text-xs text-texto-suave">
          {fontes.length === 1
            ? 'Está desligada. Se você ligar, os cargos que procura também serão enviados a esse site nas buscas.'
            : 'Estão desligadas. Se você ligar, os cargos que procura também serão enviados a esses sites nas buscas.'}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Botao
          tamanho="p"
          variante="suave"
          carregando={respondendo === 'ligar'}
          disabled={respondendo !== null}
          onClick={() => void decidir(true)}
        >
          Ligar
        </Botao>
        <Botao
          tamanho="p"
          variante="fantasma"
          carregando={respondendo === 'agora-nao'}
          disabled={respondendo !== null}
          onClick={() => void decidir(false)}
        >
          Agora não
        </Botao>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Andamento da busca
// ---------------------------------------------------------------------------

function AndamentoDaBusca({ estado }: { estado: EstadoBusca }) {
  if (!estado.emAndamento) return null;
  return (
    <div role="status" className="animate-surgir rounded-xl border border-destaque-borda bg-destaque-suave p-4">
      <div className="flex items-center gap-3">
        <LoaderCircle size={20} className="shrink-0 animate-spin text-destaque" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-texto">Buscando vagas agora</p>
          <p className="text-sm text-texto-suave">
            {estado.etapa ?? 'Consultando as plataformas…'} Você pode continuar usando o app.
          </p>
        </div>
      </div>
      <div aria-hidden="true" className="mt-3 h-1 overflow-hidden rounded-full bg-destaque-borda/60">
        <div className="h-full w-1/3 animate-correr rounded-full bg-destaque" />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Plataformas e última busca
// ---------------------------------------------------------------------------

const APARENCIA_DO_CONECTOR: Record<EstadoConector['situacao'], { rotulo: string; tom: TomDaEtiqueta; icone: LucideIcon }> = {
  ok: { rotulo: 'Funcionando', tom: 'sucesso', icone: CircleCheck },
  falha: { rotulo: 'Com falha', tom: 'atencao', icone: TriangleAlert },
  suspenso: { rotulo: 'Em pausa', tom: 'atencao', icone: CirclePause },
  desativado: { rotulo: 'Desativada', tom: 'neutro', icone: CircleMinus },
};

/** Explicação usada quando o motor não manda uma mensagem própria. */
function explicacaoPadrao(conector: EstadoConector): string | null {
  const plataforma = PLATAFORMAS[conector.plataforma];
  switch (conector.situacao) {
    case 'falha':
      return `A última consulta ${plataforma.a} não funcionou. O app tenta de novo na próxima busca.`;
    case 'suspenso':
      return `${plataforma.sujeito} recusou as consultas. O app faz uma pausa de 24 horas e volta a tentar sozinho.`;
    case 'desativado':
      return 'Você desligou esta plataforma em Vagas em Vista.';
    default:
      return null;
  }
}

function Plataformas({ estado }: { estado: EstadoBusca }) {
  return (
    <Secao titulo="Plataformas">
      <Cartao>
        {estado.conectores.length === 0 ? (
          <p className="px-4 py-3.5 text-sm text-texto-suave">Nenhuma plataforma configurada.</p>
        ) : (
          <ul className="divide-y divide-borda">
            {estado.conectores.map((conector) => {
              const aparencia = APARENCIA_DO_CONECTOR[conector.situacao];
              const explicacao = conector.situacao === 'ok' ? null : (conector.mensagem ?? explicacaoPadrao(conector));
              return (
                <li key={conector.plataforma} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-texto">{PLATAFORMAS[conector.plataforma].nome}</span>
                    <Etiqueta tom={aparencia.tom} icone={aparencia.icone}>
                      {aparencia.rotulo}
                    </Etiqueta>
                  </div>
                  {explicacao && <p className="mt-1.5 text-xs text-texto-suave">{explicacao}</p>}
                  {conector.situacao === 'desativado' && (
                    <a href={enderecoDe('perfil')} className="mt-1 inline-block rounded-sm text-xs font-medium text-destaque hover:underline">
                      Ligar em Vagas em Vista
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Cartao>
    </Secao>
  );
}

function UltimaBusca({ estado, agora, buscaManual }: { estado: EstadoBusca; agora: number; buscaManual: boolean }) {
  const { ultima, proximaEm } = estado;
  // Uma tentativa que não consultou nenhuma plataforma não é mostrada como busca feita.
  const semConsulta =
    ultima !== null &&
    (ultima.resultado === 'sem-conexao' || ultima.resultado === 'sem-resposta' || ultima.resultado === 'sem-plataforma');
  const motivo = semConsulta ? motivoDaBuscaSemConsulta(estado) : null;
  let proxima: string;
  if (estado.emAndamento) proxima = 'Em andamento';
  else if (proximaEm) proxima = tempoAte(proximaEm, agora);
  else if (buscaManual) proxima = 'Só quando você pedir';
  // Sem cargos definidos o app não agenda buscas, mesmo com a frequência automática.
  else proxima = 'Depois que você definir os cargos';
  return (
    <Secao titulo="Buscas">
      <Cartao className="px-4 py-3.5">
        <dl className="space-y-2.5 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-texto-suave">{semConsulta ? 'Última tentativa' : 'Última busca'}</dt>
            <dd className="text-right font-medium text-texto" title={ultima ? dataEHora(ultima.fim) : undefined}>
              {ultima ? tempoRelativo(ultima.fim, agora) : 'Nenhuma ainda'}
            </dd>
          </div>
          {ultima && semConsulta && (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-texto-suave">Resultado</dt>
                <dd className="text-right font-medium text-texto">
                  {ultima.resultado === 'sem-resposta' ? 'Nenhuma plataforma respondeu' : 'Nenhuma plataforma consultada'}
                </dd>
              </div>
              {motivo && ultima.resultado !== 'sem-resposta' && (
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-texto-suave">Motivo</dt>
                  <dd className="text-right font-medium text-texto">{motivo.charAt(0).toUpperCase() + motivo.slice(1)}</dd>
                </div>
              )}
            </>
          )}
          {ultima && !semConsulta && (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-texto-suave">Resultado</dt>
                <dd className="text-right font-medium text-texto">
                  {plural(ultima.vagasNovas, 'vaga nova', 'vagas novas')} · {plural(ultima.alertasNovos, 'alerta', 'alertas')}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-texto-suave">Duração</dt>
                <dd className="text-right font-medium text-texto">{duracao(ultima.inicio, ultima.fim) ?? '—'}</dd>
              </div>
            </>
          )}
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-texto-suave">Próxima busca</dt>
            <dd className="text-right font-medium text-texto" title={proximaEm ? dataEHora(proximaEm) : undefined}>
              {proxima}
            </dd>
          </div>
        </dl>
        <a
          href={enderecoDe('configuracoes')}
          className="mt-3 inline-block rounded-sm text-xs font-medium text-destaque hover:underline"
        >
          Mudar a frequência das buscas
        </a>
      </Cartao>
    </Secao>
  );
}

// ---------------------------------------------------------------------------
// Vagas recomendadas
// ---------------------------------------------------------------------------

function Recomendadas({ resumo, estado }: { resumo: ResumoGeral; estado: EstadoBusca | undefined }) {
  const { resumo: consultaDoResumo, iniciarBusca, iniciandoBusca } = useDadosDoApp();
  const acoes = useAcoesDeVaga(consultaDoResumo.recarregar);
  const agora = useAgora(60_000);
  const buscando = estado?.emAndamento ?? false;

  function acoesDaVaga(vaga: VagaListada) {
    const salva = vaga.status === 'salva';
    return (
      <>
        {comoAbrirAVaga(vaga) === 'direto' ? (
          <Botao tamanho="p" variante="suave" iconeNoFim={ExternalLink} onClick={() => void acoes.abrir(vaga.id)}>
            Abrir vaga
          </Botao>
        ) : (
          // Vaga colada sem link, ou com link que precisa ser conferido: isso acontece no detalhe.
          <LinkBotao tamanho="p" variante="suave" href={enderecoDe('vagas', vaga.id)}>
            Ver detalhes
          </LinkBotao>
        )}
        <Botao
          tamanho="p"
          icone={Bookmark}
          aria-pressed={salva}
          onClick={() => void acoes.definirStatus(vaga, salva ? 'visualizada' : 'salva')}
        >
          {salva ? 'Salva' : 'Salvar'}
        </Botao>
      </>
    );
  }

  let conteudo: ReactNode;
  if (resumo.recomendadas.length > 0) {
    conteudo = (
      <ul className="space-y-3">
        {resumo.recomendadas.map((vaga) => (
          <CartaoDeVaga
            key={vaga.id}
            vaga={vaga}
            momento={tempoRelativo(vaga.vistaPrimeiroEm, agora)}
            acoes={acoesDaVaga(vaga)}
          />
        ))}
      </ul>
    );
  } else if (!resumo.temPerfil) {
    conteudo = (
      <EstadoVazio
        compacto
        icone={Target}
        titulo="Ainda não sabemos o que procurar"
        acoes={
          <LinkBotao href={enderecoDe('perfil')} variante="primario">
            Definir cargos
          </LinkBotao>
        }
      >
        Informe os cargos que você procura e o app começa a trazer vagas.
      </EstadoVazio>
    );
  } else if (resumo.totalVagas === 0) {
    conteudo = (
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
        {buscando
          ? 'Elas aparecem aqui assim que a busca terminar.'
          : 'Faça a primeira busca para o app trazer as vagas dos cargos que você procura.'}
      </EstadoVazio>
    );
  } else {
    conteudo = (
      <EstadoVazio
        compacto
        icone={Briefcase}
        titulo="Sem recomendações no momento"
        acoes={
          // "Todas" é a lista sem filtro: o que sobrou da última visita à tela de Vagas é limpo.
          <LinkBotao href={enderecoDe('vagas')} variante="primario" onClick={() => prepararFiltroDeVagas({})}>
            Ver todas as vagas
          </LinkBotao>
        }
      >
        Nenhuma vaga se destaca agora. As próximas buscas trazem novidades para cá.
      </EstadoVazio>
    );
  }

  return (
    <Secao
      titulo="Vagas recomendadas"
      apoio={resumo.temCurriculo ? 'As de maior match com o seu currículo.' : 'Carregue seu currículo para ordenar pelas mais compatíveis.'}
      acao={
        resumo.totalVagas > 0 ? (
          <LinkBotao
            href={enderecoDe('vagas')}
            variante="fantasma"
            tamanho="p"
            iconeNoFim={ArrowRight}
            onClick={() => prepararFiltroDeVagas({})}
          >
            Ver todas ({numero(resumo.totalVagas)})
          </LinkBotao>
        ) : undefined
      }
    >
      {conteudo}
    </Secao>
  );
}

// ---------------------------------------------------------------------------
// Tela
// ---------------------------------------------------------------------------

function Carregando() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, indice) => (
          <Esqueleto key={indice} className="h-28" />
        ))}
      </div>
      <EsqueletoDeLista itens={3} altura="h-28" />
    </div>
  );
}

export function Inicio() {
  const { resumo, busca, configuracoes } = useDadosDoApp();
  const agora = useAgora();
  useTelaPronta(!resumo.carregando && !busca.carregando);

  const dados = resumo.dados;
  const estado = busca.dados;

  let conteudo: ReactNode;
  if (resumo.carregando || busca.carregando) {
    conteudo = <Carregando />;
  } else if (!dados) {
    conteudo = <AvisoDeErro mensagem={resumo.erro ?? 'Não foi possível carregar o resumo.'} aoTentarDeNovo={resumo.recarregar} />;
  } else {
    conteudo = (
      <div className="space-y-7">
        {estado && <AndamentoDaBusca estado={estado} />}
        <Indicadores resumo={dados} limiteAlerta={configuracoes.limiteAlerta} />
        <ProximosPassos resumo={dados} />
        <FontesNovas resumo={dados} />

        <div className="grid gap-7 @3xl:grid-cols-[minmax(0,1fr)_17.5rem]">
          <Recomendadas resumo={dados} estado={estado} />
          {/* Ao lado das vagas quando há largura; abaixo delas, em duas colunas, quando não há. */}
          <div className="grid content-start gap-7 @xl:grid-cols-2 @3xl:grid-cols-1">
            {estado ? (
              <>
                <Plataformas estado={estado} />
                <UltimaBusca estado={estado} agora={agora} buscaManual={configuracoes.frequencia === 'manual'} />
              </>
            ) : (
              <AvisoDeErro
                mensagem={busca.erro ?? 'Não foi possível carregar o estado das buscas.'}
                aoTentarDeNovo={busca.recarregar}
              />
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <Tela titulo="Início" apoio={`${saudacao(agora)}! Veja o que o JobHunter encontrou para você.`}>
      {conteudo}
    </Tela>
  );
}
