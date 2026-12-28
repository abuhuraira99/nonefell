# The lab

Workflows that lose records in a real n8n while every run says success, and what n8n and the far ends had to say about them.

| File                    | What it does                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| `n8n.ts`                | Starts and stops a local n8n with its own folder, and talks to its API                            |
| `bench.ts`              | The shop, the ledger, the sheet and the mail service, small servers that can be told to misbehave |
| `build.ts`              | Short helpers for writing a workflow                                                              |
| `cases.ts`              | 26 failures the engine was built on                                                               |
| `sealed/cases.ts`       | 15 failures designed separately. `sealed/ANSWERS.md` explains them                                |
| `capture.ts`, `run.ts`  | Run each case twice, broken and healthy, and record everything                                    |
| `fixtures`              | The recordings, compressed                                                                        |
| `score.ts`, `report.ts` | Judge the recordings with today's engine                                                          |
| `tables.ts`             | Write [docs/measured/lab.md](../docs/measured/lab.md) from the scores                             |
| `journey.ts`            | One whole story: connect, break the flow, notice, put back, count                                 |
| `live.ts`               | Try the connectors on test accounts of your own                                                   |

`npm test` judges the recordings again on every change and needs no n8n.

## Running it with a real n8n

n8n isn't part of this repository. Install it once into a folder that git ignores:

```bash
npm install --prefix local/n8n n8n@2.49.9
node lab/journey.ts
node lab/run.ts               # all cases, about 25 minutes
node lab/run.ts new-form      # only this one
```

It uses the ports 5204 to 5206 and keeps its data in `local`.

## Adding a failure

1. Write a case in `cases.ts`. It needs a workflow, the moment something changes, and the orders that should be hit.
2. Check in n8n that every run says success. If a run fails, n8n's own error workflow is the better tool.
3. Run `node lab/run.ts your-case`, then `node scripts/pack-lab.ts`.
4. Run `node lab/report.ts own`. Write down what it says, also if it is wrong.

`docs/measured/sealed.json` holds the first score of the sealed cases. It is never written again.
