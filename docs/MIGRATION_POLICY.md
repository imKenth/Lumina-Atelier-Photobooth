# Database Migration Policy

This document defines how database schema and data changes are planned, tested, approved, executed, and recorded for Lumina Atelier Photobooth. It applies to developers, release engineers, and anyone preparing a production upgrade.

The policy is **additive-first**. Existing business data, customer records, sessions, photos, settings, and print history must survive every upgrade.

## 1. Scope

This policy covers:

- Changes to `prisma/schema.prisma`.
- SQL files under `prisma/migrations/`.
- Additive compatibility code that upgrades an existing database at startup.
- Data migrations and backfills.
- Rollback and backup-restoration decisions.
- Verification and record-keeping for production upgrades.

It does not authorize changing the schema. Any future schema change must follow this policy and receive the approvals it requires.

## 2. Current migration implementation

The current application uses a custom startup migration runner, not `prisma migrate deploy`:

- On startup, `initializeDatabase()` connects to SQLite and enables WAL mode and foreign keys.
- `applyMigrationsIfNeeded()` checks whether the `BusinessSettings` table exists.
- If the table does **not** exist, the runner reads every `prisma/migrations/<timestamp>_<name>/migration.sql` folder in sorted order and executes its statements. This creates a new database with the full schema.
- If the table already exists, the runner skips the migration folders. Existing installations are upgraded by explicit, additive compatibility functions instead, such as `ensurePrintJobColumns()` and `ensurePhase6Schema()`.
- The application then seeds missing singleton settings and missing default templates. It does not delete or overwrite existing rows.
- There is no `_prisma_migrations` history table and no automated down-migration runner in the current implementation.

This has an important consequence: **adding a new SQL migration file is not sufficient to upgrade an existing installation.** Every schema change that must reach existing databases needs an idempotent upgrade path in the application (or a deliberate, reviewed migration runner change) in addition to the SQL used for new databases.

`prisma/schema.prisma` is the schema source of truth. The Prisma client is generated into `node_modules/.prisma/client` by `prisma generate`, which runs before production builds through the `prebuild` script. The generated client must never be committed as a substitute for the schema.

## 3. Policy rules

1. **Prefer additive changes.** New tables, nullable columns, columns with safe defaults, indexes, and new optional relations are preferred. They must not invalidate existing rows or older application behavior that still needs to read the database.
2. **Preserve production data.** Existing users, customers, events, templates, sessions, photos, print jobs, and settings must remain readable after the upgrade.
3. **Never silently delete or rewrite existing records.** A migration must not drop rows, null out values, merge identities, or change business meaning without explicit approval and a documented data-migration plan.
4. **Destructive schema changes require explicit approval and a verified backup.** This includes dropping or renaming tables or columns, changing column types, tightening constraints, and removing indexes used by production queries.
5. **Every non-additive migration needs a written migration plan.** The plan must describe the current state, target state, data transformation, compatibility window, verification, and rollback.
6. **Migration tests must use isolated databases.** Never test against `%APPDATA%\photobooth-system\data\photobooth.db` or any copy of live data on a production workstation.
7. **Define rollback before production execution.** Decide whether rollback means restoring a verified database backup, reverting application code, or both. There are currently no automated down migrations.
8. **Verify the backup before migrating.** Confirm the backup manifest, database checksum, SQLite integrity, record counts, and photo references before changing production data.
9. **Keep the Prisma schema and generated client consistent.** Update `prisma/schema.prisma`, regenerate the client, run the full test suite, and rebuild the application in the same change set.
10. **Record the production result.** Record the application version, migration identifiers, operator, timestamps, pre- and post-migration counts, backup path, checksums, and verification outcome.

## 4. Definitions

| Term | Meaning |
| --- | --- |
| **Additive migration** | A schema change that only adds new structures or optional data, such as a new table, a nullable column, a column with a safe default, or a new index. Existing rows remain valid and existing queries continue to work. |
| **Non-additive migration** | A schema change that can remove or reinterpret existing data, such as dropping or renaming a column, changing a type, tightening a constraint, or splitting/merging tables. It requires explicit approval and a written plan. |
| **Data migration** | A controlled transformation of existing rows, such as backfilling a new column from an old one. It is separate from the schema change and must be idempotent, testable, and reversible or recoverable. |
| **Rollback** | Returning the application and database to the previous known-good state. In this project, rollback normally means restoring the verified pre-migration backup and reinstalling the previous application version. |
| **Backup restoration** | Replacing the live database with a verified snapshot. This is the last-resort recovery mechanism and loses any changes made after that snapshot. It is not the same as a schema rollback. |

## 5. Required process for an additive change

1. Update `prisma/schema.prisma`.
2. Add a new `prisma/migrations/<timestamp>_<description>/migration.sql` for new databases.
3. Add an idempotent upgrade path for existing databases, using a guarded `ALTER TABLE ... ADD COLUMN` or equivalent. The upgrade must be safe to run more than once and must not rewrite existing values.
4. Regenerate the Prisma client with `npm.cmd run build` (the `prebuild` script runs `prisma generate`) or run `prisma generate` directly.
5. Add or update automated tests that create an isolated SQLite database and exercise both a fresh database and a database created with the previous schema.
6. Run `npm.cmd test` and `npm.cmd run build`.
7. Verify the packaged application includes the generated client and the native query engine.
8. Record the change in the release notes.

## 6. Non-additive change approval gate

A non-additive change must not be merged or deployed until all of the following exist:

- Written approval from the project owner or release owner.
- A verified complete backup of the target production data.
- A migration plan containing:
  - The exact current and target schema.
  - The SQL and application code involved.
  - How existing rows will be read, transformed, or preserved.
  - The expected downtime or maintenance window.
  - A dry run on a copy of representative data in an isolated environment.
  - Pre- and post-migration validation queries and expected results.
  - A rollback decision: restore the pre-migration backup, revert application code, or both.
  - The person responsible for execution and verification.
- A tested restore of the pre-migration backup into an isolated database.
- A communication plan for booth operators, including instructions to stop taking new sessions during the migration window.

If any of these items is missing, the change is not approved.

## 7. Backup verification before migration

Before any production migration:

1. Create a complete backup from **Settings → Storage & Backup**.
2. Confirm the backup folder contains `photobooth.db`, `manifest.json`, and `photos/`.
3. Verify that `databaseSha256` in `manifest.json` matches:

   ```powershell
   Get-FileHash -Algorithm SHA256 .\photobooth.db
   ```

4. Confirm the manifest record counts match expectations for sessions, photos, templates, events, and settings.
5. Confirm the photo file count and total bytes in the manifest match the backup's `photos/` folder.
6. Confirm the database passes SQLite integrity checks. The application performs this when validating a restore; an isolated copy can also be checked with the Prisma client.
7. Copy the backup to a separate physical drive or protected storage location before proceeding.
8. Record the backup path and checksums in the migration record.

Do not begin a migration if the backup cannot be verified or if the only copy is on the machine being upgraded.

## 8. Testing requirements

- Use disposable SQLite databases in a temporary directory or an isolated Windows profile.
- Never point tests at `%APPDATA%\photobooth-system\data\photobooth.db`.
- Test at least these scenarios:
  - Fresh database created from all migrations.
  - Existing database from the previous release upgraded in place.
  - Database containing sessions with photos, edited compositions, event footer photos, print jobs, customers, and settings.
  - Missing optional values, empty tables, and duplicate-looking records.
  - A failed migration path that must leave the original database intact.
- Verify that photo files referenced by the database are still readable after migration.
- Run the complete automated test suite and production build after the migration change.

## 9. Rollback and recovery

Before production execution, decide explicitly:

- **Application rollback:** reinstall the previous application version. This is only safe if the previous version can read the migrated schema.
- **Database rollback:** restore the verified pre-migration backup. This discards all changes made after the backup and must be treated as data loss.
- **Combined rollback:** restore the backup and reinstall the previous application version.

There is currently no automated down-migration mechanism. Do not write ad-hoc SQL against the live database during an incident. Stop the application, preserve a copy of the current `data` and `photos` folders, verify the pre-migration backup, and restore it through the application's restore workflow or a documented manual procedure.

If a restore rollback cannot be verified, the application closes to prevent further use of the database. Follow the on-screen recovery instructions and do not restart the application repeatedly against the same unverified file.

## 10. Production execution and recording

Record the following for every production migration:

| Field | Example |
| --- | --- |
| Date and time | `2026-12-03 14:00 local` |
| Application version before/after | `1.0.0` → `1.0.1` |
| Migration identifiers | `20261203000000_add_example_column` |
| Operator | Name of the person executing |
| Pre-migration backup path | Full path to the verified backup |
| Database SHA-256 before | Hash of the live database before migration |
| Pre-migration counts | Sessions, photos, templates, events, print jobs, settings |
| Migration result | Success or failure with the exact error |
| Post-migration counts | Same counts after migration |
| Integrity result | `PRAGMA quick_check` result and validation outcome |
| Photo verification | Referenced files present and readable |
| Rollback decision | Not needed, application rollback, or backup restoration |
| Notes | Any anomalies, warnings, or follow-up actions |

Keep the record with the release notes and retain the pre-migration backup until the new version has been used successfully in production and the next verified backup has been created.

## 11. Prohibited practices

- Editing the live production database by hand.
- Running an untested migration against `%APPDATA%\photobooth-system\data\photobooth.db`.
- Deleting or rewriting existing records to make a migration pass.
- Dropping or renaming columns without approval, a verified backup, and a migration plan.
- Relying on a backup that has not been opened and verified.
- Using `npm audit fix --force` or unrelated dependency upgrades to resolve a migration problem.
- Treating a photo-only backup as a complete database backup.
- Assuming that adding a SQL migration file automatically upgrades existing installations.
- Using a development command against live customer data without an explicit, approved reason.

## 12. Relationship to backups and release packaging

A database migration is not complete until the application can still create and restore a complete backup. After a schema change:

- Verify that backup creation includes the new schema and all referenced photos.
- Verify that a restore of a pre-migration backup is handled according to the compatibility policy.
- Rebuild the installer and confirm the generated Prisma client and native query engine are packaged.
- Re-run the regression suite before release.

Schema changes that cannot satisfy this policy must be redesigned as additive changes or deferred until an approved migration and rollback plan exists.
