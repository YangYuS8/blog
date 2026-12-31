import type { Favicon } from "@/types/config.ts";

export const defaultFavicons: Favicon[] = [
	{
		src: "/favicon/favicon-16.png",
		type: "image/png",
		sizes: "16x16",
	},
	{
		src: "/favicon/favicon-32.png",
		type: "image/png",
		sizes: "32x32",
	},
	{
		src: "/favicon.svg",
		type: "image/svg+xml",
		sizes: "any",
	},
	{
		src: "/favicon/apple-touch-icon.png",
		rel: "apple-touch-icon",
		sizes: "180x180",
	},
];
