/** Bounded reads for a clipboard image whose size changes mid-read. */
export const MAX_IMAGE_READS = 3;

/** The named failure when the image keeps changing and no complete read lands. */
export const IMAGE_READ_RACE_MESSAGE =
	"crust: clipboard image changed during read, retry limit reached";
