// O app só abre no navegador links que apontam para sites conhecidos: as plataformas
// de vagas e os sites de busca de cursos. Parte dos endereços vem de conteúdo de
// terceiros, então todos são validados antes de sair do app.

const HOSTS_EXATOS = new Set([
  'www.vagas.com.br',
  'vagas.com.br',
  'www.linkedin.com',
  'www.google.com',
  'www.youtube.com',
  'www.coursera.org',
  'www.udemy.com',
]);
const SUFIXOS_DE_HOST = ['.gupy.io'];

export function linkPermitido(endereco: string): boolean {
  let url: URL;
  try {
    url = new URL(endereco);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return false;
  const host = url.hostname.toLowerCase();
  return HOSTS_EXATOS.has(host) || SUFIXOS_DE_HOST.some((sufixo) => host.endsWith(sufixo));
}
