import { readTrace } from './trace.mjs'

async function* bytes(blob) {
  // slice().arrayBuffer() also works on engines without async File.stream().
  const size = 512 * 1024
  let last = 0
  for (let start = 0; start < blob.size; start += size) {
    yield new Uint8Array(await blob.slice(start, start + size).arrayBuffer())
    const progress = Math.floor(100 * Math.min(start + size, blob.size) / blob.size)
    if (progress !== last) self.postMessage({ progress })
    last = progress
  }
}
self.onmessage = async ({ data }) => {
  try {
    self.postMessage({ trace: await readTrace(bytes(data)) })
  } catch (e) {
    const known = ['unsupported', 'mixed', 'tooLarge', 'tooManyTurns', 'tooManyCalls', 'tooManyRecords']
    self.postMessage({ error: known.includes(e.message) ? e.message : 'unreadable' })
  }
}
