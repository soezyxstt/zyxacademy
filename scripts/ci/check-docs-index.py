"""Fail when docs/ or plans/ Markdown files drift from the master index.

Every Markdown file under docs/ and plans/ must be linked from
docs/README.md, and every relative Markdown link in that index must
resolve to an existing file. Standard library only, no installation,
so this runs in seconds inside the CI impact job before any package
installation happens.
"""
import re
import sys
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[2]
INDEX = ROOT / 'docs' / 'README.md'
LINK = re.compile(r'\]\(([^)]+)\)')


def markdown_files():
    files = set()
    for base in ('docs', 'plans'):
        for path in (ROOT / base).rglob('*.md'):
            files.add(path.relative_to(ROOT).as_posix())
    return files


def linked_files():
    linked = set()
    for raw in LINK.findall(INDEX.read_text(errors='replace')):
        target = raw.split('#', 1)[0].strip()
        if not target.endswith('.md') or '://' in target:
            continue
        resolved = PurePosixPath('docs') / target
        parts = []
        for part in resolved.parts:
            if part == '..':
                parts.pop()
            elif part not in ('.', ''):
                parts.append(part)
        linked.add('/'.join(parts))
    return linked


def main():
    actual = markdown_files()
    linked = linked_files()
    missing = sorted(actual - linked)
    broken = sorted(path for path in linked if not (ROOT / path).is_file())
    if missing or broken:
        print('Documentation index drift detected:')
        for path in missing:
            print(f'  not linked from docs/README.md: {path}')
        for path in broken:
            print(f'  linked from docs/README.md but missing: {path}')
        print('Update docs/README.md in the same change (taxonomy, inventory, status).')
        return 1
    print(f'Documentation index OK: {len(actual)} Markdown files under docs/ and plans/ are linked.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
