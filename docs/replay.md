# Putting a record back without doing anything twice

Running a flow again repeats everything it does: the second invoice, the second email. n8n also refuses to retry a run that it counts as a success. So Nonefell doesn't run the flow again. It makes only the missing thing, directly at the place where it belongs.

```mermaid
stateDiagram-v2
  [*] --> planned: a person approves
  planned --> was_there: looked, it is there
  planned --> sending: looked, it isn't there.<br/>Written down first
  sending --> sent: it said yes
  sending --> planned: no answer, and the place<br/>remembers the repeat key
  sending --> unsure: no answer, and the place<br/>can't refuse a repeat
  sending --> failed: it said no
  sent --> confirmed: read back at the far end
  sent --> unsure: it said yes, nothing is there
  planned --> refused: something isn't known
```

## Before anything is sent

**The way it is made has to be proven.** Nonefell reads from the workflow what the step would send. Then it makes the same thing again for up to twelve records that did arrive, and compares every field. All of them have to come out exactly the same, and there have to be at least five. Otherwise it refuses. Records made before that step was last changed don't count.

**A rehearsal** shows every message, field by field.

**What was seen is what is sent.** The approval names the exact messages that were on the screen. If the workflow, the record or the far end changed in the meantime, nothing is sent and the messages have to be looked at again. The same check runs once more right before each one leaves.

**A person approves.** The permission to write is a separate key that you give later, or never.

**The first one goes alone.** If it can't be read back at the far end, the others aren't sent.

## Protection against repeats

| The place                                          | What happens                                                                                               |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Accepts a repeat key, or updates by a unique field | It is looked at first. After a lost answer the same message with the same key is sent again                |
| Can only be searched                               | It is looked at first. After a lost answer nothing is sent again. If the row isn't there, a person decides |
| Can do neither                                     | Nonefell refuses                                                                                           |

Every send is written to the database before it leaves. If the power goes at that moment, the next start knows that it may have gone out. An interrupted replay goes on by itself in the next round.

The key of a send is made from the address of the place and the ID of the record. Two flows that lead to the same place therefore get the same key, and only one of them can send. The key is also remembered when a flow is removed and added again. A second service on the same data folder doesn't start.

## What it refuses

- A record that is "can't tell", or late and still possibly on its way
- An order of which some lines arrived, because sending the whole would repeat those
- Anything promised once per line. Nonefell can only make one thing for a whole record
- Something that arrived and was then deleted by someone
- A message with a value it can't work out, such as the result of a code step
- Everything, when the write key is missing

## Limits

- Fields that can't be read back at the far end can't be compared. The rehearsal names them, so that you look at them yourself.
- If the flow itself makes the record in the second between the look and the send, both can exist. A place with a unique field prevents this, the others don't.
- Repeat keys expire, often after 24 hours. After that the place is treated as one that can only be searched.

The measurement is in [measured/replay.md](measured/replay.md).
