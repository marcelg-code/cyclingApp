# Community scharf schalten: eigener Server im Internet

Zum Ausprobieren läuft die Community auf dem Laptop (`pnpm community`, `http://127.0.0.1:5280`). Damit Freunde mitmachen
können, braucht der Server eine feste Adresse im Internet mit HTTPS. RideApp akzeptiert draußen **nur `https://`**.

> **Gemeinsamer Server:** Die RideApp-Community läuft unter **`https://myrideapp.duckdns.org`** (Oracle Cloud „Always Free“,
> Frankfurt). RideApp füllt diese Adresse beim Beitreten vor – Mitglieder brauchen nur einen Einladungscode.
> Diese Anleitung brauchst du nur, um den Server zu betreuen oder eine **eigene** Community zu betreiben.
> Kostenlos geht das mit Oracle: [Variante Oracle Cloud „Always Free“](#variante-oracle-cloud-always-free-kostenlos).

**Aufbau:**

```
RideApp (Laptop) ──HTTPS──▶ Caddy :443 (Zertifikat automatisch) ──▶ Community-Server 127.0.0.1:5280 (nur lokal)
```

- Der Community-Server ist eine einzige Datei ohne Abhängigkeiten (`server.mjs`, Node ≥ 22) und lauscht nur lokal.
- Nach außen spricht nur Caddy: Er holt das Let's-Encrypt-Zertifikat selbst und reicht nur die API (`/v1/*`)
  und die Web-Ansicht fürs Handy (`/`, `/web/*`, Manifest) weiter.
- Fertige Dateien liegen in [`server/deploy/`](../server/deploy): systemd-Dienst (gehärtet), Caddyfile, Konfiguration,
  Skripte für Einladungen und Sicherung.

**Was du brauchst:**

| | Beispiel | Kosten |
|---|---|---|
| Kleiner Linux-Server (VPS) | 2 vCPU, 2–4 GB RAM, Ubuntu 24.04, Standort Deutschland/EU | ca. 4–6 € im Monat – oder kostenlos bei [Oracle](#variante-oracle-cloud-always-free-kostenlos) |
| (Sub-)Domain | `community.deinedomain.de` (vorhandene Domain) oder kostenlos bei DuckDNS | 0–1 € im Monat |
| SSH-Schlüssel | einmal auf dem Laptop erzeugen | – |

Zeitbedarf: etwa 45 Minuten. Alle Befehle auf dem Server laufen als `root` über SSH. Ersetze `203.0.113.10` durch die
IP deines Servers und `community.deinedomain.de` durch deine Adresse.

---

## Schritt 1 – SSH-Schlüssel auf dem Laptop erzeugen

PowerShell auf dem Laptop:

```powershell
ssh-keygen -t ed25519 -C "rideapp-server"
Get-Content $HOME\.ssh\id_ed25519.pub
```

Bei der Passphrase-Frage eine Passphrase setzen. Die ausgegebene Zeile (`ssh-ed25519 AAAA… rideapp-server`) ist der
**öffentliche** Schlüssel. Nur diese Zeile gibst du beim Anbieter an. `id_ed25519` (ohne `.pub`) verlässt nie den Laptop.

## Schritt 2 – Server mieten

1. Beim Anbieter (z. B. Hetzner Cloud, netcup, IONOS) einen Server mit **Ubuntu 24.04** und Standort in der EU anlegen.
2. Beim Anlegen den öffentlichen SSH-Schlüssel aus Schritt 1 hinterlegen (keinen Passwort-Login).
3. Wenn angeboten: die Firewall des Anbieters aktivieren und nur **22, 80, 443** (TCP) eingehend erlauben.
4. Die **IPv4-Adresse** notieren (und IPv6, falls vorhanden).

Test vom Laptop:

```powershell
ssh root@203.0.113.10
```

## Schritt 3 – Domain auf den Server zeigen lassen

Beim Domain-Anbieter einen DNS-Eintrag anlegen:

| Typ | Name | Wert |
|---|---|---|
| A | `community` | `203.0.113.10` |
| AAAA (optional) | `community` | IPv6 des Servers |

**Ohne eigene Domain:** Bei duckdns.org anmelden, eine Subdomain anlegen (z. B. `meine-radgruppe.duckdns.org`) und die IP
eintragen. Die Adresse ist dann `meine-radgruppe.duckdns.org`.

Prüfen (dauert manchmal ein paar Minuten):

```powershell
Resolve-DnsName community.deinedomain.de
```

## Schritt 4 – Server absichern

Auf dem Server (`ssh root@203.0.113.10`):

```bash
apt update && apt -y full-upgrade
apt -y install unattended-upgrades ufw
dpkg-reconfigure -plow unattended-upgrades      # Sicherheitsupdates automatisch: "Ja"

# Firewall: nur SSH, HTTP (für das Zertifikat) und HTTPS
ufw allow OpenSSH
ufw allow 80,443/tcp
ufw --force enable
ufw status

# SSH nur noch mit Schlüssel
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n' > /etc/ssh/sshd_config.d/10-rideapp.conf
systemctl reload ssh
```

Wichtig: Öffne **vor** dem Schließen der Sitzung ein zweites Fenster und prüfe, dass `ssh root@203.0.113.10` noch klappt.

Port **5280 bleibt zu**. Der Community-Server ist nur über Caddy erreichbar.

## Schritt 5 – Node.js 22 installieren

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/nodesource_setup.sh
bash /tmp/nodesource_setup.sh
apt -y install nodejs
node -v          # v22.x oder neuer
```

## Schritt 6 – Server-Datei bauen und hochladen

Auf dem **Laptop** im Ordner `rideapp`:

```powershell
pnpm build:server
ssh root@203.0.113.10 "mkdir -p /tmp/rideapp"
scp server/dist/server.mjs server/deploy/* root@203.0.113.10:/tmp/rideapp/
```

> Alternativ ohne Build: `rideapp-community-server.mjs` plus `.sha256` aus dem GitHub-Release laden, mit
> `sha256sum -c rideapp-community-server.mjs.sha256` prüfen und als `server.mjs` hochladen.

## Schritt 7 – Dienst einrichten und starten

Auf dem **Server**:

```bash
# eigener Systembenutzer ohne Login
useradd --system --home-dir /var/lib/rideapp-community --shell /usr/sbin/nologin rideapp

# Programm, Skripte, Konfiguration, Dienst
install -d -m 755 /opt/rideapp-community
install -m 644 /tmp/rideapp/server.mjs /opt/rideapp-community/server.mjs
install -m 755 /tmp/rideapp/invite.sh /tmp/rideapp/invites.sh /tmp/rideapp/owner-code.sh /tmp/rideapp/backup.sh /opt/rideapp-community/
install -m 600 /tmp/rideapp/community.env.example /etc/rideapp-community.env
install -m 644 /tmp/rideapp/rideapp-community.service /etc/systemd/system/rideapp-community.service

systemctl daemon-reload
systemctl enable --now rideapp-community
systemctl status rideapp-community --no-pager
curl -s http://127.0.0.1:5280/v1/health     # {"ok":true,...}
```

Die Konfiguration steht in `/etc/rideapp-community.env`: lokal lauschen, Daten in `/var/lib/rideapp-community`,
`COMMUNITY_TRUST_PROXY=1`, `TZ=Europe/Berlin`. Ändern mit `nano /etc/rideapp-community.env`, danach
`systemctl restart rideapp-community`.

Beim ersten Start legt der Server den Admin-Schlüssel (`/var/lib/rideapp-community/admin.token`) und eine erste Einladung
für 5 Beitritte an. Den Code zeigt:

```bash
journalctl -u rideapp-community -n 20 --no-pager
```

## Schritt 8 – HTTPS mit Caddy

```bash
apt -y install caddy
install -m 644 /tmp/rideapp/Caddyfile /etc/caddy/Caddyfile
sed -i 's/community.example.org/community.deinedomain.de/' /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy
```

Caddy holt das Zertifikat in den ersten Sekunden. Prüfen, am besten vom Laptop:

```powershell
curl.exe -s https://community.deinedomain.de/v1/health
```

Erwartet: `{"ok":true,"api":"1","name":"RideApp Community"}`. Unter `https://community.deinedomain.de/` erscheint die
**Web-Ansicht fürs Handy** (Anmelden mit Kopplungscode, siehe [COMMUNITY.md](COMMUNITY.md#am-handy-ansehen-web-nur-lesen)).
Caddy reicht nur `/v1/*`, `/web/*`, `/` und das Manifest weiter, alles andere liefert 404.

Läuft das nicht, siehe [Fehlerbehebung](#fehlerbehebung).

## Schritt 9 – Deine RideApp auf den neuen Server umstellen

1. Neue Einladung für dich erzeugen (auf dem Server): `/opt/rideapp-community/invite.sh 1 "Ich"`. Du kannst auch den Code aus
   Schritt 7 nehmen.
2. Warst du schon in der lokalen Test-Community: In RideApp unter **Profil → Einstellungen → Community** auf **„Community
   verlassen“** klicken. Das löscht nur die Testdaten auf dem Laptop-Server, deine Fahrten bleiben.
3. **Community → Beitreten**:
   - **Community-Server:** `https://community.deinedomain.de` (vorausgefüllt ist `https://myrideapp.duckdns.org`; für eine
     eigene Community überschreiben)
   - **Einladungscode:** der Code aus Punkt 1
   - **Anzeigename:** wie du in der Community heißen willst
4. Den **Wiederherstellungscode** notieren. Mit ihm kommst du nach einer Neuinstallation wieder in dein Konto.
5. Teilen einschalten (Häkchen) und eine Fahrt teilen. Sie erscheint im Feed.

Den lokalen Test-Server (`pnpm community`) brauchst du danach nicht mehr.

## Schritt 10 – Freunde einladen

**Am bequemsten in RideApp (ab v1.7.0, ohne SSH):** einmalig Verwalter werden, danach Einladungen, Kreise und Mitglieder in der App
verwalten ([Kreise und Verwaltung](COMMUNITY.md#kreise-und-verwaltung-nur-der-verwalter)):

```bash
sudo /opt/rideapp-community/owner-code.sh
# Verwalter-Code: ABCDE-FGHJK-MNPQR-STVWX-YZ012
# Gültig bis 14:32:10 – in RideApp: Profil → Einstellungen → Community → „Verwaltung übernehmen“.
```

Code in RideApp eingeben → **Übernehmen**. Den Code nur selbst verwenden: Wer ihn zuerst eingibt, wird Verwalter. Er verfällt nach
15 Minuten (5 Fehlversuche je Mitglied sperren nur dieses Mitglied, nach 50 insgesamt ist er weg); ein neuer Code macht einen alten Verwalter-Schlüssel beim Übernehmen ungültig.

> `owner-code.sh` gibt es ab v1.7.0. Auf einem älteren Server einmal nachinstallieren (vom Laptop):
> `scp server/deploy/owner-code.sh <user>@<server>:/tmp/` und dort `sudo install -m 755 /tmp/owner-code.sh /opt/rideapp-community/`.

**Weiterhin per SSH möglich**, auf dem Server, je Person eine Einladung für einen Beitritt:

```bash
/opt/rideapp-community/invite.sh 1 "Anna"
# Einladungscode: RIDE-7KX2QM  (gültig für 1 Beitritt)
```

Deinen Freunden schickst du:

1. **RideApp:** `RideApp.exe` aus dem GitHub-Release (Anleitung: [INSTALL-WINDOWS.md](INSTALL-WINDOWS.md)).
2. **Adresse:** `https://community.deinedomain.de` (beim gemeinsamen Server ab v0.4.1 schon vorausgefüllt)
3. **Einladungscode:** z. B. `RIDE-7KX2QM`

Jeder Code gilt nur für die angegebene Zahl von Beitritten. Für eine Gruppe geht z. B. `invite.sh 5 "Mittwochsrunde"`.

**Welche Codes sind noch frei?** Auf dem Server:

```bash
sudo /opt/rideapp-community/invites.sh          # nur Codes mit freien Beitritten
sudo /opt/rideapp-community/invites.sh --all    # auch verbrauchte
# Code           frei  genutzt  erstellt    Notiz
# RIDE-7KX2QM       0      1/1  20.12.2026  Anna
# RIDE-Q4M8ZP       3      2/5  21.12.2026  Mittwochsrunde
```

„frei“ = wie viele Personen mit dem Code noch beitreten können. Ein verbrauchter Code lässt sich nicht aufstocken – dann einfach
mit `invite.sh` einen neuen erzeugen. Die Liste braucht den Admin-Schlüssel (das Skript liest ihn selbst) und zeigt keine Namen
von Mitgliedern, nur deine Notiz. Beim Start des Dienstes stehen die offenen Codes außerdem im Log
(`journalctl -u rideapp-community -n 20 --no-pager`, Zeile „Offene Einladungen“).
Lokal (`pnpm community`): `pnpm community invites` bzw. `pnpm community invites --all`.

> `invites.sh` gibt es ab v0.6.0. Auf einem älteren Server einmal nachinstallieren (vom Laptop):
> `scp server/deploy/invites.sh <user>@<server>:/tmp/` und dort
> `sudo install -m 755 /tmp/invites.sh /opt/rideapp-community/` – zusammen mit der neuen `server.mjs`.
Wer gegenseitig folgt, ist **verbunden** und sieht sich bei „Gemeinsam fahren“, wenn beide es eingeschaltet haben.

## Schritt 11 – Sicherung

Täglich um 3:15 Uhr eine Kopie der Daten, 14 Tage aufbewahren:

```bash
(crontab -l 2>/dev/null; echo "15 3 * * * /opt/rideapp-community/backup.sh") | crontab -
/opt/rideapp-community/backup.sh && ls -l /var/backups/rideapp-community
```

Zusätzlich beim Anbieter **automatische Backups/Snapshots** einschalten. Bei Hetzner kostet das 20 % des Serverpreises.

Wiederherstellen:

```bash
systemctl stop rideapp-community
install -o rideapp -g rideapp -m 600 /var/backups/rideapp-community/community-2027-01-15.json /var/lib/rideapp-community/community.json
systemctl start rideapp-community
```

Die Datei enthält keine Klartext-Zugänge (Tokens und Codes nur gehasht), aber Namen und Fahrt-Zusammenfassungen. Behandle sie
vertraulich und kopiere sie nur verschlüsselt woandershin.

## Schritt 12 – Updates

**Community-Server** (nach Änderungen am Code), vom Laptop:

```powershell
pnpm build:server
scp server/dist/server.mjs root@203.0.113.10:/opt/rideapp-community/server.mjs
ssh root@203.0.113.10 "systemctl restart rideapp-community && curl -s http://127.0.0.1:5280/v1/health"
```

Die Daten bleiben erhalten. Laufende „Gemeinsam fahren“-Anzeigen sind kurz leer, weil sie nur im Arbeitsspeicher liegen.
Die Web-Ansicht steckt in `server.mjs` und wird mit aktualisiert; angemeldete Handys bleiben angemeldet.

**Caddyfile** (nur wenn es sich geändert hat, z. B. mit der Web-Ansicht ab v0.5.0):

```powershell
scp server/deploy/Caddyfile root@203.0.113.10:/tmp/Caddyfile
ssh root@203.0.113.10 "sed -i 's/community.example.org/community.deinedomain.de/' /tmp/Caddyfile && install -m 644 /tmp/Caddyfile /etc/caddy/Caddyfile && caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy"
```

**Betriebssystem:** Sicherheitsupdates spielt `unattended-upgrades` automatisch ein. Etwa einmal im Monat
`apt update && apt -y full-upgrade` ausführen und bei Bedarf `reboot`. Der Dienst startet von selbst wieder.

---

## Sicherheits-Checkliste

- [ ] SSH nur mit Schlüssel, Passwort-Login aus (Schritt 4)
- [ ] Firewall: nur 22, 80, 443 offen; **5280 nicht** von außen erreichbar. Prüfen vom Laptop:
      `Test-NetConnection 203.0.113.10 -Port 5280` muss fehlschlagen.
- [ ] `https://…/v1/health` antwortet, `http://…` leitet auf https um
- [ ] `/etc/rideapp-community.env` und `/var/lib/rideapp-community` nur für root bzw. `rideapp` lesbar
      (`ls -l /etc/rideapp-community.env` → `-rw-------`)
- [ ] `COMMUNITY_TRUST_PROXY=1` nur, solange ausschließlich Caddy davorsteht
- [ ] Admin-Schlüssel (`admin.token`) nie weitergeben. Einladungen nur über `invite.sh` auf dem Server oder als Verwalter in RideApp erzeugen.
- [ ] Verwalter-Code (`owner-code.sh`) nur selbst und sofort eingeben; in RideApp prüfen, dass „Community verwalten“ bei dir erscheint.
- [ ] Automatische Updates an, Sicherung läuft (Schritt 11)
- [ ] Web-Ansicht: `https://…/` zeigt die Anmeldung; im Browser (Entwicklertools → Application → Cookies) hat `__Host-rideapp`
      die Häkchen *HttpOnly* und *Secure*

Der Server selbst schützt sich ohne weitere Einstellungen:
- nur mit Einladung beitreten; Tokens und Codes nur gehasht gespeichert
- Eingaben geprüft, höchstens 64 KB je Anfrage (Verläufe 400 KB, Statistik 1 MB, Trainings 256 KB – im Caddyfile gleich eingestellt)
- 240 Anfragen pro Minute je Mitglied; ohne oder mit falschem Zugang zählt die IP
- Beitreten und Wiederherstellen höchstens 10-mal pro Minute je IP
- keine CORS-Freigaben; die API setzt keine Cookies – nur die Web-Ansicht (eigenes HttpOnly-Cookie, nur lesen, strenge CSP)
- Caddy schreibt kein Zugriffs-Log mit IP-Adressen

Details: [COMMUNITY.md](COMMUNITY.md), [SECURITY.md](SECURITY.md).

**Datenschutz:** Du bist Betreiber. Auf dem Server liegen Anzeigenamen, Avatare und geteilte Zusammenfassungen (kein GPS, kein
Gewicht; HF/W/kg nur mit Freigabe). Sag deinen Freunden, was geteilt wird. Wer austritt, dessen Daten löscht der Server sofort.

## Fehlerbehebung

| Problem | Ursache / Lösung |
|---|---|
| `curl https://…/v1/health` hängt oder Zertifikatsfehler | DNS zeigt noch nicht auf den Server (`Resolve-DnsName`) oder Port 80/443 zu (Anbieter-Firewall bzw. Oracle *Security List*, auf dem Server `ufw status` bzw. bei Oracle `iptables -L INPUT -n`). Log: `journalctl -u caddy -n 50 --no-pager` |
| Oracle: keine Public IP | Primäre VNIC → IPv4 Addresses → *Edit* → *Ephemeral public IP* (geht nur im öffentlichen Subnetz) |
| Oracle: „Out of capacity“ / Image nicht kompatibel | Andere Availability Domain oder E2.1.Micro; bei der Micro Image danach neu wählen (ohne `aarch64`) |
| 502 Bad Gateway | Community-Server läuft nicht: `systemctl status rideapp-community`, `journalctl -u rideapp-community -n 50 --no-pager` |
| RideApp: „Community-Adresse muss https sein“ | Adresse mit `https://` eintragen, ohne Pfad und ohne `/` am Ende |
| RideApp: „Einladungscode ungueltig oder schon verbraucht“ | Code schon verbraucht oder vertippt. Neue Einladung mit `invite.sh` |
| „Zu viele Anfragen“ (429) | Schutz gegen Durchprobieren, nach einer Minute geht es wieder |
| `invites.sh` zeigt „Keine offenen Einladungen“ | Alle Codes sind verbraucht – `invite.sh 1 "Name"` erzeugt einen neuen |
| `invites.sh` meldet einen Fehler statt der Liste | `server.mjs` älter als v0.6.0 (kennt die Liste noch nicht) – Server aktualisieren |
| `invite.sh`: „Server nicht erreichbar“ | Dienst läuft nicht oder `COMMUNITY_PORT` in der env-Datei geändert. `systemctl restart rideapp-community` |
| Wochenwerte springen am Montag zur falschen Zeit | `TZ=Europe/Berlin` in `/etc/rideapp-community.env`, danach Neustart |

## Variante: Oracle Cloud „Always Free“ (kostenlos)

So läuft der gemeinsame Server `myrideapp.duckdns.org`. Die Schritte oben gelten, mit diesen Unterschieden:

**Konto**
- Anmelden auf oracle.com/cloud/free. Die **Home Region** (z. B. Germany Central/Frankfurt) lässt sich später nicht ändern.
  Die Kreditkarte dient nur der Prüfung.
- **Budget-Warnung:** ☰ → Billing & Cost Management → Budgets → 1 € im Monat, Alarm bei 100 % *Actual Spend*.
- **Pay As You Go** (Upgrade unter *Upgrade and Manage Payment*): Fast leere Gratis-Server fordert Oracle in reinen
  Free-Konten nach 7 Tagen zurück. Nach dem Upgrade nicht mehr, und innerhalb der Always-Free-Grenzen bleibt es kostenlos.

**Server anlegen** (statt Schritt 2): Compute → Instances → *Create instance*
- Image **Canonical Ubuntu 24.04** (nicht „Minimal“).
- Shape **VM.Standard.A1.Flex** (Ampere/ARM, 1 OCPU, 6 GB) oder, wenn „Out of capacity“, **VM.Standard.E2.1.Micro**
  (AMD, 1 GB). Bei der Micro **danach** das Image neu wählen (Build ohne `aarch64`), sonst „nicht kompatibel“.
  Ist die Shape in der Availability Domain nicht verfügbar: andere AD wählen.
- *Security*: Shielded instance und Confidential computing aus lassen.
- *Networking*: neues VCN, **öffentliches** Subnetz, *Automatically assign public IPv4 address* an. SSH-Schlüssel einfügen.
- Fehlt danach die Public IP: Instanz → Networking/Attached VNICs → primäre VNIC → IPv4 Addresses → ⋮ → *Edit* →
  **Ephemeral public IP**.

**Ports 80/443 öffnen** (zusätzlich zur Firewall auf dem Server): Subnetz → *Default Security List* → *Add Ingress Rules*:
Source `0.0.0.0/0`, TCP, Port `80` und eine zweite Regel mit Port `443`.

**Anmelden:** Benutzer ist `ubuntu`, nicht `root`: `ssh ubuntu@203.0.113.10`, dann `sudo -i`. Ohne `sudo -i` Befehle wie
`invite.sh` oder `journalctl` mit `sudo` davor ausführen, z. B. `sudo /opt/rideapp-community/invite.sh 1 "Anna"`.

**Absichern** (statt Schritt 4): Oracle-Images haben eine eigene iptables-Firewall, die außer SSH alles ablehnt.
**Kein `ufw`** verwenden (kommt ihr in die Quere), sondern 80/443 vor der REJECT-Regel einfügen:

```bash
apt update && apt -y full-upgrade
apt -y install unattended-upgrades
dpkg-reconfigure -plow unattended-upgrades
iptables -L INPUT -n --line-numbers          # Zeile 5 = REJECT
iptables -I INPUT 5 -p tcp -m state --state NEW -m multiport --dports 80,443 -j ACCEPT
netfilter-persistent save
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin no\n' > /etc/ssh/sshd_config.d/10-rideapp.conf
sshd -t && systemctl reload ssh              # vorher zweites Fenster: ssh ubuntu@… muss weiter gehen
```

Auf der **E2.1.Micro** (1 GB RAM) zusätzlich 2 GB Auslagerungsspeicher:

```bash
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

**Hochladen** (statt Schritt 6) als `ubuntu` nach `/tmp`, die Schritte 7–8 danach als root unverändert:

```powershell
ssh ubuntu@203.0.113.10 "mkdir -p /tmp/rideapp"
scp server/dist/server.mjs server/deploy/* ubuntu@203.0.113.10:/tmp/rideapp/
```

**Updates** (statt Schritt 12):

```powershell
pnpm build:server
scp server/dist/server.mjs server/deploy/Caddyfile ubuntu@203.0.113.10:/tmp/
ssh -t ubuntu@203.0.113.10 "sudo install -m 644 /tmp/server.mjs /opt/rideapp-community/server.mjs && sudo systemctl restart rideapp-community && curl -s http://127.0.0.1:5280/v1/health"
# nur wenn sich das Caddyfile geaendert hat (eigene Domain statt myrideapp.duckdns.org einsetzen):
ssh -t ubuntu@203.0.113.10 "sed -i 's/community.example.org/myrideapp.duckdns.org/' /tmp/Caddyfile && sudo install -m 644 /tmp/Caddyfile /etc/caddy/Caddyfile && sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy"
```

Danach von außen prüfen: `curl -s https://myrideapp.duckdns.org/v1/health` liefert `{"ok":true,…}`, und
`https://myrideapp.duckdns.org/` zeigt im Browser die Anmeldung der Web-Ansicht.

**Sicherung:** Schritt 11 (cron) wie oben. Zusätzlich ab und zu ein Boot-Volume-Backup in der Konsole
(Block Storage → Boot Volumes → *Create backup*; Always Free umfasst 5 Backups).

**Domain:** DuckDNS (Schritt 3) – IP bei der Subdomain eintragen, *update ip*.

## Alternativen

- **Raspberry Pi zu Hause:** Die Schritte 4–12 sind gleich (Raspberry Pi OS 64-bit). Dazu kommen eine Portweiterleitung
  80/443 im Router auf den Pi und DynDNS (z. B. DuckDNS), weil sich die Heim-IP ändert. Nachteile: Router-Konfiguration,
  der Heimanschluss ist öffentlich erreichbar, Stromausfall bedeutet Ausfall.
- **Nur im privaten Netz (Tailscale):** Alle Mitglieder installieren Tailscale. Der Server bekommt mit `tailscale serve` eine
  `https://…ts.net`-Adresse und ist im Internet gar nicht sichtbar. Das ist am sichersten, aber jeder Freund braucht ein
  Tailscale-Konto.
