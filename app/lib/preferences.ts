// Per-device display choices: theme, text size and reduced motion. Applied as attributes on <html>
// (see the script in root.tsx) and remembered in this browser only.
export type Theme = "light" | "dark";
export type TextSize = "normal" | "large" | "larger";

function store(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Not remembered on this device, but still applied now.
  }
}

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function setTheme(theme: Theme | "device") {
  const resolved =
    theme === "device"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : theme;
  document.documentElement.dataset.theme = resolved;
  store("oslms.theme", theme === "device" ? null : theme);
  window.dispatchEvent(new Event("oslms-theme"));
}

export function savedTheme(): Theme | "device" {
  try {
    const t = window.localStorage.getItem("oslms.theme");
    return t === "light" || t === "dark" ? t : "device";
  } catch {
    return "device";
  }
}

export function currentTextSize(): TextSize {
  const z = document.documentElement.dataset.textSize;
  return z === "large" || z === "larger" ? z : "normal";
}

export function setTextSize(size: TextSize) {
  if (size === "normal") delete document.documentElement.dataset.textSize;
  else document.documentElement.dataset.textSize = size;
  store("oslms.textSize", size === "normal" ? null : size);
}

export function reducedMotion(): boolean {
  return document.documentElement.dataset.motion === "reduce";
}

export function setReducedMotion(on: boolean) {
  if (on) document.documentElement.dataset.motion = "reduce";
  else delete document.documentElement.dataset.motion;
  store("oslms.reduceMotion", on ? "1" : null);
}
