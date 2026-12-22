// O app só abre no navegador links que apontam para sites conhecidos: as plataformas
// de vagas, os sites dos atalhos de busca e os de cursos. Parte dos endereços vem de conteúdo de
// terceiros, então todos são validados antes de sair do app.

const HOSTS_EXATOS = new Set([
  'www.vagas.com.br',
  'vagas.com.br',
  'vagas.solides.com.br',
  'www.empregos.com.br',
  'himalayas.app',
  'www.linkedin.com',
  'br.indeed.com',
  'www.catho.com.br',
  'www.infojobs.com.br',
  'trampos.co',
  'remotar.com.br',
  'www.geekhunter.com',
  'servicos.mte.gov.br',
  'portal.ciee.org.br',
  'www.google.com',
  'www.youtube.com',
  'www.coursera.org',
  'www.udemy.com',
]);
const SUFIXOS_DE_HOST = ['.gupy.io', '.vagas.solides.com.br'];

/**
 * O mínimo exigido de qualquer endereço, conhecido ou não: https e sem usuário nem senha (o que
 * vem antes do "@" serve para fazer um endereço parecer outro). Devolve `null` se não atender.
 */
export function lerLinkSeguro(endereco: string): URL | null {
  let url: URL;
  try {
    url = new URL(endereco);
  } catch {
    return null;
  }
  return url.protocol === 'https:' && url.username === '' && url.password === '' ? url : null;
}

export function linkPermitido(endereco: string): boolean {
  const host = lerLinkSeguro(endereco)?.hostname.toLowerCase();
  if (host === undefined) return false;
  return HOSTS_EXATOS.has(host) || SUFIXOS_DE_HOST.some((sufixo) => host.endsWith(sufixo));
}
