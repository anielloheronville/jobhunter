// Validação da coleta ("fase 0"): confere, contra os sites reais, se ela funciona.
//
// Uso:  npm run fase0 -- "analista de dados"
//       npm run fase0 -- "vendedor" --fontes=solides,himalayas   (só estas plataformas)
//
// Faz poucas requisições, com o mesmo intervalo que o app usará. Termina com código
// 0 quando pelo menos uma plataforma atende ao critério (busca e descrição
// completa funcionando) e com código 1 caso contrário.

import { criarAdaptadorEmpregos } from '../core/adapters/empregos.ts';
import { criarAdaptadorGupy } from '../core/adapters/gupy.ts';
import { criarAdaptadorHimalayas } from '../core/adapters/himalayas.ts';
import { criarAdaptadorSolides } from '../core/adapters/solides.ts';
import type { Adaptador, Vaga } from '../core/adapters/tipos.ts';
import { criarAdaptadorVagas } from '../core/adapters/vagas.ts';
import { criarClienteHttp, ErroColeta, USER_AGENT_PADRAO } from '../core/coleta/http.ts';
import { semelhancaDeCargo } from '../core/match/normalizacao.ts';

/** Ao menos uma das descrições lidas precisa ser longa; todas curtas indicam que só o trecho veio. */
const DESCRICAO_LONGA = 500;
/** Há anúncios curtos de verdade (visto no Empregos.com.br); abaixo disto, o texto não chegou. */
const DESCRICAO_MINIMA = 100;
const DETALHES_POR_PLATAFORMA = 3;

interface Verificacao {
  nome: string;
  ok: boolean;
  detalhe: string;
}

const descreverErro = (erro: unknown) =>
  erro instanceof ErroColeta ? `${erro.tipo}: ${erro.message}` : erro instanceof Error ? erro.message : String(erro);

async function validar(adaptador: Adaptador, termo: string): Promise<Verificacao[]> {
  const verificacoes: Verificacao[] = [];
  let pagina1: Vaga[] = [];
  let temMais = false;

  try {
    const resultado = await adaptador.buscar({ termo, pagina: 1 });
    pagina1 = resultado.vagas;
    temMais = resultado.temMais;
    const total = resultado.total === null ? '' : ` de ${resultado.total} informadas pelo site`;
    verificacoes.push({ nome: 'Busca', ok: pagina1.length > 0, detalhe: `${pagina1.length} vagas na página 1${total}` });
  } catch (erro) {
    verificacoes.push({ nome: 'Busca', ok: false, detalhe: descreverErro(erro) });
    return verificacoes;
  }
  if (pagina1.length === 0) return verificacoes;

  const camposVazios = pagina1.filter((v) => !v.titulo || !v.empresa || !v.url || !v.publicadaEm).length;
  verificacoes.push({
    nome: 'Campos básicos',
    ok: camposVazios === 0,
    detalhe: camposVazios === 0 ? 'título, empresa, link e data em todas as vagas' : `${camposVazios} vagas com campo faltando`,
  });

  // Se o site deixar de filtrar pelo cargo, a busca continua "funcionando", só que com vagas
  // quaisquer. Por isso a relação dos títulos com o termo também é conferida.
  const relacionadas = pagina1.filter((v) => semelhancaDeCargo(v.titulo, termo) > 0).length;
  verificacoes.push({
    nome: 'Relevância',
    ok: relacionadas * 2 >= pagina1.length,
    detalhe: `${relacionadas} de ${pagina1.length} títulos têm relação com "${termo}"`,
  });

  if (temMais) {
    try {
      const pagina2 = await adaptador.buscar({ termo, pagina: 2 });
      const idsPagina1 = new Set(pagina1.map((v) => v.idExterno));
      const novas = pagina2.vagas.filter((v) => !idsPagina1.has(v.idExterno)).length;
      verificacoes.push({ nome: 'Paginação', ok: novas > 0, detalhe: `${novas} vagas novas na página 2` });
    } catch (erro) {
      verificacoes.push({ nome: 'Paginação', ok: false, detalhe: descreverErro(erro) });
    }
  } else {
    verificacoes.push({ nome: 'Paginação', ok: true, detalhe: 'só uma página de resultados para este termo' });
  }

  try {
    const tamanhos: number[] = [];
    for (const vaga of pagina1.slice(0, DETALHES_POR_PLATAFORMA)) {
      const completa = await adaptador.detalhar(vaga);
      tamanhos.push((completa.descricao ?? '').length);
    }
    verificacoes.push({
      nome: 'Descrição completa',
      ok: tamanhos.every((t) => t >= DESCRICAO_MINIMA) && Math.max(...tamanhos) >= DESCRICAO_LONGA,
      detalhe: `${tamanhos.join(', ')} caracteres nas ${tamanhos.length} primeiras vagas`,
    });
  } catch (erro) {
    verificacoes.push({ nome: 'Descrição completa', ok: false, detalhe: descreverErro(erro) });
  }

  const exemplo = pagina1[0];
  console.log(`  exemplo: ${exemplo.titulo} | ${exemplo.empresa} | ${exemplo.local ?? 'local não informado'} | ${exemplo.publicadaEm}`);
  return verificacoes;
}

const argumentos = process.argv.slice(2);
const OPCAO_DE_FONTES = '--fontes=';
const termo = argumentos.filter((a) => !a.startsWith(OPCAO_DE_FONTES)).join(' ').trim() || 'analista de dados';
const pedidas = argumentos.find((a) => a.startsWith(OPCAO_DE_FONTES))?.slice(OPCAO_DE_FONTES.length).split(',').map((f) => f.trim());
// Script de desenvolvimento: a identificação das consultas pode ser trocada pela variável JOBHUNTER_UA.
const userAgent = process.env.JOBHUNTER_UA || USER_AGENT_PADRAO;
const http = criarClienteHttp({ userAgent });
const [nome, versao = '0'] = userAgent.split('/');
const conhecidos = [
  criarAdaptadorGupy(http),
  criarAdaptadorVagas(http),
  criarAdaptadorSolides(http, { nome, versao }),
  criarAdaptadorEmpregos(http),
  criarAdaptadorHimalayas(http),
];
const desconhecidas = pedidas?.filter((fonte) => !conhecidos.some((a) => a.plataforma === fonte)) ?? [];
if (desconhecidas.length > 0) {
  console.error(`Fonte desconhecida: ${desconhecidas.join(', ')}. Use: ${conhecidos.map((a) => a.plataforma).join(', ')}.`);
  process.exit(2);
}
const adaptadores = pedidas ? conhecidos.filter((a) => pedidas.includes(a.plataforma)) : conhecidos;

console.log(`Fase 0 - validação da coleta para o termo "${termo}"\n`);

let plataformasAprovadas = 0;
for (const adaptador of adaptadores) {
  console.log(`${adaptador.plataforma.toUpperCase()}`);
  const verificacoes = await validar(adaptador, termo);
  for (const v of verificacoes) console.log(`  [${v.ok ? 'OK' : 'FALHOU'}] ${v.nome}: ${v.detalhe}`);
  const essenciais = ['Busca', 'Relevância', 'Descrição completa'];
  const aprovada = essenciais.every((nome) => verificacoes.some((v) => v.nome === nome && v.ok));
  console.log(`  => ${aprovada ? 'atende ao critério' : 'NÃO atende ao critério'}\n`);
  if (aprovada) plataformasAprovadas++;
}

console.log(`Resultado: ${plataformasAprovadas} de ${adaptadores.length} plataformas com busca e descrição funcionando.`);
process.exitCode = plataformasAprovadas > 0 ? 0 : 1;
