import type { Metadata, Viewport } from "next";
// Tailwind first, so the kit's layer is declared after Tailwind's base reset and wins over it
import "./globals.css";
import "@/kit/stageshow.css";

const title = "Home Server — Self-hosted NAS, apps and AI assistant for your old laptop";
const description =
  "A self-hosted dashboard with a Rust core: live stats, a NAS, one-click apps like Minecraft and Jellyfin, a browser terminal and desktop, and an AI assistant that runs your server. Works behind CGNAT.";

export const metadata: Metadata = {
  // Social previews need absolute image URLs; override with SITE_URL when hosting elsewhere
  metadataBase: new URL(process.env.SITE_URL ?? "https://homeserver.harshit.page"),
  alternates: { canonical: "/" },
  title,
  description,
  icons: { icon: "/images/icon.svg" },
  openGraph: { type: "website", title: "Home Server: your old laptop, now an AI-powered home server", description, images: ["/images/overview-dark.jpg"] },
  twitter: { card: "summary_large_image", title, description, images: ["/images/overview-dark.jpg"] },
};

export const viewport: Viewport = { themeColor: "#08080a", colorScheme: "dark" };

const ld = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Home Server",
  applicationCategory: "UtilitiesApplication",
  operatingSystem: "Ubuntu Linux",
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  description,
  author: { "@type": "Person", name: "Harshit", url: "https://harshit.page" },
  codeRepository: "https://github.com/HarshitKumar9030/home-server",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@500&display=swap" rel="stylesheet" />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
