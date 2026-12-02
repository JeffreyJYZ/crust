/* --- the parked list: where a timed-out attempt waits, and how it dies ----- */
/* The second half of 30_blocks.c, and the same translation unit: these read the  */
/* entry list and generation counter that part declares. Split out only so neither */
/* file passes the line cap.                                                      */
static void nf_park(nf_entry_t *entry) {
	entry->generation = nf_generation;
	entry->next = nf_pending;
	nf_pending = entry;
}

/* Retire a parked entry whose callback is overdue. The block is NOT freed — the OS may still invoke
   it — so it is repointed at the graveyard entry first, making a late invoke a write to a static.
   What this frees is the per-post entry, so a service that never answers cannot grow the list. */
static void nf_retire(nf_entry_t *entry) {
	void **where = (void **)entry->block;
	if (where) where[4] = (void *)&nf_graveyard;
	free(entry);
}

// Called at the start of each post. Three things die here: a callback that arrived after its caller
// timed out (block and entry together), an entry whose callback is older than NF_PARK_GENERATIONS
// posts and never arrived (entry only, the block is repointed), and nothing else.
static void nf_reap(void) {
	nf_entry_t **link = &nf_pending;
	while (*link) {
		nf_entry_t *entry = *link;
		if (entry->done) {
			*link = entry->next;
			free(entry->block);
			free(entry);
			continue;
		}
		if (nf_generation > entry->generation &&
		    nf_generation - entry->generation > NF_PARK_GENERATIONS) {
			*link = entry->next;
			nf_retire(entry);
			continue;
		}
		link = &entry->next;
	}
}

