---
name: doku-update
description: Nach jedem erfolgreichen Lauf (alle Tests grün) Doku und Doku-Bilder aktualisieren, prüfen und committen/pushen. Verwenden, sobald eine Änderung fertig und `pnpm check` grün ist.
---

# Doku-Update nach jedem erfolgreichen Lauf

Pflicht, sobald eine Änderung funktioniert und alle Tests grün sind – nicht erst auf Nachfrage.

1. **Tests**: `pnpm check` muss grün sein (Typecheck, alle Tests, App- und Server-Build). Sonst zuerst reparieren.
2. **Texte** an die Änderung anpassen (nur was betroffen ist):
   - `README.md` (Funktionsliste, Testanzahl „N automatische Tests“ = Summe aller Pakete)
   - `docs/RUNDGANG.md` (Bildertour), Fach-Doku (`docs/PHYSICS.md`, `TRAINING.md`, `OUTDOOR.md`, `COMMUNITY.md`, `CONTROLLER.md` …)
   - Wissen (`packages/core/src/knowledge.ts`): Zahlen aus dem Code erzeugen, nicht abtippen; Test in `knowledge.test.ts` ergänzen
   - Roadmap/Struktur in `CLAUDE.md` (neuer Punkt unter „Reihenfolge“)
3. **Bilder**: `pnpm docs:shots` (alle) bzw. `pnpm docs:shots nur=app,plans,garage,ride,worlds` (Teilmenge); Handy-Ansicht: `pnpm build:server`, dann `pnpm docs:web`.
   - Startet die App selbst (Port 5301, `DOCSHOTS_PORT`), frischer Browser, Beispielprofil „Alex“ + Demo-Daten, Simulator.
   - Bricht ab, wenn Seitenfehler oder externe Anfragen auftreten; bei Abbruch liegt `docshots-fehler.png` im Repo-Ordner (nicht committen).
   - Neue Bildmotive als eigenen Abschnitt in `scripts/docshots.mjs` ergänzen und in der Doku verlinken.
   - Bilder ansehen (Read-Tool) – Layout, Überlappungen, keine leeren Flächen.
   - Bilder, die das Skript nicht erzeugt (Community am Rechner, Import, Outdoor, Avatar, Live), nur neu machen, wenn sich ihr Bereich geändert hat.
4. **Datenschutz-Prüfung** vor dem Commit (`git diff --cached`): keine echten Namen/E-Mail, keine Server-IP, keine Wahoo-Client-ID,
   keine echten GPS-Strecken in Bildern (nur eingebaute Kurse/Demo-Daten).
5. **Links prüfen**: alle relativen Links in README/docs zeigen auf vorhandene Dateien.
6. **Commit + Push**: Nachricht in eine Datei im Scratchpad, `git commit -F <datei>`, Push auf `main`, CI abwarten (öffentliche GitHub-API, `gh` ist nicht installiert).
