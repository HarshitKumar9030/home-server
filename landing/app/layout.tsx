import type { Metadata, Viewport } from "next";
// Tailwind first, so the kit's layer is declared after Tailwind's base reset and wins over it
import "./globals.css";
import "@/kit/stageshow.css";

const title = "Home Server — Self-hosted NAS, apps and AI assistant for your old laptop";
const description =
  "A self-hosted dashboard with a Rust core: live stats, a NAS, one-click apps like Minecraft and Jellyfin, a browser terminal and desktop, and an AI assistant that runs your server. Works behind CGNAT.";

const og = { url: "/og.png", width: 1200, height: 630, alt: "Home Server: your old laptop, now a home server" };

export const metadata: Metadata = {
  // Social previews need absolute image URLs; override with SITE_URL when hosting elsewhere
  metadataBase: new URL(process.env.SITE_URL ?? "https://homeserver.harshit.page"),
  title,
  description,
  applicationName: "Home Server",
  keywords: [
    "home server", "self-hosted", "homelab", "old laptop server", "NAS", "Samba", "Docker apps",
    "Minecraft server", "Jellyfin", "Immich", "Cloudflare Tunnel", "Tailscale", "CGNAT", "Rust", "AI assistant", "Ubuntu Server",
  ],
  authors: [{ name: "Harshit", url: "https://harshit.page" }],
  creator: "Harshit",
  publisher: "Folioo",
  category: "technology",
  alternates: { canonical: "/" },
  icons: { icon: "/images/icon.svg", apple: "/images/icon.svg" },
  manifest: "/site.webmanifest",
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 } },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "Home Server",
    locale: "en_US",
    title: "Home Server: your old laptop, now a home server",
    description,
    images: [og],
  },
  twitter: { card: "summary_large_image", title: "Home Server: your old laptop, now a home server", description, images: [og.url] },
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
  url: "https://homeserver.harshit.page/",
  image: "https://homeserver.harshit.page/og.png",
  screenshot: "https://homeserver.harshit.page/images/overview-dark.jpg",
  isAccessibleForFree: true,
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
