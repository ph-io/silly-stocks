#!/usr/bin/env node
// retag-sidecars.mjs
//
// Nachlauf für Aufnahmen von Screenshots: Schreibt Titel, Beschreibung, Headline und Stichwörter
// aus den Metadaten der Screenshots (XMP im PNG) in die XMP-Sidecars der Kameradateien.
// Die Sidecars werden per exiftool geändert, nicht neu geschrieben: Bewertung, Farbmarkierung,
// Entwicklungseinstellungen usw. bleiben erhalten.
//
// Zuordnung: photoshop:Headline der Sidecar = Dateiname des Screenshots ohne Endung (so schreibt
// es shooter.mjs). Gibt es den Namen mehrfach (z. B. McDonalds in "mit Header" und "ohne Header")
// und unterscheiden sich die Metadaten, entscheidet der Ordner der benachbarten Aufnahmen
// (gleicher Durchlauf = gleicher Ordner).
//
// Aufruf:
//   node retag-sidecars.mjs <ordner-mit-xmp>            Probelauf, ändert nichts
//   node retag-sidecars.mjs <ordner-mit-xmp> --apply    Sichert die Sidecars neben dem Ordner, schreibt, prüft
//
// Optionen:
//   --screenshots <dir>   Wo die Screenshots liegen, samt Unterordnern   [./screenshots]

import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import assert from 'node:assert/strict'

const { values: args, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        apply: { type: 'boolean', default: false },
        screenshots: { type: 'string', default: './screenshots' },
    },
})

const NFC = (s) => String(s).normalize('NFC')
const IMAGE = /\.(png|jpe?g|webp)$/i

// Ein exiftool-Aufruf für viele Dateien, Ergebnis in der Reihenfolge von files.
// JSONQ: Zahlen bleiben Text ("1.10" nicht als 1.1).
function exifJson(files, tags) {
    if (!files.length) return []
    const out = execFileSync('exiftool', ['-j', '-api', 'StructFormat=JSONQ', ...tags, ...files], { maxBuffer: 1 << 28, encoding: 'utf8' })
    const bySource = new Map(JSON.parse(out).map((e) => [e.SourceFile, e]))
    return files.map((f) => bySource.get(f) ?? {})
}

const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]).map((k) => String(k).trim()).filter(Boolean)

// Titel wie in shooter.mjs: dc:title, sonst photoshop:Headline.
function screenshotMeta(e) {
    return { title: String(e?.Title ?? e?.Headline ?? '').trim(), keywords: list(e?.Subject) }
}

const sameMeta = (a, b) => a.title === b.title && a.keywords.join('\n') === b.keywords.join('\n')

// Mehrdeutige Namen über den Ordner der nächsten eindeutigen Nachbarn auflösen (erst davor, dann danach).
// cands[i]: Liste von { dir, meta }; Ergebnis je Index: gewählter Kandidat oder null.
function resolve(cands) {
    const unique = cands.map((c) => (c.length && c.every((x) => sameMeta(x.meta, c[0].meta)) ? c[0] : null))
    const neighborDir = (i, step) => {
        for (let j = i + step; j >= 0 && j < cands.length; j += step) if (unique[j] && cands[j].length === 1) return unique[j].dir
        return null
    }
    return cands.map((c, i) => {
        if (unique[i]) return unique[i]
        for (const dir of [neighborDir(i, -1), neighborDir(i, 1)]) {
            const hit = c.filter((x) => x.dir === dir)
            if (hit.length === 1) return hit[0]
        }
        return null
    })
}
{
    const m = (t) => ({ title: t, keywords: [t] })
    const a = { dir: 'A', meta: m('a') }
    const b1 = { dir: 'B', meta: m('b1') }
    const b2 = { dir: 'A', meta: m('b2') }
    const c = { dir: 'B', meta: m('c') }
    assert.deepEqual(resolve([[a], [b1, b2], [c]]), [a, b2, c])
    assert.deepEqual(resolve([[c], [b1, b2], [a]]), [c, b1, a])
    assert.deepEqual(resolve([[b1, b2]]), [null])
    assert.deepEqual(resolve([[], [a]]), [null, a])
}

async function main() {
    if (!positionals[0]) throw new Error('Ordner mit den XMP-Sidecars fehlt: node retag-sidecars.mjs <ordner> [--apply]')
    const dir = path.resolve(positionals[0])
    const shotDir = path.resolve(args.screenshots)

    const xmps = (await fs.readdir(dir)).filter((f) => /\.xmp$/i.test(f)).sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))
    if (!xmps.length) throw new Error(`Keine .xmp-Dateien in ${dir}`)
    const xmpPaths = xmps.map((f) => path.join(dir, f))
    const headlines = exifJson(xmpPaths, ['-XMP-photoshop:Headline']).map((e) => NFC(e.Headline ?? ''))

    // Screenshots nach Name ohne Endung, nur die mit passender Headline auslesen.
    const wanted = new Set(headlines)
    const byName = new Map()
    for (const f of await fs.readdir(shotDir, { recursive: true })) {
        if (!IMAGE.test(f) || f.split(path.sep).some((p) => p.startsWith('.'))) continue
        const name = NFC(path.basename(f).replace(/\.[^.]+$/, ''))
        if (!wanted.has(name)) continue
        if (!byName.has(name)) byName.set(name, [])
        byName.get(name).push(path.join(shotDir, f))
    }
    const shotFiles = [...byName.values()].flat()
    const shotMeta = exifJson(shotFiles, ['-XMP-dc:Title', '-XMP-photoshop:Headline', '-XMP-dc:Subject'])
    const metaByFile = new Map(shotFiles.map((f, i) => [f, screenshotMeta(shotMeta[i])]))

    const cands = headlines.map((h) => (byName.get(h) ?? []).map((f) => ({ file: f, dir: path.dirname(f), meta: metaByFile.get(f) })))
    const chosen = resolve(cands)

    const jobs = []
    const problems = []
    chosen.forEach((c, i) => {
        const what = `${xmps[i]} ("${headlines[i]}")`
        if (!cands[i].length) problems.push(`${what}: kein Screenshot mit diesem Namen`)
        else if (!c) problems.push(`${what}: mehrdeutig, ${cands[i].map((x) => path.relative(shotDir, x.file)).join(' / ')}`)
        else if (!c.meta?.title || !c.meta.keywords.length) problems.push(`${what}: ${path.relative(shotDir, c.file)} ohne Titel oder Stichwörter`)
        else jobs.push({ xmp: xmpPaths[i], ...c.meta, from: path.relative(shotDir, c.file), ambiguous: cands[i].length > 1 })
    })

    console.log(`${xmps.length} Sidecars in ${dir}`)
    console.log(`${jobs.length} zuordenbar, ${problems.length} nicht`)
    for (const j of jobs.filter((j) => j.ambiguous)) console.log(`  über Nachbarn: ${path.basename(j.xmp)} -> ${j.from}`)
    for (const p of problems) console.log(`  ${p}`)
    for (const j of jobs.slice(0, 3)) console.log(`  Beispiel: ${path.basename(j.xmp)} <- ${j.from}: "${j.title}", ${j.keywords.length} Stichwörter`)

    if (!args.apply) {
        console.log('\nProbelauf, nichts geändert. Schreiben mit --apply.')
        return
    }
    if (!jobs.length) return

    // Sicherung neben dem Ordner, nicht darin (sonst sieht die Bildverwaltung fremde XMPs).
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const backup = `${dir}-xmp-backup-${stamp}`
    await fs.mkdir(backup)
    for (const j of jobs) await fs.copyFile(j.xmp, path.join(backup, path.basename(j.xmp)))
    console.log(`\nSicherung: ${backup}`)

    // Eine exiftool-Sitzung für alle Dateien: Argumentdatei, ein Block je Datei, getrennt durch -execute.
    // Mehrfaches -XMP-dc:Subject=… ersetzt die bisherige Liste.
    const argLines = []
    for (const j of jobs) {
        argLines.push(
            '-overwrite_original',
            '-m',
            `-XMP-photoshop:Headline=${j.title}`,
            `-XMP-dc:Title=${j.title}`,
            `-XMP-dc:Description=${j.title}`,
            ...j.keywords.map((k) => `-XMP-dc:Subject=${k}`),
            j.xmp,
            '-execute'
        )
    }
    if (argLines.some((l) => /[\r\n]/.test(l))) throw new Error('Zeilenumbruch in Titel oder Stichwort, Argumentdatei wäre kaputt')
    const argFile = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'retag-')), 'args.txt')
    await fs.writeFile(argFile, argLines.join('\n') + '\n', 'utf8')
    execFileSync('exiftool', ['-charset', 'filename=utf8', '-@', argFile], { maxBuffer: 1 << 28, stdio: ['ignore', 'ignore', 'inherit'] })

    // Kontrolle: neu einlesen und vergleichen.
    const after = exifJson(
        jobs.map((j) => j.xmp),
        ['-XMP-dc:Title', '-XMP-photoshop:Headline', '-XMP-dc:Subject']
    )
    const bad = jobs.filter((j, i) => !sameMeta(screenshotMeta(after[i]), j) || String(after[i].Headline) !== j.title)
    if (bad.length) throw new Error(`${bad.length} Sidecar(s) nach dem Schreiben abweichend, z. B. ${bad.slice(0, 3).map((j) => path.basename(j.xmp)).join(', ')}. Sicherung: ${backup}`)
    console.log(`${jobs.length} Sidecars geschrieben und geprüft.`)
}

main().catch((e) => {
    console.error(`Fehler: ${e.message}`)
    process.exit(1)
})
