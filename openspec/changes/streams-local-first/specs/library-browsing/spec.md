# Spec Delta

## ADDED Requirements

### Requirement: Search, local first
The Search page SHALL list titles with a folder copy first ("In your libraries"). Provider search results follow ("More titles"), without the titles already listed. A result held by a streaming library is flagged "Stream" or "Checking…". Streaming titles matching the search but missing from the provider results follow, flagged. Showing these flags SHALL NOT search the indexers.

#### Scenario: A title you have and one you can stream
- **WHEN** a person searches "matrix", the Movies library has The Matrix and a streaming library has The Matrix Resurrections
- **THEN** The Matrix is listed first, and The Matrix Resurrections appears under More titles with the Stream flag
