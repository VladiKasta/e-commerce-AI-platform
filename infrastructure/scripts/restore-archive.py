#!/usr/bin/env python3
"""Validate/extract format-1 backups in a new private staging directory."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import sys
import shutil
import tarfile

FILES = {'database/medusa.dump', 'storage/files.tar.gz', 'configuration/.env',
         'configuration/.env.example', 'configuration/docker-compose.yml',
         'configuration/compose.resolved.json', 'manifest.json', 'RESTORE.md',
         'checksums.sha256'}
TREES = ('backend/static', 'backend/private', 'storefront/content', 'storefront/public')


def extract(archive, target, outer):
    seen = set()
    ignored_metadata = set()
    with tarfile.open(archive, 'r:gz') as source:
        # Validate every member before writing any file. No links or special files.
        members = source.getmembers()
        for member in members:
            name = member.name
            while name.startswith('./'):
                name = name[2:]
            parts = PurePosixPath(name).parts
            if name in ('', '.') and member.isdir():
                continue
            if (not parts or name.startswith('/') or '..' in parts or '\\' in name
                    or not (member.isfile() or member.isdir()) or name in seen):
                raise ValueError('Unsafe or duplicate archive entry')
            seen.add(name)
            # macOS tar emits AppleDouble resource-fork sidecars. Do not restore
            # them as application files; allow only sidecars of expected paths.
            if parts[-1].startswith('._') and member.isfile():
                original = str(PurePosixPath(*parts[:-1], parts[-1][2:]))
                candidates = FILES if outer else TREES
                if original == '.' or any(original == f or f.startswith(original + '/') or (not outer and original.startswith(f + '/')) for f in candidates):
                    ignored_metadata.add(name)
                    continue
            if outer:
                allowed = name in FILES if member.isfile() else any(f.startswith(name + '/') for f in FILES)
            else:
                allowed = any(name == tree or name.startswith(tree + '/') for tree in TREES)
            if not allowed:
                raise ValueError('Unexpected archive entry')
            destination = target / name
            if member.isdir():
                destination.mkdir(parents=True, exist_ok=True, mode=0o700)
            # Extraction happens only after the full path/type validation below.
        if sum(m.size for m in members if m.isfile()) + 128 * 1024 * 1024 > shutil.disk_usage(target).free:
            raise ValueError('Insufficient free disk space')
        if outer and not FILES.issubset(seen):
            raise ValueError('Incomplete backup')
        for member in members:
            name = member.name
            while name.startswith('./'):
                name = name[2:]
            if name in ignored_metadata or not member.isfile():
                continue
            destination = target / name
            destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            with source.extractfile(member) as content, destination.open('xb') as output:
                while True:
                    chunk = content.read(1024 * 1024)
                    if not chunk:
                        break
                    output.write(chunk)
    if not outer and not all((target / tree).is_dir() for tree in TREES):
        raise ValueError('Missing storage directory')


def main():
    stage = Path(sys.argv[1])
    backup = stage / 'backup'
    backup.mkdir(mode=0o700)
    extract(stage / 'archive.tar.gz', backup, True)
    checked = set()
    for line in (backup / 'checksums.sha256').read_text().splitlines():
        digest, name = line.split('  ', 1)
        if name not in FILES - {'checksums.sha256'} or name in checked or len(digest) != 64:
            raise ValueError('Invalid checksum list')
        checked.add(name)
        sha = hashlib.sha256()
        with (backup / name).open('rb') as content:
            for chunk in iter(lambda: content.read(1024 * 1024), b''):
                sha.update(chunk)
        if sha.hexdigest() != digest:
            raise ValueError('Checksum mismatch')
    if checked != FILES - {'checksums.sha256'}:
        raise ValueError('Incomplete checksum list')
    manifest = json.loads((backup / 'manifest.json').read_text())
    if manifest.get('format') != 1 or manifest.get('fileDirectories') != list(TREES):
        raise ValueError('Unsupported backup format')
    files = stage / 'files'
    files.mkdir(mode=0o700)
    extract(backup / 'storage/files.tar.gz', files, False)


if __name__ == '__main__':
    try:
        main()
    except Exception:
        # Never include paths/content originating from the archive in diagnostics.
        print('Backup validation/extraction failed', file=sys.stderr)
        sys.exit(1)
