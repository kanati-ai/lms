import { StrictMode, startTransition } from "react";
import { hydrateRoot } from "react-dom/client";
import { HydratedRouter } from "react-router/dom";
import { reportClientError } from "~/lib/client-log";

window.addEventListener("error", (event) => reportClientError("error", event.error ?? event.message));
window.addEventListener("unhandledrejection", (event) =>
  reportClientError("unhandledrejection", event.reason),
);

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <HydratedRouter />
    </StrictMode>,
    {
      onRecoverableError: (error) => reportClientError("hydration", error),
      onUncaughtError: (error) => reportClientError("uncaught", error),
      onCaughtError: (error) => reportClientError("caught", error),
    },
  );
});
