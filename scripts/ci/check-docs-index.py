"""Fail when docs/ or plans/ Markdown files drift from the master index.

Every Markdown file under docs/ and plans/ must be linked from
docs/README.md, and every relative Markdown link in that index must
resolve to an existing file. Standard library only, no installation,
so this runs in seconds inside the CI impact job before any package
installation happens.
"""
import re
import sys
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INDEX = ROOT / 'docs' / 'README.md'

# Inline links: ](target) with optional whitespace and optional title.
INLINE_LINK = re.compile(
    r'\]\(\s*(?:<(?P<angle>[^<>]+)>|(?P<bare>[^\s)]+))'
    r'(?:\s+(?:"[^"]*"|\'[^\']*\'|\([^)]*\)))?\s*\)',
    re.DOTALL,
)
# Reference-style definitions: [label]: target "optional title"
REFERENCE_DEFINITION = re.compile(
    r'^\s*\[[^\]]+\]:\s*(?:<(?P<angle>[^<>]+)>|(?P<bare>\S+))'
    r'(?:\s+(?:"[^"]*"|\'[^\']*\'|\([^)]*\)))?\s*$',
    re.MULTILINE,
)
FENCED_CODE = re.compile(r'```.*?```|~~~.*?~~~', re.DOTALL)
INLINE_CODE = re.compile(r'`[^`\n]*`')


def markdown_files():
    files = set()
    for base in ('docs', 'plans'):
        for path in (ROOT / base).rglob('*.md'):
            files.add(path.relative_to(ROOT).as_posix())
    return files


def _unquote_path(target):
    """Strip query, unquote percent-encoding, drop fragment."""
    target = target.strip()
    if target.startswith('<') and target.endswith('>'):
        target = target[1:-1].strip()
    # query strings are not part of a filesystem path
    for sep in ('?',):
        if sep in target:
            target = target.split(sep, 1)[0]
    return urllib.parse.unquote(target)


def _resolve(target, base='docs'):
    """Resolve a link target to a repo-relative POSIX path, or None."""
    if target.startswith(('http://', 'https://', 'mailto:', 'tel:', 'data:', 'javascript:')):
        return None
    if '#' in target:
        target = target.split('#', 1)[0]
    if not target:
        return None
    if target.startswith('/'):
        rooted = target.lstrip('/')
        if rooted.startswith(('docs/', 'plans/')):
            return rooted
        # root-absolute targets resolve from the repository root
        return rooted
    resolved = (Path(base) / target).as_posix()
    parts = []
    for part in Path(resolved).parts:
        if part in ('.', ''):
            continue
        if part == '..':
            if not parts:
                return '__OUTSIDE_ROOT__'
            parts.pop()
        else:
            parts.append(part)
    return '/'.join(parts)


def linked_files():
    text = INDEX.read_text(errors='replace')
    # Links inside fenced or inline code blocks are examples, not links.
    stripped = FENCED_CODE.sub('', text)
    stripped = INLINE_CODE.sub('', stripped)
    linked = set()
    broken = set()
    targets = [m.group('angle') or m.group('bare') for m in INLINE_LINK.finditer(stripped)]
    targets += [m.group('angle') or m.group('bare') for m in REFERENCE_DEFINITION.finditer(stripped)]
    for raw in targets:
        target = _unquote_path(raw)
        if not target:
            continue
        # Only Markdown files are index-relevant.
        path_part = target.split('#', 1)[0]
        if not path_part.endswith('.md'):
            continue
        resolved = _resolve(target)
        if resolved is None:
            continue
        if resolved == '__OUTSIDE_ROOT__':
            broken.add(raw)
            continue
        linked.add(resolved)
        if not (ROOT / resolved).is_file():
            broken.add(resolved)
    return linked, broken


def main():
    actual = markdown_files()
    linked, broken_links = linked_files()
    missing = sorted((actual - linked) - {'docs/README.md'})
    broken = sorted(broken_links | {path for path in linked if not (ROOT / path).is_file()})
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
