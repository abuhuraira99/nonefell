# Connectors

A connector is one file that knows how to list the rows of one kind of place. All of them pass the same tests, in `packages/connectors/test/contract.test.ts`.

## What there is

| Place                 | Reads | Puts back | Repeat protection               | Tried against            |
| --------------------- | ----- | --------- | ------------------------------- | ------------------------ |
| Any JSON address      | yes   | yes       | your repeat header, or a search | Real servers in the lab  |
| Postgres              | yes   | yes       | unique index                    | The real engine (PGlite) |
| Google Sheets         | yes   | yes       | searched first                  | A live test sheet        |
| HubSpot               | yes   | yes       | unique property                 | A live test account      |
| Airtable              | yes   | yes       | unique field                    | A stand-in               |
| Shopify orders        | yes   | never     | none needed                     | A live dev shop          |
| File or inbox address | yes   | never     | none needed                     | Real                     |

| Platform | Reads                                                     | Tried against     |
| -------- | --------------------------------------------------------- | ----------------- |
| n8n      | flows, versions, runs with every item                     | A real n8n 2.49.9 |
| Make     | scenarios, blueprints, runs without their records         | A stand-in        |
| Zapier   | nothing directly. Watch both ends, and add a receipt step | A stand-in        |

"Stand-in" means a small copy written from the documentation. The app says so beside the connector.

## Zapier: the receipt step

1. In Nonefell, add a place of the kind "File or inbox address". You get an address.
2. At the end of your Zap, add "Webhooks by Zapier" with a POST to that address, as JSON.
3. Fill in the data fields yourself, with the order number at least. If you leave them empty, Zapier sends everything from the step before.

A receipt proves that the Zap reached its last step. It doesn't prove that the row is in the sheet. Connect the sheet for that.

## Adding one

Copy `ends/airtable.ts`. You need:

- `settings`: what a person fills in. Mark keys as `secret`, and keep the key for writing separate.
- `list`: one page of rows since a moment. Return `cursor` while there is more. Return `readThrough` on the last page only, and only for the time up to which everything was really read. If the service needs a while to show new rows, take that off.
- `find`: one row by a field, or `null`. Throw if you can't know.
- `send`: return `{ ok: false }` for a clear no. Throw `Trouble` for silence, 5xx and 429, because then nobody knows whether it was done.
- `protection`: be honest about what stops a repeat.

Then write a stand-in in `test/stand-ins.ts` and add it to the list at the top of the contract tests.

Nonefell keeps some distance: calls to one host are spaced out, never run side by side, stop when the host asks for a pause, and have a daily limit. The numbers are in `polite.ts`.
