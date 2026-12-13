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
		<div
			style={{
				display: "grid",
				gap: 10,
			}}
		>
			<h1
				style={{
					margin: 0,
					fontSize: 20,
					fontWeight: 500,
					letterSpacing: "0.02em",
				}}
			>
				about {"{{name_text}}"}
			</h1>
			<p
				style={{
					margin: 0,
					color: "GrayText",
				}}
			>
				A second static route. Navigating here from the start page is client-side, so a
				working app changes pages without reloading the window.
			</p>
			<Link
				href="/"
				style={{
					fontSize: 13,
				}}
			>
				← back
			</Link>
		</div>
	);
}