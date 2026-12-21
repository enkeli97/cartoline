# Cartoline

<p align="center">
  <img src="docs/images/banner.png" alt="Cartoline: il logo e due telefoni con la raccolta dei viaggi e il programma di un giorno a Dublino" width="100%">
</p>

Cartoline è la guida e il diario di viaggio privato di Antonio e Francesca. Raccoglie in un posto solo i viaggi futuri, in corso e passati: programma giorno per giorno, mappa, guida del luogo, prenotazioni e note. Si usa dal telefono e dal computer, e si modifica anche parlando con Claude.

**Stato (21 dicembre 2026):** online sul server di casa dal 19 dicembre e in uso da Antonio, su Mac e iPhone. Manca l'accesso di Francesca ([#49](https://github.com/enkeli97/cartoline/issues/49)).

[L'idea](#lidea) · [Uno sguardo all'app](#uno-sguardo-allapp) · [Cosa fa](#cosa-fa) · [Come è fatto](#come-è-fatto) · [Avvio in locale](#avvio-in-locale) · [Sicurezza](#sicurezza) · [Stato e roadmap](#stato-e-roadmap)

## L'idea

Per Dublino, a dicembre 2026, abbiamo usato una pagina HTML fatta a mano ([legacy/](legacy/dublino_26_antonio_francesca.html)): tappe, orari, mappa, e per ogni luogo la storia, cosa osservare, le curiosità e i consigli. Funzionava bene, ma ogni nuovo viaggio avrebbe voluto dire rifarla da capo.

Cartoline tiene quel formato e lo rende ripetibile. Prima di partire è il posto dove il viaggio prende forma, durante è la guida in tasca, dopo resta come ricordo. Da qui il nome: ogni viaggio è una cartolina, con i colori del suo posto, e quando finisce prende il timbro.

### La visione

- **Un viaggio nasce da una conversazione.** Si racconta a Claude, dal telefono, dove si vuole andare e cosa si vuole vedere. Claude scrive il programma direttamente nell'app, e noi lo sistemiamo.
- **Niente va perso.** Ogni modifica al programma, nostra o di Claude, resta nella cronologia e si può annullare.
- **Funziona in viaggio.** I viaggi già aperti si leggono anche senza rete o con il server di casa spento.
- **I dati restano a casa.** Un file SQLite sul nostro server, nessun servizio a pagamento.

### Cosa non vuole essere

Non è un prodotto: niente sito pubblico, niente App Store, niente utenti oltre a noi due. Non è un album di foto, e non ha una chat interna: per parlare con Claude si usa l'app di Claude.

## Uno sguardo all'app

**La raccolta.** Il prossimo viaggio in evidenza con il conto alla rovescia, quelli passati con il timbro.

<img src="docs/images/home.jpg" alt="Home con la cartolina blu di Lisbona, tra 122 giorni, e quella verde di Dublino timbrata tra i viaggi passati" width="100%">

**Il giorno.** Le tappe in ordine, con le spunte, accanto alla mappa del percorso.

<img src="docs/images/giorno.jpg" alt="Primo giorno a Dublino: menu laterale, elenco delle tappe con foto e orari, mappa con il percorso numerato" width="100%">

**Ogni viaggio ha il suo aspetto.** Colori, carattere, fascia e motivo cambiano con la destinazione.

| Dublino | Lisbona |
|---|---|
| <img src="docs/images/tappa.jpg" alt="Tema verde di Dublino, con il dettaglio di una tappa aperto a destra"> | <img src="docs/images/lisbona.jpg" alt="Tema blu e giallo di Lisbona, con tappe e mappa di Alfama"> |

**La guida.** Cosa mangiare, l'arte, la storia e i consigli del posto.

<img src="docs/images/guida.jpg" alt="Sezione Cibo della guida di Dublino, con schede di piatti tipici e locali" width="100%">

**Sul telefono.** La raccolta, il giorno, la tappa e la guida.

<img src="docs/images/telefono.jpg" alt="Quattro schermate da telefono: home, giorno, dettaglio della tappa e sezione Cibo" width="100%">

<sub>Schermate del 21 dicembre 2026 da un database di prova; Lisbona è un viaggio di esempio. Foto dei luoghi da Wikipedia e Wikimedia Commons, mappe © OpenStreetMap.</sub>

## Cosa fa

- **Raccolta dei viaggi.** In evidenza il viaggio in corso o il prossimo; sotto, gli altri divisi tra in corso, prossimi, passati e idee.
- **Programma del giorno.** Tappe numerate con orari e foto, mappa con percorso e alloggio, «Dove sono» e link a Google Maps. Ogni tappa ha storia, cosa osservare, curiosità e consigli pratici.
- **Spunte e diario.** Si segnano le tappe fatte e si scrivono note. Sono condivise tra noi due e nessun annullamento le cancella.
- **Guida e prenotazioni.** Cibo, Arte, Storia e Consigli, più «Info & prenotazioni» con i piani B.
- **Modifiche con cronologia.** Le tappe si modificano, spostano, riordinano ed eliminano dall'app. Da «Modifiche» si torna a una versione precedente.
- **Senza connessione.** Installata sulla schermata Home, l'app mostra l'ultimo stato dei viaggi già aperti. Spunte e note partono da sole quando il server torna raggiungibile. La mappa e le foto richiedono la rete; al posto della mappa ci sono i link a Google Maps.
- **Claude dal telefono.** Con un connettore personalizzato, disponibile anche nel piano gratuito, Claude legge i viaggi, ne crea di nuovi, riorganizza le giornate e aggiunge note. Per esempio: *«Sabato a Dublino piove: sposta i parchi a venerdì e metti un museo al loro posto»*.

## Come è fatto

```
telefono / Mac (rete Tailscale)              Claude (cloud Anthropic)
          │                                           │
          │ https://home-server…:8443                 │ https://home-server….ts.net/mcp
          ▼  tailscale serve                          ▼  tailscale funnel (solo questa porta)
┌──────────────────────────── home-server ───────────────────────────┐
│  un processo Node                                                   │
│   ├─ socket unix     web app + API JSON   (solo rete privata)       │
│   └─ 127.0.0.1:3001  server MCP + OAuth    (unico accesso pubblico) │
│                      │                                              │
│                      ▼                                              │
│                 SQLite (piano, revisioni, spunte, note, utenti)     │
└─────────────────────────────────────────────────────────────────────┘
```

- **Dati.** Il programma di un viaggio (giorni, tappe, luoghi, guida, prenotazioni) è un documento validato con Zod. Ogni modifica salva una revisione completa. Per i viaggi conclusi da più di 12 mesi restano solo la prima e l'ultima, e la pulizia parte solo dopo un backup. Spunte e note stanno fuori dalle revisioni.
- **Identità.** Sulla web app l'utente arriva dall'intestazione `Tailscale-User-Login` aggiunta da Tailscale. Sul server MCP arriva da OAuth, con un nome utente e una password per ciascuno.
- **Backup.** Una copia del database ogni notte sul server, che conserva le ultime 30, e una copia settimanale sul Mac di Antonio, da attivare ([#28](https://github.com/enkeli97/cartoline/issues/28)). Procedura di ripristino: [docs/backup-restore.md](docs/backup-restore.md).
- **Vincoli del server.** Il server di casa ha un Celeron N3050 senza AVX: nessuna dipendenza che richieda AVX, e `better-sqlite3` è l'unico modulo nativo. Sullo stesso server girano Plex, Pi-hole, qBittorrent e Samba, che non si toccano.

**Tecnologie:** Node.js 24, TypeScript, Hono, Zod 4, Drizzle ORM con better-sqlite3, Svelte 5 con Vite, Leaflet con le mappe OpenStreetMap, SDK MCP ufficiale, Vitest.

## Struttura

```
src/shared/        schema del viaggio (TripPlan) condiviso da server e web
src/server/db/     schema SQLite e migration (drizzle/)
src/server/trips/  archivio del piano, revisioni, modifiche, spunte e note
src/server/http/   app Hono: API JSON e file della web app
src/server/mcp/    server MCP: strumenti, trasporto HTTP, istruzioni per Claude
src/server/oauth/  accesso OAuth 2.1 per il server MCP
src/web/           web app Svelte (viste, componenti, lib)
scripts/           importazione di Dublino, gestione utenti, backup
deploy/            installazione e aggiornamento su home-server, backup sul Mac
tests/             test Vitest di server, web, MCP, script e deploy
docs/              design, piani, marchio, backup, problemi noti, immagini
legacy/            la pagina originale di Dublino
```

## Avvio in locale

Serve Node.js 24.

```bash
npm ci
npm run import:dublino -- --db ./cartoline.db     # crea il database con Dublino e i due utenti
npm run demo:lisbona -- --db ./cartoline.db       # facoltativo: aggiunge Lisbona, viaggio di esempio
npm run build:all                                 # compila web app e server in dist/
CARTOLINE_DB=./cartoline.db CARTOLINE_DEV_USER=antonio CARTOLINE_MCP_DEV_USER=antonio npm start
```

In locale l'app è su http://127.0.0.1:3000 e il server MCP su http://127.0.0.1:3001/mcp.

Per lavorare sull'interfaccia con il ricaricamento automatico: `npm run dev:server` in un terminale e `npm run dev:web` in un altro (Vite su :5173, che inoltra le chiamate `/api` al server).

### Variabili d'ambiente

| Variabile | Uso |
|---|---|
| `CARTOLINE_DB` | percorso del file SQLite (obbligatoria) |
| `PORT` | porta della web app su 127.0.0.1, default 3000; solo fuori produzione |
| `CARTOLINE_WEB_SOCKET` | percorso assoluto del socket unix della web app, al posto di `PORT`; obbligatoria in produzione (`/run/cartoline/web.sock`), dove la web app non ascolta mai su una porta TCP |
| `MCP_PORT` | porta del server MCP, default 3001 |
| `API_PORT` | porta del server a cui Vite inoltra `/api` in sviluppo, default 3000 |
| `CARTOLINE_DEV_USER` | utente usato dalla web app senza Tailscale, solo fuori produzione |
| `CARTOLINE_MCP_DEV_USER` | utente del server MCP senza login, solo fuori produzione e solo per richieste da 127.0.0.1 |
| `CARTOLINE_PUBLIC_URL` | indirizzo pubblico del server MCP (`https://...`, senza percorso né `/` finale); obbligatoria in produzione, opzionale altrove |
| `CARTOLINE_OAUTH_REDIRECTS` | indirizzi di ritorno OAuth consentiti, separati da virgola; default `https://claude.ai/api/mcp/auth_callback`; in produzione solo https con nome di dominio |
| `NODE_ENV` | `production` sul server di casa: disattiva entrambi gli utenti di prova. Accetta solo `production`, `development` o `test`: qualsiasi altro valore impedisce l'avvio |

In produzione `CARTOLINE_DEV_USER` e `CARTOLINE_MCP_DEV_USER` non si impostano mai.

### Claude Code sul Mac

`.mcp.json` collega Claude Code al server MCP locale (`http://127.0.0.1:3001/mcp`): con il server avviato, Claude in questa cartella può leggere e modificare i viaggi con gli stessi strumenti usati dal telefono.

## Comandi

| Comando | Cosa fa |
|---|---|
| `npm test` | tutti i test |
| `npm run typecheck` | controllo dei tipi del server |
| `npm run check:web` | controllo dei tipi della web app (svelte-check) |
| `npm run build:all` | compila la web app e il server |
| `npm start` | avvia il server compilato |
| `npm run import:dublino -- --db <file>` | importa il viaggio di Dublino |
| `npm run user:set-login -- --user <id> --login <login>` | collega un utente al suo login Tailscale |
| `npm run user:set-password -- --user <id> --db <file>` | imposta la password usata per collegare Claude |
| `npm run db:backup -- --db <file> --out <copia>` | copia il database senza fermare l'app |
| `npm run db:check-backup -- --file <copia>` | prova che una copia si possa ripristinare |
| `deploy/mac-backup.sh install --apply` | attiva sul Mac la copia settimanale del database del server ([docs/backup-restore.md](docs/backup-restore.md)) |
| `npm run db:generate` | genera una migration dopo una modifica allo schema |

Non c'è una CI: prima di unire una pull request si lanciano in locale `npm run typecheck`, `npm run check:web`, `npm test` e `npm run build:all`.

## Sicurezza

- Solo il server MCP (porta 3001) è pubblicato su internet con Tailscale Funnel, dietro OAuth 2.1. La web app non va mai su Funnel.
- Sul server di casa la web app ascolta solo su un socket unix (`/run/cartoline/web.sock`) che possono aprire soltanto il servizio e root, cioè Tailscale. Inoltre `home-server` deve avere il tag Tailscale `tag:cartoline`: senza, un programma del server che apre `https://<host>:8443` riceverebbe da Tailscale l'identità del proprietario del server. `deploy/tailscale.sh up` non pubblica nulla se il tag manca. Con entrambe le condizioni gli altri programmi del server non possono fingersi uno di noi due; i limiti che restano sono in [docs/known-issues.md](docs/known-issues.md). Il server MCP ascolta solo su 127.0.0.1.
- Le scritture di Claude hanno un limite per minuto e per ora, per contenere i danni di un accesso rubato o di un errore.
- I testi scritti da Claude sono trattati come dati non fidati: l'app li mostra con un renderer che fa prima l'escape di tutto e accetta solo grassetto, corsivo e a capo, e apre solo link http(s).
- Il server MCP rifiuta le richieste multiple, controlla Host e Origin, limita la dimensione dei dati e risponde con errori in italiano senza dettagli interni.

## Stato e roadmap

| Piano | Contenuto | Stato |
|---|---|---|
| 1 · Fondamenta | dati, revisioni, importazione di Dublino | fatto |
| 2 · API e web app | web app completa, temi per luogo | fatto |
| 3 · Server MCP | strumenti per Claude | fatto, restano correzioni minori ([#30](https://github.com/enkeli97/cartoline/issues/30)) |
| 4 · Accesso dal telefono | OAuth, Funnel, installazione su home-server | online per Antonio; mancano Francesca e le ultime prove ([#49](https://github.com/enkeli97/cartoline/issues/49)) |
| 5 · Offline e backup | app senza connessione, backup del database | offline fatto; backup da provare sul server e da attivare sul Mac ([#28](https://github.com/enkeli97/cartoline/issues/28)) |
| 6 · Nuova interfaccia | layout distinti per computer e telefono | fatto |
| 8 · Identità di Cartoline | logo, colori, home a cartoline, francobolli e timbri | fatto |

**Idea in valutazione, non ancora approvata:** info pratiche per ogni luogo (sito, orari, prezzi) e biglietti da mostrare all'ingresso.

Il dettaglio è nelle [milestone](https://github.com/enkeli97/cartoline/milestones?state=all) e nelle [issue](https://github.com/enkeli97/cartoline/issues). I limiti noti e le cose ancora da decidere sono in [docs/known-issues.md](docs/known-issues.md).

## Come si lavora

Il progetto è sviluppato con Claude Code. Le regole sono in [CLAUDE.md](CLAUDE.md): una milestone per piano, una issue per compito, un branch per issue, commit che citano la issue, una PR per issue con revisione prima dell'unione. Il marchio è descritto in [docs/brand.md](docs/brand.md), il design è in [docs/superpowers/specs/](docs/superpowers/specs/) e i piani in [docs/superpowers/plans/](docs/superpowers/plans/).
