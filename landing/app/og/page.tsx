import type { Metadata } from "next";
import { OgCard } from "./OgCard";

// The social preview card, rendered with the live shader and captured to public/og.png by
// scripts/og.cjs. Not a page for people.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function Og() {
  return <OgCard />;
}
