# Cartoline

Guida e diario di viaggio privato per due persone, Antonio e Francesca. Raccoglie in un posto solo tutti i viaggi, futuri, in corso e passati, con programma giorno per giorno, mappa, guida del luogo e note. Si consulta dal telefono come web app e si modifica anche parlando con Claude dal telefono, tramite un server MCP.

Non è un prodotto: niente sito pubblico, niente App Store, niente utenti oltre a noi due. Gira sul server di casa e si raggiunge solo attraverso la rete privata Tailscale.

Nasce da una pagina HTML fatta a mano per Dublino 2026 (`legacy/dublino_26_antonio_francesca.html`), di cui conserva lo stile editoriale.

## Cosa fa

- **Home dei viaggi.** In evidenza il viaggio in corso ("In viaggio") o il prossimo, con il conto alla rovescia; sotto, tutti gli altri viaggi divisi per stato.
- **Tema per luogo.** Ogni viaggio ha colori, font, fascia e motivo scelti in base alla destinazione (Dublino: verde, bianco e arancio, trifoglio).
- **Programma del giorno.** Tappe numerate con orari, foto da Wikipedia, mappa con il percorso tratteggiato e l'alloggio, pulsanti "Centra" e "Dove sono". Toccando una tappa si apre la sua scheda: storia, cosa osservare, curiosità, consigli pratici.
- **Spunte e diario.** Si spunta una tappa quando la si è fatta e si scrivono note sulle tappe o sul viaggio. Spunte e note sono di entrambi e non vengono mai cancellate dagli annullamenti.
- **Guida.** Sezioni Cibo, Arte, Storia, Tips e Info con prenotazioni, biglietti e piano B.
- **Modifiche con storico.** Si modificano, spostano, riordinano ed eliminano le tappe dall'app. Ogni modifica del programma crea una versione nello Storico e si può annullare.
- **Senza connessione.** Installata sulla schermata Home, l'app si apre anche offline con l'ultimo stato dei viaggi già aperti. Spunte e note partono da sole quando il server torna raggiungibile; per la mappa c'è il link a Google Maps di ogni tappa.
- **Claude dal telefono.** Con il connettore personalizzato di Claude, anche nel piano gratuito, si leggono i viaggi, se ne creano di nuovi, si riorganizzano le giornate e si chiedono consigli. Ogni modifica fatta da Claude finisce nello Storico con una descrizione e si può annullare.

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

- **Dati.** Il programma di un viaggio (giorni, tappe, luoghi, guida, prenotazioni) è un documento validato con Zod. Ogni modifica salva una revisione completa, mai cancellata. Spunte e note stanno fuori dalle revisioni.
- **Identità.** Sulla web app l'utente arriva dall'intestazione `Tailscale-User-Login` aggiunta da Tailscale. Sul server MCP arriverà da OAuth (piano 4).
- **Vincoli del server.** Il server di casa ha un Celeron N3050 senza AVX: nessuna dipendenza che richieda AVX, e `better-sqlite3` è l'unico modulo nativo. Sullo stesso server girano Plex, Pi-hole, qBittorrent e Samba, che non si toccano.

**Tecnologie:** Node.js 24, TypeScript, Hono, Zod 4, Drizzle ORM con better-sqlite3, Svelte 5 con Vite, Leaflet con le mappe OpenStreetMap, SDK MCP ufficiale, Vitest.

## Struttura

```
src/shared/        schema del viaggio (TripPlan) condiviso da server e web
src/server/db/     schema SQLite e migration (drizzle/)
src/server/trips/  archivio del piano, revisioni, modifiche, spunte e note
src/server/http/   app Hono: API JSON e file della web app
src/server/mcp/    server MCP: strumenti, trasporto HTTP, istruzioni per Claude
src/web/           web app Svelte (viste, componenti, lib)
scripts/           importazione di Dublino, gestione utenti
tests/             test Vitest di server, web, MCP e script
docs/              design, piani, problemi noti
legacy/            la pagina originale di Dublino
```

## Avvio in locale

Serve Node.js 24.

```bash
npm ci
npm run import:dublino -- --db ./cartoline.db     # crea il database con Dublino e i due utenti
npm run build                                  # compila la web app in dist/web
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

`.mcp.json` collega Claude Code al server MCP locale (`http://127.0.0.1:3001/mcp`): con il server avviato, Claude in questa cartella può leggere e modificare i viaggi con gli stessi strumenti che userà il telefono.

## Comandi

| Comando | Cosa fa |
|---|---|
| `npm test` | tutti i test |
| `npm run typecheck` | controllo dei tipi del server |
| `npm run check:web` | controllo dei tipi della web app (svelte-check) |
| `npm run build` | compila la web app |
| `npm run import:dublino -- --db <file>` | importa il viaggio di Dublino |
| `npm run user:set-login -- --user <id> --login <login>` | collega un utente al suo login Tailscale |
| `deploy/mac-backup.sh install --apply` | attiva sul Mac la copia settimanale del database del server ([docs/backup-restore.md](docs/backup-restore.md)) |
| `npm run db:generate` | genera una migration dopo una modifica allo schema |

Non c'è una CI: prima di unire una pull request si lanciano in locale `npm run typecheck`, `npm run check:web`, `npm test` e `npm run build:all`.

## Sicurezza

- Solo il server MCP (porta 3001) sarà pubblicato su internet con Tailscale Funnel, dietro OAuth 2.1. La web app non va mai su Funnel.
- Sul server di casa la web app ascolta solo su un socket unix (`/run/cartoline/web.sock`) che possono aprire soltanto il servizio e root, cioè Tailscale. Inoltre `home-server` deve avere il tag Tailscale `tag:cartoline`: senza, un programma del server che apre `https://<host>:8443` riceverebbe da Tailscale l'identità del proprietario del server. `deploy/tailscale.sh up` non pubblica nulla se il tag manca. Con entrambe le condizioni gli altri programmi del server non possono fingersi uno di noi due; i limiti che restano sono in [docs/known-issues.md](docs/known-issues.md). Il server MCP ascolta solo su 127.0.0.1.
- I testi scritti da Claude sono trattati come dati non fidati: l'app li mostra con un renderer che fa prima l'escape di tutto e accetta solo grassetto, corsivo e a capo, e apre solo link http(s).
- Il server MCP rifiuta le richieste multiple, controlla Host e Origin, limita la dimensione dei dati e risponde con errori in italiano senza dettagli interni.

## Stato e roadmap

| Piano | Contenuto | Stato |
|---|---|---|
| 1 · Fondamenta | dati, revisioni, importazione di Dublino | fatto |
| 2 · API e web app | web app completa, temi per luogo, home | in corso (#31, #16) |
| 3 · Server MCP | strumenti per Claude, uso locale | in revisione (#32) |
| 4 · Accesso dal telefono | OAuth, Funnel, installazione su home-server | da fare |
| 5 · Offline e backup | PWA senza connessione, backup del database | in corso (offline fatto, #27) |

Milestone e issue sono su GitHub. Le cose ancora da decidere sono in [docs/known-issues.md](docs/known-issues.md).

## Come si lavora

Il progetto è sviluppato con Claude Code. Le regole sono in [CLAUDE.md](CLAUDE.md): una milestone per piano, una issue per compito, un branch per issue, commit che citano la issue, una PR per issue con revisione prima dell'unione. Il design è in [docs/superpowers/specs/](docs/superpowers/specs/) e i piani in [docs/superpowers/plans/](docs/superpowers/plans/).
