import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeInput, placeKey, placeRow, toCsv, extractContacts, checkSite, websiteContacts, pageSpeed, publicUrl, searchPlaces } from './core.mjs'

test('multiple cities are normalized and places deduplicate across searches', () => {
  const input = normalizeInput({ businessType: 'Dentists', country: 'UK', cities: 'London, Bristol\nLondon' })
  assert.deepEqual(input.cities, ['London', 'Bristol'])
  const first = { title: 'Acme', cid: '123', address: 'A' }
  const second = { title: 'Acme', cid: '123', address: 'A' }
  assert.equal(placeKey(first), placeKey(second))
})

test('missing contacts stay blank and CSV escapes quotes, newlines, and spreadsheet formulas', () => {
  const row = placeRow({ title: '=SUM(1,2)', address: 'A "quoted"\nplace', website: 'javascript:alert(1)' }, 'London')
  assert.equal(row.website, '')
  assert.equal(row.email, '')
  assert.equal(row.phone, '')
  assert.equal(row.auditStatus, 'no website')
  const csv = toCsv([row])
  assert.match(csv, /"'=SUM\(1,2\)"/)
  assert.match(csv, /"A ""quoted""\nplace"/)
})

test('Google goto listing links resolve to the business website', () => {
  const row = placeRow({ title: 'A', website: 'https://www.google.com/goto?url=https%3A%2F%2Fexample.com%2Fcontact&gsessionid=123' }, 'London')
  assert.equal(row.website, 'https://example.com/contact')
  assert.equal(placeRow({ title: 'B', website: 'https://www.google.com/goto?url=opaque-token' }, 'London').website, 'https://www.google.com/goto?url=opaque-token')
})

test('contacts are collected from homepage and contact page', async () => {
  const contacts = await websiteContacts('https://example.com', async url => ({
    url: new URL(url), html: url.endsWith('/contact') ? '<a href="mailto:hello@business.com">Email</a><a href="tel:+123456789">Call</a>' : '<a href="/contact">Contact</a><a href="https://wa.me/123456789">WhatsApp</a>',
  }))
  assert.deepEqual(contacts, { email: 'hello@business.com', phone: '+123456789', whatsapp: 'https://wa.me/123456789', siteSignals: 1, siteIssues: 'No mobile viewport; No navigation; No contact method; No booking action' })
  assert.deepEqual(extractContacts('<p>No contacts</p>'), { email: '', phone: '', whatsapp: '' })
  assert.equal(extractContacts('<script>noreply@wix.com</script><a href="mailto:team@business.com">Email</a>').email, 'team@business.com')
})

test('site check reports visible signals separately from PageSpeed', () => {
  const html = '<meta name="viewport" content="width=device-width"><nav>Menu</nav><a href="mailto:hello@example.com">Contact</a><a href="/book">Book</a>'
  assert.deepEqual(checkSite(html, new URL('https://example.com')), { siteSignals: 5, siteIssues: '' })
  assert.equal(checkSite('<meta content="width=device-width" name=viewport>', new URL('https://example.com')).siteSignals, 2)
  assert.deepEqual(checkSite('<h1>Hello</h1>', new URL('http://example.com')), { siteSignals: 0, siteIssues: 'No HTTPS; No mobile viewport; No navigation; No contact method; No booking action' })
})

test('private and local website targets are rejected', async () => {
  await assert.rejects(publicUrl('http://127.0.0.1/'))
  await assert.rejects(publicUrl('http://192.168.1.2/'))
  await assert.rejects(publicUrl('http://example.com/', async () => [{ address: '10.0.0.1', family: 4 }]))
  assert.equal((await publicUrl('https://example.com/', async () => [{ address: '8.8.8.8', family: 4 }])).address.address, '8.8.8.8')
})

test('Serper response and PageSpeed category scores are parsed', async () => {
  const places = await searchPlaces('dentists in London', 1, 'key', async (_url, options) => {
    assert.equal(JSON.parse(options.body).page, 1)
    return { ok: true, json: async () => ({ places: [{ title: 'A', phoneNumber: '123' }] }) }
  })
  assert.equal(placeRow(places[0], 'London').phone, '123')
  const result = await pageSpeed('https://8.8.8.8/', async (_url) => ({ ok: true, json: async () => ({ lighthouseResult: {
    categories: Object.fromEntries(['performance', 'accessibility', 'seo', 'best-practices'].map(key => [key, { score: .8, auditRefs: [{ id: 'issue' }] }])),
    audits: { issue: { title: 'Fix images', score: .5, scoreDisplayMode: 'numeric' } },
  } }) }))
  assert.equal(result.performance, 80)
  assert.equal(result.issues, 'Fix images')
  assert.equal(result.auditStatus, 'complete')
  await assert.rejects(pageSpeed('https://8.8.8.8/', async () => ({ ok: false, status: 429 })))
})
