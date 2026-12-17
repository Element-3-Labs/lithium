## ADDED Requirements

### Requirement: Running jobs say their time left
A running job SHALL show its time left (in the top-right pill, on the Jobs page and in the Lithium Server app) as soon as its pace is known: after something was done and a few seconds passed.

#### Scenario: Matching with a slow AI model
- **WHEN** an AI match run is under way and the model takes seconds per title
- **THEN** the "Matching titles" pill shows a time left once the first titles are done, without waiting for a batch to end

#### Scenario: A run that stops and starts again
- **WHEN** a job's run ends with items left and the same job starts again within 10 minutes
- **THEN** it keeps the pace measured so far, and shows a time left at once

#### Scenario: One long item
- **WHEN** a job works on a single long item that reports how far along it is (a model download, an optimized version)
- **THEN** its time left follows that progress
