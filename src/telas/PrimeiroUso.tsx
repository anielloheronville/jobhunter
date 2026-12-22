// Assistente de primeiro uso: três passos (currículo, cargos, frequência) que terminam com a
// primeira busca já em andamento. Ocupa a janela inteira, sem a barra lateral. No último passo
// há um convite para proteger o app com senha: um botão ao lado de "Concluir", que não ocupa
// altura nenhuma. Quem não quer senha não ganha passo, clique nem rolagem a mais.

import { ArrowLeft, ArrowRight, Check, CircleAlert, CircleCheck, KeyRound, LockKeyhole, Rocket } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Configuracoes, Curriculo, EstadoDoAcesso, Frequencia, PerfilBusca } from '../../core/dominio.ts';
import { Marca } from '../componentes/BarraLateral.tsx';
import { Botao } from '../componentes/Botao.tsx';
import { CampoDeEtiquetas, juntarEtiquetas } from '../componentes/CampoDeEtiquetas.tsx';
import { EscolhaDeFrequencia, horarioValido } from '../componentes/EscolhaDeFrequencia.tsx';
import { BotaoDeReiniciar, Esqueleto } from '../componentes/Estados.tsx';
import { Etiqueta } from '../componentes/Etiquetas.tsx';
import { CamposDeNovaSenha } from '../componentes/Senha.tsx';
import { EnvioDeCurriculo } from '../curriculo/EnvioDeCurriculo.tsx';
import { mensagemDaRecusa, NOVA_SENHA_VAZIA, problemaDaNovaSenha } from '../nucleo/acesso.ts';
import type { ValoresDaNovaSenha } from '../nucleo/acesso.ts';
import { useAvisar } from '../nucleo/avisos.tsx';
import { CONVITE_DOS_DOIS_IDIOMAS, sugerirCargos } from '../nucleo/cargos.ts';
import { useTelaPronta } from '../nucleo/prontidao.tsx';
import { navegar } from '../nucleo/rotas.ts';
import { useConsulta } from '../nucleo/useConsulta.ts';
import {
  fraseDasCompetenciasMantidas,
  LIMITES_DO_PERFIL,
  listar,
  LISTA_DE_PLATAFORMAS,
  PLATAFORMAS,
  plural,
  SOBRE_A_SENHA,
} from '../textos.ts';

type Passo = 1 | 2 | 3;

const PASSOS: Array<{ numero: Passo; rotulo: string }> = [
  { numero: 1, rotulo: 'Currículo' },
  { numero: 2, rotulo: 'Cargos' },
  { numero: 3, rotulo: 'Frequência' },
];

const TITULOS: Record<Passo, { titulo: string; apoio: string }> = {
  1: {
    titulo: 'Vamos começar pelo seu currículo',
    apoio: 'Com ele, cada vaga ganha um percentual de match e a lista do que você já tem e do que falta.',
  },
  2: {
    titulo: 'Que cargos você procura?',
    apoio: 'O app busca vagas com esses nomes. Você pode mudar quando quiser, em Vagas em Vista.',
  },
  3: {
    titulo: 'Com que frequência o app deve buscar?',
    apoio: 'O JobHunter procura vagas sozinho, em segundo plano, e avisa quando encontra algo compatível.',
  },
};

const COMPETENCIAS_NA_PREVIA = 10;

/** Perfil usado se o perfil guardado não puder ser lido: sem filtros e com todas as plataformas. */
const PERFIL_INICIAL: PerfilBusca = {
  cargos: [],
  obrigatorias: [],
  excluir: [],
  modalidades: [],
  plataformas: LISTA_DE_PLATAFORMAS,
};

function Progresso({ atual }: { atual: Passo }) {
  return (
    <ol className="flex items-center" aria-label="Passos da configuração inicial">
      {PASSOS.map((passo, indice) => {
        const feito = passo.numero < atual;
        const ativo = passo.numero === atual;
        return (
          <li
            key={passo.numero}
            aria-current={ativo ? 'step' : undefined}
            className={`flex items-center ${indice > 0 ? 'flex-1' : ''}`}
          >
            {indice > 0 && (
              <span
                aria-hidden="true"
                className={`mx-3 h-0.5 flex-1 rounded-full transition-colors duration-300 ${
                  feito || ativo ? 'bg-destaque' : 'bg-realce-forte'
                }`}
              />
            )}
            <span className="flex items-center gap-2">
              <span
                className={`inline-flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors duration-300 ${
                  feito || ativo ? 'bg-destaque text-sobre-destaque' : 'bg-realce-forte text-texto-suave'
                }`}
              >
                {feito ? <Check size={14} aria-hidden="true" /> : passo.numero}
              </span>
              <span className={`text-sm ${ativo ? 'font-semibold text-texto' : 'font-medium text-texto-suave'}`}>
                {passo.rotulo}
                {feito && <span className="sr-only"> (concluído)</span>}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function PreviaDoCurriculo({ curriculo }: { curriculo: Curriculo }) {
  // "Identificamos" vale só para o que foi lido do arquivo; o que a pessoa adicionou à mão é citado à parte.
  const lidas = curriculo.competencias.filter((competencia) => competencia.origem !== 'manual');
  const manuais = curriculo.competencias.length - lidas.length;
  const visiveis = lidas.slice(0, COMPETENCIAS_NA_PREVIA);
  const restantes = lidas.length - visiveis.length;
  // Uma competência adicionada à mão continua marcada assim mesmo quando o arquivo também a cita.
  // Por isso, havendo alguma, as lidas são apresentadas como "além delas", e não como o total do arquivo.
  const mantidas =
    manuais > 0 ? `${fraseDasCompetenciasMantidas(manuais)} ${manuais === 1 ? 'Além dela' : 'Além delas'},` : null;
  const identificadas = plural(lidas.length, 'competência', 'competências');

  return (
    <div className="rounded-xl border border-sucesso-borda bg-sucesso-suave p-4">
      <div className="flex items-start gap-3">
        <CircleCheck size={20} className="mt-0.5 shrink-0 text-sucesso" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-texto">Currículo carregado</p>
          {curriculo.nomeArquivo && <p className="truncate text-sm text-texto-suave">{curriculo.nomeArquivo}</p>}
        </div>
      </div>

      {lidas.length > 0 ? (
        <>
          <p className="mt-3 text-sm text-texto">
            {mantidas === null
              ? `Identificamos ${identificadas}:`
              : `${mantidas} identificamos ${identificadas} no arquivo:`}
          </p>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {visiveis.map((competencia) => (
              <li key={competencia.id} className="max-w-full">
                <Etiqueta tom="contorno" className="bg-superficie">
                  {competencia.rotulo}
                </Etiqueta>
              </li>
            ))}
            {restantes > 0 && (
              <li>
                <Etiqueta tom="contorno" className="bg-superficie">
                  +{restantes}
                </Etiqueta>
              </li>
            )}
          </ul>
        </>
      ) : (
        <p className="mt-3 text-sm text-texto">
          {mantidas === null
            ? 'Não identificamos competências automaticamente. Sem problema: você pode adicioná-las depois, em Meu Currículo.'
            : `${mantidas} não identificamos outras competências no arquivo.`}
        </p>
      )}
      <p className="mt-3 text-xs text-texto-suave">Você pode revisar e completar essa lista depois, em Meu Currículo.</p>
    </div>
  );
}

/** O que a senha faz, em uma frase: aparece no painel aberto e como dica do botão que o abre. */
const PARA_QUE_SERVE_A_SENHA = 'Para outra pessoa não abrir o JobHunter neste computador.';

interface PropriedadesDaSenhaOpcional {
  /** A senha já foi criada (por exemplo, em uma tentativa de concluir que parou depois dela). */
  criada: boolean;
  aberta: boolean;
  aoFechar: () => void;
  valores: ValoresDaNovaSenha;
  aoMudar: (valores: ValoresDaNovaSenha) => void;
  erro: string | null;
  disabled: boolean;
}

/**
 * A parte opcional da senha, no último passo. Fechada, não mostra nada: o convite é o botão
 * "Criar senha (opcional)" do rodapé, ao lado de "Concluir", e quem não quer senha conclui sem
 * rolar a tela. Aberta, mostra os campos; a senha é criada junto com a conclusão.
 */
function SenhaOpcional({ criada, aberta, aoFechar, valores, aoMudar, erro, disabled }: PropriedadesDaSenhaOpcional) {
  const id = useId();

  if (criada) {
    return (
      <p className="flex items-start gap-2.5 rounded-xl border border-sucesso-borda bg-sucesso-suave px-5 py-3.5 text-sm text-texto">
        <CircleCheck size={18} className="mt-px shrink-0 text-sucesso" aria-hidden="true" />
        {SOBRE_A_SENHA.criada}
      </p>
    );
  }
  if (!aberta) return null;

  return (
    <div role="group" aria-labelledby={`${id}-titulo`} className="animate-surgir rounded-xl border border-borda">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 px-5 py-3.5">
        <div className="min-w-0 flex-1 basis-60">
          <p id={`${id}-titulo`} className="text-sm font-medium text-texto">
            Proteger o app com senha <span className="font-normal text-texto-apagado">(opcional)</span>
          </p>
          <p className="mt-0.5 text-sm text-texto-suave">
            {PARA_QUE_SERVE_A_SENHA} Se preferir, deixe para depois: dá para criar a senha em Configurações.
          </p>
        </div>
        <Botao tamanho="p" disabled={disabled} onClick={aoFechar}>
          Agora não
        </Botao>
      </div>

      <div className="space-y-4 border-t border-borda px-5 py-4">
        <CamposDeNovaSenha
          valores={valores}
          aoMudar={aoMudar}
          rotuloDaSenha="Senha"
          idDoErro={`${id}-erro`}
          focoNaSenha
          disabled={disabled}
        />
        <p className="text-xs text-texto-suave">
          {SOBRE_A_SENHA.oQueNaoFaz} {SOBRE_A_SENHA.semRecuperacao}
        </p>
        {erro && (
          <p id={`${id}-erro`} role="alert" className="flex items-start gap-2 text-sm text-perigo">
            <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            {erro}
          </p>
        )}
      </div>
    </div>
  );
}

interface Propriedades {
  configuracoes: Configuracoes;
  /** Chamado com as configurações já gravadas, quando o assistente termina. */
  aoConcluir: (configuracoes: Configuracoes) => void;
  /** `true` quando o app já tem senha. */
  temSenha: boolean;
  /** Chamado com a situação nova quando a pessoa cria a senha pelo assistente. */
  aoCriarSenha: (acesso: EstadoDoAcesso) => void;
}

export function PrimeiroUso({ configuracoes, aoConcluir, temSenha, aoCriarSenha }: Propriedades) {
  const perfil = useConsulta(() => window.jobhunter.obterPerfil(), ['perfil']);
  const curriculo = useConsulta(() => window.jobhunter.obterCurriculo(), ['curriculo']);
  const carregando = perfil.carregando || curriculo.carregando;
  useTelaPronta(!carregando);

  const avisar = useAvisar();
  const [passo, setPasso] = useState<Passo>(1);
  /** `null` enquanto a pessoa não mexe nos cargos: valem os que já estiverem no perfil. */
  const [cargosEscolhidos, setCargosEscolhidos] = useState<string[] | null>(null);
  const [cargoDigitado, setCargoDigitado] = useState('');
  const [frequencia, setFrequencia] = useState<Frequencia>(configuracoes.frequencia);
  const [horaDiaria, setHoraDiaria] = useState(configuracoes.horaDiaria);
  const [concluindo, setConcluindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  /** `true` enquanto o arquivo do currículo é lido e guardado. */
  const [enviandoCurriculo, setEnviandoCurriculo] = useState(false);
  /** A parte opcional da senha: fechada até a pessoa pedir. */
  const [querSenha, setQuerSenha] = useState(false);
  const [novaSenha, setNovaSenha] = useState<ValoresDaNovaSenha>(NOVA_SENHA_VAZIA);
  const [erroDaSenha, setErroDaSenha] = useState<string | null>(null);
  /** `true` depois que a senha foi criada por este assistente: a confirmação aparece ao chegar no Início. */
  const senhaCriadaAqui = useRef(false);
  const idDaSenha = useId();
  const cartao = useRef<HTMLElement>(null);
  const conviteDaSenha = useRef<HTMLButtonElement>(null);
  const devolverFocoAoConvite = useRef(false);

  const cargos = cargosEscolhidos ?? perfil.dados?.cargos ?? [];
  const plataformas = (perfil.dados ?? PERFIL_INICIAL).plataformas;
  const curriculoAtual = curriculo.dados ?? null;
  const podeAvancarDosCargos = cargos.length > 0 || cargoDigitado.trim() !== '';

  useEffect(() => {
    document.title = 'Boas-vindas · JobHunter';
  }, []);

  // A cada passo o foco vai para o título, para leitores de tela anunciarem a mudança.
  // No passo dos cargos o foco fica no campo de digitação.
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (passo !== 2) titulo.current?.focus();
  }, [passo]);

  function irPara(destino: Passo) {
    setErro(null);
    setPasso(destino);
  }

  function avancarDosCargos() {
    // O que estiver digitado e ainda não virou etiqueta também conta.
    const finais = juntarEtiquetas(cargos, [cargoDigitado], LIMITES_DO_PERFIL.cargos);
    if (finais.length === 0) return;
    setCargosEscolhidos(finais);
    setCargoDigitado('');
    irPara(3);
  }

  function abrirOuFecharSenha(aberta: boolean) {
    setQuerSenha(aberta);
    setErroDaSenha(null);
    // "Agora não" desiste da senha: o que foi digitado não fica guardado na tela.
    if (!aberta) {
      setNovaSenha(NOVA_SENHA_VAZIA);
      devolverFocoAoConvite.current = true;
    }
  }

  // Abertos, os campos da senha empurram o rodapé para baixo: a tela rola até o fim do cartão,
  // para os campos e o botão de concluir aparecerem juntos. Fechados por "Agora não", o foco
  // volta para o botão que os abriu, que reaparece no rodapé.
  useEffect(() => {
    if (querSenha) {
      cartao.current?.scrollIntoView({ block: 'end' });
    } else if (devolverFocoAoConvite.current) {
      devolverFocoAoConvite.current = false;
      conviteDaSenha.current?.focus();
    }
  }, [querSenha]);

  // O erro da senha aparece logo acima do rodapé e o empurra: a tela acompanha, para o botão de
  // concluir não ficar cortado.
  useEffect(() => {
    if (erroDaSenha !== null) cartao.current?.scrollIntoView({ block: 'end' });
  }, [erroDaSenha]);

  async function concluir() {
    if (concluindo) return;

    // Campos abertos e vazios valem como "sem senha". Com algo digitado, a senha precisa estar
    // certa antes de qualquer coisa ser gravada.
    const comSenha =
      querSenha && !temSenha && (novaSenha.nova !== '' || novaSenha.repetida !== '' || novaSenha.dica.trim() !== '');
    const problema = comSenha ? problemaDaNovaSenha(novaSenha) : null;
    setErroDaSenha(problema);
    if (problema) return;

    setConcluindo(true);
    setErro(null);

    if (comSenha) {
      try {
        aoCriarSenha(await window.jobhunter.definirSenha({ nova: novaSenha.nova, dica: novaSenha.dica }));
        setNovaSenha(NOVA_SENHA_VAZIA);
        senhaCriadaAqui.current = true;
      } catch (falha) {
        setErroDaSenha(mensagemDaRecusa(falha, 'Não foi possível criar a senha. Tente de novo, ou clique em "Agora não" e crie depois, em Configurações.'));
        setConcluindo(false);
        return;
      }
    }

    let novas: Configuracoes;
    try {
      await window.jobhunter.salvarPerfil({ ...(perfil.dados ?? PERFIL_INICIAL), cargos });
      novas = await window.jobhunter.salvarConfiguracoes({
        frequencia,
        primeiroUsoConcluido: true,
        ...(frequencia === 'diaria' && horarioValido(horaDiaria) ? { horaDiaria } : {}),
      });
    } catch {
      // Fechar a janela não reinicia o app (ele só se esconde perto do relógio); por isso o
      // aviso oferece o botão "Reiniciar o app".
      setErro(
        'Não foi possível salvar suas escolhas. Tente de novo. Se o erro continuar, reinicie o app; talvez seja preciso escolher os cargos e a frequência outra vez.',
      );
      setConcluindo(false);
      return;
    }

    try {
      await window.jobhunter.buscarAgora();
    } catch {
      avisar({
        tipo: 'info',
        mensagem: 'Tudo pronto! A primeira busca não começou sozinha: clique em "Buscar agora" para iniciar.',
      });
    }

    navegar('inicio');
    // A confirmação acompanha a pessoa até o Início: sem ela, só a próxima abertura do app
    // mostraria que a senha passou a valer.
    if (senhaCriadaAqui.current) avisar({ tipo: 'sucesso', mensagem: SOBRE_A_SENHA.criada });
    aoConcluir(novas);
  }

  let conteudo: ReactNode;
  let rodape: ReactNode;

  if (carregando) {
    conteudo = (
      <div role="status" className="space-y-3">
        <span className="sr-only">Preparando…</span>
        <Esqueleto className="h-52" />
      </div>
    );
    rodape = null;
  } else if (passo === 1) {
    conteudo = (
      <div className="space-y-4">
        {curriculoAtual && <PreviaDoCurriculo curriculo={curriculoAtual} />}
        <EnvioDeCurriculo
          variante={curriculoAtual ? 'compacta' : 'ampla'}
          aoCarregar={curriculo.definir}
          aoMudarOcupado={setEnviandoCurriculo}
        />
        <p className="flex items-start gap-2 text-xs text-texto-suave">
          <LockKeyhole size={14} className="mt-px shrink-0 text-destaque" aria-hidden="true" />
          <span>
            <span className="font-semibold text-texto">Seu currículo fica só neste computador.</span> Nada dele é enviado
            para a internet.
          </span>
        </p>
        {!curriculoAtual && (
          <p className="text-xs text-texto-apagado">
            Sem o arquivo agora? Pule este passo: depois você pode enviar o currículo ou cadastrar suas competências à mão
            na tela Meu Currículo.
          </p>
        )}
      </div>
    );
    rodape = (
      <>
        <span />
        {curriculoAtual ? (
          <Botao variante="primario" tamanho="g" iconeNoFim={ArrowRight} onClick={() => irPara(2)}>
            Continuar
          </Botao>
        ) : (
          // Pular no meio da leitura deixaria a pessoa sem saber se o currículo escolhido entrou.
          <Botao
            tamanho="g"
            iconeNoFim={ArrowRight}
            disabled={enviandoCurriculo}
            title={enviandoCurriculo ? 'Aguarde a leitura do currículo terminar' : undefined}
            onClick={() => irPara(2)}
          >
            Pular por enquanto
          </Botao>
        )}
      </>
    );
  } else if (passo === 2) {
    conteudo = (
      <div className="space-y-4">
        <CampoDeEtiquetas
          rotulo="Cargos desejados"
          ajuda={`Escreva como costuma aparecer nos anúncios. Dois ou três cargos parecidos trazem mais vagas (até ${LIMITES_DO_PERFIL.cargos}).`}
          exemplo="Ex.: Analista de Dados"
          valores={cargos}
          aoMudar={setCargosEscolhidos}
          rascunho={cargoDigitado}
          aoMudarRascunho={setCargoDigitado}
          maximo={LIMITES_DO_PERFIL.cargos}
          sugerir={sugerirCargos}
          conviteDasSugestoes={CONVITE_DOS_DOIS_IDIOMAS}
          autoFocus
        />
        {plataformas.length > 0 && (
          <p className="flex items-start gap-2 text-xs text-texto-suave">
            <LockKeyhole size={14} className="mt-px shrink-0 text-destaque" aria-hidden="true" />
            <span>
              <span className="font-semibold text-texto">Só estes cargos saem do seu computador.</span> O app os pesquisa em:{' '}
              {listar(plataformas.map((plataforma) => PLATAFORMAS[plataforma].nome))}. Depois, em Vagas em Vista, você pode
              desligar qualquer um desses sites.
            </span>
          </p>
        )}
      </div>
    );
    rodape = (
      <>
        <Botao variante="fantasma" tamanho="g" icone={ArrowLeft} onClick={() => irPara(1)}>
          Voltar
        </Botao>
        <div className="flex items-center gap-3">
          {!podeAvancarDosCargos && <p className="text-xs text-texto-apagado">Adicione pelo menos um cargo para continuar.</p>}
          <Botao
            variante="primario"
            tamanho="g"
            iconeNoFim={ArrowRight}
            disabled={!podeAvancarDosCargos}
            onClick={avancarDosCargos}
          >
            Continuar
          </Botao>
        </div>
      </>
    );
  } else {
    conteudo = (
      <div className="flex flex-col gap-4">
        <div className="overflow-hidden rounded-xl border border-borda">
          <EscolhaDeFrequencia
            valor={frequencia}
            aoMudar={setFrequencia}
            horaDiaria={horaDiaria}
            aoMudarHora={setHoraDiaria}
            recomendada="3h"
          />
        </div>
        {/* Sempre na página, para o botão do rodapé apontar para onde os campos aparecem; vazio, não ocupa espaço. */}
        <div id={idDaSenha} className="empty:hidden">
          <SenhaOpcional
            criada={temSenha}
            aberta={querSenha}
            aoFechar={() => abrirOuFecharSenha(false)}
            valores={novaSenha}
            aoMudar={(valores) => {
              setNovaSenha(valores);
              setErroDaSenha(null);
            }}
            erro={erroDaSenha}
            disabled={concluindo}
          />
        </div>
        {erro && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-perigo-borda bg-perigo-suave px-3.5 py-2.5"
          >
            <p className="flex min-w-0 flex-1 basis-72 items-start gap-2 text-sm text-texto">
              <CircleAlert size={16} className="mt-0.5 shrink-0 text-perigo" aria-hidden="true" />
              {erro}
            </p>
            <BotaoDeReiniciar tamanho="p" />
          </div>
        )}
      </div>
    );
    rodape = (
      <>
        <Botao variante="fantasma" tamanho="g" icone={ArrowLeft} disabled={concluindo} onClick={() => irPara(2)}>
          Voltar
        </Botao>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {/* O convite da senha mora aqui, ao lado de "Concluir": fechado, não aumenta a altura do passo. */}
          {!temSenha && !querSenha && (
            <Botao
              ref={conviteDaSenha}
              tamanho="g"
              icone={KeyRound}
              aria-expanded={false}
              aria-controls={idDaSenha}
              title={`${PARA_QUE_SERVE_A_SENHA} Dá para criar depois, em Configurações.`}
              disabled={concluindo}
              onClick={() => abrirOuFecharSenha(true)}
            >
              <span>
                Criar senha <span className="font-normal text-texto-apagado">(opcional)</span>
              </span>
            </Botao>
          )}
          <Botao variante="primario" tamanho="g" icone={Rocket} carregando={concluindo} onClick={() => void concluir()}>
            Concluir e buscar vagas
          </Botao>
        </div>
      </>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-fundo">
      <main className="mx-auto flex min-h-full w-full max-w-2xl flex-col justify-center px-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Marca tamanho="g" />
          <p className="text-sm text-texto-suave">Configuração inicial · leva uns 2 minutos</p>
        </div>

        <div className="mt-8">
          <Progresso atual={passo} />
        </div>

        <section ref={cartao} className="mt-6 rounded-xl border border-borda bg-superficie p-6" aria-labelledby="titulo-do-passo">
          <p className="text-xs font-semibold tracking-wider text-destaque uppercase">Passo {passo} de 3</p>
          <h1
            ref={titulo}
            id="titulo-do-passo"
            tabIndex={-1}
            className="mt-1 font-titulo text-2xl font-semibold tracking-tight text-texto outline-none"
          >
            {TITULOS[passo].titulo}
          </h1>
          <p className="mt-1.5 text-sm text-texto-suave">{TITULOS[passo].apoio}</p>

          <div key={passo} className="mt-6 animate-surgir">
            {conteudo}
          </div>

          {rodape && <div className="mt-7 flex flex-wrap items-center justify-between gap-3">{rodape}</div>}
        </section>
      </main>
    </div>
  );
}
