// Tela de bloqueio: aparece sozinha, no lugar de todo o resto, enquanto o app espera a senha.
// Daqui só saem três pedidos ao processo principal: consultar a situação, tentar a senha e,
// para quem a esqueceu, apagar os dados do app e começar de novo. Quem decide se o app abre é
// o processo principal; esta tela só mostra o resultado.

import { CircleAlert, Hourglass, LoaderCircle, LockKeyhole, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { EstadoDoAcesso } from '../../core/dominio.ts';
import { Marca } from '../componentes/BarraLateral.tsx';
import { Botao } from '../componentes/Botao.tsx';
import { CampoDeSenha } from '../componentes/Senha.tsx';
import { COMO_ENCERRAR_E_ABRIR_DE_NOVO, tempoDeEspera, tempoRestante } from '../textos.ts';

/** A maior pausa que o app aplica. Uma espera maior que esta na tela indica relógio mexido. */
const MAIOR_PAUSA_MS = 15 * 60_000;

/** De quanto em quanto tempo a contagem regressiva é refeita. */
const PASSO_DA_CONTAGEM_MS = 500;

/** Se a janela continua aqui este tempo depois de os dados serem apagados, o app não reiniciou sozinho. */
const ESPERA_PELO_REINICIO_MS = 10_000;

/** "fechado" → "explicacao" → "confirmacao" → "apagando"; os dois últimos estados são os desfechos ruins. */
type EtapaDoEsquecimento = 'fechado' | 'explicacao' | 'confirmacao' | 'apagando' | 'falhou' | 'nao-reiniciou';

const comoMomento = (iso: string | null): number | null => {
  const momento = iso === null ? Number.NaN : Date.parse(iso);
  return Number.isNaN(momento) ? null : momento;
};

interface Propriedades {
  estado: EstadoDoAcesso;
  /** Chamado quando a senha certa entra. */
  aoDesbloquear: () => void;
}

export function Bloqueio({ estado, aoDesbloquear }: Propriedades) {
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  const linkDoEsquecimento = useRef<HTMLButtonElement>(null);
  const painelDoEsquecimento = useRef<HTMLElement>(null);
  const tituloDoEsquecimento = useRef<HTMLHeadingElement>(null);

  const [senha, setSenha] = useState('');
  const [conferindo, setConferindo] = useState(false);
  /** Mensagem da última tentativa; é lida em voz alta por leitores de tela assim que aparece. */
  const [erro, setErro] = useState<string | null>(() =>
    // O app foi aberto no meio de uma pausa: a contagem aparece já explicada.
    comoMomento(estado.esperaAte) === null ? null : 'Foram muitas tentativas com a senha errada. Espere um pouco para tentar de novo.',
  );
  /** Fim da pausa entre tentativas (em milissegundos); `null` quando já se pode tentar. */
  const [esperaAte, setEsperaAte] = useState<number | null>(() => comoMomento(estado.esperaAte));
  const [agora, setAgora] = useState(() => Date.now());
  /** A pausa acabou e a pessoa ainda não tentou de novo: a tela avisa que já pode. */
  const [pausaEncerrada, setPausaEncerrada] = useState(false);
  const [dicaVisivel, setDicaVisivel] = useState(false);
  const [esquecimento, setEsquecimento] = useState<EtapaDoEsquecimento>('fechado');

  useEffect(() => {
    document.title = 'Bloqueado · JobHunter';
  }, []);

  // Contagem regressiva da pausa. Quando ela chega ao fim (ou quando o tempo que falta não faz
  // sentido, sinal de que o relógio do computador mudou), a tela pergunta ao processo principal
  // se a pausa acabou mesmo: é ele quem manda, e o botão só volta a valer com a resposta dele.
  useEffect(() => {
    if (esperaAte === null) return undefined;
    let consultando = false;
    let ativo = true;
    const encerrar = (novoFim: number | null) => {
      if (!ativo) return;
      setEsperaAte(novoFim);
      if (novoFim !== null) return;
      // O aviso de "espere" deixou de valer; no lugar dele, a tela diz que já dá para tentar.
      setErro(null);
      setPausaEncerrada(true);
    };
    const conferir = () => {
      const momento = Date.now();
      setAgora(momento);
      const falta = esperaAte - momento;
      if ((falta > 0 && falta <= MAIOR_PAUSA_MS + PASSO_DA_CONTAGEM_MS) || consultando) return;
      consultando = true;
      window.jobhunter
        .estadoDoAcesso()
        .then(
          (atual) => encerrar(comoMomento(atual.esperaAte)),
          // Sem resposta, o botão volta a valer; se ainda houver pausa, a próxima tentativa informa.
          () => encerrar(null),
        )
        .finally(() => {
          consultando = false;
        });
    };
    conferir();
    const temporizador = window.setInterval(conferir, PASSO_DA_CONTAGEM_MS);
    return () => {
      ativo = false;
      window.clearInterval(temporizador);
    };
  }, [esperaAte]);

  // O painel do "Esqueci minha senha" abre embaixo do cartão; em uma janela pequena, fora do que
  // aparece, e o clique pareceria não ter feito nada. A cada etapa ele é trazido inteiro para a
  // área visível. Ao abrir, o foco vai para o título do painel: o teclado e os leitores de tela
  // seguem dali (na confirmação, o foco já nasce no botão "Cancelar").
  useEffect(() => {
    if (esquecimento === 'fechado') return;
    if (esquecimento === 'explicacao') tituloDoEsquecimento.current?.focus({ preventScroll: true });
    painelDoEsquecimento.current?.scrollIntoView({ block: 'nearest' });
  }, [esquecimento]);

  const emPausa = esperaAte !== null;
  const apagando = esquecimento === 'apagando';

  /** Fecha o painel do "Esqueci minha senha" e devolve o foco ao link que o abriu. */
  function fecharEsquecimento() {
    setEsquecimento('fechado');
    linkDoEsquecimento.current?.focus();
  }

  async function tentar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (conferindo || emPausa || apagando || senha === '') return;

    const digitada = senha;
    // O campo é limpo a cada tentativa: a senha não fica na tela nem na memória da página.
    setSenha('');
    setPausaEncerrada(false);
    setConferindo(true);
    try {
      const resultado = await window.jobhunter.desbloquear(digitada);
      if (resultado.ok) {
        aoDesbloquear();
        return;
      }
      const fim = comoMomento(resultado.esperaAte);
      setAgora(Date.now());
      setEsperaAte(fim);
      if (fim !== null) {
        setErro(`Senha incorreta. Foram muitas tentativas seguidas: espere ${tempoDeEspera(fim - Date.now())} para tentar de novo.`);
      } else {
        const restantes = resultado.tentativasRestantes;
        setErro(
          `Senha incorreta. Você ainda tem ${restantes === 1 ? '1 tentativa' : `${restantes} tentativas`} antes de uma pausa.`,
        );
      }
    } catch {
      setErro('Não foi possível conferir a senha. Tente de novo.');
    }
    setConferindo(false);
    campo.current?.focus();
  }

  async function apagarTudo() {
    setEsquecimento('apagando');
    try {
      await window.jobhunter.apagarTudoERecomecar();
    } catch {
      setEsquecimento('falhou');
      return;
    }
    // O app reinicia em seguida. Se a janela ainda estiver aqui daqui a pouco, algo impediu o reinício.
    window.setTimeout(() => setEsquecimento('nao-reiniciou'), ESPERA_PELO_REINICIO_MS);
  }

  return (
    <div className="h-full overflow-y-auto bg-fundo">
      {/* O conteúdo é preso pelo alto, e não centralizado: assim o cartão não muda de lugar quando
          a mensagem de erro, a contagem ou a dica aparecem. A distância até o alto deixa o cartão
          perto do meio em janelas grandes e some nas pequenas. */}
      <main className="mx-auto flex min-h-full w-full max-w-md flex-col px-6 pt-[max(2.5rem,calc(50vh-17rem))] pb-10">
        <div className="flex justify-center">
          <Marca tamanho="g" />
        </div>

        <section className="mt-8 rounded-xl border border-borda bg-superficie p-6" aria-labelledby={`${id}-titulo`}>
          <div className="flex items-start gap-3">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-destaque-suave text-destaque">
              <LockKeyhole size={20} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 id={`${id}-titulo`} className="font-titulo text-xl font-semibold tracking-tight text-texto">
                Digite sua senha
              </h1>
              <p className="mt-0.5 text-sm text-texto-suave">O JobHunter está protegido por senha neste computador.</p>
            </div>
          </div>

          <form className="mt-5 space-y-4" onSubmit={(evento) => void tentar(evento)}>
            <CampoDeSenha
              ref={campo}
              rotulo="Senha"
              valor={senha}
              aoMudar={setSenha}
              tamanho="g"
              autoFocus
              disabled={apagando}
              invalido={erro !== null}
              descritoPor={`${id}-erro`}
            />

            {/* Sempre na página, para leitores de tela anunciarem a mensagem assim que ela chega. */}
            <div id={`${id}-erro`} aria-live="assertive" aria-atomic="true">
              {erro && (
                <p className="flex items-start gap-2 rounded-lg border border-perigo-borda bg-perigo-suave px-3.5 py-2.5 text-sm text-texto">
                  <CircleAlert size={16} className="mt-0.5 shrink-0 text-perigo" aria-hidden="true" />
                  {erro}
                </p>
              )}
            </div>

            {/* A contagem muda a cada segundo; por isso fica fora do que é lido em voz alta. */}
            {esperaAte !== null && (
              <p className="flex items-center gap-2 text-sm text-texto-suave">
                <Hourglass size={15} className="shrink-0 text-atencao" aria-hidden="true" />
                <span>
                  Você pode tentar de novo em{' '}
                  <span className="font-semibold text-texto tabular-nums">{tempoRestante(esperaAte - agora)}</span>.
                </span>
              </p>
            )}
            <p role="status" className={pausaEncerrada && !emPausa ? 'text-sm text-texto-suave' : 'sr-only'}>
              {pausaEncerrada && !emPausa ? 'Você já pode tentar de novo.' : ''}
            </p>

            <Botao
              type="submit"
              variante="primario"
              tamanho="g"
              className="w-full"
              carregando={conferindo}
              disabled={emPausa || apagando || senha === ''}
            >
              Abrir
            </Botao>
          </form>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            {estado.dica ? (
              <button
                type="button"
                aria-expanded={dicaVisivel}
                aria-controls={`${id}-dica`}
                onClick={() => setDicaVisivel((visivel) => !visivel)}
                className="rounded text-sm font-medium text-destaque hover:underline"
              >
                {dicaVisivel ? 'Ocultar dica' : 'Mostrar dica'}
              </button>
            ) : (
              <span />
            )}
            <button
              ref={linkDoEsquecimento}
              type="button"
              aria-expanded={esquecimento !== 'fechado'}
              aria-controls={`${id}-esqueci`}
              disabled={apagando}
              onClick={() => setEsquecimento((etapa) => (etapa === 'fechado' ? 'explicacao' : etapa))}
              className="rounded text-sm font-medium text-destaque hover:underline disabled:opacity-50"
            >
              Esqueci minha senha
            </button>
          </div>

          {estado.dica && (
            <p id={`${id}-dica`} hidden={!dicaVisivel} className="mt-3 rounded-lg bg-realce px-3.5 py-2.5 text-sm break-words text-texto">
              <span className="font-semibold">Dica:</span> {estado.dica}
            </p>
          )}
        </section>

        <div id={`${id}-esqueci`}>
          {esquecimento !== 'fechado' && (
            <section
              ref={painelDoEsquecimento}
              className="mt-4 animate-surgir rounded-xl border border-perigo-borda bg-superficie p-6"
              aria-labelledby={`${id}-esqueci-titulo`}
            >
              <h2
                ref={tituloDoEsquecimento}
                id={`${id}-esqueci-titulo`}
                tabIndex={-1}
                className="text-[15px] font-semibold text-texto outline-none"
              >
                Não há como recuperar a senha
              </h2>
              <p className="mt-1.5 text-sm text-texto-suave">
                A senha não fica anotada em lugar nenhum, e o JobHunter não tem conta nem servidor que possa enviar outra.
              </p>
              <p className="mt-2 text-sm text-texto-suave">
                O único caminho é <span className="font-semibold text-texto">apagar os dados do app neste computador</span>{' '}
                (currículo, vagas, alertas e configurações) e começar de novo, como na primeira vez.
              </p>

              {esquecimento === 'explicacao' && (
                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <Botao onClick={fecharEsquecimento}>Voltar</Botao>
                  <Botao variante="perigo" icone={Trash2} onClick={() => setEsquecimento('confirmacao')}>
                    Apagar os dados e começar de novo
                  </Botao>
                </div>
              )}

              {esquecimento === 'confirmacao' && (
                <div
                  role="group"
                  aria-label="Confirmar que os dados do app serão apagados"
                  className="mt-4 rounded-lg border border-perigo-borda bg-perigo-suave px-4 py-3"
                >
                  <p className="text-sm text-texto">
                    <span className="font-semibold">Tem certeza?</span> Seu currículo, suas vagas, seus alertas e suas
                    configurações serão apagados deste computador agora. Não dá para desfazer.
                  </p>
                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    <Botao autoFocus onClick={fecharEsquecimento}>
                      Cancelar
                    </Botao>
                    <Botao variante="perigo" icone={Trash2} onClick={() => void apagarTudo()}>
                      Sim, apagar tudo
                    </Botao>
                  </div>
                </div>
              )}

              {apagando && (
                <p role="status" className="mt-4 flex items-center gap-2 text-sm text-texto">
                  <LoaderCircle size={16} className="animate-spin text-destaque" aria-hidden="true" />
                  Apagando os dados… O app vai abrir de novo em instantes.
                </p>
              )}

              {esquecimento === 'falhou' && (
                <div role="alert" className="mt-4 rounded-lg border border-perigo-borda bg-perigo-suave px-4 py-3">
                  <p className="text-sm text-texto">
                    Não foi possível apagar os dados. Tente de novo. Se o erro continuar, encerre o app e tente outra vez.{' '}
                    {COMO_ENCERRAR_E_ABRIR_DE_NOVO}
                  </p>
                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    <Botao onClick={fecharEsquecimento}>Voltar</Botao>
                    <Botao variante="perigo" icone={Trash2} onClick={() => void apagarTudo()}>
                      Tentar de novo
                    </Botao>
                  </div>
                </div>
              )}

              {esquecimento === 'nao-reiniciou' && (
                <p role="alert" className="mt-4 rounded-lg border border-atencao-borda bg-atencao-suave px-4 py-3 text-sm text-texto">
                  Os dados foram apagados, mas o app não abriu de novo sozinho. {COMO_ENCERRAR_E_ABRIR_DE_NOVO}
                </p>
              )}
            </section>
          )}
        </div>

        {/* A tela de bloqueio não pode consultar as configurações: o texto vale com as buscas automáticas ligadas ou não. */}
        <p className="mt-5 text-center text-xs text-texto-apagado">
          Se as buscas automáticas estiverem ligadas, elas continuam enquanto o app está bloqueado.
        </p>
      </main>
    </div>
  );
}
