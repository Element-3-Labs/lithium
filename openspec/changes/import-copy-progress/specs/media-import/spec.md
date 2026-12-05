## MODIFIED Requirements

### Requirement: Import status
Downloads SHALL report when they were imported, or why the import failed. `POST /api/v1/downloads/{id}/import` SHALL retry a failed import. While an import copies a file, the download SHALL report the bytes copied and the bytes in all, and the Downloads page SHALL show them.

#### Scenario: Retry
- **WHEN** an import failed because the library folder was not writable, and the owner fixes it and retries
- **THEN** the files are imported

#### Scenario: Copy onto a network share
- **WHEN** a finished 6.7 GB movie is being copied into a library on a network share
- **THEN** the download lists `import_copied` and `import_size`, and its row reads "Adding to <folder> · <copied> of 6.7 GB" with its bar filling as the copy goes

#### Scenario: Copy done
- **WHEN** the copy finishes and the file is renamed to its final name
- **THEN** `import_copied` and `import_size` are gone, and the row reads "Added to <folder>"
