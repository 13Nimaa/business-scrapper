import test from 'node:test'
import assert from 'node:assert/strict'
import { runJob } from './jobs.mjs'

function job(cities = ['London', 'Bristol']) {
  return { businessType: 'Dentists', country: 'UK', cities, status: 'running', message: '', discovered: 0, processed: 0, results: [] }
}

test('multi-city search keeps only businesses with email or WhatsApp', async () => {
  const current = job()
  const snapshots = []
  const queries = []
  await runJob(current, () => snapshots.push({ count: current.results.length, processed: current.processed, message: current.message }), {
    search: async query => {
      queries.push(query)
      return query.includes('London')
        ? [{ title: 'One', cid: '1', website: 'https://example.com', phoneNumber: '123' }]
        : [{ title: 'One', cid: '1' }, { title: 'Two', cid: '2', website: 'https://example.org' }, { title: 'Three', cid: '3' }, { title: 'Four', cid: '4', website: 'https://example.net', phoneNumber: '999' }, { title: 'Five', cid: '5', website: 'https://example.io' }]
    },
    contacts: async website => {
      if (website.includes('example.io')) throw new Error('Website failed')
      if (website.includes('example.org')) return { email: '', phone: '', whatsapp: 'https://wa.me/123', siteSignals: 2, siteIssues: 'No navigation' }
      if (website.includes('example.net')) return { email: '', phone: '999', whatsapp: '', siteSignals: 2, siteIssues: 'No navigation' }
      return { email: 'hello@example.com', phone: '999', whatsapp: '', siteSignals: 4, siteIssues: 'No booking action' }
    },
    audit: async website => {
      if (website.includes('example.org')) throw new Error('PageSpeed failed')
      return { performance: 80, accessibility: 90, seo: 75, bestPractices: 100, issues: 'Images', auditStatus: 'complete' }
    },
  })
  assert.equal(queries.length, 4)
  assert.equal(current.discovered, 5)
  assert.equal(current.results.length, 2)
  assert.equal(current.status, 'complete')
  assert.equal(current.processed, 5)
  assert.equal(current.results[0].phone, '123')
  assert.equal(current.results[0].email, 'hello@example.com')
  assert.equal(current.results[0].siteSignals, 4)
  assert.equal(current.results[0].siteIssues, 'No booking action')
  assert.equal(current.results[1].auditStatus, 'unavailable')
  assert.equal(current.results[1].issues, 'PageSpeed failed')
  assert.equal(current.results[1].whatsapp, 'https://wa.me/123')
  assert.ok(current.results.every(row => row.email || row.whatsapp))
  assert.ok(snapshots.some(snapshot => snapshot.count === 1))
  assert.ok(snapshots.some(snapshot => snapshot.processed === 5))
})

test('search continues after a ten-place page and stops at 100 contactable leads', async () => {
  const current = job(['London'])
  const pages = []
  await runJob(current, () => {}, {
    search: async (_query, page) => {
      pages.push(page)
      return Array.from({ length: 10 }, (_, index) => ({ title: `Business ${page}-${index}`, cid: `${page}-${index}`, website: `https://example.com/${page}/${index}` }))
    },
    contacts: async () => ({ email: 'hello@example.com', phone: '', whatsapp: '', siteSignals: 5, siteIssues: '' }),
    audit: async () => ({ performance: 80, accessibility: 80, seo: 80, bestPractices: 80, issues: '', auditStatus: 'complete' }),
  })
  assert.deepEqual(pages, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  assert.equal(current.discovered, 100)
  assert.equal(current.results.length, 100)
  assert.equal(current.processed, 100)
})

test('PageSpeed rate limiting does not stop contact discovery', async () => {
  const current = job(['London'])
  let auditCalls = 0
  await runJob(current, () => {}, {
    search: async (_query, page) => page === 1 ? Array.from({ length: 10 }, (_, index) => ({ title: `Business ${index}`, cid: `${index}`, website: `https://example.com/${index}` })) : [],
    contacts: async () => ({ email: 'hello@business.com', phone: '', whatsapp: '', siteSignals: 4, siteIssues: 'No navigation' }),
    audit: async () => { auditCalls++; throw new Error('PageSpeed failed (429)') },
  })
  assert.equal(current.results.length, 10)
  assert.ok(auditCalls <= 3)
  assert.ok(current.results.every(row => row.auditStatus === 'unavailable' && row.issues.includes('429')))
})
