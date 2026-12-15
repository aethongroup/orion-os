#!/bin/bash
# Boot the image so the shell's own bar can be read.
#
# The subject is not this script: it is the request line the desktop makes to its own host.
# The bar's chip asks /api/firstboot for the installer's state, and the artifact's
# from-guest/shell.log carries every answer. A 404 there used to be indistinguishable from a
# route that does not exist, so the route now answers 200 with an empty state when there is
# nothing in progress; this probe exists to show that line coming from a booted image rather
# than from the host module run by hand.
sleep 20
echo "firstboot-route: the desktop has had 20s to make its own poll; read /var/log/orion-shell.log"
exit 0
