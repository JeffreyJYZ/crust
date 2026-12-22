"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

interface CrustInvoke {
	invoke(name: string, args?: Record<string, unknown>): Promise<unknown>;
	baseUrl?: string;
}

declare global {
	interface Window {
		crust?: CrustInvoke;
	}
}

export default function Page() {
	const [answer, setAnswer] = useState("asking the backend…");
	const [status, setStatus] = useState('window.crust.invoke("greet", { name: "crust" })');
	const [ok, setOk] = useState<boolean | null>(null);

	// Bind lang and dir on the client; the set below is the RTL base languages.
	useEffect(() => {
		const locale = navigator.language;
		document.documentElement.lang = locale;
		document.documentElement.dir = /^(ar|ckb|dv|fa|he|ku|ps|sd|ug|ur|yi)(?:-|$)/i.test(locale)
			? "rtl"
			: "ltr";
	}, []);

	useEffect(() => {
		const crust = window.crust;
		if (!crust) {
			setAnswer("no bridge");
			setStatus("window.crust is not installed in this page");
			setOk(false);
			return;
		}

		let live = true;
		crust
			.invoke("greet", { name: "crust" })
			.then((greeting) => {
				if (!live) return;
				setAnswer(String(greeting));
				setStatus(`answered over the bridge · ${crust.baseUrl ?? "unknown origin"}`);
				setOk(true);
			})
			.catch((error: unknown) => {
				if (!live) return;
				setAnswer("invoke failed");
				setStatus(error instanceof Error ? error.message : String(error));
				setOk(false);
			});

		return () => {
			live = false;
		};
	}, []);

	return (
		<main className="card">
			<p className="eyebrow">crust + next</p>
			<h1>Window, bridge, handler.</h1>
			<p className="lede">
				This page is a Next.js static export, embedded in the app bundle, and served by
				the bridge. The line below is the backend's answer.
			</p>
			<p
				className={`answer${ok === null ? "" : ok ? " ok" : " bad"}`}
				aria-live="polite"
			>
				{answer}
			</p>
			<p className="status">{status}</p>
			<Link href="/about" className="link">
				another page →
			</Link>
		</main>
	);
}
