#!/usr/bin/env bash
# 로컬 PC(Git Bash)에서 실행: 커밋된 코드 + 서버 실행 자료를 클라우드 VM의 /opt/manse로 올린다.
# 사용: bash deploy/server/upload.sh ubuntu@<VM 공인 IP> [~/.ssh/manse-key.pem]
# 개인 교통카드 원자료(data/private)와 .env는 올리지 않는다. 키는 README 4단계대로 따로 옮긴다.
set -euo pipefail
DEST=${1:?예: bash deploy/server/upload.sh ubuntu@1.2.3.4 ~/.ssh/manse-key.pem}
KEY=${2:-}
SSH=(ssh -C -o ServerAliveInterval=30 -o StrictHostKeyChecking=accept-new); [ -n "$KEY" ] && SSH+=(-i "$KEY")
cd "$(git rev-parse --show-toplevel)"
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then echo "커밋하지 않은 변경이 있습니다. 올라가는 것은 마지막 커밋(HEAD)입니다." >&2; fi
REMOTE_UNTAR='sudo mkdir -p /opt/manse && sudo tar -x -C /opt/manse && sudo chown -R manse:manse /opt/manse'

echo "1/3 코드(마지막 커밋) 올리는 중"
git archive --format=tar HEAD | "${SSH[@]}" "$DEST" "$REMOTE_UNTAR"

echo "2/3 교통 DB 스냅숏 만드는 중(서버가 켜져 있어도 일관된 사본)"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
node -e "const {DatabaseSync,backup}=require('node:sqlite');(async()=>{const s=new DatabaseSync(process.argv[1],{readOnly:true});await backup(s,process.argv[2]);s.close();})().catch(e=>{console.error(e);process.exit(1)})" dashboard/service/transit.sqlite "$TMP/transit.sqlite"
tar -c -C "$TMP" transit.sqlite | "${SSH[@]}" "$DEST" "sudo mkdir -p /opt/manse/dashboard/service && sudo tar -x -C /opt/manse/dashboard/service && sudo chown manse:manse /opt/manse/dashboard/service/transit.sqlite"

echo "3/3 git에 없는 실행 자료 올리는 중(data/private·압축 원본 제외, 수 GB라 오래 걸림)"
tar -c --exclude='data/private' --exclude='data/*.zip' --exclude='__pycache__' \
  data vulnerability_map/output vulnerability_map/town3d/output \
  | "${SSH[@]}" "$DEST" "$REMOTE_UNTAR"

echo "완료. VM에서:  sudo systemctl restart manse"
