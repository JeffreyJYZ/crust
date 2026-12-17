// --- `crust:pty` on Windows: reclaim a quarantined slot ----------------------
// Fifth part of the ConPTY unit, after close. A reader that missed close's join still owns `output`;
// this is the only call that may release it, and it refuses until the reader is confirmed gone.
// A normal slot needs no reclaim, so the call is idempotent and answers 1 for one already closed.

int shim_pty_reap(int index) {
	if (index < 0 || index >= SHIM_PTY_MAX) return 0;
	shim_pty_slot *slot = &g_pty[index];
	if (!slot->used || slot->closed || !slot->quarantined) return 1;
	if (slot->reader && WaitForSingleObject(slot->reader, 0) != SHIM_PTY_WAIT_OBJECT) {
		// Never wait here: this runs inside the adapter's 20 ms tick. A reader still in ReadFile
		// leaves the slot quarantined; the next tick calls this again. A signalled handle is the
		// only proof the thread is gone and that `output` is safe to close.
		shim_pty_fail("the reader thread still holds the quarantined console", 0);
		return 0;
	}
	if (slot->reader) {
		CloseHandle(slot->reader);
		slot->reader = 0;
	}
	if (slot->input) {
		CloseHandle(slot->input);
		slot->input = 0;
	}
	if (slot->output) {
		CloseHandle(slot->output);
		slot->output = 0;
	}
	if (slot->process) {
		CloseHandle(slot->process);
		slot->process = 0;
	}
	if (slot->thread) {
		CloseHandle(slot->thread);
		slot->thread = 0;
	}
	slot->console = 0;
	slot->quarantined = 0;
	// The reader may have pushed a final burst; keep the ring readable until the caller drains it.
	if (slot->tail == slot->head) shim_pty_release(slot);
	else slot->draining = 1;
	shim_pty_fail("the quarantined pseudo-console was reaped", 0);
	return 1;
}
