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


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT)


def git_text(*args):
    return git(*args).decode().strip()


def pick_base(explicit):
    if explicit:
        return explicit
    env = os.environ.get('CI_BASE_SHA', '')
    if env and set(env) != {'0'}:
        return env
    head = git_text('rev-parse', 'HEAD')
    for ref in ('origin/main', 'origin/staging', 'main'):
        try:
            merge_base = git_text('merge-base', ref, 'HEAD')
        except subprocess.CalledProcessError:
            continue
        # No commits ahead of the ref: the diff is the pending worktree.
        return merge_base if merge_base != head else head
    return git_text('rev-parse', 'HEAD~1')


def changed_paths(base):
    changed = set()
    if base:
        diff = git('diff', '--name-only', '--no-renames', '-z', base, 'HEAD').decode()
        changed.update(path for path in diff.split('\0') if path)
    entries = git('status', '--porcelain', '-z').split(b'\0')
    index = 0
    while index < len(entries):
        entry = entries[index].decode(errors='replace')
        if len(entry) > 3:
            changed.add(entry[3:])
            if 'R' in entry[:2] or 'C' in entry[:2]:
                index += 1
                if index < len(entries):
                    changed.add(entries[index].decode(errors='replace'))
        index += 1
    return changed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', default='', help='Base commit for the diff (default: merge base with origin/main)')
    parser.add_argument('--mode', choices=('all', 'static', 'tests'), default='all')
    parser.add_argument('--output', default='artifacts/ci/plan.json')
    args = parser.parse_args()

    base = pick_base(args.base)
    changed = changed_paths(base)
    try:
        base_snapshot = ci_plan.Snapshot(base)
        force = False
    except Exception:
        base_snapshot, force = None, True
    result = ci_plan.plan(changed, ci_plan.Snapshot(), base_snapshot, force)

    output = Path(args.output)
    if not output.is_absolute():
        output = ROOT / output
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, indent=2) + '\n')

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
