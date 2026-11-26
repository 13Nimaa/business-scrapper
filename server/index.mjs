import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, createReadStream, readdirSync } from 'node:fs'
import { join, extname, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { loadEnvFile } from 'node:process'
import { normalizeInput, toCsv } from './core.mjs'
import { runJob } from './jobs.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
if (existsSync(join(root, '.env'))) loadEnvFile(join(root, '.env'))
const dataDir = process.env.DATA_DIR ? resolve(process.env.DATA_DIR) : join(root, 'data')
const stateFile = join(dataDir, 'latest.json')
mkdirSync(dataDir, { recursive: true })
let job = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : null
if (job?.status === 'running') {
  job.status = 'incomplete'
  job.message = 'Server stopped before this search finished. Partial results are available.'
  save()
}

function save() {
  const jsonTemp = `${stateFile}.tmp`
  writeFileSync(jsonTemp, JSON.stringify(job))
  renameSync(jsonTemp, stateFile)
  const archive = join(dataDir, `${job.id}.json`)
  writeFileSync(`${archive}.tmp`, JSON.stringify({ id: job.id, status: job.status, businessType: job.businessType, country: job.country, createdAt: job.createdAt, count: job.results.length }))
  renameSync(`${archive}.tmp`, archive)
  const csvFile = join(dataDir, `${job.id}.csv`)
  const csvTemp = `${csvFile}.tmp`
  writeFileSync(csvTemp, '\uFEFF' + toCsv(job.results))
  renameSync(csvTemp, csvFile)
}

function json(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(data))
}

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' }
const server = createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname
  if (pathname === '/api/jobs' && request.method === 'GET') return json(response, 200, job)
  if (pathname === '/api/history' && request.method === 'GET') {
    const history = readdirSync(dataDir).filter(name => /^[0-9a-f-]{36}\.json$/.test(name)).map(name => JSON.parse(readFileSync(join(dataDir, name), 'utf8'))).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return json(response, 200, history)
  }
  if (pathname === '/api/jobs' && request.method === 'POST') {
    if (job?.status === 'running') return json(response, 409, { error: 'A search is already running.' })
    if (!process.env.SERPER_API_KEY) return json(response, 503, { error: 'Set SERPER_API_KEY on the server before starting a search.' })
    try {
      let body = ''
      for await (const chunk of request) {
        body += chunk
        if (body.length > 10000) return json(response, 413, { error: 'Request is too large.' })
      }
      const input = normalizeInput(JSON.parse(body))
      if (job?.status === 'running') return json(response, 409, { error: 'A search is already running.' })
      job = { id: randomUUID(), ...input, status: 'running', message: 'Starting search', discovered: 0, processed: 0, results: [], createdAt: new Date().toISOString() }
      save()
      void runJob(job, save)
      return json(response, 201, job)
    } catch (error) { return json(response, 400, { error: error instanceof Error ? error.message : 'Invalid request' }) }
  }
  const csvMatch = pathname.match(/^\/api\/jobs\/([0-9a-f-]{36})\.csv$/)
  if (csvMatch && request.method === 'GET' && existsSync(join(dataDir, `${csvMatch[1]}.csv`))) {
    response.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="businesses-${csvMatch[1]}.csv"`, 'Cache-Control': 'no-store' })
    return createReadStream(join(dataDir, `${csvMatch[1]}.csv`)).pipe(response)
  }
  if (pathname.startsWith('/api/')) return json(response, 404, { error: 'Not found' })
  const dist = join(root, 'dist')
  const relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '')
  const file = join(dist, relative)
  if (!file.startsWith(`${dist}\\`) && file !== dist) { response.writeHead(403); return response.end() }
  const target = existsSync(file) ? file : join(dist, 'index.html')
  if (!existsSync(target)) { response.writeHead(404); return response.end('Build the app first with npm run build.') }
  response.writeHead(200, { 'Content-Type': mime[extname(target)] ?? 'application/octet-stream' })
  createReadStream(target).pipe(response)
})

server.listen(Number(process.env.PORT ?? 3001), '127.0.0.1', () => console.log(`Business finder server on http://127.0.0.1:${server.address().port}`))
