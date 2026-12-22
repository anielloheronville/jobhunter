// Com que opção a Central de Alertas abre. O padrão é mostrar todos; o indicador "Alertas não
// lidos" do Início pede só os não lidos, para abrir o mesmo conjunto que ele conta.

export type ExibicaoDeAlertas = 'todos' | 'nao-lidos';

let pedida: ExibicaoDeAlertas | null = null;

/** Define a opção com que a Central vai abrir na próxima vez. */
export function prepararExibicaoDeAlertas(exibicao: ExibicaoDeAlertas): void {
  pedida = exibicao;
}

/** A opção pedida para a próxima abertura; "todos" quando ninguém pediu outra. */
export function exibicaoPedidaDeAlertas(): ExibicaoDeAlertas {
  return pedida ?? 'todos';
}

/** Chamada pela Central depois de abrir: o pedido vale para uma abertura só. */
export function esquecerExibicaoPedidaDeAlertas(): void {
  pedida = null;
}
