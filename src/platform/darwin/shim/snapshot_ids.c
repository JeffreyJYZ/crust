// --- snapshot completion blocks: one immutable block per capture --------------
// A page can ask for two captures in the same tick. JavaScript fails the older promise, but it
// cannot cancel the older WebKit render, and both completions arrive through the one C sink. With
// one shared block, or a ring whose slot is overwritten by a later capture, the surviving promise
// can be answered with the older window's image. Each render therefore gets its own block whose id
// is fixed at creation and read from the block WebKit calls back, never from a shared slot.
//
// **The blocks are a fixed pool, never malloc'd.** WebKit is documented to call a completion once,
// but a second invoke of a freed 40-byte block is a use-after-free, and nothing in C can prove the
// call will not happen. A pooled entry costs no allocation, so `shot_invoke` can check `active`
// before it reads anything and drop a repeat; a slot is reused only for a new capture, which is why
// the pool also bounds how many renders can be outstanding at once.
// Global blocks are copied by pointer, so this entry stays valid until WebKit invokes it.

typedef struct {
	unsigned long reserved;
	unsigned long size;
} shot_block_descriptor;

// (^)(NSImage *image, NSError *error) — the block itself is the hidden first argument.
typedef struct {
	void *isa;
	int flags;
	int reserved;
	void (*invoke)(void *, void *, void *);
	void *descriptor;
} shot_block_t;

#define SHOT_BLOCK_POOL 32

typedef struct {
	shot_block_t block;
	int id;
	// 1 between the send and its completion. Cleared by the invoke that reports it, by a pre-send
	// release, and by the teardown drain — so a second invoke reads 0 and returns without touching
	// a result that belongs to an older render.
	int active;
} shot_entry_t;

static shot_block_descriptor shot_desc;
static shot_t shot_isa;
static int shot_block_ready;
static shot_entry_t shot_entries[SHOT_BLOCK_POOL];

static int shot_block_init(void) {
	if (shot_block_ready) return 1;
	shot_isa = objc_getClass("__NSGlobalBlock__");
	if (!shot_isa) return 0;
	shot_desc.reserved = 0;
	// A global block's copy is a pointer copy, but name the real size so nothing reads past it.
	shot_desc.size = sizeof(shot_entry_t);
	shot_block_ready = 1;
	return 1;
}

// The id comes from the block WebKit is calling, so a late completion can only report the render it
// belongs to. `active` is read before `id`: a repeat invoke of an already-answered block — or of a
// slot a newer capture has taken — finds 0 and drops, which is the whole guard against the
// double-callback use-after-free.
static void shot_invoke(void *block, void *image, void *error) {
	shot_entry_t *entry = (shot_entry_t *)block;
	int id;
	if (!entry->active) return;
	entry->active = 0;
	id = entry->id;
	shot_finish(image, error, id);
}

/** The block WebKit should call for this generation, or 0 when this system cannot build one. */
static void *shot_block_for(int id) {
	int i;
	if (!shot_block_init()) return 0;
	for (i = 0; i < SHOT_BLOCK_POOL; i++) {
		shot_entry_t *entry = &shot_entries[i];
		if (entry->active) continue;
		entry->block.isa = shot_isa;
		entry->block.flags = SHOT_BLOCK_IS_GLOBAL;
		entry->block.reserved = 0;
		entry->block.invoke = shot_invoke;
		entry->block.descriptor = &shot_desc;
		entry->id = id;
		entry->active = 1;
		return &entry->block;
	}
	return 0;
}

/** A send that never reached WebKit owns its block, so it must release it itself. */
static void crust_shot_block_release(void *block) {
	if (block) ((shot_entry_t *)block)->active = 0;
}

/** Teardown: retire every block whose completion can no longer arrive. 1 when the pool emptied. */
int crust_shot_blocks_drain(void) {
	int i;
	int left = 0;
	for (i = 0; i < SHOT_BLOCK_POOL; i++) shot_entries[i].active = 0;
	for (i = 0; i < SHOT_BLOCK_POOL; i++)
		if (shot_entries[i].active) left = 1;
	return left ? 0 : 1;
}

/** How many blocks still wait for a completion, so a caller can see the bound. */
int crust_shot_blocks_pending(void) {
	int i;
	int count = 0;
	for (i = 0; i < SHOT_BLOCK_POOL; i++)
		if (shot_entries[i].active) count++;
	return count;
}
