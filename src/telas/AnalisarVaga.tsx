// "Analisar uma vaga": a pessoa cola o texto de um anúncio encontrado em qualquer lugar e o app
// mostra o match e o que falta, como nas vagas que ele mesmo encontra. Ocupa o painel da direita
// da tela de Vagas. Nada é baixado: o link, quando informado, só serve para reabrir o anúncio.

import { ArrowLeft, CircleAlert, ClipboardPaste, FileUp, LockKeyhole } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { ResultadoDaVagaColada } from '../../core/dominio.ts';
import { LIMITES_DA_VAGA_COLADA, problemaDaVagaColada, sugerirTitulo } from '../../core/vagaColada.ts';
import type { ProblemaDaVagaColada } from '../../core/vagaColada.ts';
import { Botao, LinkBotao } from '../componentes/Botao.tsx';
import { CLASSES_DO_CAMPO } from '../componentes/Controles.tsx';
import { Cartao } from '../componentes/Estados.tsx';
import { useAvisar } from '../nucleo/avisos.tsx';
import { useDadosDoApp } from '../nucleo/dadosDoApp.tsx';
import { enderecoDe, navegar } from '../nucleo/rotas.ts';
import { numero } from '../textos.ts';
import { guardarRascunhoDaVagaColada, RASCUNHO_VAZIO, rascunhoDaVagaColada } from './rascunhoDaVagaColada.ts';
import type { RascunhoDaVagaColada } from './rascunhoDaVagaColada.ts';

interface PropriedadesDoCampo {
  id: string;
  rotulo: string;
  opcional?: boolean;
  ajuda?: ReactNode;
  erro: string | null;
  children: ReactNode;
}

/** Rótulo, campo, ajuda e erro. O campo aponta para a ajuda e o erro pelos `id`s derivados do seu. */
function Campo({ id, rotulo, opcional = false, ajuda, erro, children }: PropriedadesDoCampo) {
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-texto">
        {rotulo}
        {opcional && <span className="font-normal text-texto-apagado"> (opcional)</span>}
      </label>
      <div className="mt-1.5">{children}</div>
      {ajuda && (
        <p id={`${id}-ajuda`} className="mt-1 text-xs text-texto-suave">
          {ajuda}
        </p>
      )}
      {erro && (
        <p id={`${id}-erro`} role="alert" className="mt-1 flex items-start gap-1.5 text-sm text-perigo">
          <CircleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          {erro}
        </p>
      )}
    </div>
  );
}

function mensagemDoResultado({ nova, outroTexto }: ResultadoDaVagaColada, semCurriculo: boolean): string {
  if (outroTexto) {
    return 'Uma busca já tinha trazido esta vaga, e o match usa a descrição de lá. O texto que você colou continua em "Analisar uma vaga".';
  }
  if (!nova) return 'Esta vaga já estava no app. Aqui está ela, com o que você informou agora e a situação que você tinha marcado.';
  return semCurriculo
    ? 'Vaga guardada em Vagas, no filtro "Salvas". Carregue o seu currículo para ver o match.'
    : 'Vaga analisada. Ela fica guardada em Vagas, no filtro "Salvas".';
}

export function AnalisarVaga() {
  const { resumo } = useDadosDoApp();
  const avisar = useAvisar();
  const id = useId();

  const [valores, setValores] = useState<RascunhoDaVagaColada>(rascunhoDaVagaColada);
  const [enviando, setEnviando] = useState(false);
  /** Os erros só aparecem depois da primeira tentativa de enviar; daí em diante, acompanham o que é digitado. */
  const [tentou, setTentou] = useState(false);
  useEffect(() => guardarRascunhoDaVagaColada(valores), [valores]);

  const campos = {
    texto: useRef<HTMLTextAreaElement>(null),
    titulo: useRef<HTMLInputElement>(null),
    url: useRef<HTMLInputElement>(null),
  };
  // A primeira coisa a fazer aqui é colar: o cursor já espera no lugar certo.
  useEffect(() => campos.texto.current?.focus(), []);

  const sugestao = useMemo(() => sugerirTitulo(valores.texto), [valores.texto]);
  const titulo = valores.titulo ?? sugestao;
  const problema = problemaDaVagaColada({ texto: valores.texto, titulo, url: valores.url });
  const passouDoLimite = valores.texto.length > LIMITES_DA_VAGA_COLADA.texto;
  const semCurriculo = resumo.dados?.temCurriculo === false;
  const vazio = valores.texto === '' && titulo === '' && valores.empresa === '' && valores.local === '' && valores.url === '';

  function erroDe(campo: ProblemaDaVagaColada['campo']): string | null {
    if (problema?.campo !== campo) return null;
    // O texto grande demais é dito na hora: esperar o clique não ajudaria.
    return tentou || (campo === 'texto' && passouDoLimite) ? problema.mensagem : null;
  }

  function atributosDoCampo(campo: string, erro: string | null, temAjuda = false) {
    const descricoes = [temAjuda ? `${id}-${campo}-ajuda` : null, erro ? `${id}-${campo}-erro` : null].filter(Boolean);
    return {
      id: `${id}-${campo}`,
      name: `vaga-colada-${campo}`,
      autoComplete: 'off',
      'aria-invalid': erro !== null,
      'aria-describedby': descricoes.length > 0 ? descricoes.join(' ') : undefined,
    };
  }

  const mudar = (mudancas: Partial<RascunhoDaVagaColada>) => setValores((atuais) => ({ ...atuais, ...mudancas }));

  function limpar() {
    setValores(RASCUNHO_VAZIO);
    setTentou(false);
    campos.texto.current?.focus();
  }

  async function analisar(evento: FormEvent) {
    evento.preventDefault();
    if (enviando) return;
    setTentou(true);
    if (problema) {
      campos[problema.campo].current?.focus();
      return;
    }

    setEnviando(true);
    try {
      const { texto, empresa, local, url } = valores;
      const vaga = await window.jobhunter.analisarVagaColada({ texto, titulo, empresa, local, url });
      // O texto que não foi usado continua aqui: a pessoa pode ter colado outra vaga por engano.
      if (!vaga.outroTexto) guardarRascunhoDaVagaColada(RASCUNHO_VAZIO);
      avisar({ tipo: vaga.nova ? 'sucesso' : 'info', mensagem: mensagemDoResultado(vaga, semCurriculo) });
      navegar('vagas', vaga.id);
    } catch {
      avisar({ tipo: 'erro', mensagem: 'Não foi possível analisar a vaga. Tente de novo em instantes.' });
      setEnviando(false);
    }
  }

  const erroDoTexto = erroDe('texto');
  const erroDoTitulo = erroDe('titulo');
  const erroDoLink = erroDe('url');

  return (
    <div className="animate-surgir px-6 py-5">
      <LinkBotao href={enderecoDe('vagas')} variante="fantasma" tamanho="p" icone={ArrowLeft} className="mb-3 @3xl/vagas:hidden">
        Voltar para a lista
      </LinkBotao>

      <h2 className="font-titulo text-xl font-semibold tracking-tight text-texto">Analisar uma vaga</h2>
      <p className="mt-1 max-w-[72ch] text-sm text-texto-suave">
        Encontrou uma vaga em outro site, em um grupo ou em um e-mail? Copie o texto do anúncio, cole aqui e veja o match com
        o seu currículo e o que falta.
      </p>

      {semCurriculo && (
        <p className="mt-4 flex items-start gap-2 rounded-lg border border-destaque-borda bg-destaque-suave px-3.5 py-2.5 text-sm text-texto">
          <FileUp size={16} className="mt-0.5 shrink-0 text-destaque" aria-hidden="true" />
          <span>
            Você ainda não carregou o seu currículo. A vaga fica guardada, e o match aparece depois que você o carregar em{' '}
            <a href={enderecoDe('curriculo')} className="rounded-sm font-medium text-destaque hover:underline">
              Meu Currículo
            </a>
            .
          </span>
        </p>
      )}

      <form noValidate onSubmit={(evento) => void analisar(evento)} className="mt-4">
        <Cartao className="space-y-5 p-5">
          <Campo
            id={`${id}-texto`}
            rotulo="Texto da vaga"
            erro={erroDoTexto}
            ajuda={
              <span className="flex flex-wrap justify-between gap-x-4">
                <span>Cole o anúncio inteiro: os requisitos são o que mais conta.</span>
                <span className={`tabular-nums ${passouDoLimite ? 'font-semibold text-perigo' : 'text-texto-apagado'}`}>
                  {numero(valores.texto.length)} de {numero(LIMITES_DA_VAGA_COLADA.texto)} caracteres
                </span>
              </span>
            }
          >
            {/* Sem `maxLength`: ele cortaria o texto colado sem a pessoa perceber. */}
            <textarea
              ref={campos.texto}
              {...atributosDoCampo('texto', erroDoTexto, true)}
              rows={12}
              spellCheck={false}
              value={valores.texto}
              onChange={(evento) => mudar({ texto: evento.target.value })}
              className={`${CLASSES_DO_CAMPO} block h-auto min-h-40 w-full resize-y py-2 leading-relaxed`}
            />
          </Campo>

          <Campo
            id={`${id}-titulo`}
            rotulo="Título da vaga"
            erro={erroDoTitulo}
            ajuda={
              valores.titulo === null && titulo !== ''
                ? 'Tirado da primeira linha do texto. Corrija se não for o nome do cargo.'
                : 'O nome do cargo, como está no anúncio.'
            }
          >
            <input
              ref={campos.titulo}
              {...atributosDoCampo('titulo', erroDoTitulo, true)}
              type="text"
              maxLength={LIMITES_DA_VAGA_COLADA.titulo}
              value={titulo}
              onChange={(evento) => mudar({ titulo: evento.target.value })}
              className={`${CLASSES_DO_CAMPO} w-full`}
            />
          </Campo>

          <div className="grid gap-5 @xl/detalhe:grid-cols-2">
            <Campo id={`${id}-empresa`} rotulo="Empresa" opcional erro={null}>
              <input
                {...atributosDoCampo('empresa', null)}
                type="text"
                maxLength={LIMITES_DA_VAGA_COLADA.empresa}
                value={valores.empresa}
                onChange={(evento) => mudar({ empresa: evento.target.value })}
                className={`${CLASSES_DO_CAMPO} w-full`}
              />
            </Campo>
            <Campo id={`${id}-local`} rotulo="Cidade e estado" opcional erro={null}>
              <input
                {...atributosDoCampo('local', null)}
                type="text"
                maxLength={LIMITES_DA_VAGA_COLADA.local}
                placeholder="Ex.: Recife / PE"
                value={valores.local}
                onChange={(evento) => mudar({ local: evento.target.value })}
                className={`${CLASSES_DO_CAMPO} w-full`}
              />
            </Campo>
          </div>

          <Campo
            id={`${id}-url`}
            rotulo="Link do anúncio"
            opcional
            erro={erroDoLink}
            ajuda="Só para você voltar ao anúncio depois. O app não acessa esse endereço."
          >
            <input
              ref={campos.url}
              {...atributosDoCampo('url', erroDoLink, true)}
              type="url"
              inputMode="url"
              spellCheck={false}
              maxLength={LIMITES_DA_VAGA_COLADA.link}
              placeholder="https://"
              value={valores.url}
              onChange={(evento) => mudar({ url: evento.target.value })}
              className={`${CLASSES_DO_CAMPO} w-full`}
            />
          </Campo>

          <div className="flex flex-wrap items-center gap-2">
            <Botao type="submit" variante="primario" icone={ClipboardPaste} carregando={enviando}>
              Analisar vaga
            </Botao>
            {!vazio && (
              <Botao variante="fantasma" disabled={enviando} onClick={limpar}>
                Limpar
              </Botao>
            )}
          </div>
        </Cartao>
      </form>

      <p className="mt-3 flex items-start gap-2 text-xs text-texto-suave">
        <LockKeyhole size={14} className="mt-px shrink-0 text-destaque" aria-hidden="true" />
        O que você cola aqui fica só neste computador.
      </p>
    </div>
  );
}
