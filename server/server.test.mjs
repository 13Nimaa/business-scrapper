import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

test('interrupted job is recovered and its partial CSV remains downloadable', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'fieldwork-test-'))
  const id = '12345678-1234-1234-1234-123456789abc'
  const job = { id, businessType: 'Dentists', country: 'UK', cities: ['London'], status: 'running', message: 'Checking websites', discovered: 1, processed: 0, results: [{ business: 'Acme', city: 'London', address: '', phone: '', email: '', whatsapp: '', website: '', performance: '', accessibility: '', seo: '', bestPractices: '', issues: '', auditStatus: 'no website' }], createdAt: new Date().toISOString() }
  writeFileSync(join(dataDir, 'latest.json'), JSON.stringify(job))
  const child = spawn(process.execPath, ['server/index.mjs'], { cwd: resolve('.'), env: { ...process.env, DATA_DIR: dataDir, PORT: '0', SERPER_API_KEY: '' }, stdio: ['ignore', 'pipe', 'pipe'] })
  try {
    const origin = await new Promise((resolveOrigin, reject) => {
      let output = ''
      const timeout = setTimeout(() => reject(new Error('Server did not start')), 5000)
      child.stdout.on('data', chunk => {
        output += chunk
        const match = output.match(/http:\/\/127\.0\.0\.1:\d+/)
        if (match) { clearTimeout(timeout); resolveOrigin(match[0]) }
      })
      child.on('exit', code => { clearTimeout(timeout); reject(new Error(`Server exited ${code}`)) })
    })
    const recovered = await (await fetch(`${origin}/api/jobs`)).json()
    assert.equal(recovered.status, 'incomplete')
    assert.equal(recovered.results[0].business, 'Acme')
    const csvResponse = await fetch(`${origin}/api/jobs/${id}.csv`)
    assert.equal(csvResponse.status, 200)
    assert.match(await csvResponse.text(), /Acme/)
    const history = await (await fetch(`${origin}/api/history`)).json()
    assert.equal(history[0].status, 'incomplete')
    const noKey = await fetch(`${origin}/api/jobs`, { method: 'POST', body: '{}' })
    assert.equal(noKey.status, 503)
  } finally {
    child.kill()
    if (resolve(dataDir).startsWith(resolve(tmpdir()))) rmSync(dataDir, { recursive: true, force: true })
  }
})
