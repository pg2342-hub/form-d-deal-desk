-- Days whose EDGAR daily index has been read.
CREATE TABLE IF NOT EXISTS days (
  day TEXT PRIMARY KEY,          -- YYYY-MM-DD
  form_d_rows INTEGER NOT NULL,  -- Form D + D/A rows in that day's index
  fetched_at TEXT NOT NULL
);

-- One row per Form D notice. status: queued -> parsed | failed.
CREATE TABLE IF NOT EXISTS filings (
  accession TEXT PRIMARY KEY,
  cik TEXT NOT NULL,
  form TEXT NOT NULL,
  company TEXT NOT NULL,
  filed_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  tries INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  data TEXT,                     -- parsed FormD as JSON
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS filings_status ON filings(status, filed_date);
CREATE INDEX IF NOT EXISTS filings_filed ON filings(filed_date);
