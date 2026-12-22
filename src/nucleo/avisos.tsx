// Avisos rápidos no canto da janela: confirmam uma ação ("Vaga salva") ou explicam uma falha.
//
// Quanto tempo cada um fica na tela:
// - aviso simples some sozinho em poucos segundos;
// - aviso com ação ("Desfazer") fica mais tempo, para dar tempo de ler e de chegar ao botão;
// - aviso de erro só sai pelo botão de fechar, porque costuma ser o único registro da falha.
// O tempo não corre enquanto o ponteiro ou o foco estiver no aviso.
//
// Pelo teclado, F6 leva o foco ao aviso (e de volta); a região também é a primeira parada do Tab.

import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { FocusEvent, ReactNode } from 'react';

export interface Aviso {
  tipo: 'sucesso' | 'erro' | 'info';
  mensagem: string;
  /** Ação opcional oferecida junto do aviso, por exemplo "Desfazer". */
  acao?: { rotulo: string; executar: () => void };
  /**
   * Assunto do aviso, quando só o mais recente interessa (por exemplo, o resultado da busca):
   * um aviso novo tira da tela o anterior de mesma chave.
   */
  chave?: string;
}

interface AvisoNaTela extends Aviso {
  id: number;
}

const DURACAO_MS = 5000;
const DURACAO_COM_ACAO_MS = 15_000;
const MAXIMO_NA_TELA = 3;

/** Tecla que leva o foco ao aviso e, apertada de novo, de volta para onde ele estava. */
const TECLA_DE_ATALHO = 'F6';

/** Quanto tempo o aviso fica na tela; `null` para os que só saem pelo botão de fechar. */
function duracaoDo(aviso: Aviso): number | null {
  if (aviso.tipo === 'erro') return null;
  return aviso.acao ? DURACAO_COM_ACAO_MS : DURACAO_MS;
}

/**
 * Tira os avisos mais antigos quando há muitos na tela. Um erro ainda não fechado não cede o
 * lugar a um aviso passageiro: só sai para dar lugar a outro erro, quando já há erros demais.
 * O aviso mais recente sempre aparece.
 */
function limitar(avisos: AvisoNaTela[]): AvisoNaTela[] {
  if (avisos.length <= MAXIMO_NA_TELA) return avisos;
  const erros = avisos.filter((aviso) => aviso.tipo === 'erro').slice(-MAXIMO_NA_TELA);
  const passageiros = avisos.filter((aviso) => aviso.tipo !== 'erro').slice(-Math.max(1, MAXIMO_NA_TELA - erros.length));
  return avisos.filter((aviso) => erros.includes(aviso) || passageiros.includes(aviso));
}

const Contexto = createContext<(aviso: Aviso) => void>(() => undefined);

/** Devolve a função que mostra um aviso. */
export function useAvisar(): (aviso: Aviso) => void {
  return useContext(Contexto);
}

const APARENCIA = {
  sucesso: { icone: CircleCheck, cor: 'text-sucesso' },
  erro: { icone: CircleAlert, cor: 'text-perigo' },
  info: { icone: Info, cor: 'text-destaque' },
} as const;

interface PropriedadesDoCartao {
  aviso: AvisoNaTela;
  aoFechar: (id: number) => void;
  /** Chamada quando o aviso sai da tela com o foco dentro dele, para o foco voltar ao lugar de antes. */
  aoDevolverFoco: () => void;
  /** É para este aviso que o atalho do teclado leva. */
  alvoDoAtalho: boolean;
  /** A pessoa está usando o teclado: a dica do atalho aparece na tela, e não só para leitores de tela. */
  dicaVisivel: boolean;
}

function CartaoDeAviso({ aviso, aoFechar, aoDevolverFoco, alvoDoAtalho, dicaVisivel }: PropriedadesDoCartao) {
  const { icone: Icone, cor } = APARENCIA[aviso.tipo];
  const duracao = duracaoDo(aviso);
  const cartao = useRef<HTMLDivElement>(null);

  // O tempo não corre enquanto a pessoa está com o ponteiro ou com o foco no aviso; ao sair, recomeça.
  const [comPonteiro, setComPonteiro] = useState(false);
  const [comFoco, setComFoco] = useState(false);
  const pausado = comPonteiro || comFoco;

  useEffect(() => {
    if (duracao === null || pausado) return undefined;
    const temporizador = window.setTimeout(() => aoFechar(aviso.id), duracao);
    return () => window.clearTimeout(temporizador);
  }, [aviso.id, duracao, pausado, aoFechar]);

  function fechar() {
    const comFocoDentro = cartao.current?.contains(document.activeElement) ?? false;
    aoFechar(aviso.id);
    if (comFocoDentro) aoDevolverFoco();
  }

  function aoSairOFoco(evento: FocusEvent<HTMLDivElement>) {
    if (!evento.currentTarget.contains(evento.relatedTarget)) setComFoco(false);
  }

  // A dica só acompanha avisos em que há algo a fazer: acionar a ação ou fechar um erro.
  const temOQueFazer = aviso.acao !== undefined || duracao === null;
  const atalho = alvoDoAtalho ? TECLA_DE_ATALHO : undefined;

  return (
    <div
      ref={cartao}
      role={aviso.tipo === 'erro' ? 'alert' : 'status'}
      data-aviso={aviso.id}
      onMouseEnter={() => setComPonteiro(true)}
      onMouseLeave={() => setComPonteiro(false)}
      onFocus={() => setComFoco(true)}
      onBlur={aoSairOFoco}
      className="pointer-events-auto flex animate-surgir items-start gap-3 rounded-xl border border-borda bg-elevada p-3.5 shadow-flutuante"
    >
      <Icone size={18} className={`mt-px shrink-0 ${cor}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-texto">{aviso.mensagem}</p>
        {/* O texto para leitores de tela nasce com o aviso e não muda mais: mexer no conteúdo de um
            aviso já anunciado faria o leitor de tela repetir o aviso inteiro. Só a versão que
            aparece na tela acompanha o alvo do atalho, e ela fica fora do que o leitor de tela lê. */}
        {temOQueFazer && <p className="sr-only">Pressione {TECLA_DE_ATALHO} para ir aos avisos.</p>}
        {temOQueFazer && alvoDoAtalho && dicaVisivel && (
          <p aria-hidden="true" className="mt-1 text-xs text-texto-apagado">
            Pressione {TECLA_DE_ATALHO} para ir a este aviso.
          </p>
        )}
      </div>
      {aviso.acao && (
        <button
          type="button"
          aria-keyshortcuts={atalho}
          onClick={() => {
            aviso.acao?.executar();
            fechar();
          }}
          className="shrink-0 rounded-md px-1.5 text-sm font-semibold text-destaque hover:underline"
        >
          {aviso.acao.rotulo}
        </button>
      )}
      <button
        type="button"
        aria-label="Fechar aviso"
        aria-keyshortcuts={aviso.acao ? undefined : atalho}
        onClick={fechar}
        className="-mt-0.5 -mr-1 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-texto-apagado hover:bg-realce hover:text-texto"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

export function ProvedorDeAvisos({ children }: { children: ReactNode }) {
  const [avisos, setAvisos] = useState<AvisoNaTela[]>([]);
  const proximoId = useRef(1);

  const avisar = useCallback((aviso: Aviso) => {
    const id = proximoId.current++;
    setAvisos((atuais) => {
      // Como os erros não somem sozinhos, um erro repetido não se acumula: fica só o mais recente.
      // O mesmo vale para avisos de mesma chave.
      const restantes = atuais.filter((anterior) => {
        if (aviso.chave !== undefined && anterior.chave === aviso.chave) return false;
        return !(aviso.tipo === 'erro' && anterior.tipo === 'erro' && !anterior.acao && anterior.mensagem === aviso.mensagem);
      });
      return limitar([...restantes, { ...aviso, id }]);
    });
  }, []);

  const fechar = useCallback((id: number) => {
    setAvisos((atuais) => atuais.filter((aviso) => aviso.id !== id));
  }, []);

  // Onde o foco estava antes de entrar nos avisos: é para lá que ele volta quando o aviso sai da tela.
  const regiao = useRef<HTMLDivElement>(null);
  const focoAnterior = useRef<HTMLElement | null>(null);

  function aoEntrarOFoco(evento: FocusEvent<HTMLDivElement>) {
    const origem = evento.relatedTarget;
    if (origem instanceof Node && evento.currentTarget.contains(origem)) return;
    focoAnterior.current = origem instanceof HTMLElement ? origem : null;
  }

  const devolverFoco = useCallback(() => {
    const destino = focoAnterior.current;
    focoAnterior.current = null;
    if (destino?.isConnected) {
      destino.focus();
    } else if (document.activeElement instanceof HTMLElement && regiao.current?.contains(document.activeElement)) {
      document.activeElement.blur();
    }
  }, []);

  // O atalho leva ao aviso mais recente que tem algo a acionar; sem nenhum assim, ao mais recente.
  const idDoAlvo = (avisos.findLast((aviso) => aviso.acao) ?? avisos.at(-1))?.id;

  useEffect(() => {
    if (idDoAlvo === undefined) return undefined;
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key !== TECLA_DE_ATALHO || evento.ctrlKey || evento.altKey || evento.shiftKey || evento.metaKey) return;
      const area = regiao.current;
      if (!area) return;
      evento.preventDefault();
      if (area.contains(document.activeElement)) {
        devolverFoco();
      } else {
        area.querySelector<HTMLElement>(`[data-aviso="${idDoAlvo}"] button`)?.focus();
      }
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [idDoAlvo, devolverFoco]);

  // A dica do atalho aparece na tela só para quem está usando o teclado; para quem usa o
  // mouse seria ruído. Leitores de tela a recebem sempre.
  const [usandoTeclado, setUsandoTeclado] = useState(false);
  useEffect(() => {
    const comTeclado = () => setUsandoTeclado(true);
    const comPonteiro = () => setUsandoTeclado(false);
    window.addEventListener('keydown', comTeclado, true);
    window.addEventListener('pointerdown', comPonteiro, true);
    return () => {
      window.removeEventListener('keydown', comTeclado, true);
      window.removeEventListener('pointerdown', comPonteiro, true);
    };
  }, []);

  return (
    <Contexto.Provider value={avisar}>
      {/* Antes do conteúdo: continua no canto da janela, mas é a primeira parada do Tab enquanto houver aviso. */}
      <div
        ref={regiao}
        role="region"
        aria-label="Avisos"
        onFocus={aoEntrarOFoco}
        className="pointer-events-none fixed right-5 bottom-5 z-50 flex w-[min(24rem,calc(100vw-2.5rem))] flex-col gap-2"
      >
        {avisos.map((aviso) => (
          <CartaoDeAviso
            key={aviso.id}
            aviso={aviso}
            aoFechar={fechar}
            aoDevolverFoco={devolverFoco}
            alvoDoAtalho={aviso.id === idDoAlvo}
            dicaVisivel={usandoTeclado}
          />
        ))}
      </div>
      {children}
    </Contexto.Provider>
  );
}
