import {useEffect,useState} from "react";
import type {KeptSession} from "./StudioBench";

const key="clippingai-projects-v1";
type Project={name:string; draft:KeptSession};

export function ClipProjects({draft,open,busy}:{draft:KeptSession|null;open:(s:KeptSession)=>void;busy:boolean}) {
  const [projects,setProjects]=useState<Project[]>([]);
  const [name,setName]=useState("");
  const [note,setNote]=useState("");
  const read=():Project[]=>JSON.parse(localStorage.getItem(key) || "[]");
  useEffect(()=>{
    try {setProjects(read());} catch {setNote("Project storage unavailable.");}
  },[]);
  function change(action:"save"|"rename"|"delete", previous?:Project) {
    const title=name.trim();
    try {
      const current=read();
      if (JSON.stringify(current)!==JSON.stringify(projects)) {
        setProjects(current);
        setNote("Projects changed in another tab. Review the list and try again.");
        return;
      }
      if (action==="delete" && !confirm("Delete saved project “"+previous?.name+"” from this device?")) return;
      if (action!=="delete" && projects.some(p=>p.name===title)) {
        if (action==="rename") return setNote("Choose a different name.");
        if (!confirm("Replace project “"+title+"” with the current edit?")) return;
      }
      const next=projects.filter(p=>p!==previous && (action==="delete" || p.name!==title));
      if (action!=="delete") next.unshift({name:title,draft:previous?.draft ?? draft!});
      localStorage.setItem(key,JSON.stringify(next));
      setProjects(next);
      setName("");
      setNote(action==="delete"?"Deleted.":"Saved on this device.");
    } catch {
      setNote("Could not save changes. Check browser storage or free up space.");
    }
  }
  return <details className="step-block">
    <summary>Local projects ({projects.length})</summary>
    <p className="field-hint">Save transcripts, cuts, framing and captions in this browser. Anyone using this profile can open them. Keep the original video to reconnect. Save under a new name for a copy.</p>
    <div className="clip-controls">
      <input aria-label="Project name" placeholder="Project name" maxLength={60} value={name} onChange={e=>setName(e.target.value)}/>
      <button className="btn btn-secondary" disabled={busy||!draft||!name.trim()} onClick={()=>change("save")}>Save project</button>
    </div>
    <div role="status">{note}</div>
    {projects.map(p=><div className="clip-controls" key={p.name}>
      <strong style={{overflowWrap:"anywhere"}}>{p.name} · {p.draft.fileName}</strong>
      <button className="btn btn-secondary" disabled={busy} onClick={()=>{
        if (draft && !confirm("Open this project and discard unsaved edits?")) return;
        open(p.draft);
        setName(p.name);
        setNote("Reconnect "+p.draft.fileName+" below to export.");
      }}>Open</button>
      <button className="btn btn-secondary" disabled={!name.trim()||busy} onClick={()=>change("rename",p)}>Rename</button>
      <button className="btn btn-secondary" disabled={busy} onClick={()=>change("delete",p)}>Delete</button>
    </div>)}
  </details>;
}
