import type { End } from './contract.ts';
import type { Platform } from './platform.ts';
import { airtable } from './ends/airtable.ts';
import { googleSheets } from './ends/google-sheets.ts';
import { hubspot } from './ends/hubspot.ts';
import { jsonApi } from './ends/json-api.ts';
import { postgres, type Open } from './ends/postgres.ts';
import { shopify } from './ends/shopify.ts';
import { handedOver } from './ends/table-file.ts';
import { make } from './make/platform.ts';
import { n8n } from './n8n/platform.ts';

export * from './contract.ts';
export * from './platform.ts';
export * from './polite.ts';
export { readCsv } from './ends/table-file.ts';
export type { Database, Open } from './ends/postgres.ts';
export { readRun, type N8nExecution } from './n8n/run.ts';

export const allEnds = (open: Open): ReadonlyMap<string, End> =>
  new Map(
    [jsonApi, googleSheets, hubspot, shopify, airtable, postgres(open), handedOver].map((e) => [
      e.id,
      e,
    ]),
  );
export const PLATFORMS: ReadonlyMap<string, Platform> = new Map([n8n, make].map((p) => [p.id, p]));
