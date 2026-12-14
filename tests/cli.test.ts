import { afterAll, beforeEach, expect, spyOn, test } from 'bun:test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApi } from '../src/api.ts'
import { destinations, main } from '../src/cli.ts'
import { buildInput, parseValue } from '../src/inputs.ts'

const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => '',
    (error: Error) => error.message,
  )

type Call = { method: string; path: string; body?: unknown; headers: Headers }
let calls: Call[] = []
let statuses: string[] = []
let estimate: object = { type: 'estimate', usd: '0.375' }

let base = ''
const server = Bun.serve({
  port: 0,
  async fetch(req): Promise<Response> {
    const url = new URL(req.url)
    const text = req.method === 'PUT' ? '' : await req.text()
    calls.push({
      method: req.method,
      path: url.pathname,
      body: text ? JSON.parse(text) : undefined,
      headers: req.headers,
    })
    if (req.headers.get('authorization') !== 'Key id:secret' && req.method !== 'PUT')
      if (!url.pathname.startsWith('/out/'))
        return Response.json({ detail: 'Invalid credentials' }, { status: 401 })
    if (url.pathname === '/models')
      return Response.json({
        items: [
          { slug: 'alibaba/wan-3.0/image-to-video', title: 'Wan 3.0', output_type: 'video' },
          { slug: 'higgsfield-ai/soul/v2/standard', title: 'Soul 2', output_type: 'image' },
        ],
      })
    if (url.pathname.startsWith('/estimate/')) return Response.json(estimate)
    if (url.pathname === '/files/generate-upload-url')
      return Response.json({
        public_url: `${base}/files/a.jpg`,
        upload_url: `${base}/put/a.jpg`,
        upload_headers: { 'Content-Type': 'image/jpeg' },
      })
    if (url.pathname.startsWith('/put/')) return new Response(null, { status: 200 })
    if (url.pathname === '/requests/r1/status') {
      const status = statuses.shift() ?? 'completed'
      return Response.json({
        request_id: 'r1',
        status,
        ...(status === 'completed' && { video: { url: `${base}/out/clip.mp4` } }),
      })
    }
    if (url.pathname.startsWith('/out/')) return new Response('video-bytes')
    if (req.method === 'POST') return Response.json({ request_id: 'r1', status: 'queued' })
    return new Response('not found', { status: 404 })
  },
})
base = `http://localhost:${server.port}`
afterAll(() => server.stop())

const env = {
  HIGGSFIELD_API_URL: `http://localhost:${server.port}`,
  HIGGSFIELD_API_KEY: 'id:secret',
}
const api = createApi(env, 1)
let out: string[] = []

beforeEach(() => {
  calls = []
  statuses = []
  estimate = { type: 'estimate', usd: '0.375' }
  out = []
  spyOn(console, 'log').mockImplementation((line: string) => void out.push(line))
  spyOn(console, 'error').mockImplementation(() => {})
})

const dir = mkdtempSync(join(tmpdir(), 'hfapi-'))
const image = join(dir, 'a.jpg')
writeFileSync(image, 'jpeg-bytes')

test('values are typed like JSON, text stays text', () => {
  expect(parseValue('5')).toBe(5)
  expect(parseValue('true')).toBe(true)
  expect(parseValue('["a"]')).toEqual(['a'])
  expect(parseValue('9:16')).toBe('9:16')
  expect(parseValue('480p')).toBe('480p')
})

test('key[] appends and @file uploads once', async () => {
  const uploads: string[] = []
  const input = await buildInput(
    ['image_urls[]=@x.jpg', 'image_urls[]=@x.jpg', 'duration=5'],
    {},
    (p) => {
      uploads.push(p)
      return Promise.resolve(`https://cdn/${p}`)
    },
  )
  expect(input).toEqual({ image_urls: ['https://cdn/x.jpg', 'https://cdn/x.jpg'], duration: 5 })
  expect(uploads).toEqual(['x.jpg'])
})

test('models filters by query and type', async () => {
  await main(['models', 'wan'], api)
  expect(out.join('\n')).toContain('alibaba/wan-3.0/image-to-video')
  expect(out.join('\n')).not.toContain('soul')
  out = []
  await main(['models', '--type', 'image'], api)
  expect(out.join('\n')).toContain('soul')
})

test('price sends the body to the estimate endpoint', async () => {
  await main(['price', 'alibaba/wan-3.0/image-to-video', '-p', 'hi', '-i', 'duration=5'], api)
  expect(out).toEqual(['$0.375'])
  expect(calls[0]).toMatchObject({
    path: '/estimate/alibaba/wan-3.0/image-to-video',
    body: { prompt: 'hi', duration: 5 },
  })
})

test('run uploads, submits with an idempotency key, waits and downloads', async () => {
  statuses = ['queued', 'in_progress', 'completed']
  const target = join(dir, 'clip.mp4')
  await main(['run', 'm/x', '-p', 'hi', '-i', `image_url=@${image}`, '-o', target], api)
  const submit = calls.find((c) => c.path === '/m/x')!
  expect(submit.body).toEqual({ prompt: 'hi', image_url: `${env.HIGGSFIELD_API_URL}/files/a.jpg` })
  expect(submit.headers.get('idempotency-key')).toBeTruthy()
  expect(readFileSync(target, 'utf8')).toBe('video-bytes')
  expect(out).toEqual([target])
})

test('--max-usd refuses an estimate over the cap, and a rate card', async () => {
  expect(await failure(main(['run', 'm/x', '-p', 'hi', '--max-usd', '0.1'], api))).toContain('over')
  estimate = { type: 'description', pricing_description: '480p: $0.0375' }
  expect(await failure(main(['run', 'm/x', '-p', 'hi', '--max-usd', '1'], api))).toContain(
    'rate card',
  )
  expect(calls.some((c) => c.path === '/m/x')).toBe(false)
})

test('a failed generation is an error', async () => {
  statuses = ['failed']
  expect(await failure(main(['status', 'r1', '--wait'], api))).toContain('r1: failed')
})

test('a bad key surfaces the API detail', async () => {
  const bad = createApi({ ...env, HIGGSFIELD_API_KEY: 'id:wrong' }, 1)
  expect(await failure(main(['models'], bad))).toContain('Invalid credentials')
})

test('outputs land on OUT, numbered for several, or in a directory', () => {
  const one = ['https://cdn/x/clip.mp4']
  const two = ['https://cdn/a.png', 'https://cdn/b.png']
  expect(destinations('take.mp4', one, 'r1')).toEqual(['take.mp4'])
  expect(destinations('take', one, 'r1')).toEqual(['take.mp4'])
  expect(destinations('still.png', two, 'r1')).toEqual(['still-1.png', 'still-2.png'])
  expect(destinations(`${dir}/`, one, 'r1')).toEqual([join(dir, 'r1.mp4')])
})
