# How often can an n8n workflow lose a record without anyone noticing?

2,376 workflows that people published themselves under an open licence were read by the checker behind Nonefell's weak spots page. Only totals are published here. No workflow and no author is named, and none of their files is republished.

## What came out

COUNT_TABLE

SILENT_LINE

Read this as what a file shows, and no more. A weak spot is a place where a record **can** vanish while the run says success. It doesn't mean that one ever did. Many of these workflows are examples or personal tools, where a lost record costs nothing.

## How right is the checker?

Before its answers were looked at, 150 of these workflows were drawn at random and labelled. The labelling was automated: separate readers that had no access to the checker or its rules went through each workflow, with ten yes or no questions written down beforehand ([codebook](study/codebook.md)). Twenty of them were labelled twice, independently. The two agreed on 198 of 200 answers, and the other two were settled before the scoring.

The first score showed that some rules were wrong too often. They were improved with what the 150 had taught. Then 60 more workflows, which nobody had seen, were drawn and labelled, and the improved rules were scored on them once. That last score is the one to trust.

SCORE_TABLE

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
