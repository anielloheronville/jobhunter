# JobHunter

**Português** · [English](README.en.md)

App gratuito para Windows que procura vagas por você, compara cada uma com o seu currículo e avisa quando aparece uma vaga compatível.

Feito para quem está em busca de recolocação: você carrega o currículo, diz quais cargos procura e o JobHunter passa a buscar sozinho, em segundo plano. Para cada vaga ele mostra o percentual de match e o que falta no seu currículo.

> **Situação:** versão de teste. A mais recente é a 0.1.2, na página de [Releases](https://github.com/anielloheronville/jobhunter/releases), marcada como pré-lançamento. O app ainda foi pouco usado fora do ambiente de desenvolvimento; se algo falhar, conte em [Issues](https://github.com/anielloheronville/jobhunter/issues), sem colar o currículo nem dados pessoais.

## O que ele faz

- **Lê o seu currículo** em PDF ou Word (.docx) e identifica suas competências. Você pode corrigir e completar a lista.
- **Busca vagas em cinco sites:** Gupy, Vagas.com, Sólides Vagas, Empregos.com.br e Himalayas (só vagas remotas). São até cinco cargos, na frequência que você escolher (de hora em hora, a cada 3 ou 6 horas, uma vez por dia ou só quando você pedir), e cada site pode ser ligado ou desligado.
- **Vagas em português e em inglês:** os sites procuram o cargo como você o escreveu. Quando há vagas em inglês para ele, o app sugere o nome equivalente ("Cientista de Dados" e "Data Scientist") e você adiciona com um clique. As competências são reconhecidas nos dois idiomas.
- **Mostra o match de 0 a 100%** em cada vaga, com as partes da nota à vista: competências, cargo e palavras obrigatórias.
- **Aponta os gaps:** o que aquela vaga pede e o seu currículo não tem, e também o que o conjunto das vagas do cargo mais pede.
- **Sugere onde estudar:** para cada competência que falta, atalhos de busca de cursos no Google, YouTube, Coursera e Udemy.
- **Central de Alertas:** vaga nova que atinge o limite de match que você definiu (80% por padrão) e traz todas as suas palavras obrigatórias vira alerta, com notificação do Windows.
- **Organiza a sua busca:** salvar, marcar candidatura enviada, ignorar, e filtros por situação, modalidade, fonte e match mínimo.
- **Atalhos para outros sites:** você escolhe o cargo e o app abre a busca no seu navegador, com a sua própria conta, no LinkedIn, Indeed, Catho, InfoJobs, Google, Trampos, Remotar ou GeekHunter. No SINE e no CIEE ele abre a página de vagas, e o cargo é digitado lá. O app não lê nada desses sites.
- **Analisar uma vaga:** encontrou uma vaga em outro lugar? Copie o texto do anúncio, cole no app e veja o match e o que falta, como nas vagas que ele mesmo encontra.
- **Trabalha em segundo plano:** fica no ícone perto do relógio e pode iniciar junto com o Windows. Há horário de silêncio para as notificações.
- **Atualiza-se sozinho:** quando sai uma versão nova, o app baixa e avisa; você reinicia na hora ou deixa para depois. Dá para desligar em Configurações.
- **Senha para abrir o app (opcional):** guardada só neste computador, é pedida ao abrir o app, depois que a janela é fechada e quando a tela do Windows é bloqueada. Você cria, troca ou remove a senha em Configurações.

O JobHunter não se candidata por você. Cada vaga mostra de que site veio e abre a página original, e a candidatura é feita lá.

## Seus dados ficam com você

- Currículo, vagas e histórico ficam **só no seu computador**. Não há conta, cadastro nem servidor.
- O app **não envia o currículo a lugar nenhum** e não tem telemetria.
- O que sai do computador são os **cargos que você procura**, enviados como termo de busca aos sites que estiverem ligados entre Gupy, Vagas.com, Sólides Vagas, Empregos.com.br e Himalayas, do mesmo jeito que uma pesquisa feita no site.
- Quando uma versão nova do app traz mais um site de vagas, ele **começa desligado** para quem já usava o app: os seus cargos só vão para ele se você ligar.
- Para se atualizar, o app consulta a **página deste projeto no GitHub** algumas vezes por dia. Nenhum dado seu nem identificação do computador é enviado; como em qualquer site, o GitHub vê o endereço de internet (IP) de quem consulta. Em Configurações você pode desligar isso e verificar só quando quiser.
- Os atalhos de cursos e de outros sites de vagas abrem o seu navegador com a pesquisa pronta: só quando você clica, o nome da competência ou o cargo vai para o site escolhido.
- O texto que você cola em "Analisar uma vaga" fica só no seu computador. Se você informar o link do anúncio, o app não o acessa: ele serve para você abrir a página depois.
- O app **não pede a sua conta do LinkedIn** nem de nenhum outro site. O LinkedIn não oferece a busca de vagas a outros aplicativos e pode restringir a conta de quem usa uma ferramenta automática.
- O match é calculado por regras fixas, no próprio app, a partir de um dicionário de competências. Não há inteligência artificial nem serviço externo no cálculo.
- A senha do app, opcional, fica só neste computador e nunca em texto puro. Ela **impede abrir o app, mas não criptografa os arquivos**: quem souber onde eles ficam guardados ainda consegue ler os dados por fora do JobHunter. Senha esquecida não tem recuperação; o caminho é apagar os dados do app e começar de novo.

## Como instalar

1. Baixe o instalador (`JobHunter-Setup-<versão>.exe`) na página de [Releases](https://github.com/anielloheronville/jobhunter/releases).
2. Abra o arquivo. A instalação é de um clique e não pede senha de administrador.
3. Siga os três passos do primeiro uso: currículo, cargos e frequência das buscas.

**Requisitos:** Windows 10 ou 11, 64 bits.

**Sobre o aviso do Windows.** O instalador ainda não tem assinatura digital. Por isso o Windows pode mostrar a tela "O Windows protegeu o computador". Para continuar, clique em **Mais informações** e depois em **Executar assim mesmo**. Baixe o instalador somente da página de Releases deste repositório.

**Para atualizar,** a partir da versão 0.1.2 o app baixa a versão nova sozinho e mostra o botão **Reiniciar e atualizar**. Um clique instala e abre o app de novo, em menos de um minuto; sem o clique, nada é instalado. Quem usa a 0.1.0 ou a 0.1.1 precisa baixar o instalador mais uma vez e instalar por cima. Nos dois casos, seus dados são mantidos.

**Para encerrar,** clique com o botão direito no ícone do JobHunter perto do relógio e escolha **Sair**. Fechar a janela só esconde o app, para as buscas continuarem.

## Uso responsável das plataformas

O JobHunter é um projeto independente. **Não é afiliado à Gupy, ao Vagas.com, à Sólides, ao Empregos.com.br, à Himalayas, ao LinkedIn nem a nenhum outro site citado aqui.**

Ele lê somente o que os sites publicam sem login, em ritmo baixo: uma requisição por vez em cada site, com intervalo de alguns segundos, poucas páginas por busca e identificação própria nas requisições. Na Himalayas, cada cargo é consultado no máximo a cada 6 horas. Se uma plataforma recusar as consultas, o app para de consultá-la por 24 horas.

## Limitações conhecidas

- Currículo digitalizado como imagem (PDF sem texto) não é lido. Nesse caso, informe as competências à mão na tela Meu Currículo.
- O match depende do dicionário de competências do app. Termos muito específicos podem não ser reconhecidos; você pode adicioná-los ao seu currículo dentro do app.
- Anúncios curtos, que citam poucas competências, tendem a receber nota alta. Leia a descrição antes de se animar com um 100%.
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
- **Atualização:** `electron-updater`, a partir das Releases deste repositório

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

`npm run fase0 -- "analista de dados"` valida a coleta para o cargo informado; com `--fontes=solides,himalayas`, consulta só essas fontes. Use com moderação.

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
│   ├── adapters/         # conectores das plataformas (Gupy, Vagas.com, Sólides, Empregos.com.br, Himalayas)
│   ├── coleta/           # cliente de rede com limites, validação de links, atalhos de busca, limpeza de texto
│   ├── database/         # SQLite local: esquema, repositório, deduplicação
│   ├── match/            # dicionário, cálculo do match, seções da descrição, gaps
│   ├── servicos/         # agendamento das buscas
│   └── motor.ts          # as operações que a interface chama
├── electron/             # processo principal: janela, ícone perto do relógio, notificações, ponte
├── src/                  # interface em React (telas, componentes, leitura do currículo)
├── dados/                # competências (competencias.json) e cargos em português e inglês (cargos.json)
├── testes/               # testes (as respostas gravadas dos sites ficam fora do repositório)
└── scripts/              # build, modo de desenvolvimento e validações
```

## Como contribuir

- **Dicionário de competências.** Faltou uma competência ou um jeito de escrevê-la? Edite `dados/competencias.json` e confira com `node scripts/validar-dicionario.mjs`. Os cargos em português e inglês ficam em `dados/cargos.json`, conferidos por `npm test`.
- **Relatos de uso.** Um match que pareceu errado ou uma vaga lida de forma estranha é informação valiosa. Abra uma [issue](https://github.com/anielloheronville/jobhunter/issues) descrevendo o cargo e o que você esperava, sem incluir dados pessoais nem o seu currículo.
- **Conectores.** Correções quando uma plataforma muda o formato das páginas.

## Segurança

Encontrou uma falha de segurança? Relate em privado, como explica a [política de segurança](SECURITY.md). Baixe o instalador somente da página de Releases deste repositório.

## Licença

[MIT](LICENSE). Você pode usar, copiar e modificar o código, mantendo o aviso de autoria. O app é oferecido como está, sem garantia.
