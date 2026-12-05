#!/usr/bin/env python3
"""Create a consistent SQLite snapshot without exposing it under the website."""
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

os.umask(0o077)
source = Path('/var/lib/kotoba/accounts.sqlite')
destination = Path('/var/backups/kotoba')
destination.mkdir(mode=0o700, parents=True, exist_ok=True)
if not source.is_file():
    raise SystemExit('Account database missing; backup not created')
target = destination / ('accounts-' + datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '.sqlite')
with sqlite3.connect(f'file:{source}?mode=ro', uri=True) as src, sqlite3.connect(target) as dst:
    src.backup(dst)
    if dst.execute('PRAGMA quick_check').fetchone()[0] != 'ok':
        raise RuntimeError('Backup integrity check failed')
target.chmod(0o600)
for old in sorted(destination.glob('accounts-*.sqlite'), reverse=True)[14:]:
    old.unlink()
print('Account database snapshot verified')
