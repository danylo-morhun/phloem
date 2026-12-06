// Shared data shapes. Everything here is plain JSON on disk.
import type { CalendarFields } from './library.ts';

export type Status = 'draft' | 'review' | 'approved' | 'rejected' | 'scheduled' | 'published';
export const STATUSES: Status[] = ['draft', 'review', 'approved', 'rejected', 'scheduled', 'published'];

export interface Note {
  id: string;
  t: number;            // seconds into the video
  x?: number;           // 0..1 position on the frame, optional
  y?: number;
  text: string;
  author: 'owner' | 'claude';
  resolved?: boolean;
  reply?: string;
  createdAt: string;
}

export interface SceneLen { id: string; beats: number }

export interface Project {
  slug: string;
  title: string;
  template: string;                       // template id (folder name in templates/)
  track: { id: string; start: number } | null;
  bpm: number;                            // used only when there is no track
  scenes: SceneLen[];
  slots: SlotValues;
  cover: number;                          // seconds, frame used for the cover
  fps: number;
  status: Status;
  notes: Note[];
  variantOf: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SlotValues {
  texts: Record<string, string>;
  images: Record<string, string>;         // asset path relative to assets/
  colors: Record<string, string>;
}

export interface TextSlot { label: string; max?: number; default: string }
export interface ImageSlot { label: string; default?: string; kind?: string }
export interface ColorSlot { label: string; default: string; options?: string[] }

export interface TemplateMeta {
  id: string;
  name: string;
  description?: string;
  scenes: { id: string; name: string; beats: number }[];
  slots: {
    texts?: Record<string, TextSlot>;
    images?: Record<string, ImageSlot>;
    colors?: Record<string, ColorSlot>;
  };
  fonts?: string[];                       // Google Fonts css2 URLs
}

export interface Track {
  id: string;
  name: string;
  file: string;                           // audio file name inside the track folder
  duration: number;
  bpm: number;
  beats: number[];                        // seconds, absolute in the track
  bars: number[];
  drops: number[];
  peaks: number[];                        // 0..1, ~1000 buckets for the waveform
  note?: string;
}

export interface AssetMeta {
  name?: string;
  brand?: string;
  tags?: string[];
  source?: string;                        // URL or licence note
}

export interface Config {
  exportDir?: string;                     // also copy finished files here
  exportNames: { silent: string; preview: string; cover: string };
  lint: LintRules;
  cutoutCommand?: string;                 // e.g. "python3 /path/cut.py {in} {out}"
  calendar?: {
    file: string;                         // JSON file with an array of entries
    entriesKey?: string;                  // key of the array inside the file; empty = file is the array
    entry: Record<string, unknown>;       // template, strings may use {date} {time} {slug} {title} {files} {caption} {channels}
    buildCommand?: string;                // run after writing, may use {date}
  };
  claude: { model?: string; extraPrompt?: string };
  library?: {
    roots: { label: string; path: string }[];   // folders to scan for videos; default: exportDir, else the projects folder
    calendarBase?: string;                     // folder that relative file paths in the calendar start from
    calendarFields?: Partial<CalendarFields>;
  };
}

export interface LintRules {
  safeZone: { top: number; bottom: number; left: number; right: number };
  bannedWords: string[];
  minBrands: number;
  duration: [number, number];
  reuseWindow: number;                    // how many recent projects to check for the same image
}

export interface Measure { slot?: string; text: string; x: number; y: number; w: number; h: number; t: number }

export interface LintItem { level: 'ok' | 'warn' | 'error'; rule: string; title: string; hint: string }
