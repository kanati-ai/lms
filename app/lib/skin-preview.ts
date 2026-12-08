import { useSyncExternalStore } from "react";
import type { SkinLook } from "~/config/skins";

/**
 * The skin being tried on the Skins page (docs/features/skins.md): choosing a skin there shows it across the whole
 * page at once, before it is saved. The page sets it here and the root layout draws it; leaving the page clears it,
 * and the saved skin shows again. It lives only in the browser tab that is trying it.
 */
let trying: SkinLook | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Shows a skin across the page, or with null goes back to the saved one. */
export function previewSkin(look: SkinLook | null) {
  if (trying === look) return;
  trying = look;
  for (const listener of listeners) listener();
}

/** The skin being tried, or null. Always null on the server. */
export function useSkinPreview(): SkinLook | null {
  return useSyncExternalStore(
    subscribe,
    () => trying,
    () => null,
  );
}
