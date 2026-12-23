# SmallAsk

Before you sign with a big UK customer, see whether your cash survives their payment habits, and what to ask for if it doesn't.

A static web app. No login, no server, no keys. What you type stays in your browser.

## Run it

Needs Node 24.

```sh
cd app
npm ci
npm run build && npm run preview   # http://localhost:4179
npm test                           # calculations and wording
npm run e2e                        # real browser: input errors, keyboard, phone width, accessibility (needs Chrome)
```

## Rebuild the data

```sh
data/refresh.sh              # from the saved GOV.UK export
data/refresh.sh --download   # from a fresh one
```

One command cleans the export, picks the example companies, checks each company's filing against its next one, and compares the app with a separate Python program on 1,000 random contracts. The export is about 105 MB. A fresh one changes the numbers.

## Where things are

| Path | What |
|---|---|
| `app/src/engine.js` | Weekly balance and the search for an ask. Whole pence only |
| `app/src/text.js` | Every sentence that depends on a result, including the email |
| `app/src/cases.js` | Worked examples with expected answers |
| `data/build.py`, `data/backtest.py` | Filings to `companies.json` and `backtest.json` |
| `data/check_engine.py` | The separate check, written from the rules without reading the app |

## Licences

Code: MIT. Data: contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/), from [GOV.UK payment practices reports](https://check-payment-practices.service.gov.uk/export/). Not affiliated with or endorsed by the UK government.

uFuzzy (MIT), Hanken Grotesk and Newsreader (SIL OFL 1.1), Vite (MIT), pandas (BSD-3-Clause), Playwright (Apache-2.0), axe-core for Playwright (MPL-2.0), all unmodified.

An educational prototype, not financial or legal advice. Built with substantial AI assistance.
