## ADDED Requirements

### Requirement: Act on several downloads
The Downloads page SHALL let an admin pick several downloads and act on them together. A **Select** button SHALL start selecting; while selecting, each row SHALL show a check box, reachable and ticked with the keyboard or a remote, and a click on the row SHALL tick it, Shift-click a range. ⌘/Ctrl-click on a row SHALL start selecting with it. Escape or **Done** SHALL end selecting, and Escape SHALL then not also go back a page.

The selection bar SHALL say how many are picked, offer **Select all** and **Clear**, and offer only the actions that apply to at least one picked download: **Pause** (downloading, seeding, queued or waiting), **Resume** (paused or completed, with their files still in the downloads folder), **Check files again** (with their files, not queued), **Remove from list** and **Delete with files**. Each action SHALL apply only to the picked downloads it fits. Remove and delete SHALL ask first; deleting SHALL name how many downloads and their size. After an action the page SHALL say how it went, naming failures, end selecting and show the list as it is. A single download's Pause or Resume that fails SHALL say why, and the list SHALL be reloaded after any action, whether it succeeded or not.

#### Scenario: Pause the running ones
- **WHEN** an admin picks a downloading, a paused and a cleaned-up download and chooses Pause
- **THEN** only the downloading one is paused, the page says "Paused 1 download", and selecting ends

#### Scenario: A failure is told
- **WHEN** resuming a picked download fails
- **THEN** the page says "0 of 1 resumed" with the reason

#### Scenario: Delete with files
- **WHEN** an admin picks three downloads and chooses Delete with files, then confirms the dialog that names "3 downloads" and their size
- **THEN** each is removed with `delete_files` set, and the page says "Deleted 3 downloads"

#### Scenario: Nothing to resume for cleaned-up downloads
- **WHEN** every picked download had its files removed from the downloads folder
- **THEN** the bar offers neither Resume nor Check files again
