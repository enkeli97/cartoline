# Known issues

Behaviour that is still to be decided or completed. Each entry says where the code is and which issue tracks it. The paths refer to `main` after Plan 2 and Plan 3 are merged.

## To decide

### Stops that end after midnight
The MCP tools refuse a stop whose end time is before its start time (`checkTimes` in `src/server/mcp/tools/common.ts`), and the shared schema refuses it too (`src/shared/trip.ts`). A night out from 22:00 to 01:00 cannot be entered today. Options: an explicit "overnight" flag on the stop, or accept end < start as the next day.

### MCP overview near the 4 KB budget
`get_trip_overview` (`src/server/mcp/tools/read.ts`) is about 3.85 KB for a trip created through MCP with Dublin density (3 days, 20 stops, 8 bookings). A longer trip goes over 4 KB. Options: page the overview by day range, or shorten fields further. Tracked in #30.

### Notes and checks of deleted stops
Deleting a stop (web API `deleteStop` in `src/server/trips/edits.ts`, MCP `delete_stop` and `delete_day` with `force`) keeps its notes and checks, which then point to no stop. This is deliberate, so that a restore brings the stop back with its checks and notes, but the diary shows notes of stops that no longer exist. Tracked in #30.

## Known limits

### Offline: what needs the connection
- Map tiles (OpenStreetMap, `src/web/lib/map-tiles.ts`; its policy forbids bulk prefetching) and Wikipedia photos are never cached. Offline the stops link to Google Maps instead.
- A trip can be read offline only after it was opened once on that device. The plan cannot be changed offline.
- Checks are last-write-wins by the time of the tap, but an unchecked stop leaves no row in the database. An offline check made before the other person unchecked the stop therefore comes back when it is sent. Closing this needs a tombstone column, so a migration (`setCheck` in `src/server/trips/diary.ts`).
- Offline the app takes the last login it saw as the author of checks and notes. If the server then answers to another login, the offline bar asks whose each entry is; until somebody answers, or the author signs in again on that device, the entry stays there unsent (`src/web/lib/sync.ts`).
- After a 401 the app shows the error and no saved data, but the trips, checks and notes already read stay in the browser's IndexedDB until the site data is cleared. Accepted: the devices are personal.

### Trip-level notes cannot be added from the web app
The diary shows notes that belong to the whole trip ("Note del viaggio" in `src/web/views/DiaryView.svelte`), but the web app has no way to write one: the only note form is in the stop detail and always sends a stop id (`src/web/views/StopDetail.svelte`). Today they can only come from Claude (MCP `add_note` without a stop). Accepted: no issue tracks it.

### Rolling back to a release without the service worker
The app shell is served from the service worker's cache. `deploy.sh --rollback` to a release older than #27 removes `/sw.js`, but phones that already installed the worker keep opening the cached newer shell against the old server. Fix forward instead, or make the older release serve a `/sw.js` that unregisters itself:

```js
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) =>
  e.waitUntil(self.registration.unregister().then(() => self.clients.matchAll({ type: "window" })).then((all) => all.forEach((c) => c.navigate(c.url.split("#")[0])))),
);
```

The address goes without its `#/…` part: navigating to the same address with a hash would not reload the page. Checks and notes still to be sent stay in the device's IndexedDB, and a release without the queue never sends them: they leave only when a newer release is installed again.

Rolling back between two releases that both have a service worker is fine: the older one is a new version like any other.

### Rolling back past date-only bookings
Since #73 a booking's `startsAt` / `endsAt` can be a day without a time (`LocalDateOrDateTime` in `src/shared/trip.ts`). An older release refuses that value when it loads a plan (`loadPlan` in `src/server/trips/plan-store.ts`), so after `deploy.sh --rollback` to a release before #73 a trip with such a booking does not open (400 "Richiesta non valida") and cannot be changed or restored to an earlier revision from the app or MCP. Other trips keep working. The data is intact: deploy a release with #73 again, or give those bookings a time before rolling back. Restoring the pre-deploy backup also works, but loses every change made after the deploy.

### English prefix on MCP validation errors
When the MCP SDK rejects tool arguments, the message starts with "MCP error -32602: Input validation error:", in English; the detail after it is Italian (`z.config(z.locales.it())` in `src/server/mcp/server.ts`). Claude rephrases these errors, so users rarely see them. Tracked in #30.

### Restored snapshots skip the MCP URL checks
`gmapsUrl` must be http(s) when written through MCP (`src/server/mcp/tools/common.ts`), but `revertToRevision` parses snapshots only with `TripPlan`, where it is any string. The web app shows a link only for http(s) URLs (`safeHttpUrl`), so nothing unsafe is rendered. Tracked in #22.

### Stolen refresh grant can outlive a re-login
If an attacker wins the 30 s refresh retry race and the victim then signs in again instead of refreshing, the stolen grant survives until it is revoked or expires (365 days). Mitigation: `npm run oauth:revoke`.

### OAuth limiters are in memory
The login, DCR and authorize limiters, the `/mcp` limiters (120 requests/min per grant, 20 writes/min and 200 writes/hour per grant, 60 failed bearer checks/min per client IP) and the pending authorize requests live in memory and reset on every restart. The per-username lock (10 failures / 15 min) is a deliberate DoS lever: anyone who can reach the login page can lock Antonio or Francesca out for 15 minutes; restarting the service clears it, and `npm run oauth:revoke` revokes grants. A global breaker (50 failures / 15 min) bounds scrypt work. At 100 pending authorize requests a new `GET /oauth/authorize` gets a 429 page: an attacker with about 20 addresses (5 pending each) can keep new logins refused for as long as they refresh every 10 minutes; logins already in progress and existing grants keep working.

### MCP revision budget on a live trip
A trip in `idea`/`planned`/`ongoing` that reaches 2000 revisions (or 200 MB of snapshots) stays blocked for MCP writes: pruning only touches `done` trips and there is no cleanup tool. The web app still works. The budget check runs outside the write transaction, so parallel MCP writes can overshoot the limit by a few revisions.

### Pruned history restores only its last revision
Pruning keeps the first and last revision of an old `done` trip. The first is usually the creation revision, whose snapshot is `null` and cannot be restored, so in practice only the last revision (the plan before the last change) is restorable. The full history stays in the `pre-prune-*.db` backups (the last 5).

### Username enumeration through the per-user lock
The per-username lock answers 429 only for existing usernames, so a caller can learn that a username exists. Accepted: there are two users.

### X-Forwarded-For can be spoofed locally
Local processes on home-server can reach `127.0.0.1:3001` and set `X-Forwarded-For`, choosing their own per-IP bucket. The per-username and global limits still bound the damage. The opt-in loopback guard closes this too: see "Local processes can spoof headers on the MCP listener" below.

### Funnel hostname is public
`*.ts.net` names appear in Certificate Transparency logs, so expect scanners on the public surface (`/mcp`, `/oauth/*`, `/.well-known/*`).

### Database on the exFAT HDD
The database and its backups live on `/media/hdd-data/cartoline`, an exFAT disk mounted with `gid=hdd-data`, `fmask=0002`, `dmask=0002` (Antonio's choice, #66). exFAT has no per-file owners or modes: every local user can read the DB (trip data, scrypt password hashes, SHA-256 token hashes) and group `hdd-data` can change it. Whoever can write the DB can replace a password hash or insert a refresh-token hash, and so take over a user's account, MCP access from the internet included; `deploy/preflight.sh` lists the group members (keep it to `antonio` and `cartoline`). A group member can also pre-create the next backup or WAL-probe name and make a deploy stop (safely, before `current` moves). Do not copy or open the DB or its `-wal` over SMB while the service runs. vsftpd is another way in if it serves that disk; the disk is also the Samba share `[data]` (`valid users = antonio`). Recommended, and left to Antonio because Samba is not ours: `veto files = /cartoline/` in `[data]`. exFAT has no journal, so a power cut during a write is riskier than on ext4; `deploy/verify-runtime.sh` checks at every deploy that SQLite WAL works there.

### The offsite copy depends on the Mac
The backups on the server are on the same disk as the database. The only copy elsewhere is the weekly one on Antonio's Mac (`deploy/mac-backup.sh`, a launchd user agent, the newest 12), so losing the server's disk loses up to a week of changes, or more if the Mac is off or away: it notifies after 14 days without a new copy. Nobody is told if the agent itself is removed or the Mac is replaced; `deploy/mac-backup.sh status` shows it. Details and restore: [backup-restore.md](backup-restore.md).

### Local processes can spoof headers on the MCP listener
Any local process (qBittorrent, Plex, the Java app, a compromised service) can connect to `127.0.0.1:3001` and choose its own `X-Forwarded-For` bucket. The opt-in `deploy/loopback-guard.sh` closes this: it adds one nftables rule in its own table `inet cartoline` (`oifname "lo" tcp dport 3001 meta skuid != 0 reject`), so only root (tailscaled, uid reported by `deploy/preflight.sh`) can connect, and reloads it at every start of `cartoline` through a systemd drop-in. It never touches other tables. A `systemctl restart nftables` (or anything else that flushes the whole ruleset) drops the guard until the next start of `cartoline`; `deploy/loopback-guard.sh --apply` restores it at once.

The web app, which trusts `Tailscale-User-Login`, is closed to other local processes only with both of these (#59):

- **The socket.** In production the web app listens only on `/run/cartoline/web.sock`, in a directory that only `cartoline` and root can enter, and refuses to start on a TCP port.
- **The tag.** Any local process can open `https://<host>:8443` on the server itself. tailscaled then sees home-server as the caller and adds the login of its owner (Antonio), unless the node is tagged (Tailscale 1.106.5: `updateNodeByAddrLocked` in `ipn/ipnlocal/node_backend.go`, `addTailscaleIdentityHeaders` in `ipn/ipnlocal/serve.go`). home-server must have `tag:cartoline`: `deploy/tailscale.sh up` publishes nothing without it and `deploy/preflight.sh` reports a FAIL. Logging the server in again with a user account removes the tag while 8443 stays published, so run `deploy/preflight.sh` after any login. What tagging changes (ownership, access rules, SSH, key expiry) is in `deploy/tailscale-acl.example.hujson`: read it before assigning the tag.

Check on the server, as a user other than root and `cartoline`: `curl https://<host>.<tailnet>.ts.net:8443/api/me` must answer 401.

Who can still act as Antonio or Francesca: root; code running as `cartoline`; processes running as `antonio`, who owns `/opt/cartoline/releases` and so the code that the service runs; members of group `hdd-data`, who can write the database, including the logins it maps to users (see "Database on the exFAT HDD"). Outside those:

- any device logged in to the tailnet as either user, and any process on it: Tailscale vouches for the device's owner, not for the person or program using it;
- whoever controls either user's Tailscale login account (the identity provider behind it), or administers the tailnet: they can add a device as that user or remove the server's tag;
- through MCP only, a local user of the server who cracks a password: the scrypt hashes are readable by every local user on the exFAT HDD, and the minimum length is 8 characters (Antonio's choice, #49), so a short password makes this realistic. Prefer a long one.

### Moving a server from TCP 3000 to the socket
A server set up before #59 has `PORT=3000` in `/etc/cartoline/env` and `tailscale serve` on 8443 pointing to `http://127.0.0.1:3000`. Switch in this order: `deploy/tailscale.sh off --apply` (a target on a port that nothing holds could be taken by any local process); in `/etc/cartoline/env` remove `PORT=` and add `CARTOLINE_WEB_SOCKET=/run/cartoline/web.sock`; `deploy/setup-server.sh --apply` (new unit); `deploy/deploy.sh --apply`; `deploy/tailscale.sh up --apply`; `deploy/loopback-guard.sh --apply` if it was on. The web app and MCP are unreachable from `off` to `up`. With the old env file the new release stops at startup with an Italian error. `deploy/deploy.sh --rollback` refuses to go back to a release that listens on TCP 3000. No server is in this state today (#49).

### A save that fails after leaving the trip shows no notice
A new stop order (`src/web/views/DayView.svelte`) or a stop edit, move or delete (`src/web/views/StopDetail.svelte`) can still be in flight when the user goes to the home page or to another trip. The write keeps its own trip and day, but if it fails only the console says so: the notice belongs to the trip page (`showToast` in `src/web/views/TripShell.svelte`), which is gone. On any page of the same trip the notice shows. Found in #56. Notes and checks are not affected: they are in the offline queue.

### "Dove sono" needs HTTPS
Geolocation works only in a secure context, so the "Dove sono" map button works when the app is served over `tailscale serve` HTTPS (port 8443), never over plain http. Tracked in #25.

### OAuth code replay guard is short-lived
Reuse of an authorization code revokes its grant only while the used code row still exists; the hourly purge deletes expired codes (minutes to about an hour after use). Accepted: the code is also single use and bound to the PKCE verifier.
