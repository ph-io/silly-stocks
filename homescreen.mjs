#!/usr/bin/env node
// homescreen.mjs
//
// Verarbeitet iPhone-Homescreen-Screenshots aus screenshots/Homescreen/Neu:
//   1. Lokal, je Datei: Dark- oder Light-Mode erkennen (Vergleich mit Base-Dark.PNG und Base-Light.PNG,
//      gleiches Hintergrundbild), das App-Icon per Pixelvergleich finden (ohne Dock und Seitenpunkte)
//      und die Position im groben 3×3-Raster bestimmen.
//   2. Erkennen: Die Ausschnitte mit Icon und Namen gehen gesammelt (bis zu BATCH je Aufruf) an Claude
//      (claude CLI), das nur den App-Namen liefert – bei bekannten Apps genau den Titel des App-Store-Screenshots.
//      Leere Antworten werden einmal einzeln mit MODEL_RETRY wiederholt. Das Dock ist im Ausschnitt nicht zu sehen.
//   3. Beschriften: je App nur einmal. Vorhandene Metadaten haben Vorrang – aus screenshots/App Store
//      ohne/mit Header und aus früheren Läufen in Apps. Nur unbekannte Apps beschriftet Claude nach
//      skills/beschriftung.md.
//   4. Je Datei: Kopfzeile (Uhrzeit, Empfang, WLAN, Akku, Dynamic Island), Seitenpunkte, Dock und Randspalten durch
//      die der Base ersetzen, an den Nähten mit Übergang (siehe fade), Rest pixelgleich. Als <App>_<Position>_<Dark|Light>.png mit Metadaten schreiben, prüfen, nach Apps
//      verschieben. Dazu das unbearbeitete Original unter demselben Namen und mit denselben Metadaten nach Backups.
//      Erst dann das Original in Neu löschen.
//
// Schlägt ein Schritt fehl, bleibt das Original unverändert in Neu.
//
// Voraussetzungen: Node.js 20+, exiftool (brew install exiftool), claude CLI (eingeloggt).
//
// Aufruf:
//   node homescreen.mjs

import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import sharp from 'sharp'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, 'screenshots/Homescreen')
const IN = path.join(ROOT, 'Neu')
const OUT = path.join(ROOT, 'Apps')
const BAK = path.join(ROOT, 'Backups')
const BASES = { Dark: 'Base-Dark.PNG', Light: 'Base-Light.PNG' }
const STORE = ['App Store ohne Header', 'App Store mit Header'].map((d) => path.join(ROOT, '..', d))
const RULES = (await fs.readFile(path.join(HERE, 'skills/beschriftung.md'), 'utf8')).replace(/^---\n[\s\S]*?\n---\n/, '')

const W = 1206
const H = 2622
const CUT = 200 // Kopfzeile endet bei Zeile 156 (Dynamic Island), die erste Icon-Reihe beginnt bei 271
const GRID_BOTTOM = 2110 // darunter Seitenpunkte (ab Zeile 2127, kurz nach dem Wischen mit Hintergrund ab 2117) und Dock
const EDGE = 1 // äußerste Pixelspalte links und rechts: kurz nach dem Wischen abweichend, nie Teil eines Icons
const FADE_TOP = 60 // Zeilen Übergang ab CUT, nur Hintergrund: die erste Icon-Reihe beginnt frühestens bei Zeile 264
const FADE_BOTTOM = 30 // Zeilen Übergang vor GRID_BOTTOM: Namen der untersten Reihe enden bei ca. 2082 (hochgerechnet aus Zeile 1 und 3)
const DIFF = 24 // Summe |ΔR|+|ΔG|+|ΔB|, ab der ein Pixel als geändert gilt
const PAD = 20 // Rand um den Icon-Ausschnitt für Claude
const BATCH = 20 // Ausschnitte je Erkennungs-Aufruf: jeder claude-Aufruf kostet 2–3k Token Grundlast, darum sammeln
const MODEL_RECOGNIZE_APP = 'sonnet' // Alias (fable, opus, sonnet, haiku) oder volle Model-ID
const EFFORT_RECOGNIZE_APP = 'medium' // low, medium, high, xhigh, max
const MODEL_RETRY = 'opus' // Nachfrage bei leerem Titel: Sonnet bleibt bei mehrdeutigen Namen („Tasks“) auch einzeln leer, Opus nicht
const EFFORT_RETRY = 'medium'
const MODEL_LABEL = 'opus' // Alias (fable, opus, sonnet, haiku) oder volle Model-ID
const EFFORT_LABEL = 'high' // low, medium, high, xhigh, max

const RECOGNIZE_SCHEMA = {
    type: 'object',
    properties: {
        apps: {
            type: 'array',
            items: {
                type: 'object',
                properties: { nr: { type: 'integer' }, title: { type: 'string' } },
                required: ['nr', 'title'],
                additionalProperties: false,
            },
        },
    },
    required: ['apps'],
    additionalProperties: false,
}

const LABEL_SCHEMA = {
    type: 'object',
    properties: {
        title: { type: 'string' },
        file: { type: 'string' },
        keywords: { type: 'array', items: { type: 'string' } },
    },
    required: ['title', 'file', 'keywords'],
    additionalProperties: false,
}

// names: Titel der App-Store-Screenshots. Der Name unter dem Icon weicht oft davon ab („Chat“ = „Google Chat“),
// darum wählt Claude aus der Liste – sonst würde die App neu beschriftet statt die recherchierten Metadaten zu nutzen.
const recognizePrompt = (
    names
) => `Jedes Bild ist ein Ausschnitt aus einem iPhone-Homescreen und zeigt genau ein App-Icon mit dem App-Namen darunter. Vor jedem Bild steht „Bild N:“.

Nenne für jedes Bild (nr = N) den Namen der App.

Ist die App eine der bekannten Apps unten, gib genau den Namen aus der Liste zurück, auch wenn der Name unter dem Icon anders lautet oder gekürzt ist („Chat“ → „Google Chat“, „Viber“ → „Rakuten Viber“, „Outlook“ → „Microsoft Outlook“, „Pass&Docs“ → „Kaspersky Passwords & Docs“). Das gilt nur, wenn Icon und Name sicher dieselbe App zeigen. Ein ähnlicher Name oder derselbe Hersteller reicht nicht: „Grok Build“ ist nicht „Grok“, „Microsoft Authenticator“ ist nicht „Google Authenticator“.

Steht die App nicht in der Liste, nenne ihren Namen, wie sie in der App oder im App Store heißt, in üblicher Schreibweise („ABOUT YOU“, „Pokémon GO“, „PSG Official“).

Erkennst du eine App nicht sicher, rate nicht und gib für sie einen leeren Titel zurück.

Antworte nur mit dem strukturierten Ergebnis.

Bekannte Apps:
${names.join('\n')}`

// Feste Regeln als System-Prompt, für alle Apps gleich (Cache).
const LABEL_PROMPT = `Du beschriftest Screenshots eines iPhone-Homescreens. Das Bild zeigt das App-Icon mit dem Namen darunter, dazu bekommst du den erkannten App-Namen. Liefere nach den Regeln unten:

- title: der Name der App (Abschnitt 1).
- file: der kurze, gängige Markenname für den Dateinamen. Meist der Titel mit Bindestrichen statt Leerzeichen. Zusätze wie „Mein“, „Meine“, „App“, „Mobile“, „Workplace“ und Untertitel entfallen, wenn sie nicht zum Namen gehören („Meine AOK“ → „AOK“, „DAK App“ → „DAK“, „Steam Mobile“ → „Steam“, „Zoom Workplace“ → „Zoom“, aber „Meine-Apotheke“). Die Schreibweise der Marke bleibt („easyApotheke“, „HORNBACH“, „NordVPN“), Umlaute bleiben. Punkte in Vereinsnamen und Abkürzungen entfallen („1-FC-Köln“, „FC-St-Pauli“), Domains und die Zeichen + und & bleiben („Booking.com“, „Disney+“, „H&M“). Kein Unterstrich.
- keywords: die Stichwörter (Abschnitte 2 und 3). Du hast keine Websuche.

Erkennst du die App nicht sicher, lass alle Felder leer.

Antworte nur mit dem strukturierten Ergebnis.

${RULES}`

// ---------------------------------------------------------------- Hilfsfunktionen

// input wird auf stdin geschrieben, sonst stdin "ignore".
function run(cmd, argv, input) {
    return new Promise((resolve, reject) => {
        const p = spawn(cmd, argv, { stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] })
        if (input !== undefined) p.stdin.end(input)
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

// macOS-Systemsound (/System/Library/Sounds). Fehler egal, Sound ist nur Hinweis.
function playSound(name) {
    if (process.platform !== 'darwin') return Promise.resolve()
    return run('afplay', [`/System/Library/Sounds/${name}.aiff`]).catch(() => {})
}

const noData = (msg) => Object.assign(new Error(msg), { noData: true })
const key = (s) => s.normalize('NFC').toLowerCase()
const RAW = { raw: { width: W, height: H, channels: 4 } }

async function load(file) {
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    if (info.width !== W || info.height !== H || info.channels !== 4) throw new Error(`${path.basename(file)} ist ${info.width}×${info.height}, erwartet ${W}×${H}`)
    return data
}

function meanDiff(a, b) {
    let s = 0
    for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i])
    return s / a.length
}

// Gemessen: ca. 2–7 zur passenden Base, ca. 115 zur anderen.
function pickMode(diffs) {
    const [[mode, best], [, other]] = Object.entries(diffs).sort((a, b) => a[1] - b[1])
    if (best > 15 || other < 40) throw new Error(`Hintergrund passt zu keiner Base eindeutig (Abweichung ${JSON.stringify(diffs)})`)
    return mode
}

// Bereich aller geänderten Pixel zwischen Kopfzeile und Seitenpunkten – Dock und Seitenpunkte liegen außerhalb.
function findIcon(img, base) {
    let x0 = W,
        y0 = H,
        x1 = -1,
        y1 = -1
    for (let y = CUT; y < GRID_BOTTOM; y++) {
        for (let x = EDGE; x < W - EDGE; x++) {
            const i = (y * W + x) * 4
            if (Math.abs(img[i] - base[i]) + Math.abs(img[i + 1] - base[i + 1]) + Math.abs(img[i + 2] - base[i + 2]) <= DIFF) continue
            if (x < x0) x0 = x
            if (x > x1) x1 = x
            if (y < y0) y0 = y
            if (y > y1) y1 = y
        }
    }
    if (x1 < 0) throw new Error('kein App-Icon außerhalb des Docks gefunden')
    // Icon mit Name: ca. 192×270 px; eine Spalte ist 301 px breit
    if (x1 - x0 >= W / 4 || y1 - y0 >= 400) throw new Error(`mehr als ein App-Icon oder ein Widget (Bereich x ${x0}–${x1}, y ${y0}–${y1})`)
    return { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }
}

// Die Bases sind im Hintergrund pixelgleich mit den meisten Screenshots, aber nicht mit allen: Gut 10 % der Dark-Screenshots,
// fast die Hälfte bei Top-Left, haben ein anderes Rauschmuster (±1). Eine harte Kante quer übers Bild ist am Mac unsichtbar,
// auf dem iPhone-OLED fotografiert aber deutlich (so bei den alten 16-bit-Bases). Darum Übergang statt Naht: von Zeile
// from (nur Base) bis to (nur Original) nimmt jedes Pixel zufällig Base oder Original. Mitteln ginge nicht: Die Werte
// unterscheiden sich um 1, gerundet entstünde die Kante wieder in einer Zeile.
function fade(out, base, from, to) {
    const n = Math.abs(to - from)
    for (let k = 0; k < n; k++) {
        const y = from < to ? from + k : from - 1 - k
        const p = (k + 0.5) / n // Anteil Original
        for (let i = y * W * 4; i < (y + 1) * W * 4; i += 4) if (Math.random() >= p) base.copy(out, i, i, i + 4)
    }
}

// Raster 4×6, grob benannt: Zeilen 1–2 Top, 3–4 Middle, 5–6 Bottom; Spalte 1 Left, 2–3 Center, 4 Right.
// shortcut: Zeilen als Drittel von CUT..GRID_BOTTOM, nur an Zeile 1 gemessen; nachmessen, sobald Screenshots aus Zeile 2–6 da sind.
const COLS = ['Left', 'Center', 'Center', 'Right']
const ROWS = ['Top', 'Middle', 'Bottom']
function position({ left, top, width, height }) {
    const col = COLS[Math.floor((left + width / 2) / (W / 4))]
    const row = ROWS[Math.floor((top + height / 2 - CUT) / ((GRID_BOTTOM - CUT) / 3))]
    return `${row}-${col}`
}

// Bilder gehen inline per stream-json mit, ohne Read-Tool (wie in tagger.mjs).
async function askClaude(system, schema, content, model, effort) {
    const msg = { type: 'user', message: { role: 'user', content } }
    const out = await run(
        'claude',
        [
            '-p',
            '--input-format',
            'stream-json',
            '--output-format',
            'stream-json',
            '--verbose', // von der CLI für stream-json-Ausgabe verlangt
            '--system-prompt',
            system,
            '--safe-mode', // keine Hooks/Plugins/CLAUDE.md des Nutzers – sauberer Output
            '--no-session-persistence',
            '--model',
            model,
            '--effort',
            effort,
            '--tools',
            '',
            '--json-schema',
            JSON.stringify(schema),
        ],
        JSON.stringify(msg) + '\n'
    )
    const res = out
        .toString()
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l))
        .findLast((e) => e.type === 'result')
    if (!res) throw new Error('claude: kein Ergebnis in der Ausgabe')
    if (res.is_error) throw new Error(`claude: ${res.result}`)
    return res.structured_output
}

const image = (jpeg) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } })

async function recognize(jpegs, names, model, effort) {
    const content = jpegs.flatMap((j, i) => [{ type: 'text', text: `Bild ${i + 1}:` }, image(j)])
    return parseTitles(await askClaude(recognizePrompt(names), RECOGNIZE_SCHEMA, content, model, effort), jpegs.length)
}

// Vertrauensgrenze: Titel je Bildnummer. Fehlende, ungültige oder doppelte Nummern ergeben '' (Datei bleibt in Neu).
function parseTitles(r, n) {
    const titles = Array(n).fill('')
    const seen = new Set()
    const dup = new Set()
    for (const a of Array.isArray(r?.apps) ? r.apps : []) {
        const i = a?.nr - 1
        if (!Number.isInteger(i) || i < 0 || i >= n || typeof a.title !== 'string') continue
        if (seen.has(i)) dup.add(i)
        seen.add(i)
        titles[i] = a.title.normalize('NFC').trim()
    }
    for (const i of dup) titles[i] = ''
    return titles
}

async function describe(title, jpeg) {
    return validate(await askClaude(LABEL_PROMPT, LABEL_SCHEMA, [image(jpeg), { type: 'text', text: `Erkannter App-Name: ${title}` }], MODEL_LABEL, EFFORT_LABEL))
}

// Dateiname: Leerzeichen zu Bindestrich, nur Buchstaben, Ziffern und - . + & (kein _ – das trennt die Namensteile).
function stem(s) {
    return s
        .normalize('NFC')
        .trim()
        .replace(/\.+(?=\s|$)/g, '') // „1. FC Köln“ → „1 FC Köln“, Domains wie „Booking.com“ bleiben
        .replace(/\s+/g, '-')
        .replace(/[^\p{L}\p{N}.+&-]/gu, '')
        .replace(/-{2,}/g, '-')
        .replace(/^[-.]+|-+$/g, '')
}

// Stichwörter mit Apostroph bekommen direkt dahinter dieselbe Schreibweise ohne Apostroph, damit auch die Suche
// ohne Apostroph trifft (skills/beschriftung.md): McDonald's -> McDonald's, McDonalds. Titel und Headline bleiben unverändert.
const APOSTROPHE = /['’‘ʼ`´]/g
function addApostropheVariants(keywords) {
    const norm = (s) => s.toLowerCase().replace(/[\s_-]+/g, '')
    const seen = new Set(keywords.map(norm))
    const out = []
    for (const k of keywords) {
        out.push(k)
        const v = k
            .replace(APOSTROPHE, '')
            .replace(/\s{2,}/g, ' ')
            .trim()
        if (v && v !== k && !seen.has(norm(v))) {
            out.push(v)
            seen.add(norm(v))
        }
    }
    return out
}
assert.deepEqual(addApostropheVariants(["McDonald's", 'Domino’s Pizza', "Women's Fashion", "Dunkin'", 'Fast Food']), [
    "McDonald's",
    'McDonalds',
    'Domino’s Pizza',
    'Dominos Pizza',
    "Women's Fashion",
    'Womens Fashion',
    "Dunkin'",
    'Dunkin',
    'Fast Food',
])
assert.deepEqual(addApostropheVariants(["McDonald's", 'mcdonalds']), ["McDonald's", 'mcdonalds'])

// Vertrauensgrenze: nur sauberes Ergebnis wird geschrieben.
function validate(r) {
    const str = (v) => (typeof v === 'string' ? v.normalize('NFC').trim() : '')
    const title = str(r?.title)
    const file = stem(str(r?.file))
    // Schreibvarianten (Bindestrich/Leerzeichen/Groß-klein) zusammenfassen, Bindestrich-Variante gewinnt.
    const byKey = new Map()
    for (const k of [title, ...(Array.isArray(r?.keywords) ? r.keywords : [])]) {
        const kw = str(k).replace(/\s*,\s*/g, ' ')
        if (!kw || /^(app|apps|icon|logo|website|internetseite)$/i.test(kw)) continue
        const key = kw.toLowerCase().replace(/[\s_-]+/g, '')
        const prev = byKey.get(key)
        if (prev === undefined || (!prev.includes('-') && kw.includes('-'))) byKey.set(key, kw)
    }
    const keywords = addApostropheVariants([...byKey.values()])
    if (!title || !file || keywords.length < 2) throw noData(`App nicht beschriftet: ${JSON.stringify(r)}`)
    return { title, file, keywords }
}

// Vorhandene Metadaten: frühere Läufe (Apps), dann die App-Store-Screenshots (Firmennamen dort recherchiert, haben Vorrang).
// Dieselbe App bekommt so dieselben Stichwörter und denselben Dateinamen – ohne Claude-Aufruf.
// known: exakter Titel. alias: nur App Store, lockerer Schlüssel aus Titel und Dateiname („WEB.DE“, „Viber“ → Rakuten Viber).
// Passt ein lockerer Schlüssel zu zwei Apps („KRISENKOMPASS Gemeinde/Stadt“, „Krisen Kompass“), gilt er nicht (null).
// names: App-Store-Titel für die Erkennung. Apps bleibt außen vor, sonst halten sich falsche Titel früherer Läufe.
async function loadKnown() {
    const dirs = []
    for (const d of [OUT, ...STORE]) if ((await fs.readdir(d)).some((f) => /\.png$/i.test(f))) dirs.push(d)
    const known = new Map()
    const alias = new Map()
    const names = new Set()
    if (!dirs.length) return { known, alias, names: [] }
    const rows = JSON.parse((await run('exiftool', ['-j', '-ext', 'png', '-XMP-photoshop:Headline', '-XMP-dc:Subject', ...dirs])).toString())
    for (const r of rows) {
        if (!r.Headline) continue
        const fromOut = path.dirname(r.SourceFile) === OUT
        const base = path.basename(r.SourceFile, path.extname(r.SourceFile))
        const file = stem(fromOut ? base.split('_')[0] : base)
        const source = path.relative(path.join(ROOT, '..'), r.SourceFile)
        const meta = { title: String(r.Headline), file, keywords: addApostropheVariants([r.Subject ?? []].flat().map(String)), source }
        known.set(key(meta.title), meta)
        if (fromOut) continue
        names.add(meta.title)
        for (const k of [loose(meta.title), loose(base)]) {
            if (!k) continue
            const prev = alias.get(k)
            alias.set(k, prev === undefined || prev?.title === meta.title ? meta : null)
        }
    }
    return { known, alias, names: [...names].sort((a, b) => a.localeCompare(b, 'de')) }
}

// Groß-klein, Akzente, Leer- und Satzzeichen egal: „WEB.DE“ = „web de“ = „WEB-DE“.
const loose = (s) =>
    s
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]/gu, '')

// Liest die vier Felder zurück. String(): exiftool -j liefert Zahlen-Strings als Zahl.
async function readMeta(file) {
    const [r] = JSON.parse((await run('exiftool', ['-j', '-XMP-photoshop:Headline', '-XMP-dc:Title', '-XMP-dc:Description', '-XMP-dc:Subject', file])).toString())
    return { headline: String(r.Headline ?? ''), title: String(r.Title ?? ''), description: String(r.Description ?? ''), keywords: [r.Subject ?? []].flat().map(String) }
}

// Self-Check bei jedem Start.
assert.equal(pickMode({ Dark: 2.3, Light: 115.7 }), 'Dark')
assert.equal(pickMode({ Dark: 115.2, Light: 6.4 }), 'Light')
assert.throws(() => pickMode({ Dark: 30, Light: 40 }))
assert.equal(position({ left: 91, top: 271, width: 192, height: 271 }), 'Top-Left') // gemessen
assert.equal(position({ left: 368, top: 1180, width: 192, height: 271 }), 'Middle-Center')
assert.equal(position({ left: 646, top: 271, width: 192, height: 271 }), 'Top-Center')
assert.equal(position({ left: 923, top: 1780, width: 192, height: 271 }), 'Bottom-Right')
{
    // Original 10, Base 0: Übergang nur in den Zeilen 2–21 bzw. 31–40, nach unten bzw. oben Richtung Original
    const rowMean = (b, y) => b.subarray(y * W * 4, (y + 1) * W * 4).reduce((s, v) => s + v, 0) / (W * 4)
    const out = Buffer.alloc(W * 4 * 42, 10)
    fade(out, Buffer.alloc(out.length), 2, 22)
    fade(out, Buffer.alloc(out.length), 41, 31)
    assert.deepEqual(
        [1, 22, 30, 41].map((y) => rowMean(out, y)),
        [10, 10, 10, 10]
    )
    assert.ok(rowMean(out, 2) < 1 && rowMean(out, 11) > 3 && rowMean(out, 11) < 7 && rowMean(out, 21) > 9)
    assert.ok(rowMean(out, 40) < 1 && rowMean(out, 31) > 9)
}
assert.equal(stem(' Pokémon GO '), 'Pokémon-GO')
assert.equal(stem('1. FC Köln'), '1-FC-Köln')
assert.equal(stem('Disney+'), 'Disney+')
assert.equal(stem('a_b/c'), 'abc')
assert.equal(loose('WEB.DE'), loose('web-de'))
assert.equal(loose(' Pokémon GO'), 'pokemongo')
assert.notEqual(loose('Grok Build'), loose('Grok'))
assert.deepEqual(parseTitles({ apps: [{ nr: 2, title: ' B ' }, { nr: 1, title: 'A' }, { nr: 1, title: 'X' }, { nr: 9, title: 'Z' }, { nr: 3 }] }, 3), ['', 'B', ''])
assert.deepEqual(parseTitles(undefined, 2), ['', ''])
assert.deepEqual(validate({ title: 'X', file: 'X Y', keywords: ['App', 'X Inc, Ltd', 'Online Shop', 'Online-Shop', 'online shop', 'Website'] }), {
    title: 'X',
    file: 'X-Y',
    keywords: ['X', 'X Inc Ltd', 'Online-Shop'],
})
assert.throws(() => validate({ title: '', file: '', keywords: [] }))
assert.throws(() => validate(undefined))
assert.deepEqual(validate({ title: "McDonald's", file: 'McDonalds', keywords: ["McDonald's Corporation", 'Fast Food'] }).keywords, [
    "McDonald's",
    'McDonalds',
    "McDonald's Corporation",
    'McDonalds Corporation',
    'Fast Food',
])

// ---------------------------------------------------------------- Ablauf

// Schritt 1, ohne Claude. Behält nur den kleinen Ausschnitt, nicht das ganze Bild (12 MB je Screenshot).
async function prepare(file, bases) {
    const img = await load(path.join(IN, file))
    const mode = pickMode(Object.fromEntries(Object.entries(bases).map(([m, b]) => [m, meanDiff(img, b)])))
    const box = findIcon(img, bases[mode])
    const left = Math.max(0, box.left - PAD)
    const top = Math.max(0, box.top - PAD)
    const crop = { left, top, width: Math.min(W, box.left + box.width + PAD) - left, height: Math.min(H, box.top + box.height + PAD) - top }
    return { file, mode, pos: position(box), jpeg: await sharp(img, RAW).extract(crop).jpeg({ quality: 90 }).toBuffer() }
}

// Schritt 4: Kopfzeile, Seitenpunkte und Dock ersetzen, schreiben, prüfen, nach Apps verschieben, Original unbearbeitet
// nach Backups, Original löschen.
async function write({ file, mode, pos }, meta, bases) {
    const src = path.join(IN, file)
    const name = `${meta.file}_${pos}_${mode}.png`
    for (const dir of [OUT, BAK]) if ((await fs.readdir(dir)).some((f) => key(f) === key(name))) throw new Error(`${path.basename(dir)}/${name} gibt es schon`)

    const orig = await load(src)
    const out = Buffer.from(orig)
    bases[mode].copy(out, 0, 0, CUT * W * 4)
    bases[mode].copy(out, GRID_BOTTOM * W * 4, GRID_BOTTOM * W * 4) // Seitenpunkte und Dock
    for (let y = CUT; y < GRID_BOTTOM; y++) {
        bases[mode].copy(out, y * W * 4, y * W * 4, (y * W + EDGE) * 4) // Randspalten
        bases[mode].copy(out, ((y + 1) * W - EDGE) * 4, ((y + 1) * W - EDGE) * 4, (y + 1) * W * 4)
    }
    fade(out, bases[mode], CUT, CUT + FADE_TOP)
    fade(out, bases[mode], GRID_BOTTOM, GRID_BOTTOM - FADE_BOTTOM)

    const tags = [`-XMP-photoshop:Headline=${meta.title}`, `-XMP-dc:Title=${meta.title}`, `-XMP-dc:Description=${meta.title}`, ...meta.keywords.map((k) => `-XMP-dc:Subject=${k}`)]
    const { mtime } = await fs.stat(src)
    const tmp = path.join(IN, `.tmp-${name}`) // Punkt: wird beim nächsten Lauf nicht als neuer Screenshot gelesen
    const tmpBak = path.join(IN, `.tmp-bak-${name}`)
    try {
        await sharp(out, RAW).png().toFile(tmp)
        await run('exiftool', [
            '-overwrite_original',
            '-m',
            '-tagsFromFile', // sharp verwirft die Metadaten des Originals (z. B. UserComment „Screenshot“)
            src,
            '-XMP:all', // nur XMP: ein neuer EXIF-Block bekäme erfundene Pflichtfelder (ColorSpace=Uncalibrated); EXIF ist bei Screenshots nur Orientation normal
            '--XMP-dc:all',
            '--XMP-photoshop:Headline',
            ...tags,
            tmp,
        ])
        await fs.copyFile(src, tmpBak) // Backup: Datei des Originals unverändert, exiftool ergänzt nur XMP
        await run('exiftool', ['-overwrite_original', '-m', ...tags, tmpBak])

        for (const [f, px] of [
            [tmp, out],
            [tmpBak, orig],
        ]) {
            await fs.utimes(f, new Date(), mtime) // Aufnahmezeit steht sonst nirgends
            assert.ok((await load(f)).equals(px), 'Pixel der geschriebenen Datei weichen ab')
            assert.deepEqual(await readMeta(f), { headline: meta.title, title: meta.title, description: meta.title, keywords: meta.keywords })
        }

        // link statt rename: rename würde eine vorhandene Datei still überschreiben
        await fs.link(tmp, path.join(OUT, name))
        await fs.link(tmpBak, path.join(BAK, name))
    } finally {
        await fs.rm(tmp, { force: true })
        await fs.rm(tmpBak, { force: true })
    }
    await fs.unlink(src)
    return name
}

async function main() {
    const bases = {}
    for (const [mode, f] of Object.entries(BASES)) bases[mode] = await load(path.join(ROOT, f))
    await fs.mkdir(OUT, { recursive: true })
    await fs.mkdir(BAK, { recursive: true })

    const files = (await fs.readdir(IN)).filter((f) => /^[^.].*\.png$/i.test(f)).sort()
    if (!files.length) return console.log(`Keine PNGs in ${IN}`)
    const { known, alias, names } = await loadKnown()
    const lookup = (title) => known.get(key(title)) ?? alias.get(loose(title)) ?? undefined

    const failed = []
    const fail = (file, e) => {
        failed.push(file)
        console.error(`${file}\n  FEHLER: ${e.message}`)
        if (e.noData) playSound('Basso') // nicht awaiten, es geht sofort weiter
    }

    const items = []
    for (const file of files) {
        try {
            items.push(await prepare(file, bases))
        } catch (e) {
            fail(file, e)
        }
    }

    const recognizeAll = async (list, size, model, effort, label) => {
        for (let i = 0; i < list.length; i += size) {
            const batch = list.slice(i, i + size)
            console.log(`${label}: ${i + 1}–${i + batch.length} von ${list.length}`)
            try {
                const titles = await recognize(
                    batch.map((it) => it.jpeg),
                    names,
                    model,
                    effort
                )
                batch.forEach((it, j) => (it.title = titles[j]))
            } catch (e) {
                for (const it of batch) {
                    it.title = undefined // Datei bleibt in Neu
                    fail(it.file, e)
                }
            }
        }
    }
    await recognizeAll(items, BATCH, MODEL_RECOGNIZE_APP, EFFORT_RECOGNIZE_APP, 'Erkennen')
    // Leere Titel: Aussetzer im großen Stapel oder mehrdeutiger Name („Tasks“). Einmal einzeln mit dem stärkeren Modell nachfragen.
    await recognizeAll(
        items.filter((it) => it.title === ''),
        1,
        MODEL_RETRY,
        EFFORT_RETRY,
        'Erneut erkennen'
    )

    for (const it of items) {
        if (it.title === undefined) continue
        try {
            if (!it.title) throw noData('App nicht erkannt')
            let meta = lookup(it.title)
            if (!meta) {
                const found = await describe(it.title, it.jpeg)
                meta = lookup(found.title) ?? { ...found, source: 'neu beschriftet' }
                known.set(key(it.title), meta)
                known.set(key(meta.title), meta)
                console.log(`Beschriftet: ${meta.title}\n  ${meta.keywords.join(', ')}`)
            }
            console.log(`${it.file} → Apps/${await write(it, meta, bases)} (${meta.source})`)
        } catch (e) {
            fail(it.file, e)
        }
    }

    console.log(`\nFertig: ${files.length - failed.length} ok, ${failed.length} Fehler.`)
    if (failed.length) {
        console.log(failed.map((f) => `  ${f}`).join('\n'))
        process.exitCode = 1
    }
}

main().catch((e) => {
    console.error(e.message)
    process.exit(1)
})

