#!/bin/sh
# Run from a staged release directory containing release.tar.gz and its checksum.
set -eu
test "$(id -u)" = 0
test "$(hostname)" = iZ7xvdg03zfe81sjmwvor8Z
release=/var/www/kotoba/releases/v1.2.0-accounts-20261206-02
test ! -e "$release"
sha256sum -c release.tar.gz.sha256
mkdir "$release"
python3 - "$release" <<'PY'
import hashlib, json, sys, tarfile
from pathlib import Path
root = Path(sys.argv[1])
with tarfile.open('release.tar.gz') as archive:
    archive.extractall(root, filter='data')
files = json.loads((root / 'files.json').read_text())
actual = {p.relative_to(root).as_posix() for name in ['site', 'server', 'ops'] for p in (root / name).rglob('*') if p.is_file()}
assert actual == {item['path'] for item in files}
for item in files:
    data = (root / item['path']).read_bytes()
    assert len(data) == item['bytes'] and hashlib.sha256(data).hexdigest() == item['sha256'], item['path']
build = json.loads((root / 'site/data/build-info.json').read_text())
assert build['words'] == 7104
assert 'accountsEnabled' in (root / 'server/tools/account-service.mjs').read_text()
print('Verified release files:', len(files), 'shell:', build['shellVersion'])
PY
find "$release" -type d -exec chmod 755 {} +
find "$release" -type f -exec chmod 644 {} +

# Install an upstream Node runtime verified against its HTTPS checksum manifest.
runtime=/opt/kotoba/runtime/node-v22.23.2-linux-x64
if test ! -x "$runtime/bin/node"; then
    curl -fL --retry 3 --connect-timeout 15 https://nodejs.org/dist/v22.23.2/node-v22.23.2-linux-x64.tar.xz -o node.tar.xz
    curl -fL --retry 3 --connect-timeout 15 https://nodejs.org/dist/v22.23.2/SHASUMS256.txt -o SHASUMS256.txt
    python3 - <<'PY'
import hashlib
from pathlib import Path
expected = next(line.split()[0] for line in Path('SHASUMS256.txt').read_text().splitlines() if line.endswith('  node-v22.23.2-linux-x64.tar.xz'))
assert hashlib.file_digest(Path('node.tar.xz').open('rb'), 'sha256').hexdigest() == expected
PY
    mkdir -p "$runtime"
    tar -xJf node.tar.xz --strip-components=1 -C "$runtime"
fi
test "$("$runtime/bin/node" --version)" = v22.23.2
if test ! -e /opt/kotoba/node; then ln -s "$runtime" /opt/kotoba/node; fi
test "$(/opt/kotoba/node/bin/node --version)" = v22.23.2
if ! id kotoba >/dev/null 2>&1; then useradd --system --home-dir /var/lib/kotoba --shell /usr/sbin/nologin kotoba; fi
install -d -o kotoba -g kotoba -m 700 /var/lib/kotoba
install -d -o root -g root -m 700 /var/backups/kotoba
if test -f /var/lib/kotoba/accounts.sqlite; then
    python3 "$release/ops/kotoba-account-backup.py"
fi
previous=$(readlink -f /var/www/kotoba/current)
printf '%s\n' "$previous" > previous-release.txt
cp -p /etc/nginx/sites-available/kotoba previous-nginx.conf
had_service=0
if test -f /etc/systemd/system/kotoba-accounts.service; then
    had_service=1
    cp -p /etc/systemd/system/kotoba-accounts.service previous-accounts.service
fi
switched=0
rollback() {
    result=$?
    if test "$result" = 0; then return; fi
    set +e
    if test "$switched" = 1; then
        ln -s "$previous" /var/www/kotoba/current.accounts-rollback
        mv -Tf /var/www/kotoba/current.accounts-rollback /var/www/kotoba/current
    fi
    cp previous-nginx.conf /etc/nginx/sites-available/kotoba
    if test "$had_service" = 1; then
        cp previous-accounts.service /etc/systemd/system/kotoba-accounts.service
        systemctl daemon-reload
        systemctl restart kotoba-accounts.service
    else
        systemctl disable --now kotoba-accounts.service
    fi
    nginx -t && systemctl reload nginx
    printf 'Release failed; restored previous website. Database retained.\n' >&2
    exit "$result"
}
trap rollback EXIT
install -m 644 "$release/ops/kotoba-accounts.service" /etc/systemd/system/kotoba-accounts.service
install -m 644 "$release/ops/kotoba-account-backup.service" /etc/systemd/system/kotoba-account-backup.service
install -m 644 "$release/ops/kotoba-account-backup.timer" /etc/systemd/system/kotoba-account-backup.timer
install -m 644 "$release/ops/kotoba-account-backup.py" /opt/kotoba/account-backup.py
install -m 644 "$release/ops/kotoba-https.conf" /etc/nginx/sites-available/kotoba
nginx -t
systemctl daemon-reload
ln -s "$release" /var/www/kotoba/current.accounts-next
mv -Tf /var/www/kotoba/current.accounts-next /var/www/kotoba/current
switched=1
systemctl enable --now kotoba-accounts.service
systemctl restart kotoba-accounts.service
ready=0
for attempt in 1 2 3 4 5 6 7 8 9 10; do
    if curl -fsS http://127.0.0.1:4181/api/session > account-health.json; then ready=1; break; fi
    sleep 1
done
test "$ready" = 1
systemctl reload nginx
ready=0
# Reload signals the Nginx master asynchronously; old workers can briefly reply.
for attempt in 1 2 3 4 5 6 7 8 9 10; do
    if curl -fsS --resolve 8.148.214.232:443:127.0.0.1 https://8.148.214.232/api/session -o live-session.json && python3 -c 'import json; d=json.load(open("live-session.json")); assert d["accountsEnabled"] and not d["accountPreview"] and d["user"] is None'; then ready=1; break; fi
    sleep 1
done
test "$ready" = 1
curl -fsS --resolve 8.148.214.232:443:127.0.0.1 https://8.148.214.232/data/build-info.json > live-build.json
cmp live-build.json "$release/site/data/build-info.json"
systemctl enable --now kotoba-account-backup.timer
systemctl start kotoba-account-backup.service
systemctl is-active kotoba-accounts.service nginx kotoba-account-backup.timer
trap - EXIT
printf 'Published account release. Previous release: %s\n' "$previous"
