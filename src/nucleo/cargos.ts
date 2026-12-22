// Sugestão do mesmo cargo no outro idioma, para os campos de cargos desejados.

import dadosDosCargos from '../../dados/cargos.json';
import { criarSugestorDeCargos } from '../../core/match/cargos.ts';

export const sugerirCargos = criarSugestorDeCargos(dadosDosCargos);

export const CONVITE_DOS_DOIS_IDIOMAS = 'Para receber vagas nos dois idiomas, adicione também:';
