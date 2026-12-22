# JobHunter

**Português** · [English](README.en.md)

App gratuito para Windows que procura vagas por você, compara cada uma com o seu currículo e avisa quando aparece uma vaga compatível.

Feito para quem está em busca de recolocação: você carrega o currículo, diz quais cargos procura e o JobHunter passa a buscar sozinho, em segundo plano. Para cada vaga ele mostra o percentual de match e o que falta no seu currículo.

> **Situação:** em desenvolvimento. A primeira versão pública ainda está sendo preparada; quando sair, o instalador ficará na página de [Releases](https://github.com/anielloheronville/jobhunter/releases).

## O que ele faz

- **Lê o seu currículo** em PDF ou Word (.docx) e identifica suas competências. Você pode corrigir e completar a lista.
- **Busca vagas na Gupy e no Vagas.com** para até cinco cargos, na frequência que você escolher (de hora em hora, a cada 3 ou 6 horas, uma vez por dia ou só quando você pedir).
- **Mostra o match de 0 a 100%** em cada vaga, com as partes da nota à vista: competências, cargo e palavras obrigatórias.
- **Aponta os gaps:** o que aquela vaga pede e o seu currículo não tem, e também o que o conjunto das vagas do cargo mais pede.
- **Sugere onde estudar:** para cada competência que falta, atalhos de busca de cursos no Google, YouTube, Coursera e Udemy.
- **Central de Alertas:** vaga nova que atinge o limite de match que você definiu (80% por padrão) e traz todas as suas palavras obrigatórias vira alerta, com notificação do Windows.
- **Organiza a sua busca:** salvar, marcar candidatura enviada, ignorar, e filtros por situação, modalidade, plataforma e match mínimo.
- **Atalho para o LinkedIn:** abre no navegador a pesquisa de vagas do cargo. O app não coleta nada do LinkedIn.
- **Trabalha em segundo plano:** fica no ícone perto do relógio e pode iniciar junto com o Windows. Há horário de silêncio para as notificações.
- **Senha para abrir o app (opcional):** guardada só neste computador, é pedida ao abrir o app, depois que a janela é fechada e quando a tela do Windows é bloqueada. Você cria, troca ou remove a senha em Configurações.

O JobHunter não se candidata por você. Para cada vaga ele abre a página original, e a candidatura é feita lá.

## Seus dados ficam com você

- Currículo, vagas e histórico ficam **só no seu computador**. Não há conta, cadastro nem servidor.
- O app **não envia o currículo a lugar nenhum** e não tem telemetria.
- O que sai do computador são os **cargos que você procura**, enviados como termo de busca à Gupy e ao Vagas.com, do mesmo jeito que uma pesquisa feita no site.
- Os atalhos de cursos e do LinkedIn abrem o seu navegador com a pesquisa pronta: só quando você clica, o nome da competência vai para o site escolhido (Google, YouTube, Coursera ou Udemy) e o cargo vai para o LinkedIn.
- O match é calculado por regras fixas, no próprio app, a partir de um dicionário de competências. Não há inteligência artificial nem serviço externo no cálculo.
- A senha do app, opcional, fica só neste computador e nunca em texto puro. Ela **impede abrir o app, mas não criptografa os arquivos**: quem souber onde eles ficam guardados ainda consegue ler os dados por fora do JobHunter. Senha esquecida não tem recuperação; o caminho é apagar os dados do app e começar de novo.

## Como instalar

1. Baixe o instalador (`JobHunter-Setup-<versão>.exe`) na página de [Releases](https://github.com/anielloheronville/jobhunter/releases).
2. Abra o arquivo. A instalação é de um clique e não pede senha de administrador.
3. Siga os três passos do primeiro uso: currículo, cargos e frequência das buscas.

**Requisitos:** Windows 10 ou 11, 64 bits.

**Sobre o aviso do Windows.** O instalador ainda não tem assinatura digital. Por isso o Windows pode mostrar a tela "O Windows protegeu o computador". Para continuar, clique em **Mais informações** e depois em **Executar assim mesmo**. Baixe o instalador somente da página de Releases deste repositório.

**Para atualizar,** baixe a versão nova e instale por cima. Seus dados são mantidos.

**Para encerrar,** clique com o botão direito no ícone do JobHunter perto do relógio e escolha **Sair**. Fechar a janela só esconde o app, para as buscas continuarem.

## Uso responsável das plataformas

O JobHunter é um projeto independente. **Não é afiliado à Gupy, ao Vagas.com nem ao LinkedIn.**

Ele lê somente páginas públicas de vagas, em ritmo baixo: uma requisição por vez em cada site, com intervalo de alguns segundos, poucas páginas por busca e identificação própria nas requisições. Se uma plataforma recusar as consultas, o app para de consultá-la por 24 horas.

## Limitações conhecidas

- Currículo digitalizado como imagem (PDF sem texto) não é lido. Nesse caso, informe as competências à mão na tela Meu Currículo.
- O match depende do dicionário de competências do app. Termos muito específicos podem não ser reconhecidos; você pode adicioná-los ao seu currículo dentro do app.
- Quando um site muda o formato das páginas, a busca naquela plataforma pode parar até sair uma versão nova.
- O Vagas.com pode recusar consultas quando recebe muitas em pouco tempo (aconteceu nos testes). Quando isso acontece, o app pausa essa plataforma por 24 horas, e as vagas dela que ainda não tiveram a descrição lida ficam com a análise preliminar até lá.

## Stack

- **App:** Electron 45 · TypeScript estrito
- **Interface:** React 19 · Vite 8 · Tailwind CSS 4 (temas claro e escuro)
- **Banco:** SQLite local, pelo módulo `node:sqlite` do próprio Node (sem módulo nativo para compilar)
- **Currículo:** `pdfjs-dist` (PDF) e `mammoth` (.docx), lidos no ambiente isolado da interface
- **Coleta:** `fetch` com fila por site, intervalos e suspensão automática · `node-html-parser`
- **Testes:** `node --test`, com o Node executando TypeScript direto
- **Instalador:** `electron-builder` (NSIS, um clique, sem administrador)

## Desenvolvimento local

**Pré-requisito:** Node.js 24 ou mais recente.

```bash
npm install
npm run dev        # abre o app com recarga automática da interface
```

## Comandos

```bash
npm run dev        # modo de desenvolvimento
npm start          # compila e abre o app como na versão final
npm test           # testes
npm run typecheck  # confere os tipos
npm run build      # compila a interface (dist/) e o processo principal (dist-electron/)
npm run dist       # gera o instalador em release/
npm run fase0      # confere os conectores contra os sites reais (faz requisições de verdade)
```

`npm run fase0 -- "analista de dados"` valida a coleta para o cargo informado. Use com moderação.

## Testes

```bash
npm test && npm run typecheck
```

Os testes cobrem o motor (busca, alertas, agendamento, regras de coleta), o cálculo de match e de gaps, a deduplicação e os conectores. Nenhum teste acessa a rede.

Os testes dos conectores usam respostas gravadas dos sites. Essas gravações são cópias de conteúdo de terceiros e não acompanham o repositório; sem elas, esses testes são pulados e os demais rodam normalmente. Para conferir os conectores contra os sites reais, use `npm run fase0`.

## Estrutura

```
jobhunter/
├── core/                 # o motor do app, sem depender do Electron
│   ├── adapters/         # conectores das plataformas (Gupy, Vagas.com)
│   ├── coleta/           # cliente de rede com limites, validação de links, limpeza de texto
│   ├── database/         # SQLite local: esquema, repositório, deduplicação
│   ├── match/            # dicionário, cálculo do match, seções da descrição, gaps
│   ├── servicos/         # agendamento das buscas
│   └── motor.ts          # as operações que a interface chama
├── electron/             # processo principal: janela, ícone perto do relógio, notificações, ponte
├── src/                  # interface em React (telas, componentes, leitura do currículo)
├── dados/                # dicionário de competências (competencias.json)
├── testes/               # testes (as respostas gravadas dos sites ficam fora do repositório)
└── scripts/              # build, modo de desenvolvimento e validações
```

## Como contribuir

- **Dicionário de competências.** Faltou uma competência ou um jeito de escrevê-la? Edite `dados/competencias.json` e confira com `node scripts/validar-dicionario.mjs`.
- **Relatos de uso.** Um match que pareceu errado ou uma vaga lida de forma estranha é informação valiosa. Abra uma [issue](https://github.com/anielloheronville/jobhunter/issues) descrevendo o cargo e o que você esperava, sem incluir dados pessoais nem o seu currículo.
- **Conectores.** Correções quando uma plataforma muda o formato das páginas.

## Segurança

Encontrou uma falha de segurança? Relate em privado, como explica a [política de segurança](SECURITY.md). Baixe o instalador somente da página de Releases deste repositório.

## Licença

[MIT](LICENSE). Você pode usar, copiar e modificar o código, mantendo o aviso de autoria. O app é oferecido como está, sem garantia.
