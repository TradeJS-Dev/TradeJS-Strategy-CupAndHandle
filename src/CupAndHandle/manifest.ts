import { filterEntry } from "./entryFilter";
import { StrategyManifest } from "@tradejs/types";
import { cupAndHandleAiAdapter } from "./adapters/ai";

export const cupAndHandleManifest: StrategyManifest = {
  name: "CupAndHandle",
  hooks: { beforeEntryGate: filterEntry },
  aiAdapter: cupAndHandleAiAdapter,
};
