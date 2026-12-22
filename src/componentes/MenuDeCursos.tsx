// Acesso a cursos para uma competência que falta. O app só monta a busca e abre o
// navegador (Google, YouTube, Coursera ou Udemy); não coleta nada desses sites.

import { BookOpen, ChevronDown, CirclePlay, ExternalLink, GraduationCap, Search } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { FonteDeCursos } from '../../core/dominio.ts';
import { useAbrirCursos } from '../nucleo/acoesDeVaga.ts';
import { LISTA_DE_FONTES, NOME_DA_FONTE } from '../textos.ts';

const ICONE_DA_FONTE: Record<FonteDeCursos, LucideIcon> = {
  google: Search,
  youtube: CirclePlay,
  coursera: GraduationCap,
  udemy: BookOpen,
};

const DESCRICAO_DA_FONTE: Record<FonteDeCursos, string> = {
  google: 'Busca geral por cursos',
  youtube: 'Aulas em vídeo gratuitas',
  coursera: 'Cursos de universidades',
  udemy: 'Cursos práticos',
};

const LARGURA_DO_MENU = 248;
const MARGEM_DA_JANELA = 12;
const DISTANCIA_DO_BOTAO = 6;

interface PropriedadesDoMenu {
  competencia: string;
  /** Texto do botão. O nome da competência entra só no nome acessível. */
  rotulo?: string;
}

/** Botão que abre um pequeno menu com as fontes de cursos. */
export function MenuDeCursos({ competencia, rotulo = 'Buscar cursos' }: PropriedadesDoMenu) {
  const id = useId();
  const botao = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [aberto, setAberto] = useState(false);
  const [posicao, setPosicao] = useState<{ top: number; left: number } | null>(null);
  const abrirCursos = useAbrirCursos();

  function fechar(devolverFoco: boolean) {
    setAberto(false);
    setPosicao(null);
    if (devolverFoco) botao.current?.focus();
  }

  // O menu fica "fixo" na janela, fora do fluxo da página, para não ser cortado pelas áreas
  // com rolagem. A posição é calculada a partir do botão, depois de o menu ser medido.
  useLayoutEffect(() => {
    if (!aberto || !botao.current || !menu.current) return;
    const ancora = botao.current.getBoundingClientRect();
    const altura = menu.current.offsetHeight;
    const cabeAbaixo = ancora.bottom + DISTANCIA_DO_BOTAO + altura <= window.innerHeight - MARGEM_DA_JANELA;
    const top = cabeAbaixo
      ? ancora.bottom + DISTANCIA_DO_BOTAO
      : Math.max(MARGEM_DA_JANELA, ancora.top - DISTANCIA_DO_BOTAO - altura);
    const left = Math.max(
      MARGEM_DA_JANELA,
      Math.min(ancora.right - LARGURA_DO_MENU, window.innerWidth - LARGURA_DO_MENU - MARGEM_DA_JANELA),
    );
    setPosicao({ top, left });
  }, [aberto]);

  // O foco vai para a primeira opção assim que o menu aparece já no lugar certo.
  const posicionado = aberto && posicao !== null;
  useEffect(() => {
    if (posicionado) menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [posicionado]);

  useEffect(() => {
    if (!aberto) return undefined;

    const fecharSemFoco = () => {
      setAberto(false);
      setPosicao(null);
    };
    const aoApontarFora = (evento: PointerEvent) => {
      const alvo = evento.target;
      if (!(alvo instanceof Node)) return;
      if (menu.current?.contains(alvo) || botao.current?.contains(alvo)) return;
      fecharSemFoco();
    };
    // Rolar ou redimensionar tiraria o menu de perto do botão; nesses casos ele fecha.
    const aoMoverAPagina = (evento: Event) => {
      if (evento.target instanceof Node && menu.current?.contains(evento.target)) return;
      fecharSemFoco();
    };

    document.addEventListener('pointerdown', aoApontarFora, true);
    window.addEventListener('scroll', aoMoverAPagina, true);
    window.addEventListener('resize', aoMoverAPagina);
    return () => {
      document.removeEventListener('pointerdown', aoApontarFora, true);
      window.removeEventListener('scroll', aoMoverAPagina, true);
      window.removeEventListener('resize', aoMoverAPagina);
    };
  }, [aberto]);

  function aoTeclarNoMenu(evento: KeyboardEvent<HTMLDivElement>) {
    const itens = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const atual = itens.findIndex((item) => item === document.activeElement);
    const focar = (indice: number) => itens[(indice + itens.length) % itens.length]?.focus();

    switch (evento.key) {
      case 'Escape':
        evento.preventDefault();
        evento.stopPropagation();
        fechar(true);
        break;
      case 'ArrowDown':
        evento.preventDefault();
        focar(atual + 1);
        break;
      case 'ArrowUp':
        evento.preventDefault();
        focar(atual - 1);
        break;
      case 'Home':
        evento.preventDefault();
        focar(0);
        break;
      case 'End':
        evento.preventDefault();
        focar(itens.length - 1);
        break;
      case 'Tab':
        // O menu é desenhado no fim da página; se ele apenas sumisse, o foco recomeçaria do
        // início da janela. O foco volta ao botão agora, antes de o navegador tratar a tecla
        // (sem `preventDefault`), e assim Tab ou Shift+Tab seguem a partir do botão.
        fechar(true);
        break;
    }
  }

  const painel = (
    <div
      ref={menu}
      id={id}
      role="menu"
      aria-label={`Onde buscar cursos de ${competencia}`}
      onKeyDown={aoTeclarNoMenu}
      style={{
        width: LARGURA_DO_MENU,
        top: posicao?.top ?? 0,
        left: posicao?.left ?? 0,
        visibility: posicao ? 'visible' : 'hidden',
      }}
      className="fixed z-40 rounded-xl border border-borda bg-elevada p-1 shadow-flutuante"
    >
      <p className="truncate px-2.5 pt-1.5 pb-1 text-xs text-texto-apagado">
        Cursos de <span className="font-semibold text-texto-suave">{competencia}</span>
      </p>
      {LISTA_DE_FONTES.map((fonte) => {
        const Icone = ICONE_DA_FONTE[fonte];
        return (
          <button
            key={fonte}
            type="button"
            role="menuitem"
            onClick={() => {
              abrirCursos(competencia, fonte);
              fechar(true);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-realce focus-visible:bg-realce"
          >
            <Icone size={16} className="shrink-0 text-texto-apagado" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-texto">{NOME_DA_FONTE[fonte]}</span>
              <span className="block text-xs text-texto-apagado">{DESCRICAO_DA_FONTE[fonte]}</span>
            </span>
            <ExternalLink size={13} className="shrink-0 text-texto-apagado" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      <button
        ref={botao}
        type="button"
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-controls={aberto ? id : undefined}
        aria-label={`${rotulo} de ${competencia}`}
        onClick={() => (aberto ? fechar(false) : setAberto(true))}
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-borda-forte bg-superficie px-2.5 text-xs font-medium whitespace-nowrap text-texto transition-colors select-none hover:bg-realce"
      >
        <GraduationCap size={14} className="text-destaque" aria-hidden="true" />
        {rotulo}
        <ChevronDown size={13} className="text-texto-apagado" aria-hidden="true" />
      </button>

      {/* O menu é desenhado direto no corpo da página, para nenhum elemento em volta interferir na posição. */}
      {aberto && createPortal(painel, document.body)}
    </>
  );
}

/** As quatro fontes lado a lado, para onde há espaço (tela de Análise de Gaps). */
export function LinksDeCursos({ competencia }: { competencia: string }) {
  const abrirCursos = useAbrirCursos();
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={`Buscar cursos de ${competencia}`}>
      {LISTA_DE_FONTES.map((fonte) => {
        const Icone = ICONE_DA_FONTE[fonte];
        return (
          <li key={fonte}>
            <button
              type="button"
              aria-label={`Buscar cursos de ${competencia} no site ${NOME_DA_FONTE[fonte]} (abre o navegador)`}
              onClick={() => abrirCursos(competencia, fonte)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-borda-forte bg-superficie px-2.5 text-xs font-medium whitespace-nowrap text-texto transition-colors select-none hover:border-destaque hover:text-destaque"
            >
              <Icone size={14} aria-hidden="true" />
              {NOME_DA_FONTE[fonte]}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
