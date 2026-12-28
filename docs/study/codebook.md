# How the 150 workflows were labelled

A sample of 150 workflows was drawn at random, with a fixed seed. The labelling was automated and separate from the checker, and no person has gone over it yet. Each workflow was read as a list of steps with their settings and connections, and ten yes or no questions were answered about it. The questions were written down first. The labels were finished and stored before the checker's answers for these workflows were looked at.

Only what the file shows counts. Steps that are switched off, and steps that can't be reached from a trigger, are left out. "Changes something outside" means that the step makes, updates, deletes or sends something in another system.

| Label                 | Answer yes when                                                                                                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hidden-error`        | A step is set to go on after an error through its normal output ("Continue on fail", "Continue regular output"), and there are steps after it, or it is itself the step that changes something outside. |
| `error-in-success`    | An HTTP Request step changes something outside (not a plain reading call), and no later step checks the answer for an error, a status or a missing ID.                                                  |
| `first-page-only`     | A step reads a list of records from another system, takes only one page or a fixed number of them, and nothing asks for the next page. A deliberate "newest one" (limit 1) is a no.                     |
| `empty-ends-flow`     | A lookup or search in the middle of the flow can come back empty, "Always output data" is off, and a step that changes something outside comes after it. A trigger or the first reading step is a no.   |
| `filter-without-else` | A Filter or IF step stops records that don't match, and nothing happens for them: the other side is not connected, or the step has no other side.                                                       |
| `switch-without-rest` | A Switch step has no path for values that match none of its rules.                                                                                                                                      |
| `one-stops-all`       | Several records go through a step that changes something outside, one after another in one run, and an error at one of them would stop the ones behind it.                                              |
| `code-swallows`       | A Code step catches an error and goes on without passing on that something went wrong.                                                                                                                  |
| `typed-expression`    | A setting holds the text of an expression in curly brackets without being switched to expression mode, so that the brackets themselves would be sent.                                                   |
| `no-error-path`       | The flow changes something outside, and nothing says that somebody is told when it fails: no error workflow, no error output that leads to a message.                                                   |
