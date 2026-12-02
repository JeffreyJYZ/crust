# Windows CI — TinyCC had no system include path, so two proofs never ran

Branch `batch/a` at `dca3a24`. Two tests this batch added compiled a C snippet that began with
`#include <string.h>`. On the Windows runner the TinyCC that `bun:ffi`'s `cc()` uses has no system
include path, so the unit failed at line 2 of the generated file:

```
error: 1 errors while compiling …\crust-keychain-legacy-*.c
C:/…/crust-keychain-legacy-*.c:2: error: include file 'string.h' not found
error: 1 errors while compiling …\crust-wave4-com-*.c
C:/…/crust-wave4-com-*.c:2: error: include file 'string.h' not found
```

Both assertions (`toBe(100)`) never executed. macOS and Ubuntu have `string.h`, which is why only
Windows showed it. Fix: delete the dependency instead of configuring an include path, because a
snippet that needs no headers cannot fail on a runner whose headers are missing.

## What each snippet actually used from `<string.h>`

Measured by listing the libc identifiers in the compiled units (the stub, the driver, and the shim
parts the test concatenates), not by reading the file:

| Unit | `<string.h>` functions reached |
| --- | --- |
| `keychain-legacy.test.ts` stub + driver | `memset` ×3, `strcmp` ×7, `strlen` ×1, `memcmp` ×1 |
| `src/platform/windows/shim/48_keychain.c` | none |
| `src/platform/windows/shim/49_keychain_target.c` | none |
| `wave4-com-isolation.test.ts` stub | none at all |
| `src/platform/windows/shim/30_com.c` | none |
| `src/platform/windows/shim/34_slots.c` | none |

So the COM test needed no header and no replacement: the include was dead weight, and deleting it
is the whole change there.

## Replacements, and why each is equivalent for this snippet

The keychain stub declares three helpers, each a fixed-length or NUL-terminated loop, so the compiler
emits the same operations `string.h` would have declared without any header lookup:

- `memset(&s, 0, sizeof s)` → `zero_bytes(&s, (int)sizeof s)`. Both fill the object's own bytes with
  zero and touch nothing past it; `sizeof` is a compile-time constant, and the helper's `int` length
  is the same figure the constant already was here (all three structs are well under 2 GiB). The
  stores then assign every field, so the ordering of the clear against those assignments is
  unchanged.
- `strcmp(a, b) == 0` (7 call sites, always a resolved Win32 name against a string literal) →
  `same_name(a, b)`. Both walk while the bytes match and stop at a mismatch or a NUL, and both
  answer "equal" only when they reach NUL at the same index. Ordering semantics of `strcmp` are not
  used — the call sites only test equality — so returning `1`/`0` instead of a negative/zero/positive
  delta is not observable.
- `strlen(legacy)` → `legacyLen`, counted by the same loop that copies the bytes, so the terminator
  index and the copied length can no longer disagree; the old code wrote
  `target[strlen(legacy)] = 0` after a copy loop over the same string. Both count UTF-8/ASCII bytes
  up to the first NUL, and the literal is pure ASCII.
- `memcmp(secret, "old-secret", 10)` → `same_bytes(secret, "old-secret", 10)` with `!`. Both compare
  exactly 10 bytes and report inequality on the first differing one; only the equality answer is
  consumed, so the sign of a `memcmp` return was never observed.

## Nothing weakened

- Keychain: still writes the legacy `app\token` credential through `CredWriteW` on the *old* target
  string, reads it back through `shim_keychain_get("app", 3, "token", 5, …)` and asserts the exact
  10-byte secret, then asserts `shim_keychain_delete` succeeds. Same four negative exit codes, same
  `100` success value.
- COM: unchanged logic. `handler_renew` twice must yield two distinct handlers with the first
  detached; the older attempt's callback arriving after the newer one must leave `g_env_active` on
  the newer handler with the newer result and `deferred == 1`; `handler_park_slot` must clear the
  slot, drop only its own reference (`releases == 2`) and null that attempt's result.

## Verification

```
bun test src/platform/windows/keychain-legacy.test.ts   1 pass / 0 fail
bun test src/platform/windows/wave4-com-isolation.test.ts  4 pass / 0 fail
bun test <both files>   5 pass / 0 fail, 18 expect() calls
bun check <both files>  no type errors
bun fmt --check <both files>  all formatted
bun run check:lines     PASS
```

No production code touched; both edits are inside the test files' embedded C.
