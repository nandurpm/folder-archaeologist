# Project TODO

- [x] Implement a read-only recursive scanner with metadata, exclusions, progress reporting, and streamed hashing.
- [x] Analyze file types, directory size totals, file ages, names, empty folders, largest/oldest/newest files, and duplicate groups.
- [x] Generate JSON, CSV, and self-contained HTML reports without modifying scanned folders.
- [x] Provide Linux and Windows local launchers, configurable localhost report serving, and portable-use documentation.
- [x] Add synthetic demo fixtures and automated tests for metadata, duplicates, directory aggregation, exclusions, age classes, and reports.
- [x] Validate the CLI and report server, create a private GitHub repository, and push the completed project.
- [x] Correct report-server option forwarding and add graceful busy-port handling.
- [x] Add interactive HTML-report file filtering and sorting by type, size, and creation date, with regression coverage.
- [x] Add a self-contained visual pie chart for scanned file-type storage distribution to the HTML report.
- [x] Add hover tooltips with exact file count and total bytes for each file-type pie slice.
- [x] Update the pie-chart regression assertion after replacing its static conic-gradient with SVG tooltip slices.
