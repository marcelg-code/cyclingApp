#!/bin/sh
# Neue Einladung erzeugen (auf dem Server ausfuehren):
#   sudo /opt/rideapp-community/invite.sh            -> 1 Beitritt
#   sudo /opt/rideapp-community/invite.sh 3 "Radgruppe Mittwoch"
set -eu
USES="${1:-1}"
NOTE="${2:-}"
set -a; . /etc/rideapp-community.env; set +a
if [ -n "$NOTE" ]; then
  exec sudo -E -u rideapp /usr/bin/node /opt/rideapp-community/server.mjs invite --uses "$USES" --note "$NOTE"
else
  exec sudo -E -u rideapp /usr/bin/node /opt/rideapp-community/server.mjs invite --uses "$USES"
fi
