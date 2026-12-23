#!/bin/sh
# Einladungen mit noch freien Beitritten anzeigen (auf dem Server ausfuehren):
#   sudo /opt/rideapp-community/invites.sh         -> nur offene Codes
#   sudo /opt/rideapp-community/invites.sh --all   -> auch verbrauchte
set -eu
set -a; . /etc/rideapp-community.env; set +a
exec sudo -E -u rideapp /usr/bin/node /opt/rideapp-community/server.mjs invites "$@"
