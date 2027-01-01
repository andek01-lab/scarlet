import { createContext } from "react";
import type { Target } from "./andyPlan";

export const AndyHistory = createContext<{
  applied(target: Target, version: string): void;
  undo?: () => void;
  redo?: () => void;
} | null>(null);
