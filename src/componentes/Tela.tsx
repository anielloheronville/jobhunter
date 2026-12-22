// Moldura comum das telas: cabeçalho fixo (título, frase de apoio e ações) e conteúdo com
// rolagem própria.

import { useEffect } from 'react';
import type { ReactNode } from 'react';

type Largura = 'normal' | 'estreita';

const LIMITE: Record<Largura, string> = {
  normal: 'max-w-6xl',
  estreita: 'max-w-3xl',
};

interface Propriedades {
  titulo: string;
  /** Frase curta que explica a tela. */
  apoio?: ReactNode;
  /** Botões alinhados à direita do título. */
  acoes?: ReactNode;
  /** "estreita" para formulários, que ficam melhores com linhas mais curtas. */
  largura?: Largura;
  /**
   * "rolagem": o conteúdo rola inteiro, com margens (padrão).
   * "livre": a tela cuida do próprio espaço e das próprias rolagens (por exemplo, lista e detalhe lado a lado).
   */
  corpo?: 'rolagem' | 'livre';
  children: ReactNode;
}

export function Tela({ titulo, apoio, acoes, largura = 'normal', corpo = 'rolagem', children }: Propriedades) {
  // O título da janela acompanha a tela, o que também ajuda leitores de tela.
  useEffect(() => {
    document.title = `${titulo} · JobHunter`;
  }, [titulo]);

  const limite = corpo === 'livre' ? '' : `mx-auto ${LIMITE[largura]}`;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="shrink-0 border-b border-borda px-8 py-5">
        <div className={`flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-3 ${limite}`}>
          <div className="min-w-0">
            <h1 className="font-titulo text-xl font-semibold tracking-tight text-texto">{titulo}</h1>
            {apoio && <p className="mt-0.5 text-sm text-texto-suave">{apoio}</p>}
          </div>
          {acoes && <div className="flex shrink-0 flex-wrap items-center gap-2">{acoes}</div>}
        </div>
      </header>

      {corpo === 'livre' ? (
        <div className="flex min-h-0 flex-1">{children}</div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-8 py-6">
          {/* `@container`: o conteúdo se reorganiza pela largura disponível aqui, não pela da janela. */}
          <div className={`@container w-full ${limite}`}>{children}</div>
        </div>
      )}
    </div>
  );
}
