// --- the modern path: UNUserNotificationCenter -----------------------------
//
// Returns -1 when it cannot run at all (and says why in nf_skip), otherwise a
// status. A -1 must fall through to the deprecated center; anything else is the
// answer, because falling back after a denial would ask twice.
static int nf_post_modern(const char *title, const char *body, int auth_wait_ms) {
	obj_t cls = objc_getClass("UNUserNotificationCenter");
	obj_t content_cls = objc_getClass("UNMutableNotificationContent");
	obj_t request_cls = objc_getClass("UNNotificationRequest");

	if (!cls || !content_cls || !request_cls) {
		nf_set(nf_skip, NF_SKIP_BYTES, "the UserNotifications framework is not linked");
		return -1;
	}
	if (!nf_has_bundle_id()) {
		nf_set(nf_skip, NF_SKIP_BYTES,
		       "an unbundled process has no bundle identifier, which "
		       "+[UNUserNotificationCenter currentNotificationCenter] aborts on");
		return -1;
	}
	if (!nf_responds(cls, "currentNotificationCenter")) {
		nf_set(nf_skip, NF_SKIP_BYTES, "+[UNUserNotificationCenter currentNotificationCenter] is absent");
		return -1;
	}
	if (!nf_has_instance("UNUserNotificationCenter", "requestAuthorizationWithOptions:completionHandler:")) {
		nf_set(nf_skip, NF_SKIP_BYTES, "-requestAuthorizationWithOptions:completionHandler: is absent");
		return -1;
	}
	if (!nf_has_instance("UNUserNotificationCenter", "addNotificationRequest:withCompletionHandler:")) {
		nf_set(nf_skip, NF_SKIP_BYTES, "-addNotificationRequest:withCompletionHandler: is absent");
		return -1;
	}
	if (!nf_responds(request_cls, "requestWithIdentifier:content:trigger:")) {
		nf_set(nf_skip, NF_SKIP_BYTES, "+[UNNotificationRequest requestWithIdentifier:content:trigger:] is absent");
		return -1;
	}
	if (!nf_has_instance("UNMutableNotificationContent", "setTitle:")) {
		nf_set(nf_skip, NF_SKIP_BYTES, "-[UNMutableNotificationContent setTitle:] is absent");
		return -1;
	}
	if (!nf_blocks_init()) {
		nf_set(nf_skip, NF_SKIP_BYTES,
		       "the __NSGlobalBlock__ class is absent, so a completion handler cannot be built");
		return -1;
	}

	obj_t center = ((obj_t (*)(void *, void *))objc_msgSend)(cls, nf_sel("currentNotificationCenter"));
	if (!center) {
		nf_set(nf_skip, NF_SKIP_BYTES, "+currentNotificationCenter returned nil");
		return -1;
	}
	nf_center = 1;

	// Authorization is requested explicitly, before anything is queued.
	// Options 6 is alert | sound. This post's block and answer live in their own entry: a callback
	// arriving after this wait gives up cannot write the next post's result.
	nf_entry_t *auth = 0;
	void *auth_block = nf_auth_block_new(&auth);
	if (!auth_block) {
		nf_set(nf_skip, NF_SKIP_BYTES, "the authorization completion block could not be allocated");
		return -1;
	}
	nf_park(auth);
	((void (*)(void *, void *, unsigned long long, void *))objc_msgSend)(
	    center, nf_sel("requestAuthorizationWithOptions:completionHandler:"),
	    (unsigned long long)6, auth_block);
	// The caller owns this wait: a first post triggers the system permission prompt, and
	// 1500 ms — what this used to allow — is shorter than a person takes to read a dialog.
	// Clamped, because a negative or absurd value would stall an invoke for no reason.
	nf_wait(&auth->done, auth_wait_ms < 0 ? 0 : auth_wait_ms > 120000 ? 120000 : auth_wait_ms);
	if (!auth->done) {
		nf_cat(nf_reason, NF_REASON_BYTES,
		       "UNUserNotificationCenter: authorization was requested and the OS has not answered "
		       "yet, so nothing is confirmed as delivered");
		return NF_AUTH;
	}
	if (!auth->granted) {
		char line[NF_REASON_BYTES];
		line[0] = 0;
		nf_cat(line, NF_REASON_BYTES, "UNUserNotificationCenter: authorization was denied");
		if (auth->error_code != 0 || auth->error_text[0]) {
			// The OS's own words, not ours: `UNErrorDomain` says the system refused the app,
			// `com.apple.usernotifications` says the user did, and the two need opposite
			// responses — register or sign, versus ask again later.
			char detail[NF_REASON_BYTES];
			detail[0] = 0;
			nf_cat(detail, sizeof detail, " (code ");
			char digits[16];
			int value = auth->error_code;
			int at = 0;
			if (value == 0) {
				digits[at++] = '0';
			} else {
				if (value < 0) {
					digits[at++] = '-';
					value = -value;
				}
				char reversed[12];
				int count = 0;
				while (value > 0 && count < 11) {
					reversed[count++] = (char)('0' + (value % 10));
					value /= 10;
				}
				while (count > 0) digits[at++] = reversed[--count];
			}
			digits[at] = 0;
			nf_cat(detail, sizeof detail, digits);
			if (auth->error_text[0]) {
				nf_cat(detail, sizeof detail, ": ");
				nf_cat(detail, sizeof detail, auth->error_text);
			}
			nf_cat(detail, sizeof detail, ")");
			nf_cat(line, NF_REASON_BYTES, detail);
			// Measured on 2026-11-14, and the signature is not a cause. Two things refuse this, each isolated with a fresh identifier and ad-hoc signing: a bundle run from the system temp directory (the identical bundle in `/var/folders/…T` answered code 1 while the `~/dev` copy delivered, twice each way), and an identifier macOS already recorded as denied, which is never re-asked whatever signs it — the probe id answered code 1 ad-hoc, under an Apple Development certificate, via LaunchServices and from ~/Applications.
			// A recorded denial is *not* permanent: re-enabling that app in System Settings → Notifications made the same probe id deliver with no rebuild.
			if (auth->error_code == 1 && nf_same(auth->error_domain, "UNErrorDomain")) {
				nf_cat(line, NF_REASON_BYTES,
				       ". macOS refuses this authorization in two measured cases: the .app runs "
				       "from the system temp directory, or this bundle identifier was recorded as "
				       "denied earlier. The signature is not the cause. Turn the app back on in "
				       "System Settings > Notifications (a denial is reversible, measured), or run "
				       "from a normal directory, or change app.id in crust.config.ts");
			}
		}
		nf_set(nf_reason, NF_REASON_BYTES, line);
		return NF_AUTH;
	}

	obj_t content = ((obj_t (*)(void *, void *))objc_msgSend)(content_cls, nf_sel("alloc"));
	content = content ? ((obj_t (*)(void *, void *))objc_msgSend)(content, nf_sel("init")) : 0;
	if (!content) {
		nf_cat(nf_reason, NF_REASON_BYTES, "UNUserNotificationCenter: UNMutableNotificationContent could not be built");
		return NF_ERROR;
	}
	obj_t title_text = nf_nsstring(title);
	if (!title_text) {
		nf_release(content);
		nf_cat(nf_reason, NF_REASON_BYTES, "UNUserNotificationCenter: the title NSString could not be built");
		return NF_ERROR;
	}
	if (nf_has_instance("UNMutableNotificationContent", "setTitle:"))
		((void (*)(void *, void *, obj_t))objc_msgSend)(content, nf_sel("setTitle:"), title_text);
	nf_release(title_text);
	if (nf_strlen(body) > 0 && nf_has_instance("UNMutableNotificationContent", "setBody:")) {
		obj_t body_text = nf_nsstring(body);
		if (body_text) {
			((void (*)(void *, void *, obj_t))objc_msgSend)(content, nf_sel("setBody:"), body_text);
			nf_release(body_text);
		}
	}

	obj_t identifier = nf_identifier();
	if (!identifier) {
		nf_release(content);
		nf_cat(nf_reason, NF_REASON_BYTES, "UNUserNotificationCenter: the request identifier could not be built");
		return NF_ERROR;
	}
	// A nil trigger delivers immediately. The request retains the content and the identifier.
	obj_t request = ((obj_t (*)(void *, void *, obj_t, obj_t, obj_t))objc_msgSend)(
	    request_cls, nf_sel("requestWithIdentifier:content:trigger:"), identifier, content, (obj_t)0);
	nf_release(identifier);
	nf_release(content);
	if (!request) {
		nf_cat(nf_reason, NF_REASON_BYTES, "UNUserNotificationCenter: +requestWithIdentifier:content:trigger: returned nil");
		return NF_ERROR;
	}

	nf_entry_t *job = 0;
	void *job_block = nf_job_block_new(&job);
	if (!job_block) {
		nf_set(nf_skip, NF_SKIP_BYTES, "the delivery completion block could not be allocated");
		return -1;
	}
	nf_park(job);
	((void (*)(void *, void *, obj_t, void *))objc_msgSend)(
	    center, nf_sel("addNotificationRequest:withCompletionHandler:"), request, job_block);
	nf_wait(&job->done, NF_DELIVER_WAIT_MS);
	if (!job->done) {
		nf_cat(nf_reason, NF_REASON_BYTES,
		       "UNUserNotificationCenter: the request was handed over and the OS has not answered "
		       "yet, so delivery is unconfirmed");
		return NF_AUTH;
	}
	if (job->failed) {
		nf_cat(nf_reason, NF_REASON_BYTES,
		       "UNUserNotificationCenter: -addNotificationRequest:withCompletionHandler: reported an error");
		return NF_ERROR;
	}
	nf_cat(nf_reason, NF_REASON_BYTES,
	       "UNUserNotificationCenter scheduled the request and its completion handler reported no "
	       "error (the OS offers no \"the user saw it\" signal)");
	return NF_DELIVERED;
}

