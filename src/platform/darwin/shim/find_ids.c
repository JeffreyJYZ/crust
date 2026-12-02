// --- find completion blocks: one immutable block per search ------------------
// JavaScript can start a second search before the first WebKit completion lands; it fails the
// older promise, but it cannot cancel the older find. A ring of four blocks whose slot is rewritten
// by a later search lets that first completion report the fifth request's id, answering the newer
// search with the older BOOL. Each search gets its own block with the id fixed at creation and read
// from the block WebKit calls back.
//
// **The blocks are a fixed pool, never malloc'd.** WebKit is documented to call a completion once,
// but a second invoke of a freed block is a use-after-free and nothing in C can prove it will not
// happen. A pooled entry costs no allocation, so `find_invoke` can check `active` first and drop a
// repeat; a slot is reused only for a new search, which is why the pool also bounds how many can be
// outstanding at once.

typedef struct {
	unsigned long reserved;
	unsigned long size;
} find_block_descriptor;

// (^)(WKFindResult *result) — the block itself is the hidden first argument.
typedef struct {
	void *isa;
	int flags;
	int reserved;
	void (*invoke)(void *, void *);
	void *descriptor;
} find_block_t;

#define FIND_BLOCK_POOL 32

typedef struct {
	find_block_t block;
	int id;
	// 1 between the send and its completion. Cleared by the invoke that reports it, by a pre-send
	// release, and by the teardown drain.
	int active;
} find_entry_t;

static find_block_descriptor find_desc;
static find_t find_isa;
static int find_block_ready;
static find_entry_t find_entries[FIND_BLOCK_POOL];

static int find_block_init(void) {
	if (find_block_ready) return 1;
	find_isa = objc_getClass("__NSGlobalBlock__");
	if (!find_isa) return 0;
	find_desc.reserved = 0;
	find_desc.size = sizeof(find_entry_t);
	find_block_ready = 1;
	return 1;
}

// `active` is read before `id`: a repeat invoke of an already-answered block, or of a slot a newer
// search has taken, finds 0 and drops. That is the guard against the double-callback use-after-free.
static void find_invoke(void *block, void *result) {
	find_entry_t *entry = (find_entry_t *)block;
	int id;
	if (!entry->active) return;
	entry->active = 0;
	id = entry->id;
	find_finish(id, result);
}

static void *find_block_for(int id) {
	int i;
	if (!find_block_init()) return 0;
	for (i = 0; i < FIND_BLOCK_POOL; i++) {
		find_entry_t *entry = &find_entries[i];
		if (entry->active) continue;
		entry->block.isa = find_isa;
		entry->block.flags = FIND_BLOCK_IS_GLOBAL;
		entry->block.reserved = 0;
		entry->block.invoke = find_invoke;
		entry->block.descriptor = &find_desc;
		entry->id = id;
		entry->active = 1;
		return &entry->block;
	}
	return 0;
}

/** A send that never reached WebKit owns its block, so it must release it itself. */
static void crust_find_block_release(void *block) {
	if (block) ((find_entry_t *)block)->active = 0;
}

/** Teardown: retire every block whose completion can no longer arrive. 1 when the pool emptied. */
int crust_find_blocks_drain(void) {
	int i;
	int left = 0;
	for (i = 0; i < FIND_BLOCK_POOL; i++) find_entries[i].active = 0;
	for (i = 0; i < FIND_BLOCK_POOL; i++)
		if (find_entries[i].active) left = 1;
	return left ? 0 : 1;
}

/** How many blocks still wait for a completion, so a caller can see the bound. */
int crust_find_blocks_pending(void) {
	int i;
	int count = 0;
	for (i = 0; i < FIND_BLOCK_POOL; i++)
		if (find_entries[i].active) count++;
	return count;
}

int crust_find_block_ready(void) { return find_block_init(); }
