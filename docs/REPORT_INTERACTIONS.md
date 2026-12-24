# Interactive HTML Report Explorer

Generated Folder Archaeologist HTML reports now contain a client-side **Explore scanned files** section. It reads only the report’s already embedded data, allowing users to filter by file type and sort the scanned-file table by size, creation date, or type. It does not rescan, upload, or modify the analyzed folder.

## Local visual verification

On 2026-08-24, the synthetic report was regenerated and opened at `http://127.0.0.1:4042`. The report showed five embedded files, an **All file types** selector with all discovered extensions, a sort selector with largest/smallest/newest/oldest/type options, a live visible count, and populated rows with path, type, storage, and creation timestamp.

The explorer displays at most 250 rows per page. Filtering or sorting resets to the first page.
