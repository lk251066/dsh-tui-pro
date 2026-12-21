# Development Guide

This guide covers local development and release verification for `@lk251066/dsh-tui`. The package is a dsh plugin and profile bundle, not a standalone application.

## Current status

The 2.0.0-rc.1 source preview targets DSH 0.3.0-rc.4. Use Node.js `^24.22.3 || >=26.13.1` and pnpm 11.7.0. The host is installed independently from the workspace. See the [quick start](README.md#quick-start) for both the current preview and the legacy profile.

## Setup

```bash
git clone https://github.com/lk251066/dsh-tui-pro.git
cd dsh-tui-pro
pnpm install --frozen-lockfile
```

The base profile now supplies the agent loop, model defaults, storage and projection cache. The plugin launches one project session using this factory. Live assistant frames belong to a single open attempt. Rebuilds must replay committed messages once, preserving any still-open attempt for the selected slot.

## Repository checks

Run these commands from the plugin repository root after each repair phase:

```bash
pnpm run typecheck
pnpm run test
pnpm run lint
pnpm run build
git diff --check
```

All commands must exit successfully. Warnings require review but do not substitute for a failing exit status. See [TESTING.md](TESTING.md) for the behavior and artifact checks that follow.

## Packed-artifact test

Build and pack from the repository root so the artifact is generated from the current package manifest:

```bash
pnpm run pack:artifact
```

Inspect the generated archive before installation. It must contain `lib/index.js`, the exported declaration files, `cordis.patch.yml`, `README.md`, `LICENSE`, the bundled patched `pi-tui` editor and its runtime dependencies, and a `package.json` with `dsh.bundle.patch` set to `./cordis.patch.yml`.

Use a new dsh home and a new profile for the install test:

```bash
dsh plugin --profile tui-smoke add ./packages/lk251066-dsh-tui-<version>.tgz
dsh --profile tui-smoke --dump-config
dsh --profile tui-smoke
```

Set `DSH_HOME` to an empty temporary directory for all three commands. The install must add `@lk251066/dsh-tui` to the profile dependency list and to `dsh.profile.bundles`; the config dump must resolve every package named by the bundled patch.

## Release process

Publish only after every acceptance item in [REPAIR_PLAN.md](REPAIR_PLAN.md) is complete.

1. Commit the source, tests, generated artifacts, and documentation that describe the same version.
2. Push the reviewed commit and confirm the GitHub branch matches the local commit.
3. Run the repository checks, packed-artifact test, public-host smoke, and Linux PTY smoke from that commit.
4. Publish from `packages/dsh-tui` with `npm publish --access public`.
5. Confirm `npm view @lk251066/dsh-tui version` and repeat the clean-profile installation using the registry package name.
6. Create the GitHub tag and Release from the exact published commit. Attach the generated tarball and checksum when GitHub assets are used.
7. Submit the plugin registry entry only after the public installation command succeeds.

The repository provides `.github/workflows/ci.yml` for Linux and Windows pull-request checks. Both platforms run the public-host smoke against `@deepseek-ai/dsh@0.3.0-rc.4`; Linux also runs the real PTY flow and the offline session round trip. `.github/workflows/release.yml` repeats both checks, publishes with npm provenance, verifies the registry version, and attaches the package tarball and SHA-256 file to the GitHub Release.

Never move or reuse the existing `v1.0.0` tag for a different commit. Choose a new version for the first verified release.

## Project structure

```text
dsh-tui-pro/
  packages/dsh-tui/
    src/                 TypeScript source
    tests/               Unit and component tests
    lib/                 Generated package output
    cordis.patch.yml     dsh profile layer
    package.json         npm and dsh bundle metadata
  scripts/               Packed-artifact and public-host verification
  REPAIR_PLAN.md         Current blockers and repair order
  TESTING.md             Verification requirements
```

## License

MIT
