// Seção "Senha do app" das Configurações: criar, trocar e remover a senha local que impede
// abrir o app, e bloquear na hora. Diferente do resto da tela, aqui nada é salvo sozinho: cada
// ação tem o seu botão, porque uma senha gravada pela metade deixaria a pessoa do lado de fora.

import { CircleAlert, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { EstadoDoAcesso } from '../../core/dominio.ts';
import { Botao } from '../componentes/Botao.tsx';
import { LinhaDeAjuste } from '../componentes/Controles.tsx';
import { Cartao, Secao } from '../componentes/Estados.tsx';
import { CampoDeSenha, CamposDeNovaSenha } from '../componentes/Senha.tsx';
import { bloquearApp, mensagemDaRecusa, NOVA_SENHA_VAZIA, problemaDaNovaSenha } from '../nucleo/acesso.ts';
import type { ValoresDaNovaSenha } from '../nucleo/acesso.ts';
import { useAvisar } from '../nucleo/avisos.tsx';
import { useDadosDoApp } from '../nucleo/dadosDoApp.tsx';
import { SOBRE_A_SENHA } from '../textos.ts';

function MensagemDeErro({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="flex items-start gap-2 text-sm text-perigo">
      <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      {children}
    </p>
  );
}

/**
 * Depois de uma recusa, devolve o foco ao campo "Senha atual", que volta vazio para nova
 * digitação. Durante o envio os campos ficam desativados, e o foco do teclado se perde; sem
 * isto, quem não usa o mouse teria de recomeçar a navegação desde o início da janela.
 */
function useFocoNaSenhaAtual(enviando: boolean) {
  const campo = useRef<HTMLInputElement>(null);
  const pedido = useRef(false);
  // O campo só aceita o foco depois de voltar a estar ativo, com o envio encerrado.
  useEffect(() => {
    if (enviando || !pedido.current) return;
    pedido.current = false;
    campo.current?.focus();
  }, [enviando]);
  return {
    campo,
    pedirFoco: () => {
      pedido.current = true;
    },
  };
}

/** Sem senha: a explicação honesta do que ela faz e do que não faz, e os campos para criar. */
function CriarSenha({ aoCriar }: { aoCriar: (acesso: EstadoDoAcesso) => void }) {
  const id = useId();
  const [valores, setValores] = useState<ValoresDaNovaSenha>(NOVA_SENHA_VAZIA);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function criar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    const problema = problemaDaNovaSenha(valores);
    setErro(problema);
    if (problema) return;

    setEnviando(true);
    try {
      // Com a senha criada, esta parte da tela dá lugar às opções de quem já tem senha.
      aoCriar(await window.jobhunter.definirSenha({ nova: valores.nova, dica: valores.dica }));
    } catch (falha) {
      setErro(mensagemDaRecusa(falha, 'Não foi possível criar a senha. Tente de novo.'));
      setEnviando(false);
    }
  }

  return (
    <Cartao className="p-5">
      <form className="space-y-5" onSubmit={(evento) => void criar(evento)}>
        <div className="flex items-start gap-3">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-realce text-texto-apagado">
            <KeyRound size={18} aria-hidden="true" />
          </span>
          <div className="min-w-0 space-y-1.5 text-sm text-texto-suave">
            <p>
              <span className="font-medium text-texto">{SOBRE_A_SENHA.oQueFaz}</span> O app passa a pedi-la sempre que for
              aberto.
            </p>
            <p>{SOBRE_A_SENHA.oQueNaoFaz}</p>
            <p>{SOBRE_A_SENHA.semRecuperacao}</p>
          </div>
        </div>

        <CamposDeNovaSenha
          valores={valores}
          aoMudar={(novos) => {
            setValores(novos);
            setErro(null);
          }}
          rotuloDaSenha="Senha"
          idDoErro={`${id}-erro`}
          disabled={enviando}
        />

        {erro && <MensagemDeErro id={`${id}-erro`}>{erro}</MensagemDeErro>}

        <div className="flex justify-end">
          <Botao type="submit" variante="primario" icone={KeyRound} carregando={enviando}>
            Criar senha
          </Botao>
        </div>
      </form>
    </Cartao>
  );
}

interface PropriedadesDoFormulario {
  aoConcluir: (acesso: EstadoDoAcesso) => void;
  aoCancelar: () => void;
}

function TrocarSenha({ dicaAtual, aoConcluir, aoCancelar }: PropriedadesDoFormulario & { dicaAtual: string | null }) {
  const id = useId();
  const [atual, setAtual] = useState('');
  // A dica em uso já vem no campo: quem só quer trocar a senha não a perde sem querer.
  const [valores, setValores] = useState<ValoresDaNovaSenha>({ ...NOVA_SENHA_VAZIA, dica: dicaAtual ?? '' });
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const { campo: campoDaAtual, pedirFoco } = useFocoNaSenhaAtual(enviando);

  async function trocar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    const problema = atual === '' ? 'Digite a senha atual.' : problemaDaNovaSenha(valores);
    setErro(problema);
    if (problema) return;

    setEnviando(true);
    try {
      aoConcluir(await window.jobhunter.definirSenha({ atual, nova: valores.nova, dica: valores.dica }));
    } catch (falha) {
      // A recusa mais comum é a senha atual errada: o campo dela volta vazio, e com o foco, para
      // nova digitação.
      setAtual('');
      setErro(mensagemDaRecusa(falha, 'Não foi possível trocar a senha. Tente de novo.'));
      pedirFoco();
      setEnviando(false);
    }
  }

  return (
    <form className="animate-surgir space-y-4 px-5 pb-5" onSubmit={(evento) => void trocar(evento)}>
      <CampoDeSenha
        ref={campoDaAtual}
        rotulo="Senha atual"
        valor={atual}
        aoMudar={(texto) => {
          setAtual(texto);
          setErro(null);
        }}
        descritoPor={`${id}-erro`}
        autoFocus
        disabled={enviando}
      />
      <CamposDeNovaSenha
        valores={valores}
        aoMudar={(novos) => {
          setValores(novos);
          setErro(null);
        }}
        idDoErro={`${id}-erro`}
        disabled={enviando}
      />

      {erro && <MensagemDeErro id={`${id}-erro`}>{erro}</MensagemDeErro>}

      <div className="flex flex-wrap justify-end gap-2">
        <Botao disabled={enviando} onClick={aoCancelar}>
          Cancelar
        </Botao>
        <Botao type="submit" variante="primario" carregando={enviando}>
          Trocar senha
        </Botao>
      </div>
    </form>
  );
}

function RemoverSenha({ aoConcluir, aoCancelar }: PropriedadesDoFormulario) {
  const id = useId();
  const [atual, setAtual] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const { campo: campoDaAtual, pedirFoco } = useFocoNaSenhaAtual(enviando);

  async function remover(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enviando) return;
    if (atual === '') {
      setErro('Digite a senha atual.');
      return;
    }

    setEnviando(true);
    setErro(null);
    try {
      aoConcluir(await window.jobhunter.removerSenha(atual));
    } catch (falha) {
      setAtual('');
      setErro(mensagemDaRecusa(falha, 'Não foi possível remover a senha. Tente de novo.'));
      pedirFoco();
      setEnviando(false);
    }
  }

  return (
    <form className="animate-surgir space-y-4 px-5 pb-5" onSubmit={(evento) => void remover(evento)}>
      <CampoDeSenha
        ref={campoDaAtual}
        rotulo="Senha atual"
        valor={atual}
        aoMudar={(texto) => {
          setAtual(texto);
          setErro(null);
        }}
        ajuda="Para confirmar que é você quem está pedindo."
        descritoPor={`${id}-erro`}
        autoFocus
        disabled={enviando}
      />

      {erro && <MensagemDeErro id={`${id}-erro`}>{erro}</MensagemDeErro>}

      <div className="flex flex-wrap justify-end gap-2">
        <Botao disabled={enviando} onClick={aoCancelar}>
          Cancelar
        </Botao>
        <Botao type="submit" variante="perigo" carregando={enviando}>
          Remover senha
        </Botao>
      </div>
    </form>
  );
}

interface PropriedadesDaSecao {
  /** `true` quando o app só busca a pedido: os textos não falam de buscas automáticas. */
  buscaManual: boolean;
}

export function SecaoDaSenha({ buscaManual }: PropriedadesDaSecao) {
  const { acesso, definirAcesso } = useDadosDoApp();
  const avisar = useAvisar();
  const id = useId();
  /** Qual formulário está aberto; um de cada vez. */
  const [aberto, setAberto] = useState<'nenhum' | 'trocar' | 'remover'>('nenhum');
  const [bloqueando, setBloqueando] = useState(false);

  function concluir(novo: EstadoDoAcesso, mensagem: string) {
    setAberto('nenhum');
    definirAcesso(novo);
    avisar({ tipo: 'sucesso', mensagem });
  }

  async function bloquear() {
    setBloqueando(true);
    try {
      // Quando dá certo, o processo principal recarrega a janela e esta tela deixa de existir.
      await bloquearApp();
    } catch {
      avisar({ tipo: 'erro', mensagem: 'Não foi possível bloquear o app. Tente de novo.' });
    }
    setBloqueando(false);
  }

  if (!acesso.temSenha) {
    return (
      <Secao titulo="Senha do app" apoio="Opcional. Com ela, o JobHunter só abre para quem souber a senha.">
        <CriarSenha
          aoCriar={(novo) => concluir(novo, SOBRE_A_SENHA.criada)}
        />
      </Secao>
    );
  }

  return (
    <Secao
      titulo="Senha do app"
      apoio={
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck size={15} className="shrink-0 text-sucesso" aria-hidden="true" />
          Senha ativa: o JobHunter só abre para quem souber a senha.
        </span>
      }
    >
      <Cartao className="divide-y divide-borda">
        <LinhaDeAjuste
          titulo="Bloquear agora"
          descricao={`Fecha o que está na tela e pede a senha para voltar. O app também se bloqueia sozinho quando você fecha a janela ou bloqueia o Windows.${
            buscaManual ? '' : ' As buscas automáticas continuam.'
          }`}
          idDoTitulo={`${id}-bloquear`}
          idDaDescricao={`${id}-bloquear-ajuda`}
        >
          {/* O nome do botão para leitores de tela é o título da linha ("Bloquear agora"). */}
          <Botao
            icone={Lock}
            carregando={bloqueando}
            aria-labelledby={`${id}-bloquear`}
            aria-describedby={`${id}-bloquear-ajuda`}
            onClick={() => void bloquear()}
          >
            Bloquear
          </Botao>
        </LinhaDeAjuste>

        <div>
          <LinhaDeAjuste titulo="Trocar senha" descricao="Você vai precisar da senha atual. A dica também pode ser trocada.">
            {aberto !== 'trocar' && <Botao onClick={() => setAberto('trocar')}>Trocar senha</Botao>}
          </LinhaDeAjuste>
          {aberto === 'trocar' && (
            <TrocarSenha
              dicaAtual={acesso.dica}
              aoConcluir={(novo) => concluir(novo, 'Senha trocada. Use a nova na próxima vez que abrir o app.')}
              aoCancelar={() => setAberto('nenhum')}
            />
          )}
        </div>

        <div>
          <LinhaDeAjuste
            titulo="Remover senha"
            descricao="O app volta a abrir sem pedir senha. Seu currículo, suas vagas e seus alertas continuam guardados."
          >
            {aberto !== 'remover' && (
              <Botao variante="perigo" onClick={() => setAberto('remover')}>
                Remover senha
              </Botao>
            )}
          </LinhaDeAjuste>
          {aberto === 'remover' && (
            <RemoverSenha
              aoConcluir={(novo) => concluir(novo, 'Senha removida. O JobHunter volta a abrir sem pedir senha.')}
              aoCancelar={() => setAberto('nenhum')}
            />
          )}
        </div>

        <p className="px-5 py-4 text-xs text-texto-suave">
          {SOBRE_A_SENHA.oQueNaoFaz} {SOBRE_A_SENHA.semRecuperacao}
        </p>
      </Cartao>
    </Secao>
  );
}
