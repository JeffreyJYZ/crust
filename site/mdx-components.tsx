import type { MDXComponents } from "mdx/types";
import { cache, isValidElement, type ReactNode } from "react";
import { Accordion, AccordionItem } from "@/components/accordion";
import { TabPanel, Tabs } from "@/components/tabs";

/**
 * Heading text flattened to plain words for slugging: a heading such as
 * "Targeting another window needs `window:manage`" carries a code element,
 * so the slug has to read through inline elements to their text.
 */
function headingText(node: ReactNode): string {
	if (node == null || typeof node === "boolean") return "";
	if (typeof node === "string" || typeof node === "number") return String(node);
	if (Array.isArray(node)) return node.map(headingText).join("");
	if (isValidElement(node)) return headingText((node.props as { children?: ReactNode }).children);
	return "";
}

/**
 * GitHub-style slug: lowercase, punctuation dropped (backticks, colons and
 * slashes go, the words inside them stay), spaces to hyphens. This is the
 * rule the in-page links were already written against, e.g. `#shell` for
 * the `shell` heading and `#reaching-an-external-httpswss-service`.
 */
function slugify(text: string): string {
	return text
		.trim()
		.toLowerCase()
		.replace(/[^\p{L}\p{N} _-]/gu, "")
		.replace(/ /g, "-");
}

type HeadingProps = { children?: ReactNode; id?: string };

/**
 * Slugs already issued in this document render, so a repeated heading text
 * suffixes instead of duplicating an id: the first `Types` stays `types`,
 * later ones become `types-2`, `types-3`. `cache()` scopes the map to one
 * render pass; the `h1` reset in `createHeading` covers a pass rendering
 * more than one page, where the next page's headings must start clean or
 * common slugs like `commands` arrive pre-suffixed from the previous page.
 */
const seenSlugs = cache(() => new Map<string, number>());

function dedupeSlug(seen: Map<string, number>, slug: string): string {
	const count = (seen.get(slug) ?? 0) + 1;
	seen.set(slug, count);
	return count === 1 ? slug : `${slug}-${count}`;
}

/**
 * Headings carry the slug as their id, or every `[x](#section)` link in the
 * docs lands nowhere: the built HTML had bare `<h2>` elements while the
 * links pointed at ids. An author-supplied id wins over the slug and is
 * not counted for dedup.
 */
function createHeading(Tag: "h1" | "h2" | "h3") {
	return function Heading({ children, id }: HeadingProps) {
		const seen = seenSlugs();
		if (Tag === "h1") seen.clear();
		if (id !== undefined) return <Tag id={id}>{children}</Tag>;
		const slug = slugify(headingText(children));
		if (slug === "") return <Tag>{children}</Tag>;
		return <Tag id={dedupeSlug(seen, slug)}>{children}</Tag>;
	};
}

/**
 * Required by `@next/mdx`. Elements are styled once in `app/globals.css` rather than
 * per component; the two ui-sdk components are the only additions, because a tab or a
 * collapsible group has no Markdown spelling.
 */
export function useMDXComponents(components: MDXComponents): MDXComponents {
	return {
		...components,
		h1: createHeading("h1"),
		h2: createHeading("h2"),
		h3: createHeading("h3"),
		Accordion,
		AccordionItem,
		Tabs,
		TabPanel,
	};
}
