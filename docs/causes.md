# How a cause is found

```mermaid
flowchart TD
  A[Records that are missing, late, doubled or changed] --> B{Did a run handle it?}
  B -- no --> C[Compare with the run log:<br/>nothing ran, nothing ran for a while,<br/>or the read step stopped at a page]
  B -- yes --> D[Follow the record item by item<br/>through that run]
  D --> E[The last step it reached, and how it left]
  C --> F[Group records that stopped the same way]
  E --> F
  F --> G[What do the lost ones share<br/>that the landed ones don't?]
  F --> H[Was a step on this path<br/>changed just before?]
  G --> I[One cause, or several in order,<br/>or unknown]
  H --> I
```

## Following a record through a run

n8n notes for every item which earlier item it came from. Nonefell follows that chain from the trigger to the step that should have made the invoice. The last step on that path is where the record stopped. How it left says more:

| How it left                                         | Read as                        |
| --------------------------------------------------- | ------------------------------ |
| It went into a condition and out of the wrong side  | The condition stopped it       |
| The step answered "200 OK" with an error inside     | The service refused            |
| The step failed and was told to carry on            | A hidden error                 |
| An earlier record failed and ended the run          | It was never its turn          |
| A lookup returned nothing                           | An empty result ended the flow |
| The last step reported success, and nothing arrived | Accepted and not delivered     |

## What the lost ones share

For every field, Nonefell checks whether having it, lacking it, or holding one particular value is more common among the lost records than among the landed ones. It uses Fisher's exact test and multiplies the result by the number of things it tried, so that a coincidence among hundreds of fields isn't reported. A field that vanished and a new field with a similar name are joined into one fact: "email" is called "contact_email" now.

This works on prints, without readable values. A value can only be named if you chose to keep that field.

## Which change did it

Nonefell keeps every version of a flow it has seen. n8n shows its own history for 24 hours on most plans, so this copy matters. If the losses begin after a new version, and a step on their path was changed in it, that change is shown with its before and after. Moving a step on the canvas isn't a change.

## When it doesn't know

Every cause is marked sure, likely or possible. If nothing explains a group, it says that the cause is unknown. The measured results, misses included, are in [measured/lab.md](measured/lab.md).

## Every cause it knows

33 causes, with what it says and what it advises, so that the next record doesn't fall as well.

| Code                     | It says                                                                                          | It advises                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `filter-stops-them`      | They stopped at “Step”. The condition didn't match, so the flow quietly ended for them.          | Look at the condition in “Step”, and lead the orders that don't match to a place where somebody sees them.  |
| `field-renamed`          | They stopped at “Step”. The field “email” is called “contact_email” now.                         | Change “email” to “contact_email” in “Step”.                                                                |
| `error-in-success`       | “Step” was refused, and the refusal was counted as a success.                                    | Add a check after “Step” that reads the answer, and try again later when it says no.                        |
| `empty-ends-flow`        | “Step” found nothing, and an empty result ends the flow.                                         | Turn on “Always Output Data” in “Step”, and decide what should happen when nothing is found.                |
| `one-stops-all`          | One order failed at “Step”, and the ones behind it were never handled.                           | Let “Step” go on with its error output, so that one bad order steps aside.                                  |
| `trigger-silent`         | The flow never started for them. The trigger has stopped, or the sender uses an old address.     | Switch the flow on, and compare its address with the one the sender uses.                                   |
| `asleep`                 | Nothing was running at that time. The machine was off or restarting, and the orders were missed. | Let the machine start by itself after a restart. Orders that come in while it is off will always need this. |
| `login-expired`          | “Step” was turned away. The login has expired or lost its rights.                                | Sign in again for “Step”.                                                                                   |
| `wrong-field`            | “email” is filled from “contact_email”, which is the wrong field.                                | Correct what “Step” sends as “email”.                                                                       |
| `empty-body`             | “Step” sent an empty message, and it was accepted.                                               | Correct what “Step” sends as “email”.                                                                       |
| `typed-expression`       | “Step” sent the expression itself instead of its value.                                          | Correct what “Step” sends as “email”.                                                                       |
| `fields-wiped`           | “email” was lost at “Step”.                                                                      | Let “Step” keep the other fields as well.                                                                   |
| `hidden-error`           | “Step” failed, and it is set to carry on as if nothing happened.                                 | Set “Step” to use its error output, and lead that to a message.                                             |
| `accepted-not-delivered` | “Step” said yes, and nothing arrived.                                                            | Ask the other side of “Step” what became of them. It said yes.                                              |
| `ran-twice`              | Two runs handled the same order.                                                                 | Drop repeats before “Step”, using the ID of the order.                                                      |
| `made-twice`             | “Step” did its work twice for the same order.                                                    | Drop repeats before “Step”, using the ID of the order.                                                      |
| `half-made`              | Only part of each order arrived.                                                                 | Let “Step” handle each line, and check at the end that all of them arrived.                                 |
| `reader-sees-less`       | “Step” suddenly sees fewer orders than before. Its rights or its filter were probably changed.   | Compare the rights and the filter of “Step” with what they were before.                                     |
| `first-page-only`        | “Step” reads the first page only. Everything after it is never seen.                             | Let “Step” read all pages.                                                                                  |
| `cut-off`                | “Step” handles only the first ones and leaves out the rest.                                      | Take the limit out of “Step”, or let it run once for each order.                                            |
| `merge-drops`            | “Step” dropped the ones without a partner.                                                       | Let “Step” keep the ones without a partner.                                                                 |
| `code-drops`             | The code in “Step” returned nothing for them.                                                    | Let the code in “Step” return them with a reason.                                                           |
| `taken-for-repeat`       | “Step” took them for repeats.                                                                    | Let “Step” compare by an ID that is never used twice.                                                       |
| `step-failed`            | “Step” failed.                                                                                   | Look at “Step” before the next one comes in.                                                                |
| `slow`                   | “Step” took much longer than usual.                                                              | Look at “Step” before the next one comes in.                                                                |
| `removed-later`          | They arrived, and were removed afterwards.                                                       | Look at “Step” before the next one comes in.                                                                |
| `brought-later`          | The run stopped at “Step”. They are there now, and something else brought them.                  | Look at “Step” before the next one comes in.                                                                |
| `mixed-up`               | “email” belongs to another order. The orders got mixed up at “Step”.                             | Pair the orders at “Step” by a field they share, and not by their order.                                    |
| `changed-there`          | “Step” passed on the right value, and the other side keeps a different one in “email”.           | Look at “Step” before the next one comes in.                                                                |
| `lost-zeros`             | “email” was read as a number, so the zeros in front are gone.                                    | Pass “email” on as text.                                                                                    |
| `rounded`                | “email” lost its decimals on the way.                                                            | Pass “email” on as text.                                                                                    |
| `cut-short`              | “email” arrived cut short. The other side keeps fewer characters.                                | Shorten “email” yourself before “Step”, so that nothing important is cut off.                               |
| `reader-skips`           | “Step” moves past them. It returned others from the same time, and never these.                  | Let “Step” go on from the time of the last one, and not from a position.                                    |
