// Configurações: frequência das buscas, alertas, início com o Windows, encerramento do app, a
// senha do app, as atualizações e a seção "Sobre". Cada mudança é salva na hora; não existe botão de salvar. A
// exceção é a senha, que tem botões próprios (ver SenhaDoApp.tsx).

import { Check, ExternalLink, HeartHandshake, LoaderCircle, LockKeyhole, MousePointerClick, Power } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Configuracoes } from '../../core/dominio.ts';
import { Botao } from '../componentes/Botao.tsx';
import { CLASSES_DO_CAMPO, Interruptor, LinhaDeAjuste } from '../componentes/Controles.tsx';
import { EscolhaDeFrequencia, horarioValido } from '../componentes/EscolhaDeFrequencia.tsx';
import { Cartao, Secao } from '../componentes/Estados.tsx';
import { Tela } from '../componentes/Tela.tsx';
import { useAvisar } from '../nucleo/avisos.tsx';
import { useDadosDoApp } from '../nucleo/dadosDoApp.tsx';
import { registrarPendencia } from '../nucleo/pendencias.ts';
import { useTelaPronta } from '../nucleo/prontidao.tsx';
import { LISTA_DE_PLATAFORMAS, PLATAFORMAS } from '../textos.ts';
import { SecaoDeAtualizacoes } from './AtualizacoesDoApp.tsx';
import { SecaoDaSenha } from './SenhaDoApp.tsx';

type Mudancas = Partial<Configuracoes>;

const LIMITE_MINIMO = 50;
const LIMITE_MAXIMO = 100;

/** Tempo de espera antes de salvar valores que mudam continuamente (controle deslizante, horários). */
const ESPERA_PARA_SALVAR_MS = 350;

const SILENCIO_PADRAO = { inicio: '22:00', fim: '07:00' };

/** Se a janela continua aberta este tempo depois do pedido para encerrar, o pedido não funcionou. */
const ESPERA_PELO_ENCERRAMENTO_MS = 5000;

function ItemDoSobre({ icone: Icone, titulo, children }: { icone: LucideIcon; titulo: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 px-5 py-4">
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-realce text-texto-apagado">
        <Icone size={18} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <h3 className="text-sm font-medium text-texto">{titulo}</h3>
        <p className="mt-0.5 text-sm text-texto-suave">{children}</p>
      </div>
    </li>
  );
}

export function TelaDeConfiguracoes() {
  const { configuracoes, definirConfiguracoes } = useDadosDoApp();
  useTelaPronta(true);

  const avisar = useAvisar();
  const id = useId();

  // Valores já escolhidos na tela e ainda não confirmados pelo motor: aparecem na hora.
  const [locais, setLocais] = useState<Mudancas>({});
  const [salvando, setSalvando] = useState(0);
  const [salvouAlgo, setSalvouAlgo] = useState(false);
  const valores: Configuracoes = { ...configuracoes, ...locais };

  const definirAtual = useRef(definirConfiguracoes);
  useEffect(() => {
    definirAtual.current = definirConfiguracoes;
  });

  const montado = useRef(true);
  const agendado = useRef<{ temporizador: number; mudancas: Mudancas } | null>(null);

  /** Deixa de usar os valores locais já respondidos pelo motor, sem apagar o que mudou de novo nesse meio-tempo. */
  function esquecerLocais(mudancas: Mudancas) {
    setLocais((anteriores) => {
      const restantes: Record<string, unknown> = { ...anteriores };
      for (const [chave, valor] of Object.entries(mudancas)) {
        if (restantes[chave] === valor) delete restantes[chave];
      }
      return restantes as Mudancas;
    });
  }

  async function enviar(mudancas: Mudancas) {
    if (montado.current) setSalvando((quantos) => quantos + 1);
    try {
      const gravadas = await window.jobhunter.salvarConfiguracoes(mudancas);
      definirAtual.current(gravadas);
      if (montado.current) setSalvouAlgo(true);
    } catch {
      avisar({ tipo: 'erro', mensagem: 'Não foi possível salvar esta configuração. O valor anterior foi mantido.' });
    } finally {
      if (montado.current) {
        // Com a resposta do motor (ou com a falha), o valor confirmado volta a valer.
        esquecerLocais(mudancas);
        setSalvando((quantos) => quantos - 1);
      }
    }
  }

  /** Salva na hora: para interruptores e opções. */
  function salvar(mudancas: Mudancas) {
    setLocais((anteriores) => ({ ...anteriores, ...mudancas }));
    void enviar(mudancas);
  }

  /** Mostra o valor na hora e salva quando a pessoa para de mexer: para o controle deslizante e os horários. */
  function salvarEmSeguida(mudancas: Mudancas) {
    setLocais((anteriores) => ({ ...anteriores, ...mudancas }));
    const acumuladas = { ...agendado.current?.mudancas, ...mudancas };
    window.clearTimeout(agendado.current?.temporizador);
    agendado.current = {
      mudancas: acumuladas,
      temporizador: window.setTimeout(() => {
        agendado.current = null;
        void enviar(acumuladas);
      }, ESPERA_PARA_SALVAR_MS),
    };
  }

  // Ao sair da tela, o que estava esperando para ser salvo é enviado na hora. Enquanto ela está
  // aberta, quem vai recarregar a janela (os botões de bloquear) pede esse envio antes.
  useEffect(() => {
    montado.current = true;
    const cancelarRegistro = registrarPendencia(enviarPendente);
    return () => {
      cancelarRegistro();
      montado.current = false;
      const pendente = agendado.current;
      if (!pendente) return;
      agendado.current = null;
      window.clearTimeout(pendente.temporizador);
      void enviar(pendente.mudancas);
    };
    // `enviar` e `enviarPendente` só usam referências estáveis; o efeito existe para o momento
    // de entrar na tela e o de sair dela.
  }, []);

  /** Horários só são salvos quando estão completos; enquanto a pessoa digita, ficam só na tela. */
  function mudarHorario(campo: 'horaDiaria' | 'silencioInicio' | 'silencioFim', texto: string) {
    let mudanca: Mudancas;
    if (campo === 'horaDiaria') mudanca = { horaDiaria: texto };
    else if (campo === 'silencioInicio') mudanca = { silencioInicio: texto };
    else mudanca = { silencioFim: texto };

    if (horarioValido(texto)) salvarEmSeguida(mudanca);
    else setLocais((anteriores) => ({ ...anteriores, ...mudanca }));
  }

  const silencioLigado = valores.silencioInicio !== null && valores.silencioFim !== null;
  // Sem buscas automáticas, os textos da seção "Sistema" não prometem buscas em segundo plano.
  const buscaManual = valores.frequencia === 'manual';

  /** Envia na hora o que ainda esperava para ser salvo: o app vai fechar ou a janela vai ser recarregada. */
  async function enviarPendente() {
    const pendente = agendado.current;
    if (!pendente) return;
    agendado.current = null;
    window.clearTimeout(pendente.temporizador);
    await enviar(pendente.mudancas);
  }

  /**
   * No fim de um gesto (soltar o botão do mouse ou uma tecla, sair de um campo), o que esperava
   * para ser salvo é enviado na hora. O atraso serve para não gravar a cada passo de um gesto em
   * andamento; terminado o gesto, esperar só abriria espaço para a mudança se perder: o app pode
   * ser bloqueado logo em seguida pelo processo principal (janela fechada, tela do Windows
   * bloqueada), que recarrega a janela sem avisar esta tela.
   */
  function aoTerminarGesto() {
    void enviarPendente();
  }

  // Encerrar de verdade: fechar a janela só a esconde, e o app continua no ícone perto do relógio.
  const [encerrando, setEncerrando] = useState(false);

  async function encerrar() {
    const naoEncerrou = () => {
      if (montado.current) setEncerrando(false);
      avisar({
        tipo: 'erro',
        mensagem:
          'Não foi possível encerrar o app por aqui. Clique com o botão direito no ícone do JobHunter, perto do relógio do Windows, e escolha "Sair".',
      });
    };

    setEncerrando(true);
    try {
      // O que ainda esperava para ser salvo é enviado antes.
      await enviarPendente();
      await window.jobhunter.encerrarApp();
      // O app fecha em seguida. Se a janela ainda estiver aqui daqui a pouco, o pedido não funcionou.
      window.setTimeout(naoEncerrou, ESPERA_PELO_ENCERRAMENTO_MS);
    } catch {
      naoEncerrou();
    }
  }

  return (
    <Tela
      titulo="Configurações"
      apoio="As mudanças são salvas na hora."
      largura="estreita"
      acoes={
        <p role="status" className="flex items-center gap-1.5 text-xs text-texto-suave">
          {salvando > 0 ? (
            <>
              <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
              Salvando…
            </>
          ) : salvouAlgo ? (
            <>
              <Check size={14} className="text-sucesso" aria-hidden="true" />
              Alterações salvas
            </>
          ) : null}
        </p>
      }
    >
      <div className="space-y-8" onPointerUp={aoTerminarGesto} onKeyUp={aoTerminarGesto} onBlur={aoTerminarGesto}>
        <Secao titulo="Buscas automáticas" apoio="De quanto em quanto tempo o app procura vagas novas sozinho.">
          <Cartao className="overflow-hidden">
            <EscolhaDeFrequencia
              valor={valores.frequencia}
              aoMudar={(frequencia) => salvar({ frequencia })}
              horaDiaria={valores.horaDiaria}
              aoMudarHora={(hora) => mudarHorario('horaDiaria', hora)}
            />
          </Cartao>
        </Secao>

        <Secao titulo="Alertas" apoio="Quando e como o app chama a sua atenção.">
          <Cartao className="divide-y divide-borda">
            <div className="px-5 py-4">
              <div className="flex items-baseline justify-between gap-4">
                <label htmlFor={`${id}-limite`} className="text-sm font-medium text-texto">
                  Match mínimo para gerar alerta
                </label>
                <output htmlFor={`${id}-limite`} className="font-titulo text-xl leading-none font-semibold text-texto tabular-nums">
                  {valores.limiteAlerta}%
                </output>
              </div>
              <p id={`${id}-limite-ajuda`} className="mt-0.5 text-sm text-texto-suave">
                Vagas novas com este percentual de match ou mais aparecem na Central de Alertas.
              </p>
              <input
                id={`${id}-limite`}
                type="range"
                min={LIMITE_MINIMO}
                max={LIMITE_MAXIMO}
                step={5}
                value={valores.limiteAlerta}
                aria-describedby={`${id}-limite-ajuda`}
                aria-valuetext={`${valores.limiteAlerta}% de match ou mais`}
                onChange={(evento) => salvarEmSeguida({ limiteAlerta: Number(evento.target.value) })}
                className="mt-3 w-full"
              />
              <div aria-hidden="true" className="mt-1 flex justify-between text-xs text-texto-apagado">
                <span>{LIMITE_MINIMO}% · mais alertas</span>
                <span>menos alertas · {LIMITE_MAXIMO}%</span>
              </div>
            </div>

            <LinhaDeAjuste
              titulo="Notificações do Windows"
              descricao="Um aviso no canto da tela quando uma busca encontra vagas compatíveis ou quando há uma versão nova pronta. Desligado, tudo continua aparecendo dentro do app."
              idDoTitulo={`${id}-notificacoes`}
              idDaDescricao={`${id}-notificacoes-ajuda`}
            >
              <Interruptor
                ligado={valores.notificacoes}
                aoMudar={(notificacoes) => salvar({ notificacoes })}
                rotuladoPor={`${id}-notificacoes`}
                descritoPor={`${id}-notificacoes-ajuda`}
              />
            </LinhaDeAjuste>

            <div>
              <LinhaDeAjuste
                titulo="Horário de silêncio"
                descricao="Nesse período o app não mostra notificações. Os alertas ficam esperando na Central de Alertas."
                idDoTitulo={`${id}-silencio`}
                idDaDescricao={`${id}-silencio-ajuda`}
              >
                <Interruptor
                  ligado={silencioLigado}
                  aoMudar={(ligado) =>
                    salvar(
                      ligado
                        ? { silencioInicio: SILENCIO_PADRAO.inicio, silencioFim: SILENCIO_PADRAO.fim }
                        : { silencioInicio: null, silencioFim: null },
                    )
                  }
                  rotuladoPor={`${id}-silencio`}
                  descritoPor={`${id}-silencio-ajuda`}
                />
              </LinhaDeAjuste>

              {silencioLigado && (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 pb-4">
                  <label className="flex items-center gap-2.5 text-sm text-texto-suave">
                    Das
                    <input
                      type="time"
                      required
                      value={valores.silencioInicio ?? ''}
                      onChange={(evento) => mudarHorario('silencioInicio', evento.target.value)}
                      className={`${CLASSES_DO_CAMPO} w-32 tabular-nums`}
                    />
                  </label>
                  <label className="flex items-center gap-2.5 text-sm text-texto-suave">
                    até as
                    <input
                      type="time"
                      required
                      value={valores.silencioFim ?? ''}
                      onChange={(evento) => mudarHorario('silencioFim', evento.target.value)}
                      className={`${CLASSES_DO_CAMPO} w-32 tabular-nums`}
                    />
                  </label>
                </div>
              )}
            </div>
          </Cartao>
        </Secao>

        <Secao titulo="Sistema">
          <Cartao className="divide-y divide-borda">
            <LinhaDeAjuste
              titulo="Iniciar com o Windows"
              descricao={
                buscaManual
                  ? 'O app abre sozinho quando você liga o computador, sem mostrar a janela: ele fica escondido no ícone perto do relógio. Para ver a janela, clique nesse ícone.'
                  : 'O app abre sozinho quando você liga o computador, sem mostrar a janela: ele fica escondido no ícone perto do relógio, fazendo as buscas automáticas. Para ver a janela, clique nesse ícone.'
              }
              idDoTitulo={`${id}-inicio`}
              idDaDescricao={`${id}-inicio-ajuda`}
            >
              <Interruptor
                ligado={valores.iniciarComWindows}
                aoMudar={(iniciarComWindows) => salvar({ iniciarComWindows })}
                rotuladoPor={`${id}-inicio`}
                descritoPor={`${id}-inicio-ajuda`}
              />
            </LinhaDeAjuste>

            <LinhaDeAjuste
              titulo="Encerrar o JobHunter"
              descricao={
                buscaManual
                  ? 'Fechar a janela não encerra o app: ele continua aberto, no ícone perto do relógio. Use este botão para encerrar de verdade.'
                  : 'Fechar a janela não encerra o app: ele continua no ícone perto do relógio, buscando vagas. Encerrar interrompe as buscas automáticas até você abrir o app de novo.'
              }
              idDoTitulo={`${id}-encerrar`}
              idDaDescricao={`${id}-encerrar-ajuda`}
            >
              {/* O nome do botão para leitores de tela é o título da linha ("Encerrar o JobHunter"). */}
              <Botao
                icone={Power}
                carregando={encerrando}
                aria-labelledby={`${id}-encerrar`}
                aria-describedby={`${id}-encerrar-ajuda`}
                onClick={() => void encerrar()}
              >
                Encerrar
              </Botao>
            </LinhaDeAjuste>
          </Cartao>
        </Secao>

        <SecaoDaSenha buscaManual={buscaManual} />

        <SecaoDeAtualizacoes
          atualizarSozinho={valores.atualizarSozinho}
          aoMudar={(atualizarSozinho) => salvar({ atualizarSozinho })}
        />

        <Secao titulo="Sobre o JobHunter">
          <Cartao>
            <ul className="divide-y divide-borda">
              <ItemDoSobre icone={HeartHandshake} titulo="Gratuito e independente">
                O JobHunter não é afiliado {LISTA_DE_PLATAFORMAS.map((plataforma) => PLATAFORMAS[plataforma].a).join(', ')}, ao
                LinkedIn nem a nenhum outro site de vagas ou de cursos. Ele apenas reúne, em um só lugar, vagas que as
                plataformas publicam, sempre com o nome da fonte e o link da página original.
              </ItemDoSobre>
              <ItemDoSobre icone={LockKeyhole} titulo="Seus dados ficam neste computador">
                Currículo, vagas e histórico são guardados só aqui: o JobHunter não tem servidor próprio nem conta de
                usuário. Para buscar vagas, ele envia apenas os cargos que você informou às plataformas ligadas em Vagas em
                Vista. O texto das vagas que você cola em “Analisar uma vaga” também fica só aqui. Para se manter atualizado, ele
                consulta a página do projeto no GitHub, sem enviar nenhum dado seu.
              </ItemDoSobre>
              <ItemDoSobre icone={ExternalLink} titulo="Outros sites, só no seu navegador">
                Os atalhos de Vagas em Vista (LinkedIn, Indeed, Catho e outros) abrem a busca do site no navegador, com a sua
                própria conta. O app não lê nada deles nem pede suas senhas.
              </ItemDoSobre>
              <ItemDoSobre icone={MousePointerClick} titulo="A candidatura é sempre sua">
                O app encontra e organiza as vagas, mas não se candidata por você. Ao abrir uma vaga, você segue para o site
                da plataforma, no seu navegador.
              </ItemDoSobre>
            </ul>
          </Cartao>
        </Secao>
      </div>
    </Tela>
  );
}
