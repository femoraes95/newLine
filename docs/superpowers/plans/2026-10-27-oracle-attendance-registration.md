# Oracle Attendance Registration Implementation Plan

**Goal:** Register recent Oracle attendances as iDSecure visitors without an external webhook sender.

**Architecture:** A single in-process job runs every 30 seconds, reads the existing Oracle SQL file, and forwards rows to the existing iDSecure visitor service. The local registration control remains the idempotency record. Oracle connectivity is initialized in thick mode only when `ORACLE_CLIENT_LIB_DIR` is configured.

**Tech Stack:** Node.js, `oracledb`, existing iDSecure and local-control services.

## Tasks

### Task 1: Oracle-backed registration job

- [ ] Add a failing node test for successful visitor registration, duplicate suppression, and overlapping-cycle prevention.
- [ ] Implement an injectable attendance-registration job and Oracle query service.
- [ ] Register the one-minute job when the server starts and document its environment variables.
- [ ] Run focused tests, syntax checks, lint, and the complete test suite.
