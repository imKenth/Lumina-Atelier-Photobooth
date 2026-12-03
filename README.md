# Lumina Atelier Photobooth

Lumina Atelier Photobooth is a commercial, local-first desktop photobooth for Windows. It guides guests through a complete booth flow and gives studio staff a separate admin portal for managing events, templates, sessions, photos, printing, reports, and backups.

The application is intended for studio operators, event photographers, and venue staff who run a photobooth on a dedicated Windows PC. All business data and photos are stored locally; the application does not require a network connection or a cloud account.

## Capabilities

- Guided booth flow: welcome, template selection, camera capture, editing, composition, and print preview.
- Live camera preview and still capture through WebRTC (`getUserMedia`), including camera selection and retakes.
- Template-driven photo strips and compositions rendered with HTML Canvas.
- Photo filters and an editor with undo/redo.
- Print preview and printing through the Windows printer stack.
- Automatic recovery of interrupted sessions, with validation of the original photo files before a session is resumed.
- Admin portal with dashboard, events, templates, gallery, sessions, customers, print history, reports, settings, and storage tools.
- Complete, checksummed backups of the SQLite database and the entire photo library.
- Restore workflow with pre-restore safety backups and photo-conflict protection.

## Technology stack

| Layer | Technology |
| --- | --- |
| Desktop runtime | Electron 45 |
| UI | React 19, React Router 7 |
| Build tool | Vite 6 |
| Styling | Tailwind CSS v4 |
| Database | SQLite |
| Data access | Prisma 5 (`@prisma/client`) |
| Camera | WebRTC / `getUserMedia` |
| Composition and export | HTML Canvas |
| Packaging | electron-builder 26 (NSIS, Windows x64) |

## System requirements

- Windows 10 or Windows 11, 64-bit.
- A camera that is available to Windows and supports WebRTC capture. A USB webcam or a built-in camera is sufficient; good lighting is more important than high resolution.
- A printer installed in Windows with a working driver. The application supports the paper sizes exposed in its settings (4×6, 5×7, A4, and Letter) when the printer driver supports them.
- At least 1 GB of free disk space for the application and temporary files, plus additional space for photos and backups. Originals, edited compositions, and backups all consume space, so plan for several gigabytes on an active booth.
- 8 GB of RAM is recommended for smooth canvas editing and printing. The application runs in a 1280×820 window with a minimum size of 1024×700.

## Development setup

### Prerequisites

- Node.js and npm. This release was verified with Node.js `v26.13.1` and npm `11.20.0`.
- Windows PowerShell. If script execution is disabled, invoke npm as `npm.cmd` rather than `npm`.

### Install dependencies

```powershell
npm.cmd install
```

The Prisma client is generated during install and again by the `prebuild` script before every production build.

### Run the application in development

```powershell
npm.cmd run dev
```

This starts the Vite development server on `127.0.0.1:5173` and launches Electron against it.

### Run the automated tests

```powershell
npm.cmd test
```

### Create a production build

```powershell
npm.cmd run build
```

### Run the production build locally

```powershell
npm.cmd start
```

`start` runs the production build first through the `prestart` script.

> **Important:** development and production runs use the same Windows user-data directory,
> `%APPDATA%\photobooth-system`. Do not run development commands against a workstation that
> contains live customer data unless you intend to operate on that data. Installer and
> destructive tests must be performed on a separate Windows profile, virtual machine, or
> Windows Sandbox.

## Production build and installer

Build the unpacked application:

```powershell
npm.cmd run pack
```

Build the NSIS installer:

```powershell
npm.cmd run dist
```

Artifacts are written to `release\`:

- `Lumina-Atelier-Photobooth-Setup-1.0.0-x64.exe` — the Windows installer.
- `win-unpacked\` — the unpacked application used by the installer build.

The installer is a per-user NSIS package. It does not require administrator elevation, allows the installation directory to be changed, and creates Start Menu and desktop shortcuts.

## Installation

1. Close any running copy of Lumina Atelier Photobooth.
2. Create a complete backup from **Admin → Settings → Storage & Backup** if the machine already contains business data.
3. Run `Lumina-Atelier-Photobooth-Setup-1.0.0-x64.exe`.
4. Choose the installation directory and complete the installer.
5. Launch the application from the Start Menu or the desktop shortcut.

The installer is currently unsigned. Windows SmartScreen may show a warning for an unknown publisher; verify the installer source and hash before running it.

### First launch

On first launch the application:

- Creates its local database at `%APPDATA%\photobooth-system\data\photobooth.db`.
- Creates the photo storage directory at `%APPDATA%\photobooth-system\photos`.
- Seeds default business settings and seven starter templates.
- Opens the booth welcome screen.

If no administrator account exists, the admin login page shows **Initial Setup**. Create the first administrator there. The name must be at least 2 characters, the username at least 3 characters, and the password at least 6 characters. After setup, the administrator can sign in at `/admin/login`.

## Production data locations

All paths below are the verified locations used by the current source code.

| Data | Location |
| --- | --- |
| Application user-data root | `%APPDATA%\photobooth-system` |
| SQLite database | `%APPDATA%\photobooth-system\data\photobooth.db` |
| Original captures | `%APPDATA%\photobooth-system\photos\<session-code>\originals\` |
| Edited compositions | `%APPDATA%\photobooth-system\photos\<session-code>\edited\` |
| Event footer photos | `%APPDATA%\photobooth-system\photos\event-footers\` |
| Pre-restore safety backups | `%APPDATA%\photobooth-system\restore-safety\` |
| Admin recovery database backups | `%APPDATA%\photobooth-system\data\photobooth-recovery-<timestamp>-<suffix>.db` |
| Complete backups | The folder selected by the administrator, in a `lumina-backup-YYYYMMDD-HHMMSS-<random>` subfolder |
| Photo-only backups | The folder selected by the administrator, in a `lumina-photos-backup-<timestamp>` subfolder |
| Application logs | No persistent log file is written. Main-process diagnostics go to the terminal/console when the app is started from one. |

Original captures are named `shot-<slot>-<timestamp>-<random>.<ext>`. Edited compositions are named `composition-<timestamp>-<random>.<ext>`. Print jobs also use temporary files under the photo storage directory; stale temporary files are cleaned up at startup.

The user-data path is pinned to `%APPDATA%\photobooth-system` in both the main application and the admin recovery tool. It is intentionally independent of the installed product name, so upgrading the application does not move existing data.

## Backup and restore

### Create a complete backup

1. Sign in as an administrator.
2. Open **Settings → Storage & Backup**.
3. Select **Backup Database + Photos**.
4. Choose a destination outside the live photo storage folder.

The application creates a consistent SQLite snapshot with `VACUUM INTO`, copies the entire photo storage directory, writes a manifest, validates every referenced photo, and only then renames the hidden staging folder into its final name. A failed backup is not left behind as a valid backup folder.

A complete backup contains:

- `photobooth.db` — the SQLite database snapshot.
- `photos/` — a copy of the entire photo storage tree, including unreferenced files that are still present on disk.
- `manifest.json` — backup format version, application identity, creation time, database SHA-256, database size, record counts, photo file count and total bytes, and a SHA-256 checksum for every photo file.

There is also a **Backup Photo Folder** action for a photo-only copy. It does not include the database or manifest, so it is not a substitute for a complete backup.

Backups are manual; the application does not schedule automatic backups.

### Verify a backup

1. Confirm the backup folder contains `photobooth.db`, `manifest.json`, and `photos/`.
2. Compare the database hash with the manifest:

```powershell
Get-FileHash -Algorithm SHA256 .\photobooth.db
```

The result must match `databaseSha256` in `manifest.json`.
3. Compare the record counts in the manifest with the expected sessions, photos, templates, and events.
4. Confirm the photo file count and byte total in the manifest match the `photos/` folder.
5. Keep the backup on a separate physical drive or another protected location. A backup stored only on the same disk is not protection against disk failure.

The application performs deeper validation when a backup is selected for restore: it checks the SQLite header, runs `PRAGMA quick_check`, verifies the required Lumina tables, and verifies that every photo referenced by the database exists in the backup.

### Restore a complete backup

1. Create a fresh complete backup of the current data before restoring anything.
2. Sign in as an administrator.
3. Open **Settings → Storage & Backup**.
4. Select **Restore Complete Backup** and choose the backup folder that contains `photobooth.db`, `manifest.json`, and `photos/`.
5. Confirm the restore.

Before changing the live database, the application creates a verified pre-restore safety backup under `%APPDATA%\photobooth-system\restore-safety\`. It validates the selected backup, checks for photo conflicts, restores missing photo files, and swaps in the database with rollback protection. Existing photo files are never overwritten; if an existing file differs from the backup, the restore stops and preserves the current file.

A production restore is a high-impact operation. Test the backup on a separate Windows profile or virtual machine whenever possible, and never restore over live data without a verified backup of the current state. If the rollback itself cannot be verified, the application closes to prevent use of an unverified database; follow the on-screen recovery instructions rather than continuing to use that database.

## Recovery

### Interrupted photo sessions

A session that is still marked `Active` when the application starts, or that has been active for 24 hours or more, is treated as interrupted. The booth offers to resume it only after validating:

- The session template still exists and has a compatible shot count and slot configuration.
- Every photo slot has a valid original photo file that can be decoded.
- No duplicate or invalid photo-slot assignments exist.

If validation fails, the session is not resumed. Restore the original photos from a backup before attempting manual recovery.

### Administrator password recovery

If the administrator password is lost:

1. Close Lumina Atelier Photobooth completely.
2. Open a terminal in a maintainer checkout of the project. The recovery command is defined in `package.json`; it is a source-checkout maintenance tool, not a feature exposed by the installed application.
3. Run:

```powershell
npm.cmd run recover-admin
```

For a non-default database location, pass the database path:

```powershell
npm.cmd run recover-admin -- --database "C:\path\to\photobooth.db"
```

The recovery tool refuses to run while the application is open, creates a timestamped database backup in the database directory, lets you select an administrator account, and resets only that account's password. The temporary password is copied to the clipboard. Sign in and change it in **Settings** immediately.

### Common startup errors

- **Database initialization failed** — the database could not be opened or migrated. Check free disk space and file permissions on `%APPDATA%\photobooth-system`, then restore a verified backup if the database is damaged.
- **Backup folder is missing photobooth.db / manifest.json** — the selected folder is not a complete backup. Select the folder that contains all three required entries.
- **Referenced photo is missing** — the database references a file that is not present in the live photo storage or the selected backup. Do not delete the remaining photos; restore the missing files from a verified backup.
- **Database recovery required** — a restore rollback could not be verified. The application closes to protect the database. Create a copy of the current `data` folder before taking further action and follow the backup-restore procedure.

## Upgrade and uninstall

### Upgrade

1. Close the application.
2. Create a complete backup from **Settings → Storage & Backup**.
3. Run the new installer over the existing installation, or choose the same installation directory.
4. Launch the application and verify that existing sessions, photos, templates, events, and settings are present.

The installer writes program files and shortcuts only. It does not include, overwrite, or remove `%APPDATA%\photobooth-system`; the existing database and photos are reused on the next launch.

### Uninstall

1. Close the application.
2. Create a complete backup if you may need the data later.
3. Open **Settings → Apps → Installed apps** (or **Add or remove programs**) and uninstall **Lumina Atelier Photobooth**.

The uninstaller removes the installed program files and shortcuts. It does not delete `%APPDATA%\photobooth-system`, so the database, original photos, compositions, and backups remain. To remove user data completely, delete that folder manually only after confirming that a verified backup exists and that the data is no longer needed.

## Security and data protection

- Electron runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and `webSecurity: true`.
- The renderer receives a narrow preload API; database and storage operations are validated against the application origin and administrator authentication.
- Navigation and popup windows are restricted, and a Content Security Policy is applied in production.
- The application enforces a single running instance.
- Business data and photos remain on the local machine; no cloud service is required.
- The installer is unsigned, so verify the artifact source and SHA-256 before deployment.

## Troubleshooting

- **The camera list is empty** — confirm the camera is enabled in Windows privacy settings and not in use by another application, then reopen the camera step.
- **Printing fails or uses the wrong paper size** — confirm the printer and its driver are installed in Windows and that the selected paper size is supported by that driver. Use **Print Preview** before printing.
- **A build fails during `prisma generate` with `EPERM`** — a running Node/Electron process is holding the Prisma query engine DLL. Close development processes and retry `npm.cmd run build`.
- **The installer warns about an unknown publisher** — the installer is not code-signed. Verify its source and SHA-256 before running it.
- **The app opens with missing data** — check that `%APPDATA%\photobooth-system\data\photobooth.db` exists and that the application is running under the same Windows user account that created the data.

## Known limitations

- The installer is unsigned and Windows SmartScreen may warn.
- There is no automatic update mechanism; upgrades are performed by running a new installer.
- Backups are manual; no backup schedule is built in.
- The application does not write a persistent log file.
- The application targets Windows x64 only.
- Camera capture depends on the camera and driver exposing a WebRTC-compatible stream to Chromium.
- Print output depends on the Windows printer driver and the selected paper size.
- The production renderer bundle is larger than Vite's 500 kB warning threshold; this is a non-blocking build warning.
- The application is local-only; it does not synchronize data between machines.

## Project structure

```text
electron/                 Electron main process, preload, IPC, and services
  ipc/                    IPC handlers for system, printing, and database/storage
  services/               Database, storage, backup, recovery, reporting, printing
prisma/                   Prisma schema and SQL migrations
src/                      React renderer (booth, admin, shared components)
tests/                    Node test suite
build/                    Application icons used by electron-builder
electron-builder.yml      Packaging and NSIS configuration
```

## Development commands summary

| Command | Purpose |
| --- | --- |
| `npm.cmd install` | Install dependencies and generate the Prisma client |
| `npm.cmd run dev` | Start Vite and Electron in development |
| `npm.cmd test` | Run the automated test suite |
| `npm.cmd run build` | Generate Prisma client and build the renderer |
| `npm.cmd start` | Build and run the production renderer in Electron |
| `npm.cmd run pack` | Build the unpacked Windows application |
| `npm.cmd run dist` | Build the Windows NSIS installer |
| `npm.cmd run recover-admin` | Reset an administrator password with a safety backup |
