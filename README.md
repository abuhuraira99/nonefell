<p align="center">
  <img src="docs/images/head.webp" alt="Seven orders hang under the step where they stopped. 193 threads go on to the far end." width="100%">
</p>

<h1 align="center">Nonefell</h1>

<p align="center">
  Find the records your automation lost while every run said success.<br>
  Follows n8n, Make and Zapier flows from start to end, names the step and the cause, and puts back only what is missing.
</p>

<p align="center">
  <img alt="Licence: AGPL 3.0" src="https://img.shields.io/badge/licence-AGPL--3.0-0a2a66">
  <img alt="Node 24 or newer" src="https://img.shields.io/badge/node-24%2B-1d6ff2">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-6-1d6ff2">
  <img alt="Checks" src="https://github.com/abuhuraira99/nonefell/actions/workflows/check.yml/badge.svg">
</p>

An automation can finish without an error and still lose an order. A filter lets nothing through, a service answers "OK" with an error inside, or a lookup finds nobody, and the run log says success. Usually a customer notices first.

![An order log full of successes turns into threads. Seven of them fall at one step, and the reason stands beside them.](docs/images/carry.webp)

## Try it

In your browser, with nothing to install: <https://nonefell.pages.dev>. The first page and the [weak spot check](https://nonefell.pages.dev/check/) work there. A workflow file you drop in stays in your browser.

The control room holds the keys to your systems, so it only runs on your own machine. You need Node 24. There is nothing else to install: no Docker, no database server, no account.

```bash
git clone https://github.com/abuhuraira99/nonefell
cd nonefell
npm install
npm run demo
```

Open <http://localhost:5203>. The first page follows an invented week of orders with the real engine, in your browser. The control room is at `/app/`, and the terminal prints the sign-in for the demo. One of its shops has just lost seven orders.

To use it on your own flows, run `npm start` and open the address it prints. [.env.example](.env.example) lists the settings, and all of them are optional.

## How it follows a record

1. **It reads both ends.** The shop knows how many orders came in. The ledger, the sheet and the mail log know what arrived. The run log alone can't show what is missing.
2. **You agree on one sentence.** "Every paid order makes one invoice, one row and one email within 10 minutes, with the same total." Nonefell drafts it from three weeks of your records and shows what each part is based on.
3. **It walks the way of each lost record** through the run log, item by item, to the step where the trail ends.
4. **It compares the lost with the landed.** "7 of 7 have `contact_email` instead of `email`, none of the others do." If somebody changed the flow just before the first one fell, the change is shown.
5. **It makes only what is missing.** You see every message first, and only what you saw is sent. Each place is looked at again right before, and read back after.
6. **It tells you what to change**, and keeps the flow on the list until somebody does. Putting orders back doesn't mend the flow.

|                                                                                                                     |                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| ![The control room lists two flows that need somebody, each with its machines and what fell](docs/images/desk.webp) | ![Seven of seven lost orders share a renamed field, none of the others do](docs/images/incident.webp) |
| ![The way of one order: it reached the second step and stopped there](docs/images/record.webp)                      | ![Orders on their way home, one after another](docs/images/going.webp)                                |

More: [the promise](docs/promise.md), [matching](docs/matching.md), [causes](docs/causes.md), [putting back](docs/replay.md).

## Results

Two sets of failures were run in a real n8n 2.49.9. In all of them every run said success. The author of the engine built it on the first set. The second was designed separately and stayed sealed until the engine was finished, then scored once.

|                                     | Sealed, scored once | The engine was built on these |
| ----------------------------------- | ------------------: | ----------------------------: |
| Failures noticed                    |            14 of 15 |                      26 of 26 |
| Lost records found                  |          315 of 347 |                    802 of 802 |
| Healthy records reported by mistake |          0 of 1,425 |                    4 of 2,675 |
| **Right step named**                |        **11 of 15** |                      26 of 26 |
| **Right cause named**               |         **7 of 15** |                      26 of 26 |
| Noticed by n8n's own error workflow |                   0 |                             0 |

It notices well. It names the right cause of a failure it has never met about half the time, and that is its weakest part. One failure was missed completely: orders came 15 seconds late, and the promise allowed a minute. [Every case, and where other tools are better](docs/measured/lab.md).

Putting back was tested with 12,000 invented orders while the power kept failing: 10,153 cuts, nothing made twice, nothing reported as done that wasn't there. In 3,213 cases nobody could say whether a message had arrived, so it stopped and asked a person. [How that was measured](docs/measured/replay.md).

Following 100,000 records a day takes about 1% of one processor core in the fullest hour, and the page of such a day answers in a quarter of a second. [Speed](docs/measured/speed.md). The first page works after 2.1 seconds on a line of 1 Mbit/s with an empty cache, 2.5 in the slowest of five visits. [First load](docs/measured/first-load.md).

## The study

2,376 workflows that people published under an open licence were checked for places where a record can vanish while the run says success. In 65% of them the checker reported at least one. In 24% nobody looks at an answer that may hold an error, and 22% have a step that hides its errors and goes on.

The checker isn't always right, so it was scored against 210 workflows labelled by a separate automated reading, 60 of which came after its rules were final. Warnings about hidden errors were right 13 of 13 times. Warnings about code that swallows an error were right 3 of 6 times.

[Method, figures and the list of repositories](docs/study.md)

## Weak spots in a workflow you already have

Drop an exported n8n or Make file on `/check/`. You see every place where a record can vanish without an error, with the setting that would prevent it, and you get a handover page for the client. The file stays in your browser, and the page works without a connection.

![A workflow with twelve places where something could fall](docs/images/check.webp)

## What it can read

|                           | Reads                                                         | Puts back | Tried on                  |
| ------------------------- | ------------------------------------------------------------- | --------- | ------------------------- |
| n8n                       | flows, versions, every item of a run                          |           | a real n8n 2.49.9         |
| Make                      | scenarios, runs without their records                         |           | a stand-in only           |
| Zapier                    | no run log exists to read. It sees what is missing, not where |           | a stand-in only           |
| Any JSON address          | yes                                                           | yes       | real servers in the lab   |
| Google Sheets             | yes                                                           | yes       | a live test sheet         |
| HubSpot                   | yes                                                           | yes       | a live test account       |
| Shopify                   | orders                                                        | never     | a live dev shop           |
| Postgres                  | yes                                                           | yes       | the real engine, embedded |
| Airtable                  | yes                                                           | yes       | a stand-in only           |
| Files and inbox addresses | yes                                                           | never     | real                      |

[Adding a connector](docs/connectors.md) takes one file.

## How it is built

```mermaid
flowchart LR
  shop[Where records start] --> watch
  runs[Run log and workflow] --> watch
  far[Where they arrive] --> watch
  watch[Reads every minute] --> prints[Values become prints]
  prints --> match[Match both ends]
  match --> judge[Judge against the promise]
  judge -->|landed| rest[Nothing to do]
  judge -->|missing, late, doubled, changed| cause[Step, cause, change]
  cause --> person{A person decides}
  person -->|put back| look[Look again, send once, read back]
  look --> far
```

TypeScript throughout. The engine is a pure package that knows no clock, network or storage, so the same code runs in the browser demo and in the service. One Node process, one SQLite file per client. Preact and Canvas for the pages.

| Folder                                       | What it is                                                       |
| -------------------------------------------- | ---------------------------------------------------------------- |
| [`packages/flowmap`](packages/flowmap)       | reads workflow files, finds weak spots, writes the handover page |
| [`packages/engine`](packages/engine)         | promise, matching, causes, plan for putting back                 |
| [`packages/connectors`](packages/connectors) | the places it can read, behind one contract                      |
| [`packages/service`](packages/service)       | watching, storage, permissions, alerts, reports                  |
| [`packages/world`](packages/world)           | the invented shops of the demo                                   |
| [`apps/web`](apps/web)                       | the public pages and the control room                            |
| [`lab`](lab)                                 | 41 recorded failures from a real n8n                             |

[Architecture and data model](docs/architecture.md), [decisions](docs/decisions/README.md), [design](DESIGN.md).

## What it keeps about people

Prints. An email address is stored as a keyed code that can be compared and not read. You choose which fields stay readable. Every client has a database file and keys of its own, and writing needs a key that you give separately. [Privacy](docs/privacy.md).

## Limits

- It needs a start and an end that can be read. If nothing knows how many records there should have been, nothing can be missing.
- It isn't instant. It waits until the promised time is over and looks a second time.
- A run that fails belongs to n8n's error workflow, which tells you within a second. Use both.
- If the flow makes a record in the second between the look and the send, two can exist. A unique field at the far end prevents that.
- It never edits a workflow. It shows what to change.

**Not tested yet:** Make, Zapier and Airtable on live accounts. n8n 3. Alerts by email, Slack and WhatsApp to a real inbox. More than one person using it for real work.

## Contributing

A failure it misses is the most useful thing you can send. [CONTRIBUTING.md](CONTRIBUTING.md) has the set-up, [SECURITY.md](SECURITY.md) the private way to report a problem.

## Licence

[AGPL 3.0](LICENSE). Made by Abu Huraira.

n8n, Make, Zapier, Google Sheets, HubSpot, Shopify and Airtable are trademarks of their owners. The names say what Nonefell reads. None of these companies is behind it or has approved it.
