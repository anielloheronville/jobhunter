// Campos da senha do app: o campo de senha com o botão de mostrar e ocultar, e o trio usado
// para criar ou trocar a senha (nova, repetir e dica). Usados na tela de bloqueio, nas
// Configurações e no assistente de primeiro uso.

import { Eye, EyeOff } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import type { ValoresDaNovaSenha } from '../nucleo/acesso.ts';
import { LIMITES_DA_SENHA } from '../textos.ts';
import { CLASSES_DO_CAMPO } from './Controles.tsx';

interface PropriedadesDoCampoDeSenha {
  rotulo: string;
  valor: string;
  aoMudar: (valor: string) => void;
  /** Texto de apoio abaixo do campo. */
  ajuda?: ReactNode;
  /** `id` de outro texto que descreve o campo, por exemplo a mensagem de erro do formulário. */
  descritoPor?: string;
  invalido?: boolean;
  autoFocus?: boolean;
  disabled?: boolean;
  /** "g" para a tela de bloqueio, onde o campo é a única coisa a preencher. */
  tamanho?: 'm' | 'g';
  ref?: Ref<HTMLInputElement>;
}

/**
 * Campo de senha. O texto fica escondido até a pessoa pedir para ver: conferir o que digitou
 * evita errar a senha sem perceber, principalmente ao criá-la.
 */
export function CampoDeSenha({
  rotulo,
  valor,
  aoMudar,
  ajuda,
  descritoPor,
  invalido = false,
  autoFocus = false,
  disabled = false,
  tamanho = 'm',
  ref,
}: PropriedadesDoCampoDeSenha) {
  const id = useId();
  const [visivel, setVisivel] = useState(false);
  const descricoes = [ajuda ? `${id}-ajuda` : '', descritoPor ?? ''].filter(Boolean).join(' ');

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-texto">
        {rotulo}
      </label>
      <div className="relative mt-1.5">
        <input
          ref={ref}
          id={id}
          type={visivel ? 'text' : 'password'}
          value={valor}
          autoFocus={autoFocus}
          disabled={disabled}
          // A senha não é sugerida, corrigida nem guardada pelo navegador embutido.
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-describedby={descricoes || undefined}
          aria-invalid={invalido || undefined}
          onChange={(evento) => aoMudar(evento.target.value)}
          className={`${CLASSES_DO_CAMPO} w-full ${tamanho === 'g' ? 'h-11 pr-11 text-base' : 'pr-10'}`}
        />
        <button
          type="button"
          aria-label={visivel ? 'Ocultar a senha' : 'Mostrar a senha'}
          aria-pressed={visivel}
          title={visivel ? 'Ocultar a senha' : 'Mostrar a senha'}
          disabled={disabled}
          onClick={() => setVisivel((atual) => !atual)}
          className={`absolute top-1/2 right-1 inline-flex -translate-y-1/2 items-center justify-center rounded-md text-texto-suave transition-colors select-none enabled:hover:bg-realce enabled:hover:text-texto disabled:opacity-50 ${
            tamanho === 'g' ? 'size-9' : 'size-7'
          }`}
        >
          {visivel ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
        </button>
      </div>
      {ajuda && (
        <p id={`${id}-ajuda`} className="mt-1.5 text-xs text-texto-apagado">
          {ajuda}
        </p>
      )}
    </div>
  );
}

interface PropriedadesDosCampos {
  valores: ValoresDaNovaSenha;
  aoMudar: (valores: ValoresDaNovaSenha) => void;
  /** "Senha" ao criar a primeira; "Nova senha" ao trocar. */
  rotuloDaSenha?: string;
  /** `id` da mensagem de erro do formulário, quando houver uma na tela. */
  idDoErro?: string;
  focoNaSenha?: boolean;
  disabled?: boolean;
}

/** Os três campos de uma senha nova: a senha, a repetição (contra erro de digitação) e a dica opcional. */
export function CamposDeNovaSenha({
  valores,
  aoMudar,
  rotuloDaSenha = 'Nova senha',
  idDoErro,
  focoNaSenha = false,
  disabled = false,
}: PropriedadesDosCampos) {
  const id = useId();

  return (
    // Lado a lado quando há largura para isso; a medida é a do lugar onde os campos estão, não a da janela.
    <div className="@container">
      <div className="grid gap-4 @md:grid-cols-2">
        <CampoDeSenha
          rotulo={rotuloDaSenha}
          valor={valores.nova}
          aoMudar={(nova) => aoMudar({ ...valores, nova })}
          ajuda={`Pelo menos ${LIMITES_DA_SENHA.minimo} caracteres.`}
          descritoPor={idDoErro}
          autoFocus={focoNaSenha}
          disabled={disabled}
        />
        <CampoDeSenha
          rotulo="Repetir a senha"
          valor={valores.repetida}
          aoMudar={(repetida) => aoMudar({ ...valores, repetida })}
          descritoPor={idDoErro}
          disabled={disabled}
        />
        <div className="@md:col-span-2">
          <label htmlFor={`${id}-dica`} className="block text-sm font-medium text-texto">
            Dica para lembrar a senha <span className="font-normal text-texto-apagado">(opcional)</span>
          </label>
          <input
            id={`${id}-dica`}
            type="text"
            value={valores.dica}
            maxLength={LIMITES_DA_SENHA.dica}
            disabled={disabled}
            autoComplete="off"
            aria-describedby={`${id}-dica-ajuda`}
            onChange={(evento) => aoMudar({ ...valores, dica: evento.target.value })}
            className={`${CLASSES_DO_CAMPO} mt-1.5 w-full`}
          />
          <p id={`${id}-dica-ajuda`} className="mt-1.5 text-xs text-texto-apagado">
            Aparece na tela de bloqueio para quem pedir. Escreva algo que só você entenda, e nunca a própria senha.
          </p>
        </div>
      </div>
    </div>
  );
}
