import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/figtree";
import "@fontsource-variable/bricolage-grotesque";
// Hindi letters, which Figtree and Bricolage don't have; downloaded only when Hindi text appears.
import "@fontsource-variable/noto-sans-devanagari";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie",
  description: "Order food by chatting with Genie, or from any AI assistant over MCP.",
};

export const viewport: Viewport = { themeColor: "#fedb71" }; // the yellow panel, on phones

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh font-sans text-[15px] leading-relaxed antialiased">{children}</body>
    </html>
  );
}
