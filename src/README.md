# Src

## Purpose

Contains the production implementation of Folder Archaeologist: command handling, domain rules, storage, reports, and local serving as applicable.

## Contents

- `analyzer.mjs` — Scans directory metadata, detects structural patterns, and produces Folder Archaeologist's non-destructive organization findings.
- `cli.mjs` — Implements Folder Archaeologist's command-line interface and coordinates validation, persistence, report generation, and local serving.
- `render.mjs` — Generates and serves Folder Archaeologist's demonstration report through a deployment-friendly HTTP host.
- `reports.mjs` — Builds Folder Archaeologist's machine-readable and interactive report artifacts from completed scans.

## Responsibilities

Production behavior belongs here. Generated reports, user data, and repository documentation should remain outside this folder.

## Important Notes

- This folder is part of **Folder Archaeologist** and should be kept consistent with the commands and architecture documented in the root README.
- Paths and file roles listed above reflect the current repository implementation.

