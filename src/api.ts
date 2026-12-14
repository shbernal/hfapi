import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message)
  }
}

export type Model = {
  slug: string
  title: string
  description?: string
  output_type?: string
}

export type Estimate =
  | { type: 'estimate'; usd: string; credits?: string; discount?: unknown }
  | { type: 'description'; pricing_description: string }

export type Submitted = {
  request_id: string
  status: string
  status_url?: string
  cancel_url?: string
}

export type Status = {
  request_id: string
  status: string
  error?: string
  video?: { url: string }
  images?: { url: string }[]
  audio?: { url: string }
  audios?: { url: string }[]
  [key: string]: unknown
}

export const DONE = ['completed', 'failed', 'nsfw', 'canceled'] as const

const CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.wav': 'audio/wav',
}

export function contentType(path: string): string {
  const type = CONTENT_TYPES[extname(path).toLowerCase()]
  if (!type)
    throw new ApiError(
      `${path}: the API takes ${Object.keys(CONTENT_TYPES).join(' ')} files only; convert it first`,
    )
  return type
}

export function credentials(env = process.env): string {
  const key = env.HIGGSFIELD_API_KEY ?? env.HF_KEY
  if (!key?.includes(':'))
    throw new ApiError('set HIGGSFIELD_API_KEY (or HF_KEY) to KEY_ID:KEY_SECRET from the console')
  return key
}

export function outputUrls(status: Status): string[] {
  return [
    status.video?.url,
    ...(status.images ?? []).map((image) => image.url),
    status.audio?.url,
    ...(status.audios ?? []).map((audio) => audio.url),
  ].filter((url, i, all): url is string => !!url && all.indexOf(url) === i)
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export function createApi(env = process.env, pollMs = 2000) {
  const base = (env.HIGGSFIELD_API_URL ?? 'https://api.higgsfield.ai').replace(/\/$/, '')
  const docs = (env.HIGGSFIELD_DOCS_URL ?? 'https://dash.higgsfield.ai').replace(/\/$/, '')

  async function call<T>(method: string, path: string, body?: unknown, retry = false): Promise<T> {
    const headers: Record<string, string> = { Authorization: `Key ${credentials(env)}` }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    // The same key on every attempt, so a retried submit never starts a second generation.
    if (retry) headers['Idempotency-Key'] = crypto.randomUUID()
    for (let attempt = 1; ; attempt++) {
      let res: Response
      try {
        res = await fetch(base + path, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
        })
      } catch (error) {
        if (!retry || attempt >= 4) throw error
        await sleep(2000 * attempt)
        continue
      }
      if (retry && attempt < 4 && (res.status === 429 || res.status >= 500)) {
        await sleep(Number(res.headers.get('retry-after') ?? 0) * 1000 || 2000 * attempt)
        continue
      }
      const text = await res.text()
      if (!res.ok) {
        let detail: unknown = text
        try {
          detail = JSON.parse(text).detail ?? text
        } catch {}
        throw new ApiError(
          `${method} ${path}: HTTP ${res.status}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`,
          res.status,
        )
      }
      return (text ? JSON.parse(text) : {}) as T
    }
  }

  return {
    async models(): Promise<Model[]> {
      return (await call<{ items: Model[] }>('GET', '/models')).items
    },

    async doc(model: string): Promise<string> {
      const res = await fetch(`${docs}/models/${model}/llms.txt`)
      if (!res.ok) throw new ApiError(`no docs for ${model} (HTTP ${res.status}); see hfapi models`)
      return res.text()
    },

    estimate: (model: string, input: object) => call<Estimate>('POST', `/estimate/${model}`, input),

    submit: (model: string, input: object) => call<Submitted>('POST', `/${model}`, input, true),

    status: (id: string) => call<Status>('GET', `/requests/${id}/status`),

    cancel: (id: string) => call<unknown>('POST', `/requests/${id}/cancel`),

    async upload(path: string): Promise<string> {
      const type = contentType(path)
      const slot = await call<{
        public_url: string
        upload_url: string
        upload_headers?: Record<string, string>
      }>('POST', '/files/generate-upload-url', { content_type: type })
      const res = await fetch(slot.upload_url, {
        method: 'PUT',
        headers: slot.upload_headers ?? { 'Content-Type': type },
        body: await readFile(path),
      })
      if (!res.ok) throw new ApiError(`upload of ${path} failed: HTTP ${res.status}`)
      return slot.public_url
    },

    async wait(
      id: string,
      timeoutS: number,
      onStatus: (status: string) => void = () => {},
    ): Promise<Status | undefined> {
      const end = Date.now() + timeoutS * 1000
      let delay = pollMs
      let last = ''
      while (true) {
        const status = await this.status(id)
        if (status.status !== last) onStatus((last = status.status))
        if ((DONE as readonly string[]).includes(status.status)) return status
        if (Date.now() + delay > end) return undefined
        await sleep(delay)
        delay = Math.min(delay * 1.5, pollMs * 5)
      }
    },
  }
}

export type Api = ReturnType<typeof createApi>
