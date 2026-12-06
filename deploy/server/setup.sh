#!/usr/bin/env bash
# 클라우드 Ubuntu VM(AWS EC2·오라클 등)에서 한 번 실행: Node 24·Python(문서 출력)·한글 글꼴·Caddy·systemd 서비스 설치.
# 사용: sudo bash setup.sh <도메인> [접속 아이디]
#   예: sudo bash setup.sh manse-desk.duckdns.org manse
set -euo pipefail
DOMAIN=${1:?도메인을 넣어 주세요. 예: sudo bash setup.sh manse-desk.duckdns.org}
LOGIN=${2:-manse}
HERE=$(cd "$(dirname "$0")" && pwd)
export DEBIAN_FRONTEND=noninteractive   # iptables-persistent 등의 설치 질문 창을 띄우지 않음
APP=/opt/manse

apt-get update
apt-get install -y curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https \
  python3 python3-reportlab fonts-nanum iptables-persistent

# Node 24 (서버가 node:sqlite를 씀)
if ! node -v 2>/dev/null | grep -q '^v24'; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi

# Caddy (HTTPS 자동 인증서)
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update && apt-get install -y caddy
fi

id manse >/dev/null 2>&1 || useradd --system --home "$APP" --shell /usr/sbin/nologin manse
mkdir -p "$APP/data/private"
chown -R manse:manse "$APP"

# 오라클 Ubuntu 이미지는 iptables가 80/443을 막아 둔다(AWS는 막지 않음, 넣어도 무해)
for p in 80 443; do
  iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport $p -j ACCEPT
done
netfilter-persistent save

# 메모리 2GB 서버 대비 스왑 4GB(교통 DB가 커서 메모리가 부족해 서버가 꺼지는 것을 막음)
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# 접속 비밀번호(화면에 표시 안 됨)
read -r -s -p "접속 비밀번호: " PW; echo
HASH=$(caddy hash-password --plaintext "$PW")
sed -e "s#__DOMAIN__#$DOMAIN#g" -e "s#__USER__#$LOGIN#g" -e "s#__HASH__#$HASH#g" "$HERE/Caddyfile.template" > /etc/caddy/Caddyfile

if [ ! -f /etc/manse.env ]; then
  cat > /etc/manse.env <<EOF
MANSE_PORT=8765
MANSE_PUBLIC_ORIGIN=https://$DOMAIN
MANSE_DOCUMENT_FONT=/usr/share/fonts/truetype/nanum/NanumGothic.ttf
MANSE_DOCUMENT_BOLD_FONT=/usr/share/fonts/truetype/nanum/NanumGothicBold.ttf
PYTHON=python3
MANSE_DOCUMENT_PYTHON=python3
EOF
  chmod 600 /etc/manse.env
fi

install -m 644 "$HERE/manse.service" /etc/systemd/system/manse.service
systemctl daemon-reload
systemctl enable manse caddy
systemctl restart caddy
echo
echo "설치 완료. 코드·자료를 올린 뒤:  sudo systemctl restart manse"
echo "확인:  curl -s -H 'Host: 127.0.0.1:8765' http://127.0.0.1:8765/api/health | head -c 300"
echo "접속:  https://$DOMAIN  (아이디 $LOGIN)"
