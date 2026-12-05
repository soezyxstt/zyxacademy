"""Run only the checks affected by the current diff, locally.

Reuses the CI planner (scripts/ci/plan.py) and runner
(scripts/ci/check.py) against the working tree, including
uncommitted changes, so the local loop matches CI scope without
running the full test suite. The base defaults to the merge base
with origin/main (or CI_BASE_SHA when set); pass --base to override.
"""
import argparse
import importlib.util
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location('ci_plan', ROOT / 'scripts/ci/plan.py')
ci_plan = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ci_plan)

CANDIDATE_REFS = ('origin/main', 'origin/staging', 'main')


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT)


def git_text(*args):
    return git(*args).decode().strip()


def _is_commit(rev):
    try:
        git('cat-file', '-e', rev + '^{commit}')
        return True
    except subprocess.CalledProcessError:
        return False


def pick_base(explicit):
    if explicit:
        return explicit
    env = os.environ.get('CI_BASE_SHA', '')
    if env and set(env) != {'0'}:
        return env
    try:
        head = git_text('rev-parse', 'HEAD')
    except subprocess.CalledProcessError:
        return ''
    candidates = []  # merge-base shas for candidate refs that exist
    for ref in CANDIDATE_REFS:
        try:
            merge_base = git_text('merge-base', ref, 'HEAD')
        except subprocess.CalledProcessError:
            continue
        if merge_base:
            candidates.append(merge_base)
    if candidates:
        unique = sorted(set(candidates))
        # No commits ahead of a ref: the diff is the pending worktree.
        if head in unique:
            return head
        # Prefer the merge base closest to HEAD (a descendant of every other
        # candidate); that yields the smallest changed set.
        for candidate in unique:
            others = [c for c in unique if c != candidate]
            if all(_is_ancestor(other, candidate) for other in others):
                return candidate
        return unique[0]
    try:
        return git_text('rev-parse', 'HEAD~1')
    except subprocess.CalledProcessError:
        return ''


def _is_ancestor(a, b):
    """True when commit `a` is an ancestor of commit `b`."""
    try:
        git('merge-base', '--is-ancestor', a, b)
        return True
    except subprocess.CalledProcessError:
        return False


def _porcelain_paths():
    entries = git('status', '--porcelain', '-z', '--untracked-files=all').split(b'\0')
    paths = set()
    index = 0
    while index < len(entries):
        entry = entries[index].decode(errors='replace')
        if len(entry) > 3:
            paths.add(entry[3:])
            if 'R' in entry[:2] or 'C' in entry[:2]:
                index += 1
                if index < len(entries):
                    paths.add(entries[index].decode(errors='replace'))
        index += 1
    return paths


def changed_paths(base):
    return _changed_paths_result(base)[0]


def _changed_paths_result(base):
    porcelain = _porcelain_paths()
    if base and _is_commit(base):
        try:
            diff = git('diff', '--name-only', '--no-renames', '-z', base, 'HEAD').decode()
            return ({path for path in diff.split('\0') if path} | porcelain), base, False
        except subprocess.CalledProcessError:
            pass  # fall through to force-all below
    # Invalid base or git failure: revalidate everything, mirroring plan.py.
    return _all_head_files() | porcelain, None, True


def _all_head_files():
    snapshot = ci_plan.Snapshot()
    return set(snapshot.files)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', default='', help='Base commit for the diff (default: merge base with the newest candidate base ref)')
    parser.add_argument('--mode', choices=('all', 'static', 'tests'), default='all')
    parser.add_argument('--output', default='artifacts/ci/plan.json')
    args = parser.parse_args()

    base = pick_base(args.base)
    changed, diff_base, diff_force = _changed_paths_result(base)
    force = diff_force
    try:
        base_snapshot = ci_plan.Snapshot(diff_base) if diff_base and not force else None
    except Exception:
        base_snapshot, force = None, True
    result = ci_plan.plan(changed, ci_plan.Snapshot(), base_snapshot, force)

    output = Path(args.output)
    if not output.is_absolute():
        output = ROOT / output
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, indent=2) + '\n')

    # Docs-index coverage: CI runs this in the impact job; mirror it locally.
    docs_changed = any(path.startswith(('docs/', 'plans/')) for path in changed)
    if docs_changed:
        docs_check = subprocess.run(
            [sys.executable, str(ROOT / 'scripts/ci/check-docs-index.py')],
            cwd=ROOT,
        )
        if docs_check.returncode:
            print('Documentation index check failed.')
            return docs_check.returncode

    selected = [key for key in ci_plan.SCOPES if result[key]]
    print(f'base={base} changed={len(result["changed"])} scopes={",".join(selected) or "none"}')
    print(f'selected_tests={len(result["tests"])} compiler_tests={len(result["compiler_tests"])} static={result["static"]}')
    if not result['static'] and not result['tests'] and not selected:
        print('No affected checks. Nothing to run.')
        return 0
    completed = subprocess.run(
        [sys.executable, str(ROOT / 'scripts/ci/check.py'), str(output), '--mode', args.mode],
        cwd=ROOT,
    )
    return completed.returncode


if __name__ == '__main__':
    sys.exit(main())
