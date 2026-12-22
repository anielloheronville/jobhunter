// Campo para adicionar uma competência ao currículo, com sugestões enquanto a pessoa digita.
// Segue o padrão de "caixa de combinação": setas percorrem as sugestões, Enter escolhe, Esc fecha.

import { Plus } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { normalizar } from '../textos.ts';
import { Botao } from './Botao.tsx';
import { CLASSES_DO_CAMPO } from './Controles.tsx';

const ESPERA_ANTES_DE_SUGERIR_MS = 150;

const FALHA_SEM_EXPLICACAO = 'Não foi possível adicionar esta competência. Tente de novo.';

interface Propriedades {
  /**
   * Adiciona a competência. Devolve `true` quando deu certo; o campo só é limpo nesse caso.
   * Quando não deu, devolve a explicação para mostrar junto do campo (ou `false`, se quem
   * chamou já avisou a pessoa de outro jeito).
   */
  aoAdicionar: (rotulo: string) => Promise<boolean | string>;
  /** Competências que a pessoa já tem, para não sugerir de novo. */
  jaAdicionadas: readonly string[];
  rotulo?: string;
}

export function CampoDeCompetencia({ aoAdicionar, jaAdicionadas, rotulo = 'Adicionar competência' }: Propriedades) {
  const id = useId();
  const idDaLista = `${id}-sugestoes`;
  const entrada = useRef<HTMLInputElement>(null);
  const [texto, setTexto] = useState('');
  const [recebidas, setRecebidas] = useState<string[]>([]);
  const [aberta, setAberta] = useState(false);
  const [ativa, setAtiva] = useState(-1);
  const [enviando, setEnviando] = useState(false);
  /** Por que a última tentativa não deu certo. Some quando a pessoa muda o texto. */
  const [erro, setErro] = useState<string | null>(null);

  const termo = texto.trim();
  const presentes = new Set(jaAdicionadas.map(normalizar));
  const repetida = termo !== '' && presentes.has(normalizar(termo));
  const sugestoes = recebidas.filter((item) => !presentes.has(normalizar(item)));
  const listaVisivel = aberta && sugestoes.length > 0;

  // Busca as sugestões um instante depois de a pessoa parar de digitar.
  useEffect(() => {
    if (termo.length < 2) {
      setRecebidas([]);
      return undefined;
    }
    let valido = true;
    const temporizador = window.setTimeout(() => {
      window.jobhunter.sugerirCompetencias(termo).then(
        (lista) => {
          if (!valido) return;
          setRecebidas(lista);
          setAtiva(-1);
        },
        () => {
          // Sem sugestões a pessoa ainda pode escrever o nome completo.
          if (valido) setRecebidas([]);
        },
      );
    }, ESPERA_ANTES_DE_SUGERIR_MS);
    return () => {
      valido = false;
      window.clearTimeout(temporizador);
    };
  }, [termo]);

  async function adicionar(valor: string) {
    const limpo = valor.trim();
    if (limpo === '' || enviando) return;
    setEnviando(true);
    setErro(null);
    setAberta(false);
    setAtiva(-1);
    let resultado: boolean | string;
    try {
      resultado = await aoAdicionar(limpo);
    } catch {
      // Nenhuma falha fica em silêncio: sem explicação de quem chamou, vale a mensagem geral.
      resultado = FALHA_SEM_EXPLICACAO;
    }
    if (resultado === true) {
      setTexto('');
      setRecebidas([]);
    } else if (typeof resultado === 'string') {
      // O texto continua no campo, para a pessoa corrigir.
      setErro(resultado);
    }
    setEnviando(false);
    entrada.current?.focus();
    // Vindo do botão, o foco volta ao campo e reabriria as sugestões em cima da explicação do erro.
    // A lista fica fechada e reabre quando a pessoa voltar a digitar.
    if (resultado !== true) setAberta(false);
  }

  function aoTeclar(evento: KeyboardEvent<HTMLInputElement>) {
    if (evento.key === 'ArrowDown') {
      if (sugestoes.length === 0) return;
      evento.preventDefault();
      setAberta(true);
      setAtiva((atual) => (atual + 1) % sugestoes.length);
    } else if (evento.key === 'ArrowUp') {
      if (sugestoes.length === 0) return;
      evento.preventDefault();
      setAberta(true);
      setAtiva((atual) => (atual <= 0 ? sugestoes.length - 1 : atual - 1));
    } else if (evento.key === 'Enter') {
      evento.preventDefault();
      const escolhida = listaVisivel && ativa >= 0 ? sugestoes[ativa] : undefined;
      if (escolhida !== undefined) void adicionar(escolhida);
      else if (!repetida) void adicionar(texto);
    } else if (evento.key === 'Escape' && listaVisivel) {
      evento.preventDefault();
      setAberta(false);
      setAtiva(-1);
    }
  }

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-texto">
        {rotulo}
      </label>
      <div className="mt-2 flex items-start gap-2">
        <div className="relative min-w-0 flex-1">
          <input
            ref={entrada}
            id={id}
            type="text"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={listaVisivel}
            aria-controls={idDaLista}
            aria-activedescendant={listaVisivel && ativa >= 0 ? `${id}-opcao-${ativa}` : undefined}
            aria-describedby={`${id}-ajuda`}
            aria-invalid={erro !== null && !repetida ? true : undefined}
            autoComplete="off"
            spellCheck={false}
            maxLength={60}
            value={texto}
            placeholder="Ex.: Excel, Atendimento ao cliente, Python"
            onChange={(evento) => {
              setTexto(evento.target.value);
              setErro(null);
              setAberta(true);
            }}
            onFocus={() => setAberta(true)}
            onBlur={() => setAberta(false)}
            onKeyDown={aoTeclar}
            className={`${CLASSES_DO_CAMPO} w-full`}
          />
          <ul
            id={idDaLista}
            role="listbox"
            aria-label="Sugestões de competências"
            hidden={!listaVisivel}
            className="absolute top-full right-0 left-0 z-20 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-borda bg-elevada p-1 shadow-flutuante"
          >
            {sugestoes.map((sugestao, indice) => (
              <li
                key={sugestao}
                id={`${id}-opcao-${indice}`}
                role="option"
                aria-selected={indice === ativa}
                // `mousedown` acontece antes de o campo perder o foco; assim o clique não fecha a lista antes da hora.
                onMouseDown={(evento) => {
                  evento.preventDefault();
                  void adicionar(sugestao);
                }}
                onMouseEnter={() => setAtiva(indice)}
                className={`cursor-pointer rounded-lg px-3 py-2 text-sm ${
                  indice === ativa ? 'bg-destaque-suave text-destaque' : 'text-texto'
                }`}
              >
                {sugestao}
              </li>
            ))}
          </ul>
        </div>
        <Botao
          variante="primario"
          icone={Plus}
          carregando={enviando}
          disabled={termo === '' || repetida}
          onClick={() => void adicionar(texto)}
        >
          Adicionar
        </Botao>
      </div>
      <p
        id={`${id}-ajuda`}
        className={`mt-1.5 text-xs ${repetida ? 'text-atencao' : erro ? 'text-perigo' : 'text-texto-apagado'}`}
        aria-live="polite"
      >
        {repetida
          ? 'Essa competência já está na sua lista.'
          : (erro ?? 'Digite e escolha uma sugestão, ou escreva o nome completo e pressione Enter.')}
      </p>
    </div>
  );
}
