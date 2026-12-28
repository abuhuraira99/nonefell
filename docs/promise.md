# The promise

Each flow has one sentence that says what should happen to every record:

> Every paid order makes one invoice, one row and one email within 10 minutes, with the same total.

All checks come from this sentence. If a check can't be read in it, it doesn't exist.

## The first draft

When you connect a flow, Nonefell reads the last three weeks at both ends and writes a draft. Each part comes with what it was based on.

| Part                            | Where it comes from                                                                                                                                                  |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Which field identifies a record | The pair of fields, one on each side, whose values overlap most and repeat least. Amounts, names and dates are never used, because they only look unique for a while |
| How many per record             | The most common count. If it always equals the number of lines in the order, the promise says "one per line"                                                         |
| Within how long                 | The 99th percentile of past delays, plus half again, rounded up to a time people use                                                                                 |
| Which fields have to match      | Fields that agreed in at least 90% of past records and have enough different values for that to mean something                                                       |
| Which fields are never empty    | Fields that never were                                                                                                                                               |
| Which records count             | Only taken from a condition in the workflow itself                                                                                                                   |

The confidence beside each part is the lower end of a 95% interval, so 12 out of 12 counts for less than 400 out of 400.

## What it asks

Some records may never have arrived before you connected. The past can't show whether that was meant. A draft that treats them as an exception would hide the very loss you are looking for, so Nonefell asks:

> 38 orders with "status" pending never arrived. Is that on purpose?

It asks the same way about fields that are empty now and then.

## States

| State             | Meaning                                                                                                                |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Landed            | It is there, once, in time, with the right values                                                                      |
| On its way        | The limit hasn't passed yet                                                                                            |
| Late              | The limit has passed, and the grace period after it hasn't. Or it arrived after the limit                              |
| Missing           | The place was read completely after the grace period, and it isn't there                                               |
| Made twice        | More of them arrived than promised                                                                                     |
| Arrived changed   | A promised field is empty, different, or holds an expression instead of a value                                        |
| Can't tell        | The place couldn't be read, was read too early, or something similar arrived and a person has to say if it is the same |
| Came from nowhere | It is at the destination, and no record started it                                                                     |

"Can't tell" is never counted as landed, and never as lost.

Each place is judged on its own. A wrong total in the sheet doesn't stop Nonefell from waiting for the invoice.

A record can fall under the promise later than it came in. If the promise is about paid orders and an order is paid an hour after it was placed, the time starts when Nonefell saw that it was paid.

## Silence

A shop with ten orders an hour on Tuesday morning and one on Sunday needs two ideas of normal. Nonefell counts records for each hour of the week in the client's own time zone. It reports silence when a gap that long should happen less than once in ten thousand looks. With less than 14 days or 30 records it says that it is still learning and reports nothing.
