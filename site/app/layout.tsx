import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
	title: { default: "crust", template: "%s · crust" },
	description: "Desktop apps from Bun and the system WebView (macOS, Linux, Windows). No Rust, no Chromium.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		<html lang="en">
			<body>
				{children}
				<footer className="site">
					<a href="https://jyz.land">jyz.land</a>
				</footer>
			</body>
		</html>
	);
}
