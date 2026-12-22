import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import "./style.css";

// Bind lang and dir before invoking; the set below is the RTL base languages.
const locale = navigator.language;
document.documentElement.lang = locale;
document.documentElement.dir = /^(ar|ckb|dv|fa|he|ku|ps|sd|ug|ur|yi)(?:-|$)/i.test(locale)
	? "rtl"
	: "ltr";

type Answer = { text: string; ok: boolean } | null;

function App() {
	const [answer, setAnswer] = useState<Answer>(null);

	useEffect(() => {
		let alive = true;
		window.crust
			.invoke("greet", { name: "react" })
			.then((value) => {
				if (alive) setAnswer({ text: String(value), ok: true });
			})
			.catch((error: unknown) => {
				if (alive) {
					setAnswer({
						text: error instanceof Error ? error.message : String(error),
						ok: false,
					});
				}
			});
		return () => {
			alive = false;
		};
	}, []);

	return (
		<main className="card">
			<p className="eyebrow">crust + react</p>
			<h1>Window, bridge, handler.</h1>
			<p className="lede">
				This page was built by Vite, embedded in the app bundle, and served by the
				bridge. The line below is the backend's answer.
			</p>
			<p
				className={`answer${answer === null ? "" : answer.ok ? " ok" : " bad"}`}
				aria-live="polite"
			>
				{answer === null ? "asking the backend…" : answer.text}
			</p>
		</main>
	);
}

const container = document.getElementById("root");
if (!container) throw new Error("react: index.html has no #root element");

createRoot(container).render(
	<StrictMode>
		<App />
	</StrictMode>,
);
