// Campo de etiquetas digitadas: a pessoa escreve, aperta Enter (ou vírgula) e o texto vira
// uma etiqueta que pode ser removida. Usado para cargos e palavras do perfil de busca.

import { Plus, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { ClipboardEvent, KeyboardEvent } from 'react';
import { normalizar } from '../textos.ts';
import { Botao } from './Botao.tsx';

const TAMANHO_MAXIMO_DA_ETIQUETA = 60;

/** Limpa o texto digitado; devolve `null` quando não sobra nada. */
function prepararEtiqueta(texto: string): string | null {
  const limpo = texto.replace(/\s+/g, ' ').trim().slice(0, TAMANHO_MAXIMO_DA_ETIQUETA).trim();
  return limpo === '' ? null : limpo;
}

/**
 * Junta etiquetas novas às existentes, ignorando repetições (sem diferenciar maiúsculas
 * nem acentos) e respeitando o limite de itens.
 */
export function juntarEtiquetas(atuais: readonly string[], novas: readonly string[], maximo = 20): string[] {
  const resultado = [...atuais];
  const presentes = new Set(resultado.map(normalizar));
  for (const nova of novas) {
    const pronta = prepararEtiqueta(nova);
    if (!pronta || presentes.has(normalizar(pronta)) || resultado.length >= maximo) continue;
    presentes.add(normalizar(pronta));
    resultado.push(pronta);
  }
  return resultado;
}

interface Propriedades {
  /** Título do campo, exibido acima dele. */
  rotulo: string;
  /** Frase de apoio, exibida abaixo do título. */
  ajuda?: string;
  valores: readonly string[];
  aoMudar: (valores: string[]) => void;
  /** Exemplo exibido enquanto o campo está vazio. */
  exemplo?: string;
  /** Texto ainda não transformado em etiqueta. Informe junto com `aoMudarRascunho` para controlar de fora. */
  rascunho?: string;
  aoMudarRascunho?: (texto: string) => void;
  maximo?: number;
  autoFocus?: boolean;
  /** Mensagem de erro exibida abaixo do campo. */
  erro?: string | null;
  /**
   * Etiquetas a oferecer com um clique, a partir das que já estão no campo (o texto ainda não
   * confirmado também conta). Só aparecem as que cabem no limite.
   */
  sugerir?: (valores: readonly string[]) => readonly string[];
  /** Frase que apresenta as sugestões. */
  conviteDasSugestoes?: string;
}

export function CampoDeEtiquetas({
  rotulo,
  ajuda,
  valores,
  aoMudar,
  exemplo,
  rascunho,
  aoMudarRascunho,
  maximo = 20,
  autoFocus = false,
  erro = null,
  sugerir,
  conviteDasSugestoes = 'Adicione também:',
}: Propriedades) {
  const id = useId();
  const entrada = useRef<HTMLInputElement>(null);
  const [rascunhoInterno, setRascunhoInterno] = useState('');
  const [anuncio, setAnuncio] = useState('');

  const texto = rascunho ?? rascunhoInterno;
  const definirTexto = (novo: string) => {
    if (rascunho === undefined) setRascunhoInterno(novo);
    aoMudarRascunho?.(novo);
  };

  const cheio = valores.length >= maximo;
  const comRascunho = juntarEtiquetas(valores, [texto], maximo);
  const sugestoes = sugerir ? sugerir(comRascunho).slice(0, maximo - comRascunho.length) : [];

  function adicionar(candidatas: string[]) {
    const atualizados = juntarEtiquetas(valores, candidatas, maximo);
    const acrescentadas = atualizados.slice(valores.length);
    if (acrescentadas.length > 0) {
      aoMudar(atualizados);
      setAnuncio(`${acrescentadas.join(', ')}: adicionado.`);
    }
    definirTexto('');
  }

  function remover(indice: number) {
    const removida = valores[indice];
    aoMudar(valores.filter((_, posicao) => posicao !== indice));
    setAnuncio(`${removida}: removido.`);
    entrada.current?.focus();
  }

  function aceitarSugestao(sugestao: string) {
    // O que ainda estava sendo digitado gerou a sugestão: entra junto, antes dela.
    adicionar([texto, sugestao]);
    entrada.current?.focus();
  }

  function aoTeclar(evento: KeyboardEvent<HTMLInputElement>) {
    if (evento.key === 'Enter' || evento.key === ',' || evento.key === ';') {
      // Enter com o campo vazio segue o comportamento normal (por exemplo, enviar o formulário).
      if (texto.trim() === '' && evento.key === 'Enter') return;
      evento.preventDefault();
      adicionar([texto]);
    } else if (evento.key === 'Backspace' && !evento.repeat && texto === '' && valores.length > 0) {
      // Só um toque novo, com o campo já vazio, remove a última etiqueta. A tecla segurada para
      // apagar o texto continua se repetindo depois que ele acaba, e não pode levar as etiquetas junto.
      evento.preventDefault();
      remover(valores.length - 1);
    }
  }

  function aoColar(evento: ClipboardEvent<HTMLInputElement>) {
    const colado = evento.clipboardData.getData('text');
    if (!/[,;\n]/.test(colado)) return;
    evento.preventDefault();
    adicionar(`${texto}${colado}`.split(/[,;\n]+/));
  }

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-texto">
        {rotulo}
      </label>
      {ajuda && (
        <p id={`${id}-ajuda`} className="mt-0.5 text-sm text-texto-suave">
          {ajuda}
        </p>
      )}

      {/* Clicar em qualquer ponto da moldura leva o cursor ao campo de digitação. */}
      <div
        onMouseDown={(evento) => {
          if (evento.target === evento.currentTarget) {
            evento.preventDefault();
            entrada.current?.focus();
          }
        }}
        className={`mt-2 flex min-h-11 cursor-text flex-wrap items-center gap-1.5 rounded-lg border bg-superficie p-1.5 transition-colors focus-within:border-destaque focus-within:outline-2 focus-within:outline-offset-0 focus-within:outline-destaque/40 ${
          erro ? 'border-perigo' : 'border-borda-controle hover:border-texto-apagado'
        }`}
      >
        <ul className="contents">
          {valores.map((valor, indice) => (
            <li
              key={valor}
              className="inline-flex max-w-full items-center gap-0.5 rounded-md bg-destaque-suave py-0.5 pr-0.5 pl-2 text-sm font-medium text-destaque"
            >
              <span className="truncate">{valor}</span>
              <button
                type="button"
                aria-label={`Remover ${valor}`}
                onClick={() => remover(indice)}
                className="inline-flex size-5 shrink-0 items-center justify-center rounded hover:bg-destaque-borda/60"
              >
                <X size={12} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        <input
          ref={entrada}
          id={id}
          type="text"
          value={texto}
          maxLength={TAMANHO_MAXIMO_DA_ETIQUETA}
          disabled={cheio}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          placeholder={cheio ? 'Limite atingido' : valores.length === 0 ? exemplo : 'Adicionar outro…'}
          aria-describedby={[ajuda ? `${id}-ajuda` : '', erro ? `${id}-erro` : ''].filter(Boolean).join(' ') || undefined}
          aria-invalid={erro ? true : undefined}
          onChange={(evento) => definirTexto(evento.target.value)}
          onKeyDown={aoTeclar}
          onPaste={aoColar}
          onBlur={() => {
            if (texto.trim() !== '') adicionar([texto]);
          }}
          className="h-7 min-w-36 flex-1 bg-transparent px-1.5 text-sm text-texto outline-none disabled:cursor-not-allowed"
        />
      </div>

      <div className="mt-1.5 flex items-start justify-between gap-3 text-xs">
        {erro ? (
          <p id={`${id}-erro`} role="alert" className="text-perigo">
            {erro}
          </p>
        ) : (
          <p className="text-texto-apagado">
            {cheio
              ? `Limite de ${maximo} itens atingido. Remova um para adicionar outro.`
              : 'Pressione Enter ou vírgula para adicionar.'}
          </p>
        )}
      </div>

      {/* Sempre na página, para o leitor de tela anunciar as sugestões quando elas aparecem. */}
      {sugerir && (
        <div aria-live="polite">
          {sugestoes.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <p className="text-sm text-texto-suave">{conviteDasSugestoes}</p>
              {sugestoes.map((sugestao) => (
                <Botao
                  key={sugestao}
                  tamanho="p"
                  variante="suave"
                  icone={Plus}
                  aria-label={`Adicionar ${sugestao}`}
                  // Sem isto, o campo perderia o foco no aperto do botão, o texto digitado viraria
                  // etiqueta e a tela poderia se mexer antes do clique terminar.
                  onMouseDown={(evento) => evento.preventDefault()}
                  onClick={() => aceitarSugestao(sugestao)}
                >
                  {sugestao}
                </Botao>
              ))}
            </div>
          )}
        </div>
      )}

      <span className="sr-only" aria-live="polite">
        {anuncio}
      </span>
    </div>
  );
}
