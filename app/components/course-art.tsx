import { useId } from "react";
import { useIconFor } from "~/components/brand-context";
import {
  badgeWords,
  type CourseCoverData,
  type CourseIconData,
  type CoverShape,
  coverDataUri,
  ICON_ROUNDING,
  type IconBadge,
  iconDataUri,
  iconStatusText,
  RING_INSET,
  RING_PATH,
  RING_WIDTH,
  ringPercent,
} from "~/config/course-icon";

/**
 * A course's icon and cover as the site draws them (docs/features/learner-design.md, sections 2 and 3). The picture
 * is always an image made by `~/config/course-icon`, never markup in the page; the ring and badges are the site's own.
 */

const BADGE: Record<"done" | "overdue" | "due", string> = {
  done: "bg-[#1F9D55] text-white",
  overdue: "bg-[#D92D20] text-white",
  due: "bg-[#B45309] text-white",
};

export type CourseIconProps = {
  /** The course's own icon, or null for its automatic one. */
  icon: CourseIconData | null | undefined;
  /** Chooses the automatic icon, so a course always gets the same one. */
  courseId: string;
  /** Width and height in pixels, ring included. */
  size: number;
  /**
   * Leaves the width and height to `className` (which must give both), so one icon can change size with the
   * screen; `size` then says roughly how big it is, for the badge and the shadow.
   */
  fluid?: boolean;
  /** 0 to 100: draws the ring, filled clockwise from the top. Leave out for no ring. */
  percent?: number;
  /** Finished, overdue, or due within a few days. A full ring shows the finished badge by itself. */
  badge?: IconBadge;
  className?: string;
};

/**
 * The course icon, with its progress ring and badge. The image has an empty description because the course's name
 * is always shown as text beside it; the ring and badge are described in words for screen readers.
 */
export function CourseIcon({ icon, courseId, size, fluid, percent, badge, className }: CourseIconProps) {
  const gradient = `ring${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const iconOf = useIconFor();
  const ringed = percent !== undefined;
  const p = ringed ? ringPercent(percent) : 0;
  const shownBadge = badge ?? (ringed && p >= 100 ? "done" : undefined);
  const inner = ringed ? Math.round(size * RING_INSET) : size;
  // The picture's place inside the ring, as shares of the whole, so it holds at any size.
  const share = ringed ? RING_INSET * 100 : 100;
  const inset = (100 - share) / 2;
  const words = shownBadge ? badgeWords(shownBadge) : null;
  const status = iconStatusText(percent, badge);
  const badgeSize = Math.max(17, Math.round(size / 4.2));
  const drawn = iconOf(icon, courseId);
  const place = { left: `${inset}%`, top: `${inset}%`, width: `${share}%`, height: `${share}%` };
  return (
    <span
      data-course-icon=""
      className={`relative inline-block flex-none align-middle [--course-icon-shadow:var(--tilesh)] ${className ?? ""}`}
      style={fluid ? undefined : { width: size, height: size }}
    >
      {ringed && (
        <svg
          viewBox="0 0 600 600"
          width={size}
          height={size}
          className="absolute inset-0 h-full w-full"
          aria-hidden="true"
          focusable="false"
          data-ring={p}
        >
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
              {/* The ring takes the accent's two ring shades (app/app.css), so it follows the organisation's colour. */}
              <stop offset="0" style={{ stopColor: "var(--ring1)" }} />
              <stop offset="1" style={{ stopColor: "var(--ring2)" }} />
            </linearGradient>
          </defs>
          <path d={RING_PATH} fill="none" strokeWidth={RING_WIDTH} className="stroke-(--ringt)" />
          {p > 0 && (
            <path
              d={RING_PATH}
              fill="none"
              stroke={`url(#${gradient})`}
              strokeWidth={RING_WIDTH}
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={`${p} 100`}
            />
          )}
        </svg>
      )}
      <img
        src={iconDataUri(drawn)}
        alt=""
        width={inner}
        height={inner}
        draggable={false}
        className="absolute block max-w-none"
        style={{
          ...place,
          filter: `drop-shadow(0 ${Math.max(1, Math.round(size / 40))}px ${Math.max(2, Math.round(size / 22))}px var(--course-icon-shadow))`,
        }}
      />
      {/* A picture the designer uploaded (decision 0078): a PNG checked on upload, over the colours, in the tile's corners. */}
      {drawn.imageKey && (
        <img
          src={`/files/${drawn.imageKey}`}
          alt=""
          width={inner}
          height={inner}
          draggable={false}
          data-icon-picture=""
          className="absolute block max-w-none object-contain"
          style={{ ...place, borderRadius: `${ICON_ROUNDING * 100}%` }}
        />
      )}
      {words && (
        <span
          aria-hidden="true"
          data-badge={words.kind}
          className={`absolute -right-[3px] -top-[3px] flex items-center justify-center rounded-full border-2 border-(--card) font-semibold leading-none tracking-[-0.02em] ${BADGE[words.kind]}`}
          style={{
            minWidth: badgeSize,
            height: badgeSize,
            padding: words.kind === "due" ? "0 4px" : 0,
            fontSize: Math.max(10, Math.round(size / 8)),
          }}
        >
          {words.mark}
        </span>
      )}
      {status && <span className="sr-only">{status}</span>}
    </span>
  );
}

export type CourseCoverProps = {
  /** The course's own cover, or null for one made from its icon. */
  cover: CourseCoverData | null | undefined;
  /** The course's icon (its colours go behind the cover), or null for its automatic one. */
  icon: CourseIconData | null | undefined;
  courseId: string;
  /** "banner" for a wide space, such as the top of the course home; "card" (the default) for a tall one. */
  shape?: CoverShape;
  className?: string;
};

/** The course's cover, filling whatever holds it and cropped to fit. Decorative: the title is shown as text. */
export function CourseCover({ cover, icon, courseId, shape = "card", className }: CourseCoverProps) {
  const iconOf = useIconFor();
  return (
    <img
      src={coverDataUri(cover, iconOf(icon, courseId), shape)}
      alt=""
      draggable={false}
      data-course-cover=""
      className={`block h-full w-full object-cover ${className ?? ""}`}
    />
  );
}
