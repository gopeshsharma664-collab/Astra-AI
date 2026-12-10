import type { Thread } from "./types";

const THREADS_KEY = "astra-ai-threads";
const API_KEY = "astra-ai-gemini-key";
const MODEL_KEY = "astra-ai-model";

export function loadThreads(): Thread[] {
  try {
    const saved = localStorage.getItem(THREADS_KEY);
    return saved ? (JSON.parse(saved) as Thread[]) : [];
  } catch {
    return [];
  }
}

export function saveThreads(threads: Thread[]): boolean {
  try {
    localStorage.setItem(THREADS_KEY, JSON.stringify(threads));
    return true;
  } catch {
    return false;
  }
}

function read(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function write(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export const loadApiKey = () => read(API_KEY);
export const saveApiKey = (key: string) => write(API_KEY, key);
export const loadModel = () => read(MODEL_KEY) || "gemini-3.5-flash-lite";
export const saveModel = (model: string) => write(MODEL_KEY, model);
