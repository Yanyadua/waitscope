import { readTrace, limits } from './trace.mjs'

// Ask for more only after the parser has consumed the previous buffer.
async function* bytes(size) {
  let offset = 0, last = 0
  while (offset < size) {
    const buffer = await new Promise(resolve => {
      self.onmessage = event => resolve(event.data)
      self.postMessage({ read:offset })
    })
    if (!buffer?.byteLength || buffer.byteLength > size - offset) throw new Error('unreadable')
    yield new Uint8Array(buffer)
    offset += buffer.byteLength
    const progress = Math.floor(100 * offset / size)
    if (progress !== last) self.postMessage({ progress })
    last = progress
  }
}
self.onmessage = async ({ data }) => {
  try {
    const size = data.size
    if (!Number.isSafeInteger(size) || size < 0) throw new Error('unreadable')
    if (size > limits.bytes) throw new Error('tooLarge')
    self.postMessage({ trace:await readTrace(bytes(size)) })
  } catch (e) {
    const known = ['unsupported', 'mixed', 'tooLarge', 'tooManyTurns', 'tooManyCalls', 'tooManyRecords']
    self.postMessage({ error:known.includes(e.message) ? e.message : 'unreadable' })
  }
}
