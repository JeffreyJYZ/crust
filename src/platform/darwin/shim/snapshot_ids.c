// --- snapshot completion blocks: one immutable block per capture --------------
// A page can ask for two captures in the same tick. JavaScript fails the older promise, but it
// cannot cancel the older WebKit render, and both completions arrive through the one C sink. With
// one shared block, or a ring whose slot is overwritten by a later capture, the surviving promise
// can be answered with the older window's image. Each render therefore gets its own block whose id
// is fixed at creation and read from the block WebKit calls back, never from a shared slot.
// Global blocks are copied by pointer, so this entry stays valid until WebKit invokes it.

extern void *malloc(unsigned long);
extern void free(void *);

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

typedef struct {
	shot_block_t block;
	int id;
} shot_entry_t;

static shot_block_descriptor shot_desc;
static shot_t shot_isa;
static int shot_block_ready;

// The id comes from the block WebKit is calling, so a late completion can only report the render it
// belongs to. WebKit calls a completion handler once; the entry dies with that call.
static void shot_invoke(void *block, void *image, void *error) {
	shot_entry_t *entry = (shot_entry_t *)block;
	int id = entry->id;
	free(entry);
	shot_finish(image, error, id);
}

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

/** The block WebKit should call for this generation, or 0 when this system cannot build one. */
static void *shot_block_for(int id) {
	shot_entry_t *entry;
	if (!shot_block_init()) return 0;
	entry = (shot_entry_t *)malloc(sizeof(shot_entry_t));
	if (!entry) return 0;
	entry->block.isa = shot_isa;
	entry->block.flags = SHOT_BLOCK_IS_GLOBAL;
	entry->block.reserved = 0;
	entry->block.invoke = shot_invoke;
	entry->block.descriptor = &shot_desc;
	entry->id = id;
	return &entry->block;
}

/** A send that never reached WebKit owns its block, so it must release it itself. */
static void crust_shot_block_release(void *block) {
	if (block) free(block);
}
