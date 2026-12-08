import type { ReactNode } from "react";
import type { Item } from "~/config/course-model";
import { type CheckQuestions, CheckView } from "../check-view";
import { CourseText } from "../course-text";
import { ExamLive } from "../exam-live";
import { type ExamPools, ExamView, type PreviewExams } from "../exam-view";
import { type PreviewAttempts, type ScormContext, ScormView } from "../scorm-player";
import { fileUrl, MediaFrame, PageItemView, VideoFrame } from "./blocks";
import {
  AudioView,
  EvidenceView,
  ExampleView,
  type FormAnswers,
  FormView,
  LiveView,
  ScenarioView,
  SlidesView,
} from "./more-items";
import type { RevisitLink } from "./result";

/**
 * One page of a course, of any kind, as the learner sees it inside the course view (docs/features/course-view.md,
 * section 4). The review screens show items through this too.
 */

/** For an enrolled learner: their progress, and how to record what they do. */
export interface LearnerHooks {
  courseId: string;
  exams: Record<string, { attempts: number; lastPassed: boolean | null; freeRetake?: boolean }>;
  /**
   * Records an item as done. "seen" is the learner reaching the end of a page or of a video, which leaves them
   * where they are; "marked" is pressing Mark as done.
   */
  onDone: (itemId: string, how?: "seen" | "marked") => void;
  onChanged: () => void;
  /** Sends the learner's answers to a feedback form, which also records it as done (decision 0074). */
  onForm?: (itemId: string, answers: FormAnswers) => void;
  /** Sends the choices that finished a scenario well; the server follows them before recording it done (decision 0077). */
  onScenario?: (itemId: string, path: string[]) => void;
  /** The visitor demo (decision 0030): exams are taken and marked in the browser, as in a preview. */
  inBrowser?: boolean;
}

const workOf = (l: LearnerHooks) => ({
  courseId: l.courseId,
  inBrowser: l.inBrowser,
  onChanged: l.onChanged,
});

function Missing({ text }: { text: string }) {
  return <p className="cv-missing">{text}</p>;
}

/** A video: never starts by itself, captions on where there are any, the transcript under it. */
function VideoView({ item, onEnded }: { item: Extract<Item, { kind: "video" }>; onEnded?: () => void }) {
  if (!item.fileKey) return <Missing text="No video uploaded yet." />;
  return (
    <VideoFrame
      fileKey={item.fileKey}
      captionsKey={item.captionsKey}
      describedKey={item.describedKey}
      transcript={item.transcript}
      kind={item.minutes ? `Video · ${item.minutes} min` : "Video"}
      caption={item.captionsKey ? "Captions are on. Use the video's own controls to turn them off." : ""}
      onEnded={onEnded}
    />
  );
}

/** A document: shown on its plate, with the ways to open it by itself and to download it. */
function DocumentView({ item }: { item: Extract<Item, { kind: "document" }> }) {
  if (!item.fileKey) return <Missing text="No document uploaded yet." />;
  const name = item.fileName || "the document";
  return (
    <>
      {item.description && <CourseText text={item.description} className="cv-text" />}
      <MediaFrame
        kind="Document"
        caption={item.fileName}
        width="wide"
        plate="doc"
        data-document=""
        actions={
          <>
            <a
              href={fileUrl(item.fileKey)}
              target="_blank"
              rel="noreferrer"
              className="cv-tbtn"
              aria-label={`Open ${name} (opens in a new tab)`}
            >
              Open
            </a>
            <a
              href={`${fileUrl(item.fileKey)}?download=1`}
              className="cv-tbtn"
              aria-label={`Download ${name}`}
            >
              Download
            </a>
          </>
        }
      >
        <iframe title={item.title} src={fileUrl(item.fileKey)} />
      </MediaFrame>
    </>
  );
}

export function ItemView({
  item,
  scorm = null,
  memory,
  checks = {},
  exams = {},
  examMemory,
  learner,
  revisit,
  certificate,
  done = false,
  locked = false,
}: {
  item: Item;
  /** Not open to the learner yet: a live session still says when it is and whether it has places. */
  locked?: boolean;
  /** Whether the learner has done this item already (a session attended, a form sent). */
  done?: boolean;
  scorm?: ScormContext | null;
  memory?: PreviewAttempts;
  checks?: CheckQuestions;
  exams?: ExamPools;
  examMemory?: PreviewExams;
  learner?: LearnerHooks;
  /** For the exam's result: the pages that teach a topic, and the way to the certificate. */
  revisit?: (topic: string) => RevisitLink[];
  certificate?: ReactNode;
}) {
  switch (item.kind) {
    case "page":
      return <PageItemView item={item} />;
    case "video":
      return <VideoView item={item} onEnded={() => learner?.onDone(item.id, "seen")} />;
    case "document":
      return <DocumentView item={item} />;
    case "exam":
      return learner && !learner.inBrowser ? (
        <ExamLive
          key={item.id}
          item={item}
          courseId={learner.courseId}
          summary={learner.exams[item.id] ?? { attempts: 0, lastPassed: null }}
          onFinished={learner.onChanged}
          revisit={revisit}
          certificate={certificate}
        />
      ) : (
        <ExamView
          key={item.id}
          item={item}
          pools={exams[item.id]}
          memory={examMemory ?? new Map()}
          revisit={revisit}
          certificate={certificate}
        />
      );
    case "check":
      // The review screens' check, from the full questions; a learner's check is the course view's own.
      return <CheckView key={item.id} item={item} pool={checks[item.id]} />;
    case "scorm":
      return (
        <ScormView
          key={`${item.id}-${item.packageId}`}
          item={item}
          context={scorm}
          memory={memory ?? new Map()}
        />
      );
    case "scenario":
      return (
        <ScenarioView
          key={item.id}
          item={item}
          onFinish={learner?.onScenario ? (path) => learner.onScenario?.(item.id, path) : undefined}
        />
      );
    case "example":
      return <ExampleView key={item.id} item={item} onEnd={() => learner?.onDone(item.id, "seen")} />;
    case "slides":
      return <SlidesView item={item} />;
    case "audio":
      return <AudioView item={item} onEnded={() => learner?.onDone(item.id, "seen")} />;
    // Evidence and live sessions keep the learner's own work at their own addresses (decision 0077).
    case "evidence":
      return <EvidenceView key={item.id} item={item} work={learner ? workOf(learner) : undefined} />;
    case "live":
      return (
        <LiveView
          key={item.id}
          item={item}
          done={done}
          locked={locked}
          work={learner ? workOf(learner) : undefined}
        />
      );
    case "form":
      return (
        <FormView
          key={item.id}
          item={item}
          done={done}
          onSend={learner?.onForm ? (a) => learner.onForm?.(item.id, a) : undefined}
        />
      );
  }
}
