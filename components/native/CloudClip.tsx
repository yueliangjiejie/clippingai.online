"use client";

import { useEffect, useState } from "react";

const key = "clippingai.pendingCloudClip";

export default function CloudClip({ file, duration }: { file: File | null; duration: number }) {
  const [available, setAvailable] = useState(false);
  const [jobId, setJobId] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [download, setDownload] = useState("");

  useEffect(() => {
    fetch("/api/cloud/available").then(r => r.json()).then(({available}) => {
      if (!available) return;
      setAvailable(true);
      setJobId(sessionStorage.getItem(key) || "");
    }).catch(() => setAvailable(false));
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
      const upload = await fetch(job.upload.url, { method: "PUT", body: file, credentials: "omit" });
      if (!upload.ok) throw new Error("Video upload failed.");
      if (!(await fetch(job.ready_url, {method: "POST"})).ok) throw new Error("Could not confirm the upload.");
      setJobId(job.id);
      sessionStorage.setItem(key, job.id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!available) return null;
  return <div className="bench-example">
    {file?.type.startsWith("video/") && duration > 0 && !jobId &&
      <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => void submit(file)}>
        Upload for one cloud highlight · English · {Math.ceil(duration / 60)} min
      </button>}
    <span role="status">{message}</span>
    {download && <a className="btn btn-secondary" href={download}>Download vertical MP4</a>}
  </div>;
}
