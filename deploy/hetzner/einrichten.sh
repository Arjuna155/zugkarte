#!/usr/bin/env bash
# ZugKarte auf einem frischen Hetzner-Server (Ubuntu 24.04) einrichten. Als root ausführen:
#   curl -fsSL https://raw.githubusercontent.com/Arjuna155/zugkarte/main/deploy/hetzner/einrichten.sh | bash
# Kann gefahrlos mehrmals laufen (bestehende Daten und Schlüssel bleiben).
set -euo pipefail
ZIEL=/opt/zugkarte
QUELLE=https://raw.githubusercontent.com/Arjuna155/zugkarte/main/deploy/hetzner
schritt() { echo; echo "==> $*"; }

[ "$(id -u)" = 0 ] || { echo "Bitte als root ausführen."; exit 1; }

schritt "System aktualisieren und Docker installieren"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get upgrade -yq
apt-get install -yq docker.io docker-compose-v2 ufw unattended-upgrades curl
systemctl enable --now docker
# Sicherheitsupdates automatisch einspielen (Ubuntu-Standard, hier nur sicherstellen)
dpkg-reconfigure -f noninteractive unattended-upgrades || true

schritt "Firewall: nur SSH, HTTP und HTTPS"
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

schritt "SSH: Anmeldung nur noch mit Schlüssel (falls einer hinterlegt ist)"
if [ -s /root/.ssh/authorized_keys ]; then
  printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n' > /etc/ssh/sshd_config.d/10-zugkarte.conf
  systemctl reload ssh || systemctl reload sshd || true
  echo "Passwort-Anmeldung abgeschaltet."
else
  echo "ACHTUNG: kein SSH-Schlüssel hinterlegt – Passwort-Anmeldung bleibt an."
fi

schritt "ZugKarte nach $ZIEL"
mkdir -p "$ZIEL/data" "$ZIEL/caddy/data" "$ZIEL/caddy/config"
cd "$ZIEL"
curl -fsSL "$QUELLE/docker-compose.yml" -o docker-compose.yml
curl -fsSL "$QUELLE/Caddyfile" -o Caddyfile
[ -e data/schluessel.txt ] || : > data/schluessel.txt
chmod 700 data; chmod 600 data/schluessel.txt

schritt "Starten"
docker compose pull -q
docker compose up -d

schritt "Warten, bis die Karte antwortet (bis 3 Minuten)"
for i in $(seq 1 36); do
  if curl -fsS http://127.0.0.1:8080/api/ping >/dev/null 2>&1; then echo "Karte läuft: $(curl -fsS http://127.0.0.1:8080/api/ping)"; break; fi
  sleep 5
done

echo
echo "Fertig. Noch zu tun:"
echo "  1. Schlüssel eintragen:  nano $ZIEL/data/schluessel.txt   (eine Zeile, speichern mit Ctrl+O, Enter, Ctrl+X)"
echo "  2. https://3d-swiss.ch öffnen (Zertifikat kommt beim ersten Aufruf, sobald der DNS-Eintrag auf diesen Server zeigt)"
echo "Protokoll ansehen:  cd $ZIEL && docker compose logs -f --tail 50"
