# The two ends: reading and writing

Read on 28 December 2026.

## Summary

| System        | Changed since a time    | Page size   | Read-only scope           | Main limit                                  | Repeat protection on writes       |
| ------------- | ----------------------- | ----------- | ------------------------- | ------------------------------------------- | --------------------------------- |
| Google Sheets | no                      | whole range | `spreadsheets.readonly`   | 300 reads a minute per project, 60 per user | none                              |
| HubSpot       | yes, by search          | 200         | `crm.objects.<type>.read` | 5 searches a second                         | upsert by a unique property       |
| Shopify       | yes, `updated_at:>`     | cursor      | `read_orders`             | points per second, by plan                  | `@idempotent` on some mutations   |
| Airtable      | yes, by formula         | 100         | `data.records:read`       | 5 a second per base                         | `performUpsert`                   |
| Postgres      | only with a time column | your query  | a role with SELECT        | your server                                 | `ON CONFLICT` with a unique index |

## Google Sheets

- Read: `GET https://sheets.googleapis.com/v4/spreadsheets/{id}/values/{range}`. https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/get
- Use `valueRenderOption=UNFORMATTED_VALUE` when comparing. The default returns text as shown on screen.
- There is no "changed since" filter and no paging. Read the key column first, then only the rows needed.
- Scope `https://www.googleapis.com/auth/spreadsheets.readonly` is classed as sensitive. `drive.file` is not, and covers only files picked by the user, but it allows writing. https://developers.google.com/workspace/sheets/api/scopes
- Limits: 300 reads and 300 writes a minute per project, 60 of each per user. 429 above that. A request over 180 seconds times out. https://developers.google.com/workspace/sheets/api/limits
- Append has no repeat protection in the pages read. Read the key column just before writing and write only missing keys. Two writers at once can still double a row.

## HubSpot

- Key: use a **service key**, sent as `Authorization: Bearer`. Legacy private apps can no longer be created since 26 October 2026, though old ones work. https://developers.hubspot.com/docs/apps/legacy-apps/private-apps/overview.md , https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/account-service-keys.md
- Whether service keys have left beta is not confirmed.
- Read: `POST https://api.hubapi.com/crm/objects/2026-09/{type}/search`, with a filter on `hs_lastmodifieddate` (`lastmodifieddate` for contacts). https://developers.hubspot.com/docs/api-reference/latest/crm/search-the-crm.md
- Paging: up to 200 a page, using `after`. A query stops at 10,000 results with a 400, so split by time.
- New records can take a few moments to appear in search. Wait before calling a record lost, then check it by id.
- Limits: 5 searches a second per account. For other calls, 100 per 10 seconds on Free and Starter, 190 on Professional and Enterprise, and 250,000, 625,000 or 1,000,000 a day. Search answers carry no rate headers. https://developers.hubspot.com/docs/developer-tooling/platform/usage-guidelines.md
- Write safely: `POST /crm/objects/2026-09/contacts/batch/upsert`, with `idProperty` set to `email` or a custom unique property and its value as `id`. https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/guide.md

## Shopify Admin GraphQL

- Latest stable version is 2026-10. 2027-01 arrives on 1 January 2027. Each is supported for at least 12 months. https://shopify.dev/docs/api/usage/versioning
- Read: `orders(first:, after:, query: "updated_at:>'...'", sortKey: UPDATED_AT)` with `pageInfo { hasNextPage endCursor }`. https://shopify.dev/docs/api/admin-graphql/latest/queries/orders
- `read_orders` covers the last 60 days. Older orders also need `read_all_orders`, which Shopify approves. https://shopify.dev/docs/api/usage/access-scopes
- Key: apps are made in the Dev Dashboard. For your own stores, exchange client id and secret for a token. No token is shown in the admin. https://shopify.dev/docs/apps/build/authentication-authorization/client-credentials-grant
- Found while testing on a dev store on 28 December 2026: with `read_orders` alone every order is refused with `ACCESS_DENIED`, until the app has declared protected customer data (Dev Dashboard, app, Settings, Access requests). On dev stores that needs no review. The `customer` field of an order also needs `read_customers`, so Nonefell takes the name from `billingAddress`.
- Limits: Standard 100 points a second with a bucket of 2,000. Advanced 200 and 4,000. Plus 1,000 and 20,000. https://shopify.dev/docs/apps/build/apis/graphql-admin/rate-limits
- Write safely: add `@idempotent(key: "...")` to mutations whose description says they accept it. Keys last **24 hours**, and after that the same key runs again. https://shopify.dev/docs/apps/build/apis/graphql-admin/implementing-idempotency
- Other mutations have no such protection. Look the record up first.

## Airtable

- Read: `GET https://api.airtable.com/v0/{baseId}/{table}` with `pageSize` up to 100, `offset` and `filterByFormula`. https://airtable.com/developers/web/api/list-records
- To read changes, filter with `LAST_MODIFIED_TIME()`, which can also watch chosen fields only. https://support.airtable.com/docs/formula-field-reference
- Scope `data.records:read`, plus `schema.bases:read` to list fields. A token also has to be given each base. https://airtable.com/developers/web/api/scopes
- Limits: 5 requests a second per base, 50 per user. After a 429, wait 30 seconds. https://airtable.com/developers/web/api/rate-limits
- **Free plan: 1,000 calls a month. Team: 100,000.** https://support.airtable.com/docs/managing-api-call-limits-in-airtable . Checking one table every 15 minutes is about 2,900 calls a month, so a free base needs a slower check.
- Write safely: `PATCH` with `performUpsert: { fieldsToMergeOn: [...] }`. https://airtable.com/developers/web/api/update-multiple-records

## Postgres

- Read by an indexed time column and a unique id: `WHERE (updated_at, id) > ($1, $2) ORDER BY updated_at, id LIMIT n`. A row changed without touching `updated_at` is missed.
- Use a role with `SELECT` only.
- Write safely: `INSERT ... ON CONFLICT (key) DO NOTHING` or `DO UPDATE`. It needs a unique index on that key. `DO UPDATE` is atomic, even under load. https://www.postgresql.org/docs/current/sql-insert.html

## Repeat protection elsewhere

| Service  | Protection                                                      | Kept for          | Source                                                                    |
| -------- | --------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------- |
| Stripe   | `Idempotency-Key` header on every v1 POST, up to 255 characters | at least 24 hours | https://docs.stripe.com/api/idempotent_requests.md                        |
| Resend   | `Idempotency-Key` header, up to 256 characters                  | 24 hours          | https://resend.com/docs/dashboard/emails/idempotency-keys.md              |
| SendGrid | none found in the Mail Send reference                           |                   | https://www.twilio.com/docs/sendgrid/api-reference/mail-send/mail-send.md |
| n8n API  | `Idempotency-Key` on supported POSTs                            | 12 hours          | https://docs.n8n.io/connect/n8n-api/idempotency.md                        |

## Rule for replay

Keys expire in 12 to 24 hours, and losses are often found days later. A key alone is not enough. Always look for the record at the destination first, then write with a key made from the record's own id. For email with no protection, ask a person.
