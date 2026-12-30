"use client";
import { useEffect, useState } from "react";
import { HardDrive, Share2 } from "lucide-react";
import { fmtBytes } from "./api";
import FileExplorer from "./FileExplorer";
import { Volume } from "./Overview";
import { Bone, CopyChip, Tooltip } from "./ui/kit";
import { realDisks, useLoad, useServer } from "./server";

type Nas = {
  root: string; samba: boolean; lan_ip: string | null; hostname: string | null;
  shares: { name: string; path: string }[];
  devices: { name: string; size: number; type: string; model: string | null; rota: boolean; tran: string | null; children?: { name: string; size: number; mountpoint: string | null }[] }[];
  health: { disk: string; healthy: boolean | null }[];
};

export default function Storage() {
  const { stats } = useServer();
  const { data: nas, error } = useLoad<Nas>("/api/nas");
  const [folder, setFolder] = useState<"pink" | "black" | "white">("white");
  useEffect(() => {
    const read = () => { const d = document.documentElement.dataset; setFolder(d.accent === "pink" ? "pink" : d.theme === "dark" ? "black" : "white"); };
    read();
    const m = new MutationObserver(read);
    m.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-accent"] });
    return () => m.disconnect();
  }, []);
  const volumes = realDisks(stats);
  const drives = nas?.devices?.filter((d) => d.type === "disk") ?? [];
  const host = nas?.lan_ip ?? nas?.hostname ?? "server";

  return (
    <>
      {volumes.length > 0 && <div className="volumes capacity">{volumes.map((d) => <Volume key={d.mount} d={d} />)}</div>}
      <FileExplorer folderColor={folder} />
      <div className="shares">
        <section className="block" aria-labelledby="shares">
          <h2 id="shares">On your network</h2>
          <ul className="rows">
            {nas?.shares.map((share) => (
              <li key={share.name} className="row share">
                <span className="row-icon"><Share2 size={16} /></span>
                <div className="row-text"><b>{share.name}</b><span>{nas.samba ? share.path : "Sharing is off"}</span></div>
                <div className="row-end">
                  <Tooltip label={`Finder: Go, Connect to Server. smb://${host}/${share.name}`}><span><CopyChip value={`smb://${host}/${share.name}`} label="Mac" /></span></Tooltip>
                  <Tooltip label={`File Explorer address bar. \\\\${host}\\${share.name}`}><span><CopyChip value={`\\\\${host}\\${share.name}`} label="Windows" /></span></Tooltip>
                </div>
              </li>
            ))}
            {nas && !nas.shares.length && <li className="row"><div className="row-text"><b>Nothing is shared yet</b><span className="wrap">Run this on the server to share {nas.root} with every device at home.</span></div><div className="row-end"><CopyChip value="./deploy/nas.sh" /></div></li>}
            {!nas && (error ? <li className="row faint">Couldn’t read the shares.</li> : <li className="row"><Bone w={36} h={36} r={10} /><Bone w="40%" /></li>)}
          </ul>
        </section>
        <section className="block" aria-labelledby="drives">
          <h2 id="drives">Drives</h2>
          <ul className="rows">
            {drives.map((d) => {
              const healthy = nas?.health.find((h) => h.disk === d.name)?.healthy;
              const at = d.children?.filter((c) => c.mountpoint).map((c) => c.mountpoint).join(", ");
              return (
                <li key={d.name} className="row">
                  <span className="row-icon"><HardDrive size={16} /></span>
                  <div className="row-text"><b>{d.model?.trim() || d.name}</b><span>{fmtBytes(d.size)} {d.rota ? "hard drive" : "SSD"}{at ? `, at ${at}` : ""}</span></div>
                  <Tooltip label="From the drive’s own self-test (S.M.A.R.T.)"><span className="state"><span className="dot" data-tone={healthy === true ? "ok" : healthy === false ? "bad" : undefined} />{healthy === true ? "Healthy" : healthy === false ? "Failing" : "Not reported"}</span></Tooltip>
                </li>
              );
            })}
            {nas && !drives.length && <li className="row faint">No drives reported on this machine.</li>}
            {!nas && (error ? <li className="row faint">Couldn’t read the drives.</li> : <li className="row"><Bone w={36} h={36} r={10} /><Bone w="50%" /></li>)}
          </ul>
        </section>
      </div>
    </>
  );
}
