# Kemist 💊

#Built BY: ##**{FABIAN CODES HQ}**

**Check a medicine's NAFDAC registration and find pharmacies, clinics and hospitals near you in Nigeria.**

Kemist is a Nigerian medicine-information and nearby-facility discovery Progressive Web App (PWA). It combines pharmaceutical information, medicine registration lookup, nearby healthcare facility discovery, and community concern reporting.

Built with plain HTML, CSS, JavaScript, Node.js, Express, and Supabase PostgreSQL.

The AI Assistant uses Groq with retrieval from Kemist's medicine and safety data.

## ✨ Features

- **Medicine Search:** Search medicines by brand name, generic name, active ingredient, company, or NAFDAC Registration Number (NRN).
- **NAFDAC Registration Lookup:** Check available registration records and display their source timestamps.
- **Similar Medicine Brands:** Find other brands containing the same active ingredient.
- **Nearby Healthcare Facilities:** Discover pharmacies, hospitals, clinics, and laboratories near your location.
- **Interactive Map:** Explore nearby facilities using Leaflet and OpenStreetMap with multi-provider tile fallback.
- **Community Reports:** Submit medicine-related concerns through a rate-limited reporting endpoint.
- **AI Assistant:** Chat with the Kemist Assistant for source-backed medicine registration checks, safety alerts, and drug information (powered by Groq).
- **Clinical Library:** Browse ingredients with US FDA label information, Nigerian product links, and deep-linking support.
- **Progressive Web App:** Installable application with basic offline app-shell caching.
- **Demo Mode:** Explore the application using sample medicine records without configuring Supabase.

## 🛠️ Technology Stack

| Technology | Purpose |
| --- | --- |
| HTML5 | Application structure |
| CSS3 | Styling and responsive interface |
| Vanilla JavaScript | Frontend functionality |
| Node.js | Backend runtime |
| Express.js | REST API |
| Supabase PostgreSQL | Medicine and facility database |
| PostGIS | Geographic and location-based queries |
| Leaflet | Interactive maps |
| OpenStreetMap | Geographic data and map tiles |
| Apify | NAFDAC Greenbook data ingestion |
| Groq | AI inference (Llama/GPT-OSS models) |
| PWA / Service Worker | Installation and offline app-shell caching |

## 🚀 Run It in 2 Minutes (Demo Mode)

Clone the repository and install the dependencies:

```bash
git clone <YOUR_REPOSITORY_URL>
cd kemist
npm install
```

Start the application:

```bash
npm start
```

Open:

```text
http://localhost:3000
```

With no Supabase keys configured, Kemist runs using 10 sample medicine records, clearly labelled **Demo data**.

The map also works in demo mode. Nearby places are retrieved live from OpenStreetMap and kept in memory.

### Running Locally

Always open the application through Express:

```bash
npm start
```

Or use development mode with automatic restart:

```bash
npm run dev
```

Visit:

```text
http://localhost:3000
```

The application must be served through Express because its asset URLs are root-absolute, including:

```text
/css/app.css
/js/app.js
/manifest.json
```

**Important:** Opening the application directly through `file://` or using Live Server at the project root will not work correctly. Stylesheets and scripts may return 404 errors, causing the page to render incorrectly, including unstyled SVG icons.

## 🗄️ Go Live With Your Own Database

To use your own Supabase database:

### 1. Create a Supabase project

Create a project at:

<https://supabase.com/>

Enable PostGIS if it is not already enabled.

### 2. Set up the database schema

Open the Supabase SQL Editor.

Paste the contents of:

```text
supabase/schema.sql
```

Run the SQL script to create the required tables and database structures.

Then run any incremental migration required by the features you enable, including `supabase/012_admin_facilities.sql` for the admin dashboard and facility registry.

### 3. Configure environment variables

Copy the example environment file:

```bash
cp .env.example .env
```

Fill in your Supabase credentials:

```env
SUPABASE_URL=your_supabase_project_url
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
```

**Optional: Enable AI Assistant (Groq)**

To enable the AI Assistant, add a Groq API key:

```env
GROQ_API_KEY=your_groq_api_key
# GROQ_MODEL=openai/gpt-oss-120b  (optional, default)
```

Get a key from [Groq Console](https://console.groq.com/keys). The default model is `openai/gpt-oss-120b` (Llama 3.3 70B was retired in Aug 2026).

Keep `GROQ_API_KEY` in the server's `.env` file or Vercel Environment Variables; never put the key in frontend code or commit it. The assistant retrieves NAFDAC registrations, clinical labels, safety alerts, and news headlines from the configured app database before asking Groq to answer. Answers must cite retrieved records; if the database has no matching evidence, the assistant abstains rather than answering from model knowledge. Nearby-facility searches use the Nearby page because chat does not receive a user's location.

Find Supabase credentials under:

**Supabase Dashboard → Project Settings → API**

The service-role key is strictly server-side.

Never put it inside the `public/` directory, expose it in frontend JavaScript, or commit `.env` to GitHub.

### 4. Load medicine data

Follow the NAFDAC data import instructions below.

### 5. Start Kemist

```bash
npm start
```

## 📥 Load NAFDAC Data (Apify Greenbook Actor)

Kemist supports importing NAFDAC Greenbook records through a community-maintained Apify Actor.

The application does not automatically scrape NAFDAC without a reviewed import process.

Before importing, confirm the source's current terms and permitted data reuse.

### 1. Configure Apify

Create an Apify account:

<https://apify.com/>

Open the Greenbook Actor:

<https://apify.com/a-g-d/ng-nafdac>

In your `.env` file, configure:

```env
APIFY_TOKEN=your_apify_token
APIFY_ACTOR_ID=username~actor-name
APIFY_INPUT={"maxItems":100}
```

Use the actual Actor ID from its Apify page. Check the Actor's **Input** tab for the correct input field names.

### 2. Perform a dry run first

```bash
npm run sync:drugs -- --dry
```

The dry run prints mapped records alongside their original source records.

If any field is incorrect or empty, adjust the field-name mapping lists at the top of:

```text
src/lib/nafdac.js
```

### 3. Import the records

Once the mapping is correct:

```bash
npm run sync:drugs
```

You can also import using a specific dataset ID:

```bash
npm run sync:drugs -- --dataset <id>
```

Or import a previously exported JSON file:

```bash
npm run sync:drugs -- --file export.json
```

Start with a small number of records and increase `maxItems` after confirming the imported data is correct.

### 4. Automated synchronization

The workflow:

```text
.github/workflows/sync.yml
```

is configured to synchronize NAFDAC records weekly and run the other data jobs on their own schedules. If an Apify run reports that all keys are out of quota, the workflow is correctly reporting exhausted Apify account credits; add available account capacity or wait for the quota to reset.

Add the four required secrets to your GitHub repository's Actions secrets according to the workflow configuration.

Every import preserves:

- Original source records in `source_records`.
- Import history in `sync_logs`.

This supports traceability, troubleshooting, and future data auditing.

## 🏥 Import Facilities and the 2024 National Registry

Run `supabase/012_admin_facilities.sql` in the Supabase SQL Editor after `supabase/schema.sql`. It adds structured facility city/state fields, registry storage, and exact dashboard aggregate functions.

Import the supplied Google Maps / Apify dataset (closed and unrelated listings are skipped; imported Google Maps entries are never marked verified):

```bash
npm run import:apify-facilities -- --dry
npm run import:apify-facilities
```

The importer reads `dataset_crawler-google-places_2026-12-07_11-56-39-838.json` by default. It writes matched records to `facilities`, keyed by their stable Maps ID, and retains city/state fields for dashboard filters and summaries.

The January 2024 PDF is a historical primary/secondary healthcare facility registry, not a standalone nationwide pharmacy list. The dedicated searchable page labels it as a 2024 snapshot and does not imply live licensing or map locations. It supports live-as-you-type search and filters for state, LGA, and facility level; however, this PDF does not provide structured LGA values, so LGA filtering needs a source that includes them. The importer keeps different facilities that share an HCP code by assigning each row a stable `record_key`. Install Poppler (`pdftotext`) before importing:

```bash
npm run import:healthcare-registry -- --dry
npm run import:healthcare-registry
```

The registry page is available at `/facility-registry/`. It uses `hcp_code` for repeat-safe imports and includes the Federal Capital Territory when parsing the three-letter FCT code. Install the same Supabase environment variables used by other import scripts before running imports.

## 🇳🇬 Official HFR synchronization

The current active-facility source is the Federal Ministry of Health's National Health Facility Registry (HFR). Request an API key at `https://hfr.fmohconnect.gov.ng/`, set `HFR_API_KEY`, and apply `supabase/013_hfr_registry.sql`.

```bash
npm run sync:hfr -- --dry --max-pages=2
npm run sync:hfr
```

The sync script reads hospitals/clinics, pharmacies, laboratories, and imaging facilities from the HFR v1 API, normalizes their states/LGAs/statuses/services/coordinates, and upserts them into `healthcare_registry` in Supabase. The public registry page serves Kemist's copy of this data; browser users never call HFR directly. The GitHub `sync-hfr` job runs weekly and can also be started from workflow dispatch.

## 🛠️ Admin Dashboard and GitHub Actions

The admin portal is available at `/admin/`. Configure `ADMIN_API_TOKEN` on the server. To show live workflow runs and failed job/step names, configure:

```env
GITHUB_REPOSITORY=mac-handel999/Kemist
GITHUB_TOKEN=<fine-grained token with Actions read-only access>
```

The GitHub token is server-only. The dashboard reads run status and links to the actual GitHub logs; it does not expose the token or proxy raw logs. Facility coverage refreshes the nationwide OSM cities/towns queue weekly and processes a bounded number of blocks each run. OSM place coverage is not exhaustive and imported/map listings still need independent licensing checks.

The admin portal's direct "trigger" shortcuts are intentionally unavailable until a real worker or GitHub Actions dispatch permission is configured; they report this instead of creating fake queued jobs.

## 🏗️ How Kemist Works

Kemist uses a database-centered architecture to collect, organize, and serve pharmaceutical and healthcare facility information.

```text
         External Data Sources
                  |
                  v
          Data Ingestion
                  |
                  v
        Normalization & Validation
                  |
                  v
          Supabase PostgreSQL
              + PostGIS
                  |
                  v
          Node.js / Express
                  |
          +-------+-------+
          |       |       |
          v       v       v
        Drugs  Facilities Reports
          |       |       |
          +-------+-------+
                  |
                  v
             Kemist PWA
```

### Medicine Lookup

The medicine API supports:

- Searching by medicine name, ingredient, company, and NRN.
- Typo-tolerant search.
- Checking available registration records.
- Retrieving individual medicine details.
- Finding other brands containing the same ingredient.

### Nearby Facility Discovery

The facility API uses geographic coordinates to find nearby healthcare facilities.

On the first visit to an area, Kemist retrieves pharmacies, hospitals, clinics, and laboratories from OpenStreetMap once per approximately 5 km grid cell.

Retrieved records are saved in the `facilities` table and served from the database afterward.

The maximum search radius is 5 km.

### Community Reporting

Users can submit medicine-related concerns through the reporting endpoint.

Reports are rate-limited and protected with a honeypot mechanism before being stored in the `reports` table.

Reports can be reviewed through the Supabase Dashboard.

## 🔌 API Endpoints

### Medicine API

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/drugs?q=` | Search medicines by name, ingredient, company, or NRN |
| GET | `/api/drugs/verify?nrn=` | Check available registration records |
| GET | `/api/drugs/:id` | Retrieve medicine details |
| GET | `/api/drugs/:id/similar` | Find other brands with the same ingredient |

### Healthcare Facility API

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/facilities/nearby?lat=&lng=&radius=&types=` | Retrieve nearby healthcare facilities |
| GET | `/api/registry/healthcare?q=&state=&lga=&service_level=&page=` | Search and filter the 2024 national healthcare registry |

Example:

```text
/api/facilities/nearby?lat=6.45&lng=3.39&radius=5000
```

### Community Reports API

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/reports` | Submit a community concern report |

## ⚠️ Safety Rules

Kemist includes important safety boundaries that must remain in place.

### 1. Registration Does Not Prove Authenticity

A registration-number match never means that a physical medicine pack is genuine.

Counterfeit products can copy valid NAFDAC registration numbers.

Kemist must never label a physical medicine pack "genuine" or "fake" based only on a database match.

The relevant wording is maintained in:

```text
src/routes/drugs.js
```

and the frontend interface.

For physical product authentication, users should be directed to NAFDAC's current official pack-authentication channels.

NAFDAC Greenbook:

<https://greenbook.nafdac.gov.ng/>

### 2. Not Found Does Not Mean Unregistered

When a medicine is not found, Kemist should say:

**"Not in our copy."**

It should direct users to the official NAFDAC Greenbook for further checking.

An absent record in Kemist's database is not proof that a medicine is unregistered.

### 3. Facility Verification

Facility information retrieved from OpenStreetMap may be inaccurate or outdated.

No facility should be marked as verified until a human administrator has checked its current licence and relevant details.

Verification status is maintained through:

```text
facilities.is_verified
```

### 4. Medical Disclaimer

Kemist is an informational platform and is not medical advice.

It does not replace professional medical consultation, diagnosis, or treatment.

Users should consult qualified healthcare professionals before making medical decisions.

## 🔐 Security and Data Protection

Kemist should follow appropriate security and privacy practices:

- Keep Supabase service-role credentials exclusively on the backend.
- Never expose database secrets in frontend JavaScript.
- Use restrictive Supabase Row Level Security (RLS) policies.
- Validate and sanitize incoming API requests.
- Apply rate limiting and abuse protection.
- Use HTTPS in production.
- Protect community reports and administrative operations.
- Avoid collecting patient diagnoses or unnecessary sensitive health information.

The legal basis for processing personal data must be reviewed under the Nigeria Data Protection Act.

## 🚧 Before You Launch Publicly

The following should be reviewed and completed before a public production launch:

- [ ] Confirm NAFDAC's terms for storing and republishing Greenbook data.
- [ ] Review the community-maintained Apify Actor and its data extraction behaviour.
- [ ] Confirm the emergency number used in `public/js/app.js` (currently 112) before publishing.
- [ ] Confirm NAFDAC's current pack-verification channels.
- [ ] Use a dedicated map tile provider for production traffic instead of relying on the public OpenStreetMap tile server.
- [ ] Confirm tile-provider usage limits, attribution, and licensing requirements.
- [ ] Self-host Leaflet and fonts where appropriate, including Subresource Integrity (SRI) where applicable.
- [ ] Deploy over HTTPS because browser geolocation requires a secure context.
- [ ] Add an administrative interface for reviewing reports.
- [ ] Add facility claim and manual verification workflows.
- [ ] Add automated tests.
- [ ] Implement monitoring, logging, and database backups.
- [ ] Review Nigeria Data Protection Act obligations for community reports.
- [ ] Configure restrictive Supabase RLS policies.
- [ ] Ensure all credentials remain server-side.

## 🐛 Troubleshooting

### 1. Styles, scripts, or map misbehave after updating

An old service worker may still be controlling the page.

Open browser DevTools:

1. Go to **Application → Service Workers**.
2. Select **Unregister**.
3. Open **Storage → Clear site data**.
4. Reload the application.

The service worker only handles same-origin requests. CDN scripts and fonts are loaded directly by the browser.

### 2. Map tiles fail to load

Check that the tile host is included in the Content Security Policy (`img-src`) configuration.

Kemist now uses a multi-provider tile fallback chain (configured → CARTO → OpenStreetMap) with automatic switching on repeated errors. If you provide a custom `MAP_TILE_URL`, it will be tried first. Geoapify tiles are used when `GEOAPIFY_API_KEY` is set and no `MAP_TILE_URL` is provided.

Configure custom tiles if needed:

```env
MAP_TILE_URL=https://tile.openstreetmap.org/{z}/{x}/{y}.png
MAP_TILE_ATTRIBUTION=&copy; OpenStreetMap contributors
```

Geoapify (tiles + place search) can be enabled with:

```env
GEOAPIFY_API_KEY=your_geoapify_key
NOMINATIM_EMAIL=you@example.com
```

Restart the server after updating `.env`.

The public OpenStreetMap tile server is intended for light use and is not a guaranteed production tile-hosting service.

For production, consider a dedicated provider such as:

- [Geoapify](https://www.geoapify.com/)
- [MapTiler](https://www.maptiler.com/)
- [Stadia Maps](https://stadiamaps.com/)

### Geofencing (Nearby Page)

Kemist includes an optional foreground-only geofencing feature on the Nearby page. When enabled, it monitors your location (with consent) and shows toast notifications when you enter or exit a 300 m / 400 m hysteresis zone around pharmacies and hospitals in Nigeria.

Configure geofencing behavior:

```env
GEOFENCE_ENTER_RADIUS=300
GEOFENCE_EXIT_RADIUS=400
GEOFENCE_COOLDOWN_MINUTES=30
GEOFENCE_MIN_ACCURACY=150
GEOFENCE_THROTTLE_MS=15000
```

- `GEOFENCE_ENTER_RADIUS`: Distance in meters to trigger an "enter" notification (default 300)
- `GEOFENCE_EXIT_RADIUS`: Distance in meters to trigger an "exit" notification with hysteresis (default 400)
- `GEOFENCE_COOLDOWN_MINUTES`: Cooldown per zone before another notification (default 30)
- `GEOFENCE_MIN_ACCURACY`: Maximum GPS accuracy in meters to accept a fix (default 150)
- `GEOFENCE_THROTTLE_MS`: Minimum time between position checks (default 15000)

The feature is opt-in (user consent required), runs only while the Nearby page is visible (pauses when tab is hidden), and only works within Nigeria's bounding box. No background tracking or persistent location storage occurs.

### 3. `/api/meta` returns 500

This may indicate missing Supabase tables, incorrect credentials, or a connectivity problem.

First, run:

```text
supabase/schema.sql
```

in the Supabase SQL Editor.

Then verify:

```env
SUPABASE_URL=your_supabase_project_url
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
```

Also check your internet connection and whether your Supabase project is reachable.

### 4. Port 3000 is already in use

If you see:

```text
Error: listen EADDRINUSE: address already in use :::3000
```

another process is already using port 3000.

Find the process:

```bash
sudo lsof -i :3000
```

Terminate the process using its actual PID:

```bash
kill <PID>
```

Then restart:

```bash
npm run dev
```

### 5. Demo mode

If no Supabase credentials are configured, Kemist uses 10 sample medicine records.

The application displays a **Demo data** banner to distinguish sample records from real pharmaceutical data.

The map still works using live OpenStreetMap facility data, with retrieved places kept in memory.

## 🌐 Deploy to Vercel

Kemist includes a `vercel.json` configuration for seamless deployment to Vercel.

### 1. Push to GitHub

Ensure your code is committed and pushed to a GitHub repository.

### 2. Import to Vercel

1. Go to [Vercel Dashboard](https://vercel.com/dashboard)
2. Click **Add New... → Project**
3. Import your GitHub repository
4. Vercel will auto-detect the Node.js configuration

### 3. Configure Environment Variables

In the Vercel project settings, add the following environment variables:

**Required:**
- `SUPABASE_URL` — Your Supabase project URL
- `SUPABASE_SERVICE_ROLE_KEY` — Your Supabase service role key (server-side only)

**Optional (for AI Assistant):**
- `GROQ_API_KEY` — Your Groq API key from [Groq Console](https://console.groq.com/keys)
- `GROQ_MODEL` — (Optional) Model to use, default: `openai/gpt-oss-120b`

**Optional (for map tiles):**
- `MAP_TILE_URL` — Custom tile URL template (e.g., `https://tile.openstreetmap.org/{z}/{x}/{y}.png`)
- `MAP_TILE_ATTRIBUTION` — Attribution text (e.g., `© OpenStreetMap contributors`)
- `GEOAPIFY_API_KEY` — Enable Geoapify tiles and place search
- `NOMINATIM_EMAIL` — Required for Nominatim usage with Geoapify

**Optional (for geofencing on Nearby page):**
- `GEOFENCE_ENTER_RADIUS=300`
- `GEOFENCE_EXIT_RADIUS=400`
- `GEOFENCE_COOLDOWN_MINUTES=30`
- `GEOFENCE_MIN_ACCURACY=150`
- `GEOFENCE_THROTTLE_MS=15000`

**Optional (for data import automation):**
- `APIFY_TOKEN` — Apify token for NAFDAC data sync
- `APIFY_ACTOR_ID` — Actor ID (format: `username~actor-name`)
- `APIFY_INPUT` — JSON input for the actor (e.g., `{"maxItems":100}`)
- `SERPAPI_API_KEY` — SerpApi key for Google Maps listings
- `OPENFDA_API_KEY` — openFDA API key for US drug labels

### 4. Deploy

Click **Deploy**. Vercel will build and deploy your application.

### 5. Post-Deploy Verification

After deployment, verify:

1. **Health endpoint**: `https://your-app.vercel.app/api/health` returns `{"status":"ok"}`
2. **AI Assistant**: Visit `/ai` and test a query like "What is paracetamol used for?"
3. **Clinical Library**: Visit `/library` and verify ingredients load
4. **Nearby page**: Visit `/nearby` and verify map loads with tile fallback

### Notes

- **TRUST_PROXY**: Set `TRUST_PROXY=1` in Vercel environment variables so rate limits see real client IPs behind Vercel's proxy.
- **Static assets**: The `vercel.json` includes `public/**` for static file serving.
- **Function timeout**: The default Vercel function timeout (10s on Hobby, 60s on Pro) applies to API routes. Groq streaming requests have a 40s internal timeout.

## 🔮 Next Development Phases

Kemist is being developed progressively.

Planned improvements include:

### Pharmacy and Healthcare Facility Management

- Pharmacy and clinic accounts.
- Facility ownership and listing claims.
- Facility verification and licence checks.
- Administrative facility management.

### Pharmaceutical Database Expansion

- Medicine product images.
- Medicine price observations.
- Expanded clinical information.
- Improved medicine matching and search.
- More comprehensive pharmaceutical data coverage.

### AI-Powered Features (Implemented)

The **AI Assistant** is now live at `/ai`. It uses retrieval-augmented generation (RAG) over Kemist's structured pharmaceutical database with Groq for inference.

Features:
- **Medicine registration checks** — Verify NAFDAC registration numbers
- **Safety alerts** — NAFDAC warnings about fake/substandard medicines
- **Drug information** — US FDA label info (indications, warnings, side effects, interactions)
- **Nearby facilities** — Search from the Nearby page; chat does not receive location data
- **Streaming responses** — Real-time token streaming with blinking caret
- **Source citations** — Clickable [S1], [S2] badges linking to sources
- **Emergency detection** — Auto-detects urgent symptoms, shows 112 emergency banner
- **Chat history** — LocalStorage persistence (50 chats), sidebar with search
- **Markdown rendering** — Safe rendering with code blocks, tables, lists
- **Accessibility** — ARIA live regions, keyboard nav, reduced-motion, AA contrast

Configuration:
```env
GROQ_API_KEY=your_groq_api_key
# GROQ_MODEL=openai/gpt-oss-120b  (default)
```

The assistant uses a retrieval pipeline (NAFDAC drugs, labels, alerts, news, DailyMed, openFDA) with [S1]-style citations. Without a Groq key, it falls back to retrieval-only mode listing matching records.

Future enhancements may include multimodal input, voice, and expanded clinical reasoning.

## 🤝 Contributions

Contributions, suggestions, bug reports, and ideas are welcome.

To contribute:

1. Fork the repository.
2. Create a feature branch.
3. Make your changes.
4. Test your implementation.
5. Submit a pull request with a clear description.

## 📄 License

Kemist is intended to use the **Apache License 2.0**.

See the `LICENSE` file in the repository for the complete licence terms.

The software licence does not automatically grant redistribution rights for third-party pharmaceutical records, images, or other externally sourced data. Individual source licences and usage restrictions must be respected.

---

**Kemist** — Making pharmaceutical information and healthcare discovery more accessible in Nigeria.
