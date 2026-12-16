/* --- completion and lifetime synchronisation ------------------------------ */
/* TinyCC has no stdatomic; a zeroed os_unfair_lock is the lifetime lock. */
static unsigned int nf_lifetime;
static void nf_lifetime_lock(void) { os_unfair_lock_lock(&nf_lifetime); }
static void nf_lifetime_unlock(void) { os_unfair_lock_unlock(&nf_lifetime); }

/* One process-lifetime semaphore for the graveyard entry. Never released. */
static int nf_sync_ready;
static void nf_sync_init(void) {
	if (nf_sync_ready) return;
	nf_graveyard.sem = dispatch_semaphore_create(0);
	nf_sync_ready = 1;
}

/* Test-only hook: called with the entry immediately after a callback loads it.
   Never set in production, so this is a no-op there. */
static void (*nf_load_hook)(nf_entry_t *entry);

/* The completion handlers run on a private queue, not the main one, so the bounded wait is a
   semaphore deadline rather than a sleep loop over a flag. Returns 0 only when the callback
   signalled: that signal is the happens-before edge ordering every payload write ahead of the
   caller's reads. Any other result means no completion was observed, so the caller must not read
   done, granted, failed or the error fields at all - they may still be written concurrently. */
static int nf_wait(nf_entry_t *entry, int millis) {
	unsigned long long deadline;
	if (millis <= 0) deadline = DISPATCH_TIME_NOW;
	else deadline = dispatch_time(DISPATCH_TIME_NOW, (long long)millis * (long long)NF_NS_PER_MS);
	return dispatch_semaphore_wait(entry->sem, deadline) == 0 ? 0 : 1;
}
