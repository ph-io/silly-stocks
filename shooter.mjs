#!/usr/bin/env node
// shooter.mjs
//
// Zeigt Logos nacheinander im Vollbild auf dem iPhone an, löst die Kamera per
// gphoto2 aus, lädt die RAW-Datei fortlaufend nummeriert (z. B. 0001.CR3)
// auf den Mac und schreibt Name und Keywords des Logos aus logos/logos.json in die
// Metadaten (Titel, Beschreibung, Stichwörter), per Sidecar-XMP oder mit --embed in die Datei.
// Der Eintrag wird über den Dateinamen gefunden (Marke_Num.png, Marke_Num_dark.png).
// Ohne Eintrag bleibt der Dateiname als Titel und Beschreibung.
// Bilder unter screenshots/ bringen Titel und Stichwörter selbst mit (XMP im PNG,
// skills/neue-screenshots.md): Dort werden sie per exiftool übernommen, logos.json bleibt außen vor.
//
// Anzeige auf dem iPhone: am besten über die App "Shooter" (ios/SillyStocksApp.xcodeproj),
// die ohne Statusleiste und Home-Indikator läuft. Safari geht zum Testen auch.
//
// Voraussetzungen: Node.js 20+, gphoto2 (brew install gphoto2),
// exiftool (brew install exiftool) für Screenshots und --embed.
//
// Aufruf:
//   node shooter.mjs [bildordner]
//   z. B. node shooter.mjs screenshots
//         node shooter.mjs logos/output/png/centered
//
// Der Bildordner wird samt Unterordnern durchsucht (png/jpg/webp).
// Ohne Angabe: ./logos/output/png. Alternativ als --logos <dir>.
//
// Optionen:
//   --out <dir>       Zielordner für die Kameradateien                   [./ingest]
//   --port <n>        Port des Webservers                                  [8080]
//   --start <n>       Mit Bild Nr. n beginnen (1-basiert, zum Fortsetzen)  [1]
//   --shots <n>       Aufnahmen pro Logo                                   [1]
//   --settle <ms>     Wartezeit nach Bildanzeige vor dem Auslösen          [200]
//   --fit <cover|contain>  Darstellung auf dem iPhone                      [cover]
//   --dark / --light  Nur Dark-Versionen (Dateiname endet auf _dark) bzw. nur helle
//   --listed          Nur börsennotierte Unternehmen ("listed" in logos.json gesetzt)
//   --listed=false    Nur nicht börsennotierte (inkl. Logos ohne Eintrag in logos.json)
//   --embed          Metadaten per exiftool in die CR3 schreiben statt Sidecar-Datei
//   --dry-run         Ohne Kamera: nur Anzeige auf dem iPhone durchtesten
//   --no-pause        Vor dem Start nicht auf Enter warten

import http from 'node:http'
import fs from 'node:fs/promises'
import fssync from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import readline from 'node:readline/promises'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const { values: args, positionals } = parseArgs({
    // parseArgs kennt nicht "--flag" und "--flag=false" zugleich: nacktes --listed als --listed=true lesen
    args: process.argv.slice(2).map((a) => (a === '--listed' ? '--listed=true' : a)),
    allowPositionals: true,
    options: {
        dark: { type: 'boolean', default: false },
        light: { type: 'boolean', default: false },
        listed: { type: 'string' },
        logos: { type: 'string', default: './logos/output/png' },
        out: { type: 'string', default: './ingest' },
        port: { type: 'string', default: '8080' },
        start: { type: 'string', default: '1' },
        shots: { type: 'string', default: '1' },
        settle: { type: 'string', default: '200' },
        fit: { type: 'string', default: 'cover' },
        embed: { type: 'boolean', default: false },
        'dry-run': { type: 'boolean', default: false },
        'no-pause': { type: 'boolean', default: false },
    },
})

const LOGO_DIR = path.resolve(positionals[0] ?? args.logos)
const OUT_DIR = path.resolve(args.out)
const PORT = Number(args.port)
const SHOTS = Math.max(1, Number(args.shots))
const SETTLE_MS = Math.max(0, Number(args.settle))
const FIT = args.fit === 'contain' ? 'contain' : 'cover'
// --start zählt in der gefilterten Liste, daher gehören die Filter in den Fortsetzen-Hinweis.
const FILTER_FLAGS = [args.dark && '--dark', args.light && '--light', args.listed && `--listed=${args.listed}`].filter(Boolean).join(' ')
const resumeHint = (i) => `Fortsetzen mit: --start ${i + 1}${FILTER_FLAGS ? ' ' + FILTER_FLAGS : ''}`
const DRY = args['dry-run']
const ACK_TIMEOUT_MS = 10_000
const CAPTURE_ATTEMPTS = 10

const MIME = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
}

const LOGOS_JSON = fileURLToPath(new URL('./logos/logos.json', import.meta.url))
const SCREENSHOTS_DIR = fileURLToPath(new URL('./screenshots', import.meta.url))
const relToScreenshots = path.relative(SCREENSHOTS_DIR, LOGO_DIR)
// Bildordner ist screenshots/ oder ein Unterordner davon: Metadaten aus den Bildern statt aus logos.json.
const META_FROM_IMAGES = !relToScreenshots.startsWith('..') && !path.isAbsolute(relToScreenshots)

// Dateiname des Logos ohne Ordner, Endung, "_dark" und laufende Nummer = Schlüssel in logos.json.
// "centered/McDonald's_2_dark.png" -> "McDonald's"
function logoKey(logoFile) {
    return path
        .basename(logoFile, path.extname(logoFile))
        .replace(/_dark$/, '')
        .replace(/_\d+$/, '')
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

// Titel, Beschreibung und Keywords für ein Logo. Ohne Eintrag in logos.json: Dateiname, keine Keywords.
// Name und offizieller Name kommen vor die Keywords (skills/beschriftung.md), ohne Komma
// ("YouTube, LLC" -> "YouTube LLC") und ohne Duplikate (Vergleich ohne Leerzeichen, Bindestriche, Groß-/Kleinschreibung).
function metaFor(logoFile, db) {
    const entry = db[logoKey(logoFile)]
    if (entry?.name) {
        const seen = new Set()
        const keywords = [entry.name, entry.name_official, ...(Array.isArray(entry.keywords) ? entry.keywords : [])]
            .map((k) =>
                String(k ?? '')
                    .trim()
                    .replace(/\s*,\s*/g, ' ')
            )
            .filter((k) => {
                const n = k.toLowerCase().replace(/[\s-]+/g, '')
                if (!n || seen.has(n)) return false
                seen.add(n)
                return true
            })
        return { title: entry.name, keywords: addApostropheVariants(keywords), known: true }
    }
    return { title: path.basename(logoFile, path.extname(logoFile)), keywords: [], known: false }
}
assert.deepEqual(metaFor('centered/YouTube_1_dark.png', { YouTube: { name: 'YouTube', name_official: 'YouTube, LLC', keywords: ['Google', 'youtube llc', ' Video '] } }).keywords, [
    'YouTube',
    'YouTube LLC',
    'Google',
    'Video',
])
assert.deepEqual(metaFor('Bitcoin_1.png', { Bitcoin: { name: 'Bitcoin', name_official: '', keywords: ['Bitcoin', 'Kryptowährung'] } }).keywords, ['Bitcoin', 'Kryptowährung'])
assert.deepEqual(metaFor("McDonald's_1_dark.png", { "McDonald's": { name: "McDonald's", name_official: "McDonald's Corporation", keywords: ['Fast Food'] } }).keywords, [
    "McDonald's",
    'McDonalds',
    "McDonald's Corporation",
    'McDonalds Corporation',
    'Fast Food',
])

// Titel und Stichwörter aus einem exiftool-JSON-Eintrag des Bildes, Ergebnis wie metaFor.
// Titel: dc:title, sonst photoshop:Headline, sonst Dateiname. Stichwörter unverändert aus dc:subject.
function imageMeta(entry, logoFile) {
    const title = String(entry?.Title ?? entry?.Headline ?? '').trim()
    const raw = entry?.Subject ?? []
    const keywords = (Array.isArray(raw) ? raw : [raw]).map((k) => String(k).trim()).filter(Boolean)
    return {
        title: title || path.basename(logoFile, path.extname(logoFile)),
        keywords,
        known: Boolean(title && keywords.length),
    }
}
assert.deepEqual(imageMeta({ Title: '1. FC Köln', Subject: ['1. FC Köln', 'Fußball'] }, '1-FC-Köln.PNG'), { title: '1. FC Köln', keywords: ['1. FC Köln', 'Fußball'], known: true })
assert.deepEqual(imageMeta({ Headline: 'toom', Subject: 'toom' }, 'toom.PNG'), { title: 'toom', keywords: ['toom'], known: true })
assert.deepEqual(imageMeta({}, 'IMG_1.PNG'), { title: 'IMG_1', keywords: [], known: false })

// Ein exiftool-Aufruf für alle Bilder. JSONQ: Zahlen bleiben Text ("1.10" nicht als 1.1).
async function loadImageMeta(files) {
    const abs = files.map((f) => path.join(LOGO_DIR, f))
    const { out } = await run('exiftool', ['-j', '-api', 'StructFormat=JSONQ', '-XMP-dc:Title', '-XMP-photoshop:Headline', '-XMP-dc:Subject', ...abs])
    const bySource = new Map(JSON.parse(out).map((e) => [e.SourceFile, e]))
    return new Map(files.map((f, i) => [f, imageMeta(bySource.get(abs[i]), f)]))
}

// Dark-Version: Name endet auf _dark (wie von logo-variants.mjs erzeugt).
function isDark(logoFile) {
    return /_dark$/.test(path.basename(logoFile, path.extname(logoFile)))
}

// --dark/--light und --listed[=false]. Ohne Eintrag in logos.json gilt ein Logo als nicht börsennotiert.
function passesFilter(logoFile, db) {
    if (args.dark && !isDark(logoFile)) return false
    if (args.light && isDark(logoFile)) return false
    if (args.listed !== undefined && Boolean(db[logoKey(logoFile)]?.listed) !== (args.listed === 'true')) return false
    return true
}

async function loadLogoDb() {
    let raw
    try {
        raw = await fs.readFile(LOGOS_JSON, 'utf8')
    } catch (e) {
        if (e.code !== 'ENOENT') throw e
        console.warn(`Warnung: ${LOGOS_JSON} fehlt, als Titel dient der Dateiname, Keywords entfallen.`)
        return {}
    }
    try {
        return JSON.parse(raw)
    } catch (e) {
        throw new Error(`${LOGOS_JSON} ist kein gültiges JSON: ${e.message}`)
    }
}

// ---------------------------------------------------------------- Hilfsfunktionen

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function run(cmd, argv) {
    return new Promise((resolve, reject) => {
        const p = spawn(cmd, argv, { stdio: ['ignore', 'pipe', 'pipe'] })
        let out = ''
        let err = ''
        p.stdout.on('data', (d) => (out += d))
        p.stderr.on('data', (d) => (err += d))
        p.on('error', (e) => reject(e.code === 'ENOENT' ? new Error(`${cmd} nicht gefunden (installiert?)`) : e))
        p.on('close', (code) => (code === 0 ? resolve({ out, err }) : reject(new Error(`${cmd} beendet mit Code ${code}: ${(err || out).trim()}`))))
    })
}

function lanAddresses() {
    return Object.values(os.networkInterfaces())
        .flat()
        .filter((i) => i && i.family === 'IPv4' && !i.internal)
        .map((i) => i.address)
}

// ---------------------------------------------------------------- iPhone-Seite

const PAGE = `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,user-scalable=no">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Shooter">
<link rel="manifest" href="/manifest.json">
<title>Shooter</title>
<style>
  html, body { margin: 0; width: 100%; height: 100%; background: #000; overflow: hidden; touch-action: none; }
  #img { position: fixed; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
  #img:not([src]) { display: none; }
  #status { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%);
            color: #777; font: 15px -apple-system, system-ui, sans-serif; text-align: center; }
</style>
</head>
<body>
<img id="img" alt="">
<div id="status">Verbinde …</div>
<script>
  const img = document.getElementById('img');
  const status = document.getElementById('status');
  let latest = -1;

  function setStatus(t) { status.textContent = t; status.style.display = t ? '' : 'none'; }

  // Wake Lock funktioniert nur in sicheren Kontexten (https). Im LAN über http
  // greift es meist nicht, daher am iPhone "Automatische Sperre: Nie" setzen.
  async function wake() { try { await navigator.wakeLock?.request('screen'); } catch {} }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wake(); });
  document.addEventListener('touchend', wake);
  wake();

  const es = new EventSource('/events');
  es.onopen = () => setStatus(img.getAttribute('src') ? '' : 'Verbunden, warte auf Bild …');
  es.onerror = () => { if (!img.getAttribute('src')) setStatus('Verbindung getrennt …'); };
  es.onmessage = async (e) => {
    const msg = JSON.parse(e.data);
    latest = msg.id;
    const pre = new Image();
    pre.src = msg.url;
    try { await pre.decode(); } catch { setStatus('Bild konnte nicht geladen werden'); return; }
    if (msg.id !== latest) return;
    img.style.objectFit = msg.fit;
    img.src = pre.src;
    try { await img.decode(); } catch {}
    setStatus('');
    // Zwei Frames abwarten, damit das Bild sicher auf dem Display ist.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (msg.id !== latest) return;
      // Bild- und Bildschirmmaße mitschicken, damit der Mac prüfen kann, ob es exakt passt.
      const q = 'id=' + msg.id + '&w=' + pre.naturalWidth + '&h=' + pre.naturalHeight +
        '&sw=' + window.innerWidth + '&sh=' + window.innerHeight + '&dpr=' + (window.devicePixelRatio || 1);
      fetch('/ack?' + q, { method: 'POST' }).catch(() => {});
    }));
  };
</script>
</body>
</html>`

const MANIFEST = JSON.stringify({
    name: 'Stock Shooter',
    short_name: 'Shooter',
    display: 'standalone',
    background_color: '#000000',
    theme_color: '#000000',
    start_url: '/',
})

// ---------------------------------------------------------------- Server

const clients = new Set()
let current = null // { id, url, fit }
let pendingAck = null // { id, resolve }
let msgId = 0
let logoSet = new Set()

// Warnt, wenn das Seitenverhältnis des Bildes nicht zum Bildschirm passt,
// das Bild also beschnitten wird (cover) oder einen Rand bekommt (contain).
let lastScreen = ''
function checkFit(q) {
    const [w, h, sw, sh] = ['w', 'h', 'sw', 'sh'].map((k) => Number(q.get(k)))
    const dpr = Number(q.get('dpr')) || 1
    if (!(w > 0 && h > 0 && sw > 0 && sh > 0)) return
    const screen = `${Math.round(sw * dpr)}×${Math.round(sh * dpr)} px`
    if (screen !== lastScreen) {
        lastScreen = screen
        console.log(`  Anzeigefläche iPhone: ${screen}`)
    }
    const diff = Math.abs(w / h / (sw / sh) - 1)
    if (diff > 0.005) console.log(`  Achtung: Bild ${w}×${h} passt nicht exakt auf ${screen}, ` + (FIT === 'cover' ? 'wird beschnitten.' : 'bekommt einen Rand.'))
}

function sendTo(res, msg) {
    res.write(`data: ${JSON.stringify(msg)}\n\n`)
}

const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost')

    if (url.pathname === '/') {
        res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
        })
        return res.end(PAGE)
    }

    if (url.pathname === '/manifest.json') {
        res.writeHead(200, { 'Content-Type': 'application/manifest+json' })
        return res.end(MANIFEST)
    }

    if (url.pathname === '/events') {
        res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-store',
            Connection: 'keep-alive',
        })
        res.write('retry: 1000\n\n')
        clients.add(res)
        if (current) sendTo(res, current)
        const ping = setInterval(() => res.write(': ping\n\n'), 15_000)
        req.on('close', () => {
            clearInterval(ping)
            clients.delete(res)
            console.log(`  iPhone getrennt (${clients.size} verbunden)`)
        })
        console.log(`  iPhone verbunden (${clients.size} verbunden)`)
        return
    }

    if (url.pathname === '/ack' && req.method === 'POST') {
        const id = Number(url.searchParams.get('id'))
        if (pendingAck && pendingAck.id === id) {
            checkFit(url.searchParams)
            pendingAck.resolve()
        }
        res.writeHead(204)
        return res.end()
    }

    if (url.pathname.startsWith('/logo/')) {
        const name = decodeURIComponent(url.pathname.slice('/logo/'.length))
        if (!logoSet.has(name)) {
            res.writeHead(404)
            return res.end()
        }
        res.writeHead(200, {
            'Content-Type': MIME[path.extname(name).toLowerCase()],
            'Cache-Control': 'no-store',
        })
        return fssync.createReadStream(path.join(LOGO_DIR, name)).pipe(res)
    }

    res.writeHead(404)
    res.end()
})

async function waitForClient() {
    while (clients.size === 0) await sleep(300)
}

// Zeigt ein Logo an und wartet, bis das iPhone die Darstellung bestätigt.
// Bei Timeout (iPhone gesperrt, WLAN weg) wird erneut gesendet, bis es klappt.
async function showAndWait(logoFile) {
    for (;;) {
        await waitForClient()
        const id = ++msgId
        current = {
            id,
            url: `/logo/${encodeURIComponent(logoFile)}?v=${id}`,
            fit: FIT,
        }
        const acked = new Promise((resolve) => {
            const t = setTimeout(() => resolve(false), ACK_TIMEOUT_MS)
            pendingAck = {
                id,
                resolve: () => {
                    clearTimeout(t)
                    resolve(true)
                },
            }
        })
        for (const c of clients) sendTo(c, current)
        if (await acked) {
            pendingAck = null
            return
        }
        pendingAck = null
        console.log('  Keine Bestätigung vom iPhone, sende erneut … (iPhone entsperrt? Seite offen?)')
    }
}

// ---------------------------------------------------------------- Kamera

async function releaseUsbOnMac() {
    // macOS greift sich per PTPCamera (neuere Versionen: ptpcamerad) die Kamera
    // und blockiert dann gphoto2. ptpcamerad startet neu, reagiert nur auf -9.
    if (process.platform === 'darwin') await run('killall', ['-9', 'PTPCamera', 'ptpcamerad']).catch(() => {})
}

// Erste von gphoto2 erkannte Kamera, sonst undefined.
async function findCamera() {
    const { out } = await run('gphoto2', ['--auto-detect'])
    const lines = out.split('\n')
    const sep = lines.findIndex((l) => /^-{5,}/.test(l))
    const cams = lines
        .slice(sep + 1)
        .map((l) => l.trim())
        .filter(Boolean)
    return cams[0]
}

async function checkCamera() {
    await releaseUsbOnMac()
    const cam = await findCamera()
    if (!cam) throw new Error('gphoto2 findet keine Kamera. USB-Kabel, Kamera an?')
    console.log(`Kamera: ${cam}`)
}

// Nächste freie fortlaufende Nummer (0001, 0002, …): höchste vierstellige
// Nummer im Ausgabeordner + 1, damit auch nach Neustart nichts überschrieben wird.
async function nextNumber() {
    let max = 0
    for (const f of await fs.readdir(OUT_DIR)) {
        const m = /^(\d{4,})\./.exec(f)
        if (m) max = Math.max(max, Number(m[1]))
    }
    return String(max + 1).padStart(4, '0')
}

// Eine gphoto2-Sitzung (--shell) für den ganzen Durchlauf. Jeder neue gphoto2-Prozess muss die Kamera erst
// ptpcamerad abjagen und verliert das Rennen oft (10 s Port-Timeout, dann Retry). Die offene Sitzung hält den USB-Port.
const GP_TIMEOUT_MS = 20_000
let gp = null // { proc, buf, closed, onData }

function gpStart(incoming) {
    const proc = spawn('gphoto2', ['--force-overwrite', '--filename', path.join(incoming, '%f.%C'), '--shell'], { stdio: ['pipe', 'pipe', 'pipe'] })
    const s = { proc, buf: '', closed: false, onData: null }
    const onData = (d) => {
        s.buf += d
        s.onData?.()
    }
    proc.stdout.on('data', onData)
    proc.stderr.on('data', onData)
    proc.on('error', (e) => {
        s.buf += e.code === 'ENOENT' ? 'gphoto2 nicht gefunden (installiert?)' : e.message
        s.closed = true
        s.onData?.()
    })
    proc.on('close', () => {
        s.closed = true
        s.onData?.()
    })
    proc.stdin.on('error', () => {}) // EPIPE, wenn gphoto2 schon beendet ist: meldet 'close'
    return s
}

// Schickt einen Befehl (ohne: nur auf den ersten Prompt warten) und liefert die Ausgabe bis zum nächsten Prompt "… /> ".
function gpCommand(s, cmd) {
    return new Promise((resolve, reject) => {
        const done = (e) => {
            clearTimeout(t)
            s.onData = null
            e ? reject(e) : resolve(s.buf)
        }
        const t = setTimeout(() => done(new Error(`gphoto2 antwortet nicht auf "${cmd ?? 'Start'}" (${GP_TIMEOUT_MS / 1000} s)`)), GP_TIMEOUT_MS)
        s.onData = () => {
            if (s.closed) done(new Error(`gphoto2 beendet: ${s.buf.split('For debugging messages')[0].trim()}`))
            else if (/> $/.test(s.buf)) done()
        }
        if (cmd) {
            s.buf = ''
            s.proc.stdin.write(cmd + '\n')
        } else s.onData()
    })
}

function gpKill() {
    gp?.proc.kill('SIGKILL')
    gp = null
}

async function capture() {
    // Erst in einen Zwischenordner laden, damit gphoto2 nie eine vorhandene
    // Datei im Ausgabeordner überschreibt. %f = Dateiname auf der Kamera ohne
    // Endung, %C = Endung (z. B. CR3).
    const incoming = path.join(OUT_DIR, '.incoming')
    await fs.mkdir(incoming, { recursive: true })
    // Sitzung erst bei der ersten Aufnahme öffnen: Eine offene PTP-Sitzung sperrt die Bedienung an der Kamera (Enter-Pause).
    if (!gp) {
        gp = gpStart(incoming)
        await gpCommand(gp)
        // Die Shell öffnet die Kamera erst beim ersten Befehl, ptpcamerad direkt davor beenden.
        await releaseUsbOnMac()
    }
    const out = await gpCommand(gp, 'capture-image-and-download')
    const saved = [...out.matchAll(/Saving file as (.+)$/gm)].map((m) => path.resolve(m[1].trim()))
    if (!saved.length) throw new Error(`gphoto2 hat keine Datei gespeichert:\n${out.trim()}`)

    // Alle Dateien einer Aufnahme (z. B. CR3 + JPG) bekommen dieselbe Nummer.
    const nr = await nextNumber()
    const files = []
    for (const src of saved) {
        const dest = path.join(OUT_DIR, nr + path.extname(src))
        await fs.rename(src, dest)
        files.push(dest)
    }
    return files
}

async function captureWithRetry() {
    for (let attempt = 1; ; attempt++) {
        try {
            return await capture()
        } catch (e) {
            if (attempt >= CAPTURE_ATTEMPTS) throw e
            console.log(`  Auslösen fehlgeschlagen (Versuch ${attempt}/${CAPTURE_ATTEMPTS}): ${e.message}`)
            // Nach "PTP Timeout" hängt die USB-Sitzung oft: Sitzung beenden, Port zurücksetzen und der Kamera Zeit geben.
            gpKill()
            await releaseUsbOnMac()
            // Ist die Kamera vom USB verschwunden, hilft kein Reset und kein weiterer Versuch: warten, bis sie wieder da ist.
            if (await findCamera().catch(() => null)) await run('gphoto2', ['--reset']).catch(() => {})
            else {
                console.log('  Keine Kamera am USB. Kamera aus- und einschalten, Akku und Kabel prüfen. Warte … (Ctrl-C bricht ab)')
                playSound('Basso')
                do await sleep(3000)
                while (!(await findCamera().catch(() => null)))
                console.log('  Kamera wieder da, mache weiter.')
                attempt = 0
            }
            await sleep(5000)
        }
    }
}

// ---------------------------------------------------------------- Metadaten

function xmlEscape(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// Titel und Beschreibung = Name, dc:subject = Keywords. photoshop:Headline wie bisher = Name.
function buildXmp({ title, keywords }) {
    const t = xmlEscape(title)
    const subject = keywords.length
        ? `
   <dc:subject>
    <rdf:Bag>${keywords.map((k) => `<rdf:li>${xmlEscape(k)}</rdf:li>`).join('')}</rdf:Bag>
   </dc:subject>`
        : ''
    return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/"
    photoshop:Headline="${t}">
   <dc:title>
    <rdf:Alt><rdf:li xml:lang="x-default">${t}</rdf:li></rdf:Alt>
   </dc:title>
   <dc:description>
    <rdf:Alt><rdf:li xml:lang="x-default">${t}</rdf:li></rdf:Alt>
   </dc:description>${subject}
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>
`
}

async function writeMeta(file, info) {
    if (args.embed) {
        const tags = [
            `-XMP-photoshop:Headline=${info.title}`,
            `-XMP-dc:Title=${info.title}`,
            `-XMP-dc:Description=${info.title}`,
            ...info.keywords.map((k) => `-XMP-dc:Subject=${k}`),
        ]
        await run('exiftool', ['-overwrite_original', '-m', ...tags, file])
        return file
    }
    const sidecar = file.replace(/\.[^.]+$/, '') + '.xmp'
    await fs.writeFile(sidecar, buildXmp(info), 'utf8')
    return sidecar
}

// ---------------------------------------------------------------- Ablauf

let currentIndex = null

// macOS-Systemsound (/System/Library/Sounds). Fehler egal, Sound ist nur Hinweis.
function playSound(name) {
    if (process.platform !== 'darwin') return Promise.resolve()
    return run('afplay', [`/System/Library/Sounds/${name}.aiff`]).catch(() => {})
}

process.on('SIGINT', () => {
    if (currentIndex !== null) console.log(`\nAbgebrochen. ${resumeHint(currentIndex)}`)
    process.exit(130)
})

async function main() {
    if (args.dark && args.light) throw new Error('--dark und --light schließen sich aus')
    if (args.listed !== undefined && !['true', 'false'].includes(args.listed)) {
        throw new Error(`--listed erwartet nichts, true oder false, nicht "${args.listed}"`)
    }

    // Relative Pfade inkl. Unterordner, z. B. "centered/Apple_1.png"
    const all = (await fs.readdir(LOGO_DIR, { recursive: true }))
        .filter((f) => {
            const base = path.basename(f)
            return !f.split(path.sep).some((p) => p.startsWith('.')) && MIME[path.extname(base).toLowerCase()]
        })
        .sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))
    if (!all.length) throw new Error(`Keine Bilder in ${LOGO_DIR}`)

    const logoDb = await loadLogoDb()
    const logos = all.filter((l) => passesFilter(l, logoDb))
    if (!logos.length) throw new Error(`Keines der ${all.length} Bilder in ${LOGO_DIR} passt zum Filter`)
    if (FILTER_FLAGS) console.log(`Filter ${FILTER_FLAGS}: ${logos.length} von ${all.length} Bildern`)
    logoSet = new Set(logos)

    const imageMetaMap = META_FROM_IMAGES ? await loadImageMeta(logos) : null
    const infoFor = (l) => (imageMetaMap ? imageMetaMap.get(l) : metaFor(l, logoDb))
    if (imageMetaMap) console.log('Bildordner unter screenshots/: Titel und Keywords aus den Bildern.')

    const unknown = [...new Set(logos.filter((l) => !infoFor(l).known).map(imageMetaMap ? (l) => l : logoKey))]
    if (unknown.length) {
        const shown = unknown.slice(0, 5).join(', ') + (unknown.length > 5 ? ` … (+${unknown.length - 5})` : '')
        const what = imageMetaMap ? 'Bild(er) ohne Titel oder Keywords in den eigenen Metadaten' : 'Name(n) ohne Eintrag in logos.json, Dateiname als Titel, keine Keywords'
        console.warn(`Warnung: ${unknown.length} ${what}: ${shown}`)
    }

    const startIdx = Math.min(Math.max(1, Number(args.start)), logos.length) - 1
    await fs.mkdir(OUT_DIR, { recursive: true })

    if (!DRY) {
        await checkCamera()
        if (args.embed) await run('exiftool', ['-ver'])
    } else {
        console.log('Dry-Run: Kamera wird nicht ausgelöst.')
    }

    await new Promise((r) => server.listen(PORT, '0.0.0.0', r))
    console.log(`\n${logos.length} Bilder in ${LOGO_DIR}, Start bei Nr. ${startIdx + 1}`)
    console.log('Adresse für die iPhone-App (gleiches WLAN):')
    // Der .local-Name bleibt gleich, auch wenn sich die IP des Macs ändert.
    const host = os.hostname()
    if (host.endsWith('.local')) console.log(`  http://${host}:${PORT}/`)
    for (const ip of lanAddresses()) console.log(`  http://${ip}:${PORT}/`)
    console.log('\nWarte auf iPhone …')
    await waitForClient()

    await showAndWait(logos[startIdx])
    if (!args['no-pause']) {
        const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout,
        })
        await rl.question('\nErstes Bild wird angezeigt. Ausrichten, Fokus und Belichtung einstellen, dann Enter … ')
        rl.close()
    }

    const log = path.join(OUT_DIR, 'shots.csv')
    if (!fssync.existsSync(log)) await fs.writeFile(log, 'zeit;nr;logo;datei\n')

    playSound('Glass') // nicht awaiten, Durchlauf startet sofort
    for (let i = startIdx; i < logos.length; i++) {
        currentIndex = i
        const logo = logos[i]
        const info = infoFor(logo)
        console.log(`\n[${i + 1}/${logos.length}] ${logo}`)

        const tShow = Date.now()
        await showAndWait(logo)
        const showMs = Date.now() - tShow
        await sleep(SETTLE_MS)

        for (let s = 1; s <= SHOTS; s++) {
            if (DRY) {
                console.log(`  (dry-run) Aufnahme ${s}/${SHOTS}`)
                await sleep(500)
                continue
            }
            const tCap = Date.now()
            const files = await captureWithRetry()
            const capMs = Date.now() - tCap
            for (const f of files) {
                const meta = await writeMeta(f, info)
                await fs.appendFile(log, `${new Date().toISOString()};${i + 1};${logo};${path.basename(f)}\n`)
                console.log(`  ${path.basename(f)}  ->  ${path.basename(meta)}  "${info.title}"  (${info.keywords.length} Keywords)`)
            }
            console.log(`  Anzeige ${showMs} ms, Pause ${SETTLE_MS} ms, Auslösen ${capMs} ms`)
        }
    }

    currentIndex = null
    gp?.proc.stdin.end('exit\n') // Sitzung sauber schließen, Kamera wieder frei bedienbar
    console.log('\nFertig.')
    await playSound('Hero')
    server.close()
    process.exit(0)
}

main().catch((e) => {
    console.error(`\nFehler: ${e.message}`)
    if (currentIndex !== null) console.error(resumeHint(currentIndex))
    process.exit(1)
})

