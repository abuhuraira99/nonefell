# n8n

Read on 28 December 2026. Source code was read at tag `n8n@3.7.6`, with the matching files at `n8n@2.50.20` checked where noted.

## Versions: 3.x is now the stable line

- Stable is 3.7.6, beta is 3.8.2, and 2.50.20 is the maintained 2.x release. https://github.com/n8n-io/n8n/releases
- 3.0 became stable with 3.4.1 on 26 November 2026. https://docs.n8n.io/changelog/v30-breaking-changes.md
- 3.x needs Docker. The npm package stays on the last 2.x, so `npx n8n` starts 2.x. https://docs.n8n.io/deploy/host-n8n/install-options/install-with-npm.md
- 2.x on npm needs Node 20.19 to 24.x. Same page.
- The npm tag `stable` pointed to 2.49.9 and `latest` to 2.50.20, so pin an exact version. https://registry.npmjs.org/n8n
- 3.0 changed Always Output Data on If and Switch: an empty item is added only when every output is empty. https://docs.n8n.io/changelog/v30-breaking-changes.md

Test the connector on both 2.50.x and 3.7.x.

## Address and key

| Fact                  | Value                                                                                            | Source                                                |
| --------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| Base URL, cloud       | `https://<name>.app.n8n.cloud/api/v1`                                                            | https://docs.n8n.io/connect/n8n-api/authentication.md |
| Base URL, self-hosted | `https://<host>/<path>/api/v1`                                                                   | same                                                  |
| Header                | `X-N8N-API-KEY: <key>`                                                                           | same                                                  |
| Plans                 | Cloud Starter, Pro, Enterprise. All self-hosted editions. Not the free trial                     | https://docs.n8n.io/connect/n8n-api.md                |
| Scopes                | choosable on all plans from 2.14.0. Before that, Enterprise only, and other keys had full access | https://docs.n8n.io/connect/n8n-api/authentication.md |

Scopes for reading: `workflow:list`, `workflow:read`, `execution:list`, `execution:read`. Add `execution:retry` only if the user turns replay on. `execution:reveal` is needed to see redacted data.

A key sees only the workflows its user can see. When it can see none, the list comes back empty with no error. https://github.com/n8n-io/n8n/blob/n8n@3.7.6/packages/cli/src/public-api/v1/controllers/executions.public.controller.ts

## Paging and rate limits

- `limit` defaults to 100, with a maximum of 250. The answer has `nextCursor`; send it back as `cursor`. https://docs.n8n.io/connect/n8n-api/pagination.md
- Rate limiting exists from 2.47.0 and is off by default. When on, the defaults are 1,200 reads and 600 writes per 60 seconds per key, and 1,000 and 500 per endpoint. https://docs.n8n.io/connect/n8n-api/rate-limits.md
- A 429 carries `Retry-After`, plus `X-RateLimit-Limit`, `-Remaining` and `-Reset`. Same page.

## Executions

Source for this section unless noted: https://docs.n8n.io/connect/n8n-api/build-and-run/executions.md

`GET /executions` takes:

| Parameter                       | Meaning                                                           |
| ------------------------------- | ----------------------------------------------------------------- |
| `includeData`                   | `true` returns the full run data. Default `false`                 |
| `ignoreDataSizeLimit`           | `true` returns data above the display limit                       |
| `redactExecutionData`           | `false` asks for hidden data and needs `execution:reveal`         |
| `status`                        | canceled, crashed, error, new, running, success, unknown, waiting |
| `workflowId`, `projectId`       | filters                                                           |
| `startedAfter`, `startedBefore` | ISO time with a zone. Both are present in 2.50.20 and 3.7.6       |
| `limit`, `cursor`               | paging                                                            |

- Running executions are left out unless `status=running`. Newest come first, and the cursor walks back by id. (source file above)
- `GET /executions/{id}` takes the same three data parameters.
- Useful fields: `id`, `status`, `mode`, `startedAt`, `stoppedAt`, `workflowId`, `workflowVersionId`, `retryOf`, `retrySuccessId`, `waitTill`, `jsonSizeBytes`, `dataTooLargeToDisplay`, `data`, `workflowData`, `customData`.
- `finished` is deprecated. Use `status`.
- `workflowVersionId` names the version that ran, and `workflowData` is the workflow as saved at that moment. The two together give the version comparison.

### Shape of `data`

The public API returns ordinary nested JSON, already unpacked. The packed string format belongs to the editor's own endpoint and the database. https://github.com/n8n-io/n8n/blob/n8n@3.7.6/packages/cli/src/executions/execution.service.ts

```
data.resultData.runData["Node name"][runIndex] = {
  startTime, executionTime, executionIndex, executionStatus,
  source: [{ previousNode, previousNodeOutput, previousNodeRun }],
  data: { main: [ outputIndex -> [ { json, binary, pairedItem, error } ] ] },
  error
}
data.resultData.lastNodeExecuted
data.resultData.error
data.executionData.nodeExecutionStack
```

- `pairedItem` is `{ item, input }`, an array of those, or a number. It links an output item to its input item, which lets one record be followed through a run.
- Missing `previousNodeOutput`, `previousNodeRun` and `input` mean 0.
- A node that did not run has no key in `runData`.

Types: https://github.com/n8n-io/n8n/blob/n8n@3.7.6/packages/workflow/src/interfaces.ts and https://github.com/n8n-io/n8n/blob/n8n@3.7.6/packages/workflow/src/run-execution-data/run-execution-data.v1.ts

## Retry cannot replay a silent failure

`POST /executions/{id}/retry`, body `{ "loadWorkflow": true | false }`. `true` uses the workflow as saved now, `false` the one that ran.

- **A successful execution is refused**: "The execution succeeded, so it cannot be retried." A queued one and one with no saved stack are refused too. https://github.com/n8n-io/n8n/blob/n8n@3.7.6/packages/cli/src/executions/execution.service.ts
- A retry continues from the node that failed. It covers every item still waiting there and cannot pick single records.
- `Idempotency-Key` is accepted on this POST from 2.45.0, kept 12 hours. It stops the same retry starting twice. It does not stop the workflow writing twice. https://docs.n8n.io/connect/n8n-api/idempotency.md
- There is no general "run this workflow with this data" call. `POST /workflows/{id}/run` exists in the source but is hidden, deprecated and needs a licence. https://github.com/n8n-io/n8n/blob/n8n@3.7.6/packages/cli/src/public-api/v1/controllers/workflows.public.controller.ts

For green runs, replay has to send the missing record to the workflow's own webhook, to a small replay workflow the user imports, or straight to the destination.

## Workflows and versions

Source: https://docs.n8n.io/connect/n8n-api/build-and-run/workflows.md

| Call                                       | Returns                                                                                           | Scope           |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------- | --------------- |
| `GET /workflows`                           | list. Filters: `active`, `isArchived`, `tags`, `name`, `projectId`, `excludePinnedData`           | `workflow:list` |
| `GET /workflows/{id}`                      | `nodes`, `connections`, `settings`, `versionId`, `activeVersionId`, `versionCounter`, `updatedAt` | `workflow:read` |
| `GET /workflows/{id}/history`              | versions with `versionId`, `authors`, `name`, `createdAt`. No nodes                               | `workflow:read` |
| `GET /workflows/{id}/versions/{versionId}` | that version's `nodes` and `connections`. No `settings`                                           | `workflow:read` |
| `GET /workflows/{id}/publication-status`   | whether triggers came up. 404 on some instances                                                   | `workflow:read` |

- `active` is deprecated. A workflow is live when `activeVersionId` is not null.
- History lasts 24 hours for everyone, 5 days on Cloud Pro, and is full on Enterprise. https://docs.n8n.io/build/manage-workflows/view-change-history.md
- A change to workflow settings does not make a new version. Same page. An error workflow that was removed will not show in history.

Because of the 24 hours, Nonefell should save its own copy of each new `versionId`. `workflowData` on old executions can fill gaps.

## What hides data

| Setting                                                                       | Effect                                                                                                                                                             | Source                                                                                                        |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Pruning, self-hosted                                                          | on by default. Removes runs older than 336 hours (14 days) or beyond 10,000. `EXECUTIONS_DATA_PRUNE`, `EXECUTIONS_DATA_MAX_AGE`, `EXECUTIONS_DATA_PRUNE_MAX_COUNT` | https://docs.n8n.io/deploy/host-n8n/configure-n8n/scaling/manage-execution-data.md                            |
| Pruning, cloud                                                                | Starter 2,500 runs and 7 days. Pro 25,000 and 30 days. Enterprise 50,000, no age limit                                                                             | https://docs.n8n.io/deploy/use-n8n-cloud/configure-cloud/manage-your-data.md                                  |
| `saveDataSuccessExecution: "none"`, or `EXECUTIONS_DATA_SAVE_ON_SUCCESS=none` | good runs are not saved, so a silent failure leaves no trace                                                                                                       | https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/use-environment-variables/executions.md |
| `saveDataErrorExecution: "none"`                                              | failed runs are not saved                                                                                                                                          | same                                                                                                          |
| `EXECUTIONS_DATA_MAX_DISPLAY_SIZE`, default 104,857,600 bytes                 | larger runs come back empty with `dataTooLargeToDisplay`                                                                                                           | same                                                                                                          |
| Redaction, Enterprise                                                         | values are hidden, while status, timing and node names stay                                                                                                        | https://docs.n8n.io/deploy/host-n8n/configure-n8n/security/redact-execution-data.md                           |

Runs that are new, running or waiting are not pruned. Runs with a tag or rating are never pruned.

## Error workflow

- Set per workflow as `settings.errorWorkflow`. It must start with an Error Trigger. https://docs.n8n.io/build/flow-logic/handle-errors-gracefully.md
- It runs when an execution fails. A run that n8n counts as success does not start it.
- If the trigger itself fails there is no execution id or URL. Same page.

## Node settings that hide failures

Names: https://docs.n8n.io/build/understand-workflows/workflow-components/work-with-nodes.md. Behaviour: https://github.com/n8n-io/n8n/blob/n8n@3.7.6/packages/core/src/execution-engine/workflow-execute.ts

| Setting in the JSON                               | What happens                                                                                                 | What to look for                                                                  |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `onError: "continueRegularOutput"`                | the run carries on and ends as success. If the node threw, its input items are passed to the next node       | `runData[node][i].error` is present and that entry's `executionStatus` is `error` |
| `onError: "continueErrorOutput"`                  | failed items go to the error output, the last `main` index                                                   | items on that output, and whether anything is connected to it                     |
| `continueOnFail: true`                            | older form, still honoured                                                                                   | same as the first row                                                             |
| any of these on a node that catches its own error | the error is an ordinary item                                                                                | `json.error` on output items, as text or as an object                             |
| `alwaysOutputData: true`                          | a node with no result emits one empty item, so later nodes run on nothing                                    | one item with `json: {}`                                                          |
| `retryOnFail`                                     | 2 to 5 tries, 3 by default, waiting up to 5,000 ms. A write that worked but whose answer was lost runs again | flag it on writes with no repeat protection                                       |
| `executeOnce`                                     | only the first item is used                                                                                  | input count above 1                                                               |

## Licence

- n8n is under the Sustainable Use License and the n8n Enterprise License. https://docs.n8n.io/n8n-community-license/community-license.md
- It covers n8n's own code. Calling the API of an instance the user runs copies none of it. This is a reading of the licence, not legal advice.
- Letting outside users build or change workflows through another product's screen or the n8n API is not allowed under the community licence. Triggering ready-made workflows is fine. https://docs.n8n.io/n8n-community-license/community-license/license-faq.md
- So Nonefell should read and replay, and never offer to edit a workflow.
- The same page asks anyone who manages n8n across several clients' environments to contact n8n. Mention it in the agency docs.

## Local test instance without clicking

### Owner from environment variables (documented)

```
N8N_INSTANCE_OWNER_MANAGED_BY_ENV=true
N8N_INSTANCE_OWNER_EMAIL=owner@example.test
N8N_INSTANCE_OWNER_FIRST_NAME=Test
N8N_INSTANCE_OWNER_LAST_NAME=Owner
N8N_INSTANCE_OWNER_PASSWORD_HASH=<bcrypt hash>
```

A plain password breaks login. https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/use-environment-variables/user-management-and-2fa.md

### Owner and key by internal calls (not documented, can change)

Request shapes come from the source. They are the same in 2.50.20 and 3.7.6, except that 3.7.6 wants `expiresAt` as a whole number. Not run here.

| Step                   | Call                        | Body                                        |
| ---------------------- | --------------------------- | ------------------------------------------- |
| Create owner           | `POST /rest/owner/setup`    | `{ email, firstName, lastName, password }`  |
| Log in                 | `POST /rest/login`          | `{ emailOrLdapLoginId, password }`          |
| Scopes you may ask for | `GET /rest/api-keys/scopes` |                                             |
| Create key             | `POST /rest/api-keys`       | `{ label, scopes: [...], expiresAt: null }` |

- Password: 8 to 64 characters with a number and a capital letter.
- Setup and login set the `n8n-auth` cookie. Keep it for the later calls. Set `N8N_SECURE_COOKIE=false` for plain http.
- Do not send a `browser-id` header, or send the same one every time, because the cookie is tied to it.
- Answers are wrapped in `data`. The usable key is `data.rawApiKey`; `data.apiKey` is masked.
- Login allows 5 tries a minute per email.

Files, all under https://github.com/n8n-io/n8n/tree/n8n@3.7.6/packages : `cli/src/controllers/owner.controller.ts`, `auth.controller.ts`, `api-keys.controller.ts`, and `@n8n/api-types/src/dto/`.

## Not confirmed

- Whether every node version sets `pairedItem`. Some do not, so matching needs a key field as a fallback.
- Behaviour of the newer execution engine (`engineType` v2) that a few instances may turn on.
