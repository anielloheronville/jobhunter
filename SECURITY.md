# Política de segurança

**Português** · [English](#security-policy)

## Como relatar uma falha

Se você encontrou uma falha de segurança no JobHunter, **não abra uma issue pública**. Use o relato privado do GitHub:

1. Abra a aba **Security** deste repositório.
2. Clique em **Report a vulnerability**.
3. Descreva o problema, como reproduzir e o impacto que você vê.

O relato fica visível só para quem mantém o projeto. Não inclua o seu currículo nem dados pessoais.

## O que conta como falha de segurança

- Algo que faça o app enviar o currículo, as vagas ou o histórico para fora do computador sem ação do usuário.
- Execução de código a partir de um currículo, de uma página de vaga ou de uma resposta de plataforma.
- Abertura de endereços fora da lista de sites permitidos, a não ser o link que a própria pessoa informou em uma vaga colada e confirmou.
- Qualquer forma de a interface alcançar o sistema além das funções previstas.
- Qualquer forma de fazer a atualização automática instalar um arquivo que não seja o publicado neste repositório.

Um match que pareceu errado ou uma plataforma que parou de responder não é falha de segurança: para isso, abra uma issue comum.

## Versões atendidas

As correções saem sempre na versão mais recente. Não há correção para versões anteriores.

## Baixe só do lugar oficial

O instalador oficial é publicado somente na página de [Releases](https://github.com/anielloheronville/jobhunter/releases) deste repositório. Como o código é aberto, outras pessoas podem distribuir cópias modificadas; o projeto não responde por instaladores obtidos em outros lugares.

A atualização automática (a partir da versão 0.1.2) busca as versões nessa mesma página, por conexão segura, e só instala um arquivo com o código de verificação (SHA-512) publicado junto dele. Os instaladores ainda não têm assinatura digital, então essa conferência garante que o arquivo é o que está no repositório, mas não substitui a assinatura.

---

# Security policy

[Português](#política-de-segurança) · **English**

## Reporting a vulnerability

If you found a security issue in JobHunter, **do not open a public issue**. Use GitHub's private reporting:

1. Open the **Security** tab of this repository.
2. Click **Report a vulnerability**.
3. Describe the problem, how to reproduce it and the impact you see.

The report is visible only to the project maintainers. Do not include your résumé or personal data.

## What counts as a security issue

- Anything that makes the app send the résumé, jobs or history out of the computer without a user action.
- Code execution from a résumé, a job page or a platform response.
- Opening addresses outside the list of allowed sites, except the link the user entered for a pasted job and confirmed.
- Any way for the interface to reach the system beyond the intended functions.
- Any way to make the automatic update install a file other than the one published in this repository.

A match that looked wrong or a platform that stopped responding is not a security issue: open a regular issue for those.

## Supported versions

Fixes are always released in the latest version. Earlier versions do not receive fixes.

## Download only from the official place

The official installer is published only on this repository's [Releases](https://github.com/anielloheronville/jobhunter/releases) page. Because the code is open, other people may distribute modified copies; the project is not responsible for installers obtained elsewhere.

The automatic update (from version 0.1.2 on) gets new versions from that same page, over a secure connection, and only installs a file that matches the checksum (SHA-512) published with it. The installers are not digitally signed yet, so this check guarantees that the file is the one in the repository, but it does not replace a signature.
