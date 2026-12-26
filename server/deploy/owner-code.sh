#!/bin/sh
# Einmal-Code fuer die Verwaltung der Community erzeugen (auf dem Server ausfuehren):
#   sudo /opt/rideapp-community/owner-code.sh
# Der Code gilt 15 Minuten und nur einmal. In RideApp unter Profil -> Einstellungen -> Community
# "Verwaltung uebernehmen" eingeben. Danach Einladungen und Kreise direkt in der App verwalten.
set -eu
set -a; . /etc/rideapp-community.env; set +a
exec sudo -E -u rideapp /usr/bin/node /opt/rideapp-community/server.mjs owner-code
