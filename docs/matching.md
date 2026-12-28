# Matching a record at both ends

## With a shared ID

Most flows write the order number somewhere at the other end. The two values are compared after small differences are removed: `49.00` equals `49`, `$1,200` equals `1200`, capitals and double spaces don't count. `00123` stays text, because reading it as a number would join strangers. `order/5012` and `5012` can be matched by their last part, and cents can be matched with euros.

## Without one

Then several fields are used together. Each field that agrees counts for more the rarer its value is: the same email address says a lot, the same country says little. Each field that disagrees counts against. Time counts too, because an invoice made 20 seconds after an order is a better candidate than one made after nine minutes.

The result is a confidence between 0 and 1.

- From 0.97 it is a match.
- Between 0.15 and 0.97 a person is asked. Until then the record is "can't tell".
- Two equally good candidates share the odds, so both go to a person.

A row that carries **another** ID is never matched like this, however much it looks the same. A regular customer may well order the same thing twice. If its ID belongs to a record Nonefell knows, it is left out. If it belongs to nobody, a person is asked.

The same rule catches a row that lost its ID on the way, which would otherwise be reported twice: once as missing and once as coming from nowhere.

## Repeats

Triggers fire twice more often than people expect. The same record sent again is still one record. If the second copy has newer values, either version counts as correct at the far end.
