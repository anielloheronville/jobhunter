// Seção "Atualizações" das Configurações: a versão em uso, a opção "Atualizar sozinho" e o que
// está acontecendo com a versão nova (procurando, baixando, pronta para instalar).

import { Download, ExternalLink, RefreshCw, RotateCw } from 'lucide-react';
import { useId, useState } from 'react';
import type { EstadoDaAtualizacao } from '../../core/dominio.ts';
import { Botao } from '../componentes/Botao.tsx';
import { Interruptor, LinhaDeAjuste } from '../componentes/Controles.tsx';
import { Cartao, Secao } from '../componentes/Estados.tsx';
import { useInstalarAtualizacao } from '../nucleo/atualizacao.ts';
import { useAvisar } from '../nucleo/avisos.tsx';
import { useDadosDoApp } from '../nucleo/dadosDoApp.tsx';
import { useAgora } from '../nucleo/useAgora.ts';
import { numero, tempoRelativoEmFrase } from '../textos.ts';

const BYTES_POR_MB = 1024 * 1024;

/** Uma frase sobre a versão nova, para a linha da versão em uso. */
function descreverSituacao(estado: EstadoDaAtualizacao, agora: number): string {
  const { versaoNova, tamanho } = estado;
  switch (estado.situacao) {
    case 'indisponivel':
      return 'Só o app instalado pode se atualizar.';
    case 'sem-consulta':
      return 'O app ainda não verificou se há uma versão nova.';
    case 'procurando':
      return 'Procurando uma versão nova…';
    case 'em-dia':
      return `Você está com a versão mais recente${
        estado.consultadaEm ? ` (verificado ${tempoRelativoEmFrase(estado.consultadaEm, agora)})` : ''
      }.`;
    case 'disponivel':
      return `A versão ${versaoNova} está disponível${tamanho ? ` (até ${numero(Math.ceil(tamanho / BYTES_POR_MB))} MB)` : ''}.`;
    case 'baixando':
      return `Baixando a versão ${versaoNova}: ${estado.progresso ?? 0}%. Você pode continuar usando o app.`;
    case 'pronta':
      return `A versão ${versaoNova} está pronta. Ela é instalada quando você clicar em "Reiniciar e atualizar", e leva menos de um minuto.`;
    case 'instalando':
      return `Instalando a versão ${versaoNova}. O app vai fechar e abrir de novo.`;
  }
}

interface PropriedadesDaSecao {
  atualizarSozinho: boolean;
  aoMudar: (atualizarSozinho: boolean) => void;
}

export function SecaoDeAtualizacoes({ atualizarSozinho, aoMudar }: PropriedadesDaSecao) {
  const { atualizacao } = useDadosDoApp();
  const avisar = useAvisar();
  const agora = useAgora();
  const id = useId();
  const { instalar, instalando } = useInstalarAtualizacao();
  const [pedindo, setPedindo] = useState(false);
  const estado = atualizacao.dados;

  async function pedir(acao: () => Promise<EstadoDaAtualizacao>) {
    setPedindo(true);
    try {
      atualizacao.definir(await acao());
    } catch {
      avisar({ tipo: 'erro', mensagem: 'Não foi possível atender ao pedido. Tente de novo.' });
    } finally {
      setPedindo(false);
    }
  }

  const situacao = estado?.situacao;
  let botao = null;
  if (situacao === 'pronta' || situacao === 'instalando') {
    botao = (
      <Botao variante="primario" icone={RotateCw} carregando={instalando || situacao === 'instalando'} onClick={instalar}>
        Reiniciar e atualizar
      </Botao>
    );
  } else if (situacao === 'disponivel' || situacao === 'baixando') {
    botao = (
      <Botao
        variante="primario"
        icone={Download}
        carregando={pedindo || situacao === 'baixando'}
        onClick={() => void pedir(() => window.jobhunter.baixarAtualizacao())}
      >
        {situacao === 'baixando' ? 'Baixando…' : 'Baixar'}
      </Botao>
    );
  } else if (situacao !== undefined && situacao !== 'indisponivel') {
    botao = (
      <Botao
        icone={RefreshCw}
        carregando={pedindo || situacao === 'procurando'}
        onClick={() => void pedir(() => window.jobhunter.procurarAtualizacao())}
      >
        Verificar agora
      </Botao>
    );
  }

  return (
    <Secao
      titulo="Atualizações"
      apoio="Como o JobHunter recebe correções e novidades."
      acao={
        <Botao
          variante="fantasma"
          tamanho="p"
          iconeNoFim={ExternalLink}
          onClick={() => void window.jobhunter.abrirPaginaDasVersoes().catch(() => undefined)}
        >
          O que mudou em cada versão
        </Botao>
      }
    >
      <Cartao className="divide-y divide-borda">
        <LinhaDeAjuste
          titulo="Atualizar sozinho"
          descricao="O app verifica no GitHub, algumas vezes por dia, se há uma versão nova, baixa e avisa quando ela está pronta. Nenhum dado seu é enviado. Desligado, ele só verifica quando você pede."
          idDoTitulo={`${id}-sozinho`}
          idDaDescricao={`${id}-sozinho-ajuda`}
        >
          <Interruptor
            ligado={atualizarSozinho}
            aoMudar={aoMudar}
            rotuladoPor={`${id}-sozinho`}
            descritoPor={`${id}-sozinho-ajuda`}
          />
        </LinhaDeAjuste>

        <div>
          <LinhaDeAjuste
            titulo={estado ? `Versão ${estado.versaoAtual}` : 'Versão do app'}
            descricao={
              estado ? (
                // Só a mudança de situação é anunciada; o percentual mudaria a todo instante.
                <span aria-live={situacao === 'baixando' ? 'off' : 'polite'}>{descreverSituacao(estado, agora)}</span>
              ) : atualizacao.erro ? (
                atualizacao.erro
              ) : (
                'Carregando…'
              )
            }
          >
            {botao}
          </LinhaDeAjuste>
          {situacao === 'baixando' && (
            <div className="px-5 pb-4">
              <div
                role="progressbar"
                aria-label="Download da atualização"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={estado?.progresso ?? 0}
                className="h-1.5 overflow-hidden rounded-full bg-realce-forte"
              >
                <div
                  className="h-full rounded-full bg-destaque transition-[width] duration-300"
                  style={{ width: `${estado?.progresso ?? 0}%` }}
                />
              </div>
            </div>
          )}
          {estado?.erro && (
            <p role="alert" className="px-5 pb-4 text-sm text-perigo">
              {estado.erro}
            </p>
          )}
        </div>
      </Cartao>
    </Secao>
  );
}
