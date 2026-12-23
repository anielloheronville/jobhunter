# JobHunter

[Português](README.md) · **English**

A free Windows app that looks for jobs on your behalf, compares each one with your résumé and alerts you when a good match shows up.

Built for people looking for a new job in Brazil: you load your résumé, say which roles you are after, and JobHunter keeps searching on its own in the background. For every job it shows a match percentage and what your résumé is missing.

The app's interface is in Brazilian Portuguese, and it looks for jobs open to people in Brazil.

> **Status:** test version. The latest is 0.1.2, on the [Releases](https://github.com/anielloheronville/jobhunter/releases) page, marked as a pre-release. The app has had little use outside the development environment; if something fails, report it in [Issues](https://github.com/anielloheronville/jobhunter/issues), without pasting your résumé or personal data.

## What it does

- **Reads your résumé** in PDF or Word (.docx) and identifies your skills. You can correct and complete the list.
- **Searches five sites:** Gupy, Vagas.com, Sólides Vagas, Empregos.com.br and Himalayas (remote jobs only). It covers up to five roles, as often as you choose (every hour, every 3 or 6 hours, once a day, or only when you ask), and each site can be turned on or off.
- **Jobs in Portuguese and in English:** the sites search for the role exactly as you wrote it. When there are English-language jobs for it, the app suggests the equivalent name ("Cientista de Dados" and "Data Scientist") and you add it with one click. Skills are recognized in both languages.
- **Shows a 0 to 100% match** for every job, with the parts of the score in plain view: skills, role and required words.
- **Points out the gaps:** what that job asks for and your résumé lacks, and also what the jobs for your target role ask for most.
- **Suggests where to study:** for each missing skill, shortcuts to course searches on Google, YouTube, Coursera and Udemy.
- **Alert center:** a new job that reaches the match threshold you set (80% by default) and contains all of your required words becomes an alert, with a Windows notification.
- **Keeps your search organized:** save, mark as applied, ignore, and filter by status, work model, source and minimum match.
- **Shortcuts to other sites:** you pick the role and the app opens the search in your browser, under your own account, on LinkedIn, Indeed, Catho, InfoJobs, Google, Trampos, Remotar or GeekHunter. For SINE and CIEE it opens the jobs page, and you type the role there. The app reads nothing from these sites.
- **Analyze a job (Analisar uma vaga):** found a job somewhere else? Copy the text of the ad, paste it into the app and see the match and what is missing, just like the jobs it finds on its own.
- **Works in the background:** it lives in the icon next to the clock and can start with Windows. Notifications have quiet hours.
- **Updates itself:** when a new version comes out, the app downloads it and lets you know; you restart right away or leave it for later. You can turn this off in Configurações (Settings).
- **Optional password to open the app:** kept only on this computer, it is asked for when the app starts, after its window is closed and when Windows is locked. You create, change or remove the password in Configurações (Settings).

JobHunter does not apply for you. Each job shows which site it came from and opens the original page, and you apply there.

## Your data stays with you

- Résumé, jobs and history are kept **only on your computer**. There is no account, sign-up or server.
- The app **does not send your résumé anywhere** and has no telemetry.
- What leaves the computer are the **roles you are looking for**, sent as search terms to whichever sites are turned on among Gupy, Vagas.com, Sólides Vagas, Empregos.com.br and Himalayas, just like a search made on the site.
- When a new version of the app adds another job site, it **starts turned off** for people who already used the app: your roles only go to it if you turn it on.
- To update itself, the app checks **this project's page on GitHub** a few times a day. None of your data and no computer identifier is sent; as with any site, GitHub sees the internet (IP) address of whoever makes the request. In Configurações (Settings) you can turn this off and check only when you want to.
- The shortcuts to courses and to other job sites open your browser with the search already filled in: only when you click, the skill name or the role goes to the site you chose.
- The text you paste into "Analisar uma vaga" stays on your computer. If you provide the ad's link, the app does not access it: it is there for you to open the page later.
- The app **does not ask for your LinkedIn account**, or for an account on any other site. LinkedIn does not offer job search to other apps and may restrict the account of anyone who uses an automated tool.
- The match is computed by fixed rules, inside the app, from a skills dictionary. No AI and no external service are involved in the score.
- The optional app password is kept only on this computer, never as plain text. It **keeps the app from being opened but does not encrypt the files**: anyone who knows where they are stored can still read the data outside JobHunter. A forgotten password cannot be recovered; the way out is to erase the app's data and start over.

## How to install

1. Download the installer (`JobHunter-Setup-<version>.exe`) from the [Releases](https://github.com/anielloheronville/jobhunter/releases) page.
2. Open the file. Installation takes one click and does not ask for an administrator password.
3. Follow the three first-run steps: résumé, roles and search frequency.

**Requirements:** Windows 10 or 11, 64-bit.

**About the Windows warning.** The installer is not digitally signed yet, so Windows may show the "Windows protected your PC" screen. To continue, click **More info** and then **Run anyway**. Download the installer only from this repository's Releases page.

**To update,** from version 0.1.2 on the app downloads the new version by itself and shows the **Reiniciar e atualizar** (Restart and update) button. One click installs it and reopens the app, in less than a minute; without the click, nothing is installed. If you use 0.1.0 or 0.1.1, download the installer one more time and install it over the current version. Either way, your data is kept.

**To quit,** right-click the JobHunter icon next to the clock and choose **Sair** (Quit). Closing the window only hides the app, so searches keep running.

## Responsible use of the platforms

JobHunter is an independent project. **It is not affiliated with Gupy, Vagas.com, Sólides, Empregos.com.br, Himalayas, LinkedIn or any other site mentioned here.**

It reads only what the sites publish without a login, at a low pace: one request at a time per site, a few seconds apart, few pages per search, and its own identification on every request. On Himalayas, each role is queried at most once every 6 hours. If a platform refuses the requests, the app stops querying it for 24 hours.

## Known limitations

- A résumé scanned as an image (a PDF with no text) cannot be read. In that case, enter your skills by hand on the Meu Currículo (My Résumé) screen.
- The match depends on the app's skills dictionary. Very specific terms may not be recognized; you can add them to your résumé inside the app.
- Short ads that mention only a few skills tend to get a high score. Read the description before getting excited about a 100%.
- When a site changes its page format, searching on that platform may stop until a new version is released.
- Vagas.com may refuse requests when it gets many in a short time (it happened during testing). When that happens, the app pauses that platform for 24 hours, and its jobs whose description has not been read yet keep a preliminary analysis until then.

## Stack

- **App:** Electron 45 · strict TypeScript
- **Interface:** React 19 · Vite 8 · Tailwind CSS 4 (light and dark themes)
- **Database:** local SQLite through Node's own `node:sqlite` module (no native module to compile)
- **Résumé:** `pdfjs-dist` (PDF) and `mammoth` (.docx), read inside the sandboxed interface
- **Collection:** `fetch` with a per-site queue, delays and automatic suspension · `node-html-parser`
- **Tests:** `node --test`, with Node running TypeScript directly
- **Installer:** `electron-builder` (NSIS, one click, no administrator rights)
- **Updates:** `electron-updater`, from this repository's Releases

## Local development

**Prerequisite:** Node.js 24 or newer.

```bash
npm install
npm run dev        # opens the app with live reload of the interface
```

## Commands

```bash
npm run dev        # development mode
npm start          # builds and opens the app as in the final version
npm test           # tests
npm run typecheck  # type checking
npm run build      # builds the interface (dist/) and the main process (dist-electron/)
npm run dist       # generates the installer in release/
npm run fase0      # checks the connectors against the real sites (makes real requests)
```

`npm run fase0 -- "analista de dados"` validates collection for the given role; add `--fontes=solides,himalayas` to query only those sources. Use it sparingly.

## Tests

```bash
npm test && npm run typecheck
```

The tests cover the engine (search, alerts, scheduling, collection rules), the match and gap calculations, deduplication and the connectors. No test touches the network.

The connector tests use recorded responses from the sites. Those recordings are copies of third-party content and are not part of the repository; without them, those tests are skipped and the others run normally. To check the connectors against the real sites, use `npm run fase0`.

## Structure

The code, comments and identifiers are written in Portuguese.

```
jobhunter/
├── core/                 # the app's engine, independent of Electron
│   ├── adapters/         # platform connectors (Gupy, Vagas.com, Sólides, Empregos.com.br, Himalayas)
│   ├── coleta/           # network client with limits, link validation, search shortcuts, text cleanup
│   ├── database/         # local SQLite: schema, repository, deduplication
│   ├── match/            # dictionary, match score, description sections, gaps
│   ├── servicos/         # search scheduling
│   └── motor.ts          # the operations the interface calls
├── electron/             # main process: window, tray icon, notifications, bridge
├── src/                  # React interface (screens, components, résumé reading)
├── dados/                # skills (competencias.json) and roles in Portuguese and English (cargos.json)
├── testes/               # tests (recorded responses from the sites stay out of the repository)
└── scripts/              # build, development mode and validations
```

## Contributing

- **Skills dictionary.** Is a skill missing, or a way of writing it? Edit `dados/competencias.json` and check it with `node scripts/validar-dicionario.mjs`. Roles in Portuguese and English live in `dados/cargos.json`, checked by `npm test`.
- **Usage reports.** A match that looked wrong or a job that was read oddly is valuable information. Open an [issue](https://github.com/anielloheronville/jobhunter/issues) describing the role and what you expected, without personal data or your résumé.
- **Connectors.** Fixes when a platform changes its page format.

## Security

Found a security issue? Report it privately, as described in the [security policy](SECURITY.md). Download the installer only from this repository's Releases page.

## License

[MIT](LICENSE). You may use, copy and modify the code, keeping the copyright notice. The app is provided as is, without warranty.
