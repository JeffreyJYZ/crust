/** Completion and timeout drivers compiled against the notification unit by the wave-4 test. */
export const COMPLETION_DRIVER = `
#define NF_TEST_WAIT_MS 2000
static void *nf_go;
static void *nf_complete_block;
static void *nf_complete_error;

static void *nf_complete_auth(void *arg) {
	(void)arg;
	(void)dispatch_semaphore_wait(nf_go,
	    dispatch_time(DISPATCH_TIME_NOW, (long long)NF_TEST_WAIT_MS * NF_NS_PER_MS));
	((nf_auth_block_t *)nf_complete_block)->invoke(nf_complete_block, 1, nf_complete_error);
	return 0;
}

static void *nf_complete_deny(void *arg) {
	(void)arg;
	(void)dispatch_semaphore_wait(nf_go,
	    dispatch_time(DISPATCH_TIME_NOW, (long long)NF_TEST_WAIT_MS * NF_NS_PER_MS));
	((nf_auth_block_t *)nf_complete_block)->invoke(nf_complete_block, 0, nf_complete_error);
	return 0;
}

static void *nf_complete_job(void *arg) {
	(void)arg;
	(void)dispatch_semaphore_wait(nf_go,
	    dispatch_time(DISPATCH_TIME_NOW, (long long)NF_TEST_WAIT_MS * NF_NS_PER_MS));
	((nf_job_block_t *)nf_complete_block)->invoke(nf_complete_block, nf_complete_error);
	return 0;
}

/* The caller waits on the entry's semaphore, not on a polled flag. A signalling callback must make
   done and every payload field visible before the wait returns; a timeout must leave done at 0. */
int test_completion(void) {
	int i;
	int waited;
	nf_go = dispatch_semaphore_create(0);
	if (!nf_go) return -1;
	for (i = 0; i < 200; i++) {
		nf_entry_t *entry = 0;
		void *block = nf_auth_block_new(&entry);
		void *thread = 0;
		if (!block || !entry) return -2;
		nf_complete_block = block;
		nf_complete_error = 0;
		nf_park(entry);
		if (pthread_create(&thread, 0, nf_complete_auth, 0)) return -3;
		(void)dispatch_semaphore_signal(nf_go);
		waited = nf_wait(entry, NF_TEST_WAIT_MS);
		if (pthread_join(thread, 0)) return -4;
		if (waited != 0) return -18;
		if (!entry->done || !entry->granted || entry->error_code || entry->error_text[0]) return -5;
		nf_reap();
		if (nf_pending != 0) return -6;
	}
	{
		nf_entry_t *denied = 0;
		void *block = nf_auth_block_new(&denied);
		void *thread = 0;
		if (!block || !denied) return -7;
		nf_complete_block = block;
		nf_complete_error = (void *)777;
		nf_park(denied);
		if (pthread_create(&thread, 0, nf_complete_deny, 0)) return -8;
		(void)dispatch_semaphore_signal(nf_go);
		waited = nf_wait(denied, NF_TEST_WAIT_MS);
		if (pthread_join(thread, 0)) return -9;
		if (waited != 0) return -19;
		if (!denied->done || denied->granted || denied->error_code != 1) return -10;
		if (!nf_same(denied->error_domain, "UNErrorDomain")) return -11;
		if (!nf_same(denied->error_text, "stale text")) return -12;
		nf_reap();
	}
	{
		nf_entry_t *job = 0;
		void *block = nf_job_block_new(&job);
		void *thread = 0;
		if (!block || !job) return -13;
		nf_complete_block = block;
		nf_complete_error = (void *)900;
		nf_park(job);
		if (pthread_create(&thread, 0, nf_complete_job, 0)) return -14;
		(void)dispatch_semaphore_signal(nf_go);
		waited = nf_wait(job, NF_TEST_WAIT_MS);
		if (pthread_join(thread, 0)) return -15;
		if (waited != 0) return -20;
		if (!job->done || !job->failed) return -16;
		nf_reap();
	}
	if (nf_pending != 0) return -17;
	dispatch_release(nf_go);
	return 100;
}
`;

export const TIMEOUT_DRIVER = `
int test_timeout(void) {
	nf_entry_t *entry = 0;
	void *block = nf_auth_block_new(&entry);
	if (!block || !entry) return -1;
	nf_park(entry);
	/* No callback and no join: a timeout must be the only outcome, and no plain field read is
	   allowed on that path. The lock is taken for the snapshot so the assertion is itself safe. */
	if (nf_wait(entry, 10) == 0) return -2;
	nf_lifetime_lock();
	if (entry->done || entry->granted || entry->error_code || entry->error_text[0]) {
		nf_lifetime_unlock();
		return -3;
	}
	nf_lifetime_unlock();
	/* The unanswered entry stays parked for a later callback; nothing was freed. */
	if (nf_pending != entry) return -4;
	return 100;
}
`;
