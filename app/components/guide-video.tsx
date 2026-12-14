import { useId, useState } from "react";
import { KIcon } from "~/components/kanati";
import { captionsAddress, type HelpVideo, lengthWords, videoAddress } from "~/config/help-videos";

/**
 * A guide's video (decision 0103). Until the person presses play, only its title and length show, drawn by the site
 * itself: nothing, not even a picture, is fetched from Kanati's video store (rule I24). Play puts the browser's own
 * player in place, playing from the store with its captions (part of the picture) and no adverts, and moves focus
 * to it so it can be worked from the keyboard. In Help beside a page the guide's title is a third-level heading, so
 * the video's is a fourth.
 */
export function GuideVideo({ video, level = 2 }: { video: HelpVideo; level?: 2 | 4 }) {
  const [playing, setPlaying] = useState(false);
  const titleId = useId().replace(/:/g, "");
  const Heading = level === 2 ? "h2" : "h4";
  return (
    <section className="k-dtile k-gvideo mb-3" aria-labelledby={titleId} data-guide-video="">
      <Heading id={titleId} className="k-n1">
        Watch it: {video.title}
      </Heading>
      {playing ? (
        <div className="k-gvideo-frame">
          <video
            src={videoAddress(video)}
            aria-label={`Video: ${video.title}`}
            controls
            autoPlay
            // The person has just pressed Play, so the player takes over from the button and the keyboard works it.
            ref={(el) => el?.focus()}
            playsInline
            preload="auto"
            crossOrigin="anonymous"
          >
            {/* The captions are part of the picture, placed clear of what each step points at; this file offers the same
                words to the player's own captions button and to assistive technology, so it is not shown as well. */}
            <track kind="captions" src={captionsAddress(video)} srcLang="en" label="English" />
          </video>
        </div>
      ) : (
        <button type="button" className="k-gvideo-play" onClick={() => setPlaying(true)}>
          <span className="k-gvideo-icon" aria-hidden="true">
            <KIcon name="video" size={20} />
          </span>
          <span>
            Play the video <span className="k-dim">· {lengthWords(video.seconds)}, with captions</span>
          </span>
        </button>
      )}
      <p className="k-n2 mt-2">
        Plays from Kanati's video library, with no adverts. Nothing is loaded until you press play.
      </p>
    </section>
  );
}
