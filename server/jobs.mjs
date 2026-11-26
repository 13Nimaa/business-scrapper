import { placeKey, placeRow, searchPlaces, websiteContacts, pageSpeed } from './core.mjs'

export async function runJob(current, save, services = {}) {
  const search = services.search ?? searchPlaces
  const contacts = services.contacts ?? websiteContacts
  const audit = services.audit ?? pageSpeed
  try {
    const seen = new Set()
    const candidates = []
    const activeCities = new Set(current.cities)
    let searches = 0
    for (let page = 1; page <= 10 && activeCities.size && searches < 30; page++) {
      for (const city of current.cities) {
        if (!activeCities.has(city) || searches === 30) continue
        current.message = `Finding businesses in ${city} (page ${page})`
        save()
        searches++
        const places = await search(`${current.businessType} in ${city}, ${current.country}`, page, process.env.SERPER_API_KEY)
        if (!places.length) { activeCities.delete(city); continue }
        let added = 0
        for (const place of places) {
          if (!place.title) continue
          const key = placeKey(place)
          if (seen.has(key)) continue
          seen.add(key)
          candidates.push(placeRow(place, city))
          added++
        }
        current.discovered = candidates.length
        save()
        if (added === 0) activeCities.delete(city)
      }
    }
    current.message = `Checking websites (0/${current.discovered})`
    save()
    let next = 0
    let pageSpeedRateLimited = false
    async function worker() {
      while (next < candidates.length && current.results.length < 100) {
        const row = candidates[next++]
        if (row.website) {
          try {
            const found = await contacts(row.website)
            row.email = found.email
            row.whatsapp = found.whatsapp
            row.siteSignals = found.siteSignals
            row.siteIssues = found.siteIssues
            if (!row.phone) row.phone = found.phone
          } catch { /* skip businesses without verified contact details */ }
          if ((row.email || row.whatsapp) && current.results.length < 100) {
            current.results.push(row)
            save()
            if (pageSpeedRateLimited) {
              row.auditStatus = 'unavailable'
              row.issues = 'PageSpeed rate limit (429)'
            } else {
              try { Object.assign(row, await audit(row.website)) }
              catch (error) {
                row.auditStatus = 'unavailable'
                row.issues = error instanceof Error ? error.message : 'Audit failed'
                if (/PageSpeed failed \(429\)/.test(row.issues)) pageSpeedRateLimited = true
              }
            }
          }
        }
        current.processed++
        current.message = `Checking websites (${current.processed}/${current.discovered})`
        save()
      }
    }
    await Promise.all(Array.from({ length: 3 }, worker))
    current.status = 'complete'
    current.message = `Finished ${current.results.length} contactable businesses from ${current.discovered} listings.`
  } catch (error) {
    current.status = 'incomplete'
    current.message = error instanceof Error ? error.message : 'Search stopped unexpectedly'
  }
  save()
}
