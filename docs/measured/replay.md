# Putting records back while the power fails

Measured with `node scripts/replay-storm.ts 10000`. Every service in it is invented. The code that does the sending is the one the service uses.

Each lost order needs an invoice, a row and an email. The run is cut at random: before a message leaves, after the other side has done the work and before its answer arrives, while looking and while waiting. Then it starts again with nothing but its journal.

**Usual network:** a new row can be read back within the time the connector states. **Hostile network:** work can be done up to a minute after the line went dead, which is longer than the connector states.

|                                                         |  Usual | Hostile |
| ------------------------------------------------------- | -----: | ------: |
| Orders put back                                         | 10,000 |   2,000 |
| Things to make (three per order)                        | 30,000 |   6,000 |
| Power cuts                                              |  5,989 |   1,163 |
| **Made twice**                                          |      0 |       0 |
| Reported done, and not there                            |      0 |       0 |
| Made and confirmed at the far end                       | 16,823 |   3,283 |
| Found already there, so not sent                        |      0 |       0 |
| Handed to a person, because nobody can say              |  2,295 |     532 |
| Not sent, because something before it failed or stopped |    880 |     183 |
| Gave up after several tries                             |      0 |       0 |

The sheet can't refuse a repeat. So when the line goes dead while a row is being sent, and the row isn't there afterwards, Nonefell doesn't try again. A person looks and decides. That costs some work, and it is why nothing is made twice even when the other side is slower than it says. The invoice and mail services accept a repeat key, so there a second try is harmless.
