"""Run the plan's local checks with literal argv, never interpolated shell code."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import subprocess

parser = argparse.ArgumentParser()
parser.add_argument('plan', nargs='?', default='artifacts/ci/plan.json')
parser.add_argument('--mode', choices=('all', 'static', 'tests'), default='all')
parser.add_argument('--shard', type=int, default=0)
parser.add_argument('--shards', type=int, default=1)
args = parser.parse_args()

if args.shards < 1 or not (0 <= args.shard < args.shards):
    raise SystemExit(f'Invalid shard {args.shard} for {args.shards} shards')

plan = json.loads(Path(args.plan).read_text())


def run(*cmd):
    print('+', ' '.join(cmd), flush=True)
    subprocess.run(cmd, check=True)


def default_workers():
    override = os.environ.get('CI_CHECK_WORKERS', '').strip()
    if override:
        try:
            return max(1, min(16, int(override)))
        except ValueError:
            pass  # invalid values fall back to the affinity-based default
    try:
        cores = len(os.sched_getaffinity(0))
    except (AttributeError, OSError):
        cores = os.cpu_count() or 4
    return max(1, min(8, cores))


def run_parallel(commands, max_workers=4):
    if not commands:
        return
    if len(commands) == 1:
        run(*commands[0])
        return
    with ThreadPoolExecutor(max_workers=min(max_workers, len(commands))) as pool:
        futures = [pool.submit(run, *cmd) for cmd in commands]
        for future in futures:
            future.result()


def test_weight(path):
    file = Path(path)
    if not file.is_file():
        return 0
    weight = file.stat().st_size
    text = file.read_text(errors='replace')
    if 'generate_series' in text:
        weight += 250_000
    if any(token in text or token in path for token in ('chromium', 'puppeteer', 'playwright', 'coding-python-runtime')):
        weight += 200_000
    if 'sharp' in text:
        weight += 120_000
    if any(token in text for token in ('PGlite', 'helpers/postgres', 'createPostgresTestDb')):
        weight += 80_000
    return weight


def select_shard(items, shard, shards, loads):
    weighted = sorted(((test_weight(item), item) for item in items), key=lambda pair: (-pair[0], pair[1]))
    if shards == 1:
        return [item for _, item in weighted]
    buckets = [[] for _ in range(shards)]
    for weight, item in weighted:
        target = min(range(shards), key=lambda idx: (loads[idx], idx))
        loads[target] += weight
        buckets[target].append(item)
    return buckets[shard]


if args.mode in ('all', 'static'):
    static_commands = []
    if plan['lint_all']:
        static_commands.append(('bun', 'run', 'lint'))
    elif plan['lint_files']:
        static_commands.append(('bun', 'run', 'lint', '--no-error-on-unmatched-pattern', '--', *plan['lint_files']))

    if plan['typecheck'] or plan['test_typecheck'] or (plan['structured_typecheck'] and not plan['typecheck']):
        run('bun', 'run', 'typegen')
    if plan['typecheck']:
        static_commands.append(('bun', 'run', 'typecheck'))
    if plan['test_typecheck']:
        # Typecheck the affected tests and their full import closure. Do not load
        # unrelated Playwright specs and fixtures for an ordinary frontend edit.
        config = Path('.cache/typecheck/tests-selected.json')
        config.parent.mkdir(parents=True, exist_ok=True)
        config.write_text(json.dumps({
            'extends': '../../tsconfig.test.json',
            'include': [str(Path(p).resolve()) for p in plan['compiler_tests']] + [
                str(Path('next-env.d.ts').resolve())],
        }, indent=2) + '\n')
        static_commands.append(('bun', 'check', '-p', str(config)))
    if plan['structured_typecheck'] and not plan['typecheck']:
        static_commands.append(('bun', 'run', 'typecheck:structured-articles'))
    if plan['i18n']:
        changed = plan.get('changed') or []
        catalog_inputs = any(
            path.startswith(('messages/', 'i18n/', 'lib/i18n/', 'scripts/check-i18n-'))
            or path in ('plans/bilingual-copy-baseline.json',
                        'apps/desktop/dist/index.html', 'apps/mobile/www/index.html')
            for path in changed
        )
        scoped = [path for path in changed
                  if Path(path).is_file()
                  and Path(path).suffix in ('.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.cts', '.cjs')]
        code_suffixes = ('.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.cts', '.cjs')
        # Scoped mode is safe only when every i18n-triggering changed path is
        # covered: catalogs and scanner inputs force full, shell HTML files
        # force full, a deleted code file is a trigger that cannot be scoped.
        # Untriggered non-code paths (e.g. docs/) are not scanned at all.
        triggering = [path for path in changed
                      if path.startswith(('messages/', 'i18n/', 'lib/i18n/', 'scripts/check-i18n-'))
                      or path in ('plans/bilingual-copy-baseline.json',
                                  'apps/desktop/dist/index.html', 'apps/mobile/www/index.html')
                      or Path(path).suffix in code_suffixes]
        triggering_covered = not triggering or all(path in scoped for path in triggering)
        if changed and not catalog_inputs and scoped and triggering_covered:
            # Catalogs are unchanged, so only changed sources can add new
            # failures. The script still validates catalogs in full, scans
            # changed sources under app/components/lib for translation
            # calls, and scans changed sources under the copy roots
            # (app, apps, components, features, hooks, jobs, lib,
            # packages, workers) for literal copy.
            static_commands.append(('bun', 'scripts/check-i18n-catalogs.ts', *scoped))
        else:
            static_commands.append(('bun', 'run', 'i18n:check'))

    for config in plan['worker_projects']:
        static_commands.append(('bun', 'check', '-p', config))

    if plan['python_worker']:
        for source in sorted(Path('workers/python-runtime').glob('*.mjs')):
            static_commands.append(('node', '--check', str(source)))

    run_parallel(static_commands, max_workers=default_workers())

ISOLATED_TEST_MARKERS = (
    'mock.module',
    'PGlite',
    'helpers/postgres',
    'createPostgresTestDb',
    'process.env',
    'globalThis.',
    'bun:sqlite',
    'chromium',
    'playwright',
    'puppeteer',
    'coding-python-runtime',
    'sharp',
)
TEST_BATCH_SIZE = 20


def needs_isolated_process(path):
    file = Path(path)
    if not file.is_file():
        return True
    text = file.read_text(errors='replace')
    return any(marker in text for marker in ISOLATED_TEST_MARKERS)


if args.mode in ('all', 'tests'):
    loads = [0] * args.shards
    contract_tests = select_shard(
        [test for test in plan['tests'] if test.startswith('tests/contracts/')],
        args.shard,
        args.shards,
        loads,
    )
    raw_other_tests = [test for test in plan['tests'] if not test.startswith('tests/contracts/')]
    for config in plan['worker_projects']:
        raw_other_tests.extend(str(test) for test in sorted(Path(config).parent.rglob('*.test.ts')))
    other_tests = select_shard(raw_other_tests, args.shard, args.shards, loads)

    if contract_tests:
        # Stateless contract tests are batched inside test-contracts.ts; stateful ones stay isolated.
        run('bun', 'scripts/test-contracts.ts', *contract_tests)

    if other_tests:
        isolated = []
        batchable = []
        for test in other_tests:
            (isolated if needs_isolated_process(test) else batchable).append(test)
        commands = [('bun', 'test', '--timeout', '60000', test) for test in isolated]
        for start in range(0, len(batchable), TEST_BATCH_SIZE):
            commands.append(('bun', 'test', '--timeout', '60000', *batchable[start:start + TEST_BATCH_SIZE]))
        run_parallel(commands, max_workers=default_workers())
