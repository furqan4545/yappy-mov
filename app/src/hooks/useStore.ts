import { useSyncExternalStore } from "react";

import type { Store } from "@/lib/store";

export const useStore = <T,>(s: Store<T>): T => useSyncExternalStore(s.subscribe, s.get, s.get);
