---
name: release
description: Neues RideApp-Release erstellen und danach Community-Server und Web-Ansicht auf dieselbe Version bringen. Verwenden bei jedem Release (Tag vX.Y.Z).
---

# Release – immer inklusive Server und Web-Ansicht

Ein Release ist erst fertig, wenn **EXE, Community-Server und Web-Ansicht (Handy)** auf der neuen Version laufen.

1. **Vorher**: Skill `doku-update` abgeschlossen (Tests grün, Doku + Bilder aktuell, Commit gepusht, CI grün).
2. **Version** festlegen (SemVer: Fehlerbehebung = Patch, neue Funktion = Minor) und eintragen:
   `packages/desktop/package.json`, `packages/desktop/src/config.ts` (`APP_VERSION`), Kommentar in `.github/workflows/release.yml`,
   Beispiel in `docs/INSTALL-WINDOWS.md`, Hinweis oben im `README.md`. Release-Notiz `docs/releases/vX.Y.Z.md` (für Nutzer, Deutsch).
3. **EXE lokal prüfen**: `pnpm build:exe`, Smoke-Test mit eigenem Datenordner (`RIDEAPP_DATA_DIR`) und eigenem `--port` (nicht 5178),
   danach die gestartete EXE per PID beenden. In der EXE darf die Wahoo-Client-ID nicht vorkommen.
4. **Commit + Push**, CI abwarten, dann `git tag vX.Y.Z && git push origin vX.Y.Z`; Release-Workflow abwarten.
   Assets prüfen: `RideApp.exe` passt zu `RideApp.exe.sha256`, enthält die Version, keine Client-ID; `rideapp-community-server.mjs` vorhanden.
5. **Server + Web-Ansicht aktualisieren** (die Web-Ansicht ist im Server eingebettet):
   - `pnpm build:server` → `server/dist/server.mjs`
   - Hochladen per `scp` und auf dem Server: alte Datei als `.bak` sichern, neue installieren, Dienst `rideapp-community` neu starten,
     `systemctl is-active` prüfen. Zugangsdaten/Adresse des Servers stehen nur lokal (nie ins Repo schreiben).
   - Von außen prüfen: `https://myrideapp.duckdns.org/v1/health` liefert `ok`, und `https://myrideapp.duckdns.org/web/app.js`
     enthält einen Text, der neu in dieser Version ist (Web-Ansicht wirklich neu ausgeliefert).
   - Server-Code unverändert? Trotzdem neu bauen und einspielen, damit Server und Web-Ansicht zur Release-Version passen.
6. **Abschlussbericht** an den Nutzer: Version, Release-Link, Prüfsumme, Tests, Server/Web aktualisiert.
