# SmartLedger AI

**WhatsApp messages in. Accountant-checked books out.**

Built for the TCC Hackathon 2026 (theme: *Solve Local Problems with Global Solutions*).

- Live demo: `https://smartledgerai.netlify.app.`
- Demo video: `[ADD YOUR PUBLIC VIDEO LINK HERE]`

## Team

- Ekeng Henshaw, founder of SmartLedger Consulting, Calabar (solo entry; accountant, builder and presenter)

## The problem

Small traders in Calabar and across Nigeria sell all day but cannot say whether they made a profit. Their records live in memory, notebooks and WhatsApp messages. Turning those into accounts needs skill, time and money. Nigeria's tax reforms, effective 1 January 2026, make records matter more: small companies keep zero company income tax only while they can show turnover and asset limits, and exempt companies must still file returns.

My own bookkeeping clients pay ₦15,000 a month for me to do this by hand from their WhatsApp logs. That does not scale and most owners cannot afford it.

## What it does

1. **Capture.** The owner pastes a WhatsApp chat, uploads an export, types a line, or speaks a voice note (Chrome or Edge). English and Nigerian Pidgin both work: `I don sell pap 12,500 cash`, `Emeka collect 2 bags rice 80k, e no pay`, `Mama Joy don pay 50k`.
2. **Understand.** Each message becomes a structured entry: type (cash sale, credit sale, debt payment, expense, stock purchase, drawings, capital), customer, item, category, cash or bank, amount. Amount shorthand such as `45k`, `1.2m` and `₦12,500` is read, and `3 bags 45k each` is multiplied.
3. **Owner review.** Anything unclear is held out of the books until the owner confirms it, for example *is ₦15,000 the total for 2 tins or the price of each?*
4. **Accountant review.** Unusual entries are queued for a named accountant to approve or reject: possible duplicates, amounts far above normal (typing errors), customer payments larger than the debt on record, and cash going negative.
5. **Reports.** Double-entry journal, income statement, balance sheet, debtors list and cash movement, with a "Reviewed by" stamp once everything is confirmed. Download as Excel or print to PDF.

## Run it

No build step and no server code. Open `index.html` in a browser, or:

```
npm start        # serves the folder locally
npm test         # runs the unit tests (Node 18+)
```

Click **Load sample week** on the Capture tab to try it with a made-up trader's week.

Deploy: drag the folder onto Netlify, or enable GitHub Pages on this repo.

## How it is built

```
index.html          page structure
css/style.css       styling
js/parser.js        message understanding (English and Pidgin rules), no dependencies
js/ledger.js        double-entry journal, review flags, financial statements
js/app.js           user interface, voice input, Excel export
js/sample.js        sample week of messages for demos
tests/core.test.js  unit tests for parser and ledger
```

- Parser and ledger are plain functions with no browser dependency, so they are tested in Node and can later move to a server.
- All data stays in the browser (localStorage). Nothing is uploaded, which keeps financial data private by default.
- Excel export uses SheetJS from a CDN; if it cannot load, a CSV is downloaded instead.

## Honest scope

- The message understanding is **rule-based**, not a large language model. It handles the common ways traders write, and flags what it is unsure of instead of guessing. Replacing or backing it with a language model, plus photo receipts and WhatsApp Business API delivery, is the next step.
- The accountant review is a workflow in the app. It does not make the reports audited accounts.
- Purchases are treated as cost of sales and closing stock is not valued.
- Voice notes use the browser's built-in speech recognition and need internet.

## Built during the sprint

All of the code in this repository was written during the hackathon sprint (14 to 16 December 2026). It is a new project. I did not reuse code from earlier work. SmartLedger Consulting's earlier tools (an Excel bookkeeping workbook and a Business Health Check web app) are separate and not part of this submission.

## AI tools used

- **Claude (Anthropic)**: wrote the application code, the unit tests and this README from my specification; I defined the product, the accounting rules, the review workflow and the sample data, and checked the output.
- **Browser speech recognition (Web Speech API)**: turns spoken voice notes into text.

## Test results

`npm test` runs 10 tests, including one that parses the sample chat and checks that the trial balance and balance sheet both balance, and that the duplicate, oversized-amount and over-payment flags fire.

## Next steps

1. Language-model extraction for messier messages and local languages, with the current rules as a safety net.
2. Receipt photo reading.
3. WhatsApp Business delivery so owners never open a web page.
4. Accounts for the accountant to review many clients in one place.
5. Hire an AI automation engineer, then pilot with 20 paying businesses in Calabar.

## Licence

MIT
