// --- downloads: the delegate's IMPs -----------------------------------------
// Three methods, and the two block invokes. Every one of them reads its values in C and reports
// through the sink as a token plus a kind, so JavaScript never receives an Objective-C object and
// reads what it needs from dl_text afterwards.

// download:decideDestinationUsingResponse:suggestedFilename:completionHandler:
static void dl_decide(void *self, void *cmd, obj_t download, obj_t response, obj_t suggested,
                      obj_t completion) {
	long slot = dl_slot_of(download);
	(void)self;
	(void)cmd;
	(void)response;
	// This download's own storage, chosen before either the sink or the answer is read back, so a
	// second download's `decideDestination` cannot overwrite the filename the page is answering.
	dl_select(slot);
	dl_last_token = slot >= 0 ? dl_tokens[slot] : -1;
	*dl_destination_len = 0;
	dl_copy(dl_text, DL_TEXT, dl_utf8(suggested));
	if (dl_sink && dl_last_token > 0) ((void (*)(long long, int))dl_sink)(dl_last_token, DL_ASK);
	// No destination means no download: a nil URL is WebKit's own cancel.
	dl_call_block(completion, *dl_destination_len > 0 ? dl_file_url(dl_destination, *dl_destination_len) : 0);
}

static void dl_finished(void *self, void *cmd, obj_t download, obj_t url) {
	long slot = dl_slot_of(download);
	obj_t path;
	(void)self;
	(void)cmd;
	if (slot < 0) return;
	dl_select(slot);
	dl_last_token = dl_tokens[slot];
	path = ((obj_t (*)(void *, void *))objc_msgSend)(url, sel_registerName("path"));
	dl_copy(dl_text, DL_TEXT, dl_utf8(path));
	if (dl_sink) ((void (*)(long long, int))dl_sink)(dl_last_token, DL_FINISHED);
}

static void dl_failed(void *self, void *cmd, obj_t download, obj_t error) {
	long slot = dl_slot_of(download);
	obj_t text;
	(void)self;
	(void)cmd;
	if (slot < 0) return;
	dl_select(slot);
	dl_last_token = dl_tokens[slot];
	text = ((obj_t (*)(void *, void *))objc_msgSend)(error, sel_registerName("localizedDescription"));
	dl_copy(dl_text, DL_TEXT, dl_utf8(text));
	if (dl_sink) ((void (*)(long long, int))dl_sink)(dl_last_token, DL_FAILED);
}

// The completion of -startDownloadUsingRequest:completionHandler:, whose only argument is the
// download WebKit created — nil when it refused the request. The token is captured in the block,
// so a completion that fires second still belongs to its own start; no FIFO ordering is assumed
// (native-surface.md §4, measured 2026-11-18).
static void dl_start_done(void *block, obj_t download) {
	long long token = ((struct dl_start_block *)block)->token;
	long slot;
	if (token <= 0) return;
	// The completion has landed, so the start block's table entry is free whatever follows: a
	// refused start (nil download) and an abandoned plan both have to return it, or 32 failed
	// starts exhaust the table and no download can begin.
	dl_start_block_done(token);
	if (!download) {
		// WebKit refused the request. No delegate method will ever fire for it, so the reservation
		// is given back here — otherwise the token would hold its slot for the process — and the
		// caller is told, because a token it never hears about again is a promise that never settles.
		slot = dl_slot(token);
		if (slot >= 0) {
			dl_downloads[slot] = 0;
			dl_tokens[slot] = 0;
			dl_select(slot);
		}
		dl_last_token = token;
		dl_copy(dl_text, DL_TEXT, "");
		if (dl_sink) ((void (*)(long long, int))dl_sink)(token, DL_FAILED);
		return;
	}
	// The slot was reserved by dl_start; never allocate a second one here. A cancelled start has
	// already given it back, in which case the object WebKit created must be cancelled instead.
	slot = dl_slot(token);
	if (slot < 0) {
		((void (*)(void *, void *, void *))objc_msgSend)(download, sel_registerName("cancel:"),
		                                                 &dl_cancel_block);
		return;
	}
	((void (*)(void *, void *, obj_t))objc_msgSend)(download, sel_registerName("setDelegate:"),
	                                                dl_delegate);
	dl_downloads[slot] = download;
}

static void dl_cancel_done(void *block, obj_t resume) {
	(void)block;
	(void)resume;
}
