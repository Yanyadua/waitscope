import { Script } from 'node:vm'

// Run the actual worker bundle. Respond to a read request exactly as a page
// with a file would, without requiring a browser global or a network stack.
export async function runWorker(src, input, chunkSize = 512 * 1024) {
  const bytes = new TextEncoder().encode(input)
  const events = [], requests = []
  const self = { postMessage(message) {
    if (message.read != null) {
      const offset = message.read
      requests.push(offset)
      self.onmessage({data:bytes.slice(offset,offset+chunkSize).buffer})
    } else events.push(structuredClone(message))
  } }
  new Script(src).runInNewContext({self,TextDecoder})
  await self.onmessage({data:{size:bytes.byteLength}})
  return {events, requests, result:events.at(-1)}
}
