import type { Cause, Loss } from './cause.ts';
import type { Shared } from './contrast.ts';
import type { LegState, Promise_ } from './types.ts';
import { joinWords, span } from './sentence.ts';

export interface Names {
  readonly step: (id: string) => string;
  readonly promise: Promise_;
}

export const STATE_WORDS: Record<LegState | 'stranger', string> = {
  landed: 'landed',
  'on-way': 'on its way',
  late: 'late',
  missing: 'missing',
  doubled: 'made twice',
  changed: 'arrived changed',
  'cant-tell': 'can’t tell',
  'not-promised': 'not meant to arrive',
  stranger: 'came from nowhere',
};

const noun = (p: Promise_, n: number): string => (n === 1 ? p.noun.one : p.noun.many);
const field = (name: string): string => `“${name.split('.').pop()}”`;

/** "7 orders didn’t arrive" */
export function headline(loss: Loss, { promise }: Names): string {
  const n = loss.records.length;
  const who = `${n.toLocaleString('en-US')} ${noun(promise, n)}`;
  const things = joinWords(
    loss.ends.map((e) => promise.to.find((d) => d.end === e)?.noun.one ?? 'copy'),
  );
  const only = loss.ends.length < promise.to.length;
  switch (loss.state) {
    case 'missing':
      return only ? `${who} got no ${things}` : `${who} didn’t arrive`;
    case 'late':
      return `${who} ${n === 1 ? 'is' : 'are'} late`;
    case 'doubled':
      return `${who} made more than one ${things}`;
    case 'changed':
      return `${who} arrived with a wrong or empty value`;
    default:
      return `${who} can’t be followed`;
  }
}

const ended = (said: string): string =>
  /[.!?…]$/.test(said.trim()) ? said.trim() : `${said.trim()}.`;

/** The cause in one or two plain sentences. */
export function because(cause: Cause, names: Names): string {
  const at = cause.step ? `“${names.step(cause.step)}”` : 'one step';
  const said = cause.said ? ` It said: ${ended(cause.said)}` : '';
  const { one, many } = names.promise.noun;
  switch (cause.code) {
    case 'filter-stops-them':
      return `They stopped at ${at}. The condition didn’t match, so the flow quietly ended for them.`;
    case 'field-renamed':
      return `${cause.step ? `They stopped at ${at}. ` : ''}The field ${field(cause.field ?? '')} is called ${cause.now ? field(cause.now) : 'something else'} now.`;
    case 'error-in-success':
      return `${at} was refused, and the refusal was counted as a success.${said}`;
    case 'empty-ends-flow':
      return `${at} found nothing, and an empty result ends the flow.`;
    case 'one-stops-all':
      return `One ${one} failed at ${at}, and the ones behind it were never handled.${said}`;
    case 'trigger-silent':
      return `The flow never started for them. The trigger has stopped, or the sender uses an old address.`;
    case 'asleep':
      return `Nothing was running at that time. The machine was off or restarting, and the ${many} were missed.`;
    case 'login-expired':
      return `${at} was turned away. The login has expired or lost its rights.${said}`;
    case 'wrong-field':
      return cause.now
        ? `${field(cause.field ?? '')} is filled from ${field(cause.now)}, which is the wrong field.`
        : `${field(cause.field ?? '')} arrived with a different value.`;
    case 'empty-body':
      return `${at} sent an empty message, and it was accepted.`;
    case 'typed-expression':
      return `${at} sent the expression itself instead of its value.`;
    case 'fields-wiped':
      return `${field(cause.field ?? '')} was lost at ${at}.`;
    case 'hidden-error':
      return `${at} failed, and it is set to carry on as if nothing happened.${said}`;
    case 'accepted-not-delivered':
      return `${at} said yes, and nothing arrived.`;
    case 'ran-twice':
      return `Two runs handled the same ${one}.`;
    case 'made-twice':
      return `${at} did its work twice for the same ${one}.`;
    case 'half-made':
      return `Only part of each ${one} arrived.`;
    case 'reader-sees-less':
      return `${at} suddenly sees fewer ${many} than before. Its rights or its filter were probably changed.`;
    case 'first-page-only':
      return `${at} reads the first page only. Everything after it is never seen.`;
    case 'cut-off':
      return `${at} handles only the first ones and leaves out the rest.`;
    case 'merge-drops':
      return `${at} dropped the ones without a partner.`;
    case 'code-drops':
      return `The code in ${at} returned nothing for them.`;
    case 'taken-for-repeat':
      return `${at} took them for repeats.`;
    case 'step-failed':
      return `${at} failed.${said}`;
    case 'slow':
      return cause.step ? `${at} took much longer than usual.` : 'The run started late.';
    case 'brought-later':
      return `The run stopped at ${at}. They are there now, and something else brought them.`;
    case 'removed-later':
      return 'They arrived, and were removed afterwards.';
    case 'mixed-up':
      return `${field(cause.field ?? '')} belongs to another ${one}. The ${many} got mixed up at ${at}.`;
    case 'changed-there':
      return `${at} passed on the right value, and the other side keeps a different one in ${field(cause.field ?? '')}.`;
    case 'lost-zeros':
      return `${field(cause.field ?? '')} was read as a number, so the zeros in front are gone.`;
    case 'rounded':
      return `${field(cause.field ?? '')} lost its decimals on the way.`;
    case 'cut-short':
      return `${field(cause.field ?? '')} arrived cut short. The other side keeps fewer characters.`;
    case 'reader-skips':
      return `${at} moves past them. It returned others from the same time, and never these.`;
    case 'unknown':
      return 'The cause is unknown.';
  }
}

/** What to change in the flow, so that the next one doesn’t fall as well. */
export function mend(
  cause: Cause,
  names: Names,
  change?: { readonly before?: string; readonly after?: string },
): string {
  const at = cause.step ? `“${names.step(cause.step)}”` : 'the flow';
  const { one, many } = names.promise.noun;
  const f = field(cause.field ?? '');
  switch (cause.code) {
    case 'filter-stops-them':
      if (change?.before && change.after && change.before.length + change.after.length < 80)
        return `Change ${at} back: “${change.after}” has to be “${change.before}” again. And lead the ${many} that don’t match to a place where somebody sees them.`;
      return `Look at the condition in ${at}, and lead the ${many} that don’t match to a place where somebody sees them.`;
    case 'field-renamed':
      return cause.now
        ? `Let ${at} accept ${field(cause.now)} as well as ${f}. Some ${many} still come with the old name.`
        : `Find out what ${f} is called now, and use that in ${at}.`;
    case 'error-in-success':
      return `Add a check after ${at} that reads the answer, and try again later when it says no.`;
    case 'empty-ends-flow':
      return `Turn on “Always Output Data” in ${at}, and decide what should happen when nothing is found.`;
    case 'one-stops-all':
      return `Let ${at} go on with its error output, so that one bad ${one} steps aside.`;
    case 'trigger-silent':
      return 'Switch the flow on, and compare its address with the one the sender uses.';
    case 'asleep':
      return `Let the machine start by itself after a restart. ${cap(many)} that come in while it is off will always need this.`;
    case 'login-expired':
      return `Sign in again for ${at}.`;
    case 'wrong-field':
    case 'typed-expression':
    case 'empty-body':
      return `Correct what ${at} sends${cause.field ? ` as ${f}` : ''}.`;
    case 'fields-wiped':
      return `Let ${at} keep the other fields as well.`;
    case 'hidden-error':
      return `Set ${at} to use its error output, and lead that to a message.`;
    case 'accepted-not-delivered':
      return `Ask the other side of ${at} what became of them. It said yes.`;
    case 'ran-twice':
    case 'made-twice':
      return `Drop repeats before ${at}, using the ID of the ${one}.`;
    case 'half-made':
      return `Let ${at} handle each line, and check at the end that all of them arrived.`;
    case 'reader-sees-less':
      return `Compare the rights and the filter of ${at} with what they were before.`;
    case 'first-page-only':
      return `Let ${at} read all pages.`;
    case 'cut-off':
      return `Take the limit out of ${at}, or let it run once for each ${one}.`;
    case 'merge-drops':
      return `Let ${at} keep the ones without a partner.`;
    case 'code-drops':
      return `Let the code in ${at} return them with a reason.`;
    case 'taken-for-repeat':
      return `Let ${at} compare by an ID that is never used twice.`;
    case 'mixed-up':
      return `Pair the ${many} at ${at} by a field they share, and not by their order.`;
    case 'lost-zeros':
    case 'rounded':
      return `Pass ${f} on as text.`;
    case 'cut-short':
      return `Shorten ${f} yourself before ${at}, so that nothing important is cut off.`;
    case 'reader-skips':
      return `Let ${at} go on from the time of the last one, and not from a position.`;
    default:
      return `Look at ${at} before the next one comes in.`;
  }
}
const cap = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);

/** The same cause for a person who has never seen a workflow. */
export function forOwner(cause: Cause, names: Names): string {
  const { many } = names.promise.noun;
  switch (cause.code) {
    case 'filter-stops-them':
      return `A rule in the automation turned these ${many} away by mistake.`;
    case 'field-renamed':
      return 'One field of the form got a new name, and the automation didn’t know it.';
    case 'error-in-success':
      return 'Another service refused them, and the automation took that for a yes.';
    case 'empty-ends-flow':
      return 'The automation looked something up, found nothing, and stopped there.';
    case 'one-stops-all':
      return 'One of them failed, and the ones behind it were never handled.';
    case 'login-expired':
      return 'The automation was signed out of another service.';
    case 'asleep':
    case 'trigger-silent':
      return `The automation wasn’t running when these ${many} came in.`;
    case 'ran-twice':
    case 'made-twice':
      return `The automation handled these ${many} twice.`;
    case 'slow':
    case 'brought-later':
      return `These ${many} arrived later than agreed.`;
    case 'mixed-up':
    case 'wrong-field':
    case 'fields-wiped':
    case 'lost-zeros':
    case 'rounded':
    case 'cut-short':
    case 'changed-there':
      return 'They arrived with a wrong or incomplete value.';
    default:
      return 'The automation stopped before it was done with them.';
  }
}

/** Causes that sit in the flow itself. They stay until somebody changes it. */
export const IN_THE_FLOW: ReadonlySet<Cause['code']> = new Set([
  'filter-stops-them',
  'field-renamed',
  'error-in-success',
  'empty-ends-flow',
  'one-stops-all',
  'wrong-field',
  'typed-expression',
  'empty-body',
  'fields-wiped',
  'hidden-error',
  'half-made',
  'first-page-only',
  'cut-off',
  'merge-drops',
  'code-drops',
  'taken-for-repeat',
  'mixed-up',
  'lost-zeros',
  'rounded',
  'cut-short',
  'reader-skips',
]);

/** What the lost ones have in common, as one sentence. */
export function inCommon(s: Shared, names: Names): string {
  const { promise } = names;
  const lost = `${s.lost} of ${s.lostOf} lost ${noun(promise, s.lostOf)}`;
  const others =
    s.landed === 0
      ? 'None of the others'
      : `${s.landed} of the ${s.landedOf.toLocaleString('en-US')} others`;
  switch (s.kind) {
    case 'renamed':
      return `${lost} have ${field(s.now!)} instead of ${field(s.field!)}. ${others} do.`;
    case 'has-field':
      return `${lost} carry a field called ${field(s.field!)}. ${others} do.`;
    case 'lacks-field':
      return `${lost} have no ${field(s.field!)}. ${others} lack it.`;
    case 'value':
      return s.value === undefined
        ? `${lost} have the same value in ${field(s.field!)}. ${others} have that value.`
        : `${lost} have ${field(s.field!)} set to “${s.value}”. ${others} do.`;
    default:
      return `${lost} came in the same period.`;
  }
}

export function gapWords(gapMs: number): string {
  if (gapMs < 60_000) return 'right after';
  return `${span(gapMs)} after`;
}
