// Mosaic: which environment's board is open, if any. Opened from the sidebar and from a pinned component.
import type { EnvironmentId } from "@t3tools/contracts";
import { useSyncExternalStore } from "react";

let open: EnvironmentId | null = null;
const listeners = new Set<() => void>();

function set(next: EnvironmentId | null) {
  open = next;
  for (const listener of listeners) listener();
}

export const openGenUIBoard = (environmentId: EnvironmentId) => set(environmentId);
export const closeGenUIBoard = () => set(null);

export const useOpenGenUIBoard = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => open,
    () => null,
  );
