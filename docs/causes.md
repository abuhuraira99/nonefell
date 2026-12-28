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
