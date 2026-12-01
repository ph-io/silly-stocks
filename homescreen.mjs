#!/usr/bin/env node
// homescreen.mjs
//
// Verarbeitet iPhone-Homescreen-Screenshots aus screenshots/Homescreen/Neu. Je Datei:
//   1. Dark- oder Light-Mode erkennen: Vergleich mit Base-Dark.PNG und Base-Light.PNG (gleiches Hintergrundbild).
//   2. Kopfzeile (Uhrzeit, Empfang, WLAN, Akku, Dynamic Island) durch die der passenden Base ersetzen.
//      Der Rest des Bildes bleibt pixelgleich.
//   3. Das App-Icon per Pixelvergleich mit der Base finden, ohne Dock und Seitenpunkte, und die Position
//      im groben 3×3-Raster bestimmen.
//   4. Nur den Ausschnitt mit Icon und Namen an Claude (claude CLI) schicken – so kann keine Dock-App
//      erkannt werden. Claude liefert Titel, Dateinamen und Stichwörter
//      (Regeln: skills/neue-screenshots.md und tagger.mjs). Gibt es die App schon in screenshots/App Store
//      ohne/mit Header (gleicher Titel), kommen Titel, Stichwörter und Dateiname von dort.
//   5. Als <App>_<Position>_<Dark|Light>.png mit Metadaten schreiben, prüfen, nach Apps verschieben
//      und erst dann das Original in Neu löschen.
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

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'screenshots/Homescreen')
const IN = path.join(ROOT, 'Neu')
const OUT = path.join(ROOT, 'Apps')
const BASES = { Dark: 'Base-Dark.PNG', Light: 'Base-Light.PNG' }
const STORE = ['App Store ohne Header', 'App Store mit Header'].map((d) => path.join(ROOT, '..', d))

const W = 1206
const H = 2622
const CUT = 200 // Kopfzeile endet bei Zeile 156 (Dynamic Island), die erste Icon-Reihe beginnt bei 271
const GRID_BOTTOM = 2120 // darunter Seitenpunkte (ab Zeile 2127) und Dock
const DIFF = 24 // Summe |ΔR|+|ΔG|+|ΔB|, ab der ein Pixel als geändert gilt
const PAD = 20 // Rand um den Icon-Ausschnitt für Claude
const MODEL = 'sonnet' // Alias (fable, opus, sonnet, haiku) oder volle Model-ID
const EFFORT = 'low' // low, medium, high, xhigh, max

const SCHEMA = {
    type: 'object',
    properties: {
        title: { type: 'string' },
        file: { type: 'string' },
        keywords: { type: 'array', items: { type: 'string' } },
    },
    required: ['title', 'file', 'keywords'],
    additionalProperties: false,
}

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

const RAW = { raw: { width: W, height: H, channels: 4 } }

async function load(file) {
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    if (info.width !== W || info.height !== H || info.channels !== 4)
        throw new Error(`${path.basename(file)} ist ${info.width}×${info.height}, erwartet ${W}×${H}`)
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
    let x0 = W, y0 = H, x1 = -1, y1 = -1
    for (let y = CUT; y < GRID_BOTTOM; y++) {
        for (let x = 0; x < W; x++) {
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

// Raster 4×6, grob benannt: Zeilen 1–2 Top, 3–4 Middle, 5–6 Bottom; Spalte 1 Left, 2–3 Center, 4 Right.
// shortcut: Zeilen als Drittel von CUT..GRID_BOTTOM, nur an Zeile 1 gemessen; nachmessen, sobald Screenshots aus Zeile 2–6 da sind.
const COLS = ['Left', 'Center', 'Center', 'Right']
const ROWS = ['Top', 'Middle', 'Bottom']
function position({ left, top, width, height }) {
    const col = COLS[Math.floor((left + width / 2) / (W / 4))]
    const row = ROWS[Math.floor((top + height / 2 - CUT) / ((GRID_BOTTOM - CUT) / 3))]
    return `${row}-${col}`
}

// Feste Regeln als System-Prompt (aus skills/neue-screenshots.md, Abschnitte 1–3), für alle Bilder gleich (Cache).
const SYSTEM_PROMPT = `Du verschlagwortest Screenshots für eine Bildagentur (redaktionelle Nutzung). Das Bild ist ein Ausschnitt aus einem iPhone-Homescreen und zeigt genau ein App-Icon mit dem App-Namen darunter. Erkenne die App.

1. title: der Name der App, wie sie in der App oder im App Store heißt, in üblicher Schreibweise („ABOUT YOU“, „Pokémon GO“, „PSG Official“, „VfL Wolfsburg to go“). Keine Beschreibung.
2. file: der kurze, gängige Markenname für den Dateinamen. Meist der Titel mit Bindestrichen statt Leerzeichen. Zusätze wie „Mein“, „Meine“, „App“, „Mobile“, „Workplace“ und Untertitel entfallen, wenn sie nicht zum Namen gehören („Meine AOK“ → „AOK“, „DAK App“ → „DAK“, „Steam Mobile“ → „Steam“, „Zoom Workplace“ → „Zoom“, aber „Meine-Apotheke“). Die Schreibweise der Marke bleibt („easyApotheke“, „HORNBACH“, „NordVPN“), Umlaute bleiben. Punkte in Vereinsnamen und Abkürzungen entfallen („1-FC-Köln“, „FC-St-Pauli“), Domains und die Zeichen + und & bleiben („Booking.com“, „Disney+“, „H&M“). Kein Unterstrich.
3. keywords, in dieser Reihenfolge:
   - der Titel
   - der offizielle Firmenname, falls er abweicht („ABOUT YOU SE & Co. KG“)
   - die Muttergesellschaft mit gängigem und offiziellem Namen, falls es eine gibt („Zalando“, „Zalando SE“). Bei einer sicheren Konzernkette dürfen die höheren Ebenen folgen (RTL+: RTL Deutschland, RTL Group, Bertelsmann).
   - 5 bis 10 allgemeine Begriffe für Branche oder Kategorie, auf Deutsch. Jedem folgt der englische Begriff, aber nur wenn es ein anderes Wort ist („Künstliche Intelligenz“, „Artificial Intelligence“). Unterscheidet er sich nur durch Bindestrich, Leerzeichen oder Schreibung, entfällt er.
   Regeln:
   - Keine Duplikate, verglichen ohne Leerzeichen, Bindestriche und Groß-/Kleinschreibung. „+“ zählt mit („Paramount+“ ist ein anderer Name als „Paramount“). Auch Abkürzungen sind Duplikate (nicht „FAZ“ und „F.A.Z.“; nicht „KI“ und „AI“ neben „Künstliche Intelligenz“).
   - Von Schreibvarianten nur die mit Bindestrich: „Online-Shop“, nicht zusätzlich „Online Shop“.
   - Kein Komma in einem Stichwort: „X Inc.“, nicht „X, Inc.“.
   - Nicht das einzelne Wort „App“, „Icon“ oder „Logo“, außer es gehört zum Namen. Zusammensetzungen wie „Shopping-App“, „Nachrichten-App“, „Dating-App“ sind erlaubt.
   - Streaming-Dienste bekommen zusätzlich „Streaming“, Online-Shops „Online-Shopping“.
   - Nur Firmennamen und Eigentümer, die du sicher kennst. Nach Übernahmen die aktuelle Muttergesellschaft. Keine Privatpersonen als Entwickler. Unsichere Rechtsformen und Konzernnamen weglassen.
   - Nichts zu Apple, iPhone, iOS, Homescreen, Dock oder Statusleiste – das ist nicht der Gegenstand.

Standardbegriffe je Kategorie (Deutsch=Englisch), damit die Dateien einheitlich bleiben:
- Fluggesellschaft: Fluggesellschaft=Airline; Luftfahrt=Aviation; Reisen=Travel; Flugbuchung=Flight Booking; Flugreisen=Air Travel
- Fußballverein: Fußballverein=Football Club; Fußball=Football; Bundesliga; Sportverein=Sports Club; Sport
- VPN: VPN; Virtuelles Privates Netzwerk=Virtual Private Network; Datenschutz=Privacy; Cybersicherheit=Cybersecurity; Online-Sicherheit=Online Security
- Krypto: Kryptowährung=Cryptocurrency; Kryptobörse=Crypto Exchange; Bitcoin; Handel=Trading; Finanzen=Finance
- Nachrichten: Nachrichten=News; Zeitung=Newspaper; Journalismus=Journalism; Medien=Media; Presse=Press; Nachrichten-App=News-App
- Wetten: Sportwetten=Sports Betting; Wettanbieter=Bookmaker; Glücksspiel=Gambling; Online-Wetten=Online Betting; Online-Casino; Wett-App
- Mobile Spiele: Mobiles Spiel=Mobile Game; Videospiel=Video Game; Multiplayer
- Online-Shop: Online-Shop; E-Commerce; Onlinehandel=Online Retail; Einzelhandel=Retail; Online-Shopping; Shopping-App
- Streaming: Video-Streaming; Streamingdienst=Streaming Service; Unterhaltung=Entertainment; Streaming
Feste Schreibweisen: Künstliche Intelligenz=Artificial Intelligence, Fußball=Football (nicht Soccer).

Beispiel: title „Netflix“, file „Netflix“, keywords: Netflix, Netflix Inc., Video-Streaming, Streamingdienst, Streaming Service, Unterhaltung, Entertainment, Filme, Movies, Serien, TV Series, Streaming

Erkennst du die App nicht sicher, rate nicht. Lass dann alle Felder leer.

Antworte nur mit dem strukturierten Ergebnis.`

// Bild geht inline per stream-json mit, ohne Read-Tool (wie in tagger.mjs).
async function askClaude(jpeg) {
    const msg = {
        type: 'user',
        message: {
            role: 'user',
            content: [
                { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } },
                { type: 'text', text: 'Welche App ist das?' },
            ],
        },
    }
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
            SYSTEM_PROMPT,
            '--safe-mode', // keine Hooks/Plugins/CLAUDE.md des Nutzers – sauberer Output
            '--no-session-persistence',
            '--model',
            MODEL,
            '--effort',
            EFFORT,
            '--tools',
            '',
            '--json-schema',
            JSON.stringify(SCHEMA),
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
    return validate(res.structured_output)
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

// Vertrauensgrenze: nur sauberes Ergebnis wird geschrieben.
function validate(r) {
    const str = (v) => (typeof v === 'string' ? v.normalize('NFC').trim() : '')
    const title = str(r?.title)
    const file = stem(str(r?.file))
    // Schreibvarianten (Bindestrich/Leerzeichen/Groß-klein) zusammenfassen, Bindestrich-Variante gewinnt.
    const byKey = new Map()
    for (const k of [title, ...(Array.isArray(r?.keywords) ? r.keywords : [])]) {
        const kw = str(k).replace(/\s*,\s*/g, ' ')
        if (!kw || /^(app|icon|logo)$/i.test(kw)) continue
        const key = kw.toLowerCase().replace(/[\s_-]+/g, '')
        const prev = byKey.get(key)
        if (prev === undefined || (!prev.includes('-') && kw.includes('-'))) byKey.set(key, kw)
    }
    const keywords = [...byKey.values()]
    if (!title || !file || keywords.length < 2)
        throw Object.assign(new Error(`App nicht erkannt: ${JSON.stringify(r)}`), { noData: true })
    return { title, file, keywords }
}

const key = (s) => s.normalize('NFC').toLowerCase()

// Geprüfte Metadaten der App-Store-Screenshots (Firmennamen recherchiert, skills/neue-screenshots.md Abschnitt 3).
// Dieselbe App bekommt so dieselben Stichwörter und denselben Dateinamen.
async function loadKnown() {
    const rows = JSON.parse((await run('exiftool', ['-j', '-ext', 'png', '-XMP-photoshop:Headline', '-XMP-dc:Subject', ...STORE])).toString())
    const known = new Map()
    for (const r of rows) {
        if (!r.Headline) continue
        const file = stem(path.basename(r.SourceFile, path.extname(r.SourceFile)))
        known.set(key(String(r.Headline)), { title: String(r.Headline), file, keywords: [r.Subject ?? []].flat().map(String), source: path.relative(path.join(ROOT, '..'), r.SourceFile) })
    }
    return known
}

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
assert.equal(stem(' Pokémon GO '), 'Pokémon-GO')
assert.equal(stem('1. FC Köln'), '1-FC-Köln')
assert.equal(stem('Disney+'), 'Disney+')
assert.equal(stem('a_b/c'), 'abc')
assert.deepEqual(validate({ title: 'X', file: 'X Y', keywords: ['App', 'X Inc, Ltd', 'Online Shop', 'Online-Shop', 'online shop', 'Logo'] }), {
    title: 'X',
    file: 'X-Y',
    keywords: ['X', 'X Inc Ltd', 'Online-Shop'],
})
assert.throws(() => validate({ title: '', file: '', keywords: [] }))
assert.throws(() => validate(undefined))

// ---------------------------------------------------------------- Ablauf

async function processFile(file, bases, known) {
    const src = path.join(IN, file)
    const img = await load(src)

    const mode = pickMode(Object.fromEntries(Object.entries(bases).map(([m, b]) => [m, meanDiff(img, b)])))
    const box = findIcon(img, bases[mode])
    const pos = position(box)

    const left = Math.max(0, box.left - PAD)
    const top = Math.max(0, box.top - PAD)
    const crop = { left, top, width: Math.min(W, box.left + box.width + PAD) - left, height: Math.min(H, box.top + box.height + PAD) - top }
    const found = await askClaude(await sharp(img, RAW).extract(crop).jpeg({ quality: 90 }).toBuffer())
    const meta = known.get(key(found.title)) ?? found

    const name = `${meta.file}_${pos}_${mode}.png`
    if ((await fs.readdir(OUT)).some((f) => key(f) === key(name))) throw new Error(`Apps/${name} gibt es schon`)

    // Kopfzeile ersetzen, Rest pixelgleich
    const out = Buffer.from(img)
    bases[mode].copy(out, 0, 0, CUT * W * 4)

    const tmp = path.join(IN, `.tmp-${name}`) // Punkt: wird beim nächsten Lauf nicht als neuer Screenshot gelesen
    const dest = path.join(OUT, name)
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
            `-XMP-photoshop:Headline=${meta.title}`,
            `-XMP-dc:Title=${meta.title}`,
            `-XMP-dc:Description=${meta.title}`,
            ...meta.keywords.map((k) => `-XMP-dc:Subject=${k}`),
            tmp,
        ])
        const { mtime } = await fs.stat(src)
        await fs.utimes(tmp, new Date(), mtime) // Aufnahmezeit steht sonst nirgends

        assert.ok((await load(tmp)).equals(out), 'Pixel der geschriebenen Datei weichen ab')
        assert.deepEqual(await readMeta(tmp), { headline: meta.title, title: meta.title, description: meta.title, keywords: meta.keywords })

        await fs.link(tmp, dest) // link statt rename: rename würde eine vorhandene Datei still überschreiben
    } finally {
        await fs.rm(tmp, { force: true })
    }
    await fs.unlink(src)
    return { name, mode, pos, ...meta }
}

async function main() {
    const bases = {}
    for (const [mode, f] of Object.entries(BASES)) bases[mode] = await load(path.join(ROOT, f))
    await fs.mkdir(OUT, { recursive: true })
    const known = await loadKnown()

    const files = (await fs.readdir(IN)).filter((f) => /^[^.].*\.png$/i.test(f)).sort()
    if (!files.length) return console.log(`Keine PNGs in ${IN}`)

    const failed = []
    for (const [i, file] of files.entries()) {
        const tag = `[${i + 1}/${files.length}] ${file}`
        try {
            const r = await processFile(file, bases, known)
            console.log(`${tag}\n  → Apps/${r.name}${r.source ? ` (Metadaten aus ${r.source})` : ''}\n  ${r.title}: ${r.keywords.join(', ')}`)
        } catch (e) {
            failed.push(file)
            console.error(`${tag}\n  FEHLER: ${e.message}`)
            if (e.noData) playSound('Basso') // nicht awaiten, nächste Datei startet sofort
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
