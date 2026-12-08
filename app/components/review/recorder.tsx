import { useEffect, useRef, useState } from "react";
import { ATTACH, clock } from "~/config/review-model";
import { RvIcon } from "./icons";

/**
 * A spoken comment, recorded in the browser (decision 0057). The sound stays in the browser until the comment is
 * added; it is never sent anywhere else to be turned into words. The comment's words are always written too, so
 * that someone who cannot hear the recording can read it, and anyone who cannot record types the comment instead.
 * Where the browser cannot record, the button is not shown.
 */

/** A recording: its sound, its address in the browser and its length in whole seconds, as players show it. */
export type Recording = { blob: Blob; url: string; seconds: number; type: string; extension: string };

/**
 * Reads how long a recording is, from the sound itself. A recording made in the browser often does not say until it
 * has been played through, so a player would show "0:00"; asking for a moment far past its end makes the browser
 * work the length out, and the player then goes back to the start. Calls `done` once with the length in seconds
 * (or `fallback` if it cannot be read). Returns how to stop listening.
 */
export function measureLength(el: HTMLAudioElement, done: (seconds: number) => void, fallback = 0) {
  let told = false;
  const tell = (s: number) => {
    if (told) return;
    told = true;
    done(s);
  };
  const changed = () => {
    if (!Number.isFinite(el.duration)) return;
    el.removeEventListener("durationchange", changed);
    el.currentTime = 0;
    tell(el.duration);
  };
  const loaded = () => {
    if (Number.isFinite(el.duration)) return tell(el.duration);
    el.addEventListener("durationchange", changed);
    el.currentTime = 1e7;
  };
  const failed = () => tell(fallback);
  el.addEventListener("loadedmetadata", loaded);
  el.addEventListener("error", failed);
  if (el.readyState >= 1) loaded();
  return () => {
    el.removeEventListener("loadedmetadata", loaded);
    el.removeEventListener("durationchange", changed);
    el.removeEventListener("error", failed);
  };
}

/** The kinds of sound browsers record, in the order tried, with the ending the site stores each under. */
const KINDS = [
  { type: "audio/webm;codecs=opus", extension: "webm" },
  { type: "audio/webm", extension: "webm" },
  { type: "audio/ogg;codecs=opus", extension: "ogg" },
  { type: "audio/mp4", extension: "m4a" },
] as const;

const canRecord = () =>
  typeof window !== "undefined" &&
  typeof window.MediaRecorder !== "undefined" &&
  Boolean(navigator.mediaDevices?.getUserMedia);

export function Recorder({
  recording,
  onChange,
}: {
  recording: Recording | null;
  onChange: (r: Recording | null) => void;
}) {
  const [able, setAble] = useState(false);
  const [live, setLive] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [said, setSaid] = useState("");
  const [problem, setProblem] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  // The box's own player works its length out too, so it shows the length the words beside it give.
  const played = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = played.current;
    return recording && el ? measureLength(el, () => {}) : undefined;
  }, [recording]);
  // Known only in the browser, so the first drawing matches the server's.
  useEffect(() => setAble(canRecord()), []);
  // A recording's address is let go of when it is replaced or the box closes.
  useEffect(() => () => (recording ? URL.revokeObjectURL(recording.url) : undefined), [recording]);
  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
      for (const t of recorder.current?.stream.getTracks() ?? []) t.stop();
    },
    [],
  );
  if (!able) return null;

  const start = async () => {
    setProblem("");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setProblem("The browser was not allowed to use a microphone. You can type your comment instead.");
      return;
    }
    const kind = KINDS.find((k) => MediaRecorder.isTypeSupported(k.type)) ?? KINDS[1];
    const rec = new MediaRecorder(
      stream,
      MediaRecorder.isTypeSupported(kind.type) ? { mimeType: kind.type } : {},
    );
    const parts: Blob[] = [];
    const began = Date.now();
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) parts.push(e.data);
    };
    rec.onstop = () => {
      for (const t of stream.getTracks()) t.stop();
      if (timer.current) clearInterval(timer.current);
      setLive(false);
      const type = (rec.mimeType || kind.type).split(";")[0] ?? "audio/webm";
      const blob = new Blob(parts, { type });
      const took = Math.floor((Date.now() - began) / 1000);
      if (blob.size === 0) {
        setProblem("Nothing was recorded. Try again, or type your comment.");
        return;
      }
      if (blob.size > ATTACH.recordingBytes) {
        setProblem("That recording is too long. Record a shorter one, or type your comment.");
        return;
      }
      const extension = KINDS.find((k) => k.type.startsWith(type))?.extension ?? "webm";
      const url = URL.createObjectURL(blob);
      // Its length is read from the sound itself, as the players show it, not from the time the button was held.
      const probe = new Audio();
      probe.preload = "metadata";
      measureLength(
        probe,
        (length) => {
          const seconds = Math.floor(length);
          onChange({ blob, url, seconds, type, extension });
          setSaid(`Recorded, ${clock(seconds)}. Write what you said in the comment too.`);
        },
        took,
      );
      probe.src = url;
    };
    recorder.current = rec;
    rec.start(1000);
    setSeconds(0);
    setLive(true);
    setSaid("Recording. Press Stop when you have finished.");
    timer.current = setInterval(() => {
      const s = Math.round((Date.now() - began) / 1000);
      setSeconds(s);
      if (s >= ATTACH.recordingSeconds) rec.stop();
    }, 500);
  };
  const stop = () => {
    recorder.current?.stop();
    button.current?.focus();
  };

  return (
    <div className="rv-rec" data-recorder="">
      <p className="sr-only" role="status">
        {said}
      </p>
      {recording ? (
        <div className="rv-voice">
          <span className="rv-vt">
            <RvIcon name="mic" size={16} />
            Your spoken comment, {clock(recording.seconds)}
          </span>
          {/* biome-ignore lint/a11y/useMediaCaption: what was said is written in the comment beside it. */}
          <audio ref={played} controls src={recording.url} aria-label="Your spoken comment" />
          <p className="rv-vs">
            Write what you said in the comment too, so that people who cannot hear it can read it.
          </p>
          <div className="rv-crow">
            <button
              type="button"
              className="cv-tbtn"
              onClick={() => {
                // What was said about the recording goes with it.
                setSaid("Recording removed.");
                setProblem("");
                onChange(null);
              }}
            >
              Remove the recording
            </button>
          </div>
        </div>
      ) : live ? (
        <button ref={button} type="button" className="cv-tbtn rv-live" onClick={stop}>
          <RvIcon name="stop" size={16} />
          Stop recording <span className="tabular-nums">{clock(seconds)}</span>
        </button>
      ) : (
        <button ref={button} type="button" className="cv-tbtn" onClick={start}>
          <RvIcon name="mic" size={16} />
          Record a spoken comment
        </button>
      )}
      {problem && (
        <p role="alert" className="rv-err">
          {problem}
        </p>
      )}
    </div>
  );
}
