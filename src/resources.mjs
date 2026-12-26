// Source checkout. The single-file release embeds the same three resources.
import { readFile } from 'node:fs/promises'

export const resource = path => readFile(new URL('../' + path, import.meta.url), 'utf8')
