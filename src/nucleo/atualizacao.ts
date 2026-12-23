// O pedido para reiniciar e instalar a versão nova, feito da barra lateral ou das Configurações.

import { useCallback, useState } from 'react';
import { rascunhoDaVagaColada } from '../telas/rascunhoDaVagaColada.ts';
import { rascunhoDoPerfil } from '../telas/rascunhoDoPerfil.ts';
import { useAvisar } from './avisos.tsx';
import { enviarPendencias } from './pendencias.ts';

const CHAVE_DO_AVISO = 'instalar-atualizacao';

/** O que a pessoa perderia se o app reiniciasse agora; `null` quando está tudo salvo. */
function oQueSePerde(): string | null {
  const perdas: string[] = [];
  if (rascunhoDoPerfil()) perdas.push('Há alterações em Vagas em Vista que ainda não foram salvas.');
  if (rascunhoDaVagaColada().texto.trim() !== '') perdas.push('Há um texto em "Analisar uma vaga" que ainda não foi analisado.');
  return perdas.length > 0 ? perdas.join(' ') : null;
}

/** Reinicia o app para instalar a versão nova. Antes, avisa se houver algo por salvar. */
export function useInstalarAtualizacao() {
  const avisar = useAvisar();
  const [instalando, setInstalando] = useState(false);

  const reiniciar = useCallback(async () => {
    setInstalando(true);
    try {
      await enviarPendencias();
      // Quando dá certo o app fecha antes de responder; uma resposta traz o que deu errado.
      const { erro } = await window.jobhunter.instalarAtualizacao();
      if (erro) avisar({ tipo: 'erro', chave: CHAVE_DO_AVISO, mensagem: erro });
    } catch {
      avisar({ tipo: 'erro', chave: CHAVE_DO_AVISO, mensagem: 'Não foi possível instalar a atualização agora. Tente de novo.' });
    } finally {
      setInstalando(false);
    }
  }, [avisar]);

  const instalar = useCallback(() => {
    const perda = oQueSePerde();
    if (perda === null) {
      void reiniciar();
      return;
    }
    avisar({
      tipo: 'info',
      chave: CHAVE_DO_AVISO,
      mensagem: `${perda} Reiniciar agora descarta esse conteúdo.`,
      acao: { rotulo: 'Reiniciar assim mesmo', executar: () => void reiniciar() },
    });
  }, [avisar, reiniciar]);

  return { instalar, instalando };
}
