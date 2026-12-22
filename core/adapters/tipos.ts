// Contrato comum a todos os conectores de plataformas de vagas.

export type Plataforma = 'gupy' | 'vagas';

export type Modalidade = 'remoto' | 'hibrido' | 'presencial';

export interface Vaga {
  plataforma: Plataforma;
  /** Identificador da vaga na plataforma de origem. */
  idExterno: string;
  /** Link para a vaga original; é para onde o usuário é levado. */
  url: string;
  titulo: string;
  empresa: string;
  /** "Cidade / UF" ou o que a plataforma informar. */
  local: string | null;
  modalidade: Modalidade | null;
  nivel: string | null;
  /** Data de publicação no formato AAAA-MM-DD. */
  publicadaEm: string | null;
  /** Data limite de candidatura no formato AAAA-MM-DD. */
  prazo: string | null;
  /** Texto do salário, só quando a vaga informa um valor. */
  salario: string | null;
  /** Trecho exibido na listagem, quando a plataforma não entrega o texto completo. */
  resumo: string | null;
  /** Descrição completa. `null` até `detalhar` ser chamado, nas plataformas que exigem isso. */
  descricao: string | null;
}

export interface FiltroBusca {
  termo: string;
  modalidade?: Modalidade;
  /** Página de resultados, começando em 1. */
  pagina?: number;
}

export interface ResultadoBusca {
  vagas: Vaga[];
  /** Total de vagas informado pela plataforma, quando disponível. */
  total: number | null;
  temMais: boolean;
}

export interface Adaptador {
  plataforma: Plataforma;
  buscar(filtro: FiltroBusca): Promise<ResultadoBusca>;
  /** Completa a vaga com a descrição integral. Não faz requisição se ela já estiver preenchida. */
  detalhar(vaga: Vaga): Promise<Vaga>;
}
