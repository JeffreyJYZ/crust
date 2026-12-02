// --- keychain target encoding -----------------------------------------------
// Credential Manager keys a generic credential on one `service\account` string. A literal backslash
// inside either field used to make two identities address the same target. Each component is now
// escaped by doubling its backslashes, and the join separator stays one literal backslash:
//
//   ("accounts\work", "token")  -> accounts\\work\token
//   ("accounts", "work\token")  -> accounts\work\\token
//
// A name with no backslash produces the exact old target, so a credential written before this
// change is still found; only names the old adapter refused can produce a different target.
// The scratch buffers are file scope, not locals: doubling can reach 4096 bytes, the PE frame limit.

static char kc_component_service[SHIM_KC_TARGET_MAX * 2];
static char kc_component_account[SHIM_KC_TARGET_MAX * 2];

static long long kc_escape(const char *src, long long len, char *dst, int cap) {
	if (!src || len < 0 || len * 2 + 1 > cap) return -1;
	long long n = 0;
	for (long long i = 0; i < len; i++) {
		if (src[i] == '\\') dst[n++] = '\\';
		dst[n++] = src[i];
	}
	dst[n] = 0;
	return n;
}

static int kc_target(const char *service, long long slen, const char *account, long long alen,
                     kc_wchar *dst, int cap) {
	if (!service || !account || slen <= 0 || alen <= 0 || cap < 3) return -2;
	long long sl = kc_escape(service, slen, kc_component_service, SHIM_KC_TARGET_MAX * 2);
	long long al = kc_escape(account, alen, kc_component_account, SHIM_KC_TARGET_MAX * 2);
	if (sl < 0 || al < 0) return -2;
	int head = MultiByteToWideChar(SHIM_KC_UTF8, 0, kc_component_service, (int)sl, dst, cap - 2);
	if (head <= 0) return -2;
	dst[head] = (kc_wchar)'\\';
	int tail = MultiByteToWideChar(SHIM_KC_UTF8, 0, kc_component_account, (int)al, dst + head + 1,
	                               cap - head - 2);
	if (tail <= 0) return -2;
	dst[head + 1 + tail] = 0;
	return 0;
}

// CredEnumerateW has no pattern we trust for an escaped service, so list builds the same encoded
// prefix in C and matches it literally against each TargetName.
static int kc_prefix(const char *service, long long slen, kc_wchar *dst, int cap) {
	if (!service || slen <= 0 || cap < 3) return -2;
	long long sl = kc_escape(service, slen, kc_component_service, SHIM_KC_TARGET_MAX * 2);
	if (sl < 0) return -2;
	int head = MultiByteToWideChar(SHIM_KC_UTF8, 0, kc_component_service, (int)sl, dst, cap - 2);
	if (head <= 0) return -2;
	dst[head] = (kc_wchar)'\\';
	dst[head + 1] = 0;
	return head + 1;
}

// The account part of a listed target is still escaped; collapse each double backslash to the
// character the caller supplied, so list answers the original name rather than the storage form.
static int kc_escape_wide(const kc_wchar *src, kc_wchar *dst, int cap) {
	if (!src || !dst || cap <= 0) return -2;
	int n = 0;
	for (int i = 0; src[i]; i++) {
		if (src[i] == (kc_wchar)'\\' && src[i + 1] == (kc_wchar)'\\') i++;
		if (n + 1 >= cap) return -2;
		dst[n++] = src[i];
	}
	dst[n] = 0;
	return n;
}
