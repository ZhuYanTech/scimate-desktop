# SRFC-0001 Product documentation and distribution

[中文版](SRFC-0001-product-documentation.zh.md)

- Feature Name: `product-documentation`
- Start Date: 2026-12-11
- Category: Distribution

## Summary

Researchers can start at the Zhuyan SciMate home page, choose a desktop installer or the independent service, and find instructions and design decisions in Chinese or English. Contributors can trace each product contract and each upstream specification to the project that maintains it.

## Motivation

An Intel Mac and an Apple Silicon Mac need different installers. A saved link to the checksum instructions must still help its reader verify the same release after a site redesign. A researcher reading a design proposal also needs to know whether it describes SciMate or the underlying PenguinHarness.

## Specification

The site provides a home page, platform downloads, documentation and an RFC index. Switching languages preserves the subject of a page. The download list names the release, operating system, architecture and format for every available installer. The independent service has its own source download and installation instructions. An unavailable build has no download action. A release's original files and checksum manifest remain accessible even when an optional mirror is unavailable.

A published document keeps its address, or that address opens an equivalent document and preserves its section. The same rule applies to historical release notes, installation commands and linked assets. A reference entry identifies its source and product scope so readers can distinguish an upstream API from a SciMate feature. Licenses and attributions travel with reused material.

A SciMate proposal has an `SRFC` number, paired English and Chinese texts and a shared semantic version. Each proposal or revision goes through design review independently of its implementation. Imported PenguinHarness proposals retain their `PRFC` numbers and authorship. Publishing an open proposal identifies its review state. Publishing a document never promotes a candidate build to an official release.

Moving a public route requires testing a direct visit, refresh and language switch at the destination. Retiring a duplicate implementation requires identifying every service, desktop, packaging and CI caller, migrating those callers and verifying their results. Reading existing research projects must preserve ownership, grants, application and plugin state. A rollback restores the earlier site and entry points from source without rewriting user data or replacing signed release files.

## Invariants

### Release identity

> A platform download resolves to the official release artifact for its named version, operating system and architecture, with the original integrity evidence available to the reader.

An installer for another processor can carry a valid signature and still be unusable on the reader's machine.

### Specification identity

> Each published RFC retains its originating project, identifier and version across languages and site migrations.

A translation or a site import must preserve the design decision a contributor cites.

## Drawbacks & Alternatives

Two language editions require paired review. Preserving historical addresses also adds compatibility tests. Sending all old links to the home page is cheaper to maintain but loses the installation step or release a reader bookmarked. Renumbering imported proposals would invalidate citations in upstream documentation.

## Changes

### v1.0.0

- Define public routes, download identity, bilingual specification ownership and migration guarantees.
