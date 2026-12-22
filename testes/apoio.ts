// Dados compartilhados pelos testes.

import { criarDicionario } from '../core/match/dicionario.ts';

// Dicionário pequeno e fixo, para os testes não dependerem de dados/competencias.json.
export const DICIONARIO_DE_TESTE = criarDicionario({
  versao: 1,
  competencias: [
    { id: 'sql', rotulo: 'SQL', area: 'dados', termos: ['sql', 'banco de dados sql'] },
    { id: 'python', rotulo: 'Python', area: 'tecnologia', termos: ['python'] },
    { id: 'power-bi', rotulo: 'Power BI', area: 'dados', termos: ['power bi', 'powerbi'] },
    { id: 'excel', rotulo: 'Excel', area: 'ferramentas', termos: ['excel', 'excel avançado'] },
    { id: 'gestao-de-projetos', rotulo: 'Gestão de Projetos', area: 'gestao', termos: ['gestão de projetos', 'gerenciamento de projetos'] },
    { id: 'csharp', rotulo: 'C#', area: 'tecnologia', termos: ['c#'] },
    { id: 'node', rotulo: 'Node.js', area: 'tecnologia', termos: ['node.js', 'nodejs'] },
    { id: 'proatividade', rotulo: 'Proatividade', area: 'comportamental', termos: ['proatividade', 'perfil proativo'] },
  ],
});
