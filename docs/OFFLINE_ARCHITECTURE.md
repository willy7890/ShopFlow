# Offline architecture

## Source of truth

SQLite is the authoritative store for local business data. A transaction committed locally must remain available after the app closes or the device loses connectivity. No internal read or write is allowed to silently fall back to the network.

## Transaction boundaries

For a sale, one database transaction validates the business/store/product scope and stock, records sale and item snapshots, records cash payment, updates balances, writes stock movements and inserts an outbox row. Manual stock changes, customer/supplier account entries and cashbook movements use transactional repository writes. A failure at any point rolls back the full operation.

Money is stored as integer TZS minor units. Quantities use safe integer base units; fractional units require an explicitly designed scaled-integer representation before being enabled.

## Legacy synchronization code and target boundary

The current mobile schema and services still contain an outbox and remote synchronization paths for selected records. Those paths are legacy functionality and do not meet the required product boundary. Do not add new sync entities, background transport, remote catalog reads, or remote business writes. The shipped business workflows must use local SQLite only and must not require a network connection.

Until the legacy paths are removed, preserve existing outbox rows as local historical data and do not silently discard or replay them as part of migrations. A planned removal must explicitly handle existing signed-in workspaces and unresolved queue entries without deleting business records. Conflicts and remote-only data must never be presented as synchronized or authoritative local data.

Database backups are complete SQLite snapshots, including private records and password verifiers. Backup files are not encrypted. Restore validates database integrity and supported schema, requires explicit user confirmation, clears online tokens and the active local session, and then migrates the restored database.

## Connectivity boundary

Core setup, authentication, catalog, purchases, sales, inventory, finance, reports, exports, backup, and restore must all work locally. No remote payment confirmation, communication between devices, remote administration, cloud authentication, external AI, or other online service is part of the required offline business workflow. Any separately retained administrative tooling must be isolated from local business data and must not gate access to local operations.
