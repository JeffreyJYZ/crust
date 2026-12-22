"use client";

import Link from "next/link";
import { useEffect } from "react";

// Static export emits about.html, not a directory index.
export default function About() {
	useEffect(() => {
		const locale = navigator.language;
		document.documentElement.lang = locale;
		document.documentElement.dir = /^(ar|ckb|dv|fa|he|ku|ps|sd|ug|ur|yi)(?:-|$)/i.test(locale)
			? "rtl"
			: "ltr";
	}, []);

	return (
		<main className="card">
			<p className="eyebrow">crust + next</p>
			<h1>about {"{{name_text}}"}</h1>
			<p className="lede">
				A second static route. Navigating here from the start page is client-side, so a
				working app changes pages without reloading the window.
			</p>
			<Link href="/" className="link">
				← back
			</Link>
		</main>
	);
}
