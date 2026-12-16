#!/usr/bin/env node
// rebase-apps.mjs
//
// Einmalig: Stellt die fertigen Bilder in screenshots/Homescreen/Apps auf die neuen Bases um (Commit 81ffad7).
// Je Datei wie write() in homescreen.mjs: Kopfzeile (bis CUT), Seitenpunkte und Dock (ab GRID_BOTTOM) und die
// Randspalten kommen aus der neuen Base, an beiden Nähten mit Übergang (fade). Die Zeilen CUT..GRID_BOTTOM sind in den
// Apps-Dateien noch Original-Pixel, darum geht es ohne Backups (21 Apps haben keine).
//
// Schutz: Umgestellt wird nur, wessen Kopfzeile exakt der alten Base (OLD_BASES) entspricht. Hat sie schon die neue,
// wird die Datei übersprungen, ein zweiter Lauf ändert also nichts. XMP-Metadaten und Änderungszeit bleiben erhalten,
// Pixel und Metadaten werden vor dem Ersetzen geprüft. Bricht der Lauf ab, bleiben die Originale ganz.
//
// Voraussetzungen: Node.js 20+, exiftool, git.
//
// Aufruf:
//   node rebase-apps.mjs              alle Bilder in Apps
//   node rebase-apps.mjs <png> ...    nur diese

import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import sharp from 'sharp'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(HERE, 'screenshots/Homescreen')
const APPS = path.join(ROOT, 'Apps')
const OLD_BASES = '7e81b54' // letzter Stand der alten 16-bit-Bases
// wie homescreen.mjs
const W = 1206
const H = 2622
const CUT = 200
const GRID_BOTTOM = 2110
const EDGE = 1
const FADE_TOP = 60
const FADE_BOTTOM = 30
const RAW = { raw: { width: W, height: H, channels: 4 } }
const CHUNK = 100 // Dateien je exiftool-Aufruf

function run(cmd, argv) {
    return new Promise((resolve, reject) => {
        const p = spawn(cmd, argv)
        const out = []
        let err = ''
        p.stdout.on('data', (d) => out.push(d))
        p.stderr.on('data', (d) => (err += d))
        p.on('error', reject)
        p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`${cmd} exit ${code}: ${err.trim()}`))))
    })
}

async function load(input) {
    const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    assert.ok(info.width === W && info.height === H && info.channels === 4, `${info.width}×${info.height}, erwartet ${W}×${H}`)
    return data
}

// wie homescreen.mjs
function fade(out, base, from, to) {
    const n = Math.abs(to - from)
    for (let k = 0; k < n; k++) {
        const y = from < to ? from + k : from - 1 - k
        const p = (k + 0.5) / n // Anteil Original
        for (let i = y * W * 4; i < (y + 1) * W * 4; i += 4) if (Math.random() >= p) base.copy(out, i, i, i + 4)
    }
}

// wie write() in homescreen.mjs, out enthält die Original-Pixel
function rebase(out, base) {
    base.copy(out, 0, 0, CUT * W * 4)
    base.copy(out, GRID_BOTTOM * W * 4, GRID_BOTTOM * W * 4)
    for (let y = CUT; y < GRID_BOTTOM; y++) {
        base.copy(out, y * W * 4, y * W * 4, (y * W + EDGE) * 4)
        base.copy(out, ((y + 1) * W - EDGE) * 4, ((y + 1) * W - EDGE) * 4, (y + 1) * W * 4)
    }
    fade(out, base, CUT, CUT + FADE_TOP)
    fade(out, base, GRID_BOTTOM, GRID_BOTTOM - FADE_BOTTOM)
}

const head = (a, b) => a.subarray(0, CUT * W * 4).equals(b.subarray(0, CUT * W * 4))

async function meta(files) {
    const rows = JSON.parse((await run('exiftool', ['-j', '-XMP-photoshop:Headline', '-XMP-dc:Title', '-XMP-dc:Description', '-XMP-dc:Subject', ...files])).toString())
    return new Map(rows.map(({ SourceFile, ...r }) => [path.resolve(SourceFile), JSON.stringify(r)]))
}

async function main() {
    const bases = {}
    const old = {}
    for (const mode of ['Dark', 'Light']) {
        const rel = `screenshots/Homescreen/Base-${mode}.PNG`
        bases[mode] = await load(path.join(HERE, rel))
        old[mode] = await load(await run('git', ['-C', HERE, 'show', `${OLD_BASES}:${rel}`]))
        assert.ok(!head(bases[mode], old[mode]), `Base-${mode}.PNG ist noch die alte`)
    }

    const args = process.argv.slice(2)
    const files = args.length ? args.map((f) => path.resolve(f)) : (await fs.readdir(APPS)).filter((f) => /^[^.].*\.png$/i.test(f)).sort().map((f) => path.join(APPS, f))
    let done = 0
    let skipped = 0
    const failed = []

    for (let c = 0; c < files.length; c += CHUNK) {
        const jobs = []
        for (const src of files.slice(c, c + CHUNK)) {
            try {
                const mode = src.match(/_(Dark|Light)\.png$/i)?.[1]
                if (!mode) throw new Error('Dark/Light nicht im Dateinamen')
                const px = await load(src)
                if (head(px, bases[mode])) {
                    skipped++
                    continue
                }
                if (!head(px, old[mode])) throw new Error('Kopfzeile ist weder die alte noch die neue Base')
                rebase(px, bases[mode])
                const tmp = path.join(path.dirname(src), '.rebase-tmp', path.basename(src)) // Punkt: homescreen.mjs liest den Ordner nicht
                await fs.mkdir(path.dirname(tmp), { recursive: true })
                await sharp(px, RAW).png().toFile(tmp)
                jobs.push({ src, tmp, px, mtime: (await fs.stat(src)).mtime })
            } catch (e) {
                failed.push(src)
                console.error(`${path.basename(src)}\n  FEHLER: ${e.message}`)
            }
        }
        if (!jobs.length) continue

        const dirs = [...new Set(jobs.map((j) => path.dirname(j.tmp)))]
        // sharp verwirft die Metadaten: XMP aus dem Original übernehmen (%d = .rebase-tmp/)
        for (const dir of dirs) await run('exiftool', ['-overwrite_original', '-m', '-tagsFromFile', '%d../%f.%e', '-XMP:all', '-ext', 'png', dir])
        const [before, after] = [await meta(jobs.map((j) => j.src)), await meta(jobs.map((j) => j.tmp))]
        for (const j of jobs) {
            try {
                assert.equal(after.get(j.tmp), before.get(j.src), 'Metadaten weichen ab')
                assert.ok((await load(j.tmp)).equals(j.px), 'Pixel der geschriebenen Datei weichen ab')
                await fs.utimes(j.tmp, new Date(), j.mtime) // Aufnahmezeit steht sonst nirgends
                await fs.rename(j.tmp, j.src)
                done++
            } catch (e) {
                failed.push(j.src)
                console.error(`${path.basename(j.src)}\n  FEHLER: ${e.message}`)
            }
        }
        for (const dir of dirs) await fs.rm(dir, { recursive: true, force: true })
        console.log(`${Math.min(c + CHUNK, files.length)} von ${files.length}: ${done} umgestellt, ${skipped} schon neu, ${failed.length} Fehler`)
    }

    console.log(`\nFertig: ${done} umgestellt, ${skipped} schon neu, ${failed.length} Fehler.`)
    if (failed.length) process.exitCode = 1
}

main().catch((e) => {
    console.error(e.message)
    process.exit(1)
})
