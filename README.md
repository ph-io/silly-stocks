# silly-stocks

Logos werden als iPhone-Bildschirmbilder aufbereitet. Danach zeigt das iPhone sie nacheinander an, und die Kamera fotografiert jedes einzelne.

## Voraussetzungen

```sh
brew install gphoto2           # Kamera per USB
brew install exiftool          # für --embed und yarn tag
yarn install
```

Für `yarn tag` und `yarn homescreen` außerdem: eingeloggte `claude` CLI.

iPhone-App zur Anzeige: `ios/SillyStocksApp.xcodeproj` (Safari geht zum Testen auch).

## Befehle

| Befehl | Was passiert |
| --- | --- |
| `yarn logos` | SVGs aus `logos/src` zu Light/Dark-PNGs in `logos/output` |
| `yarn shoot` | Logos aus `logos/output/png` anzeigen und fotografieren |
| `yarn shoot:screenshots` | Bilder aus `screenshots` anzeigen und fotografieren |
| `yarn shoot:dry` | Nur Anzeige testen, ohne Kamera |
| `yarn shoot:web [urls.csv]` | Websites in Safari öffnen, Logo in die Bildschirmmitte schieben, fotografieren |
| `yarn tag <ordner>` | CR3s per Claude verschlagworten (Caption + Keywords) |
| `yarn homescreen` | Homescreen-Screenshots aus `screenshots/Homescreen/Neu`: Kopfzeile ersetzen, App erkennen, umbenennen, verschlagworten, nach `Apps` verschieben |
| `yarn homescreen:mix` | Aus `<App>_Middle-Center_Dark` und `_Light` in `Apps` die Variante `_MixedDarkLight-Icon` bauen: dunkler Homescreen, helles Icon |

Ein anderer Bildordner geht als Argument: `yarn shoot logos/output/png/centered` oder  `yarn shoot "screenshots/App Store mit Header/To do"`.

Titel und Keywords der Aufnahmen kommen bei Logos aus `logos/logos.json`. Liegt der Bildordner unter `screenshots/`, übernimmt der Shooter sie per exiftool aus den Metadaten der Bilder selbst (`dc:title`, sonst `photoshop:Headline`, und `dc:subject`).

Nachträglich für schon vorhandene Sidecars: `node retag-sidecars.mjs "<Ordner mit CR3/XMP>"` zeigt die Zuordnung (Headline der Sidecar = Name des Screenshots), mit `--apply` sichert es die Sidecars neben den Ordner und schreibt Titel, Beschreibung, Headline und Keywords aus den Screenshots hinein. Alle anderen Felder bleiben erhalten.

## Ausgabe

Zu Beginn und am Ende des Durchlaufs spielt der Mac einen Ton.

Die Fotos landen in `ingest/` und sind fortlaufend nummeriert, zum Beispiel `0001.CR3` mit `0001.xmp`. Titel und Beschreibung im XMP sind der Name aus `logos/logos.json`. In `dc:subject` stehen Name, offizieller Name (ohne Komma) und die Keywords. Ohne Eintrag in der JSON (z. B. bei Screenshots) steht der Dateiname als Titel und Beschreibung, Keywords entfallen. `ingest/shots.csv` hält fest, welches Logo zu welcher Datei gehört.

## Optionen für `yarn shoot`

```
--out <dir>        Zielordner                                  [./ingest]
--start <n>        Mit Bild Nr. n beginnen (zum Fortsetzen)     [1]
--shots <n>        Aufnahmen pro Logo                          [1]
--settle <ms>      Wartezeit nach Anzeige vor dem Auslösen      [800]
--fit <cover|contain>  Darstellung auf dem iPhone              [cover]
--dark / --light   Nur Dark-Versionen (Name endet auf _dark) bzw. nur helle
--listed           Nur börsennotierte Firmen (listed in logos.json gesetzt)
--listed=false     Nur nicht börsennotierte, auch Bilder ohne Eintrag in logos.json
--port <n>         Port des Webservers                         [8080]
--embed            XMP in die CR3 schreiben statt Sidecar
--dry-run          Ohne Kamera
--no-pause         Vor dem Start nicht auf Enter warten
```

Beispiel: `yarn shoot --start 42 --shots 2` oder `yarn shoot --listed --light`

Mit Filter zählt `--start` in der gefilterten Liste. Zum Fortsetzen dieselben Filter wieder angeben. Der Hinweis beim Abbruch nennt sie mit.

Optionen für `yarn logos`: `--width 1206 --height 2622 --logo 1072`

## Websites fotografieren mit `yarn shoot:web`

`yarn shoot:web urls.csv` liest eine Website pro Zeile, die Felder sind durch Semikolon getrennt:

```
Domain;Name;Keywords;Status
github.com;GitHub;Software, Entwicklung, Code;
otto.de;OTTO;Onlineshop, Versandhandel;2026-11-24
```

- **Domain** ohne `http(s)://`, ohne `www.` und ohne Pfad. Geöffnet wird `https://<domain>`.
- **Name** ist Pflicht.
- **Keywords** sind durch Komma getrennte Stichwörter.
- **Status** ist das Datum der letzten Aufnahme. Das Script trägt es ein, sobald alle Modi einer Website durch sind. Zeilen mit Status überspringt es. Für eine neue Aufnahme leerst du das Feld. Nach einem Abbruch startest du das Script einfach neu.

Kopfzeile, leere Zeilen und Zeilen mit `#` werden ignoriert. Felder in Anführungszeichen gehen nicht, Name und Keywords dürfen also kein Semikolon enthalten. Für jede Website:

1. Das Script schaltet auf hell: Das System geht in den Light Mode, und die Bildschirme werden weiß. Alle Apps außer Safari werden ausgeblendet, Dock und Menüleiste blenden sich automatisch aus. Den weißen Hintergrund liefert ein randloses Fenster über Schreibtischbild, Icons und Widgets. Das Schreibtischbild selbst bleibt unverändert.
2. Safari lädt die Seite in einem Fenster mit fester Größe (1440×900 pt).
3. Cookie-Banner werden automatisch weggeklickt, soweit das geht. Banner in fremden iframes, etwa von Sourcepoint, bleiben stehen.
4. Das Script sucht das Logo der Seite. Dann verschiebt es das Fenster so, dass der Mittelpunkt des Logos genau in der Bildschirmmitte liegt. Den Mittelpunkt bestimmt es pixelgenau aus einem Bildschirmausschnitt, transparente Ränder zählen nicht mit.
5. Das Script holt das Terminal nach vorn und wartet auf Enter. Vorher kannst du übrig gebliebene Banner von Hand wegklicken. Mit `s` + Enter überspringst du die Seite.
6. Das Script blendet das Terminal wieder aus, misst neu und löst die Kamera aus. Das ist das helle Foto.
7. Das Script schaltet auf dunkel: Das System geht in den Dark Mode, die Bildschirme werden schwarz. Seiten mit eigenem Dark Mode stellen dabei um. Das Logo wird neu gesucht und neu platziert, dann löst die Kamera ein zweites Mal aus.

Im XMP landen der Name als Titel, Domain und Name als Beschreibung (`github.com – GitHub`), die Keywords als Stichwörter (`dc:subject`) und die URL als `dc:source`. `yarn tag` ersetzt Titel, Beschreibung und Stichwörter später, nutzt die alten Werte aber als Hinweis. `dc:source` bleibt.

Die Fotos landen nummeriert in `ingest/`, das Protokoll mit der Spalte `modus` (hell/dunkel) in `ingest/web-shots.csv`. Seiten ohne erkennbares Logo werden übersprungen und mit Grund protokolliert.

Am Ende, bei einem Fehler und bei Ctrl-C setzt das Script alles zurück: Dark Mode, Dock, Menüleiste und die ausgeblendeten Apps. Nur ein hartes Beenden (`kill -9`) lässt den Hintergrund stehen. Dann hilft `pkill -f "osascript -l JavaScript"`.

Tipp: Fokus „Nicht stören“ einschalten. Mitteilungen liegen sonst über allem und landen im Foto.

Einmalig einrichten:

1. Safari: Einstellungen > Erweitert > „Funktionen für Webentwickler anzeigen“. Dann Entwickler > Entwickler-Einstellungen > **„JavaScript von Apple Events erlauben“**.
2. Beim ersten Lauf erlauben, dass VS Code bzw. das Terminal Safari und System Events steuert.
3. Systemeinstellungen > Datenschutz & Sicherheit > **Bildschirmaufnahme**: VS Code bzw. das Terminal erlauben. Ohne diese Berechtigung nimmt das Script die Mitte der Element-Box, und Ränder im Logo-Bild verschieben die Mitte.
4. Safari-Zoom auf 100 % (Cmd-0). Seitenleiste und Statusleiste aus, kein Vollbild.

```
--display <n>      Bildschirm für die Mitte (Liste beim Start)  [1 = Hauptbildschirm]
--light            Nur das helle Foto
--dark             Nur das dunkle Foto (ohne beide: hell und dunkel)
--window <WxH>     Fenstergröße in Punkten                      [1440x900]
--settle <ms>      Wartezeit nach dem Laden                     [1500]
--shots <n>        Aufnahmen pro URL und Modus (hell/dunkel)    [1]
--out <dir>        Zielordner                                   [./ingest]
--embed            XMP in die CR3 schreiben statt Sidecar
--dry-run          Ohne Kamera (Hell/Dunkel und Ausblenden laufen trotzdem)
--no-pause         Nicht auf Enter warten, voll automatisch
```

Beispiel: `yarn shoot:web urls.csv --display 2 --dry-run`

## Beschriftungsregeln

Die Regeln für Titel, Beschreibung und Stichwörter stehen an einer Stelle: [skills/beschriftung.md](skills/beschriftung.md). `tagger.mjs` und `homescreen.mjs` laden die Datei zur Laufzeit als System-Prompt. Die Skills `neue-screenshots` und `neue-logos` verweisen darauf. Werden die Skills in claude.ai hochgeladen, muss `beschriftung.md` als eigener Skill mit hoch.

## Verschlagworten mit `yarn tag`

`yarn tag ingest` geht über alle CR3-Dateien im Ordner und seinen Unterordnern. Für jede Datei:

1. Die eingebettete Vorschau wird mit sharp zu einem Thumbnail.
2. `claude -p` erkennt darauf die App bzw. Firma. Vorhandene Titel, Beschreibungen und Keywords aus CR3 und XMP gehen als Hinweis mit.
3. Die deutsche Caption landet in Titel und Beschreibung, die Keywords ersetzen die alten. Geschrieben wird in die CR3 und, falls vorhanden, in die XMP-Sidecar-Datei.

Modell, Effort und Thumbnail-Größe stehen als Konstanten oben in `tagger.mjs` (`MODEL`, `EFFORT`, `THUMB_EDGE`).

Das Script überschreibt die Originale ohne Backup. Erst an einer Kopie testen.

## Homescreen-Screenshots mit `yarn homescreen`

iPhone-Screenshots (1206×2622) mit einem App-Icon auf dem Homescreen kommen nach `screenshots/Homescreen/Neu`. Das Hintergrundbild muss dasselbe sein wie in `Base-Dark.PNG` und `Base-Light.PNG`. Ablauf:

1. Je Datei, ohne Claude: Dark oder Light wird per Pixelvergleich mit den beiden Base-Bildern erkannt. Das Icon wird per Vergleich mit der Base gefunden, Dock und Seitenpunkte ausgenommen. Die Position wird grob benannt: Zeilen 1–2 `Top`, 3–4 `Middle`, 5–6 `Bottom`; Spalte 1 `Left`, 2–3 `Center`, 4 `Right`.
2. Erkennen: Die Ausschnitte mit Icon und Namen gehen gesammelt an `claude -p`, bis zu 20 je Aufruf (`BATCH`). Claude liefert nur den App-Namen. Jeder Aufruf hat eine feste Grundlast von 2.000–3.000 Token, darum wird gesammelt.
3. Beschriften, je App nur einmal: Gibt es die App schon in `screenshots/App Store ohne Header` oder `mit Header` oder aus einem früheren Lauf in `Apps`, kommen Titel, Stichwörter und Dateiname von dort. Sonst beschriftet `claude -p` sie nach `skills/beschriftung.md`, und alle weiteren Screenshots dieser App bekommen dieselben Metadaten.
4. Je Datei: Die Kopfzeile (Uhrzeit, Empfang, WLAN, Akku, Dynamic Island, Zeilen 0–199) kommt aus der passenden Base. Der Rest bleibt pixelgleich. Die Datei wird als `<App>_<Position>_<Dark|Light>.png` mit Metadaten geschrieben und geprüft (Pixel und Felder). Danach wird sie nach `Apps` verschoben, und das Original in `Neu` wird gelöscht.

Bei einem Fehler bleibt das Original in `Neu`. Fehler sind zum Beispiel: Hintergrund passt zu keiner Base, kein Icon oder mehrere Icons, App nicht erkannt, Name in `Apps` schon vergeben.

## Dark mit Light-Icon: `yarn homescreen:mix`

Baut für jede App mit `<App>_Middle-Center_Dark.png` und `<App>_Middle-Center_Light.png` in `screenshots/Homescreen/Apps` die Datei `<App>_Middle-Center__MixedDarkLight-Icon.png`. Hintergrund, Label und Dock kommen aus Dark, das Icon aus Light. Das Icon sitzt dort, wo das Dark-Icon war, damit es zum Label passt. Die XMP-Metadaten und die Änderungszeit kommen aus der Dark-Datei.

Das Icon wird mit der Maske `helper-images/icon-mask.png` eingesetzt (192×192, Deckung 0–255). Fehlt die Maske, berechnet das Skript sie aus allen Paaren und speichert sie. An den kantengeglätteten Randpixeln wird der helle Hintergrund herausgerechnet und der dunkle eingesetzt. So entsteht kein heller Saum.

Übersprungen werden Apps, deren Icon in Dark oder Light nicht genau 192×192 groß erkannt wird. Das sind gedrehte Icons im Wackelmodus oder Icons, deren Rand sich nicht vom Hintergrund abhebt. Ebenso Apps, bei denen das Label weniger als 4 px unter dem Icon beginnt. Vorhandene Dateien werden nie überschrieben. Ein zweiter Lauf baut also nur, was fehlt.
