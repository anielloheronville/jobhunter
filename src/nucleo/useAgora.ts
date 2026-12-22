import { useEffect, useState } from 'react';

/**
 * Hora atual (em milissegundos), atualizada de tempos em tempos. Serve para textos como
 * "Próxima busca em 42 min" e "há 5 min" acompanharem o relógio.
 */
export function useAgora(intervaloMs = 30_000): number {
  const [agora, setAgora] = useState(() => Date.now());

  useEffect(() => {
    const atualizar = () => setAgora(Date.now());
    const temporizador = window.setInterval(atualizar, intervaloMs);
    // Ao voltar para a janela depois de um tempo fora, o texto é corrigido na hora.
    window.addEventListener('focus', atualizar);
    return () => {
      window.clearInterval(temporizador);
      window.removeEventListener('focus', atualizar);
    };
  }, [intervaloMs]);

  return agora;
}
