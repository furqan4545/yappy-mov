// The shapes shared by the server, the pipeline and (as JSON) the phone app.
import type { Rule } from './pipeline/guard-words.ts'

export const STYLES = ['auto', 'real', 'explainer', 'cartoon', 'sketch', 'clips', '3d'] as const
export type StyleChoice = (typeof STYLES)[number]
export type Style = Exclude<StyleChoice, 'auto'>

export const MOODS = ['sad', 'calm', 'hopeful', 'happy', 'excited', 'romantic', 'tense', 'angry', 'funny'] as const
export type Mood = (typeof MOODS)[number]

/** What the phone shows. The order is the order things happen in. */
export const STEPS = ['sending', 'waiting', 'listening', 'choosing', 'gathering', 'building', 'mixing', 'checking', 'done'] as const
export type Step = (typeof STEPS)[number]

export interface UploadFile {
  /** Name on disk: voice.m4a, own-1.jpg, own-2.mov … */
  name: string
  kind: 'voice' | 'image' | 'video'
  bytes: number
  received: boolean
}

export interface SceneState {
  id: string
  /** The words said while this scene is on screen. */
  words: string
  ready: boolean
  /** Path of a still, once the scene has been drawn. */
  still?: string
}

export interface Video {
  id: string
  createdAt: string
  updatedAt: string
  /** Goes up by one with every change. The phone waits for the next one. */
  rev: number
  state: 'uploading' | 'queued' | 'working' | 'done' | 'failed' | 'cancelled'
  step: Step
  /** 0 to 100, never goes down while a video is being made. */
  percent: number
  /** What is happening, in plain words. */
  message: string
  /** Rough seconds left. */
  secondsLeft?: number
  styleChoice: StyleChoice
  /** Speak it again in the person's studio voice. Missing means yes: without their agreement it isn't done anyway. false: "Keep my original voice". */
  aiVoice?: boolean
  /** Somebody's first one: our short story, read aloud. Its film is prepared, see docs/first-video.md. */
  first?: boolean
  /** The person lets Claude pick from their own folder of pictures and clips on this computer. */
  broll?: boolean
  /** The finished video is no longer than so many seconds, and only the best part of the recording stays. Not there: as long as what is said needs. */
  most?: number
  style?: Style
  note?: string
  seconds: number
  files: UploadFile[]
  title?: string
  mood?: Mood
  /** Why that mood, in the user's terms. */
  moodWhy?: string
  /** The words that made the cut. */
  words?: string
  scenes?: SceneState[]
  result?: { seconds: number; bytes: number; width: number; height: number; credits: string[] }
  /** How many of the person's own photos and videos couldn't be used. */
  skipped?: number
  /** How many pictures and clips from their own folder are in the film. Only there when there was something to choose from. */
  brollUsed?: number
  /** Why their folder couldn't be used, when it was allowed. */
  brollProblem?: 'missing' | 'blocked'
  /** Which models really made it, as they said themselves, and in how many steps. The one that did the most comes first. Own computer only. */
  madeBy?: { name: string; model: string; steps: number }[]
  /** `rule`: it isn't allowed, and by which rule (pipeline/guard.ts). `file`: it is about this photo or clip of theirs. */
  error?: { message: string; canRetry: boolean; rule?: Rule; file?: string }
  /** Cloud only: whose video this is. Never sent to the phone. */
  owner?: string
  charged?: boolean
}

export interface Word {
  /** Position in the recording, from 0. */
  i: number
  text: string
  start: number
  end: number
}
