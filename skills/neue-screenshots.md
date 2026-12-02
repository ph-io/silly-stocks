---
name: neue-screenshots
description: Neue App-Store-Screenshots (PNG) in silly-stocks/screenshots mit Metadaten versehen: App-Name als Titel, Stichwörter nach festen Regeln, Schreiben in den XMP-Chunk der PNG-Datei. Lesen, sobald neue Screenshots im Ordner liegen oder Metadaten geprüft werden sollen.
---

# Neue Screenshots mit Metadaten versehen

Ordner: `/Users/p/Desktop/Projekte/silly-stocks/screenshots` (in der Shell `$HOME/mnt/screenshots`, vorher mit `ls $HOME/mnt` prüfen; fehlt er, `device_request_folder_access`). Er enthält die Unterordner `App Store mit Header` und `App Store ohne Header`. Stand 26.11.2026: 135 und 454 PNGs, jede App genau einmal (589 verschiedene Titel). Dateinamen der bearbeiteten Dateien: App-Name, Leerzeichen meist als Bindestrich, Endung `.PNG` (`ABOUT-YOU.PNG`, `Pokémon-GO.PNG`). Neue Dateien heißen zunächst `IMG_xxxx.PNG` und werden im selben Durchgang umbenannt (Abschnitt 1 und Abschnitt 4, Schritt 7). Das Umbenennen gehört zur Aufgabe, der Nutzer erwartet es ohne Nachfrage.

Aufgabe je neuem Screenshot: erkennen, welche App er zeigt, in den Metadaten den Titel sowie die Stichwörter setzen und die Datei umbenennen. Sonst ändert sich nichts an der Datei.

Die Regeln für Titel, Beschreibung und Stichwörter stehen im Skill `beschriftung` (im Projekt `skills/beschriftung.md`). Vor der Arbeit lesen. Hier steht nur, was für App-Store-Screenshots zusätzlich gilt.

## 1. Felder

Die Metadaten stehen als XMP im PNG (Chunk `iTXt`, Schlüssel `XML:com.adobe.xmp`, unkomprimiert). Die Dateien sind mit Photo Mechanic getaggt, andere Felder (Datum, Rating, `exif:UserComment` „Screenshot“, `photomechanic:*`) bleiben unberührt.

Felder wie im Skill `beschriftung`, Abschnitt 1. Im XMP steht `photoshop:Headline` als Attribut, `dc:subject` als `rdf:Bag` mit einem `rdf:li` je Stichwort.

- **Titel** ist der App-Name (Skill `beschriftung`, Abschnitt 1). Der Titel steht auch in den Stichwörtern (bekannte Ausnahme: `Jobsuche.PNG`, Titel „Jobsuche – Jobportal der BA“, Stichwort „Jobsuche“).
- **Gegenstand** ist die App, deren Inhalt der Screenshot zeigt, nicht Sponsoren, Werbung, Store-Oberfläche oder Systemelemente (Skill `beschriftung`, Abschnitt 1). Im ersten Durchgang waren so Sponsoren und Werbung als App eingetragen worden (Beispiel: FC Bayern München und Telekom).
- **Dateiname nicht als Beweis nehmen.** Immer das Bild ansehen. Auch bei sprechenden Namen kann der Inhalt eine andere App zeigen.
- **Dateiname neu vergeben.** Der Name ist der kurze, gängige Markenname, nicht der volle Titel. Bei 507 von 606 Dateien (Stand 29.11.2026) ist er der Titel mit Bindestrichen statt Leerzeichen, bei den übrigen die gekürzte Form. Zusätze wie „Mein“, „Meine“, „App“, „Mobile“, „Workplace“ und Untertitel entfallen, wenn sie nicht zum Namen gehören (`Meine AOK` → `AOK`, `DAK App` → `DAK`, `Steam Mobile` → `Steam`, `Zoom Workplace` → `Zoom`, aber `Meine-Apotheke`). Leerzeichen werden zu Bindestrichen (`Shop-Apotheke`, `Proton-VPN`), die Schreibweise der Marke bleibt (`easyApotheke`, `HORNBACH`, `NordVPN`), Punkte und Sonderzeichen entfallen (`1-FC-Köln`, `FC-St-Pauli`), Umlaute bleiben, die Endung ist `.PNG`. Der Name muss im Ordner frei sein (Vergleich in NFC, ohne Groß-/Kleinschreibung). Die Datei bleibt in ihrem Unterordner. Am 29.11.2026 vergeben: `Avast`, `Norton-360`, `McAfee`, `Avira`, `AVG`, `Würth` (Titel „Würth Deutschland Classic“), `XXXLutz` (Titel „Mein XXXLutz“), `Globus-Baumarkt`, `Hagebau`.

## 2. Stichwörter

Reihenfolge, Regeln, Standardbegriffe je Kategorie und feste Schreibweisen: Skill `beschriftung`, Abschnitt 2. Die Prüfung `T.check` in Abschnitt 5 setzt die Regeln um.

## 3. Firmen und Muttergesellschaften

Recherche, Belege und bereits geklärte Fälle: Skill `beschriftung`, Abschnitt 3. Für jede neue App per WebSearch prüfen.

## 4. Vorgehen

1. **Neue Dateien finden.** Code aus Abschnitt 5 speichern und `T.check_all()` ausführen. Es listet alle PNGs, die nicht dem Schema entsprechen (Headline fehlt oder ungleich Titel und Beschreibung, keine Stichwörter, Regelverstöße). Alle 589 Dateien vom 26.11.2026 sind regelkonform, bis auf die Ausnahme `Jobsuche.PNG`. Neue Dateien erscheinen mit „Headline/Titel/Beschreibung; keine Stichwörter“. Während der Arbeit können weitere Dateien dazukommen, deshalb am Ende noch einmal prüfen. Ist unklar, welche Dateien gemeint sind, fragen.
2. **Ansehen.** Mit `device_stage_files` (höchstens 50 Dateien je Aufruf) in den Container holen und jede Datei mit `Read` betrachten. Staging-Pfad: `/mnt/user-data/uploads/screenshots/<Ordner>/<Datei>`. Je Bild festhalten: App, Titel, Zweifel. Ist die App nicht sicher zu erkennen oder gibt es sie schon im Ordner (Titel mit `T.read_meta` durchsuchen), den Nutzer fragen.
3. **Recherchieren** (Skill `beschriftung`, Abschnitt 3): offizieller Name, Muttergesellschaft samt belegter Konzernkette, Kategorie.
4. **Stichwortliste bauen und prüfen.** `T.kw(namen, begriffe)` baut die Liste, `T.check(liste, anzahl_begriffe)` prüft Duplikate, Kommas, Verbotswörter und die Zahl 5 bis 10. Fehler beheben, bis die Liste leer ist.
5. **Sichern.** `T.backup(dateien, pfad)` legt die rohe XMP-Struktur der betroffenen Dateien in `screenshots/metadaten-backup-<Datum>-<Anlass>.json` ab (Schema `{"Ordner/Datei.PNG": "<XMP-Text>"}`).
6. **Probelauf und Schreiben.** `T.write_meta(pfad, titel, liste)` ohne `apply=True` prüft alles im Speicher, mit `apply=True` schreibt es. Die Funktion ersetzt nur den XMP-Chunk, rechnet die CRC neu, lässt alle anderen Chunks byte-identisch, setzt die Änderungszeit der Datei zurück und liest zur Kontrolle neu ein, auch als Bild mit PIL. Fehlt ein Feld, wird es ergänzt. Hat die Datei gar keinen XMP-Chunk, bricht die Funktion ab. Dann den Nutzer fragen.
7. **Umbenennen.** Zielnamen nach Abschnitt 1 festlegen und vorher prüfen, dass sie im Ordner frei sind. Dann mit `os.rename` im selben Ordner umbenennen (`rm` wird dafür nicht gebraucht). Danach Größe, Änderungszeit und gelesene Metadaten gegen den Zustand vor dem Umbenennen prüfen. Das Backup behält die alten Namen, die Zuordnung alt → neu kommt in die Antwort.
8. **Kontrolle.** `T.check_all()` erneut ausführen. Es darf nur noch `Jobsuche.PNG` erscheinen. Außerdem prüfen, dass keine Datei `IMG_*` mehr übrig ist.
9. **Antworten** (Abschnitt 6).

## 5. Code

Als `~/work/xmp_tools.py` speichern (`cat > … <<'EOF'`, Delimiter in Anführungszeichen) und mit `sys.path.insert(0, os.path.expanduser('~/work')); import xmp_tools as T` laden. `~/work` überlebt nur innerhalb einer Sitzung.

```python
import os, re, json, html, struct, zlib, unicodedata

ROOT = os.path.expanduser('~/mnt/screenshots')
KEY = b'XML:com.adobe.xmp'
NFC = lambda s: unicodedata.normalize('NFC', s)
norm = lambda s: re.sub(r'[\s\-‐-―_]', '', NFC(s).casefold())   # "+" bleibt erhalten
attr = lambda s: html.escape(s, quote=False).replace('"', '&quot;')   # für photoshop:Headline="…"; Apostroph bleibt unverändert
APO = re.compile(r"['’‘ʼ`´]")

def apostroph(kws):
    """Hinter jedes Stichwort mit Apostroph kommt dieselbe Schreibweise ohne Apostroph (McDonald's -> McDonalds)."""
    seen, out = {norm(k) for k in kws}, []
    for k in kws:
        out.append(k)
        v = re.sub(r'\s{2,}', ' ', APO.sub('', k)).strip()
        if v and v != k and norm(v) not in seen: out.append(v); seen.add(norm(v))
    return out

def chunks(d):
    """PNG-Chunks als (Start, Länge, Typ, Daten, CRC)."""
    i, out = 8, []
    while i < len(d):
        ln, = struct.unpack('>I', d[i:i+4]); t = d[i+4:i+8]
        out.append((i, ln, t, d[i+8:i+8+ln], d[i+8+ln:i+12+ln]))
        i += 12 + ln
        if t == b'IEND': break
    return out

def find_xmp(d):
    xi = [c for c in chunks(d) if c[2] == b'iTXt' and c[3].split(b'\x00', 1)[0] == KEY]
    assert len(xi) == 1, 'kein oder mehrere XMP-Chunks: Nutzer fragen'
    i, ln, t, body, crc = xi[0]
    k, rest = body.split(b'\x00', 1)
    assert rest[:4] == b'\x00\x00\x00\x00', 'XMP komprimiert oder mit Sprachkennung'
    return i, ln, k, rest[:4], rest[4:].decode('utf8')

def read_meta(x):
    li = lambda b: [html.unescape(v) for v in re.findall(r'<rdf:li[^>]*>(.*?)</rdf:li>', b, re.S)]
    def blk(t):
        m = re.search(r'<%s>(.*?)</%s>' % (t, t), x, re.S)
        return li(m.group(1)) if m else None
    m = re.search(r'photoshop:Headline="([^"]*)"', x)
    return (html.unescape(m.group(1)) if m else None), blk('dc:title'), blk('dc:description'), blk('dc:subject')

def set_meta(x, title, kws):
    """Ersetzt Headline, Titel, Beschreibung und Stichwörter; fehlende Felder werden ergänzt."""
    e = lambda s: html.escape(s, quote=False)
    # Namensräume sicherstellen
    for pre, uri in (('photoshop', 'http://ns.adobe.com/photoshop/1.0/'), ('dc', 'http://purl.org/dc/elements/1.1/')):
        if 'xmlns:%s=' % pre not in x:
            x = x.replace('<rdf:Description rdf:about=""', '<rdf:Description rdf:about=""\n    xmlns:%s="%s"' % (pre, uri), 1)
    # Headline (Attribut)
    if re.search(r'photoshop:Headline="[^"]*"', x):
        x = re.sub(r'photoshop:Headline="[^"]*"', lambda m: 'photoshop:Headline="%s"' % attr(title), x, count=1)
    else:
        x = re.sub(r'(<rdf:Description rdf:about=""(?:\s+xmlns:\w+="[^"]*")*)', lambda m: m.group(1) + '\n   photoshop:Headline="%s"' % attr(title), x, count=1)
    end = '</rdf:Description>'
    # Titel und Beschreibung
    for tag in ('dc:title', 'dc:description'):
        pat = re.compile(r'(<%s>.*?<rdf:li xml:lang="x-default">)(.*?)(</rdf:li>)' % tag, re.S)
        if pat.search(x): x = pat.sub(lambda m: m.group(1) + e(title) + m.group(3), x, count=1)
        else: x = x.replace(end, '   <%s>\n    <rdf:Alt>\n     <rdf:li xml:lang="x-default">%s</rdf:li>\n    </rdf:Alt>\n   </%s>\n  %s' % (tag, e(title), tag, end), 1)
    # Stichwörter
    lis = '\n'.join('     <rdf:li>%s</rdf:li>' % e(k) for k in kws)
    pat = re.compile(r'(<dc:subject>\s*<rdf:Bag>\n)(.*?)(\n\s*</rdf:Bag>)', re.S)
    if pat.search(x): x = pat.sub(lambda m: m.group(1) + lis + m.group(3), x, count=1)
    else: x = x.replace(end, '   <dc:subject>\n    <rdf:Bag>\n%s\n    </rdf:Bag>\n   </dc:subject>\n  %s' % (lis, end), 1)
    return x

def write_meta(path, title, kws, apply=False):
    """Ersetzt nur den XMP-Chunk (CRC neu), alle anderen Chunks bleiben byte-identisch; mtime bleibt erhalten."""
    d = open(path, 'rb').read(); st = os.stat(path)
    i, ln, k, pre, x = find_xmp(d)
    nx = set_meta(x, title, kws)
    body = k + b'\x00' + pre + nx.encode('utf8')
    chunk = struct.pack('>I', len(body)) + b'iTXt' + body + struct.pack('>I', zlib.crc32(b'iTXt' + body) & 0xffffffff)
    nd = d[:i] + chunk + d[i + 12 + ln:]
    a, b = chunks(d), chunks(nd)
    assert len(a) == len(b) and all(p[2:] == q[2:] for p, q in zip(a, b) if p[2] != b'iTXt' or p[3].split(b'\x00', 1)[0] != KEY)
    assert read_meta(find_xmp(nd)[4]) == (title, [title], [title], kws)
    if apply:
        open(path, 'wb').write(nd)
        os.utime(path, ns=(st.st_atime_ns, st.st_mtime_ns))
        assert read_meta(find_xmp(open(path, 'rb').read())[4]) == (title, [title], [title], kws)
        from PIL import Image; Image.open(path).load()      # Bild noch lesbar
    return nd

def kw(names, concepts):
    """names: Liste der Namen. concepts: Liste 'Deutsch=Englisch' oder 'Deutsch' (Englisch entfällt, wenn gleiches Wort). Ergänzt Varianten ohne Apostroph."""
    out = list(names)
    for c in concepts:
        de, _, en = c.partition('=')
        out.append(de.strip())
        if en.strip(): out.append(en.strip())
    return apostroph(out)

def check(kws, n_concepts=None):
    """Regelprüfung einer Stichwortliste; liefert Fehlertexte."""
    err, seen = [], {}
    for v in kws:
        n = norm(v)
        if n in seen: err.append('Duplikat: %s / %s' % (v, seen[n]))
        seen[n] = v
        if ',' in v: err.append('Komma: ' + v)
        if v != v.strip() or not v: err.append('Leerraum/leer: %r' % v)
        if n in ('app', 'apps', 'icon', 'logo', 'website', 'internetseite'): err.append('unzulässig: ' + v)
        if APO.search(v) and norm(re.sub(r'\s{2,}', ' ', APO.sub('', v)).strip()) not in {norm(x) for x in kws}: err.append('Variante ohne Apostroph fehlt: ' + v)
    if n_concepts is not None and not 5 <= n_concepts <= 10: err.append('%d Begriffe (Soll 5 bis 10)' % n_concepts)
    return err

def check_all():
    """Prüft alle PNGs im Ordner und nennt die, die nicht dem Schema entsprechen (= neu oder fehlerhaft)."""
    bad = []
    for sub in sorted(os.listdir(ROOT)):
        sp = os.path.join(ROOT, sub)
        if not os.path.isdir(sp) or sub == 'Homescreen': continue   # Homescreen hat einen eigenen Ablauf (homescreen.mjs)
        for f in sorted(os.listdir(sp)):
            if not f.lower().endswith('.png'): continue
            try: h, t, de, k = read_meta(find_xmp(open(os.path.join(sp, f), 'rb').read())[4])
            except AssertionError as ex: bad.append((sub, f, str(ex))); continue
            e = []
            if not h or t != [h] or de != [h]: e.append('Headline/Titel/Beschreibung')
            if not k: e.append('keine Stichwörter')
            else:
                if h not in k: e.append('Titel fehlt in den Stichwörtern')
                e += check(k)
            if e: bad.append((sub, f, '; '.join(e)))
    return bad

def backup(files, path):
    """Sichert die rohe XMP-Struktur der Dateien ('Ordner/Datei.PNG') vor dem Schreiben als JSON."""
    res = {f: find_xmp(open(os.path.join(ROOT, f), 'rb').read())[4] for f in files}
    json.dump(res, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    return len(res)
```

Beispiel:

```python
import sys, os; sys.path.insert(0, os.path.expanduser('~/work')); import xmp_tools as T
print(T.check_all())
namen = ['Netflix', 'Netflix Inc.']
begriffe = ['Video-Streaming', 'Streamingdienst=Streaming Service', 'Unterhaltung=Entertainment', 'Filme=Movies', 'Serien=TV Series', 'Streaming']
liste = T.kw(namen, begriffe); print(T.check(liste, len(begriffe)))
f = 'App Store mit Header/IMG_5713.PNG'
T.backup([f], T.ROOT + '/metadaten-backup-2026-12-01-neue-screenshots.json')
T.write_meta(T.ROOT + '/' + f, 'Netflix', liste)               # Probelauf
T.write_meta(T.ROOT + '/' + f, 'Netflix', liste, apply=True)   # schreiben
```

## 6. Antwort an den Nutzer

Knapp und auf Deutsch, ohne Fazit. Je Datei: alter und neuer Dateiname, erkannte App, gesetzter Titel. Dazu die getroffenen Annahmen, unsichere Zuordnungen, Namen und Eigentümer ohne Beleg, bewusst weggelassene Namen. Die Quellen als Links. Bei vielen Dateien die Liste der geschriebenen Stichwörter als `.md` per `SendUserFile` schicken. Backup-Datei nennen.

## Hinweise zur Shell-VM

- Dateinamen mit Umlauten können als NFD gespeichert sein. Namen vor dem Vergleichen mit `unicodedata.normalize('NFC', …)` angleichen.
- Befehle über etwa 130 KB lehnt `device_bash` ab. Größere Dateien in mehreren kleinen Schritten schreiben.
- `rm` ist gesperrt, `mv` funktioniert. Löschen nur nach `device_request_delete_permission`.
- Dateien immer per Skript ändern, nie Inhalte aus einer gekürzten Ausgabe neu abtippen.
