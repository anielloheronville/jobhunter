// Vagas em Vista: o perfil de busca. Cargos desejados, palavras obrigatórias e a excluir,
// modalidades, plataformas ativas e os atalhos de busca em outros sites.

import { Check, CircleAlert, ClipboardPaste, ExternalLink, Info, Save } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { Modalidade, PerfilBusca, PlataformaDeBusca, SiteDeBusca } from '../../core/dominio.ts';
import { Botao, LinkBotao } from '../componentes/Botao.tsx';
import { CampoDeEtiquetas, juntarEtiquetas } from '../componentes/CampoDeEtiquetas.tsx';
import { CartaoMarcavel, Interruptor, LinhaDeAjuste, Seletor } from '../componentes/Controles.tsx';
import { AvisoDeErro, Cartao, Esqueleto, Secao } from '../componentes/Estados.tsx';
import { Etiqueta } from '../componentes/Etiquetas.tsx';
import { Tela } from '../componentes/Tela.tsx';
import { useAvisar } from '../nucleo/avisos.tsx';
import { CONVITE_DOS_DOIS_IDIOMAS, sugerirCargos } from '../nucleo/cargos.ts';
import { useDadosDoApp } from '../nucleo/dadosDoApp.tsx';
import { useTelaPronta } from '../nucleo/prontidao.tsx';
import { enderecoDe } from '../nucleo/rotas.ts';
import { useConsulta } from '../nucleo/useConsulta.ts';
import {
  LIMITES_DO_PERFIL,
  LISTA_DE_MODALIDADES,
  LISTA_DE_PLATAFORMAS,
  LISTA_DE_SITES_DE_ATALHO,
  listar,
  NOME_DA_MODALIDADE,
  PLATAFORMAS,
  SITES_DE_ATALHO,
} from '../textos.ts';
import { guardarRascunhoDoPerfil, rascunhoDoPerfil } from './rascunhoDoPerfil.ts';
import { PARAMETRO_DE_ANALISAR } from './rascunhoDaVagaColada.ts';

const DESCRICAO_DA_MODALIDADE: Record<Modalidade, string> = {
  remoto: 'Trabalho de casa.',
  hibrido: 'Parte em casa, parte na empresa.',
  presencial: 'Todos os dias na empresa.',
};

interface Pendentes {
  cargos: string;
  obrigatorias: string;
  excluir: string;
}

/** Sites em que o atalho não leva o cargo. */
const SEM_CARGO_NO_LINK = LISTA_DE_SITES_DE_ATALHO.filter((site) => !SITES_DE_ATALHO[site].levaCargo).map(
  (site) => SITES_DE_ATALHO[site].nome,
);

const SEM_PENDENTES: Pendentes = { cargos: '', obrigatorias: '', excluir: '' };

function perfisIguais(a: PerfilBusca, b: PerfilBusca): boolean {
  const comparavel = (perfil: PerfilBusca) =>
    JSON.stringify([
      perfil.cargos,
      perfil.obrigatorias,
      perfil.excluir,
      [...perfil.modalidades].sort(),
      [...perfil.plataformas].sort(),
    ]);
  return comparavel(a) === comparavel(b);
}

/**
 * Atalhos para os sites que o app não consulta. A pessoa escolhe um dos cargos dela e o site; a
 * busca abre no navegador.
 */
function BuscaEmOutrosSites({ cargos }: { cargos: string[] }) {
  const avisar = useAvisar();
  const id = useId();
  const [escolhido, setEscolhido] = useState('');
  // O cargo escolhido pode ter saído da lista desde então.
  const cargo = cargos.includes(escolhido) ? escolhido : (cargos[0] ?? '');

  function abrir(site: SiteDeBusca) {
    const falhou = () =>
      avisar({ tipo: 'erro', mensagem: `Não foi possível abrir a busca no navegador (${SITES_DE_ATALHO[site].nome}). Tente de novo.` });
    window.jobhunter.abrirBuscaNoSite(site, cargo).then((abriu) => {
      if (!abriu) falhou();
    }, falhou);
  }

  return (
    <Cartao className="space-y-4 p-5">
      {cargos.length > 0 ? (
        <div>
          <label htmlFor={`${id}-cargo`} className="text-sm font-medium text-texto">
            Cargo para buscar
          </label>
          <div className="mt-1.5">
            <Seletor
              id={`${id}-cargo`}
              value={cargo}
              onChange={(evento) => setEscolhido(evento.target.value)}
              className="w-full max-w-sm"
            >
              {cargos.map((opcao) => (
                <option key={opcao} value={opcao}>
                  {opcao}
                </option>
              ))}
            </Seletor>
          </div>
        </div>
      ) : (
        <p className="text-sm text-texto-suave">Adicione um cargo em “O que você procura”, acima, para usar os atalhos.</p>
      )}

      <ul className="flex flex-wrap gap-2" aria-label="Sites">
        {LISTA_DE_SITES_DE_ATALHO.map((site) => {
          const { nome, observacao, levaCargo } = SITES_DE_ATALHO[site];
          return (
            <li key={site}>
              <Botao
                tamanho="p"
                iconeNoFim={ExternalLink}
                disabled={levaCargo && cargo === ''}
                aria-label={
                  levaCargo
                    ? `Buscar ${cargo} no site ${nome} (abre o navegador)`
                    : `Abrir a busca de vagas do site ${nome} (abre o navegador)`
                }
                onClick={() => abrir(site)}
              >
                <span>
                  {nome}
                  {observacao && <span className="font-normal text-texto-apagado"> ({observacao})</span>}
                </span>
              </Botao>
            </li>
          );
        })}
      </ul>

      <p className="text-sm text-texto-suave">
        {listar(SEM_CARGO_NO_LINK)} abrem sem o cargo: digite-o na página do site.
      </p>
      <p className="text-sm text-texto-suave">
        A busca abre no seu navegador, com a sua própria conta, e o app não lê nada desses sites. Para ver o match de uma vaga
        encontrada lá, copie o texto dela e use “Analisar uma vaga”.
      </p>
      <LinkBotao href={enderecoDe('vagas', PARAMETRO_DE_ANALISAR)} variante="suave" icone={ClipboardPaste}>
        Analisar uma vaga
      </LinkBotao>

      <p className="flex items-start gap-2 border-t border-borda pt-4 text-xs text-texto-suave">
        <Info size={14} className="mt-px shrink-0 text-texto-apagado" aria-hidden="true" />
        <span>
          <span className="font-semibold text-texto">Por que o app não pede a sua conta do LinkedIn?</span> O LinkedIn não
          oferece a busca de vagas a outros aplicativos e pode restringir a conta de quem usa uma ferramenta automática.
        </span>
      </p>
    </Cartao>
  );
}

export function VagasEmVista() {
  const consulta = useConsulta(() => window.jobhunter.obterPerfil(), ['perfil']);
  useTelaPronta(!consulta.carregando);

  const { resumo, iniciarBusca } = useDadosDoApp();
  const avisar = useAvisar();
  const id = useId();

  const salvo = consulta.dados;
  const [rascunho, setRascunho] = useState<PerfilBusca | null>(rascunhoDoPerfil);
  const [pendentes, setPendentes] = useState<Pendentes>(SEM_PENDENTES);
  const [salvando, setSalvando] = useState(false);
  const [acabouDeSalvar, setAcabouDeSalvar] = useState(false);

  const atual = rascunho ?? salvo;
  const temTextoPendente = Object.values(pendentes).some((texto) => texto.trim() !== '');
  const alterado = Boolean(salvo && rascunho && !perfisIguais(rascunho, salvo)) || temTextoPendente;

  useEffect(() => {
    // Enquanto o perfil salvo não chega, não há com o que comparar: o que está guardado fica.
    if (salvo) guardarRascunhoDoPerfil(rascunho && !perfisIguais(rascunho, salvo) ? rascunho : null);
  }, [rascunho, salvo]);

  function alterar(mudancas: Partial<PerfilBusca>) {
    if (!atual) return;
    setRascunho({ ...atual, ...mudancas });
    setAcabouDeSalvar(false);
  }

  function descartar() {
    setRascunho(null);
    setPendentes(SEM_PENDENTES);
  }

  async function salvar() {
    if (!atual || salvando) return;
    // O que estiver digitado e ainda não virou etiqueta entra junto.
    const paraSalvar: PerfilBusca = {
      ...atual,
      cargos: juntarEtiquetas(atual.cargos, [pendentes.cargos], LIMITES_DO_PERFIL.cargos),
      obrigatorias: juntarEtiquetas(atual.obrigatorias, [pendentes.obrigatorias], LIMITES_DO_PERFIL.obrigatorias),
      excluir: juntarEtiquetas(atual.excluir, [pendentes.excluir], LIMITES_DO_PERFIL.excluir),
    };

    setSalvando(true);
    try {
      const gravado = await window.jobhunter.salvarPerfil(paraSalvar);
      consulta.definir(gravado);
      setRascunho(null);
      setPendentes(SEM_PENDENTES);
      setAcabouDeSalvar(true);
      resumo.recarregar();
      avisar({
        tipo: 'sucesso',
        mensagem: 'Alterações salvas. As próximas buscas já usam essas escolhas.',
        acao: gravado.cargos.length > 0 ? { rotulo: 'Buscar agora', executar: iniciarBusca } : undefined,
      });
    } catch {
      avisar({ tipo: 'erro', mensagem: 'Não foi possível salvar as alterações. Tente de novo em instantes.' });
    } finally {
      setSalvando(false);
    }
  }

  function alternarModalidade(modalidade: Modalidade, marcada: boolean) {
    if (!atual) return;
    const escolhidas = new Set(atual.modalidades);
    if (marcada) escolhidas.add(modalidade);
    else escolhidas.delete(modalidade);
    alterar({ modalidades: LISTA_DE_MODALIDADES.filter((item) => escolhidas.has(item)) });
  }

  function alternarPlataforma(plataforma: PlataformaDeBusca, ligada: boolean) {
    if (!atual) return;
    const escolhidas = new Set(atual.plataformas);
    if (ligada) escolhidas.add(plataforma);
    else escolhidas.delete(plataforma);
    alterar({ plataformas: LISTA_DE_PLATAFORMAS.filter((item) => escolhidas.has(item)) });
  }

  const acoes = atual ? (
    <>
      <p role="status" className="flex items-center gap-1.5 text-xs text-texto-suave">
        {alterado ? (
          <>
            <span aria-hidden="true" className="size-2 rounded-full bg-atencao" />
            Alterações não salvas
          </>
        ) : acabouDeSalvar ? (
          <>
            <Check size={14} className="text-sucesso" aria-hidden="true" />
            Alterações salvas
          </>
        ) : null}
      </p>
      {alterado && (
        <Botao variante="fantasma" disabled={salvando} onClick={descartar}>
          Descartar
        </Botao>
      )}
      <Botao variante="primario" icone={Save} carregando={salvando} disabled={!alterado} onClick={() => void salvar()}>
        Salvar alterações
      </Botao>
    </>
  ) : undefined;

  let conteudo: ReactNode;
  if (!atual) {
    conteudo = consulta.carregando ? (
      <div role="status" className="space-y-6">
        <span className="sr-only">Carregando…</span>
        <Esqueleto className="h-56" />
        <Esqueleto className="h-48" />
        <Esqueleto className="h-32" />
      </div>
    ) : (
      <AvisoDeErro mensagem={consulta.erro ?? 'Não foi possível carregar suas escolhas.'} aoTentarDeNovo={consulta.recarregar} />
    );
  } else {
    const semCargos = atual.cargos.length === 0 && pendentes.cargos.trim() === '';
    conteudo = (
      <div className="space-y-8">
        <Secao titulo="O que você procura">
          <Cartao className="space-y-5 p-5">
            <CampoDeEtiquetas
              rotulo="Cargos desejados"
              ajuda={`O app busca vagas com esses nomes. Escreva como costuma aparecer nos anúncios. Até ${LIMITES_DO_PERFIL.cargos} cargos.`}
              exemplo="Ex.: Analista de Dados"
              valores={atual.cargos}
              aoMudar={(cargos) => alterar({ cargos })}
              rascunho={pendentes.cargos}
              aoMudarRascunho={(texto) => setPendentes((anteriores) => ({ ...anteriores, cargos: texto }))}
              maximo={LIMITES_DO_PERFIL.cargos}
              sugerir={sugerirCargos}
              conviteDasSugestoes={CONVITE_DOS_DOIS_IDIOMAS}
            />

            {semCargos && (
              <p className="flex items-start gap-2 rounded-lg bg-atencao-suave px-3.5 py-2.5 text-sm text-texto">
                <CircleAlert size={16} className="mt-0.5 shrink-0 text-atencao" aria-hidden="true" />
                Sem pelo menos um cargo, o app não tem o que buscar.
              </p>
            )}
          </Cartao>
        </Secao>

        <Secao titulo="Refinar os resultados" apoio="Opcional. Ajuda o app a trazer vagas mais próximas do que você quer.">
          <Cartao className="space-y-6 p-5">
            <CampoDeEtiquetas
              rotulo="Palavras obrigatórias"
              ajuda="Uma ferramenta, uma área ou um idioma, por exemplo. A vaga só gera alerta se trouxer todas estas palavras. Sem alguma delas, ela continua na lista, com match menor."
              exemplo="Ex.: Excel"
              valores={atual.obrigatorias}
              aoMudar={(obrigatorias) => alterar({ obrigatorias })}
              rascunho={pendentes.obrigatorias}
              aoMudarRascunho={(texto) => setPendentes((anteriores) => ({ ...anteriores, obrigatorias: texto }))}
              maximo={LIMITES_DO_PERFIL.obrigatorias}
            />
            <CampoDeEtiquetas
              rotulo="Palavras a excluir"
              ajuda="Vagas com essas palavras no título não aparecem."
              exemplo="Ex.: Estágio"
              valores={atual.excluir}
              aoMudar={(excluir) => alterar({ excluir })}
              rascunho={pendentes.excluir}
              aoMudarRascunho={(texto) => setPendentes((anteriores) => ({ ...anteriores, excluir: texto }))}
              maximo={LIMITES_DO_PERFIL.excluir}
            />
          </Cartao>
        </Secao>

        <Secao titulo="Modalidade de trabalho" apoio="Sem nenhuma marcada, o app traz vagas de qualquer modalidade.">
          <fieldset>
            <legend className="sr-only">Modalidades de trabalho aceitas</legend>
            <div className="grid gap-3 @xl:grid-cols-3">
              {LISTA_DE_MODALIDADES.map((modalidade) => (
                <CartaoMarcavel
                  key={modalidade}
                  marcado={atual.modalidades.includes(modalidade)}
                  aoMudar={(marcada) => alternarModalidade(modalidade, marcada)}
                  descricao={DESCRICAO_DA_MODALIDADE[modalidade]}
                >
                  {NOME_DA_MODALIDADE[modalidade]}
                </CartaoMarcavel>
              ))}
            </div>
          </fieldset>
        </Secao>

        <Secao
          titulo="Plataformas"
          apoio="Onde o app procura vagas nas buscas automáticas. Só os cargos que você informou são enviados às que estiverem ligadas."
        >
          <Cartao>
            <ul className="divide-y divide-borda">
              {LISTA_DE_PLATAFORMAS.map((plataforma) => (
                <li key={plataforma}>
                  <LinhaDeAjuste
                    titulo={PLATAFORMAS[plataforma].nome}
                    descricao={PLATAFORMAS[plataforma].explicacao}
                    idDoTitulo={`${id}-${plataforma}`}
                    idDaDescricao={`${id}-${plataforma}-descricao`}
                  >
                    {resumo.dados?.fontesNovas.includes(plataforma) && <Etiqueta tom="destaque">Nova no app</Etiqueta>}
                    <Interruptor
                      ligado={atual.plataformas.includes(plataforma)}
                      aoMudar={(ligada) => alternarPlataforma(plataforma, ligada)}
                      rotuladoPor={`${id}-${plataforma}`}
                      descritoPor={`${id}-${plataforma}-descricao`}
                    />
                  </LinhaDeAjuste>
                </li>
              ))}
              <li>
                <LinhaDeAjuste
                  titulo="LinkedIn, Indeed, Catho e outros"
                  descricao="Sem busca automática: use os atalhos em “Buscar também em outros sites”, logo abaixo."
                >
                  <Etiqueta tom="neutro" icone={Info}>
                    Só atalho
                  </Etiqueta>
                </LinhaDeAjuste>
              </li>
            </ul>
          </Cartao>
          {atual.plataformas.length === 0 && (
            <p className="mt-3 flex items-start gap-2 rounded-lg bg-atencao-suave px-3.5 py-2.5 text-sm text-texto">
              <CircleAlert size={16} className="mt-0.5 shrink-0 text-atencao" aria-hidden="true" />
              Com todas as plataformas desligadas, o app não busca vagas.
            </p>
          )}
        </Secao>

        <Secao titulo="Buscar também em outros sites" apoio="Escolha o cargo e clique no site.">
          <BuscaEmOutrosSites cargos={atual.cargos} />
        </Secao>
      </div>
    );
  }

  return (
    <Tela
      titulo="Vagas em Vista"
      apoio="Diga o que você procura. O app usa essas escolhas em todas as buscas."
      largura="estreita"
      acoes={acoes}
    >
      {conteudo}
    </Tela>
  );
}
