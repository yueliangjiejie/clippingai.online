"use client";

import { useEffect, useState } from "react";

const key = "clippingai.pendingCloudClip";

export default function CloudClip({ file, duration }: { file: File | null; duration: number }) {
  const [remaining,setRemaining]=useState(0);
  const [online,setOnline]=useState(false);
  const [available, setAvailable] = useState(false);
  const [jobId, setJobId] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [download, setDownload] = useState("");

  useEffect(() => {
    let stopped=false;
    const returned=new URLSearchParams(location.search).get("checkout")==="return";
    let timer:ReturnType<typeof setTimeout>;
    async function refresh(attempt:number) {
      const {available,remaining,latest,online}=await fetch("/api/cloud/available").then(r=>r.json()).catch(()=>({available:false}));
      if (stopped) return;
      if (!available) {
        if (returned) {
          setMessage(attempt<15 ? "Checking your subscription…" : "Activation pending. Check your account before trying checkout again.");
          if (attempt<15) timer=setTimeout(()=>void refresh(attempt+1),2000);
        }
        return;
      }
      if (returned) setMessage("Cloud minutes are active. Choose a video to render.");

      setAvailable(true);
      setRemaining(remaining);
      setOnline(online);
      setJobId(latest || sessionStorage.getItem(key) || "");
    }
    void refresh(0);
    return ()=>{stopped=true;clearTimeout(timer);};
  }, []);

  useEffect(() => {
    if (!jobId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const res = await fetch("/api/cloud/jobs/" + encodeURIComponent(jobId));
        if (stopped) return;
        if (res.status === 404 || res.status === 401) {
          sessionStorage.removeItem(key);
          setJobId("");
          setMessage("This job is unavailable for this account.");
          return;
        }
        const {job} = await res.json();
        if (!job) throw new Error();
        if (stopped) return;
        if (job.status === "done" || job.status === "failed") {
          const state=await fetch("/api/cloud/available").then(r=>r.json());
          if (stopped) return;
          setRemaining(state.remaining ?? 0);
          setOnline(!!state.online);
          setDownload(job.download?.url || "");
          setMessage(job.download ? "Your clip is ready." : "Rendering failed. Check the source and audio track.");
          setJobId("");
          sessionStorage.removeItem(key);
          return;
        }
        setMessage(job.status === "queued" ? "Queued for rendering…" : "Rendering your clip…");
      } catch {
        if (stopped) return;
        setMessage("Checking the connection again…");
      }
      timer = setTimeout(poll, 5000);
    }
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [jobId]);

  async function submit(file: File) {
    if (!window.confirm("Upload this entire video for one automatic English highlight? Confirm you have permission to use its footage, voices and music. This uses cloud minutes.")) return;
    setBusy(true);
    setDownload("");
    setMessage("Uploading…");
    try {
      const res = await fetch("/api/cloud/jobs", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({filename: file.name, sizeBytes: file.size, durationSeconds: duration, language: "en"}),
      });
      const { job, message } = await res.json();
      if (!res.ok) throw new Error(message || "Could not start a cloud job. Check your account.");
      const parts:{partNumber:number;etag:string}[]=[];
      const step=job.upload.part_bytes;
      if (step) {
        for (let offset=0;offset<file.size;offset+=step) {
          const part=await fetch(job.upload.url+"?part="+(parts.length+1),{method:"PUT",body:file.slice(offset,offset+step)});
          if (!part.ok) throw new Error("Video upload failed. No minutes charged.");
          parts.push(await part.json());
          setMessage("Uploaded "+Math.min(100,Math.round(100*(offset+step)/file.size))+"%");
        }
      } else {
        const upload = await fetch(job.upload.url, { method: "PUT", body: file, credentials: "omit" });
        if (!upload.ok) throw new Error("Video upload failed.");
      }
      if (!(await fetch(job.ready_url, {method:"POST",body:JSON.stringify({parts})})).ok) throw new Error("Could not confirm the upload.");
      setJobId(job.id);
      sessionStorage.setItem(key, job.id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!available) return message ? <p role="status">{message}</p> : null;
  return <div className="bench-example">
    <p>{remaining} cloud minutes available · Resets monthly (UTC)</p>
    {!online && <p>Cloud rendering is offline. You can still edit locally.</p>}
    {online && file?.type.startsWith("video/") && duration > 0 && !jobId &&
      <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => void submit(file)}>
        Upload for one cloud highlight · English · {Math.ceil(duration / 60)} min
      </button>}
    <span role="status">{message}</span>
    {download && <a className="btn btn-secondary" href={download}>Download vertical MP4</a>}
  </div>;
}
