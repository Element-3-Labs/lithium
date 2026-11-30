# library-organize Specification

## Purpose
TBD - created by archiving change add-library-organize. Update Purpose after archive.

## Requirements

### Requirement: Organize preview
An admin SHALL be able to preview reorganizing a movies or shows library into its naming. The preview SHALL change nothing on disk. It SHALL list:
- each identified video's target;
- the sidecars that follow it;
- folder files that follow when every video in that folder moves to the same new folder.

Each entry SHALL be "move" or "in place", or "skipped" with a reason: not identified, the target is taken, another file wants that name, or Lithium wouldn't recognise it there.

#### Scenario: Dry run
- **WHEN** an admin previews organizing a library whose files have release names
- **THEN** the preview lists their moves to the naming's paths, and every file on disk is unchanged

### Requirement: Organize apply
Applying a preview SHALL move exactly the previewed entries:
- inside their library folder;
- skipping any file changed since the preview, and any target that is now taken;
- never overwriting or copying.

Lithium's records SHALL follow the files, so watched state and progress are kept. Folders left empty SHALL be removed. Scans SHALL wait while it runs. An interrupted run SHALL continue after a restart.

#### Scenario: Watched state kept
- **WHEN** a watched episode is moved by organize
- **THEN** it is still the same item and still watched

#### Scenario: File changed after the preview
- **WHEN** a file is modified between the preview and apply
- **THEN** it is skipped as changed, and left where it is

### Requirement: Organize undo
Undo SHALL create a reverse run, previewed and applied with the same checks. Applied, it SHALL put the files back where they were.

#### Scenario: Undo
- **WHEN** an admin undoes an applied run and applies the undo
- **THEN** every moved file is back at its original path
