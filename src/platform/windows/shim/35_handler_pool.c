// --- one handler object per create attempt --------------------------------
// The second half of the slot wrappers in `34_slots.c`, and the same translation unit: these
// allocate and park the `shim_handler` objects that part's vtable calls run on. Split out only so
// neither file passes the line cap.

#define SHIM_HANDLER_POOL 16
static shim_handler g_handler_pool[SHIM_HANDLER_POOL];

shim_handler *handler_new(int step) {
	int i;
	(void)step;
	for (i = 0; i < SHIM_HANDLER_POOL; i++) {
		shim_handler *h = &g_handler_pool[i];
		if (h->in_use) continue;
		{
			unsigned char *bytes = (unsigned char *)h;
			unsigned long n;
			for (n = 0; n < sizeof(*h); n++) bytes[n] = 0;
		}
		h->in_use = 1;
		return h;
	}
	return 0;
}

// Reads of a handler that has been parked must not consume a pool entry: they resolve to the
// empty fallback. Only `handler_renew` allocates a fresh object for a new WebView2 attempt.
shim_handler *handler_slot(shim_handler **slot, shim_handler *fallback) {
	if (!*slot) *slot = fallback;
	return *slot;
}

// 1 when this attempt got its own handler object, 0 when the pool is exhausted. **Never** installs a
// shared static here: an attempt that did that would share its object with a still-parked previous
// attempt, so a late callback from the old one would write the new one's result. A full pool means
// every entry is waiting on a callback that has not arrived, so the caller must fail the attempt.
int handler_renew(shim_handler **slot, int step) {
	shim_handler *old = *slot;
	shim_handler *fresh;
	*slot = 0;
	handler_reap();
	if (old) {
		if (old->done && old != &g_env_fallback && old != &g_ctrl_fallback) old->in_use = 0;
		else handler_park(old);
	}
	fresh = handler_new(step);
	if (!fresh) return 0;
	handler_init(fresh, step);
	*slot = fresh;
	return 1;
}

void handler_park(shim_handler *h) {
	if (!h) return;
	if (h->result) {
		wv2_release(h->result);
		h->result = 0;
	}
	h->failed = 0;
	h->done = 0;
	h->detached = 1;
	if (h->next) return; /* already parked */
	h->next = g_parked;
	g_parked = h;
}

void handler_park_slot(shim_handler **slot) {
	handler_park(*slot);
	*slot = 0;
}

void handler_reap(void) {
	shim_handler **link = &g_parked;
	while (*link) {
		shim_handler *h = *link;
		if (!h->done) {
			link = &h->next;
			continue;
		}
		*link = h->next;
		if (h != &g_env_fallback && h != &g_ctrl_fallback) h->in_use = 0;
	}
}
