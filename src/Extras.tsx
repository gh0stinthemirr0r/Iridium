import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Mic, Square, X } from "lucide-react";
import { Preview } from "./Preview";
import type { Snapshot } from "./types";
export function Slides({
  text,
  file,
  vault,
  onClose,
}: {
  text: string;
  file: string;
  vault: Snapshot;
  onClose: () => void;
}) {
  const content = text.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "");
  const slides = content.split(/\n---\s*\n/);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault();
        setIndex((i) => Math.min(slides.length - 1, i + 1));
      }
      if (e.key === "ArrowLeft") setIndex((i) => Math.max(0, i - 1));
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [slides.length]);
  return (
    <div className="slides-overlay">
      <button
        className="slides-close"
        title="Close presentation"
        onClick={onClose}
      >
        <X size={23} />
      </button>
      <div className="slide-sheet">
        <Preview
          text={slides[index]}
          file={file}
          entries={vault.entries}
          notes={vault.notes}
          onLink={() => {}}
        />
      </div>
      <div className="slides-controls">
        <button
          title="Previous slide"
          disabled={index === 0}
          onClick={() => setIndex((i) => i - 1)}
        >
          <ChevronLeft size={23} />
        </button>
        <span>
          {index + 1} / {slides.length}
        </span>
        <button
          title="Next slide"
          disabled={index === slides.length - 1}
          onClick={() => setIndex((i) => i + 1)}
        >
          <ChevronRight size={23} />
        </button>
      </div>
    </div>
  );
}
export function AudioRecorder({
  onSave,
  onClose,
}: {
  onSave: (bytes: number[]) => Promise<void>;
  onClose: () => void;
}) {
  const [recording, setRecording] = useState(false),
    [elapsed, setElapsed] = useState(0),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null),
    chunks = useRef<Blob[]>([]),
    stream = useRef<MediaStream | null>(null);
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => setElapsed((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, [recording]);
  useEffect(
    () => () => {
      if (recorder.current?.state === "recording") {
        recorder.current.onstop = null;
        recorder.current.stop();
      }
      stream.current?.getTracks().forEach((t) => t.stop());
    },
    [],
  );
  const start = async () => {
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      const r = new MediaRecorder(stream.current);
      recorder.current = r;
      chunks.current = [];
      r.ondataavailable = (e) => {
        if (e.data.size) chunks.current.push(e.data);
      };
      r.onstop = async () => {
        setRecording(false);
        stream.current?.getTracks().forEach((t) => t.stop());
        setBusy(true);
        try {
          const blob = new Blob(chunks.current, { type: r.mimeType });
          if (blob.size > 30 * 1024 * 1024)
            throw new Error("Recording exceeds the 30 MB limit.");
          await onSave([...new Uint8Array(await blob.arrayBuffer())]);
          onClose();
        } catch (e) {
          setError(String(e));
        } finally {
          setBusy(false);
        }
      };
      r.start(1000);
      setElapsed(0);
      setRecording(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="modal-backdrop">
      <div className="dialog recorder">
        <div className="dialog-header">
          <h2>Capture a voice note</h2>
          <button title="Cancel recording" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <p>The recording will be saved as a local WebM attachment.</p>
        <div className={"recording-orb " + (recording ? "recording" : "")}>
          <Mic size={36} />
        </div>
        <strong className="recording-time">
          {Math.floor(elapsed / 60)
            .toString()
            .padStart(2, "0")}
          :{(elapsed % 60).toString().padStart(2, "0")}
        </strong>
        {error && <p className="danger">{error}</p>}
        <div className="dialog-actions">
          <button onClick={onClose}>Cancel</button>
          <button
            className="primary"
            disabled={busy}
            onClick={() => (recording ? recorder.current?.stop() : start())}
          >
            {recording ? <Square size={15} /> : <Mic size={15} />}{" "}
            {busy ? "Saving…" : recording ? "Stop and save" : "Start recording"}
          </button>
        </div>
      </div>
    </div>
  );
}
