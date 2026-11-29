"use client";

import { HorizonGradient } from "@/components/rare/horizon-gradient/HorizonGradient";

export function OgCard() {
  return (
    <div id="og" style={{ position: "fixed", inset: 0, width: 1200, height: 630, overflow: "hidden", background: "#050507" }}>
      <HorizonGradient
        direction="top"
        colors={["#050507", "#14081a", "#4a0f36", "#c22e6b", "#ff8db5", "#ffe1ec"]}
        curve={1.1}
        reach={1.2}
        intro={0.01}
        grain={0.08}
        maxDpr={2}
        style={{ position: "absolute", inset: "50% 0 0 0", maskImage: "linear-gradient(to bottom, transparent, #000 30%)", WebkitMaskImage: "linear-gradient(to bottom, transparent, #000 30%)" }}
      />
      <div style={{ position: "absolute", left: 80, top: 72, display: "flex", alignItems: "center", gap: 14, color: "#ededf0", fontSize: 26, fontWeight: 650, letterSpacing: "-0.02em" }}>
        <img src="/images/icon.svg" alt="" width={40} height={40} />
        Home Server
      </div>
      <h1 style={{ position: "absolute", left: 80, top: 160, margin: 0, color: "#ededf0", fontSize: 84, lineHeight: 0.98, letterSpacing: "-0.055em", fontWeight: 680 }}>
        Your old laptop,<br />now a home server.
      </h1>
      <p style={{ position: "absolute", left: 80, top: 356, margin: 0, color: "#b4b4bb", fontSize: 26, letterSpacing: "-0.01em" }}>
        NAS, one-click apps and remote access, run by AI.
      </p>
      <span style={{ position: "absolute", right: 80, top: 82, color: "rgba(237,237,240,.55)", fontSize: 20 }}>homeserver.harshit.page</span>
    </div>
  );
}
