import { buildPages } from './pages.mjs'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { limits, parseTrace } from '../src/trace.mjs'
import { mark } from '../src/present.mjs'
import { timelineSvg } from '../src/report.mjs'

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
for (const source of ['codex', 'claude', 'after']) {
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
  await bundle(['measure', 'diagnose', 'insight', 'present', 'report', 'icons', 'read-local', 'app'])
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
console.log(checking ? 'Built files match source.' : 'Built the profiler, timing puzzle, comparison and README diagram.')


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
    await bundle(['trace','measure','diagnose','insight','present','report']),
    body
  ].join('\n')
  await mkdir(new URL('dist/', root), {recursive:true})
  const artifacts = {
    'waitscope.html': page,
    'waitscope-compare.html': await read('docs/compare/index.html'),
    'waitscope.mjs': single
  }
  const sums=[]
  for (const [name,content] of Object.entries(artifacts)) {
    await writeFile(new URL('dist/'+name,root),content,{mode:name.endsWith('.mjs')?0o755:0o644})
    sums.push(createHash('sha256').update(content).digest('hex')+'  '+name)
  }
  await writeFile(new URL('dist/SHA256SUMS.txt',root),sums.join('\n')+'\n')
  console.log('Packaged the offline profiler, comparison, CLI and checksums.')
}
