import { useCallback, useEffect, useState } from "react";
import { cachedPassState, fetchPassState } from "./billing";
import { isVideoLocked, type PassState } from "./passLogic";

/** Pass state of one event. `ready` flips after the first server answer (or cache) so screens never flash a paywall. */
export function useVideoPass(eventId: string | undefined, opts: { createHost?: boolean } = {}) {
  const [state, setState] = useState<PassState | null>(() => (eventId ? cachedPassState(eventId) : null));
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async () => {
    if (!eventId) return null;
    const s = await fetchPassState(eventId, { createHost: opts.createHost });
    setState(s);
    setReady(true);
    return s;
  }, [eventId, opts.createHost]);

  useEffect(() => {
    setReady(false);
    setState(eventId ? cachedPassState(eventId) : null);
    void refresh();
  }, [eventId, refresh]);

  return { state, ready, locked: ready && isVideoLocked(state), entitled: Boolean(state?.entitled), refresh };
}
