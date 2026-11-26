import { useEffect, useState, type FormEvent } from 'react'
import './App.css'

type Result = { business: string; city: string; address: string; phone: string; email: string; whatsapp: string; website: string; siteSignals: number | ''; siteIssues: string; performance: number | ''; accessibility: number | ''; seo: number | ''; bestPractices: number | ''; issues: string; auditStatus: string }
type Job = { id: string; businessType: string; country: string; cities: string[]; status: 'running' | 'complete' | 'incomplete'; message: string; discovered: number; processed: number; results: Result[]; createdAt: string }
type HistoryItem = Pick<Job, 'id' | 'businessType' | 'country' | 'status' | 'createdAt'> & { count: number }

function Score({ value }: { value: number | '' }) {
  return <span className={typeof value === 'number' ? `score ${value >= 90 ? 'good' : value >= 50 ? 'medium' : 'low'}` : 'empty'}>{value === '' ? '—' : value}</span>
}

function App() {
  const [businessType, setBusinessType] = useState('')
  const [country, setCountry] = useState('')
  const [cities, setCities] = useState('')
  const [job, setJob] = useState<Job | null>(null)
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let active = true
    async function refresh() {
      try {
        const response = await fetch('/api/jobs')
        if (!response.ok) throw new Error()
        const data = await response.json() as Job | null
        const historyResponse = await fetch('/api/history')
        if (!historyResponse.ok) throw new Error()
        const previous = await historyResponse.json() as HistoryItem[]
        if (active) { setJob(data); setHistory(previous); setError('') }
      } catch { if (active) setError('Could not connect to the local server. Start it with npm run dev.') }
    }
    void refresh()
    const timer = window.setInterval(() => void refresh(), 2000)
    return () => { active = false; window.clearInterval(timer) }
  }, [])

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLoading(true)
    setError('')
    try {
      const response = await fetch('/api/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ businessType, country, cities }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not start search')
      setJob(data as Job)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not start search') }
    finally { setLoading(false) }
  }

  const running = job?.status === 'running'
  return <div className="app-shell">
    <header className="topbar"><div className="brand"><span className="brand-mark">⌕</span>Fieldwork</div><span className="topbar-label">LOCAL BUSINESS RESEARCH</span></header>
    <main>
      <section className="intro"><p className="eyebrow">DISCOVER · ENRICH · AUDIT</p><h1>Find the businesses.<br /><em>See the opportunities.</em></h1><p className="intro-copy">Search Google Maps listings across cities, collect public contact details, and check each website's mobile health. One export, ready to work with.</p></section>
      <div className="workspace">
        <section className="panel search-panel" aria-labelledby="search-title">
          <div className="panel-heading"><span className="step">01</span><div><h2 id="search-title">New search</h2><p>Up to 100 businesses with email or WhatsApp per run</p></div></div>
          <form onSubmit={start}>
            <label htmlFor="business-type">Business type</label><input id="business-type" value={businessType} onChange={e => setBusinessType(e.target.value)} placeholder="e.g. Dental clinics" required maxLength={100} />
            <label htmlFor="country">Country</label><input id="country" value={country} onChange={e => setCountry(e.target.value)} placeholder="e.g. United Kingdom" required maxLength={100} />
            <label htmlFor="cities">Cities <span>one per line or comma separated</span></label><textarea id="cities" value={cities} onChange={e => setCities(e.target.value)} placeholder={'London\nManchester\nBristol'} required rows={5} />
            <button className="primary-button" disabled={running || loading}>{running ? 'Search in progress' : loading ? 'Starting…' : 'Start search'} <span aria-hidden="true">↗</span></button>
            {error && <p className="error" role="alert">{error}</p>}
          </form><p className="form-note">Searches keep running while this server and computer stay on.</p>
        </section>
        <section className="panel activity-panel" aria-labelledby="activity-title">
          <div className="panel-heading"><span className="step">02</span><div><h2 id="activity-title">Activity</h2><p>Your latest search, saved locally</p></div></div>
          {job ? <div className="job-detail">
            <div className="status-line"><span className={`status-dot ${job.status}`} /><strong>{job.status === 'running' ? 'In progress' : job.status === 'complete' ? 'Complete' : 'Incomplete'}</strong><span className="job-date">{new Date(job.createdAt).toLocaleString()}</span></div>
            <h3>{job.businessType} <span>in</span> {job.country}</h3><p className="city-list">{job.cities.join(' · ')}</p>
            <div className="progress-track"><span style={{ width: `${job.discovered ? Math.round(job.processed / job.discovered * 100) : 0}%` }} /></div><p className="progress-message" aria-live="polite">{job.message}</p>
            <div className="metrics"><div><strong>{job.results.length}</strong><span>Contactable</span></div><div><strong>{job.processed}</strong><span>Listings checked</span></div><div><strong>{job.results.filter(row => row.email).length}</strong><span>Emails</span></div></div>
            {job.results.length > 0 && <a className="download-button" href={`/api/jobs/${job.id}.csv`} download>Download CSV <span aria-hidden="true">↓</span></a>}
          </div> : <div className="empty-state"><div className="empty-icon">⌕</div><h3>No search yet</h3><p>Enter a business type and locations to build your first list.</p></div>}
        </section>
      </div>
      {!!job?.results.length && <section className="results-section" aria-labelledby="results-title">
        <div className="results-heading"><div><p className="eyebrow">YOUR RESEARCH</p><h2 id="results-title">Businesses <span>{job.results.length}</span></h2></div><p>Scores are from mobile PageSpeed Insights.</p></div>
        <div className="table-scroll"><table><thead><tr><th>Business</th><th>City</th><th>Contact</th><th>Website</th><th>Site check</th><th>Site issues</th><th>Perf.</th><th>Access.</th><th>SEO</th><th>Best</th><th>PageSpeed issues / status</th></tr></thead><tbody>
          {job.results.map((row, index) => <tr key={`${row.business}-${row.address}-${index}`}><td><strong>{row.business}</strong><small>{row.address || 'Address unavailable'}</small></td><td>{row.city}</td><td>{row.email && <a href={`mailto:${row.email}`}>{row.email}</a>}{row.phone && <small>{row.phone}</small>}{row.whatsapp && <a href={row.whatsapp} target="_blank" rel="noreferrer">WhatsApp ↗</a>}{!row.email && !row.phone && !row.whatsapp && <span className="empty">—</span>}</td><td>{row.website ? <a href={row.website} target="_blank" rel="noreferrer">Visit site ↗</a> : <span className="empty">—</span>}</td><td>{typeof row.siteSignals === 'number' ? `${row.siteSignals}/5` : <span className="empty">—</span>}</td><td className="issues">{row.siteIssues || (typeof row.siteSignals === 'number' ? 'All five signals found' : row.website ? job.status === 'running' ? 'Waiting for site check' : 'Not checked in this run' : 'No website listed')}</td><td><Score value={row.performance} /></td><td><Score value={row.accessibility} /></td><td><Score value={row.seo} /></td><td><Score value={row.bestPractices} /></td><td className="issues">{row.issues || (row.auditStatus === 'pending' ? 'Waiting for audit' : row.auditStatus === 'no website' ? 'No website listed' : row.auditStatus === 'unavailable' ? 'Audit unavailable' : 'No major issues reported')}</td></tr>)}
        </tbody></table></div>
      </section>}
      {history.some(item => item.id !== job?.id && item.count > 0) && <section className="history-section" aria-labelledby="history-title"><h2 id="history-title">Previous exports</h2><div className="history-list">{history.filter(item => item.id !== job?.id && item.count > 0).map(item => <a key={item.id} href={`/api/jobs/${item.id}.csv`} download><span><strong>{item.businessType} in {item.country}</strong><small>{new Date(item.createdAt).toLocaleString()} · {item.count} businesses · {item.status}</small></span><span aria-hidden="true">↓</span></a>)}</div></section>}
    </main><footer>FIELDWORK <span>·</span> Local research, made useful.</footer>
  </div>
}
export default App
