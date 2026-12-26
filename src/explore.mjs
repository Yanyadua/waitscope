import { mark, time } from './present.mjs'
import { icon } from './icons.mjs'

const repo = 'https://github.com/Yanyadua/waitscope'
const site = 'https://yanyadua.github.io/waitscope/'
const feedback = repo + '/issues/new?template=feedback.yml'
const $ = id => document.getElementById(id)
const loc = new URLSearchParams(location.search).get('lang')
let zh = START_ZH ?? (loc === 'zh' || (loc !== 'en' && /^zh/i.test(navigator.language)))
const l = (en, cn) => zh ? cn : en
const f = ms => time(ms, zh)
const language = () => zh ? 'zh' : 'en'
const appLink = () => site + '?lang=' + language()
const compareLink = () => site + 'compare/?lang=' + language()
const puzzleLink = () => site + 'try/' + (zh ? 'zh/' : '')
const brand = '<svg width="33" height="33" viewBox="0 0 36 36" aria-hidden="true">' + mark + '</svg>Waitscope'
const external = (url, label) =>
  `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}${icon('link',15)}</a>`

function navigation(detail, second, toggle) {
  document.documentElement.lang = zh ? 'zh-CN' : 'en'
  $('nav').innerHTML = `<div class="who"><a href="${appLink()}" class="brand">${brand}</a>
    <span class="sub">${detail}</span></div><div class="navlinks">
    <button id="lang" lang="${zh?'en':'zh-CN'}">${l('中文','English')}</button>
    ${second}${external(repo,'GitHub')}</div>`
  $('lang').onclick = () => {
    zh = !zh
    toggle()
    $('lang').focus({preventScroll:true})
  }
}

let timeout
function announce(text) {
  clearTimeout(timeout)
  $('message').textContent = text
  timeout = setTimeout(() => { $('message').textContent = '' }, 3400)
}

function showDialog(title, body) {
  const modal = $('modal')
  modal.innerHTML = `<div class="dialogHead"><h2 id="dialogTitle">${title}</h2>
    <button id="close" aria-label="${l('Close','关闭')}">${icon('close',20)}</button></div>${body}`
  $('close').onclick = () => modal.close()
  if (!modal.open) modal.showModal()
}

async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text)
    announce(l('Copied','已复制'))
  } catch {
    showDialog(label, '<textarea id="manual" rows="9" readonly aria-labelledby="dialogTitle"></textarea>')
    $('manual').value = text
    $('manual').select()
  }
}
