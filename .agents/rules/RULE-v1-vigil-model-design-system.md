# RULE-v1: Vigil Model Engine — Brand Identity & Dark Studio UI Design System

**Scope**: `apps/web-studio` and all UI components
**Status**: Active — MANDATORY

## 1. Brand Identity ("Vigil Model Engine")
- Official product name: **`Vigil Model Engine`** (Vigil ecosystem, sibling to `Vigil EditPro`).
- Official Logo Mark (`assets/brand/vigil-mark-transparent.svg`):
  - Open Watch Ring (`#3DC2AE`, `strokeWidth="7"`) + Signal Dot (`#ECEEEE`, `r="5"`) inside `viewBox="0 0 108 108"`, path `M71.32 44 A20 20 0 1 1 57.47 34.3`, dot `(65.47, 37.62)`.
- Strictly FORBIDDEN: redrawing custom purple/pink 3D cube logos or generic AI sparkles as the brand mark.

## 2. Vigil Dark Studio Color & Typography Tokens
- `--bg`: `#0B0D0F` (Primary canvas backdrop)
- `--surface`: `#121518` (Topbar, Left/Right Panels, Bottom Timeline)
- `--surface-2`: `#171B1F` (Cards, Secondary buttons, Popovers)
- `--border`: `rgba(236, 238, 238, 0.08)` | `--border-hover`: `rgba(236, 238, 238, 0.16)`
- `--text-primary`: `#ECEEEE` | `--text-secondary`: `#9BA3AA` | `--text-muted`: `#677078`
- `--accent`: `#3DC2AE` | `--accent-hover`: `#32B09D` | `--accent-soft`: `rgba(61, 194, 174, 0.14)`
- `--triage-warn`: `#E0A050` | `--triage-danger`: `#E0705E` | `--triage-info`: `#6FB3F2`
- Typography: `"IBM Plex Sans"` for UI (full Vietnamese diacritics) + `"JetBrains Mono"` with `font-variant-numeric: tabular-nums` for FPS, polycount, bones, morphs, and timeline timecodes.

## 3. Imperative Graphics Separation
- Three.js WebGL/ACESFilmic viewport (`ModelViewportEngine`) and HTML5 Canvas 2D timeline (`AnimationTimeline`) must run outside React `useState` render cycles so 60fps orbit, skinning, and scrubbing cause zero React VDOM re-renders.
