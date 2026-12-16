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
	int done;
	int granted;
	int failed;
	int error_code;
	char error_text[NF_REASON_BYTES];
	char error_domain[128];
	void *block;
	void *sem;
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
