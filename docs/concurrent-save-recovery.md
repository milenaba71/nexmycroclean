# Shared saving and recovery

When two workstations save different garments in the same lot, a revision conflict now rebases rows by garment code and merges independent fields. Append-only event/history entries are retained from both workstations. Changes to the same field require an explicit choice between the local and shared values; deletion/edit collisions also stop for a choice.

A failed save stays at the head of the queue. Later local saves remain queued. Transient failures retry up to five times with a delay, and retry when connectivity returns. The non-modal recovery notice leaves the current form, focus and page intact. A successful response reconciles server-generated exits before processing the next queued edit.

A per-user, per-tab session-storage journal records pending changes and scan jobs before transmission. Reloading the same tab offers recovery against a fresh server revision. This is not a permanent backup: closing the tab, clearing browser storage or exceeding its quota can remove/prevent that local copy. Storage failure is reported; in-memory work and the download-copy action remain available. Unsaved form fields are protected from background redraw but are not part of this save journal until submitted.

Queued scans stop rather than disappear on a blocked save. Resuming requires the original lot and phase. A submitted job is not blindly replayed after a failed queued save. Server permissions, quality checks, workflow validation and revision checks remain authoritative.

## Verification

Run from the repository root with `jsdom` available:

```
node tests/concurrent-save-recovery.cjs
node tests/pending-scan-recovery.cjs
node tests/save-conflict-rebase.cjs
node tests/folding-auto-exit-sync.cjs
node tests/background-work-stability.cjs
node tests/scan-refresh.cjs
node tests/entry-focus-stability.cjs
node tests/lot-search-stability.cjs
node tests/exit-scan-flow.cjs
```

The recovery test exercises ten concurrent clients with a revision-checked mock server, independent rows/history, same-field choice, offline edits, recovery after reload, identity isolation, lost acknowledgements and compact-product hydration. These are isolated simulations, not writes to operational lots.

For an operator acceptance test, use a dedicated test lot on two workstations: edit different garments simultaneously, verify both changes; interrupt one connection while submitting changes, reconnect and retry, verifying one registration per action; edit the same note on both screens and verify the explicit conflict choice. Leave a form open while the other workstation saves and confirm its contents, focus and scroll position remain unchanged.
