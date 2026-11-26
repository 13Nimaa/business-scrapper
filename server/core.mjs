import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import http from 'node:http'
import https from 'node:https'

export const columns = ['business', 'city', 'address', 'phone', 'email', 'whatsapp', 'website', 'siteSignals', 'siteIssues', 'performance', 'accessibility', 'seo', 'bestPractices', 'issues', 'auditStatus']

export function csvCell(value) {
  let text = String(value ?? '')
  if (/^\s*[=+@-]/.test(text)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

export function toCsv(rows) {
  return [columns.join(','), ...rows.map(row => columns.map(key => csvCell(row[key])).join(','))].join('\r\n') + '\r\n'
}

export function normalizeInput(input) {
  const businessType = String(input.businessType ?? '').trim()
  const country = String(input.country ?? '').trim()
  const cities = [...new Set(String(input.cities ?? '').split(/[\n,]/).map(city => city.trim()).filter(Boolean))]
  if (!businessType || !country || !cities.length || businessType.length > 100 || country.length > 100 || cities.length > 30 || cities.some(city => city.length > 100)) {
    throw new Error('Enter a business type, country, and up to 30 cities (one per line).')
  }
  return { businessType, country, cities }
}

export function placeKey(place) {
  return String(place.cid || place.placeId || `${place.title ?? ''}|${place.address ?? ''}`).trim().toLocaleLowerCase()
}

export function placeRow(place, city) {
  let website = ''
  try {
    let url = new URL(String(place.website ?? ''))
    if (url.hostname === 'www.google.com' && url.pathname === '/goto' && /^https?:\/\//i.test(url.searchParams.get('url') ?? '')) url = new URL(url.searchParams.get('url'))
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) website = url.href
  } catch { /* leave invalid listing URLs blank */ }
  return {
    business: String(place.title ?? ''), city, address: String(place.address ?? ''),
    phone: String(place.phoneNumber ?? place.phone ?? ''), email: '', whatsapp: '',
    website, siteSignals: '', siteIssues: '', performance: '', accessibility: '', seo: '',
    bestPractices: '', issues: '', auditStatus: website ? 'pending' : 'no website',
  }
}

export async function searchPlaces(query, page, key, fetcher = fetch) {
  const response = await fetcher('https://google.serper.dev/places', {
    method: 'POST', headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: query, page, num: 20 }), signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) throw new Error(`Serper search failed (${response.status})`)
  const data = await response.json()
  if (!Array.isArray(data.places)) throw new Error('Serper returned an unexpected Places response')
  return data.places
}

function publicIp(address) {
  const ip = address.toLowerCase()
  if (isIP(ip) === 4) {
    const [a, b, c] = ip.split('.').map(Number)
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
      (a === 192 && b === 0 && c === 0) || (a === 198 && (b === 18 || b === 19)) ||
      (a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113))
  }
  if (isIP(ip) === 6) {
    if (ip.startsWith('::ffff:')) return publicIp(ip.slice(7))
    return !(ip === '::' || ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd') ||
      ip.startsWith('fe') || ip.startsWith('ff') || ip.startsWith('2001:db8:'))
  }
  return false
}

export async function publicUrl(raw, resolver = lookup) {
  const url = new URL(raw)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !['', '80', '443'].includes(url.port)) throw new Error('Website URL is not public HTTP(S)')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) throw new Error('Website host is local')
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await resolver(host, { all: true })
  if (!addresses.length || addresses.some(item => !publicIp(item.address))) throw new Error('Website address is not public')
  return { url, address: addresses[0] }
}

async function getPage(raw, redirects = 0) {
  if (redirects > 3) throw new Error('Too many website redirects')
  const { url, address } = await publicUrl(raw)
  const client = url.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    const request = client.get(url, {
      lookup: (_host, options, callback) => options.all
        ? callback(null, [address])
        : callback(null, address.address, address.family),
      headers: { 'User-Agent': 'BusinessFinder/1.0', Accept: 'text/html' }, timeout: 10000,
    }, response => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        response.resume()
        getPage(new URL(response.headers.location, url).href, redirects + 1).then(resolve, reject)
        return
      }
      if (response.statusCode !== 200 || !String(response.headers['content-type'] ?? '').includes('text/html')) {
        response.resume(); reject(new Error('Website did not return HTML')); return
      }
      let body = ''
      response.setEncoding('utf8')
      response.on('data', chunk => { body += chunk; if (body.length > 1_000_000) response.destroy(new Error('Website page too large')) })
      response.on('end', () => resolve({ html: body, url }))
      response.on('error', reject)
    })
    request.on('timeout', () => request.destroy(new Error('Website timed out')))
    request.on('error', reject)
  })
}

export function extractContacts(html) {
  const mailto = [...html.matchAll(/href\s*=\s*["']mailto:([^"'?]+)/gi)].map(match => match[1])
  const emails = [...mailto, ...[...html.matchAll(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g)].map(match => match[0])]
    .filter(email => !/\.(png|jpg|jpeg|gif|webp)$/i.test(email) && !/^(?:noreply|no-reply|donotreply|privacy|legal|abuse)@/i.test(email) && !/@(?:example|test|sentry|wix)\.(?:com|io)$/i.test(email))
  const labelled = html.replace(/<[^>]*>/g, ' ').match(/(?:phone|tel(?:ephone)?|mobile|call|contact|تلفن|تماس)\s*:?\s*(\+?\d[\d().\s-]{6,}\d)/i)?.[1] ?? ''
  const phone = html.match(/href\s*=\s*["']tel:([^"']+)/i)?.[1] ?? labelled
  const whatsapp = html.match(/https?:\/\/(?:wa\.me\/[\d+]+|(?:api\.)?whatsapp\.com\/(?:send|message)[^\s"'<>]*)/i)?.[0] ?? ''
  let decodedPhone = phone
  try { decodedPhone = decodeURIComponent(phone) } catch { /* retain public text as displayed */ }
  return { email: emails[0] ?? '', phone: decodedPhone, whatsapp: whatsapp.replaceAll('&amp;', '&') }
}

export function checkSite(html, url) {
  const checks = [
    ['HTTPS', url.protocol === 'https:'],
    ['mobile viewport', /<meta\b(?=[^>]*\bname\s*=\s*["']?viewport\b)[^>]*>/i.test(html)],
    ['navigation', /<nav\b/i.test(html)],
    ['contact method', /(?:mailto:|tel:|<form\b)/i.test(html)],
    ['booking action', /\b(?:book|schedule|reserve|appointment|sign up|register)\b/i.test(html)],
  ]
  return {
    siteSignals: checks.filter(([, found]) => found).length,
    siteIssues: checks.filter(([, found]) => !found).map(([name]) => `No ${name}`).join('; '),
  }
}

export async function websiteContacts(website, get = getPage) {
  const home = await get(website)
  const contactHref = [...home.html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/gi)]
    .map(match => match[1].replaceAll('&amp;', '&'))
    .find(href => /contact|kontakt|contacto|contato|تماس/i.test(href))
  let contact = ''
  if (contactHref) {
    try {
      const target = new URL(contactHref, home.url)
      if (target.origin === home.url.origin) contact = (await get(target.href)).html
    } catch { /* homepage contacts still count */ }
  }
  const found = extractContacts(`${home.html}\n${contact}`)
  return { ...found, ...checkSite(home.html, home.url) }
}

export async function pageSpeed(website, fetcher = fetch) {
  await publicUrl(website)
  const url = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed')
  url.searchParams.set('url', website)
  url.searchParams.set('strategy', 'mobile')
  for (const category of ['performance', 'accessibility', 'seo', 'best-practices']) url.searchParams.append('category', category)
  if (process.env.PAGESPEED_API_KEY) url.searchParams.set('key', process.env.PAGESPEED_API_KEY)
  const response = await fetcher(url, { signal: AbortSignal.timeout(90000) })
  if (!response.ok) throw new Error(`PageSpeed failed (${response.status})`)
  const result = (await response.json()).lighthouseResult
  if (!result || result.runtimeError) throw new Error(result?.runtimeError?.message || 'PageSpeed returned no audit')
  const score = category => typeof result.categories?.[category]?.score === 'number' ? Math.round(result.categories[category].score * 100) : ''
  const refs = Object.values(result.categories ?? {}).flatMap(category => category.auditRefs ?? [])
  const issues = [...new Set(refs.map(ref => ref.id))]
    .map(id => result.audits?.[id]).filter(audit => audit && typeof audit.score === 'number' && audit.score < 0.9 && audit.scoreDisplayMode !== 'manual')
    .sort((a, b) => a.score - b.score).slice(0, 5).map(audit => audit.title)
  return { performance: score('performance'), accessibility: score('accessibility'), seo: score('seo'), bestPractices: score('best-practices'), issues: issues.join('; '), auditStatus: 'complete' }
}
