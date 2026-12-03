#!/usr/bin/env node
// WCAG contrast check for the Indigo Night tokens (spec §5.1 / §13).
// Reads src/index.css, resolves :root (light) and .dark tokens, blends
// translucent backgrounds over the surface they sit on, and checks every
// text/background pair the UI uses. Exits 1 if any pair is below its minimum.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/index.css'), 'utf8')

function block(selector) {
  const start = css.indexOf(`${selector} {`)
  if (start === -1) throw new Error(`no ${selector} block in index.css`)
  const body = css.slice(start, css.indexOf('\n}', start))
  const vars = {}
  for (const m of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) vars[m[1]] = m[2].trim()
  return vars
}

const light = block(':root')
const dark = { ...light, ...block('.dark') }

function resolve(vars, value, depth = 0) {
  const m = /^var\(--([\w-]+)\)$/.exec(value)
  if (!m) return value
  if (depth > 10) throw new Error(`var cycle at ${value}`)
  return resolve(vars, vars[m[1]], depth + 1)
}

function parse(color) {
  color = color.trim()
  let m = /^#([0-9a-f]{6})$/i.exec(color)
  if (m) {
    const n = parseInt(m[1], 16)
    return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: 1 }
  }
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?\s*\)$/i.exec(color)
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] }
  throw new Error(`unsupported colour: ${color}`)
}

const over = (top, base) => ({
  r: top.r * top.a + base.r * (1 - top.a),
  g: top.g * top.a + base.g * (1 - top.a),
  b: top.b * top.a + base.b * (1 - top.a),
  a: 1,
})

function luminance({ r, g, b }) {
  const ch = (v) => {
    v /= 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
}

function ratio(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (l1 + 0.05) / (l2 + 0.05)
}

const gradientStops = (value) => [...value.matchAll(/#[0-9a-f]{6}/gi)].map((m) => m[0])

// [label, text token, background token, surface the background sits on, minimum]
// 4.5 = normal text (AA), 3 = large/bold text and UI glyphs.
const PAIRS = [
  ['body text', 'foreground', 'background', null, 4.5],
  ['text on cards', 'card-foreground', 'card', null, 4.5],
  ['muted text', 'muted-foreground', 'background', null, 4.5],
  ['muted text on cards', 'muted-foreground', 'card', null, 4.5],
  ['primary button (solid)', 'primary-foreground', 'primary', null, 4.5],
  ['links / accent text on soft', 'primary-text', 'primary-soft', 'card', 4.5],
  ['critical badge', 'critical-text', 'critical-bg', 'card', 4.5],
  ['warning badge', 'warning-text', 'warning-bg', 'card', 4.5],
  ['success badge', 'success-text', 'success-bg', 'card', 4.5],
  ['sidebar text', 'sidebar-foreground', 'sidebar', null, 4.5],
  ['destructive button', 'destructive-foreground', 'destructive', null, 4.5],
]

let failures = 0
for (const [theme, vars] of [['light', light], ['dark', dark]]) {
  console.log(`\n${theme.toUpperCase()}`)
  const get = (name) => parse(resolve(vars, vars[name]))
  for (const [label, fg, bg, surface, min] of PAIRS) {
    const back = surface ? over(get(bg), get(surface)) : over(get(bg), get('background'))
    const r = ratio(get(fg), back)
    const ok = r >= min
    failures += ok ? 0 : 1
    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${r.toFixed(2).padStart(5)}:1  (min ${min})  ${label}`)
  }
  // Gradient buttons: white text must pass at every stop.
  const white = parse(resolve(vars, vars['primary-gradient-foreground']))
  for (const stop of gradientStops(vars['primary-gradient'])) {
    const r = ratio(white, parse(stop))
    const ok = r >= 4.5
    failures += ok ? 0 : 1
    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${r.toFixed(2).padStart(5)}:1  (min 4.5)  gradient button text on ${stop}`)
  }
}

console.log(failures ? `\n${failures} pair(s) below WCAG AA` : '\nAll pairs meet WCAG AA')
process.exit(failures ? 1 : 0)
