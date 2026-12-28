# Contributing

Thank you for looking. Small, focused changes are the easiest to take.

## Set up

You need Node 24. Nothing else: no Docker, no database server.

```bash
npm install
npm run check          # lint, types and tests
npm run demo           # the control room with invented shops
npx playwright install chromium
npm run test:browser   # the main journeys, accessibility and shapes
```

`npm run dev` serves the pages on their own while you work on them. It passes calls to `/api` on to a service on port 5203.

## What helps most

- **A failure it misses.** The engine names the right cause of a failure it has never met about half the time. A small workflow that loses a record without an error is worth more than a patch. [lab/README.md](lab/README.md) says how to add one.
- **A connector.** One file and one entry in the contract tests. [docs/connectors.md](docs/connectors.md) says how.
- **A weak spot rule** that is right too rarely. [docs/study.md](docs/study.md) has the figures.

## Rules for the code

- `flowmap`, `engine` and `world` know no clock, network or storage. The linter checks it.
- Anything that sends must be safe to stop at any line and start again. If you touch `put-back.ts`, run `node scripts/replay-storm.ts`.
- When something can't be known, say so. Don't guess, and don't send.
- Never put a real customer, key or address in a test, a fixture or an issue.
- Words in the app are for the owner of a shop. "7 orders didn't arrive" is right, "7 null executions" isn't.
- Shapes stay soft and there are two colours and white. `npm run test:browser` measures it.

Your contribution is published under the AGPL 3.0, like the rest.
