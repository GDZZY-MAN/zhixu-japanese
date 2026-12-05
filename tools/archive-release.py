from pathlib import Path
import hashlib
import json
import zipfile

workspace = Path(__file__).resolve().parents[2]
project = workspace / 'kotoba'
version = json.loads((project / 'package.json').read_text(encoding='utf-8'))['version']
artifacts = [
    (workspace / f'知序日语-Windows离线使用包-v{version}', workspace / f'知序日语-Windows离线使用包-v{version}.zip', False),
    (project / 'dist', workspace / f'知序日语-HTTPS部署包-v{version}.zip', True),
]
results = []
for source, destination, contents_only in artifacts:
    if not source.is_dir():
        raise RuntimeError(f'缺少待打包目录：{source}')
    # Never replace an existing user archive silently.
    with zipfile.ZipFile(destination, 'x', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for file in sorted(source.rglob('*')):
            if file.is_file():
                name = file.relative_to(source if contents_only else source.parent)
                archive.write(file, name.as_posix())
    with zipfile.ZipFile(destination) as archive:
        error = archive.testzip()
        if error:
            raise RuntimeError(f'压缩包 CRC 校验失败：{error}')
        entries = len(archive.infolist())
    digest = hashlib.file_digest(destination.open('rb'), 'sha256').hexdigest()
    results.append({'file': destination.name, 'bytes': destination.stat().st_size, 'entries': entries, 'sha256': digest})
(workspace / f'知序日语-v{version}-发布校验.json').write_text(json.dumps(results, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(results, ensure_ascii=False))
