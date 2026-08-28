# MPHC Case Status Scraper

A web scraping tool that extracts case information from the Madhya Pradesh High Court
case-status portal (**https://mphc.gov.in/case-status**).

Given a **case type**, **case number** and **year** (e.g. `WP / 1234 / 2026`), the tool
searches the court portal, fetches the full case record and extracts these nine sections:

1. Details
2. Connected
3. Listing
4. I.A.
5. Document
6. Notice
7. Judgment/Order
8. Adjustment
9. Mention Memo

A single **"Download All (ZIP)"** button downloads everything that was scraped
(structured JSON + HTML + plain text for every section, plus linked documents such as PDFs).

## Features

- Web UI to enter case type / number / year and search.
- Automatic detection of the data backend:
  - **MPHC Portal** (`mphc.gov.in`, or `portal.mphc.gov.in` as alternate host).
  - **eCourts HC Services** (`hcservices.ecourts.gov.in`) used as a fallback when the
    MPHC portal is unreachable.
- CAPTCHA support: the image is shown in the UI; enter the text when the court server
  requests it (required by the eCourts backend, and by the portal on later pages).
- Parses every section into structured tables plus a plain-text and HTML snapshot.
- **Download All (ZIP)** bundle containing:
  - `case-summary.json` – overview of all sections
  - `full-report.html` / `full-report.txt` – the complete report
  - `sections/01-Details.json|html|txt` … `09-Mention_Memo.*` – one file set per section
  - `linked-files.json` – URLs of documents found on the page (e.g. judgments, orders)
- Linked PDFs/documents remain clickable in the UI and are listed for download.

## Requirements

- Node.js 18+ (tested with Node 22).

## Install & Run

```bash
# Install dependencies
npm install

# Start the server
npm start
```

Open http://localhost:4000 in a browser.

### Configuration (environment variables)

| Variable         | Default                        | Description                          |
|------------------|--------------------------------|--------------------------------------|
| `PORT`           | `4000`                         | Web server port                      |
| `HOST`           | `0.0.0.0`                      | Bind address                         |
| `MPHC_BASE_URL`  | `https://mphc.gov.in`          | Primary case-status host             |

The data source can also be changed in the web UI under **Advanced**.

## Usage

1. Select the **Case Type** (e.g. `WP - WRIT PETITION`), enter the **Case Number**
   (e.g. `1234`) and the **Year** (e.g. `2026`).
2. If a captcha is shown, type the text into the captcha box.
3. Click **Search Case**.
4. If multiple matching cases are returned, click **View Details** on the right one.
5. Use **Download All (ZIP)** to download everything that was scraped.

## Project layout

```
server.js               Express server + ZIP download
lib/http.js             Cookie-aware HTTP client
lib/config.js           Configuration
scrapers/
  index.js              Backend auto-detection
  mphc-portal.js        MPHC portal scraper (primary target)
  ecourts.js            eCourts HC Services fallback scraper
  parser.js             Section/table/file extraction
data/case-types.json    Fallback case type list for the MPHC portal
public/                 Frontend (HTML/CSS/JS)
test/
  mock-portal.js        Local mock of the MPHC portal (for offline development)
  fixtures/             Captured portal HTML used by the mock
```

## Notes

- The court portals are only reachable from within India for most networks; from outside
  India the tool automatically falls back to the eCourts backend (which is also captcha
  protected).
- Some court sites rate-limit repeated searches. If you see "Access Limit Exceeded", wait
  a little while and retry.
- This tool only reads publicly available court data.
