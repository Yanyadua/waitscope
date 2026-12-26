import { buildPages } from './pages.mjs'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { limits, parseTrace } from '../src/trace.mjs'
import { mark, timelineSvg } from '../src/present.mjs'

const root = new URL('../', import.meta.url)
const read = path => readFile(new URL(path, root), 'utf8')
const checking = process.argv.includes('--check')
async function output(path, data) {
  if (checking) {
    if (await read(path) !== data) throw new Error(path + ' is stale. Run npm run build.')
  } else {
    await writeFile(new URL(path, root), data)
  }
}

const samples = {}
for (const source of ['codex', 'claude']) {
  samples[source] = await parseTrace(await read('examples/' + source + '.jsonl'))
}
// A small, explicit list of first-party modules, all using one-line named
// imports and declarations. No eval, runtime loader or npm dependencies.
async function bundle(names) {
  const files = await Promise.all(names.map(name => read('src/' + name + '.mjs')))
  return files.map(file => file.replace(/^import \{.+\} from '[^']+'\n/gm, '')
    .replace(/^export /gm, '')).join('\n')
}
const worker = await bundle(['trace', 'worker'])
const script = [
  "'use strict'",
  'const DEMOS = ' + JSON.stringify(samples),
  'const MAX_BYTES = ' + limits.bytes,
  'const WORKER = ' + JSON.stringify(worker),
  await bundle(['measure', 'present', 'icons', 'read-local', 'app'])
].join('\n')
if (/<\/script/i.test(script)) throw new Error('Unexpected script delimiter')
const digest = createHash('sha256').update(script).digest('base64')
const favicon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36">' + mark + '</svg>'
const css = await read('src/style.css')
const page = (await read('src/shell.html'))
  .replace('<html lang="en">', '<!--\n' + await read('LICENSE') + '-->\n<html lang="en">')
  .replace('__DIGEST__', digest)
  .replace('__MARK__', encodeURIComponent(favicon))
  .replace('__STYLE__', () => css)
  .replace('__APP__', () => script)
await output('docs/index.html', page)
await output('assets/example.svg', timelineSvg(samples.codex, 0))
await buildPages({read,output,bundle,worker,samples,maxBytes:limits.bytes,favicon,root,checking})
console.log(checking ? 'Built files match source.' : 'Built the profiler, timing puzzle, comparison preview and README diagram.')


if (process.argv.includes('--dist')) {
  const cli = await read('bin/waitscope.mjs')
  const imports = cli.split('\n').filter(line => line.startsWith('import ') && line.includes("'node:"))
  const body = cli.replace(/^#!.*\n|^import .*\n/gm, '')
  const resources = {
    'docs/index.html': page,
    'examples/codex.jsonl': await read('examples/codex.jsonl'),
    'package.json': JSON.stringify({ version: JSON.parse(await read('package.json')).version })
  }
  const single = [
    '#!/usr/bin/env node',
    '/*\n' + await read('LICENSE') + '*/',
    ...imports,
    'const assets = ' + JSON.stringify(resources),
    'const resource = name => assets[name]',
    await bundle(['trace','measure','present']),
    body
  ].join('\n')
  await mkdir(new URL('dist/', root), {recursive:true})
  await writeFile(new URL('dist/waitscope.mjs',root), single, {mode:0o755})
  await writeFile(new URL('dist/waitscope.html',root), page)
  console.log('Packaged standalone CLI and offline HTML.')
}
