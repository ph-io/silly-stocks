---
name: beschriftung
description: Allgemeine Regeln für Titel, Beschreibung und Stichwörter (XMP) aller Bilder in silly-stocks – Screenshots, Logo-Fotos, Website-Fotos und die Einträge in logos/logos.json. Lesen, bevor Metadaten geschrieben, geplant oder geprüft werden. tagger.mjs und homescreen.mjs laden diese Datei als System-Prompt.
---

# Beschriftung: Titel, Beschreibung, Stichwörter

Diese Regeln gelten für alle Bilder in silly-stocks. Die Skills `neue-screenshots` und `neue-logos` sowie die Scripts `tagger.mjs` und `homescreen.mjs` verweisen hierher. Dort steht nur, was für ihren Fall zusätzlich gilt. Die Bilder sind für eine Bildagentur (redaktionelle Nutzung).

## 1. Felder

| Feld | Inhalt |
| --- | --- |
| `photoshop:Headline` | Name |
| `dc:title` | Name, identisch |
| `dc:description` | Name, identisch |
| `dc:subject` | Stichwörter |

Ausnahme Website-Fotos (`web-shooter.mjs`): `dc:description` ist Domain und Name, dazu kommt `dc:source` mit der URL.

- **Name** ist der Name der App, Marke oder Firma, wie sie gängig geschrieben wird. Bei Apps ist das der Name in der App oder im App Store: `ABOUT YOU`, `Pokémon GO`, `PSG Official`, `VfL Wolfsburg to go`. Keine Beschreibung des Inhalts.
- Zeigt ein Bild mehrere Marken, sind es alle Namen: von links nach rechts, dann von oben nach unten, durch Komma getrennt, die letzten beiden mit „und“ (`Facebook, Instagram und Snapchat`).
- **Gegenstand** ist nur die abgebildete App, Marke oder Firma. Sponsoren, Werbebanner, Partner, die App-Store-Oberfläche und Systemelemente (Statusleiste, Dock, Apple, iPhone, iOS) sind nicht der Gegenstand und kommen weder in den Namen noch in die Stichwörter. Beispiel für den Fehler: FC Bayern München mit dem Sponsor Telekom.
- Erkennst du eine Marke nicht sicher, rate nicht. Lass Name und Stichwörter dann leer.

## 2. Stichwörter

Reihenfolge, je Marke:

1. gängiger Name, danach weitere Namen derselben App, wenn sie abweichen: Name unter dem Icon, Name im App Store, Name mit Firmenvorsatz (`Gemini`, `Google Gemini`; `Copilot`, `Microsoft Copilot`) und der frühere Name nach einer Umbenennung (`Vibe`, `Le Chat`). Keine Untertitel aus dem App Store.
2. offizieller Firmenname, falls er abweicht (`ABOUT YOU SE & Co. KG`)
3. Muttergesellschaft mit gängigem und offiziellem Namen, falls es eine gibt (`Zalando`, `Zalando SE`). Bei einer belegten Konzernkette folgen die höheren Ebenen bis zur Konzernspitze (RTL+: RTL Deutschland, RTL Group, Bertelsmann).
4. 5 bis 10 allgemeine Begriffe für Branche oder Kategorie, auf Deutsch. Jedem folgt der englische Begriff, aber nur wenn es ein anderes Wort ist (`Künstliche Intelligenz`, `Artificial Intelligence`). Unterscheidet er sich nur durch Bindestrich, Leerzeichen oder Schreibung (`Cloud-Computing`, `Cloud Computing`), entfällt er. Die Zahl zählt die deutschen Begriffe, die Namen zählen nicht. Das gilt auch, wenn ein Bild mehrere Marken zeigt. Gemeinsame Begriffe zählen dann für jede Marke, zu der sie passen.

Die Begriffe decken drei Ebenen ab, vom Allgemeinen zum Speziellen. Das gilt für jede App, auch wenn ihre Kategorie unten nicht steht:

- **Branche:** ein bis zwei Oberbegriffe aus dieser Liste: Finanzen=Finance; Versicherung=Insurance; Einzelhandel=Retail; Lebensmittelhandel=Grocery Retail; Gastronomie=Hospitality; Essen und Trinken=Food and Drink; Medien=Media; Unterhaltung=Entertainment; Musik=Music; Kommunikation=Communication; Soziale Medien=Social Media; Internet; Reisen=Travel; Luftfahrt=Aviation; Mobilität=Mobility; Gesundheit=Health; Sport; Glücksspiel=Gambling; Künstliche Intelligenz=Artificial Intelligence; Produktivität=Productivity; Cybersicherheit=Cybersecurity; Telekommunikation=Telecommunications; Bildung=Education; Karriere=Career; Energie=Energy; Immobilien=Real Estate; Behörde=Public Authority; Politik=Politics; Wirtschaft=Business; Logistik=Logistics; Technologie=Technology; Software; Smart Home; Fotografie=Photography; Kultur=Culture; Veranstaltungen=Events; Wohltätigkeit=Charity. Passt keiner, einen ebenso allgemeinen Begriff nehmen.
- **Art der App:** was sie ist (`Chatbot`, `Streamingdienst`, `Online-Shop`, `Messenger`, `Banking-App`). Steht die Kategorie in der Tabelle unten, kommen ihre Begriffe hinein, soweit sie auf die App zutreffen (`Bundesliga` nur bei Bundesliga-Vereinen, `Zeitung` nur bei Zeitungen, `Online-Casino` nur mit Casino-Angebot).
- **Funktionen und Inhalte:** was man mit der App typischerweise tut oder findet (`Flugbuchung`, `Essenslieferung`, `Fußball`, `Filme`). Nicht, was fast jede App nebenbei kann (Suche, Konto, Benachrichtigungen).

Prüffrage: Würde jemand, der einen Artikel über diese Branche, diese Art von App oder diese Funktion bebildert, mit dem Begriff suchen? Und fehlt ein Begriff, mit dem er suchen würde? Apps derselben Kategorie bekommen dieselben Grundbegriffe, auch wenn sie in verschiedenen Läufen beschriftet werden.

Regeln für alle Stichwörter:

- Keine Duplikate. Verglichen wird ohne Leerzeichen, Bindestriche, Unterstriche und Groß-/Kleinschreibung. „+“ zählt mit (`Paramount+` ist ein anderer Name als `Paramount`). Auch Abkürzungen sind Duplikate (nicht `FAZ` und `F.A.Z.`; nicht `KI` und `AI` neben `Künstliche Intelligenz`). Branchenbegriffe, die mehrere Marken eines Bildes teilen, stehen nur einmal.
- Von Schreibvarianten nur die mit Bindestrich: `Online-Shop`, nicht zusätzlich `Online Shop`; `Shopping-App`, nicht zusätzlich `Shopping App`.
- Kein Komma in einem Stichwort: `X Inc.`, nicht `X, Inc.`.
- Apostroph: Enthält ein Stichwort einen Apostroph (`'` oder `’`), folgt direkt dahinter dieselbe Schreibweise ohne Apostroph (`McDonald's`, `McDonalds`; `McDonald's Corporation`, `McDonalds Corporation`; `Women's Fashion`, `Womens Fashion`). Das gilt für Namen und Begriffe. Die Variante ist kein Duplikat. Titel, Beschreibung und Headline behalten den Apostroph. Die Scripts ergänzen die Variante beim Schreiben selbst.
- Nicht die einzelnen Wörter `App`, `Apps`, `Icon`, `Logo`, `Website` oder `Internetseite`, außer sie gehören zum Namen. Zusammensetzungen wie `Shopping-App`, `Nachrichten-App`, `Dating-App` sind erlaubt.
- Nicht zu stark kürzen. Streaming-Dienste (Video, Audio, Sport, Live) bekommen `Streaming` selbst als Stichwort, zusätzlich zu `Video-Streaming` und Ähnlichem. Online-Shops bekommen `Online-Shopping`. Ein zulässiger Begriff, der passt, gehört hinein, solange die Grenze von 10 deutschen Begriffen hält.
- Es muss zur App oder Firma passen. Begriffe, die nur zu Sponsor, Werbung oder Store gehören, nicht übernehmen.

Standardbegriffe je Kategorie, damit die Dateien einheitlich bleiben (zu 5 bis 10 Begriffen ergänzen):

| Kategorie | Begriffe |
| --- | --- |
| Fluggesellschaft | Fluggesellschaft=Airline; Luftfahrt=Aviation; Reisen=Travel; Flugbuchung=Flight Booking; Flugreisen=Air Travel |
| Fußballverein | Fußballverein=Football Club; Fußball=Football; Bundesliga; Sportverein=Sports Club; Sport |
| VPN | VPN; Virtuelles Privates Netzwerk=Virtual Private Network; Datenschutz=Privacy; Cybersicherheit=Cybersecurity; Online-Sicherheit=Online Security |
| Krypto | Kryptowährung=Cryptocurrency; Kryptobörse=Crypto Exchange; Bitcoin; Handel=Trading; Finanzen=Finance |
| Nachrichten | Nachrichten=News; Zeitung=Newspaper; Journalismus=Journalism; Medien=Media; Presse=Press; Nachrichten-App=News-App |
| Wetten | Sportwetten=Sports Betting; Wettanbieter=Bookmaker; Glücksspiel=Gambling; Online-Wetten=Online Betting; Online-Casino; Wett-App |
| Mobile Spiele | Unterhaltung=Entertainment; Mobiles Spiel=Mobile Game; Videospiel=Video Game; Gaming; dazu Genre (Strategiespiel=Strategy Game) und Multiplayer, wenn passend |
| Online-Shop | Online-Shop; E-Commerce; Onlinehandel=Online Retail; Einzelhandel=Retail; Online-Shopping; Shopping-App |
| Streaming | Video-Streaming; Streamingdienst=Streaming Service; Unterhaltung=Entertainment; Streaming |
| KI-Assistent | Künstliche Intelligenz=Artificial Intelligence; Generative KI=Generative AI; Chatbot; KI-Assistent=AI Assistant; Sprachmodell=Language Model; Produktivität=Productivity; bei Agenten KI-Agent=AI Agent, bei Coding-Funktionen Programmierung=Programming |
| Bank | Finanzen=Finance; Bank; Banking; Online-Banking; Mobile Banking; Banking-App |
| Broker | Finanzen=Finance; Aktien=Stocks; Börse=Stock Exchange; Geldanlage=Investing; Broker; ETF |
| Zahlungsdienst | Finanzen=Finance; Zahlungsverkehr=Payments; Mobiles Bezahlen=Mobile Payment; Geldtransfer=Money Transfer; Fintech |
| Versicherung | Versicherung=Insurance; Finanzen=Finance; Versicherungs-App=Insurance App; Versicherungsmanagement=Insurance Management |
| Krankenkasse | Gesundheit=Health; Versicherung=Insurance; Krankenkasse; Krankenversicherung=Health Insurance; Gesetzliche Krankenversicherung=Statutory Health Insurance |
| Apotheke | Gesundheit=Health; Apotheke=Pharmacy; Online-Apotheke=Online Pharmacy; Medikamente=Medication; E-Rezept=E-Prescription; Medizin=Medicine |
| Supermarkt | Lebensmittelhandel=Grocery Retail; Einzelhandel=Retail; Supermarkt=Supermarket; Lebensmittel=Groceries; Angebote=Offers; Einkaufen=Shopping; bei Discountern Discounter=Discount Store |
| Essenslieferung | Gastronomie=Hospitality; Lieferdienst=Delivery Service; Essenslieferung=Food Delivery; Essen bestellen=Food Ordering; Online-Bestellung=Online Ordering; Restaurant |
| Baumarkt | Einzelhandel=Retail; Baumarkt=Hardware Store; Heimwerken=DIY; Haus und Garten=Home and Garden; Werkzeug=Tools |
| Messenger | Kommunikation=Communication; Messenger; Chat; Instant Messaging; Messaging-App |
| Soziales Netzwerk | Soziale Medien=Social Media; Soziales Netzwerk=Social Network; Kommunikation=Communication; Community |
| Dating | Soziale Medien=Social Media; Dating; Online-Dating; Dating-App; Partnersuche=Matchmaking |
| E-Mail | Kommunikation=Communication; E-Mail; E-Mail-Dienst=Email Service; Postfach=Mailbox; Produktivität=Productivity |
| Büro und Zusammenarbeit | Produktivität=Productivity; Zusammenarbeit=Collaboration; Bürosoftware=Office Software; Videokonferenz=Video Conference; Kommunikation=Communication |
| Cloud-Speicher | Produktivität=Productivity; Cloud-Speicher=Cloud Storage; Dateifreigabe=File Sharing; Datensicherung=Backup; Dateiverwaltung=File Management |
| Browser | Internet; Webbrowser; Browser; Surfen=Browsing; Datenschutz=Privacy |
| Antivirus | Cybersicherheit=Cybersecurity; Virenschutz=Virus Protection; Antivirus; Mobile Sicherheit=Mobile Security; Datenschutz=Privacy |
| Passwort-Manager | Cybersicherheit=Cybersecurity; Passwort-Manager=Password Manager; Authentifizierung=Authentication; Datensicherheit=Data Security; Datenschutz=Privacy |
| Mobilfunk | Telekommunikation=Telecommunications; Mobilfunk=Mobile Network; Mobilfunkanbieter=Mobile Carrier; Internetanbieter=Internet Provider; Kundenservice=Customer Service |
| Navigation | Mobilität=Mobility; Navigation; Karten=Maps; Routenplanung=Route Planning; Verkehr=Traffic |
| Öffentlicher Nahverkehr | Mobilität=Mobility; Öffentlicher Nahverkehr=Public Transport; Tickets; Navigation |
| Fahrdienst | Mobilität=Mobility; Fahrdienst=Ride-Hailing; Taxi; Personenbeförderung=Passenger Transport |
| Autovermietung | Mobilität=Mobility; Reisen=Travel; Autovermietung=Car Rental; Mietwagen=Rental Car; Fahrzeugmiete=Vehicle Rental |
| Elektromobilität | Mobilität=Mobility; Elektromobilität=Electric Mobility; E-Auto=Electric Car; Laden=Charging; Ladestationen=Charging Stations; Ladesäulen=Charging Points |
| Tanken | Mobilität=Mobility; Tanken=Refueling; Tankstelle=Gas Station; Spritpreise=Fuel Prices; Kraftstoffe=Fuels; Preisvergleich=Price Comparison |
| Reisebuchung | Reisen=Travel; Reisebuchung=Travel Booking; Hotelbuchung=Hotel Booking; Online-Reisebüro=Online Travel Agency; Urlaub=Vacation; Unterkünfte=Accommodations |
| Musik und Audio | Musik=Music; Musik-Streaming=Music Streaming; Audio-Streaming; Streamingdienst=Streaming Service; Streaming; Podcasts |
| Mediathek | Medien=Media; Öffentlich-rechtlicher Rundfunk=Public Broadcasting (nur bei ARD, ZDF und Co.); Mediathek=Media Library; Fernsehen=Television; Video-Streaming; Streaming |
| Jobsuche | Karriere=Career; Jobsuche=Job Search; Jobbörse=Job Board; Arbeitsmarkt=Labor Market |
| Bildung | Bildung=Education; Lernen=Learning; E-Learning |
| Kochen | Essen und Trinken=Food and Drink; Kochen=Cooking; Rezepte=Recipes; Küche=Kitchen; Kochbuch=Cookbook |

Feste Übersetzungen: Ein deutscher Begriff hat immer dieselbe englische Entsprechung, auch außerhalb seiner Kategorie, so wie in Liste und Tabelle. Gattungen im Singular (`Restaurant`, nicht `Restaurants`). Im Bestand uneinheitlich, ab jetzt so: `Online-Bestellung=Online Ordering`, `Geldanlage=Investing`, `Angebote=Offers`, `Bekleidung=Clothing` (nicht `Kleidung`), `Essen bestellen=Food Ordering`, `Partnersuche=Matchmaking`, `Musik-Streaming=Music Streaming`, `Altersvorsorge=Retirement Planning`, `Wirtschaft=Business`. `Vorsorge` allein ist mehrdeutig, stattdessen `Altersvorsorge` oder `Gesundheitsvorsorge=Preventive Care`.

Weitere feste Schreibweisen: `Künstliche Intelligenz=Artificial Intelligence`, `Fußball=Football` (nicht Soccer), `Kryptobörse`, `Online-Shop`, `Streamingdienst`.

Beispiele (Name → Stichwörter):

- Netflix → Netflix, Netflix Inc., Video-Streaming, Streamingdienst, Streaming Service, Unterhaltung, Entertainment, Filme, Movies, Serien, TV Series, Streaming
- Claude → Claude, Anthropic, Anthropic PBC, Künstliche Intelligenz, Artificial Intelligence, Generative KI, Generative AI, Chatbot, KI-Assistent, AI Assistant, Sprachmodell, Language Model, Produktivität, Productivity
- Facebook, Instagram und Snapchat (ein Bild, drei Marken) → Facebook, Instagram, Meta, Meta Platforms Inc., Snapchat, Snap, Snap Inc., Soziales Netzwerk, Social Network, Soziale Medien, Social Media, Foto-Sharing, Photo Sharing, Kommunikation, Communication, Messenger, Unterhaltung, Entertainment

## 3. Firmen und Muttergesellschaften

Offizielle Namen und Eigentümer ändern sich laufend (am 26.11.2026 waren bei mehreren Dateien Namen veraltet).

- Mit Websuche: für jede neue Marke prüfen, bevorzugt Primärquellen (Impressum, AGB, Nutzungsbedingungen, Pressemitteilung der Firma, SEC-Unterlagen wie der Anhang EX-21, Handelsregister, Lobbyregister). Jeden Beleg als Link festhalten. Namen ohne Suchbeleg in der Antwort als solche nennen.
- Ohne Websuche (Scripts): nur eintragen, was sicher bekannt ist. Im Zweifel weglassen.
- Rechtsformen und Konzernnamen, die nicht belegt sind, weglassen und in der Antwort nennen.
- Nicht eintragen: Privatpersonen als Entwickler, außerdem Entwickler, die sich nicht sicher zuordnen lassen (bisher Lemon, OpenCode, Sparkasse, Venom, betstar, Raya).
- Nach Übernahmen die aktuelle Muttergesellschaft nehmen, nicht die frühere. Bei Rechtsformwechseln den neuen Namen (N26 Bank SE, nicht N26 Bank GmbH).
- ARD als Muttergesellschaft immer mit beiden Namen: `ARD` und `Arbeitsgemeinschaft der öffentlich-rechtlichen Rundfunkanstalten der Bundesrepublik Deutschland`.

Bereits geklärte Fälle, Stand 01.12.2026 (bei neuen Apps derselben Marken trotzdem kurz gegenprüfen): Sky Deutschland gehört zu RTL (RTL Deutschland, RTL Group), nicht mehr zu Comcast. CNBC gehört zu Versant. CNN, HBO Max, Paramount+, Pluto TV und CBS News gehören zu Skydance. Grok und X gehören zu SpaceX (SpaceXAI). Pokémon GO gehört zu Scopely (Savvy Games Group). MediaMarkt gehört zu Ceconomy und JD.com. Tipico gehört zu Banijay Gaming (Banijay Group). Lieferando gehört zu Prosus. AOL, WeTransfer, Vimeo und Evernote gehören zu Bending Spoons. Joyn gehört zu ProSiebenSat.1 (MFE). BILD, WELT und POLITICO gehören zu Axel Springer. Brigitte und Gala gehören zu Funke, stern und n-tv zu RTL Deutschland. XING gehört zu New Work SE (Burda Digital SE, Hubert Burda Media). ChatGPT: OpenAI OpCo LLC, darüber OpenAI Group PBC und OpenAI Foundation. Vibe (bis Mai 2026 Le Chat) gehört zu Mistral AI SAS. Bei DeepSeek ist der Eigentümer nicht eindeutig belegt (High-Flyer oder Liang Wenfeng persönlich), nur Hangzhou DeepSeek Artificial Intelligence Co. Ltd. eintragen. Die Umbenennung von SpaceXAI in SpaceXSI ist seit Oktober 2026 angekündigt, aber nicht belegt; bis dahin SpaceXAI.
