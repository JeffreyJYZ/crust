// --- completion handlers ---------------------------------------------------
// A block is plain memory: { isa, flags, reserved, invoke, descriptor }. A
// GLOBAL block (flags bit 28) needs no copy or dispose helper and no heap, which
// is what makes it constructible from C with no compiler support. The isa is
// found through objc_getClass("__NSGlobalBlock__") rather than the exported
// _NSConcreteGlobalBlock data symbol, so a missing symbol cannot break linking.
//
// Each post mints its OWN block and entry. A timed-out wait parks the entry; a late OS callback
// writes into that parked entry and never into the next post's result. The next post reaps only
// entries whose callback has arrived, so an abandoned entry stays alive until its invoke.
#define NF_BLOCK_GLOBAL (1 << 28)

typedef struct {
	unsigned long reserved;
	unsigned long size;
} nf_descriptor;

typedef struct nf_entry {
	volatile int done;
	volatile int granted;
	volatile int failed;
	int error_code;
	char error_text[NF_REASON_BYTES];
	char error_domain[128];
	void *block;
	/* The post that parked this entry. Entries older than NF_PARK_GENERATIONS posts are retired,
	   because an OS callback that never arrives (a dismissed permission prompt, the service down)
	   would otherwise park both of its entries for the life of the process. */
	unsigned long long generation;
	struct nf_entry *next;
} nf_entry_t;

typedef struct {
	void *isa;
	int flags;
	int reserved;
	void (*invoke)(void *, int, void *); // (^)(BOOL granted, NSError *error)
	void *descriptor;
	nf_entry_t *entry;
} nf_auth_block_t;

typedef struct {
	void *isa;
	int flags;
	int reserved;
	void (*invoke)(void *, void *); // (^)(NSError *error)
	void *descriptor;
	nf_entry_t *entry;
} nf_job_block_t;

static obj_t nf_block_isa;
static nf_descriptor nf_auth_desc;
static nf_descriptor nf_job_desc;
static nf_entry_t *nf_pending;
/* Counts posts. A parked entry records the post that parked it, so the reaper can retire the ones
   whose callback has not arrived after NF_PARK_GENERATIONS posts. */
static unsigned long long nf_generation;
#define NF_PARK_GENERATIONS 64ull

/* A retired entry's callback may still fire, so its BLOCK cannot be freed. Instead the block is
   repointed at this entry: a late invoke writes here, and nothing reads it. Only the parked entry
   itself is freed, which is what bounds the leak to no growth in post count. */
static nf_entry_t nf_graveyard;

static int nf_same(const char *a, const char *b) {
	while (*a && *a == *b) {
		a++;
		b++;
	}
	return *a == *b;
}

// The OS's own words go into the entry that received the error, never into a global.
static void nf_take_error(void *error, nf_entry_t *entry) {
	entry->error_text[0] = 0;
	entry->error_domain[0] = 0;
	entry->error_code = 0;
	if (!error) return;
	entry->error_code =
	    (int)((long long (*)(void *, void *))objc_msgSend)(error, sel_registerName("code"));
	void *domain = ((void *(*)(void *, void *))objc_msgSend)(error, sel_registerName("domain"));
	if (domain) {
		const char *utf8 =
		    ((const char *(*)(void *, void *))objc_msgSend)(domain, sel_registerName("UTF8String"));
		if (utf8) nf_set(entry->error_domain, sizeof entry->error_domain, utf8);
	}
	void *description =
	    ((void *(*)(void *, void *))objc_msgSend)(error, sel_registerName("localizedDescription"));
	if (!description) return;
	const char *utf8 =
	    ((const char *(*)(void *, void *))objc_msgSend)(description, sel_registerName("UTF8String"));
	if (utf8) nf_set(entry->error_text, NF_REASON_BYTES, utf8);
}

static void nf_auth_invoke(void *block, int granted, void *error) {
	nf_entry_t *entry = ((nf_auth_block_t *)block)->entry;
	entry->granted = granted ? 1 : 0;
	if (!granted) nf_take_error(error, entry);
	entry->done = 1;
}

static void nf_job_invoke(void *block, void *error) {
	nf_entry_t *entry = ((nf_job_block_t *)block)->entry;
	entry->failed = error ? 1 : 0;
	entry->done = 1;
}

static int nf_blocks_init(void) {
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
	block = malloc(size);
	if (!block) {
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

// The completion handlers run on a private queue, not the main one, so the
// bounded wait is a sleep loop rather than a run-loop pump. Both waits are short
// and only the modern path ever reaches them.
static void nf_wait(volatile int *flag, int millis) {
	int waited = 0;
	while (!*flag && waited < millis) {
		usleep(5000);
		waited += 5;
	}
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
