// Avisos do Windows sobre vagas novas (o texto não mostra vaga nenhuma com o app bloqueado) e sobre
// uma versão nova do app, e o registro dos avisos já emitidos, para recolhê-los da central de
// notificações quando o app é bloqueado ou tem os dados apagados. Não depende do Electron, para
// ser testado sozinho.

import type { Alerta } from '../core/dominio.ts';

export interface TextoDeNotificacao {
  title: string;
  body: string;
}

/**
 * Texto do aviso de uma busca que encontrou vagas compatíveis; `null` quando não há o que avisar.
 * Com o app bloqueado, o aviso não diz o título da vaga nem a empresa: quem está diante do
 * computador pode não ser quem sabe a senha.
 */
export function textoDoAvisoDeVagas(alertas: Alerta[], bloqueado: boolean): TextoDeNotificacao | null {
  if (alertas.length === 0) return null;
  if (bloqueado) return { title: 'Há novas vagas compatíveis', body: 'Abra o JobHunter para ver.' };

  // A lista chega do maior match para o menor.
  const [melhor] = alertas;
  return alertas.length === 1
    ? {
        title: `Nova vaga com ${melhor.score}% de match`,
        body: `${melhor.vaga.titulo}\n${melhor.vaga.empresa}`,
      }
    : {
        title: `${alertas.length} novas vagas compatíveis`,
        body: `A melhor: ${melhor.vaga.titulo} (${melhor.score}%). Clique para ver todas.`,
      };
}

/** Texto do aviso de versão nova pronta para instalar. Não mostra dado nenhum da pessoa. */
export function textoDoAvisoDeAtualizacao(versao: string): TextoDeNotificacao {
  return {
    title: 'Atualização do JobHunter pronta',
    body: `Abra o app e clique em "Reiniciar e atualizar" para usar a versão ${versao}.`,
  };
}

/** De qual versão nova a pessoa já foi avisada, e quando. */
export interface AvisoDeVersao {
  versao: string;
  em: string;
}

const LEMBRAR_DA_VERSAO_DEPOIS_DE_MS = 3 * 24 * 60 * 60_000;

/** Avisa uma vez quando a versão fica pronta e lembra de tempos em tempos enquanto ela não é instalada. */
export function horaDeAvisarDaVersao(versao: string, anterior: AvisoDeVersao | null, agora: Date): boolean {
  if (anterior?.versao !== versao) return true;
  const passou = agora.getTime() - Date.parse(anterior.em);
  // Com a data do último aviso no futuro (relógio do Windows acertado), conta como hora de avisar.
  return !(passou >= 0 && passou < LEMBRAR_DA_VERSAO_DEPOIS_DE_MS);
}

/** O que o registro precisa de uma notificação: saber tirá-la da tela e da central de notificações. */
export interface NotificacaoEmitida {
  close(): void;
}

/**
 * Quantos avisos ficam guardados para poderem ser recolhidos depois. Passando disto, o mais
 * antigo é recolhido na hora, para nenhum ficar na central de notificações fora do alcance do app.
 */
const MAXIMO_DE_AVISOS_GUARDADOS = 20;

/**
 * Guarda as notificações emitidas enquanto o app está aberto. Um aviso mostrado com o app
 * desbloqueado traz título de vaga e empresa e continua na central de notificações do Windows
 * depois de sair da tela; é por aqui que ele é recolhido quando o app é bloqueado.
 */
export function criarRegistroDeNotificacoes(maximo = MAXIMO_DE_AVISOS_GUARDADOS) {
  /** Da mais antiga para a mais nova. O valor diz se o texto mostra dados de vagas. */
  const guardadas = new Map<NotificacaoEmitida, boolean>();

  function recolher(notificacao: NotificacaoEmitida): void {
    guardadas.delete(notificacao);
    try {
      notificacao.close();
    } catch {
      // O aviso já não existe para o sistema: não há o que recolher.
    }
  }

  return {
    guardar(notificacao: NotificacaoEmitida, mostraDados: boolean): void {
      guardadas.set(notificacao, mostraDados);
      while (guardadas.size > maximo) {
        const [maisAntiga] = guardadas.keys();
        recolher(maisAntiga);
      }
    },

    /** Deixa de guardar uma notificação que nem chegou a aparecer. */
    esquecer(notificacao: NotificacaoEmitida): void {
      guardadas.delete(notificacao);
    },

    /** Recolhe os avisos que mostram dados de vagas. Os genéricos ficam. */
    recolherAsQueMostramDados(): void {
      for (const [notificacao, mostraDados] of [...guardadas]) {
        if (mostraDados) recolher(notificacao);
      }
    },

    recolherTodas(): void {
      for (const notificacao of [...guardadas.keys()]) recolher(notificacao);
    },

    quantas: (): number => guardadas.size,
  };
}
