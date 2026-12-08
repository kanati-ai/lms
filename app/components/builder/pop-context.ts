import { createContext, useContext } from "react";

/**
 * True inside an item's pop-up over the Design screen (decision 0074): the stage's workspace is then drawn as the
 * pop-up's body (its toolbar, the editor and the item's settings) rather than as the whole screen.
 */
export const InItemPop = createContext(false);
export const useInItemPop = () => useContext(InItemPop);

/**
 * What shows beside an item in its pop-up (decision 0076): its settings, the coach on it, or Claude for it. The
 * pop-up's tabs choose; the stage's side panel draws the one chosen.
 */
export type PopSide = "item" | "library" | "coach" | "claude";
export const PopSideContext = createContext<PopSide>("item");
export const usePopSide = () => useContext(PopSideContext);

/**
 * Going to another item from inside an item's pop-up: through the pop-up, which asks first when a question being
 * written would be lost. Null outside a pop-up.
 */
export const PopGoContext = createContext<((itemId: string) => void) | null>(null);
export const usePopGo = () => useContext(PopGoContext);

/**
 * How an item's pop-up is laid out (decision 0092): with the live preview beside the editor and the panel on call,
 * or as it was (the item list, the editor and the panel side by side). The pop-up keeps the choice; the workspace
 * inside it draws to it.
 */
export const PopLiveContext = createContext(false);
export const usePopLive = () => useContext(PopLiveContext);
