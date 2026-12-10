# Spec Delta

## REMOVED Requirements

### Requirement: Thumbnails are made in the background
**Reason**: Seek preview thumbnails are dropped. Reading every video with FFmpeg costs too much disk time and space for what it gives.
**Migration**: Clients need no change. The server drops the `thumbnails` table and deletes `<data_dir>/thumbnails` at start. The background job only reads media info.

### Requirement: Clients read the thumbnail layout and sheets
**Reason**: Nothing makes thumbnails any more.
**Migration**: `GET /api/v1/files/{id}/thumbnails` and `GET /api/v1/files/{id}/thumbnails/{n}` are gone. Clients show only the time over the scrubber.

### Requirement: Thumbnails go away with their file
**Reason**: There are no thumbnails left to delete.
**Migration**: None.

### Requirement: The scrubber shows the frame
**Reason**: There are no frames to show.
**Migration**: The web and Apple TV scrubbers show only the time at the pointer or the handle.
