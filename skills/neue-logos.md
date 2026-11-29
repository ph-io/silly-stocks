---
name: neue-logos
description: Neue Logo-SVGs in silly-stocks aufnehmen: benennen, Dunkelvarianten, logos.json pflegen, prüfen. Lesen, sobald neue Dateien in logos/src liegen oder neue Marken ergänzt werden sollen.
---

# Neue Logos aufnehmen

Projekt: `/Users/p/Desktop/Projekte/silly-stocks` (in der Shell `$HOME/mnt/silly-stocks`, vorher mit `ls $HOME/mnt` prüfen).

| Pfad | Inhalt |
| --- | --- |
| `logos/src` | SVG-Quellen, in Git. Auch die erzeugten `_dark.svg` liegen hier. |
| `logos/output` | Erzeugte SVGs und PNGs, nicht in Git. |
| `logos/logos.json` | Stammdaten je Marke. `shooter.mjs` (`yarn shoot`) findet den Eintrag über den Dateinamen. Es schreibt `name` und `keywords` in die Metadaten und filtert mit `--listed` nach `listed`. |
| `logo-variants.mjs` | Erzeugt Dunkelvarianten und PNGs (`yarn logos`). |

Das Fotografieren (`yarn shoot`) braucht Kamera, iPhone und den Mac des Nutzers und gehört nicht zu dieser Aufgabe.

## 1. Benennen

Format: `Marke_Num.svg`, Dunkelvariante `Marke_Num_dark.svg`.

- **Marke** ist der gängige Markenname in üblicher Schreibweise ohne Rechtsformzusatz (Inc, Corp, LLC, GmbH). Leerzeichen, Bindestriche und Apostrophe bleiben: `Amazon Web Services_1.svg`, `Coca-Cola_1.svg`, `McDonald's_2_dark.svg`.
- **Num** zählt die Logovarianten einer Marke ab 1. Für eine neue Variante einer vorhandenen Marke gilt: höchste vorhandene Num plus 1 (`ls logos/src | grep '^Marke_'`). Hell und Dunkel teilen sich dieselbe Num.
- Produkte mit eigenem Namen und Logo sind eigene Marken mit eigenem Eintrag, etwa Google Cloud, Microsoft Azure, Facebook Messenger, Xbox.
- Die Marke nicht allein aus dem alten Dateinamen ableiten. Bild ansehen (siehe unten). Bleibt es unklar, den Nutzer fragen.
- Umbenennen mit `mv`, vorher auf Kollisionen prüfen. Nichts überschreiben.

## 2. Dunkelvarianten und PNGs

`yarn logos` macht Folgendes:

1. Gibt es zu einer `Marke_Num.svg` keine `Marke_Num_dark.svg`, erzeugt das Script sie per Helligkeitsumkehr und speichert sie in `logos/src`. Eine vorhandene Dunkeldatei bleibt unverändert.
2. Es erweitert die Fläche auf 1206×2622 px in den Layouts `centered`, `top` und `rotated`, weiß für hell und schwarz für dunkel.
3. Es rendert PNGs nach `logos/output/png`. Alte Dateien dort löscht es nicht. Nach Umbenennungen den Ordner vorher leeren, sonst liegen Logos doppelt darin.

Den Befehl führt der Nutzer auf dem Mac aus. In der Shell-VM läuft er nicht: yarn fehlt, und `node_modules` enthält nur macOS-Binaries (darwin-arm64). Die erzeugten `_dark.svg` sind neue, noch nicht committete Dateien. Sieht eine Umkehrung schlecht aus, braucht die Marke eine eigene `_dark.svg`.

Dateien ansehen: mit `device_stage_files` in den Container holen, dort zu PNG rendern (zum Beispiel mit `@resvg/resvg-js` in einem leeren Ordner, nicht im Projekt installieren) und mit `Read` betrachten.

## 3. logos.json

Ein Eintrag je Marke. Der Key ist der Markenname ohne Num (gleich `name`). Reihenfolge alphabetisch, Groß- und Kleinschreibung ignoriert. Einrückung 4 Leerzeichen, UTF-8.

```json
"YouTube": {
    "name": "YouTube",
    "name_official": "YouTube, LLC",
    "listed": "",
    "keywords": ["Google", "Google LLC", "Videoplattform", "Video Platform", "..."]
}
```

- `name`: gängiger Firmen- oder Markenname.
- `name_official`: offizieller Firmenname mit Rechtsform. Bei Produktmarken ohne eigene Firma der Eigentümer (Android: Google LLC). Gibt es keine Firma (Bitcoin, Ethereum), bleibt der Wert `""`.
- `listed`: Börsennotierung der Firma aus `name_official`, nicht der Muttergesellschaft (YouTube, LLC ist nicht börsennotiert, auch wenn Alphabet es ist; Alphabet steht dann nur in `keywords`).
  - Format `"Börse: Kürzel"` für die Hauptnotierung (Heimatbörse): `"NASDAQ: AAPL"`, `"XETRA: BMW"`, `"TSE: 7203"`.
  - Mehrere Aktiengattungen derselben Börse trennt ` / `, Stammaktie zuerst: `"NASDAQ: GOOGL / GOOG"`, `"NYSE: BRK.A / BRK.B"`, `"XETRA: VOW / VOW3"`, `"KRX: 005930 / 005935"`.
  - Ist die Firma an mehreren Börsen gleichrangig notiert und gibt es keine eindeutige Hauptnotierung, stehen alle mit Börsenname: `"SSE: 601398 / HKEX: 1398"`, `"LSE: SHEL / Euronext Amsterdam: SHELL"`, `"NYSE: RACE / Euronext Milan: RACE"`. Ob eine Notierung gleichrangig ist, steht meist auf der Investor-Relations-Seite der Firma.
  - Nachrangige Zweitlistings und Hinterlegungsscheine (ADR, ADS, GDR) kommen nicht hinein.
  - Nicht börsennotiert, Tochterfirma, Behörde, Kryptowährung oder nur Anleihen an der Börse: `""`.
  - Börsennamen einheitlich schreiben, wie in den bestehenden Einträgen: NASDAQ, NYSE, XETRA, LSE, Euronext Paris, Euronext Amsterdam, Euronext Milan, TSE, KRX, HKEX, SSE, Tadawul. Für eine neue Börse die Schreibweise der Börse selbst übernehmen und hier ergänzen.
- `keywords`:
  - Zuerst die direkte Muttergesellschaft, falls vorhanden, mit gängigem und offiziellem Namen (Google, Google LLC). Nur eine Ebene, also bei Lamborghini Audi und nicht Volkswagen.
  - Danach 5 bis 10 allgemeine deutsche Begriffe zu Branche oder Kategorie. Jedem folgt der englische Begriff, aber nur wenn es ein anderes Wort ist (Künstliche Intelligenz, Artificial Intelligence). Unterscheidet er sich nur durch Bindestrich, Leerzeichen oder Schreibung (Cloud-Computing, Cloud Computing), entfällt er.
  - Keine Duplikate in einer Zeile.
  - Von Schreibvarianten nur die mit Bindestrich (Online-Shop, Shopping-App).
  - Kein Komma in einem Keyword (`GitHub Inc.`, nicht `GitHub, Inc.`).
  - Keine Wörter wie App, Website, Internetseite oder Logo, außer sie gehören zum Namen.

Recherche für `name_official` und Muttergesellschaft: WebSearch, bevorzugt Primärquellen (SEC-Anhang EX-21, Nutzungsbedingungen, Impressum, Handelsregister, Unternehmensseite). Jeden Beleg mit Link festhalten. Namen aus dem Gedächtnis, die nicht per Suche belegt sind, ausdrücklich als solche kennzeichnen. Nichts erfinden. Ist die rechtliche Einheit unklar, den Eintrag setzen und die Unsicherheit in der Antwort nennen.

Recherche für `listed`: Der Börsenstatus ändert sich (Börsengänge, Übernahmen, Delistings; Anthropic ist zum Beispiel seit November 2026 an der NASDAQ). Deshalb bei jeder Aufnahme neu suchen und nie aus dem Gedächtnis eintragen. Gute Belege sind die Investor-Relations-Seite der Firma, die Titelseite des 10-K (Abschnitt „Securities registered pursuant to Section 12(b)“), die Stammdatenseite der Börse und bei deutschen Werten die Deutsche Börse. Kursportale sind nur Hilfsquellen. Ist ein Wert nicht belegt, im Eintrag trotzdem das Wahrscheinlichste setzen und ihn in der Antwort als unbelegt nennen.

## 4. Prüfen

Aus dem Projektordner ausführen. Prüft Keys gegen die Dateien, Feldreihenfolge, leere Namen, das Format von `listed` (einheitlich je Firma), Duplikate, Kommas und Verbotswörter. Die Zahl der deutschen Begriffe (5 bis 10) von Hand kontrollieren.

```sh
python3 - <<'PYEOF'
import json, os, re
d = json.load(open('logos/logos.json', encoding='utf-8'))
brands = {m.group(1) for f in os.listdir('logos/src') if (m := re.fullmatch(r'(.+)_\d+(?:_dark)?\.svg', f))}
LISTED = re.compile(r'[A-Za-z][A-Za-z ]*: [A-Z0-9.]+(?: / (?:[A-Za-z][A-Za-z ]*: )?[A-Z0-9.]+)*')
norm = lambda s: re.sub(r'[\s\-]+', '', s).lower()
print(len(d), 'Einträge | Key ohne Datei:', sorted(set(d) - brands), '| Datei ohne Eintrag:', sorted(brands - set(d)))
for k, v in d.items():
    kws = v['keywords']
    if list(v) != ['name', 'name_official', 'listed', 'keywords']: print(k, 'Feldreihenfolge:', list(v))
    if not v['name']: print(k, 'name leer')
    if v.get('listed') and not LISTED.fullmatch(v['listed']): print(k, 'listed Format:', v['listed'])
    if len({norm(w) for w in kws}) != len(kws): print(k, 'Duplikat')
    for w in kws:
        if ',' in w or w != w.strip(): print(k, 'Komma oder Leerraum:', w)
        if re.search(r'\b(app|apps|website|internetseite|logo)\b', w, re.I): print(k, 'Verbotswort:', w)
by_firma = {}
for k, v in d.items(): by_firma.setdefault(v['name_official'], set()).add(v.get('listed'))
for firma, werte in by_firma.items():
    if len(werte) > 1: print('listed uneinheitlich:', firma, werte)
PYEOF
```

## 5. Antwort an den Nutzer

Knapp und auf Deutsch. Genannt werden die getroffenen Annahmen, die unsicheren Einträge und die Namen ohne Suchbeleg. Die Quellen kommen als Links in die Antwort und, bei vielen Einträgen, als `quellen.md` per `SendUserFile`.

## Hinweise zur Shell-VM

- Befehle über etwa 130 KB lehnt `device_bash` ab. Größere Dateien in mehreren kleinen Schritten schreiben.
- `rm` ist gesperrt, `mv` funktioniert.
- Dateien ändert man in der VM direkt per Skript. Nie Inhalte aus einer gekürzten Ausgabe neu abtippen.
- `logos.json` nicht komplett mit `json.dump` neu schreiben. Einige Einträge haben ihre `keywords` in einer Zeile, ein Neuschreiben würde sie umbrechen und den Git-Diff aufblähen. Stattdessen Zeilen gezielt einfügen und danach prüfen, dass `git diff --stat` nur die gewollten Zeilen zeigt.
