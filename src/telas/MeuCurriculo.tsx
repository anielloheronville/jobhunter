// Meu Currículo: envio do arquivo, competências identificadas (com adição e remoção manual)
// e a garantia de que tudo fica neste computador.

import { FileText, ListChecks, LockKeyhole, PencilLine, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type { CompetenciaDoCurriculo, Curriculo } from '../../core/dominio.ts';
import { Botao } from '../componentes/Botao.tsx';
import { CampoDeCompetencia } from '../componentes/CampoDeCompetencia.tsx';
import { AvisoDeErro, Cartao, Secao } from '../componentes/Estados.tsx';
import { Tela } from '../componentes/Tela.tsx';
import { EnvioDeCurriculo } from '../curriculo/EnvioDeCurriculo.tsx';
import { explicarFalhaAoAdicionar } from '../nucleo/acoesDeVaga.ts';
import { useAvisar } from '../nucleo/avisos.tsx';
import { useDadosDoApp } from '../nucleo/dadosDoApp.tsx';
import { useTelaPronta } from '../nucleo/prontidao.tsx';
import { useConsulta } from '../nucleo/useConsulta.ts';
import { avisoDeCurriculoCarregado, dataEHora, numero } from '../textos.ts';

function AvisoDePrivacidade() {
  return (
    <p className="flex items-start gap-2 text-xs text-texto-suave">
      <LockKeyhole size={14} className="mt-px shrink-0 text-destaque" aria-hidden="true" />
      <span>
        <span className="font-semibold text-texto">Seu currículo fica só neste computador.</span> O arquivo é lido aqui mesmo,
        e nada dele é enviado para a internet.
      </span>
    </p>
  );
}

function CartaoDoArquivo({ curriculo, aoRemover }: { curriculo: Curriculo; aoRemover: () => Promise<void> }) {
  const [confirmando, setConfirmando] = useState(false);
  const [removendo, setRemovendo] = useState(false);

  async function remover() {
    setRemovendo(true);
    await aoRemover();
    setRemovendo(false);
    setConfirmando(false);
  }

  return (
    <Cartao className="p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-destaque-suave text-destaque">
          {curriculo.nomeArquivo ? <FileText size={22} aria-hidden="true" /> : <ListChecks size={22} aria-hidden="true" />}
        </span>
        <div className="min-w-0 flex-1 basis-52">
          <h2 className="truncate text-sm font-semibold text-texto" title={curriculo.nomeArquivo ?? undefined}>
            {curriculo.nomeArquivo ?? 'Competências adicionadas manualmente'}
          </h2>
          <p className="mt-0.5 text-xs text-texto-suave">
            Atualizado em {dataEHora(curriculo.atualizadoEm)}
            {curriculo.nomeArquivo && ` · ${numero(curriculo.caracteres)} caracteres lidos`}
          </p>
        </div>
        {!confirmando && (
          <Botao variante="perigo" icone={Trash2} onClick={() => setConfirmando(true)}>
            Remover currículo
          </Botao>
        )}
      </div>

      {confirmando && (
        <div
          role="group"
          aria-label="Confirmar remoção do currículo"
          className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-perigo-borda bg-perigo-suave px-4 py-3"
        >
          <p className="min-w-0 flex-1 basis-64 text-sm text-texto">
            <span className="font-semibold">Remover o currículo e todas as competências?</span> As vagas deixam de mostrar o
            percentual de match até você enviar outro.
          </p>
          <div className="flex shrink-0 gap-2">
            <Botao autoFocus disabled={removendo} onClick={() => setConfirmando(false)}>
              Cancelar
            </Botao>
            <Botao variante="perigo" carregando={removendo} onClick={() => void remover()}>
              Sim, remover
            </Botao>
          </div>
        </div>
      )}
    </Cartao>
  );
}

function EtiquetaRemovivel({
  competencia,
  removendo,
  aoRemover,
}: {
  competencia: CompetenciaDoCurriculo;
  removendo: boolean;
  aoRemover: () => void;
}) {
  const manual = competencia.origem === 'manual';
  return (
    <li
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full bg-realce py-1 pr-1 pl-3 text-sm text-texto transition-opacity ${
        removendo ? 'opacity-50' : ''
      }`}
    >
      {manual && <PencilLine size={12} className="shrink-0 text-texto-apagado" aria-hidden="true" />}
      <span className="truncate">{competencia.rotulo}</span>
      {manual && <span className="sr-only"> (adicionada por você)</span>}
      <button
        type="button"
        aria-label={`Remover ${competencia.rotulo}`}
        disabled={removendo}
        onClick={aoRemover}
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-texto-apagado transition-colors enabled:hover:bg-realce-forte enabled:hover:text-texto"
      >
        <X size={13} aria-hidden="true" />
      </button>
    </li>
  );
}

export function MeuCurriculo() {
  const consulta = useConsulta(() => window.jobhunter.obterCurriculo(), ['curriculo']);
  useTelaPronta(!consulta.carregando);

  const { resumo } = useDadosDoApp();
  const avisar = useAvisar();
  const [removendoId, setRemovendoId] = useState<string | null>(null);

  const curriculo = consulta.dados ?? null;
  const competencias = curriculo?.competencias ?? [];
  const temArquivo = Boolean(curriculo?.nomeArquivo);
  const haManuais = competencias.some((competencia) => competencia.origem === 'manual');

  function aoCarregar(novo: Curriculo) {
    consulta.definir(novo);
    resumo.recarregar();
    // As competências adicionadas à mão são mantidas pelo app; o aviso diz isso e conta só as demais.
    avisar({ tipo: 'sucesso', mensagem: avisoDeCurriculoCarregado(novo.competencias, 'logo abaixo') });
  }

  /** Devolve `true` quando adicionou; se não, a explicação que aparece junto do campo. */
  async function adicionar(rotulo: string): Promise<true | string> {
    try {
      consulta.definir(await window.jobhunter.adicionarCompetencia(rotulo));
      resumo.recarregar();
      return true;
    } catch {
      return explicarFalhaAoAdicionar(rotulo);
    }
  }

  /** Desfaz uma remoção: a competência volta como era (lida do arquivo ou adicionada à mão). */
  async function restaurar(competencia: CompetenciaDoCurriculo) {
    try {
      consulta.definir(await window.jobhunter.restaurarCompetencia(competencia));
      resumo.recarregar();
    } catch {
      avisar({
        tipo: 'erro',
        mensagem: `Não foi possível devolver "${competencia.rotulo}" às suas competências. Adicione de novo em Meu Currículo.`,
      });
    }
  }

  async function remover(competencia: CompetenciaDoCurriculo) {
    setRemovendoId(competencia.id);
    try {
      consulta.definir(await window.jobhunter.removerCompetencia(competencia.id));
      avisar({
        tipo: 'sucesso',
        mensagem: `"${competencia.rotulo}" saiu das suas competências.`,
        acao: { rotulo: 'Desfazer', executar: () => void restaurar(competencia) },
      });
    } catch {
      avisar({ tipo: 'erro', mensagem: `Não foi possível remover "${competencia.rotulo}". Tente de novo.` });
    } finally {
      setRemovendoId(null);
    }
  }

  async function removerCurriculo() {
    try {
      await window.jobhunter.removerCurriculo();
      consulta.definir(null);
      resumo.recarregar();
      avisar({ tipo: 'sucesso', mensagem: 'Currículo removido deste computador.' });
    } catch {
      avisar({ tipo: 'erro', mensagem: 'Não foi possível remover o currículo. Tente de novo.' });
    }
  }

  return (
    <Tela
      titulo="Meu Currículo"
      apoio="Envie seu currículo e revise as competências que o app usa para calcular o match."
      largura="estreita"
    >
      <div className="space-y-7">
        {consulta.erro && consulta.dados === undefined && (
          <AvisoDeErro mensagem="Não foi possível verificar se já existe um currículo guardado." aoTentarDeNovo={consulta.recarregar} />
        )}

        <div className="space-y-3">
          {curriculo && <CartaoDoArquivo curriculo={curriculo} aoRemover={removerCurriculo} />}

          {/*
            A área de envio existe desde o primeiro instante (o campo de arquivo precisa estar
            sempre na página); só fica invisível enquanto não se sabe se já há um currículo.
          */}
          <div className={consulta.carregando ? 'invisible' : undefined}>
            <EnvioDeCurriculo variante={temArquivo ? 'compacta' : 'ampla'} aoCarregar={aoCarregar} />
          </div>

          <AvisoDePrivacidade />
        </div>

        {!consulta.carregando && (
          <Secao
            titulo={curriculo ? `Suas competências (${competencias.length})` : 'Prefere começar sem o arquivo?'}
            apoio={
              curriculo
                ? 'O match de cada vaga é calculado com esta lista. Tire o que não faz sentido e acrescente o que faltou.'
                : 'Você pode adicionar suas competências uma a uma. O match das vagas passa a ser calculado com elas.'
            }
          >
            <Cartao className="space-y-5 p-5">
              {curriculo &&
                (competencias.length > 0 ? (
                  <div>
                    <ul className="flex flex-wrap gap-2" aria-label="Competências do currículo">
                      {competencias.map((competencia) => (
                        <EtiquetaRemovivel
                          key={competencia.id}
                          competencia={competencia}
                          removendo={removendoId === competencia.id}
                          aoRemover={() => void remover(competencia)}
                        />
                      ))}
                    </ul>
                    {haManuais && (
                      <p className="mt-3 flex items-center gap-1.5 text-xs text-texto-apagado">
                        <PencilLine size={12} aria-hidden="true" />
                        Adicionada por você
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="rounded-lg bg-atencao-suave px-3.5 py-3 text-sm text-texto">
                    <span className="font-semibold">
                      {temArquivo ? 'Não identificamos competências neste currículo.' : 'Sua lista de competências está vazia.'}
                    </span>{' '}
                    Adicione as suas no campo abaixo para o app conseguir calcular o match.
                  </p>
                ))}

              <CampoDeCompetencia
                aoAdicionar={adicionar}
                jaAdicionadas={competencias.map((competencia) => competencia.rotulo)}
                rotulo={curriculo ? 'Adicionar competência' : 'Adicionar competência manualmente'}
              />
            </Cartao>
          </Secao>
        )}
      </div>
    </Tela>
  );
}
