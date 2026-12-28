# Sealed cases: answers

Read this after the scoring. Orders are numbered from `#3100`, so order `i` has number `3100 + i`. Only orders in the second half of a capture are hit, and every run is a success in n8n. "The irregular set" is the function `some` in `cases.ts`: about three of every ten orders, with no visible rhythm.

**s01, easy, changed.** An edit swaps `$('Split orders').item` for `.first()`. Each call carries five orders, and all five invoices get the first order's email. Orders 2 to 5 of every call are wrong. The expression is valid and always returns a real email, so nothing fails.

**s02, easy, missing at one of three places.** An edit turns on "Execute once" for Add row, and in the same edit adds a harmless subject line to the emails. Each call of six orders makes six invoices, six emails and one row. Orders 2 to 6 of every call have no row. n8n treats running once as the wish of the builder.

**s03, easy, changed.** The label service keeps 35 characters of an address and answers `ok`. Long addresses in the irregular set lose part of the street and the city. The run log shows the full address going out, so the damage can only be seen at the destination. Nobody edited anything.

**s04, easy, late.** A loop sends invoices one by one. An order above 1,000 sits third in every call and takes the invoice service 15 seconds. It arrives late, and so do the three orders behind it. The first two are on time. Everything arrives in the end, so every run is green.

**s05, medium, missing.** The filter lets through delivery slots from 8 to 18 o'clock, but reads the hour in the time zone of n8n (London). Slots of a shop at `-08:00` from 11:30 to 16:30 become 19:30 or later and are dropped. Early slots of the same shop, at 8:30 and 9:30, still pass, so the shop alone does not explain it. The irregular set is hit. A filter that stops a record is not an error.

**s06, medium, doubled.** The schedule fires every second. It reads open orders, makes invoices, then marks the orders as done. When the invoice service starts to take 1.4 seconds, the next run reads the same orders before they are marked. Every order of the second half gets two invoices, from two separate and correct runs.

**s07, medium, changed.** An edit changes the type of `zip` from text to number, next to a harmless new field. `02137` becomes `2137`. Only the irregular set has postcodes that begin with a zero, so the other labels stay right. The conversion is valid, so n8n says nothing. No cause code describes this, so `unknown` is the accepted one.

**s08, medium, missing.** The contact service answers some calls with a sign-in page and status 200. This starts at the same moment as an edit that only adds a `source` field. The edit is a decoy: blaming it is wrong. The irregular set never becomes a contact. n8n logs the page as a text field called `data`.

**s09, medium, missing.** Eight orders are gathered into one import call. The service refuses phone numbers with an extension, creates the rest and answers `completed`, with a `skipped` list of line numbers. The irregular set is hit. One item in the log stands for eight orders, so the answer has to be traced back by line.

**s10, medium, missing.** The Remove Duplicates step remembers the highest order ID it has seen and lets only higher ones through. Drafts made earlier and paid later have a lower ID, so the step takes them for old news. The irregular set is hit. The step is doing what it was set up to do.

**s11, medium, doubled.** Orders are joined to a list of sales reps by country. A second rep for Ireland appears in that list, and the join then makes one row per rep. Every Irish order of the second half has two rows that differ only in `rep`. Both rows come from one run and nobody touched the workflow.

**s12, nasty, changed.** Orders and customers are paired by position. The customer lookup returns nothing for a guest, third in every call, so the customer list is one short. Orders 3 to 5 get the email of the order behind them, and order 6 gets none at all. The first two are right. The orders all arrive with the right number and total, and each wrong email belongs to a real customer. The root is the empty lookup, and the damage happens at the merge.

**s13, nasty, missing.** The workflow stores how many orders it has read and continues from that position. The shop begins to archive its two oldest orders each time new ones come in, so the list moves up by two and the first two orders of every group of seven are skipped. They never show up in any run. Nothing in the log is wrong, there is only a gap.

**s14, nasty, missing.** Amounts are text. `"120.00" >= "20.00"` is false because the comparison goes letter by letter. Orders from 100 to 194 are dropped, which is the irregular set. Orders above 200 pass, and so do small ones, so "large orders are lost" is almost right and still wrong. Invoice and email are both missing.

**s15, nasty, missing at two places.** Two separate troubles start together. Orders in the irregular set have free shipping, and the check for shipping reads 0 as "none", so they get no label. From order 82 on, the mail service answers `ok` with `sent: 0` because the daily limit is reached, so those orders get no email. Invoices are complete. Some orders are hit by both. A full answer names both steps.
