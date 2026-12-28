# Design: the carry

Chosen on 28 December 2026. Three directions were built as working pages, each led by a different method. This one won because its movement explains the product. The first page was then rebuilt twice, until it was a place you want to look around in.

## The idea

Every record is one thread. It hops from step to step and lands at the far end. A lost one goes over the edge of the step where it stopped, and hangs under the ground as the thing it is: a loaf, a bell, a candle. Above the line it is carried, below it it fell. An empty underground is the name of the product.

The same threads answer every question by moving: where they fell, what they share, when it began, how long it takes. Nothing is replaced by another chart.

## What makes it pleasant

- One calm thing at first glance. Everything else opens when you come closer.
- Threads are strings. They ring when you brush them, part around your finger, and swing when they hang.
- Things and people before figures. A lost order has a face, a day and somebody waiting.
- Steps are small machines that give a little under the weight.
- Sentences you would say to someone. "It got as far as Has email. Hana has been waiting for four days."

## Colour: azure, white, apricot, navy

| Name             | Value                | For                                         |
| ---------------- | -------------------- | ------------------------------------------- |
| page             | `#1d6ff2`            | the ground of every screen                  |
| sheet            | `#ffffff`            | what lies on it                             |
| well, tint       | `#edf4ff`, `#d9e7ff` | rows, quiet controls                        |
| ink, ink-2       | `#0a2a66`, `#47619a` | words. There is no black                    |
| thread, thread-2 | `#ffffff`, `#a9cbff` | what is carried, by day                     |
| falling, fallen  | `#ffb66e`, `#0a2a66` | a lost thread above and below the line      |
| fallen-tint      | `#ffe6d2`            | the disc of a lost thing, a step in trouble |

Apricot means lost, and only that. A loss is never shown by colour alone: it hangs below the line, it has a name, and it says what is missing. No red, no green. Sister products own green, indigo with pink, yellow with red, and amber on gunmetal.

Dark: page `#0a1a40`, sheet `#12275a`, ink `#e8f0ff`. The threads stay white, apricot stays apricot.

## Shape

- Sheets 36, cards 28, rows 14, controls full pills. Inner radius = outer radius minus the gap.
- The sheet is the ground. It rises to hold a list and sinks to show the threads.
- Rows are parted by tint. No lines between them, none around cells.
- One shadow: `0 26px 60px -30px` in deep navy. Most things have none.

## Type

Google Sans Flex, fully rounded, one family, tabular figures. 58, 40, 23, 19, 17, 16, 15, 14. Headings 680, controls 600 to 650, text 450. Sentence case everywhere.

## Movement

- `--out` `cubic-bezier(0.16, 1, 0.3, 1)` for what arrives, `--move` `cubic-bezier(0.65, 0, 0.35, 1)` for what travels.
- Press 160 ms, small things 200 to 300, sheets 800, an arrangement about 1 s with the oldest thread first.
- Every movement starts from where things are now, so it can be turned around halfway.
- Threads ring for a second and settle. A hanging thing swings with little damping. Nothing bounces twice.
- In the control room, keys used all day move nothing.
- Reduced motion: everything is in its place at once. Nothing is lost by it.

## Drawings

Four colours, flat, round corners, no outlines, drawn on 48 (goods) and 80 x 74 (machines). A step without a drawing of its own is a printer. In the control room a record has no picture of a product, so its thread ends in a plain weight with its number.

## Where it is used

| Screen      | The form                                                                             |
| ----------- | ------------------------------------------------------------------------------------ |
| First page  | the whole week, with goods                                                           |
| One order   | one thread, and under each step what it held there                                   |
| Client list | each flow as a small row of hops. What fell hangs below it                           |
| Flow        | the week, 20 or 20,000 records                                                       |
| Weak spots  | the workflow as the same line of machines, with the places where a thread could fall |
| Report      | the month, flow by flow                                                              |
| Mark        | two hops, both set down                                                              |
