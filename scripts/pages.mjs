import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { parseTrace } from '../src/trace.mjs'

const paths = [
  {
    path:'try/', locale:'en', quiz:true,
    title:'64s or 16s? A Codex timing puzzle · Waitscope',
    description:'Six calls add up to 180s in a two-minute turn. If you could halve one, which would change coverage the most?',
    fallback:'JavaScript is required to try the puzzle. You can also inspect the synthetic trace on GitHub.',
    alt:'Two shell calls lasting 64 and 16 seconds. Choose which to cut in half.'
  },
  {
    path:'try/zh/', locale:'zh-CN', quiz:true,
    title:'64 秒还是 16 秒？Codex 耗时小实验 · Waitscope',
    description:'一轮 Codex 任务用了两分钟，6 次工具调用加起来却有 180 秒。只能把一次调用减半，你会选哪条？',
    fallback:'请启用 JavaScript 参与，或前往 GitHub 查看合成示例。',
    alt:'两次终端调用用时 64 秒和 16 秒。选一次把它缩短一半。'
  },
  {
    path:'compare/', locale:'en', quiz:false,
    title:'Compare Codex or Claude Code turns · Waitscope',
    description:'Compare two turns locally or check median waits across repeated runs. See what changed and which steps to investigate.',
    fallback:'JavaScript is required for local file analysis. See the examples on GitHub.',
    alt:'Two synthetic Codex turns compared on the same time scale. Elapsed time falls from 120s to 102s.'
  }
]

export async function buildPages({read,output,bundle,worker,samples,maxBytes,favicon,root,checking}) {
  const site = 'https://yanyadua.github.io/waitscope/'
  const template = await read('src/experiments.html')
  const common = await bundle(['measure','present','icons','explore'])
  const styles = await read('src/explore.css')
  const encode = value => JSON.stringify(value).replaceAll('<','\\u003c')
  for (const page of paths) {
    const dir = 'docs/' + page.path
    if (!checking) await mkdir(new URL(dir,root),{recursive:true})
    const script = [
      "'use strict'",
      'const START_ZH = ' + (page.quiz ? page.locale !== 'en' : 'null'),
      page.quiz ? 'const FIRST = ' + encode(samples.codex.turns[0]) :
        'const REPEATS = ' + encode(await parseTrace(await read('examples/repeat.jsonl'))) + '\n' +
        'const PRESETS = ' + encode([samples.codex,await parseTrace(await read('examples/compare.jsonl'))]) +
        '\nconst MAX_BYTES = ' + maxBytes + '\nconst WORKER = ' + encode(worker),
      common,
      await bundle(page.quiz ? ['try'] : ['diagnose','compare','repeat','read-local','repeat-ui','compare-ui'])
    ].join('\n')
    if (/<\/script/i.test(script)) throw new Error('Invalid script ending')
    const values = {
      LANG:page.locale, TITLE:page.title, DESCRIPTION:page.description, URL:site+page.path,
      IMAGE:site+page.path+'card.png', ALT:page.alt, MARK:encodeURIComponent(favicon),
      FALLBACK:page.fallback, JS:script, CSS:styles + (page.quiz?'':'\n'+await read('src/compare.css')),
      DIGEST:createHash('sha256').update(script).digest('base64')
    }
    const content = template.replace(/__([A-Z]+)__/g, (_,k) => {
      if (!Object.hasOwn(values,k)) throw new Error('Unknown placeholder ' + k)
      return values[k]
    }).replace('<html lang=', '<!--\n'+await read('LICENSE')+'-->\n<html lang=')
    await output(dir+'index.html',content)
  }
}
