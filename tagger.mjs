#!/usr/bin/env node
// tagger.mjs
//
// Geht über alle CR3-, JPG- und PNG-Dateien eines Ordners (samt Unterordnern), erzeugt
// ein Thumbnail (sharp; bei CR3 aus der eingebetteten Vorschau), lässt Claude (claude CLI) die
// abgebildete App/Firma erkennen und schreibt die neue Caption und Keywords per
// exiftool in die Bilddatei und – falls vorhanden – in die XMP-Sidecar-Datei.
//
// Vorhandene Titel/Beschreibung/Keywords aus Bild und XMP gehen als Hinweis in den Prompt.
//
// Voraussetzungen: Node.js 20+, exiftool (brew install exiftool), claude CLI (eingeloggt).
//
// Aufruf:
//   node tagger.mjs <ordner>
//   z. B. node tagger.mjs ingest

import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { parseArgs } from 'node:util'
import assert from 'node:assert/strict'
import sharp from 'sharp'

const { positionals } = parseArgs({ allowPositionals: true })
if (!positionals[0]) {
    console.error('Aufruf: node tagger.mjs <ordner>')
    process.exit(1)
}
const DIR = path.resolve(positionals[0])
const THUMB_EDGE = 920
const MODEL = 'sonnet' // Alias (fable, opus, sonnet, haiku) oder volle Model-ID
const EFFORT = 'medium' // low, medium, high, xhigh, max

const SCHEMA = {
    type: 'object',
    properties: {
        company: { type: 'string' },
        caption: { type: 'string' },
        keywords: { type: 'array', items: { type: 'string' } },
    },
    required: ['company', 'caption', 'keywords'],
    additionalProperties: false,
}

// ---------------------------------------------------------------- Hilfsfunktionen

// input wird auf stdin geschrieben, sonst stdin "ignore". stdout als Buffer (Vorschau-JPEG ist binär).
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

// EXIF-Orientation (numerisch) -> Drehwinkel für sharp. Die eingebettete Vorschau ist ungedreht.
const ROTATE = { 3: 180, 6: 90, 8: 270 }

async function makeThumb(file) {
    let img
    if (/\.cr3$/i.test(file)) {
        let jpg = await run('exiftool', ['-b', '-PreviewImage', file])
        if (!jpg.length) jpg = await run('exiftool', ['-b', '-JpgFromRaw', file])
        if (!jpg.length) throw new Error('keine eingebettete Vorschau gefunden')
        const [{ Orientation } = {}] = JSON.parse((await run('exiftool', ['-j', '-n', '-Orientation', file])).toString())
        img = sharp(jpg).rotate(ROTATE[Orientation] ?? 0)
    } else img = sharp(file).rotate() // JPG/PNG: rotate() ohne Winkel dreht nach EXIF-Orientation
    return img
        .flatten({ background: '#ffffff' }) // PNG-Transparenz sonst schwarz im JPEG
        .resize(THUMB_EDGE, THUMB_EDGE, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 85 })
        .toBuffer()
}

async function readMeta(files) {
    const rows = JSON.parse((await run('exiftool', ['-j', '-XMP-dc:Title', '-XMP-dc:Description', '-XMP-dc:Subject', ...files])).toString())
    const lines = []
    for (const r of rows) {
        const kw = [r.Subject].flat().filter(Boolean).join(', ')
        const parts = [r.Title && `Titel: ${r.Title}`, r.Description && `Beschreibung: ${r.Description}`, kw && `Keywords: ${kw}`].filter(Boolean)
        if (parts.length) lines.push(`${path.basename(r.SourceFile)}: ${parts.join(' | ')}`)
    }
    return lines.join('\n')
}

// Gemeinsame Beschriftungsregeln aller Scripts und Skills, ohne YAML-Kopf.
const RULES = (await fs.readFile(new URL('./skills/beschriftung.md', import.meta.url), 'utf8')).replace(/^---\n[\s\S]*?\n---\n/, '')

// Feste Regeln als System-Prompt: ersetzt den langen Claude-Code-Prompt und ist für alle Bilder gleich (Cache).
const SYSTEM_PROMPT = `Du verschlagwortest Fotos für eine Bildagentur (redaktionelle Nutzung). Jedes Foto zeigt einen Bildschirm, ein Gerät oder ein Objekt mit dem Logo einer oder mehrerer Apps, Marken oder Firmen.

Erkenne alle Apps, Marken und Firmen auf dem Bild und liefere nach den Regeln unten:
- company: die Firma bzw. Firmen hinter den erkannten Marken
- caption: der Name bzw. die Namen (Abschnitt 1)
- keywords: die Stichwörter für jede erkannte Marke (Abschnitte 2 und 3). Du hast keine Websuche.

Erkennst du ein Logo nicht sicher, rate nicht. Lass caption und keywords dann leer.

Antworte nur mit dem strukturierten Ergebnis.

${RULES}`

function buildPrompt(existing) {
    return existing
        ? `Vorhandene Metadaten dieser Datei (kann ein Dateiname wie "apple-11-dark" oder veraltet sein – nutze sie als Hinweis, aber vertraue dem Bild):\n${existing}`
        : 'Es gibt keine vorhandenen Metadaten.'
}

// Bild geht inline per stream-json mit, ohne Read-Tool: spart einen Turn und den Tool-Overhead.
async function askClaude(thumb, existing) {
    const msg = {
        type: 'user',
        message: {
            role: 'user',
            content: [
                { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: thumb.toString('base64') } },
                { type: 'text', text: buildPrompt(existing) },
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

// Stichwörter mit Apostroph bekommen direkt dahinter dieselbe Schreibweise ohne Apostroph, damit auch die Suche
// ohne Apostroph trifft (skills/beschriftung.md): McDonald's -> McDonald's, McDonalds. Titel und Headline bleiben unverändert.
const APOSTROPHE = /['’‘ʼ`´]/g
function addApostropheVariants(keywords) {
    const norm = (s) => s.toLowerCase().replace(/[\s_-]+/g, '')
    const seen = new Set(keywords.map(norm))
    const out = []
    for (const k of keywords) {
        out.push(k)
        const v = k.replace(APOSTROPHE, '').replace(/\s{2,}/g, ' ').trim()
        if (v && v !== k && !seen.has(norm(v))) {
            out.push(v)
            seen.add(norm(v))
        }
    }
    return out
}
assert.deepEqual(addApostropheVariants(["McDonald's", 'Domino’s Pizza', "Women's Fashion", 'Dunkin\'', 'Fast Food']), [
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
    const caption = typeof r?.caption === 'string' ? r.caption.trim() : ''
    // Schreibvarianten (Bindestrich/Leerzeichen/Groß-klein) zusammenfassen, Bindestrich-Variante gewinnt.
    const byKey = new Map()
    for (const k of Array.isArray(r?.keywords) ? r.keywords : []) {
        if (typeof k !== 'string' || !k.trim()) continue
        const kw = k.trim()
        const key = kw.toLowerCase().replace(/[\s-]+/g, '')
        const prev = byKey.get(key)
        if (prev === undefined || (!prev.includes('-') && kw.includes('-'))) byKey.set(key, kw)
    }
    const keywords = addApostropheVariants([...byKey.values()])
    if (!caption) throw Object.assign(new Error(`leere Caption von Claude: ${JSON.stringify(r)}`), { noData: true })
    if (!keywords.length) throw Object.assign(new Error(`keine Keywords von Claude: ${JSON.stringify(r)}`), { noData: true })
    return { company: String(r.company ?? '').trim(), caption, keywords }
}

// Self-Check der Validierung bei jedem Start.
assert.deepEqual(validate({ company: 'X', caption: ' c ', keywords: [' a', 'a', 1, '', 'b'] }), {
    company: 'X',
    caption: 'c',
    keywords: ['a', 'b'],
})
assert.deepEqual(validate({ caption: 'c', keywords: ['Online Shop', 'Shopping-App', 'Online-Shop', 'shopping app', 'Social Media'] }).keywords, [
    'Online-Shop',
    'Shopping-App',
    'Social Media',
])
assert.throws(() => validate({ caption: ' ', keywords: ['a'] }))
assert.throws(() => validate({ caption: 'c', keywords: [] }))
assert.throws(() => validate(undefined))
assert.deepEqual(validate({ caption: "McDonald's", keywords: ["McDonald's", 'Fast Food'] }).keywords, ["McDonald's", 'McDonalds', 'Fast Food'])

async function writeMeta(files, { caption, keywords }) {
    await run('exiftool', [
        '-overwrite_original',
        '-m',
        `-XMP-photoshop:Headline=${caption}`,
        `-XMP-dc:Title=${caption}`,
        `-XMP-dc:Description=${caption}`,
        // '-XMP-dc:Subject=', // alte Keywords ersetzen statt anhängen
        ...keywords.map((k) => `-XMP-dc:Subject=${k}`),
        ...files,
    ])
}

// ---------------------------------------------------------------- Ablauf

async function main() {
    const all = (await fs.readdir(DIR, { recursive: true })).sort()
    const byLower = new Map(all.map((f) => [f.toLowerCase(), f]))
    const raws = all.filter((f) => /\.(cr3|jpe?g|png)$/i.test(f))
    if (!raws.length) throw new Error(`Keine CR3/JPG/PNG-Dateien in ${DIR}`)

    const failed = []
    for (const [i, rel] of raws.entries()) {
        const tag = `[${i + 1}/${raws.length}] ${rel}`
        try {
            const sidecar = byLower.get(rel.replace(/\.[^.]+$/, '.xmp').toLowerCase())
            const files = [rel, sidecar].filter(Boolean).map((f) => path.join(DIR, f))

            const meta = await askClaude(await makeThumb(files[0]), await readMeta(files))
            await writeMeta(files, meta)

            console.log(`${tag}\n  ${meta.company}: ${meta.caption}\n  ${meta.keywords.join(', ')}`)
        } catch (e) {
            failed.push(rel)
            console.error(`${tag}\n  FEHLER: ${e.message}`)
            if (e.noData) playSound('Basso') // nicht awaiten, nächste Datei startet sofort
        }
    }

    console.log(`\nFertig: ${raws.length - failed.length} ok, ${failed.length} Fehler.`)
    if (failed.length) {
        console.log(failed.map((f) => `  ${f}`).join('\n'))
        process.exitCode = 1
    }
}

main().catch((e) => {
    console.error(e.message)
    process.exit(1)
})

