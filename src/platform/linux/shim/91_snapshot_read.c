// --- snapshot reads: what the last render produced --------------------------
// The second half of `90_snapshot.c`, and the same translation unit: these read the statics the
// completion handler in that part fills. Split out only so neither file passes the line cap.
unsigned long shim_snapshot_generation(void) { return shot_current; }
unsigned long shim_snapshot_result_generation(void) { return shot_result_gen; }

int shim_snapshot_state(void) { return shot_state; }
const char *shim_snapshot_failure(void) { return shot_error; }
long shim_snapshot_width(void) { return shot_w; }
long shim_snapshot_height(void) { return shot_h; }
double shim_snapshot_scale(void) { return shot_scale; }
long shim_snapshot_length(void) { return shot_len; }

// Length first, then an exact-size copy. `generation` is the caller's own take: a render that
// completed between the two calls publishes a different result, and answering `shot_len` for it
// would let the caller report a short copy of bytes that belong to another capture (K8). The
// mismatch is its own answer, `-2`, never a length.
long shim_snapshot_read(unsigned long generation, char *dst, long cap) {
	long i;
	if (!shot_bytes || shot_len <= 0) return -1;
	if (generation != shot_result_gen) return -2;
	if (!dst || cap <= 0) return shot_len;
	for (i = 0; i < shot_len && i < cap; i++) dst[i] = shot_bytes[i];
	return shot_len;
}
