# 클라우드 서버 배포 (AWS EC2 서울, 만세구 취약지도 서버 전체 기능)

PC를 꺼 둬도 링크가 열리도록 AWS 서울 리전 서버 한 대에 올립니다. Caddy가 HTTPS와 비밀번호 접속 제한을 맡습니다.
스크립트는 Ubuntu면 어느 클라우드(오라클 등)에서도 그대로 씁니다.

> 서버에는 자체 로그인이 없습니다. 공개 주소로 열 때는 비밀번호(basic_auth)를 빼지 마세요.
> 올라가는 자료: 코드·교통 DB·data(약 8GB). **data/private(개인 교통카드 원자료)와 .env는 올리지 않습니다.**

## 1. 서버 만들기 (AWS 콘솔)
1. 오른쪽 위 리전을 **아시아 태평양(서울) ap-northeast-2**로 바꿉니다.
2. EC2 → 인스턴스 시작
   - 이름: manse
   - AMI: **Ubuntu Server 24.04 LTS** (x86, 64비트)
   - 인스턴스 유형: **t3.small** (Free plan 대상, 메모리 2GB)
   - 키 페어: 「새 키 페어 생성」 → 이름 manse-key, RSA, **.pem** → 내려받은 파일을 `C:\Users\<사용자>\.ssh\manse-key.pem`으로 옮김
   - 네트워크 설정: SSH(22) 소스 **내 IP**, 「인터넷에서 HTTPS 트래픽 허용」·「HTTP 트래픽 허용」 체크
   - 스토리지: **30GiB gp3**
3. EC2 → 탄력적 IP → 할당 → 만든 인스턴스에 연결. 이 **고정 IP**를 적어 둡니다(서버를 껐다 켜도 안 바뀜).
4. 도메인: [DuckDNS](https://www.duckdns.org)에 로그인 → 원하는 이름(예: manse-map) 추가 → current ip에 고정 IP 입력 → update ip.
   주소는 `https://manse-map.duckdns.org` 형태가 됩니다.
5. 결제 → 예산(Budgets)에서 월 5달러 예산 알림을 만들어 두면 크레딧이 빨리 줄 때 메일이 옵니다.

## 2. 서버 기본 설치 (Git Bash, 저장소 폴더에서)
```bash
scp -o StrictHostKeyChecking=accept-new -i ~/.ssh/manse-key.pem -r deploy/server ubuntu@<고정IP>:~/
ssh -t -i ~/.ssh/manse-key.pem ubuntu@<고정IP> 'sudo bash ~/server/setup.sh <도메인> manse'
```
「접속 비밀번호」를 물으면 링크 제출 때 함께 낼 비밀번호를 입력합니다(아이디는 manse). 5~10분 걸립니다.

## 3. 코드·자료 올리기
마지막 커밋을 올리므로 먼저 커밋합니다. 그다음:
```bash
bash deploy/server/upload.sh ubuntu@<고정IP> ~/.ssh/manse-key.pem
```
약 8GB라 집 인터넷 업로드 속도에 따라 30분~2시간 걸립니다. 코드만 바뀐 뒤에는 다시 실행해도 됩니다(자료도 다시 올라감).

## 4. 키 옮기기 (실시간 도착·Gemini·배경지도가 필요할 때)
```bash
scp -i ~/.ssh/manse-key.pem .env ubuntu@<고정IP>:~/manse.env
ssh -i ~/.ssh/manse-key.pem ubuntu@<고정IP> 'sudo install -o manse -g manse -m 600 ~/manse.env /opt/manse/.env && rm ~/manse.env'
```

## 5. 시작·확인
```bash
ssh -i ~/.ssh/manse-key.pem ubuntu@<고정IP> 'sudo systemctl restart manse; sleep 5; systemctl is-active manse; curl -s -H "Host: 127.0.0.1:8765" http://127.0.0.1:8765/api/health | head -c 300'
```
브라우저에서 `https://<도메인>` → 아이디 manse·비밀번호 → 취약지도가 열리면 끝입니다. 제출할 것: 주소, 아이디, 비밀번호.

## 운영 메모
- 로그: `journalctl -u manse -f`, Caddy: `journalctl -u caddy -f`
- 민원 대장은 서버의 `/opt/manse/data/private/desk_store.json`에 따로 쌓입니다(로컬 PC 대장과 별개).
- 비밀번호 바꾸기: `caddy hash-password` 값을 `/etc/caddy/Caddyfile`에 넣고 `sudo systemctl reload caddy`.
- 서버는 `/etc/manse.env`의 MANSE_PUBLIC_ORIGIN(=https://도메인) 호스트만 추가로 허용합니다. 도메인을 바꾸면 그 값도 고치고 재시작합니다.
- Free plan은 가입 6개월 뒤 또는 크레딧 소진 시 끝나고 자동 과금은 없습니다. 발표·채점이 끝나면 인스턴스를 종료하고 탄력적 IP를 해제하세요.
