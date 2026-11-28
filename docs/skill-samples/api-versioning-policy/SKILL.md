---
name: api-versioning-policy
description: When a diff changes a public route or a shared contract, flag breaking changes that are not shipped behind a new version or a compatibility shim.
type: convention
---

# API versioning policy

This team never breaks a published route in place. A breaking change ships one of:

1. **A new versioned route** (`/v2/...`) while the old one keeps working, or
2. **A compatibility shim**: the handler accepts both the old and the new shape
   and the response keeps every old field, or
3. **A deprecation window**: the old field/route stays, is marked deprecated in
   the schema `.describe()`, and a removal date is in the PR description.

## Flag
- A breaking change (see `route-signature-breaking-change`) that uses none of the
  three options above → CRITICAL, title "Unversioned breaking change".
- A deprecated field removed in the same PR that deprecated it → CRITICAL.
- A new required request field without a default for old clients → CRITICAL.
- A version bump (`/v2`) that copies the old handler without a test pinning the
  old route's behaviour → WARNING.
