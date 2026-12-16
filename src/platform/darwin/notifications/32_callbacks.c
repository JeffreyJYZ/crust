// --- completion callbacks and block allocation -----------------------------
static void nf_auth_invoke(void *block, int granted, void *error) {
	nf_entry_t *entry;
	nf_lifetime_lock();
	entry = ((nf_auth_block_t *)block)->entry; /* word 4, read under the lifetime lock */
	if (nf_load_hook) nf_load_hook(entry);
	entry->granted = granted ? 1 : 0;
	if (!granted) nf_take_error(error, entry);
	entry->done = 1; /* last field write */
	if (entry->sem) (void)dispatch_semaphore_signal(entry->sem);
	nf_lifetime_unlock();
}

static void nf_job_invoke(void *block, void *error) {
	nf_entry_t *entry;
	nf_lifetime_lock();
	entry = ((nf_job_block_t *)block)->entry;
	if (nf_load_hook) nf_load_hook(entry);
	entry->failed = error ? 1 : 0;
	entry->done = 1;
	if (entry->sem) (void)dispatch_semaphore_signal(entry->sem);
	nf_lifetime_unlock();
}

static int nf_blocks_init(void) {
	nf_sync_init();
	if (nf_block_isa) return 1;
	nf_block_isa = objc_getClass("__NSGlobalBlock__");
	if (!nf_block_isa) return 0;
	nf_auth_desc.reserved = 0;
	nf_auth_desc.size = sizeof(nf_auth_block_t);
	nf_job_desc.reserved = 0;
	nf_job_desc.size = sizeof(nf_job_block_t);
	return 1;
}

// One block, one entry, one owner. The block memory is zeroed because a block built from C carries
// no compiler-generated initialiser; the entry holds the block so a parked pair is freed together.
static void *nf_block_new(unsigned long size, void *invoke, void *desc, nf_entry_t **out) {
	nf_entry_t *entry = (nf_entry_t *)malloc(sizeof(nf_entry_t));
	void *block;
	unsigned long i;
	if (!entry) return 0;
	entry->sem = dispatch_semaphore_create(0);
	if (!entry->sem) {
		free(entry);
		return 0;
	}
	block = malloc(size);
	if (!block) {
		dispatch_release(entry->sem);
		free(entry);
		return 0;
	}
	for (i = 0; i < size / sizeof(unsigned long); i++) ((unsigned long *)block)[i] = 0;
	((void **)block)[0] = nf_block_isa;
	((int *)block)[2] = NF_BLOCK_GLOBAL; /* word 1 is flags(int) + reserved(int) */
	((void **)block)[2] = invoke;
	((void **)block)[3] = desc;
	((void **)block)[4] = entry;
	entry->done = 0;
	entry->granted = 0;
	entry->failed = 0;
	entry->error_code = 0;
	entry->error_text[0] = 0;
	entry->error_domain[0] = 0;
	entry->block = block;
	entry->next = 0;
	*out = entry;
	return block;
}

static void *nf_auth_block_new(nf_entry_t **out) {
	return nf_block_new(sizeof(nf_auth_block_t), (void *)nf_auth_invoke, &nf_auth_desc, out);
}

static void *nf_job_block_new(nf_entry_t **out) {
	return nf_block_new(sizeof(nf_job_block_t), (void *)nf_job_invoke, &nf_job_desc, out);
}

// "crust-<n>": a fresh identifier per post, so a second notification is queued
// beside the first rather than replacing it.
static obj_t nf_identifier(void) {
	char buf[32];
	char digits[12];
	int used = 0;
	int value;
	nf_set(buf, 32, "crust-");
	value = ++nf_counter;
	do {
		digits[used++] = (char)('0' + (value % 10));
		value /= 10;
	} while (value > 0);
	while (used > 0) {
		char one[2];
		one[0] = digits[--used];
		one[1] = 0;
		nf_cat(buf, 32, one);
	}
	return nf_nsstring(buf);
}
