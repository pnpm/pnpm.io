import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs, { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { previewDocs, syncDocs } from './sync-docs.mjs'
import { docsSourcePaths } from './docs-sources.mjs'
import { copyDocsForTranslations, copyInstallGuideMessages } from './copy-docs.mjs'

function fixture (t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'pnpm-docs-sync-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const source = path.join(root, 'source')
  const site = path.join(root, 'site')
  mkdirSync(site)
  writeFileSync(path.join(site, 'versions.json'), '["12.x","13.x","11.x","10.x"]')
  for (const [line, docsPath] of Object.entries(docsSourcePaths)) {
    const dir = path.join(source, docsPath)
    // 12.x and 13.x share a source directory, on different release branches.
    if (existsSync(dir)) continue
    mkdirSync(path.join(dir, 'static/img'), { recursive: true })
    writeFileSync(path.join(dir, 'index.md'), `# ${line}\n![image](/img/test.svg)\n`)
    writeFileSync(path.join(dir, 'static/img/test.svg'), '<svg/>')
    writeFileSync(path.join(dir, 'sidebars.json'), '{"docs":["index"]}')
  }
  const git = (...args) => execFileSync('git', args, { cwd: source, encoding: 'utf8' }).trim()
  git('init', '--quiet')
  git('config', 'commit.gpgsign', 'false')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  git('add', '.')
  git('commit', '--quiet', '-m', 'docs: initial sources')
  const releaseCommit = git('rev-parse', 'HEAD')
  return { source, site, line: '12.x', version: '12.8.2', releaseCommit, docsCommit: releaseCommit, git }
}

test('syncs only the released version, deletes removed pages, and scopes assets', t => {
  const f = fixture(t)
  mkdirSync(path.join(f.site, 'docs'))
  writeFileSync(path.join(f.site, 'docs/removed.md'), 'old')
  mkdirSync(path.join(f.site, 'blog'))
  writeFileSync(path.join(f.site, 'blog/post.md'), 'blog')
  syncDocs(f)
  assert.equal(existsSync(path.join(f.site, 'docs/removed.md')), false)
  assert.match(readFileSync(path.join(f.site, 'docs/index.md'), 'utf8'), /\/docs-assets\/12.x\/img\/test.svg/)
  assert.equal(readFileSync(path.join(f.site, 'static/docs-assets/12.x/img/test.svg'), 'utf8'), '<svg/>')
  assert.equal(readFileSync(path.join(f.site, 'blog/post.md'), 'utf8'), 'blog')
  assert.equal(existsSync(path.join(f.site, 'pnpr-docs')), false)
  assert.equal(syncDocs(f), false)
})

test('older releases cannot replace newer documentation', t => {
  const f = fixture(t)
  syncDocs(f)
  assert.equal(syncDocs({ ...f, version: '12.8.1' }), false)
  assert.equal(JSON.parse(readFileSync(path.join(f.site, 'docs-sync.json')))[f.line].version, '12.8.2')
})

test('corrections survive rerunning the original release', t => {
  const f = fixture(t)
  syncDocs(f)
  writeFileSync(path.join(f.source, 'pnpm/docs/index.md'), 'corrected')
  f.git('commit', '--quiet', '-am', 'docs: correction')
  const correction = f.git('rev-parse', 'HEAD')
  assert.equal(syncDocs({ ...f, docsCommit: correction }), true)
  assert.equal(syncDocs(f), false)
  assert.equal(readFileSync(path.join(f.site, 'docs/index.md'), 'utf8'), 'corrected')
})

test('preview imports product docs without changing older versions, blog or release state', t => {
  const f = fixture(t)
  for (const dir of ['versioned_docs/version-10.x', 'versioned_docs_archived/version-9.x', 'blog']) {
    mkdirSync(path.join(f.site, dir), { recursive: true })
    writeFileSync(path.join(f.site, dir, 'index.md'), dir)
  }
  for (const line of Object.keys(docsSourcePaths)) syncDocs({ ...f, line, preview: true })
  assert.equal(existsSync(path.join(f.site, 'versioned_docs/version-11.x/index.md')), true)
  for (const dir of ['versioned_docs/version-10.x', 'versioned_docs_archived/version-9.x', 'blog']) {
    assert.equal(readFileSync(path.join(f.site, dir, 'index.md'), 'utf8'), dir)
  }
  assert.equal(existsSync(path.join(f.site, 'docs-sync.json')), false)
  assert.equal(existsSync(path.join(f.site, 'pnpr-docs/index.md')), true)
  assert.equal(existsSync(path.join(f.site, 'docs/sidebars.json')), false)
  assert.equal(existsSync(path.join(f.site, 'docs/static')), false)
})

test('rejects mismatched versions, prereleases of stable lines, unknown lines and symlinks before copying', t => {
  const f = fixture(t)
  for (const change of [
    { line: '../blog' }, { line: '10.x' }, { line: '9.x' }, { line: '14.x', version: '14.0.0' },
    { version: '11.0.0' }, { version: '13.0.0-alpha.1' }, { docsCommit: 'main' },
    { line: '11.x', version: '11.30.0-alpha.1' }, { version: '12.9.0-beta.1' },
    { line: '13.x', version: '13.1.0-rc.0' },
  ]) {
    assert.throws(() => syncDocs({ ...f, ...change }))
  }
  symlinkSync(path.join(f.site, 'versions.json'), path.join(f.source, 'pnpm/docs/leak.md'))
  assert.throws(() => syncDocs(f), /regular files/)
  assert.equal(existsSync(path.join(f.site, 'docs')), false)
})


test('asset rewriting preserves external URLs and filenames with a shared prefix', t => {
  const f = fixture(t)
  writeFileSync(path.join(f.source, 'pnpm/docs/index.md'), [
    '![local](/img/test.svg?size=small)',
    '![remote](https://example.com/img/test.svg)',
    '![other](/img/test.svg.png)',
    '<img src="/img/test.svg" />',
  ].join('\n'))
  f.git('commit', '--quiet', '-am', 'docs: asset references')
  syncDocs({ ...f, docsCommit: f.git('rev-parse', 'HEAD') })
  const rendered = readFileSync(path.join(f.site, 'docs/index.md'), 'utf8')
  assert.match(rendered, /\/docs-assets\/12.x\/img\/test.svg\?size=small/)
  assert.ok(rendered.includes('https://example.com/img/test.svg'))
  assert.ok(rendered.includes('(/img/test.svg.png)'))
  assert.ok(rendered.includes('src="/docs-assets/12.x/img/test.svg"'))
})


test('v11 releases update the versioned copy without changing v12', t => {
  const f = fixture(t)
  syncDocs(f)
  const current = readFileSync(path.join(f.site, 'docs/index.md'), 'utf8')
  syncDocs({ ...f, line: '11.x', version: '11.28.3' })
  assert.match(readFileSync(path.join(f.site, 'versioned_docs/version-11.x/index.md'), 'utf8'), /# 11.x/)
  assert.equal(readFileSync(path.join(f.site, 'docs/index.md'), 'utf8'), current)
})


test('v13 releases update the versioned 13.x copy while 12.x stays the latest', t => {
  const f = fixture(t)
  syncDocs(f)
  const latest = readFileSync(path.join(f.site, 'docs/index.md'), 'utf8')
  const alpha = { ...f, line: '13.x', version: '13.0.0-alpha.1' }
  assert.equal(syncDocs(alpha), true)
  assert.equal(JSON.parse(readFileSync(path.join(f.site, 'docs-sync.json')))['13.x'].version, alpha.version)
  assert.equal(existsSync(path.join(f.site, 'versioned_sidebars/version-13.x-sidebars.json')), true)
  assert.match(readFileSync(path.join(f.site, 'versioned_docs/version-13.x/index.md'), 'utf8'), /\/docs-assets\/13.x\/img\/test.svg/)
  assert.equal(readFileSync(path.join(f.site, 'docs/index.md'), 'utf8'), latest)
  assert.equal(syncDocs({ ...alpha, version: '13.0.0-rc.0' }), true)
  assert.equal(syncDocs(alpha), false)
  assert.equal(syncDocs({ ...alpha, version: '13.0.0' }), true)
  assert.equal(syncDocs(alpha), false)
  assert.equal(JSON.parse(readFileSync(path.join(f.site, 'docs-sync.json')))['13.x'].version, '13.0.0')
})


test('pnpr alpha releases update only the registry docs and preserve semver ordering', t => {
  const f = { ...fixture(t), line: 'pnpr', version: '0.1.0-alpha.15' }
  syncDocs(f)
  assert.equal(existsSync(path.join(f.site, 'docs')), false)
  assert.equal(existsSync(path.join(f.site, 'pnpr-docs/index.md')), true)
  assert.equal(existsSync(path.join(f.site, 'sidebars-pnpr.json')), true)
  assert.equal(syncDocs({ ...f, version: '0.1.0-alpha.9' }), false)
})

test('release imports reject dirty, untracked and mismatched source snapshots', t => {
  const f = fixture(t)
  const page = path.join(f.source, 'pnpm/docs/index.md')
  const original = readFileSync(page, 'utf8')
  writeFileSync(page, 'uncommitted')
  assert.throws(() => syncDocs(f), /content does not match/)
  assert.equal(existsSync(path.join(f.site, 'docs-sync.json')), false)
  writeFileSync(page, original)
  const extra = path.join(f.source, 'pnpm/docs/extra.md')
  writeFileSync(extra, 'untracked')
  assert.throws(() => syncDocs(f), /files do not match/)
  writeFileSync(path.join(f.source, '.gitignore'), 'pnpm/docs/extra.md\n')
  assert.throws(() => syncDocs(f), /files do not match/)
  rmSync(extra)
  writeFileSync(page, 'new snapshot')
  f.git('commit', '--quiet', '-am', 'docs: newer snapshot')
  const newer = f.git('rev-parse', 'HEAD')
  assert.throws(() => syncDocs(f), /content does not match/)
  f.git('checkout', '--quiet', f.docsCommit)
  assert.throws(() => syncDocs({ ...f, docsCommit: newer }), /content does not match/)
  assert.equal(syncDocs(f), true)
})

test('copy failures preserve published pages, assets, sidebar and release state', t => {
  const f = fixture(t)
  syncDocs(f)
  const paths = ['docs/index.md', 'sidebars.json', 'static/docs-assets/12.x/img/test.svg', 'docs-sync.json']
  const before = paths.map(file => readFileSync(path.join(f.site, file), 'utf8'))
  writeFileSync(path.join(f.source, 'pnpm/docs/index.md'), 'replacement')
  const copy = fs.cpSync
  let calls = 0
  t.mock.method(fs, 'cpSync', (...args) => {
    if (++calls === 2) throw Object.assign(new Error('simulated full disk'), { code: 'ENOSPC' })
    return copy(...args)
  })
  assert.throws(() => syncDocs({ ...f, preview: true }), /simulated full disk/)
  assert.deepEqual(paths.map(file => readFileSync(path.join(f.site, file), 'utf8')), before)
})

test('a failed replacement rolls back pages already moved into place', t => {
  const f = fixture(t)
  const published = path.join(f.site, 'versioned_docs/version-11.x')
  mkdirSync(published, { recursive: true })
  writeFileSync(path.join(published, 'index.md'), 'published')
  writeFileSync(path.join(f.site, 'versioned_sidebars'), 'blocks creating sidebar directory')
  assert.throws(() => syncDocs({ ...f, line: '11.x', version: '11.28.3' }), /EEXIST|ENOTDIR/)
  assert.equal(readFileSync(path.join(published, 'index.md'), 'utf8'), 'published')
  assert.equal(existsSync(path.join(f.site, 'docs-sync.json')), false)
})

test('major rollover must freeze the outgoing version before imports and Crowdin copies resume', t => {
  const f = fixture(t)
  syncDocs(f)
  writeFileSync(path.join(f.site, 'versions.json'), '["13.x","12.x","11.x"]')
  const published = readFileSync(path.join(f.site, 'docs/index.md'), 'utf8')
  for (const preview of [false, true]) assert.throws(() => syncDocs({ ...f, preview }), /Freeze 12.x documentation/)
  assert.throws(() => copyDocsForTranslations(f.site), /Freeze 12.x documentation/)
  assert.equal(readFileSync(path.join(f.site, 'docs/index.md'), 'utf8'), published)
})

test('Crowdin copies cannot overwrite tracked frozen documentation', t => {
  const f = fixture(t)
  syncDocs(f)
  const git = (...args) => execFileSync('git', args, { cwd: f.site, encoding: 'utf8' })
  git('init', '--quiet')
  mkdirSync(path.join(f.site, 'versioned_docs'))
  copyDocsForTranslations(f.site)
  const frozen = path.join(f.site, 'versioned_docs/version-12.x/index.md')
  assert.equal(readFileSync(frozen, 'utf8'), readFileSync(path.join(f.site, 'docs/index.md'), 'utf8'))
  git('add', 'versioned_docs/version-12.x')
  writeFileSync(path.join(f.site, 'docs/index.md'), 'next major')
  assert.throws(() => copyDocsForTranslations(f.site), /Refusing to overwrite frozen documentation/)
  assert.notEqual(readFileSync(frozen, 'utf8'), 'next major')
})

test('a repeated release restores a missing publication directory', t => {
  const f = fixture(t)
  syncDocs(f)
  rmSync(path.join(f.site, 'docs'), { recursive: true })
  assert.equal(syncDocs(f), true)
  assert.equal(existsSync(path.join(f.site, 'docs/index.md')), true)
})

function installGuideSite (t, files) {
  const site = mkdtempSync(path.join(os.tmpdir(), 'pnpm-install-guide-'))
  t.after(() => rmSync(site, { recursive: true, force: true }))
  writeFileSync(path.join(site, 'package.json'), '{}')
  const pkg = path.join(site, 'node_modules/@pnpm/website.sections.install-guide')
  mkdirSync(path.join(pkg, 'dist'), { recursive: true })
  writeFileSync(path.join(pkg, 'package.json'), '{"name":"@pnpm/website.sections.install-guide"}')
  for (const [file, content] of Object.entries(files)) writeFileSync(path.join(pkg, file), content)
  return site
}

test('the install guide strings are staged for Crowdin, from the package root or dist/', t => {
  const target = (site) => readFileSync(path.join(site, 'i18n-sources/en/install-guide.json'), 'utf8')
  const both = installGuideSite(t, { 'install-guide.json': '{"root":{}}', 'dist/install-guide.json': '{"dist":{}}' })
  copyInstallGuideMessages(both)
  assert.equal(target(both), '{"root":{}}')
  const distOnly = installGuideSite(t, { 'dist/install-guide.json': '{"dist":{}}' })
  copyInstallGuideMessages(distOnly)
  assert.equal(target(distOnly), '{"dist":{}}')
})

test('staging the install guide strings fails when the package has none', t => {
  const site = installGuideSite(t, {})
  assert.throws(() => copyInstallGuideMessages(site), /has no install-guide\.json/)
  assert.equal(existsSync(path.join(site, 'i18n-sources')), false)
})

test('a preview of named lines leaves the other lines untouched', t => {
  const f = fixture(t)
  rmSync(path.join(f.source, 'pnpm11/docs'), { recursive: true })
  const kept = {
    'versioned_docs/version-11.x/index.md': 'committed 11.x page',
    'versioned_sidebars/version-11.x-sidebars.json': '{"docs":["committed"]}',
    'static/docs-assets/11.x/img/test.svg': '<svg id="committed"/>',
    'docs-sync.json': '{"11.x":{"version":"11.29.0"}}',
  }
  for (const [file, content] of Object.entries(kept)) {
    mkdirSync(path.dirname(path.join(f.site, file)), { recursive: true })
    writeFileSync(path.join(f.site, file), content)
  }
  assert.throws(() => previewDocs({ source: f.source, site: f.site }), /ENOENT/)
  previewDocs({ source: f.source, site: f.site, lines: ['12.x', 'pnpr'] })
  for (const [file, content] of Object.entries(kept)) {
    assert.equal(readFileSync(path.join(f.site, file), 'utf8'), content)
  }
  assert.match(readFileSync(path.join(f.site, 'docs/index.md'), 'utf8'), /^# 12.x/)
  assert.match(readFileSync(path.join(f.site, 'pnpr-docs/index.md'), 'utf8'), /^# pnpr/)
})

test('a preview rejects an unknown line before importing any', t => {
  const f = fixture(t)
  assert.throws(() => previewDocs({ source: f.source, site: f.site, lines: ['12.x', '14.x'] }), /Invalid documentation line: 14.x/)
  assert.equal(existsSync(path.join(f.site, 'docs')), false)
})
