import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";

// Node gives each database address only half a second to answer before giving up on it. On a slow or busy
// network (Wi-Fi delays of over half a second are common) every address then fails at once. Allow 5 seconds.
setDefaultAutoSelectFamilyAttemptTimeout(5_000);
