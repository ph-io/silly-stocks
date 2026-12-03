#!/usr/bin/env node
// homescreen-mix.mjs
//
// Baut aus <App>_Middle-Center_Dark.png und <App>_Middle-Center_Light.png in screenshots/Homescreen/Apps eine dritte
// Variante <App>_Middle-Center_MixedDarkLight-Icon.png: Hintergrund, Label und Dock aus Dark, das App-Icon aus Light.
//
// 1. Maske helper-images/icon-mask.png (192×192, Deckung des Icons). Fehlt sie, wird sie aus allen Paaren berechnet,
//    deren Icon an der häufigsten Stelle liegt (siehe buildMask).
// 2. Je App: Icon-Box in Dark und Light suchen (Vergleich mit der Base). Ist eine Box nicht genau 192×192 oder liegt das
//    Label zu nah, wird die App übersprungen (gedrehtes Icon im Wackelmodus, Icon hebt sich nicht vom Hintergrund ab).
// 3. Dark-Icon samt Rand durch Base-Dark ersetzen, Light-Icon an die Dark-Position setzen (das Dark-Label bleibt dort).
//    Randpixel werden entmischt: der Anteil des hellen Hintergrunds kommt heraus, der dunkle hinein.
// 4. Schreiben mit den XMP-Metadaten und der Änderungszeit der Dark-Datei, zurücklesen und prüfen. Vorhandene Dateien
//    bleiben unberührt, ein zweiter Lauf überspringt sie.
//
// Voraussetzungen: Node.js 20+, exiftool (brew install exiftool).
//
// Aufruf:
//   node homescreen-mix.mjs

import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import sharp from 'sharp'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, 'screenshots/Homescreen')
const APPS = path.join(ROOT, 'Apps')
const BASES = { Dark: 'Base-Dark.PNG', Light: 'Base-Light.PNG' }
const MASK = path.join(HERE, 'helper-images/icon-mask.png')
const POS = 'Middle-Center'
const SUFFIX = 'MixedDarkLight-Icon'

const W = 1206
const H = 2622
const N = 192 // Icon-Kante in px, gemessen an allen 442 Light-Dateien
const REF = { left: 647, top: 872 } // häufigste Icon-Position (Middle-Center), nur für das Berechnen der Maske
const SCAN = { x0: 560, x1: 930, y0: 820, y1: 1200 } // Suchbereich um das Middle-Center-Icon samt Label
const DIFF = 24 // wie homescreen.mjs: Summe |ΔR|+|ΔG|+|ΔB|, ab der ein Pixel als geändert gilt
const PAD = 4 // Rand um das Dark-Icon, der mit gelöscht wird; Lücke zum Label ist gemessen mindestens 16 px
const JOBS = 4 // Apps gleichzeitig

const RAW = { raw: { width: W, height: H, channels: 4 } }

function run(cmd, argv) {
    return new Promise((resolve, reject) => {
        const p = spawn(cmd, argv, { stdio: ['ignore', 'pipe', 'pipe'] })
        const out = []
        let err = ''
        p.stdout.on('data', (d) => out.push(d))
        p.stderr.on('data', (d) => (err += d))
        p.on('error', (e) => reject(e.code === 'ENOENT' ? new Error(`${cmd} nicht gefunden (installiert?)`) : e))
        p.on('close', (code) => {
            const buf = Buffer.concat(out)
            code === 0 ? resolve(buf) : reject(new Error(`${cmd} exit ${code}: ${(err || buf.toString()).trim()}`))
        })
    })
}

async function load(file) {
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    if (info.width !== W || info.height !== H || info.channels !== 4) throw new Error(`${path.basename(file)} ist ${info.width}×${info.height}, erwartet ${W}×${H}`)
    return data
}

const changed = (img, base, i) => Math.abs(img[i] - base[i]) + Math.abs(img[i + 1] - base[i + 1]) + Math.abs(img[i + 2] - base[i + 2]) > DIFF

// Icon = erster Block von Zeilen mit geänderten Pixeln im Suchbereich, darunter mindestens PAD freie Zeilen bis zum Label.
// Gibt einen Grund (String) zurück, wenn das nicht passt.
function iconBox(img, base) {
    const rows = []
    for (let y = SCAN.y0; y < SCAN.y1; y++) {
        let n = 0
        for (let x = SCAN.x0; x < SCAN.x1; x++) if (changed(img, base, (y * W + x) * 4)) n++
        rows.push(n)
    }
    let y = 0
    while (y < rows.length && !rows[y]) y++
    const top = SCAN.y0 + y
    while (y < rows.length && rows[y]) y++
    const bottom = SCAN.y0 + y
    for (let k = 0; k < PAD; k++) if (rows[y + k]) return `Label zu nah am Icon (Zeile ${bottom + k})`
    let left = W
    let right = -1
    for (let yy = top; yy < bottom; yy++)
        for (let x = SCAN.x0; x < SCAN.x1; x++)
            if (changed(img, base, (yy * W + x) * 4)) {
                if (x < left) left = x
                if (x > right) right = x
            }
    const width = right - left + 1
    const height = bottom - top
    if (width !== N || height !== N) return `Icon ${width}×${height} statt ${N}×${N} bei x ${left}, y ${top}`
    return { left, top }
}

// Light-Icon an die Dark-Position setzen. a = Deckung 0…255.
// Randpixel: L = a·Icon + (1−a)·BaseLight  →  out = a·Icon + (1−a)·BaseDark = L − (1−a)·BaseLight + (1−a)·BaseDark
function compose(dark, light, bases, mask, d, l) {
    const out = Buffer.from(dark)
    for (let y = d.top - PAD; y < d.top + N + PAD; y++) {
        const i = (y * W + d.left - PAD) * 4
        bases.Dark.copy(out, i, i, i + (N + 2 * PAD) * 4)
    }
    for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
            const a = mask[y * N + x] / 255
            if (!a) continue
            const o = ((d.top + y) * W + d.left + x) * 4
            const s = ((l.top + y) * W + l.left + x) * 4
            for (let c = 0; c < 3; c++) out[o + c] = Math.min(255, Math.max(0, Math.round(light[s + c] - (1 - a) * bases.Light[s + c] + (1 - a) * bases.Dark[o + c])))
            out[o + 3] = 255
        }
    return out
}

// Maske aus den Daten. Je Pixel p der Box und Modus eine Regression über alle Icons an REF:
//   V − B = s·(C − B) + r      V Pixel, B Base, C Icon-Farbe 6 px weiter innen.
// Der Glasrand von iOS legt am oberen und unteren Rand eine helle Schicht über das Icon. Sie drückt die Steigung s
// und steckt in r, ist aber in Dark und Light gleich stark (gemessen: rL − rD = (s − 1)·(BL − BD) an den geraden Kanten).
// Darum: Deckung a = s − (rL − rD) / (BL − BD), normiert auf den Wert knapp innerhalb der Kante.
// Die Steigungen aus Dark und Light stimmen überein (z. B. 0.32 / 0.33 an der Ecke), das bestätigt die Form.
async function buildMask(bases, apps) {
    const inner = new Int32Array(N * N)
    for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
            const dx = (N - 1) / 2 - x
            const dy = (N - 1) / 2 - y
            const d = Math.hypot(dx, dy)
            inner[y * N + x] = Math.round(y + (6 * dy) / d) * N + Math.round(x + (6 * dx) / d)
        }
    const at = (k) => ((REF.top + Math.floor(k / N)) * W + REF.left + (k % N)) * 4
    const fit = {}
    for (const mode of Object.keys(BASES)) {
        const b = bases[mode]
        const [sx, sy, sxx, sxy] = [0, 0, 0, 0].map(() => new Float64Array(N * N))
        let n = 0
        for (const app of apps) {
            const img = await load(path.join(APPS, `${app}_${POS}_${mode}.png`))
            const box = iconBox(img, b)
            if (typeof box === 'string' || box.left !== REF.left || box.top !== REF.top) continue
            n += 3
            for (let k = 0; k < N * N; k++) {
                const i = at(k)
                const j = at(inner[k])
                for (let c = 0; c < 3; c++) {
                    const X = img[j + c] - b[i + c]
                    const Y = img[i + c] - b[i + c]
                    sx[k] += X
                    sy[k] += Y
                    sxx[k] += X * X
                    sxy[k] += X * Y
                }
            }
        }
        if (n < 300) throw new Error(`zu wenige ${mode}-Icons an der Referenzposition für die Maske (${n / 3})`)
        const s = new Float64Array(N * N)
        const r = new Float64Array(N * N)
        for (let k = 0; k < N * N; k++) {
            const v = sxx[k] - (sx[k] * sx[k]) / n
            // Ecke außerhalb des Squircles: auch der Punkt weiter innen ist Hintergrund, C − B streut nicht → Deckung 0
            s[k] = v / n < 100 ? 0 : (sxy[k] - (sx[k] * sy[k]) / n) / v
            r[k] = (sy[k] - s[k] * sx[k]) / n
        }
        fit[mode] = { s, r }
        console.log(`Maske: ${n / 3} ${mode}-Icons`)
    }
    const lum = (b, k) => (b[at(k)] + b[at(k) + 1] + b[at(k) + 2]) / 3
    const a = new Float64Array(N * N)
    for (let k = 0; k < N * N; k++) a[k] = (fit.Light.s[k] + fit.Dark.s[k]) / 2 - (fit.Light.r[k] - fit.Dark.r[k]) / (lum(bases.Light, k) - lum(bases.Dark, k))
    const ring = []
    for (let y = 30; y < N - 30; y++) for (const x of [6, 7, 8, N - 9, N - 8, N - 7]) ring.push(a[y * N + x])
    ring.sort((p, q) => p - q)
    const ref = ring[ring.length >> 1] // ca. 0.985: die Regression unterschätzt s leicht, weil C nicht genau das Randpixel ist
    const mask = new Uint8Array(N * N)
    for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
            const corner = Math.min(x, N - 1 - x) < 48 && Math.min(y, N - 1 - y) < 48 // Rundung reicht bis ca. 50 px
            const v = Math.min(x, y, N - 1 - x, N - 1 - y) >= 6 && !corner ? 1 : a[y * N + x] / ref // innen nur Rauschen
            mask[y * N + x] = v < 0.02 ? 0 : v > 0.98 ? 255 : Math.round(255 * v)
        }
    // Kantenglättung reicht höchstens 2 px weit (gemessen). Weiter innen ist ein Wert < 1 Bildinhalt oder Glasrand, nicht
    // Deckung, und würde beim Entmischen dunkle Flecken machen.
    const outside = (x, y) => x < 0 || y < 0 || x >= N || y >= N || !mask[y * N + x]
    const full = []
    for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++) {
            let edge = false
            for (let dy = -2; dy <= 2 && !edge; dy++) for (let dx = -2; dx <= 2 && !edge; dx++) edge = outside(x + dx, y + dy)
            if (mask[y * N + x] && !edge) full.push(y * N + x)
        }
    for (const k of full) mask[k] = 255
    await sharp(Buffer.from(mask), { raw: { width: N, height: N, channels: 1 } })
        .png()
        .toFile(MASK)
    console.log(`Maske geschrieben: ${path.relative(HERE, MASK)}`)
    return mask
}

async function loadMask() {
    const { data, info } = await sharp(MASK).greyscale().raw().toBuffer({ resolveWithObject: true })
    if (info.width !== N || info.height !== N || info.channels !== 1) throw new Error(`${MASK} ist ${info.width}×${info.height}×${info.channels}, erwartet ${N}×${N}×1`)
    return data
}

const readXmp = async (file) => JSON.parse((await run('exiftool', ['-j', '-XMP:all', file])).toString())[0]

async function mix(app, bases, mask) {
    const darkFile = path.join(APPS, `${app}_${POS}_Dark.png`)
    const name = `${app}_${POS}_${SUFFIX}.png`
    const dst = path.join(APPS, name)
    if (await fs.stat(dst).catch(() => null)) return { skip: 'gibt es schon' }

    const dark = await load(darkFile)
    const light = await load(path.join(APPS, `${app}_${POS}_Light.png`))
    const d = iconBox(dark, bases.Dark)
    if (typeof d === 'string') return { skip: `Dark: ${d}` }
    const l = iconBox(light, bases.Light)
    if (typeof l === 'string') return { skip: `Light: ${l}` }

    const out = compose(dark, light, bases, mask, d, l)
    // Außerhalb der Icon-Box bleibt die Dark-Datei unverändert.
    for (let y = 0; y < H; y++) if (y < d.top - PAD || y >= d.top + N + PAD) assert.ok(out.subarray(y * W * 4, (y + 1) * W * 4).equals(dark.subarray(y * W * 4, (y + 1) * W * 4)))

    const tmp = path.join(APPS, `.tmp-${name}`) // Punkt: wird von homescreen.mjs nicht als Screenshot gelesen
    try {
        await sharp(out, RAW).png().toFile(tmp)
        await run('exiftool', ['-overwrite_original', '-m', '-tagsFromFile', darkFile, '-XMP:all', tmp])
        await fs.utimes(tmp, new Date(), (await fs.stat(darkFile)).mtime)
        assert.ok((await load(tmp)).equals(out), 'Pixel der geschriebenen Datei weichen ab')
        const [want, got] = [await readXmp(darkFile), await readXmp(tmp)]
        for (const k of ['Headline', 'Title', 'Description', 'Subject']) assert.deepEqual(got[k], want[k], `XMP ${k} weicht ab`)
        await fs.link(tmp, dst) // link statt rename: überschreibt nie eine vorhandene Datei
    } finally {
        await fs.rm(tmp, { force: true })
    }
    return { name }
}

// Self-Check: Randpixel mit 40 % Deckung auf hellem Grund wird auf dunklen Grund umgerechnet.
{
    const px = (r, g, b) => [r, g, b, 255]
    const img = (fill) => Buffer.alloc(W * H * 4, Buffer.from(fill))
    const icon = [200, 10, 10]
    const bL = px(150, 150, 150)
    const bD = px(20, 20, 20)
    const a = 0.4
    const bases = { Light: img(bL), Dark: img(bD) }
    const light = img(px(...icon.map((c, i) => Math.round(a * c + (1 - a) * bL[i]))))
    const mask = new Uint8Array(N * N).fill(Math.round(a * 255))
    const box = { left: 600, top: 800 }
    const out = compose(bases.Dark, light, bases, mask, box, box)
    const o = (box.top * W + box.left) * 4
    assert.deepEqual(
        [...out.subarray(o, o + 3)],
        icon.map((c, i) => Math.round(a * c + (1 - a) * bD[i]))
    )
    const e = ((box.top - 1) * W + box.left) * 4 // gelöschter Rand: Base-Dark
    assert.deepEqual([...out.subarray(e, e + 4)], bD)
}

async function main() {
    const bases = {}
    for (const [mode, f] of Object.entries(BASES)) bases[mode] = await load(path.join(ROOT, f))
    const files = await fs.readdir(APPS)
    const apps = files
        .filter((f) => f.endsWith(`_${POS}_Dark.png`))
        .map((f) => f.slice(0, -`_${POS}_Dark.png`.length))
        .filter((a) => files.includes(`${a}_${POS}_Light.png`))
        .sort()
    if (!apps.length) return console.log(`Keine Paare ${POS} Dark/Light in ${APPS}`)

    const mask = (await fs.stat(MASK).catch(() => null)) ? await loadMask() : await buildMask(bases, apps)

    const done = []
    const skipped = []
    const failed = []
    for (let i = 0; i < apps.length; i += JOBS) {
        await Promise.all(
            apps.slice(i, i + JOBS).map(async (app) => {
                try {
                    const r = await mix(app, bases, mask)
                    if (r.skip) skipped.push(`${app}: ${r.skip}`)
                    else done.push(r.name)
                } catch (e) {
                    failed.push(`${app}: ${e.message}`)
                }
            })
        )
        console.log(`${Math.min(i + JOBS, apps.length)} von ${apps.length}`)
    }

    console.log(`\nFertig: ${done.length} geschrieben, ${skipped.length} übersprungen, ${failed.length} Fehler.`)
    for (const s of skipped) console.log(`  übersprungen ${s}`)
    for (const f of failed) console.error(`  FEHLER ${f}`)
    if (failed.length) process.exitCode = 1
}

main().catch((e) => {
    console.error(e.message)
    process.exit(1)
})

