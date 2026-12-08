import { useEffect, useState } from "react";
import { accountTile } from "~/components/learner-tiles";
import type { FrameHandle } from "~/lib/frame";
import {
  currentTextSize,
  reducedMotion,
  savedTheme,
  setReducedMotion,
  setTextSize,
  setTheme,
  type TextSize,
  type Theme,
} from "~/lib/preferences";

export const handle: FrameHandle = { title: "Accessibility settings", frame: { title: "heading" } };

export function meta() {
  return [{ title: "Accessibility settings" }];
}

const themes: { value: Theme | "device"; label: string }[] = [
  { value: "device", label: "Match this device" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];
const sizes: { value: TextSize; label: string }[] = [
  { value: "normal", label: "Standard" },
  { value: "large", label: "Large" },
  { value: "larger", label: "Larger" },
];

export default function Accessibility() {
  const [theme, setThemeState] = useState<Theme | "device">("device");
  const [size, setSize] = useState<TextSize>("normal");
  const [motion, setMotion] = useState(false);
  useEffect(() => {
    setThemeState(savedTheme());
    setSize(currentTextSize());
    setMotion(reducedMotion());
  }, []);

  return (
    <>
      <p className="k-acc-quiet">Changes apply straight away and are remembered on this device.</p>
      <fieldset className={accountTile}>
        <legend className="k-dth">Appearance</legend>
        <div>
          {themes.map((t) => (
            <label key={t.value} className="k-acc-pick">
              <input
                type="radio"
                name="theme"
                value={t.value}
                checked={theme === t.value}
                onChange={() => {
                  setTheme(t.value);
                  setThemeState(t.value);
                }}
                className="h-4 w-4"
              />
              {t.label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className={accountTile}>
        <legend className="k-dth">Text size</legend>
        <div>
          {sizes.map((s) => (
            <label key={s.value} className="k-acc-pick">
              <input
                type="radio"
                name="text-size"
                value={s.value}
                checked={size === s.value}
                onChange={() => {
                  setTextSize(s.value);
                  setSize(s.value);
                }}
                className="h-4 w-4"
              />
              {s.label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className={accountTile}>
        <legend className="k-dth">Movement</legend>
        <div>
          <label className="k-acc-pick">
            <input
              type="checkbox"
              checked={motion}
              onChange={(e) => {
                setReducedMotion(e.target.checked);
                setMotion(e.target.checked);
              }}
              className="h-4 w-4"
            />
            Reduce motion and animation
          </label>
        </div>
      </fieldset>
    </>
  );
}
