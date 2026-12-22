// Valida dados/competencias.json.
// Uso: node scripts/validar-dicionario.mjs [caminho-do-json]
// Sai com código 1 e lista os problemas se alguma regra for violada;
// imprime um resumo (competências, termos, contagem por área) quando está tudo certo.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AREAS = [
  'tecnologia', 'dados', 'gestao', 'financas', 'administrativo', 'marketing', 'vendas', 'rh', 'juridico',
  'logistica', 'engenharia', 'industria', 'saude', 'educacao', 'design', 'atendimento', 'idiomas',
  'comportamental', 'ferramentas',
];

// Termos normalizados que não podem ser usados sozinhos (genéricos ou ambíguos em português).
const BLOQUEADOS = new Set([
  'r', 'c', 'go', 'ti', 'rh', 'bi', 'ia', 'office', 'gestao', 'analise', 'dados', 'projetos', 'sistemas',
  'processos', 'qualidade', 'experiencia', 'conhecimento', 'desenvolvimento', 'planejamento', 'controle',
  'suporte', 'comunicacao',
]);

const VERSAO = 1;
// Só há piso para o total: o dicionário cresce a cada versão. O teto de termos por competência
// é folgado e serve para apontar uma lista que provavelmente juntou duas competências.
const MIN_COMPETENCIAS = 380;
const MIN_TERMOS = 1;
const MAX_TERMOS = 20;
const MIN_CARACTERES = 2;
const ID_KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// Mesma normalização usada pelo app para comparar texto e termos (cópia de
// core/match/normalizacao.ts: mude as duas juntas).
const normalizar = (t) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/r\$/g, ' ')
    .replace(/([a-z0-9])\+(?=[a-z0-9])/g, '$1 ')
    .replace(/(^|[^a-z0-9+#])[+#]+(?=[a-z0-9])/g, '$1')
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim();

const textoValido = (v) => typeof v === 'string' && v.trim().length > 0;

function validar(dicionario) {
  const problemas = [];

  if (dicionario === null || typeof dicionario !== 'object' || Array.isArray(dicionario)) {
    return { problemas: ['a raiz do JSON deve ser um objeto com "versao" e "competencias"'] };
  }
  if (dicionario.versao !== VERSAO) {
    problemas.push(`"versao" deve ser ${VERSAO} (encontrado: ${JSON.stringify(dicionario.versao)})`);
  }
  const ignoradas = dicionario.expressoesIgnoradas ?? [];
  if (!Array.isArray(ignoradas) || !ignoradas.every((e) => textoValido(e) && normalizar(e).includes(' '))) {
    problemas.push('"expressoesIgnoradas" deve ser uma lista de textos com duas ou mais palavras');
  }
  if (!Array.isArray(dicionario.competencias)) {
    problemas.push('"competencias" deve ser uma lista');
    return { problemas };
  }

  const { competencias } = dicionario;
  if (competencias.length < MIN_COMPETENCIAS) {
    problemas.push(`total de competências deve ser de pelo menos ${MIN_COMPETENCIAS} (encontrado: ${competencias.length})`);
  }

  const ids = new Map();          // id -> posição
  const rotulos = new Map();      // rótulo -> posição
  const donoDoTermo = new Map();  // termo normalizado -> { onde, termo }
  const porArea = new Map(AREAS.map((a) => [a, 0]));
  let totalTermos = 0;

  competencias.forEach((c, i) => {
    const posicao = `competencias[${i}]`;
    if (c === null || typeof c !== 'object' || Array.isArray(c)) {
      problemas.push(`${posicao}: deve ser um objeto`);
      return;
    }
    const onde = textoValido(c.id) ? `${posicao} (${c.id})` : posicao;

    if (!textoValido(c.id)) {
      problemas.push(`${onde}: "id" ausente ou não é texto`);
    } else {
      if (!ID_KEBAB.test(c.id)) problemas.push(`${onde}: "id" não está em kebab-case ASCII`);
      if (ids.has(c.id)) problemas.push(`${onde}: "id" repetido (já usado em ${ids.get(c.id)})`);
      else ids.set(c.id, posicao);
    }

    if (!textoValido(c.rotulo)) {
      problemas.push(`${onde}: "rotulo" ausente ou não é texto`);
    } else if (rotulos.has(c.rotulo)) {
      problemas.push(`${onde}: "rotulo" repetido "${c.rotulo}" (já usado em ${rotulos.get(c.rotulo)})`);
    } else {
      rotulos.set(c.rotulo, onde);
    }

    if (!textoValido(c.area)) {
      problemas.push(`${onde}: "area" ausente ou não é texto`);
    } else if (!porArea.has(c.area)) {
      problemas.push(`${onde}: "area" inválida "${c.area}"`);
    } else {
      porArea.set(c.area, porArea.get(c.area) + 1);
    }

    if (!Array.isArray(c.termos)) {
      problemas.push(`${onde}: "termos" ausente ou não é uma lista`);
      return;
    }
    if (c.termos.length < MIN_TERMOS || c.termos.length > MAX_TERMOS) {
      problemas.push(`${onde}: deve ter de ${MIN_TERMOS} a ${MAX_TERMOS} termos (encontrado: ${c.termos.length})`);
    }

    const vistosAqui = new Set();
    c.termos.forEach((termo, j) => {
      if (typeof termo !== 'string') {
        problemas.push(`${onde}: termos[${j}] não é texto`);
        return;
      }
      totalTermos++;
      const n = normalizar(termo);
      if (n.length < MIN_CARACTERES) {
        problemas.push(`${onde}: termo "${termo}" tem menos de ${MIN_CARACTERES} caracteres depois de normalizado ("${n}")`);
        return;
      }
      if (BLOQUEADOS.has(n)) problemas.push(`${onde}: termo "${termo}" está na lista de bloqueio ("${n}")`);
      if (vistosAqui.has(n)) {
        problemas.push(`${onde}: termo "${termo}" repetido na mesma competência (normalizado: "${n}")`);
        return;
      }
      vistosAqui.add(n);
      const outro = donoDoTermo.get(n);
      if (outro) problemas.push(`${onde}: termo "${termo}" já pertence a ${outro.onde} como "${outro.termo}" (normalizado: "${n}")`);
      else donoDoTermo.set(n, { onde, termo });
    });
  });

  return { problemas, total: competencias.length, totalTermos, porArea };
}

const padrao = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dados', 'competencias.json');
const caminho = process.argv[2] ? resolve(process.argv[2]) : padrao;

let dicionario;
try {
  dicionario = JSON.parse(readFileSync(caminho, 'utf8'));
} catch (erro) {
  console.error(`Dicionário inválido: ${caminho}`);
  console.error(`  - não foi possível ler o arquivo como JSON: ${erro.message}`);
  process.exit(1);
}

const { problemas, total, totalTermos, porArea } = validar(dicionario);

if (problemas.length > 0) {
  console.error(`Dicionário inválido: ${caminho}`);
  console.error(`${problemas.length} problema(s):`);
  for (const p of problemas) console.error(`  - ${p}`);
  process.exit(1);
}

console.log(`Dicionário válido: ${caminho}`);
console.log(`Competências: ${total}`);
console.log(`Termos: ${totalTermos}`);
console.log('Por área:');
for (const [area, quantidade] of porArea) console.log(`  ${area.padEnd(15)} ${quantidade}`);
