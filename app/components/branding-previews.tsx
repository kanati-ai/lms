import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { brandFrame } from "~/config/accent";
import { isStandardColour } from "~/config/model";

/**
 * The live previews on Site and branding (docs/features/branding.md, slice 5): each shows the setting beside it as
 * people will see it, worked out by the same code the site uses. They are pictures only, hidden from screen readers;
 * each section says in words what it changes.
 */

export type Theme = "light" | "dark";

/** The page's own theme, kept up to date when it changes. */
export function useTheme(): Theme {
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => {
    const html = document.documentElement;
    const read = () => setTheme(html.dataset.theme === "dark" ? "dark" : "light");
    read();
    const watch = new MutationObserver(read);
    watch.observe(html, { attributes: true, attributeFilter: ["data-theme"] });
    return () => watch.disconnect();
  }, []);
  return theme;
}

/**
 * The colours the site would use with this main colour, as the final tokens a preview sets on itself (the page's
 * own tokens are worked out from the saved colour, so a preview cannot rely on them).
 */
export function previewVars(primary: string, onPrimary: string, theme: Theme): CSSProperties {
  const light = theme === "light";
  if (isStandardColour(primary))
    return {
      "--accf": light ? "#0a66e8" : "#1f6feb",
      "--accon": "#ffffff",
      "--acc": light ? "#0a66e8" : "#4c97ff",
      "--acct": light ? "#0a5bd0" : "#8dbeff",
      "--k-bpv-tint": light ? "5%" : "7%",
    } as CSSProperties;
  // The frame is neutral on every site (decision 50) apart from the menu's faint tint: only the accent changes.
  const t = brandFrame(primary, onPrimary).tokens;
  return {
    "--accf": light ? primary : t["--k-accf-d"],
    "--accon": onPrimary,
    "--acc": light ? t["--k-acc-l"] : t["--k-acc-d"],
    "--acct": light ? t["--k-acct-l"] : t["--k-acct-d"],
    // The menu is faintly tinted with the accent, as on the site (DH11).
    "--k-bpv-tint": light ? "5%" : "7%",
  } as CSSProperties;
}

/** The site's logo, or the Kanati mark, for the previews. */
export function Mark({ logo, size }: { logo: string | null; size: number }) {
  return logo ? (
    <img
      src={logo}
      alt=""
      className="block flex-none object-contain"
      style={{ height: size, maxWidth: size * 3 }}
    />
  ) : (
    <>
      <img
        src="/brand/kanati-mark-ink.svg"
        alt=""
        className="block flex-none dark:hidden"
        style={{ height: size }}
      />
      <img
        src="/brand/kanati-mark-paper.svg"
        alt=""
        className="hidden flex-none dark:block"
        style={{ height: size }}
      />
    </>
  );
}

/** A fixed-size drawing scaled to the width it is given, keeping its shape. */
export function Fit({
  width,
  height,
  children,
  label,
}: {
  width: number;
  height: number;
  children: ReactNode;
  label?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.4);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const size = () => setScale(el.clientWidth / width);
    size();
    const watch = new ResizeObserver(size);
    watch.observe(el);
    return () => watch.disconnect();
  }, [width]);
  return (
    <div ref={box} className="k-bfit" style={{ aspectRatio: `${width} / ${height}` }} data-preview={label}>
      <div style={{ width, height, transform: `scale(${scale})` }}>{children}</div>
    </div>
  );
}

/** The menu's head and the browser tab, with the name, logo and tab icon. */
export function IdentityPreview({
  name,
  logo,
  icon,
}: {
  name: string;
  logo: string | null;
  icon: string | null;
}) {
  return (
    <div className="k-bpv" aria-hidden="true">
      <div className="k-bpv-head">
        <Mark logo={logo} size={22} />
        <span>{name || "Your academy"}</span>
      </div>
      <div className="k-bpv-tab">
        {icon ? (
          <img src={icon} alt="" width={14} height={14} />
        ) : (
          <img src="/favicon.svg?v=2" alt="" width={14} height={14} />
        )}
        <span>Home · {name || "Your academy"}</span>
      </div>
    </div>
  );
}

/** The frame in miniature: the faintly tinted menu with the place you are, the top bar and two tiles, with the colour being chosen as the accent. */
export function FramePreview({
  vars,
  name,
  logo,
}: {
  vars: CSSProperties;
  name: string;
  logo: string | null;
}) {
  return (
    <div className="k-bpv-frame" style={vars} aria-hidden="true" data-frame-preview="">
      <div className="k-bpv-side">
        <div className="k-bpv-brand">
          <Mark logo={logo} size={18} />
          <span>{name || "Your academy"}</span>
        </div>
        {["Home", "Learning", "Record", "Catalogue"].map((item, i) => (
          <div key={item} className={`k-bpv-it ${i === 0 ? "on" : ""}`}>
            <i />
            {item}
          </div>
        ))}
      </div>
      <div className="k-bpv-bar">Home</div>
      <div className="k-bpv-body">
        <div className="k-bpv-card">
          Fire Safety<span className="k-bpv-lnk">See all</span>
        </div>
        <div className="k-bpv-card">
          <span className="k-bpv-btn">Continue</span>
          <span className="k-bpv-lnk">Course home</span>
        </div>
      </div>
    </div>
  );
}

/** The sign-in page on a computer and on a phone, with the picture at its focal point. */
export function SignInPreview({
  vars,
  picture,
  x,
  y,
  name,
  logo,
  heading,
}: {
  vars: CSSProperties;
  picture: string | null;
  x: number;
  y: number;
  name: string;
  logo: string | null;
  heading: string;
}) {
  const pic: CSSProperties = picture
    ? { backgroundImage: `url("${picture}")`, backgroundPosition: `${x}% ${y}%` }
    : {};
  return (
    <div className="k-bpv-pair" style={vars} aria-hidden="true" data-signin-preview="">
      <div className="k-bpv-si">
        <div className="k-bpv-pic" style={pic} />
        <div className={`k-bpv-sc ${picture ? "" : "mid"}`}>
          <div className="k-bpv-sb">
            <Mark logo={logo} size={11} />
            <span>{name || "Your academy"}</span>
          </div>
          <b>{heading}</b>
          <span className="k-bpv-l" />
          <span className="k-bpv-l s" />
          <span className="k-bpv-btn wide" />
        </div>
      </div>
      <div className="k-bpv-si ph">
        <div className={`k-bpv-pic ${picture ? "band" : ""}`} style={pic} />
        <div className="k-bpv-sc">
          <b>{heading}</b>
          <span className="k-bpv-l" />
          <span className="k-bpv-btn wide" />
        </div>
      </div>
    </div>
  );
}

/** A certificate in miniature, drawn as the PDF is (app/server/certificates.server.ts). */
export function CertificatePreview({
  name,
  logo,
  band,
  words,
  signer,
  role,
  signature,
}: {
  name: string;
  logo: string | null;
  band: string;
  words: string;
  signer: string;
  role: string;
  signature: string | null;
}) {
  return (
    <Fit width={842} height={595} label="certificate">
      <div className="k-bcert" style={{ "--cec": band, "--cew": words } as CSSProperties} aria-hidden="true">
        <div className="k-bcert-band" />
        <div className="k-bcert-top">
          {logo ? <img src={logo} alt="" /> : null}
          <b>{name || "Your academy"}</b>
          <span className="k-bcert-no">No. ABCD-2345-6789</span>
        </div>
        <div className="k-bcert-k">Certificate of completion</div>
        <div className="k-bcert-this">This certifies that</div>
        <div className="k-bcert-name">Ben Carter</div>
        <div className="k-bcert-this">has completed</div>
        <div className="k-bcert-course">Fire Safety</div>
        <dl className="k-bcert-dl">
          <div>
            <dt>Date</dt>
            <dd>11 November 2026</dd>
          </div>
          <div>
            <dt>CPD</dt>
            <dd>1.5 hours</dd>
          </div>
          <div>
            <dt>Valid until</dt>
            <dd>11 November 2029</dd>
          </div>
        </dl>
        <div className="k-bcert-foot">
          {signer ? (
            <div className="k-bcert-sign">
              {signature ? <img src={signature} alt="" /> : null}
              <i />
              <b>{signer}</b>
              <span>{[role, name].filter(Boolean).join(", ")}</span>
            </div>
          ) : (
            <div className="k-bcert-issued">
              Issued by {name}. Check this certificate at the address on it.
            </div>
          )}
          <div className="k-bcert-qr">
            <span />
            Scan to check
          </div>
        </div>
      </div>
    </Fit>
  );
}
