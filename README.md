# Fieldwork

A local business finder that searches Serper Places, collects public contact details from listed websites, runs mobile PageSpeed audits, and saves CSV exports.

## Run

Requires Node.js 22 or newer and a [Serper API key](https://serper.dev/).

```powershell
npm install
npm run dev
```

Put `SERPER_API_KEY=your-key` in a `.env` file at the project root, or set `$env:SERPER_API_KEY = 'your-key'` in PowerShell before starting the server. Open the Vite URL printed in the terminal. The key stays in the server process. Optionally set `PAGESPEED_API_KEY` for higher PageSpeed request limits.

For a built app, run `npm run build` followed by `npm start`, then open `http://127.0.0.1:3001`.

Jobs run while the local server and computer remain on. The latest job and all CSV exports are saved in the ignored `data/` directory. Closing the browser does not stop a job. If the server stops mid-job, it marks that job incomplete on restart and keeps its partial CSV. Only one job runs at a time. A run makes up to 30 Serper Places searches, cycling through cities and up to 10 pages per city. It keeps up to 100 unique businesses with a published email or WhatsApp link. Listings with only a phone number are excluded.

## Checks

```powershell
npm test
npm run build
npm run lint
```

Serper Places provides listing title, address, phone, and website from Google's place results. Email and WhatsApp are extracted only when published on the listed website. The site check counts five visible signals on the homepage: HTTPS, a mobile viewport, navigation, a contact method, and a booking action. It is a quick heuristic, separate from the mobile PageSpeed scores. Contactable businesses stay in the export even when PageSpeed fails; those rows have blank PageSpeed scores and an error message.
