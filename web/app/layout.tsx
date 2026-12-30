import "./tailwind.css";
import "./globals.css";
import "./living.css";
import "@xterm/xterm/css/xterm.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Home Server",
  description: "AI-native home server dashboard. Powered by Folioo. Made by Harshit.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
