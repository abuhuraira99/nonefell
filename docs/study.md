# How often can an n8n workflow lose a record without anyone noticing?

2,376 workflows that people published themselves under an open licence were read by the checker behind Nonefell's weak spots page. Only totals are published here. No workflow and no author is named, and none of their files is republished.

## What came out

| The checker found                               | Workflows | Share |
| ----------------------------------------------- | --------: | ----: |
| Nobody is told when the flow fails              |     1,260 |   53% |
| An answer with an error inside is never checked |       572 |   24% |
| A step hides its errors and goes on             |       513 |   22% |
| One bad record stops the ones behind it         |       493 |   21% |
| Records that miss a filter end silently         |       372 |   16% |
| Only the first page of a list is read           |       270 |   11% |
| A lookup that finds nothing ends the flow       |       257 |   11% |
| Code catches an error and says nothing          |       226 |   10% |
| A switch has no path for the rest               |       210 |    9% |
| An expression was typed as plain text           |        98 |    4% |

In 1,552 of the 2,376 workflows (65%) it reported at least one place where a record can be lost without an error. "Nobody is told" isn't counted in that figure, because there the run does fail.

Read this as what a file shows, and no more. A weak spot is a place where a record **can** vanish while the run says success. It doesn't mean that one ever did. Many of these workflows are examples or personal tools, where a lost record costs nothing.

## How right is the checker?

Before its answers were looked at, 150 of these workflows were drawn at random and labelled. The labelling was automated: separate readers that had no access to the checker or its rules went through each workflow, with ten yes or no questions written down beforehand ([codebook](study/codebook.md)). Twenty of them were labelled twice, independently. The two agreed on 198 of 200 answers, and the other two were settled before the scoring.

The first score showed that some rules were wrong too often. They were improved with what the 150 had taught. Then 60 more workflows, which nobody had seen, were drawn and labelled, and the improved rules were scored on them once. That last score is the one to trust.

|                                                 | Right, first 150 | Found, first 150 | **Right, fresh 60** | **Found, fresh 60** | Range for right | Range for found |
| ----------------------------------------------- | ---------------: | ---------------: | ------------------: | ------------------: | --------------: | --------------: |
| Nobody is told when the flow fails              |        82 of 104 |         82 of 92 |            25 of 29 |            25 of 30 |      69% to 95% |      66% to 93% |
| An answer with an error inside is never checked |         27 of 46 |         27 of 30 |            15 of 20 |            15 of 17 |      53% to 89% |      66% to 97% |
| A step hides its errors and goes on             |         12 of 13 |         12 of 29 |            13 of 13 |            13 of 14 |     77% to 100% |      69% to 99% |
| One bad record stops the ones behind it         |         13 of 25 |         13 of 31 |            10 of 16 |            10 of 13 |      39% to 82% |      50% to 92% |
| Records that miss a filter end silently         |         25 of 26 |         25 of 28 |            11 of 11 |            11 of 13 |     74% to 100% |      58% to 96% |
| Only the first page of a list is read           |          8 of 13 |          8 of 18 |              4 of 6 |              4 of 8 |      30% to 90% |      22% to 78% |
| A lookup that finds nothing ends the flow       |          8 of 25 |          8 of 12 |              4 of 7 |              4 of 4 |      25% to 84% |     51% to 100% |
| Code catches an error and says nothing          |         10 of 21 |         10 of 14 |              3 of 6 |              3 of 5 |      19% to 81% |      23% to 88% |
| A switch has no path for the rest               |         11 of 17 |         11 of 14 |             9 of 12 |              9 of 9 |      47% to 91% |     70% to 100% |
| An expression was typed as plain text           |           2 of 4 |           2 of 6 |              0 of 2 |              0 of 1 |       0% to 66% |       0% to 79% |

"Right" is how often the checker's warning is justified. "Found" is how many of the labelled spots it finds. The ranges are 95% intervals, and with 60 workflows they are wide. For the rarer rules they say very little.

What stands out:

- Hidden errors and filters without another side are found reliably. The warnings about them were right every time in the fresh sample.
- "Only the first page is read" is missed half the time, because a file often doesn't show that a service answers in pages.
- "The code catches errors and says nothing" is right only about half the time. Reading code from the outside is hard, and a harmless catch looks like a harmful one.
- Because a warning can be wrong, the counts above are what the checker reported. They aren't corrected for its mistakes.

## How the workflows were chosen

GitHub was searched on 28 December 2026 for repositories about n8n with one of eight open licences: MIT, Apache 2.0, GPL 3.0, AGPL 3.0, BSD 3-Clause, CC0, CC BY 4.0 and the Unlicense. Out of 1,936 repositories, 834 were used.

Left out were:

- 111 repositories that say they gathered workflows from elsewhere, because their licence can't cover other people's work
- repositories with more than 150 JSON files, and forks
- everything after the eighth workflow of one author, so that nobody counts too much
- workflows with fewer than three steps, and ones that have the same steps as another

n8n's own template library wasn't used, because its site asks programs to stay away ([decision 007](decisions/007-no-template-library.md)).

The 834 repositories by licence: MIT 518, Apache-2.0 191, GPL-3.0 68, AGPL-3.0 31, Unlicense 12, CC0-1.0 10, CC-BY-4.0 2, BSD-3-Clause 2. Their names aren't published, because this study is about workflows and not about the people who shared them.

## What this can't say

- Published workflows aren't the ones companies run. Those may be better built, or worse.
- The author of the rules also wrote the codebook. Someone else might draw the lines differently.
- The rules look at one file. An error workflow in another file, or a check outside n8n, can't be seen.
- The labels were made by automated reading, without running the workflows, and no person has checked them yet. Two such readers agreeing says less than two people agreeing.

## Doing it again

The files stay on the computer that collected them. With `gh` signed in to GitHub:

```bash
node scripts/study-collect.ts          # about four hours, because of GitHub's limits
node scripts/study-sample.ts           # draws the 150 with a fixed seed
node scripts/study-sample.ts second    # draws the next 60
node scripts/study-score.ts second     # needs the labels in local/study/labels
node scripts/study-page.ts             # writes the tables into this page
```

The raw figures are in [study/first.json](study/first.json), [study/after-learning.json](study/after-learning.json) and [study/second.json](study/second.json).
