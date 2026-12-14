import { z } from "zod";
import LIST from "~/guides/videos.json";

/**
 * Kanati's how-to videos beside the guides (decision 0103). Each is played from Kanati's own video store, one store
 * every site plays from, in the site's own player with no adverts, and only once the person presses play (rule I24).
 */
export const VIDEO_ORIGIN = "https://videos.kanati.ai";

export const PLAYLISTS = [
  "Administrators",
  "Course designers",
  "Learners",
  "Group managers",
  "Reviewers",
  "Reporters",
] as const;

const videoSchema = z.object({
  /** The video's file in Kanati's video store, without its ending: the guide's id and the version, "ADM-PEO-HT-08-v3". */
  file: z
    .string()
    .regex(
      /^[A-Z]{3}-[A-Z]{3}-HT-\d{2}-v\d+$/,
      "A video's file is its guide's id and version, such as ADM-PEO-HT-08-v3.",
    ),
  title: z.string().min(1).max(120),
  seconds: z.number().int().positive().max(3600),
  playlist: z.enum(PLAYLISTS),
});
export type HelpVideo = z.infer<typeof videoSchema>;

export const videoListSchema = z.object({
  about: z.string(),
  videos: z.record(z.string(), videoSchema),
});
export type VideoList = z.infer<typeof videoListSchema>;

/** The release's own list of videos. */
export const RELEASE_VIDEOS: VideoList = videoListSchema.parse(LIST);

/**
 * Rule L16: a guide shows only the video the release's own list gives it; a guide not in the list shows none.
 * Rule K23: with the organisation's videos switched off, no guide shows one.
 */
export function videoFor(
  guideId: string,
  videosOn: boolean,
  list: VideoList = RELEASE_VIDEOS,
): HelpVideo | null {
  if (!videosOn) return null;
  return Object.hasOwn(list.videos, guideId) ? (list.videos[guideId] ?? null) : null;
}

/**
 * Rule L17: the Guides page's Videos tab. Given the guides the person may see, in their order, the video of each
 * that has one; null while the organisation's videos are off, so the tab is not shown at all.
 */
export function videosFor<G extends { id: string }>(
  guides: readonly G[],
  videosOn: boolean,
  list: VideoList = RELEASE_VIDEOS,
): { guide: G; video: HelpVideo }[] | null {
  if (!videosOn) return null;
  return guides.flatMap((guide) => {
    const video = videoFor(guide.id, true, list);
    return video ? [{ guide, video }] : [];
  });
}

/** The video's length in words, as the guide shows it: "1 min 35 s". */
export function lengthWords(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return `${s} s`;
  return s === 0 ? `${m} min` : `${m} min ${s} s`;
}

/** Where the video is played from once the person presses play. */
export function videoAddress(video: Pick<HelpVideo, "file">): string {
  return `${VIDEO_ORIGIN}/${video.file}.mp4`;
}

/** The video's captions, shown from the start. */
export function captionsAddress(video: Pick<HelpVideo, "file">): string {
  return `${VIDEO_ORIGIN}/${video.file}.vtt`;
}
