// Gravações que uma tela ainda está segurando, à espera de a pessoa parar de mexer (o controle
// deslizante e os horários das Configurações, por exemplo). Quem vai trocar a janela inteira,
// como o botão de bloquear, pede antes que tudo seja enviado: bloquear recarrega a janela, e o
// que estivesse esperando se perderia sem aviso.

type Envio = () => Promise<void>;

const envios = new Set<Envio>();

/**
 * Registra a função que envia na hora o que a tela ainda esperava para gravar. Devolve outra,
 * que cancela o registro (para quando a tela sai).
 */
export function registrarPendencia(enviar: Envio): () => void {
  envios.add(enviar);
  return () => {
    envios.delete(enviar);
  };
}

/** Envia tudo o que as telas ainda esperavam para gravar e aguarda as respostas. */
export async function enviarPendencias(): Promise<void> {
  await Promise.allSettled([...envios].map((enviar) => enviar()));
}
