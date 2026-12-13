export {};

declare global {
	interface Window {
		crust: {
			readonly ready: Promise<void>;
			invoke<T = unknown>(command: string, args?: Record<string, unknown>): Promise<T>;
			listen<T = unknown>(event: string, fn: (payload: T) => void): () => void;
		};
	}
}