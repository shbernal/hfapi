import { existsSync, statSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { ApiError, createApi, outputUrls } from './api.ts'
import type { Api, Estimate, Status } from './api.ts'
import { buildInput } from './inputs.ts'
import { HELP, UsageError } from './usage.ts'
import pkg from '../package.json' with { type: 'json' }

export const EXIT = { error: 1, usage: 2, overBudget: 3, timeout: 4 } as const

class Exit extends Error {
  constructor(
    message: string,
    readonly code: number,
  ) {
    super(message)
  }
}

const OPTIONS = {
  input: { type: 'string', short: 'i', multiple: true },
  prompt: { type: 'string', short: 'p' },
  'prompt-file': { type: 'string' },
  body: { type: 'string' },
  'max-usd': { type: 'string' },
  out: { type: 'string', short: 'o' },
  timeout: { type: 'string' },
  wait: { type: 'boolean' },
  'no-wait': { type: 'boolean' },
  type: { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const

type Values = ReturnType<typeof parse>['values']

function parse(argv: string[]) {
  try {
    return parseArgs({ args: argv, options: OPTIONS, allowPositionals: true })
  } catch (error) {
    throw new UsageError((error as Error).message)
  }
}

const log = (line: string) => console.error(line)

function describe(estimate: Estimate): string {
  return estimate.type === 'estimate'
    ? `$${Number(estimate.usd).toFixed(3)}`
    : `no exact estimate for this request; rate card: ${estimate.pricing_description}`
}

async function input(api: Api, values: Values): Promise<Record<string, unknown>> {
  const base = values.body ? JSON.parse(await readFile(values.body, 'utf8')) : {}
  if (values['prompt-file']) base.prompt = (await readFile(values['prompt-file'], 'utf8')).trim()
  if (values.prompt !== undefined) base.prompt = values.prompt
  return buildInput(values.input ?? [], base, (path) => {
    log(`uploading ${path}`)
    return api.upload(path)
  })
}

function positiveNumber(raw: string | undefined, flag: string, fallback: number): number {
  if (raw === undefined) return fallback
  const n = Number(raw)
  if (!(n > 0)) throw new UsageError(`${flag} ${raw}: expected a positive number`)
  return n
}

const urlExt = (url: string) => extname(new URL(url).pathname)

/** Where each output goes: OUT itself for one file, else OUT-1.ext, OUT-2.ext… or a directory. */
export function destinations(out: string, urls: string[], id: string): string[] {
  const isDir = out.endsWith('/') || (existsSync(out) && statSync(out).isDirectory())
  return urls.map((url, i) => {
    const n = urls.length > 1 ? `-${i + 1}` : ''
    if (isDir) return join(out, `${id}${n}${urlExt(url)}`)
    const own = extname(out)
    const stem = own ? out.slice(0, -own.length) : out
    return `${stem}${n}${own || urlExt(url)}`
  })
}

async function download(urls: string[], paths: string[]): Promise<void> {
  for (const path of paths)
    if (existsSync(path)) throw new Exit(`${path} already exists; pick another --out`, EXIT.error)
  for (const [i, url] of urls.entries()) {
    const res = await fetch(url)
    if (!res.ok) throw new ApiError(`download of ${url} failed: HTTP ${res.status}`)
    const path = paths[i]!
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, new Uint8Array(await res.arrayBuffer()))
  }
}

async function finish(api: Api, id: string, values: Values): Promise<void> {
  const timeout = positiveNumber(values.timeout, '--timeout', 1800)
  const status: Status | undefined = await api.wait(id, timeout, (s) => log(`${id}: ${s}`))
  if (!status)
    throw new Exit(
      `${id}: still running after ${timeout}s; resume with: hfapi status ${id} --wait`,
      EXIT.timeout,
    )
  if (status.status !== 'completed')
    throw new Exit(`${id}: ${status.status}${status.error ? `: ${status.error}` : ''}`, EXIT.error)
  const urls = outputUrls(status)
  const paths = values.out ? destinations(values.out, urls, id) : urls
  if (values.out) await download(urls, paths)
  console.log(values.json ? JSON.stringify({ ...status, files: paths }, null, 2) : paths.join('\n'))
}

function one(positionals: string[], what: string): string {
  const [arg, ...rest] = positionals
  if (!arg) throw new UsageError(`missing ${what}`)
  if (rest.length) throw new UsageError(`unexpected argument: ${rest[0]}`)
  return arg
}

export async function main(argv: string[], api: Api = createApi()): Promise<void> {
  const { values, positionals } = parse(argv)
  const [command, ...args] = positionals
  if (values.version) return console.log(pkg.version)
  if (values.help || !command) return console.log(HELP)
  const print = (payload: unknown, text: string) =>
    console.log(values.json ? JSON.stringify(payload, null, 2) : text)

  switch (command) {
    case 'models': {
      const query = args.join(' ').toLowerCase()
      const models = (await api.models()).filter(
        (m) =>
          (!values.type || m.output_type === values.type) &&
          `${m.slug} ${m.title}`.toLowerCase().includes(query),
      )
      const width = Math.max(0, ...models.map((m) => m.slug.length))
      return print(
        models,
        models.map((m) => `${m.slug.padEnd(width)}  ${m.output_type ?? ''}  ${m.title}`).join('\n'),
      )
    }
    case 'doc':
      return console.log(await api.doc(one(args, 'MODEL')))
    case 'price': {
      const estimate = await api.estimate(one(args, 'MODEL'), await input(api, values))
      return print(estimate, describe(estimate))
    }
    case 'run': {
      const model = one(args, 'MODEL')
      const body = await input(api, values)
      const estimate = await api.estimate(model, body)
      log(`cost: ${describe(estimate)}`)
      if (values['max-usd'] !== undefined) {
        const cap = positiveNumber(values['max-usd'], '--max-usd', 0)
        if (estimate.type !== 'estimate')
          throw new Exit(
            'refused: --max-usd needs an exact estimate; check the rate card and run without it',
            EXIT.overBudget,
          )
        if (Number(estimate.usd) > cap)
          throw new Exit(`refused: $${estimate.usd} is over --max-usd ${cap}`, EXIT.overBudget)
      }
      const submitted = await api.submit(model, body)
      log(`${submitted.request_id}: submitted`)
      if (values['no-wait']) return print(submitted, submitted.request_id)
      return finish(api, submitted.request_id, values)
    }
    case 'status': {
      const id = one(args, 'ID')
      if (values.wait) return finish(api, id, values)
      const status = await api.status(id)
      return print(status, [status.status, ...outputUrls(status)].join('\n'))
    }
    case 'cancel': {
      const id = one(args, 'ID')
      await api.cancel(id)
      return print({ request_id: id, status: 'canceled' }, `${id}: canceled`)
    }
    case 'upload': {
      const url = await api.upload(one(args, 'FILE'))
      return print({ url }, url)
    }
    default:
      throw new UsageError(`unknown command: ${command}`)
  }
}

export async function run(argv: string[]): Promise<number> {
  try {
    await main(argv)
    return 0
  } catch (error) {
    const err = error as Error
    console.error(`${basename(process.argv[1] ?? 'hfapi')}: ${err.message}`)
    if (error instanceof UsageError) return EXIT.usage
    if (error instanceof Exit) return error.code
    return EXIT.error
  }
}
