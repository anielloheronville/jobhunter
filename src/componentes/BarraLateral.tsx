// Barra lateral fixa: marca, navegação entre as telas (com o botão de bloquear, quando o app
// tem senha) e, no rodapé, a versão nova pronta para instalar, quando há uma, e o estado das buscas.

import {
  Bell,
  Briefcase,
  ChartColumn,
  Clock,
  FileText,
  Hand,
  House,
  LoaderCircle,
  Lock,
  Radar,
  RefreshCw,
  RotateCw,
  Settings,
  Target,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Rota } from '../../core/dominio.ts';
import { bloquearApp } from '../nucleo/acesso.ts';
import { useInstalarAtualizacao } from '../nucleo/atualizacao.ts';
import { useAvisar } from '../nucleo/avisos.tsx';
import { useDadosDoApp } from '../nucleo/dadosDoApp.tsx';
import { enderecoDe } from '../nucleo/rotas.ts';
import { useAgora } from '../nucleo/useAgora.ts';
import { motivoDaBuscaSemConsulta, tempoAte, tempoRelativoEmFrase } from '../textos.ts';
import { Botao } from './Botao.tsx';

interface ItemDeNavegacao {
  rota: Rota;
  rotulo: string;
  icone: LucideIcon;
}

const ACOMPANHAR: ItemDeNavegacao[] = [
  { rota: 'inicio', rotulo: 'Início', icone: House },
  { rota: 'alertas', rotulo: 'Alertas', icone: Bell },
  { rota: 'vagas', rotulo: 'Vagas', icone: Briefcase },
  { rota: 'gaps', rotulo: 'Análise de Gaps', icone: ChartColumn },
];

const MEU_PERFIL: ItemDeNavegacao[] = [
  { rota: 'curriculo', rotulo: 'Meu Currículo', icone: FileText },
  { rota: 'perfil', rotulo: 'Vagas em Vista', icone: Target },
];

const AJUSTES: ItemDeNavegacao[] = [{ rota: 'configuracoes', rotulo: 'Configurações', icone: Settings }];

/** Marca do app, com a versão instalada: na barra lateral, na tela de senha, no primeiro uso e na abertura. */
export function Marca({ tamanho = 'm' }: { tamanho?: 'm' | 'g' }) {
  const grande = tamanho === 'g';
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <span
        className={`inline-flex items-center justify-center bg-destaque text-sobre-destaque ${
          grande ? 'size-11 rounded-xl' : 'size-8 rounded-lg'
        }`}
      >
        <Radar size={grande ? 24 : 18} aria-hidden="true" />
      </span>
      <span className="text-left">
        <span
          className={`block font-titulo leading-tight font-semibold tracking-tight text-texto ${grande ? 'text-2xl' : 'text-base'}`}
        >
          JobHunter
        </span>
        <span className={`block leading-tight text-texto-suave tabular-nums ${grande ? 'text-xs' : 'text-[11px]'}`}>
          Versão {__VERSAO_DO_APP__}
        </span>
      </span>
    </span>
  );
}

function LinkDeNavegacao({ item, ativo, contador = 0 }: { item: ItemDeNavegacao; ativo: boolean; contador?: number }) {
  const Icone = item.icone;
  return (
    <li>
      <a
        href={enderecoDe(item.rota)}
        aria-current={ativo ? 'page' : undefined}
        className={`group flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium transition-colors duration-150 select-none ${
          ativo
            ? 'bg-superficie text-texto shadow-xs ring-1 ring-borda'
            : 'text-texto-suave hover:bg-realce-forte/60 hover:text-texto'
        }`}
      >
        <Icone
          size={17}
          aria-hidden="true"
          className={`shrink-0 ${ativo ? 'text-destaque' : 'text-texto-apagado group-hover:text-texto-suave'}`}
        />
        <span className="min-w-0 flex-1 truncate">{item.rotulo}</span>
        {contador > 0 && (
          <>
            <span
              aria-hidden="true"
              className="min-w-5 rounded-full bg-destaque px-1.5 text-center text-[11px] leading-5 font-semibold text-sobre-destaque tabular-nums"
            >
              {contador > 99 ? '99+' : contador}
            </span>
            <span className="sr-only">, {contador === 1 ? '1 não lido' : `${contador} não lidos`}</span>
          </>
        )}
      </a>
    </li>
  );
}

function GrupoDeNavegacao({
  titulo,
  itens,
  rotaAtual,
  naoLidos,
  compacto,
  children,
}: {
  titulo?: string;
  itens: ItemDeNavegacao[];
  rotaAtual: Rota;
  naoLidos: number;
  /** Em janelas baixas, esconde o título do grupo para os itens caberem. */
  compacto: boolean;
  /** Itens a mais no fim do grupo, que não levam a uma tela (cada um em seu `<li>`). */
  children?: ReactNode;
}) {
  return (
    <div>
      {titulo && (
        <p
          className={`px-2.5 pb-1.5 text-[11px] font-semibold tracking-wider text-texto-apagado uppercase ${compacto ? 'baixa:sr-only' : ''}`}
        >
          {titulo}
        </p>
      )}
      <ul className="space-y-0.5">
        {itens.map((item) => (
          <LinkDeNavegacao
            key={item.rota}
            item={item}
            ativo={item.rota === rotaAtual}
            contador={item.rota === 'alertas' ? naoLidos : 0}
          />
        ))}
        {children}
      </ul>
    </div>
  );
}

/** Rodapé da barra: o que o app está fazendo agora e o botão para buscar na hora. */
function EstadoDaBusca() {
  const { busca, configuracoes, iniciarBusca, iniciandoBusca } = useDadosDoApp();
  const agora = useAgora();
  const estado = busca.dados;
  const emAndamento = estado?.emAndamento ?? false;

  let Icone: LucideIcon = Clock;
  let titulo = 'Buscas automáticas';
  let detalhe = 'Carregando…';

  if (emAndamento) {
    Icone = LoaderCircle;
    titulo = 'Buscando vagas…';
    detalhe = estado?.etapa ?? 'Isso pode levar alguns minutos.';
  } else if (estado) {
    const { ultima } = estado;
    if (!ultima) {
      detalhe = 'Nenhuma busca feita ainda';
    } else if (ultima.resultado === 'sem-conexao' || ultima.resultado === 'sem-resposta' || ultima.resultado === 'sem-plataforma') {
      // A tentativa não consultou nenhuma plataforma: não é mostrada como busca feita.
      const motivo = motivoDaBuscaSemConsulta(estado) ?? 'nada consultado';
      detalhe = `Última tentativa ${tempoRelativoEmFrase(ultima.fim, agora)}: ${motivo}`;
    } else {
      detalhe = `Última busca ${tempoRelativoEmFrase(ultima.fim, agora)}`;
    }
    if (estado.proximaEm) {
      titulo = `Próxima busca ${tempoAte(estado.proximaEm, agora)}`;
    } else if (configuracoes.frequencia === 'manual') {
      Icone = Hand;
      titulo = 'Busca manual';
    } else {
      // Sem cargos definidos o app não agenda buscas, mesmo com a frequência automática.
      titulo = 'Buscas em espera';
      detalhe = 'Defina os cargos que você procura';
    }
  } else if (busca.erro) {
    detalhe = 'Estado indisponível';
  }

  return (
    <div className="rounded-xl border border-borda bg-superficie p-3">
      <div className="flex items-start gap-2.5">
        <Icone
          size={16}
          aria-hidden="true"
          className={`mt-0.5 shrink-0 ${emAndamento ? 'animate-spin text-destaque' : 'text-texto-apagado'}`}
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs leading-5 font-semibold text-balance text-texto">{titulo}</p>
          {/* Só a etapa da busca é anunciada; a contagem de minutos mudaria a todo instante. */}
          <p className="text-xs break-words text-texto-suave" aria-live={emAndamento ? 'polite' : 'off'}>
            {detalhe}
          </p>
        </div>
      </div>
      <Botao
        variante="primario"
        tamanho="p"
        icone={RefreshCw}
        className="mt-3 w-full"
        carregando={iniciandoBusca}
        disabled={emAndamento}
        onClick={iniciarBusca}
      >
        {emAndamento ? 'Buscando…' : 'Buscar agora'}
      </Botao>
    </div>
  );
}

/** Aparece quando uma versão nova já foi baixada: reiniciar é tudo o que falta. */
function AtualizacaoPronta() {
  const { atualizacao } = useDadosDoApp();
  const { instalar, instalando } = useInstalarAtualizacao();
  const estado = atualizacao.dados;
  const aparece = estado?.situacao === 'pronta' || estado?.situacao === 'instalando';

  // A região existe sempre, para os leitores de tela anunciarem o cartão quando ele chega.
  return (
    <div role="status">
      {aparece && (
        // Em janelas baixas fica só o botão, para o cartão não esconder os itens do menu.
        <div className="mb-3 rounded-xl border border-destaque-borda bg-destaque-suave p-3 baixa:border-0 baixa:bg-transparent baixa:p-0">
          <p className="text-xs leading-5 font-semibold text-texto baixa:sr-only">Atualização pronta</p>
          <p className="text-xs text-texto-suave baixa:sr-only">Versão {estado.versaoNova}</p>
          {estado.erro && <p className="mt-1 text-xs break-words text-perigo baixa:sr-only">{estado.erro}</p>}
          <Botao
            variante="primario"
            tamanho="p"
            icone={RotateCw}
            title={`Atualização pronta: versão ${estado.versaoNova}`}
            className="mt-2.5 w-full baixa:mt-0"
            carregando={instalando || estado.situacao === 'instalando'}
            onClick={instalar}
          >
            Reiniciar e atualizar
          </Botao>
        </div>
      )}
    </div>
  );
}

/**
 * Bloqueia o app na hora. Tem a aparência dos itens de navegação, mas é um botão: não leva a
 * uma tela, e a janela inteira é trocada pelo pedido de senha.
 */
function BotaoDeBloquear() {
  const avisar = useAvisar();

  function bloquear() {
    // Quando dá certo não há o que fazer aqui: o processo principal recarrega a janela.
    bloquearApp().catch(() => avisar({ tipo: 'erro', mensagem: 'Não foi possível bloquear o app. Tente de novo.' }));
  }

  return (
    <li>
      <button
        type="button"
        title="Fecha o que está na tela e pede a senha para voltar"
        onClick={bloquear}
        className="group flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-medium text-texto-suave transition-colors duration-150 select-none hover:bg-realce-forte/60 hover:text-texto"
      >
        <Lock size={17} aria-hidden="true" className="shrink-0 text-texto-apagado group-hover:text-texto-suave" />
        <span className="min-w-0 flex-1 truncate">Bloquear</span>
      </button>
    </li>
  );
}

export function BarraLateral({ rotaAtual }: { rotaAtual: Rota }) {
  const { resumo, acesso, atualizacao } = useDadosDoApp();
  const situacao = atualizacao.dados?.situacao;
  // Com o botão da atualização no rodapé, sobra menos altura para o menu.
  const compacto = situacao === 'pronta' || situacao === 'instalando';
  const comuns = { rotaAtual, naoLidos: resumo.dados?.alertasNaoLidos ?? 0, compacto };

  return (
    <aside className="flex w-58 shrink-0 flex-col border-r border-borda bg-lateral">
      <div className="flex h-16 shrink-0 items-center px-4">
        <Marca />
      </div>

      <nav
        aria-label="Telas do app"
        className={`min-h-0 flex-1 space-y-5 overflow-y-auto px-3 py-2 ${compacto ? 'baixa:space-y-3' : ''}`}
      >
        <GrupoDeNavegacao itens={ACOMPANHAR} {...comuns} />
        <GrupoDeNavegacao titulo="Meu perfil" itens={MEU_PERFIL} {...comuns} />
        <GrupoDeNavegacao titulo="Ajustes" itens={AJUSTES} {...comuns}>
          {/* Só existe o que bloquear quando há senha. */}
          {acesso.temSenha && <BotaoDeBloquear />}
        </GrupoDeNavegacao>
      </nav>

      <div className="shrink-0 p-3">
        <AtualizacaoPronta />
        <EstadoDaBusca />
      </div>
    </aside>
  );
}
