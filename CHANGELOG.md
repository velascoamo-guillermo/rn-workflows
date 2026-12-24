# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 0.3.0-beta.1 - Unreleased

### BREAKING (configs with `ota`)

- Generated job names changed: `ota-<platform>` / `native-<platform>` replace
  `ota-update` and `save-fingerprint`.
- "Native release exists" is now looked up through git tags
  `rnw/native/...` instead of the Actions cache. The legacy cache marker is
  **not** read, so the first run per platform after upgrading rebuilds
  natively once.
- `runtimeVersion` is resolved per platform with
  `expo-updates runtimeversion:resolve`; the run fails if a 2-platform app
  resolves the same value for both (use the `fingerprint` policy).
- The Play track defaults to `internal` when `ota` is set (set
  `android.track` to override).
- With `ota`, the iOS lane stops at TestFlight: a `store` target uploads to
  TestFlight and never calls `upload_to_app_store` (submit from App Store
  Connect).
- With `ota`, native lanes set their own build numbers: iOS uses the latest
  TestFlight build + 1 (`increment_build_number`), Android the highest Play
  versionCode across tracks + 1 (`android.injected.version.code`). Manual
  `ios.buildNumber` / `android.versionCode` values are overridden.
- `generate --matrix` workflows with `ota` are now push-triggered (with
  change detection): OTA matrix apps ship on every push to the profile
  branch, not only on `v*` tags.
- Per-app `generate` no longer writes a per-app workflow when the git root
  already has `.github/workflows/rn-release-matrix.yml`; it writes Fastlane
  files (and SETUP.md) only.

### Added

- `ota.stagingChannel`, `e2e.maestro` (`flows`, `platforms`, `iosDevice`),
  `ci.runners` and `ci.env` (with reserved-key validation).
- Self-hosted runner toolchain setup.
- Staging upload, e2e update-id guard, Maestro run and auto-promote to the
  production channel. Promote runs only when the run is on the profile
  branch, `$GITHUB_SHA` is still on `origin/<branch>` and no later run will
  re-ship the leg; otherwise it is skipped with a notice.
- `generate --matrix`: plan-time fingerprint routing, ota/native matrices; a
  native re-check that finds another run already released the fingerprint
  ships the commit as an OTA.
- OTA/e2e readiness checks and an "OTA updates" section in `SETUP.md`.
- Fresh-app acceptance tests for ota+e2e (single app and monorepo).

### Changed

- Upload hardening: `--form-string`, upload key passed via stdin, timeouts,
  non-2xx HTTP responses fail the job.
- All user/event/secret values reach generated `run:` scripts only through
  `env:`.

### Fixed

- `SETUP.md` and the `generate`/`setup` secret checklists print
  `gh secret set NAME --body "<value>"`; the old `gh secret set NAME "<value>"`
  form is rejected by `gh` (#78).
- `init` gives the staging profile `ios.exportMethod: app-store` when its
  distribution includes `testflight` (was always `ad-hoc`, which App Store
  Connect rejects), and warns when `firebase+testflight` share one export
  (#70).
- Single-app `generate` in a monorepo detects the package manager from the
  git root too: lockfile in the app dir, then at the root, then the
  `packageManager` field, then yarn. setup-node's `cache-dependency-path`
  points at the lockfile actually found, OTA workflows included. `generate
  --matrix` also falls back to the `packageManager` field when no lockfile
  is found (#72).

### Known limitations

- Android e2e is beta and unproven live.
- Matrix e2e cannot mix Expo and bare apps.
- The Maestro installer is not checksummed.
- The Android emulator is x86_64 only.
- Without `e2e`, the OTA upload goes straight to the production channel. It
  is skipped for tag runs, runs from a non-profile branch and commits that
  are no longer on the profile branch (ancestry check), but there is no
  newer-commit check, so ordering between two branch pushes relies on the
  per-platform concurrency group only.
- The promote guard (with `e2e`) skips promote when a later run re-ships the
  leg. With a paths filter (matrix, monorepo per-app workflow): the net diff
  `$GITHUB_SHA..origin/<branch>` touches the app's trigger paths. Without one:
  any newer commit. Edge: if the newer push routes native (runtime bump), the
  older runtime's OTA is dropped.
- With `ota`, the per-app `on.push.paths` filter uses the same literal
  prefixes as matrix change detection: `ci.extraPaths` globs are widened to
  their prefix and `!` negations are ignored.
- Tag runs (`v*`) never package, upload, e2e-test or promote an OTA update.
  Native lanes still run, with their pre-release e2e gate.

## 0.2.0 - 2026-08-04

### Added

- CI quality workflow running tests, typecheck, and lint (oxlint) on every push.
- Release workflow that publishes to npm on version tags, using OIDC trusted
  publishing with provenance (no long-lived npm token) and publishing
  prereleases under the `beta` dist-tag.
- `generate --matrix` app-matrix release workflow for monorepos with multiple
  apps.
- Monorepo support: workflows are emitted at the git root, with
  `ci.workflowsDir` (config) / `--workflows-dir` (flag) to control the output
  directory, unique per-app slugs on basename collisions, `ci.extraPaths` for
  apps depending on shared packages, and the emitted workflow's own path
  included in its trigger filters.
- Smart OTA workflow template, generated automatically when a build profile
  declares `ota` config.
- Quality-checks job (test, lint, typecheck) added to generated CI workflows.

### Fixed

- iOS Fastfile signing: `match` profile type is now correctly resolved to
  `AppStore` (previously fell through to `Development` for store builds),
  and the code-signing identity uses `Apple Distribution` instead of the
  legacy `iPhone Distribution`.
- Xcode scheme/workspace resolution: `project.scheme` wins when set, else the
  Expo `name` field is detected (matching what `expo prebuild` actually
  generates), else the bundle-id slug as before.
- Interactive menu no longer re-opens after `generate` completes — citty
  runs the parent command after a matched subcommand, so `generate` now
  exits cleanly on its own.

### Changed

- oxlint wired into CI as the linter for this project.

[Unreleased changes prior to 0.2.0 were published as `0.2.0-beta.0` through
`0.2.0-beta.20` prereleases.]
