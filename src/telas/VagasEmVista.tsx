// Vagas em Vista: o perfil de busca. Cargos desejados, palavras obrigatórias e a excluir,
// modalidades, plataformas ativas e os atalhos de busca no LinkedIn.

import { Check, CircleAlert, ExternalLink, Info, Save } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { Modalidade, PerfilBusca, Plataforma } from '../../core/dominio.ts';
import { Botao } from '../componentes/Botao.tsx';
import { CampoDeEtiquetas, juntarEtiquetas } from '../componentes/CampoDeEtiquetas.tsx';
import { CartaoMarcavel, Interruptor, LinhaDeAjuste } from '../componentes/Controles.tsx';
import { AvisoDeErro, Cartao, Esqueleto, Secao } from '../componentes/Estados.tsx';
import { Etiqueta } from '../componentes/Etiquetas.tsx';
import { Tela } from '../componentes/Tela.tsx';
import { useAvisar } from '../nucleo/avisos.tsx';
import { useDadosDoApp } from '../nucleo/dadosDoApp.tsx';
import { useTelaPronta } from '../nucleo/prontidao.tsx';
import { useConsulta } from '../nucleo/useConsulta.ts';
import { LIMITES_DO_PERFIL, LISTA_DE_MODALIDADES, LISTA_DE_PLATAFORMAS, NOME_DA_MODALIDADE, PLATAFORMAS } from '../textos.ts';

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

const SEM_PENDENTES: Pendentes = { cargos: '', obrigatorias: '', excluir: '' };

/**
 * Alterações ainda não salvas. Ficam guardadas fora da tela para não se perderem se a
 * pessoa visitar outra tela antes de salvar.
 */
let rascunhoGuardado: PerfilBusca | null = null;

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

export function VagasEmVista() {
  const consulta = useConsulta(() => window.jobhunter.obterPerfil(), ['perfil']);
  useTelaPronta(!consulta.carregando);

  const { resumo, iniciarBusca } = useDadosDoApp();
  const avisar = useAvisar();
  const id = useId();

  const salvo = consulta.dados;
  const [rascunho, setRascunho] = useState<PerfilBusca | null>(rascunhoGuardado);
  const [pendentes, setPendentes] = useState<Pendentes>(SEM_PENDENTES);
  const [salvando, setSalvando] = useState(false);
  const [acabouDeSalvar, setAcabouDeSalvar] = useState(false);

  const atual = rascunho ?? salvo;
  const temTextoPendente = Object.values(pendentes).some((texto) => texto.trim() !== '');
  const alterado = Boolean(salvo && rascunho && !perfisIguais(rascunho, salvo)) || temTextoPendente;

  useEffect(() => {
    rascunhoGuardado = rascunho && salvo && !perfisIguais(rascunho, salvo) ? rascunho : null;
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

  function abrirNoLinkedin(cargo: string) {
    const falhou = () =>
      avisar({ tipo: 'erro', mensagem: 'Não foi possível abrir a busca do LinkedIn no navegador. Tente de novo.' });
    window.jobhunter.abrirBuscaNoLinkedin(cargo).then((abriu) => {
      if (!abriu) falhou();
    }, falhou);
  }

  function alternarModalidade(modalidade: Modalidade, marcada: boolean) {
    if (!atual) return;
    const escolhidas = new Set(atual.modalidades);
    if (marcada) escolhidas.add(modalidade);
    else escolhidas.delete(modalidade);
    alterar({ modalidades: LISTA_DE_MODALIDADES.filter((item) => escolhidas.has(item)) });
  }

  function alternarPlataforma(plataforma: Plataforma, ligada: boolean) {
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
            />

            {semCargos && (
              <p className="flex items-start gap-2 rounded-lg bg-atencao-suave px-3.5 py-2.5 text-sm text-texto">
                <CircleAlert size={16} className="mt-0.5 shrink-0 text-atencao" aria-hidden="true" />
                Sem pelo menos um cargo, o app não tem o que buscar.
              </p>
            )}

            {atual.cargos.length > 0 && (
              <div className="border-t border-borda pt-4">
                <h3 className="text-sm font-medium text-texto">Buscar também no LinkedIn</h3>
                <p className="mt-0.5 text-sm text-texto-suave">
                  O JobHunter não coleta vagas do LinkedIn. Cada atalho abre a busca de vagas do LinkedIn no seu navegador, já
                  com o cargo preenchido.
                </p>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {atual.cargos.map((cargo) => (
                    <li key={cargo} className="max-w-full">
                      <Botao
                        tamanho="p"
                        iconeNoFim={ExternalLink}
                        aria-label={`Buscar ${cargo} no LinkedIn (abre o navegador)`}
                        onClick={() => abrirNoLinkedin(cargo)}
                        className="max-w-full"
                      >
                        <span className="min-w-0 truncate">{cargo}</span>
                      </Botao>
                    </li>
                  ))}
                </ul>
              </div>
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

        <Secao titulo="Plataformas" apoio="Onde o app procura vagas nas buscas automáticas.">
          <Cartao>
            <ul className="divide-y divide-borda">
              {LISTA_DE_PLATAFORMAS.map((plataforma) => (
                <li key={plataforma}>
                  <LinhaDeAjuste
                    titulo={PLATAFORMAS[plataforma].nome}
                    descricao={`Buscar vagas ${PLATAFORMAS[plataforma].em}.`}
                    idDoTitulo={`${id}-${plataforma}`}
                    idDaDescricao={`${id}-${plataforma}-descricao`}
                  >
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
                  titulo="LinkedIn"
                  descricao="Sem busca automática: use os atalhos em “Buscar também no LinkedIn”, acima."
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
