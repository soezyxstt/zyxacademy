"""Dependency-aware CI planning. Standard library only; no package installation.

Compare the union of base/head graphs, so removed imports and renamed files still
invalidate their former consumers. Unknown history selects all work, never none.
Literal imports and repository file references are deliberately over-approximated;
explicit runtime directories cover file-system discovery and nonliteral imports.
"""
import argparse
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
CODE = {'.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.cts', '.cjs'}
SCOPES = ('web', 'worker', 'cloud_run', 'v4', 'authoring', 'schedule', 'plugin', 'marketing', 'typecheck', 'test_typecheck', 'structured_typecheck', 'i18n', 'ci')
LOCKS = {'package.json', 'bun.lock', '.npmrc'}
SCHEDULE_TESTS = {
    'tests/contracts/tutorial-week-policy.test.ts',
    'tests/contracts/group-name-policy.test.ts',
    'tests/contracts/schedule-calendar-regressions.test.ts',
    'tests/contracts/tutor-schedule-read-model.test.ts',
    'tests/contracts/tutor-schedule-actions.test.ts',
    'tests/integration/tutorial-booking-lifecycle.ts',
}
AUTHORING_TESTS = {
    'tests/contracts/authoring-skills.test.ts',
    'tests/contracts/authoring-mcp.test.ts',
    'tests/contracts/authoring-mcp-playbook.test.ts',
    'tests/contracts/question-authoring.test.ts',
    'tests/integration/authoring-oauth-consent.ts',
}
# React Native development is paused; dispatch-only native workflows run
# these suites by explicit path or glob, so keep them out of the default gate.
EXPO_TEST = re.compile(r'tests/unit/expo-.*\.test\.[cm]?[jt]sx?')
# Imports, exports, require(), and file-reading contracts all contain literals.
# Only existing repository paths are followed. Comments may add work, not hide it.
IMPORT = re.compile(r'''\bfrom\s*["']([^"']+)["']|\bimport\s*["']([^"']+)["']|\b(?:import|require)\s*\(\s*["']([^"']+)["']''')
LITERAL = re.compile(r'''["'`]([^"'`\n]+)["'`]''')


def git(*args, root=ROOT):
    return subprocess.check_output(['git', *args], cwd=root)


class Snapshot:
    def __init__(self, revision=None, root=ROOT):
        self.root, self.revision = Path(root), revision
        self._text, self._edges, self._leaves, self._closures, self._under_cache, self._candidate_tests, self._scope_paths, self._cat_file = {}, {}, {}, {}, {}, None, None, None
        if revision:
            data = git('ls-tree', '-r', '-z', '--name-only', revision, root=self.root)
        else:
            data = git('ls-files', '-z', '--cached', '--others', '--exclude-standard', root=self.root)
        self.files = set(data.decode().split('\0')) - {''}
        if not revision:
            self.files = {f for f in self.files if (self.root / f).is_file()}

    def _read_git(self, path):
        if self._cat_file is None or self._cat_file.poll() is not None:
            self._cat_file = subprocess.Popen(
                ['git', 'cat-file', '--batch'],
                cwd=self.root,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
            )
        self._cat_file.stdin.write(f'{self.revision}:{path}\n'.encode())
        self._cat_file.stdin.flush()
        header = self._cat_file.stdout.readline().decode(errors='replace').strip()
        parts = header.split()
        if len(parts) < 3 or parts[1] == 'missing':
            return ''
        size = int(parts[2])
        payload = self._cat_file.stdout.read(size)
        self._cat_file.stdout.read(1)  # trailing LF
        return payload.decode(errors='replace')

    def __del__(self):
        proc = getattr(self, '_cat_file', None)
        if proc is not None:
            try:
                if proc.stdin and not proc.stdin.closed:
                    proc.stdin.close()
                if proc.stdout and not proc.stdout.closed:
                    proc.stdout.close()
                if proc.poll() is None:
                    proc.wait(timeout=2)
            except Exception:
                proc.kill()

    def read(self, path):
        if path in self._text:
            return self._text[path]
        if path not in self.files:
            return ''
        if self.revision:
            text = self._read_git(path)
        else:
            text = (self.root / path).read_text(errors='replace')
        self._text[path] = text
        return text

    def resolve(self, specifier, source):
        if specifier.startswith('@/'):
            target = specifier[2:]
        elif specifier.startswith('.'):
            target = os.path.normpath(str(PurePosixPath(source).parent / specifier)).replace('\\', '/')
        elif specifier.split('/')[0] in {'app', 'lib', 'db', 'components', 'scripts', 'tests', 'messages', 'public', 'workers', 'prompts'}:
            target = specifier
        else:
            return None
        candidates = [target] + [target + s for s in ('.ts', '.tsx', '.js', '.jsx', '.mjs', '.json')]
        candidates += [target + '/index' + s for s in ('.ts', '.tsx', '.js')]
        # TS permits JavaScript extension specifiers resolved to TypeScript sources.
        if target.endswith('.js'):
            candidates += [target[:-3] + '.ts', target[:-3] + '.tsx']
        return next((p for p in candidates if p in self.files), None)

    def edges(self, source):
        if source in self._edges:
            return self._edges[source]
        if source.startswith('public/') or PurePosixPath(source).suffix not in CODE:
            return frozenset()
        text = self.read(source)
        references = [next(value for value in match if value) for match in IMPORT.findall(text)]
        edges = frozenset(resolved for literal in references
                          if (resolved := self.resolve(literal, source))
                          and not (source == 'lib/i18n/catalogs.ts' and resolved.startswith('messages/')))
        self._edges[source] = edges
        return edges

    def test_leaves(self, source):
        if source in self._leaves:
            return self._leaves[source]
        if not source.startswith('tests/'):
            return frozenset()
        direct = self.edges(source)
        leaves = frozenset(
            resolved for literal in LITERAL.findall(self.read(source))
            if (resolved := self.resolve(literal, source)) and resolved not in direct
        )
        self._leaves[source] = leaves
        return leaves

    def closure(self, roots):
        key = frozenset(roots)
        cached = self._closures.get(key)
        if cached is not None:
            return cached
        seen, leaves, pending = set(), set(), list(key)
        while pending:
            source = pending.pop()
            if source in seen:
                continue
            seen.add(source)
            pending.extend(self.edges(source) - seen)
            # Source-inspection contracts read bytes, not the referenced file's
            # imports. Keep those references as leaves to avoid unrelated suites.
            if source.startswith('tests/'):
                leaves.update(self.test_leaves(source))
        result = frozenset(seen | leaves)
        self._closures[key] = result
        return result

    def under(self, *prefixes):
        cached = self._under_cache.get(prefixes)
        if cached is None:
            cached = frozenset(f for f in self.files if f.startswith(prefixes))
            self._under_cache[prefixes] = cached
        return cached

    def candidate_tests(self):
        if self._candidate_tests is None:
            tests = []
            for test in sorted(self.under('tests/', 'lib/')):
                if not re.search(r'\.test\.[cm]?[jt]sx?$', test) or test in SCHEDULE_TESTS | AUTHORING_TESTS or EXPO_TEST.fullmatch(test):
                    continue
                if '@playwright/test' in self.read(test):
                    continue
                tests.append(test)
            self._candidate_tests = tuple(tests)
        return self._candidate_tests

    def runtime(self):
        text = self.read('lib/compute/product-v4-runtime-binding.ts')
        match = re.search(r'export const PRODUCT_V4_RUNTIME_FILES = \[(.*?)\] as const;', text, re.S)
        if not match:
            raise ValueError('V4 runtime manifest is missing or unreadable')
        return set(LITERAL.findall(match[1]))


def scope_paths(snapshot):
    cached = getattr(snapshot, '_scope_paths', None)
    if cached is not None:
        return cached
    runtime = snapshot.runtime()
    worker = snapshot.closure({'workers/neon-background/main.ts'})
    worker |= snapshot.under('workers/neon-background/', 'jobs/', 'scripts/neon/')
    worker |= {'scripts/audit-worker-dependencies.ts',
               '.github/scripts/prepare_worker_runtime.py', '.github/scripts/cloud_run_runtime.py'} | LOCKS
    # Keep lib/ conservative: server actions may discover modules dynamically.
    # Other workers are excluded unless explicitly fingerprinted or imported.
    web = snapshot.under('app/', 'components/', 'lib/', 'hooks/', 'i18n/', 'messages/', 'public/', 'styles/', 'types/', 'docs/')
    web |= snapshot.closure(web | {'scripts/prebuild.ts', 'scripts/build-authoring-skills.ts', 'scripts/authoring/prepare-web-verification.ts'})
    web |= runtime | snapshot.under('lib/authoring/playbooks/')
    web |= {f for f in snapshot.files if '/' not in f and PurePosixPath(f).suffix in CODE}
    web |= LOCKS | {'tsconfig.json', 'authoring-skills.lock.json', 'vercel.json', 'AGENTS.md'}
    web |= {'.github/scripts/sync_vercel_staging.py', '.github/scripts/prepare_worker_runtime.py', '.github/scripts/cloud_run_runtime.py'}
    authoring_roots = snapshot.under('lib/authoring/', 'app/api/mcp/authoring/') | AUTHORING_TESTS | {'scripts/build-authoring-skills.ts'}
    schedule_roots = snapshot.under('lib/schedule/', 'components/schedule/',
        'app/(admin)/admin/(academic)/schedules/', 'app/(student)/dashboard/groups/',
        'app/(student)/dashboard/schedule/', 'app/(tutor)/tutor/schedule/') | SCHEDULE_TESTS
    schedule_roots |= {'components/admin/academic-schedules-dashboard.tsx', 'components/dashboard/student-group-rename-panel.tsx', 'components/tutor/tutor-schedule-view.tsx', 'lib/groups/group-name-policy.ts'}
    marketing = snapshot.under('apps/marketing/') | LOCKS
    paths = {
        'web': web,
        'worker': worker,
        'marketing': marketing,
        # Fingerprint/playbook bytes are deployment inputs, not worker imports.
        'v4': runtime | snapshot.under('lib/authoring/playbooks/') | LOCKS,
        'authoring': snapshot.closure(authoring_roots) | LOCKS | {'authoring-skills.lock.json'},
        'schedule': snapshot.closure(schedule_roots) | LOCKS | snapshot.under('drizzle/', 'drizzle-postgres/'),
    }
    snapshot._scope_paths = paths
    return paths


def plan(changed, head, base=None, force=False):
    changed = set(changed)
    maps = [scope_paths(head)]
    if base:
        try:
            maps.append(scope_paths(base))
        except ValueError:
            # Older history may predate the V4 manifest. Revalidate all surfaces.
            force = True
    reasons = {key: sorted(changed & set().union(*(m[key] for m in maps))) for key in maps[0]}
    result = {key: bool(reasons.get(key)) for key in SCOPES}
    for path in changed:
        suffix = PurePosixPath(path).suffix
        if path.startswith(('app/', 'components/', 'lib/', 'hooks/', 'i18n/', 'messages/', 'public/', 'styles/', 'types/', 'docs/')):
            result['web'] = True
        if path.startswith(('workers/neon-background/', 'jobs/', 'scripts/neon/')):
            result['worker'] = True
        if (path.startswith('apps/marketing/')
                or path in {'Dockerfile.cloud-run-marketing', 'Dockerfile.cloud-run-marketing.dockerignore',
                            'workers/staging-web-edge/wrangler.marketing-staging.jsonc',
                            'workers/staging-web-edge/wrangler.marketing-production.jsonc'}):
            result['marketing'] = True
        if (path in {'Dockerfile.cloud-run', 'Dockerfile.cloud-run-marketing', 'Dockerfile.cloud-run-marketing.dockerignore',
                     '.dockerignore', 'next.config.ts', 'proxy.ts',
                     'lib/storage/public-media.ts', 'lib/storage/public-media.json',
                     '.github/scripts/smoke-cloud-run.sh', '.github/scripts/deploy_cloud_run_staging.py',
                     '.github/scripts/import_cloud_run_staging_secrets.py', '.github/scripts/cloud_run_runtime.py'}
                or path.startswith(('deploy/cloud-run/', 'workers/staging-web-edge/', 'scripts/cloud-run/'))):
            result['cloud_run'] = True
        if path == 'tsconfig.structured-articles.json':
            result['structured_typecheck'] = True
        if path.startswith('lib/authoring/'):
            result['authoring'] = True
        if path.startswith(('lib/schedule/', 'components/schedule/')):
            result['schedule'] = True
        if path.startswith(('scripts/ci/', '.github/actions/', '.github/scripts/', '.github/workflows/')):
            result['ci'] = True
        if path.startswith('plugins/zyx-authoring-mcp/'):
            result['plugin'] = True
        if (path.startswith(('messages/', 'i18n/', 'scripts/check-i18n-', 'tests/i18n/'))
                or path in {'plans/bilingual-copy-baseline.json', 'apps/desktop/dist/index.html', 'apps/mobile/www/index.html'}
                or (suffix in CODE and path.startswith(
                    ('app/', 'apps/', 'components/', 'features/', 'hooks/', 'jobs/', 'lib/', 'packages/', 'workers/')))):
            result['i18n'] = True
        if (suffix in CODE and not path.startswith(('tests/', 'scripts/', 'workers/', 'plugins/', 'android/'))) or path in LOCKS | {'tsconfig.json', 'next.config.ts'}:
            result['typecheck'] = True
        if path.startswith('tests/') and suffix in CODE or path == 'tsconfig.test.json':
            result['test_typecheck'] = True
    # Changing a reusable workflow explicitly revalidates its own surface.
    workflows = {'deploy-web.yml': 'web', 'deploy-cloud-run-staging.yml': 'cloud_run',
                 'deploy-cloud-run-production.yml': 'cloud_run', 'deploy.yml': 'worker',
                 'deploy-neon-worker.yml': 'worker', 'authoring-skills.yml': 'authoring',
                 'schedule-regressions.yml': 'schedule', 'sync-plugin.yml': 'plugin'}
    for file, scope in workflows.items():
        if '.github/workflows/' + file in changed:
            result[scope] = True
    broad = bool(changed & {'scripts/test-contracts.ts', 'tests/helpers/postgres-preload.ts', 'tests/helpers/server-only-preload.ts'}) or force or bool(changed & LOCKS) or any(p.startswith(('scripts/ci/', '.github/actions/')) for p in changed) or '.github/workflows/ci.yml' in changed
    if broad:
        result.update(dict.fromkeys(SCOPES, True))
    selected = []
    v4_tests = {'tests/contracts/product-v4-runtime-binding.test.ts', 'tests/contracts/product-v4-verification.test.ts'}
    postgres_migration_changed = any(p.startswith('drizzle-postgres/') for p in changed)
    # Select all Bun tests whose literal dependency closure is affected. Removed
    # files are considered through the base closure; only surviving tests run.
    # Lib-colocated tests are enumerated like tests/ so their closure selects
    # them when a lib dependency changes; check.py runs them outside the
    # contracts shard (bun test sets NODE_ENV=test, so no credential loads).
    # Expo suites are demoted from the default gate (dispatch workflows only).
    for test in head.candidate_tests():
        if (broad
                or (result['v4'] and test in v4_tests)
                or (postgres_migration_changed and test == 'tests/contracts/offline-server-sync.test.ts')
                or bool(changed & head.closure({test}))
                or (base is not None and bool(changed & base.closure({test})))):
            selected.append(test)
    if broad or 'tsconfig.json' in changed:
        result['structured_typecheck'] = True
    else:
        structured_inputs = set()
        for snapshot in (head, base):
            if snapshot and 'tsconfig.structured-articles.json' in snapshot.files:
                config = json.loads(snapshot.read('tsconfig.structured-articles.json'))
                structured_inputs |= snapshot.closure(config['include'])
        result['structured_typecheck'] |= bool(changed & structured_inputs)
    result['tests'] = selected
    result['worker_projects'] = []
    for config in sorted(f for f in head.files if re.fullmatch(r'workers/[^/]+/tsconfig.json', f)):
        if broad or 'tsconfig.json' in changed:
            result['worker_projects'].append(config)
            continue
        directory = config.rsplit('/', 1)[0] + '/'
        if changed & head.closure(head.under(directory)) or (base is not None and (changed & base.closure(base.under(directory)))):
            result['worker_projects'].append(config)
    result['python_worker'] = broad or any(p.startswith('workers/python-runtime/') for p in changed)
    # Re-run the test compiler when application edits affect test dependencies too.
    result['test_typecheck'] |= bool(selected) or result['schedule'] or result['authoring']
    compiler_tests = set(selected) | {p for p in changed & head.files if p.startswith('tests/') and PurePosixPath(p).suffix in CODE}
    if result['schedule']:
        compiler_tests |= SCHEDULE_TESTS
    if result['authoring']:
        compiler_tests |= AUTHORING_TESTS
    if broad or 'tsconfig.test.json' in changed:
        compiler_tests = {p for p in head.under('tests/') if PurePosixPath(p).suffix in CODE}
        compiler_tests |= {p for p in head.under('lib/') if re.search(r'\.test\.[cm]?[jt]sx?$', p)}
    result['compiler_tests'] = sorted(compiler_tests & head.files)
    result['lint_all'] = broad or '.oxlintrc.json' in changed
    result['lint_files'] = sorted(p for p in changed & head.files if PurePosixPath(p).suffix in CODE
                                  and not p.startswith(('workers/', 'plugins/', 'android/')))
    worker_tests = []
    for config in result['worker_projects']:
        directory = config.rsplit('/', 1)[0] + '/'
        worker_tests.extend(sorted(f for f in head.under(directory) if f.endswith('.test.ts')))
    total_tests = len(result['tests']) + len(worker_tests)
    if total_tests == 0:
        shard_count = 0
    elif total_tests <= 35:
        shard_count = 1
    elif total_tests <= 100:
        shard_count = 2
    elif total_tests <= 220:
        shard_count = 4
    elif total_tests <= 450:
        shard_count = 8
    else:
        shard_count = 12
    result['static'] = (
        result['typecheck']
        or result['test_typecheck']
        or result['structured_typecheck']
        or result['i18n']
        or result['lint_all']
        or bool(result['lint_files'])
        or bool(result['worker_projects'])
        or result['python_worker']
    )
    result['has_tests'] = total_tests > 0
    # Keep matrix JSON non-empty when has_tests is false so GitHub skips cleanly.
    result['test_shards'] = list(range(shard_count)) if shard_count else [0]
    result['quality'] = result['static'] or result['has_tests']
    result['reasons'] = reasons
    result['changed'] = sorted(changed)
    result['fallback'] = force
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--base', default=os.environ.get('CI_BASE_SHA', ''))
    parser.add_argument('--head', default=os.environ.get('CI_HEAD_SHA', 'HEAD'))
    parser.add_argument('--output', default='artifacts/ci/plan.json')
    args = parser.parse_args()
    head = Snapshot()
    base, force = None, False
    try:
        if not args.base or set(args.base) == {'0'}:
            raise ValueError('No usable base commit')
        try:
            git('cat-file', '-e', args.base + '^{commit}')
        except subprocess.CalledProcessError:
            # A multi-commit push can exceed checkout's shallow history. Fetch
            # only the exact base object, rather than the repository's history.
            if not re.fullmatch(r'[0-9a-fA-F]{40,64}', args.base):
                raise ValueError('Invalid base SHA')
            git('fetch', '--no-tags', '--depth=1', 'origin', args.base)
        base = Snapshot(args.base)
        changed = git('diff', '--name-only', '--no-renames', '-z', args.base, args.head).decode().split('\0')
    except (ValueError, subprocess.CalledProcessError):
        changed, force = sorted(head.files), True
    result = plan(set(changed) - {''}, head, base, force)
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, indent=2) + '\n')
    if os.environ.get('GITHUB_OUTPUT'):
        with open(os.environ['GITHUB_OUTPUT'], 'a') as stream:
            for key in SCOPES:
                stream.write(f'{key}={str(result[key]).lower()}\n')
            stream.write(f'quality={str(result["quality"]).lower()}\n')
            stream.write(f'static={str(result["static"]).lower()}\n')
            stream.write(f'has_tests={str(result["has_tests"]).lower()}\n')
            stream.write(f'test_shards={json.dumps(result["test_shards"])}\n')
    print(json.dumps({key: result[key] for key in SCOPES} | {
        'static': result['static'],
        'has_tests': result['has_tests'],
        'test_shards': len(result['test_shards']) if result['has_tests'] else 0,
        'selected_tests': len(result['tests']),
        'fallback': result['fallback'],
    }))


if __name__ == '__main__':
    main()
