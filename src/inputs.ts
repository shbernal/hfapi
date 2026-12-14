import { UsageError } from './usage.ts'

const LITERAL = /^(-?\d+(\.\d+)?|true|false|null|\[[\s\S]*\]|\{[\s\S]*\})$/

/** A value as typed: numbers, booleans, null, arrays and objects as JSON, anything else a string. */
export function parseValue(raw: string): unknown {
  if (!LITERAL.test(raw)) return raw
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

export type Upload = (path: string) => Promise<string>

/**
 * Builds the request body from `key=value` pairs. `key[]=value` appends to an array, and a value
 * of `@path` is a local file, uploaded once and replaced by its URL.
 */
export async function buildInput(
  pairs: string[],
  base: Record<string, unknown>,
  upload: Upload,
): Promise<Record<string, unknown>> {
  const input = { ...base }
  const uploaded = new Map<string, Promise<string>>()
  for (const pair of pairs) {
    const eq = pair.indexOf('=')
    if (eq < 1) throw new UsageError(`-i ${pair}: expected key=value`)
    let key = pair.slice(0, eq)
    const raw = pair.slice(eq + 1)
    let value: unknown
    if (raw.startsWith('@')) {
      const path = raw.slice(1)
      if (!uploaded.has(path)) uploaded.set(path, upload(path))
      value = await uploaded.get(path)
    } else value = parseValue(raw)
    if (key.endsWith('[]')) {
      key = key.slice(0, -2)
      const current = input[key]
      input[key] = [...(Array.isArray(current) ? current : []), value]
    } else input[key] = value
  }
  return input
}
