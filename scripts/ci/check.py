"""Run the plan's local checks with literal argv, never interpolated shell code."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
import shutil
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


def run(*cmd, env=None):
    print('+', ' '.join(cmd), flush=True)
    if os.name == 'nt' and cmd:
        search_path = (env or os.environ).get('PATH')
        resolved = shutil.which(cmd[0], path=search_path)
        if resolved:
            cmd = (resolved, *cmd[1:])
    subprocess.run(cmd, check=True, env=env)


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
        weight += 180_000
    if any(token in text or token in path for token in ('chromium', 'puppeteer', 'playwright', 'coding-python-runtime')):
        weight += 250_000
    if any(token in path for token in (
        'cp2-publication-integration',
        'cp5-product-diktat-pdf',
        'revision-v4-release',
        'product-v4-local-operator',
        'product-v4-execution',
        'product-v4-document-pairs-local',
        'admin-ops-ai-runtime',
        'admin-ops-ai-lifecycle-integration',
    )):
        weight += 160_000
    if 'sharp' in text:
        weight += 150_000
    if any(token in text for token in ('PGlite', 'helpers/postgres', 'createPostgresTestDb', 'pglite-template')):
        weight += 100_000
    if 'mock.module' in text:
        weight += 35_000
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


def write_combined_typecheck_config(compiler_tests):
    """Unify main and affected-test typechecking into one bun check invocation.

    TypeScript's `exclude` filters `include` globs only; explicit `files` entries
    are always included. Prefixing `tsconfig.json`'s include/exclude with `../../`
    keeps the exact main program while adding only the affected test files,
    eliminating duplicate parsing and checking of all ~3,000 app files.
    """
    base_include = [
        'next-env.d.ts',
        '**/*.ts',
        '**/*.tsx',
        '.next/types/**/*.ts',
        '.next/dev/types/**/*.ts',
        '**/*.mts',
    ]
    base_exclude = ['node_modules', 'workers', 'tests', 'scripts', 'artifacts', 'apps']
    tsconfig_path = Path('tsconfig.json')
    if tsconfig_path.is_file():
        try:
            parsed = json.loads(tsconfig_path.read_text())
            if isinstance(parsed.get('include'), list):
                base_include = parsed['include']
            if isinstance(parsed.get('exclude'), list):
                base_exclude = parsed['exclude']
        except ValueError:
            pass
    config = Path('.cache/typecheck/combined.json')
    config.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        'extends': '../../tsconfig.json',
        'files': [str(Path(p).resolve()) for p in compiler_tests],
        'include': [f'../../{entry}' for entry in base_include],
        'exclude': [f'../../{entry}' for entry in base_exclude],
    }
    config.write_text(json.dumps(payload, indent=2) + '\n')
    return config


if args.mode in ('all', 'static'):
    static_commands = []
    if plan['lint_all']:
        static_commands.append(('bun', 'run', 'lint'))
    elif plan['lint_files']:
        static_commands.append(('bun', 'run', 'lint', '--no-error-on-unmatched-pattern', '--', *plan['lint_files']))

    if plan['typecheck'] or plan['test_typecheck'] or (plan['structured_typecheck'] and not plan['typecheck']):
        run('bun', 'run', 'typegen')
    if plan['typecheck'] and plan['test_typecheck'] and plan['compiler_tests']:
        config = write_combined_typecheck_config(plan['compiler_tests'])
        static_commands.append(('bun', 'check', '-p', str(config)))
    else:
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
        python_sources = [str(source) for source in sorted(Path('workers/python-runtime').glob('*.mjs'))]
        if python_sources:
            static_commands.append((
                'node',
                '-e',
                'const {execFileSync}=require("node:child_process");'
                'for(const f of process.argv.slice(1))execFileSync(process.execPath,["--check",f],{stdio:"inherit"});',
                *python_sources,
            ))

    # Both oxlint and bun check saturate available cores internally; cap outer
    # static parallelism to avoid heavy thread thrashing on 4-core runners.
    run_parallel(static_commands, max_workers=min(3, default_workers()))

ISOLATED_TEST_MARKERS = (
    'mock.module',
    'PGlite',
    'helpers/postgres',
    'createPostgresTestDb',
    'pglite-template',
    'bun:sqlite',
    'chromium',
    'playwright',
    'puppeteer',
    'coding-python-runtime',
    'sharp',
)
ENV_OR_GLOBAL_MUTATION = re.compile(
    r'(?:process\.env(?:\.[A-Za-z0-9_$]+|\[[^\]\n]+\])\s*(?:\?\?=|\|\|=|&&=|=(?!=))'
    r'|(?:\(\s*process\.env\b[^)\n]*\))(?:\.[A-Za-z0-9_$]+|\[[^\]\n]+\])\s*(?:\?\?=|\|\|=|&&=|=(?!=))'
    r'|delete\s+(?:\(\s*)?process\.env\b'
    r'|Object\.(?:assign|defineProperty|defineProperties)\s*\(\s*(?:\(\s*)?process\.env\b'
    r'|Reflect\.(?:deleteProperty|set|defineProperty)\s*\(\s*(?:\(\s*)?process\.env\b'
    r'|globalThis(?:\.[A-Za-z0-9_$]+|\[[^\]\n]+\])\s*(?:\?\?=|\|\|=|&&=|=(?!=))'
    r'|(?:\(\s*globalThis\b[^)\n]*\))(?:\.[A-Za-z0-9_$]+|\[[^\]\n]+\])\s*(?:\?\?=|\|\|=|&&=|=(?!=))'
    r'|delete\s+(?:\(\s*)?globalThis\b'
    r'|Object\.(?:assign|defineProperty|defineProperties)\s*\(\s*(?:\(\s*)?globalThis\b'
    r'|Reflect\.(?:deleteProperty|set|defineProperty)\s*\(\s*(?:\(\s*)?globalThis\b)'
)
TEST_BATCH_SIZE = 25


def needs_isolated_process(path):
    file = Path(path)
    if not file.is_file():
        return True
    text = file.read_text(errors='replace')
    return any(marker in text for marker in ISOLATED_TEST_MARKERS) or bool(ENV_OR_GLOBAL_MUTATION.search(text))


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

    other_commands = []
    if other_tests:
        isolated = []
        batchable = []
        for test in other_tests:
            (isolated if needs_isolated_process(test) else batchable).append(test)
        # Preserve heaviest-first ordering from select_shard so long isolated tests start immediately.
        other_commands = [('bun', 'test', '--timeout', '60000', test) for test in isolated]
        for start in range(0, len(batchable), TEST_BATCH_SIZE):
            other_commands.append(('bun', 'test', '--timeout', '60000', *batchable[start:start + TEST_BATCH_SIZE]))

    workers = default_workers()
    if contract_tests and other_tests:
        # One unified pool inside test-contracts.ts across every test in the
        # shard, so heavy non-contract tests start alongside heavy contract
        # tests with no over-subscription and no sequential tail.
        run('bun', 'scripts/test-contracts.ts', *contract_tests, '--other', *other_tests)
    elif contract_tests:
        run('bun', 'scripts/test-contracts.ts', *contract_tests)
    elif other_commands:
        run_parallel(other_commands, max_workers=workers)
