/** Single-thread drivers compiled against the notification unit by wave4-notifications.test.ts. */
export const DRIVER = `
int test_wave4(void) {
	nf_entry_t *first = 0;
	nf_entry_t *second = 0;
	void *block1 = nf_auth_block_new(&first);
	void *block2 = nf_auth_block_new(&second);
	if (!block1 || !block2 || block1 == block2 || first == second) return -1;
	nf_park(first);
	nf_park(second);
	/* A block is invoked through its invoke word, with the block as the first argument. */
	((nf_auth_block_t *)block2)->invoke(block2, 1, 0);
	((nf_auth_block_t *)block1)->invoke(block1, 0, (void *)777);
	if (!second->done || !second->granted || second->error_code || second->error_text[0]) return -2;
	if (!first->done || first->granted || first->error_code != 1) return -3;
	if (!nf_same(first->error_domain, "UNErrorDomain")) return -4;
	if (!nf_same(first->error_text, "stale text")) return -5;
	nf_reap();
	if (nf_pending != 0) return -6;
	return 100;
}

/* An OS callback that never arrives must not park its entry for the life of the process: after
   NF_PARK_GENERATIONS posts the entry is retired, and its block is repointed at the graveyard so a
   late invoke writes nowhere that matters. */
int test_retire(void) {
	nf_entry_t *stale = 0;
	void *block = nf_auth_block_new(&stale);
	if (!block || !stale) return -1;
	nf_park(stale);
	/* One generation short of the bound: still parked, never freed. */
	nf_generation = stale->generation + NF_PARK_GENERATIONS;
	nf_reap();
	if (nf_pending != stale) return -2;
	/* One past it: retired, and the block can no longer reach the freed entry. */
	nf_generation = stale->generation + NF_PARK_GENERATIONS + 1;
	nf_reap();
	if (nf_pending != 0) return -3;
	if (((nf_auth_block_t *)block)->entry != &nf_graveyard) return -4;
	/* A late invoke is a write to the graveyard, not a use-after-free. */
	((nf_auth_block_t *)block)->invoke(block, 1, 0);
	if (!nf_graveyard.done) return -5;
	return 100;
}

/* A retired entry never grows the list without bound: 200 abandoned posts leave at most the
   NF_PARK_GENERATIONS window parked, whatever the post count. */
int test_retire_bounded(void) {
	int i;
	int parked = 0;
	for (i = 0; i < 200; i++) {
		nf_entry_t *entry = 0;
		if (!nf_auth_block_new(&entry)) return -1;
		nf_park(entry);
		nf_generation++;
		nf_reap();
	}
	{
		nf_entry_t *walk = nf_pending;
		while (walk) {
			parked++;
			walk = walk->next;
		}
	}
	if (parked > (int)NF_PARK_GENERATIONS) return -2;
	return 100;
}
`;

/** Deterministic callback-versus-retire interleaving, driven by two gate semaphores. */
export const RACE_DRIVER = `
#define NF_TEST_GATE_MS 200
static nf_entry_t *nf_race_entry;
static void *nf_gate_loaded;
static void *nf_gate_reaped;

/* Fires while the callback holds the lifetime lock, just after the entry load. */
static void nf_race_hook(nf_entry_t *entry) {
	nf_race_entry = entry;
	(void)dispatch_semaphore_signal(nf_gate_loaded);
	(void)dispatch_semaphore_wait(nf_gate_reaped,
	    dispatch_time(DISPATCH_TIME_NOW, (long long)NF_TEST_GATE_MS * NF_NS_PER_MS));
}

static void *nf_race_reaper(void *arg) {
	(void)arg;
	(void)dispatch_semaphore_wait(nf_gate_loaded,
	    dispatch_time(DISPATCH_TIME_NOW, (long long)NF_TEST_GATE_MS * NF_NS_PER_MS));
	nf_reap();
	(void)dispatch_semaphore_signal(nf_gate_reaped);
	return 0;
}

/* With the lock the reaper blocks until the callback finished, then takes the done branch and
   poisons done. Without the lock the reaper retires and poisons first, then the callback writes
   done = 1 into the poisoned entry, so the final assertion fails. */
int test_retire_race(void) {
	nf_entry_t *entry = 0;
	void *block = nf_auth_block_new(&entry);
	void *thread = 0;
	if (!block || !entry) return -1;
	nf_gate_loaded = dispatch_semaphore_create(0);
	nf_gate_reaped = dispatch_semaphore_create(0);
	if (!nf_gate_loaded || !nf_gate_reaped) return -2;
	nf_load_hook = nf_race_hook;
	nf_park(entry);
	nf_generation = entry->generation + NF_PARK_GENERATIONS + 1;
	if (pthread_create(&thread, 0, nf_race_reaper, 0)) return -3;
	((nf_auth_block_t *)block)->invoke(block, 1, 0);
	if (pthread_join(thread, 0)) return -4;
	nf_load_hook = 0;
	dispatch_release(nf_gate_loaded);
	dispatch_release(nf_gate_reaped);
	if (nf_pending != 0) return -5;
	if (nf_graveyard.done) return -6;
	if (nf_race_entry->done != (int)0xA5A5A5A5) return -7;
	return 100;
}
`;
