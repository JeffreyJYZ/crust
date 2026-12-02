// --- find completion blocks: one immutable block per search ------------------
// JavaScript can start a second search before the first WebKit completion lands; it fails the
// older promise, but it cannot cancel the older find. A ring of four blocks whose slot is rewritten
// by a later search lets that first completion report the fifth request's id, answering the newer
// search with the older BOOL. Each search gets its own block with the id fixed at creation and read
// from the block WebKit calls back.

extern void *malloc(unsigned long);
extern void free(void *);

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

typedef struct {
	find_block_t block;
	int id;
} find_entry_t;

static find_block_descriptor find_desc;
static find_t find_isa;
static int find_block_ready;

static void find_invoke(void *block, void *result) {
	find_entry_t *entry = (find_entry_t *)block;
	int id = entry->id;
	free(entry);
	find_finish(id, result);
}

static int find_block_init(void) {
	if (find_block_ready) return 1;
	find_isa = objc_getClass("__NSGlobalBlock__");
	if (!find_isa) return 0;
	find_desc.reserved = 0;
	find_desc.size = sizeof(find_entry_t);
	find_block_ready = 1;
	return 1;
}

static void *find_block_for(int id) {
	find_entry_t *entry;
	if (!find_block_init()) return 0;
	entry = (find_entry_t *)malloc(sizeof(find_entry_t));
	if (!entry) return 0;
	entry->block.isa = find_isa;
	entry->block.flags = FIND_BLOCK_IS_GLOBAL;
	entry->block.reserved = 0;
	entry->block.invoke = find_invoke;
	entry->block.descriptor = &find_desc;
	entry->id = id;
	return &entry->block;
}

/** A send that never reached WebKit owns its block, so it must release it itself. */
static void crust_find_block_release(void *block) {
	if (block) free(block);
}

int crust_find_block_ready(void) { return find_block_init(); }
