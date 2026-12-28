import type { FlowMap } from './types.ts';
import { looksLikeMake, readMake } from './make.ts';
import { looksLikeN8n, readN8n } from './n8n.ts';

export * from './types.ts';
export * from './graph.ts';
export * from './expr.ts';
export * from './diff.ts';
export * from './xray.ts';
export * from './handover.ts';
export * from './names.ts';
export { looksLikeN8n, plainName, readN8n, rulesOf, rulesWords } from './n8n.ts';
export { looksLikeMake, readMake } from './make.ts';

export function readFlow(value: unknown): FlowMap {
  if (looksLikeN8n(value)) return readN8n(value);
  if (looksLikeMake(value)) return readMake(value);
  throw new Error(
    'This isn’t an n8n workflow or a Make blueprint. Both are files ending in .json.',
  );
}
