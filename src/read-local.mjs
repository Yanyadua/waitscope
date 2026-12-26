// Read a selected File in the document that owns it. Some WebKit contexts
// cannot read a File cloned into a blob worker, particularly under file://.
// The worker requests one chunk at a time. No file name or path crosses over.
export function readLocalTrace(file, source, receive) {
  const url = URL.createObjectURL(new Blob([source], { type:'text/javascript' }))
  let active, stopped = false
  function terminate() {
    if (stopped) return
    stopped = true
    active?.terminate()
    URL.revokeObjectURL(url)
  }
  function fail() {
    if (stopped) return
    terminate()
    receive({ error:'unreadable' })
  }
  async function send(offset) {
    try {
      const end = Math.min(offset + 512 * 1024, file.size)
      const buffer = await file.slice(offset, end).arrayBuffer()
      if (stopped) return
      if (buffer.byteLength !== end - offset) return fail()
      active.postMessage(buffer, [buffer])
    } catch { fail() }
  }
  try {
    active = new Worker(url)
    active.onmessage = ({data}) => {
      if (stopped) return
      if (data.read != null) return send(data.read)
      if (data.progress == null) terminate()
      receive(data)
    }
    active.onerror = active.onmessageerror = fail
    active.postMessage({ size:file.size })
    return { terminate }
  } catch (e) {
    terminate()
    throw e
  }
}
