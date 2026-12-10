# untraced

**Bilder umwandeln, komprimieren und bearbeiten, ohne Spuren zu hinterlassen.**

untraced ist eine Web-App, die Bilder komplett in deinem Browser umwandelt,
komprimiert und bearbeitet. Es wird nichts hochgeladen. Die App zeigt dir die
Spuren, die in deinen Fotos stecken, etwa den GPS-Standort, das Kameramodell
oder die Aufnahmezeit, und entfernt sie.

**Live:** https://slide789.github.io/untraced/ · [English](README.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshot-dark.png">
  <img src="docs/screenshot.png" alt="untraced: ein HEIC-Foto mit fünf gefundenen und durchgestrichenen Spuren, Zusammenfassung „1 of 2 photos contained a location – removed“">
</picture>

Gedacht ist untraced für alle, die mit dem Handy fotografieren und die Bilder
am Computer weiterverwenden:

- **HEIC-Fotos** vom iPhone, die sonst kein Programm öffnen will.
- **Zu große Dateien** für E-Mails oder Bewerbungsportale.
- **Fotos mit Standort**, die nicht im Internet landen sollen.

## Funktionen

**Einlesen** von JPG, PNG, WebP, AVIF, GIF, BMP, TIFF, ICO, SVG und HEIC/HEIF
per Drag & Drop (auch ganze Ordner), Datei- oder Ordnerauswahl oder Einfügen
mit Strg+V. Als App installiert erscheint untraced auch im Teilen-Menü von
Android und unter „Öffnen mit“ am Desktop.

**Speichern** als:

| Format | Transparenz | Hinweis |
|---|---|---|
| JPG | nein | MozJPEG für bessere Kompression |
| PNG | ja | verlustfrei mit OxiPNG optimiert oder mit reduzierter Farbpalette |
| WebP | ja | |
| AVIF | ja | |
| GIF | ja (ganz oder gar nicht) | höchstens 256 Farben |
| BMP | nein | |
| TIFF | ja | |
| ICO | ja | 16, 32, 48 und 256 px in einer Datei |
| PDF | nein | ein PDF pro Bild oder alle Bilder in einem PDF |

**Komprimieren** mit einem Qualitätsregler für alle Bilder, bei einzelnen
Bildern überschreibbar, oder mit einer **maximalen Dateigröße in KB**: untraced
sucht die beste Qualität, die passt, und verkleinert das Bild bei Bedarf
zusätzlich.

**Größe ändern** nach längster Seite, Breite, Höhe oder Prozent, oder klassisch
**hochskalieren** um 1,5× bis 4× mit dem Lanczos-Filter (keine KI, begrenzt auf
8192 px und 40 MP).

**Transparenz**: behalten oder mit Weiß, Schwarz oder einer eigenen Farbe
füllen. Formate ohne Transparenz sagen das und füllen standardmäßig mit Weiß.

**Voreinstellungen**: Nur umwandeln, WhatsApp, E-Mail, Bewerbung, Social Media,
Website und Favicon, dazu eigene Voreinstellungen (im Browser gespeichert).

**Spuren (Metadaten)**: untraced listet auf, was es findet, nummeriert wie
Beweis-Marker: Standort (mit einem OpenStreetMap-Link, der sich erst auf Klick
öffnet), Kamera und Objektiv, Aufnahmedatum, Software und weitere Daten wie
XMP, IPTC oder ICC-Profile. Du entscheidest, was damit passiert:

- **Alle entfernen** (Standard): Nichts bleibt erhalten.
- **Auswählen**: Behalte nur Aufnahmedatum, Kamera und Objektiv, Urheber und
  Copyright, Software und, wenn du es wirklich willst, den Standort. Alles
  andere, auch Seriennummern, wird entfernt.
- **Alle behalten**: Die Metadaten bleiben, auch Standort und Seriennummern.
  Eingebettete Vorschaubilder (die noch zeigen können, was du zugeschnitten
  oder geschwärzt hast), Herstellerdaten und Farbprofile werden trotzdem
  entfernt.

Metadaten behalten geht bei JPG, PNG und WebP; bei anderen Formaten wird immer
alles entfernt. Jede Spur ist als entfernt oder behalten markiert.
Hochkantfotos bleiben richtig herum, weil die EXIF-Ausrichtung in die Pixel
übernommen wird.

**Bearbeiten** (pro Bild): frei zuschneiden oder auf 1:1, 4:5, 3:2, 16:9, 9:16
oder das Passbildformat 35 × 45 mm (nur das Format, ohne biometrische
Prüfung), um 90° drehen, horizontal oder vertikal spiegeln und mit einem
Regler gerade ausrichten.

**Schwärzen** (pro Bild): Bereiche mit einem schwarzen Balken (Standard),
verpixelt oder unscharf abdecken. Die Pixel werden in der Ausgabe wirklich
ersetzt, nicht nur überdeckt. Bei Verpixeln und Weichzeichnen warnt untraced,
dass Text darunter manchmal wiederhergestellt werden kann.

**Wasserzeichen** (alle Bilder): Text oder Logo, an einer von neun Positionen
oder gekachelt über das ganze Bild, mit einstellbarer Deckkraft und Größe.

**Animiertes GIF** aus mehreren Bildern: GIF und „Alle Bilder als ein
animiertes GIF“ wählen. Die Bilder folgen der Reihenfolge der Liste (Bilder
ziehen oder die Pfeile nutzen), mit einer Dauer pro Bild, endlos oder einer
festen Anzahl Durchläufe und einer gemeinsamen Farbpalette, damit nichts
flackert. Bilder anderer Größe werden mit Hintergrundfarbe eingepasst oder
füllen das Bild; Dithering ist optional.

**Viele Bilder**: Warteschlange mit Fortschritt, Größe und Auflösung vorher und
nachher sowie die Ersparnis pro Bild, Vergleichsansicht mit Schieberegler und
Lupe, Download einzeln oder als ZIP, Kopieren in die Zwischenablage und
Umbenennen nach Mustern wie `{name}`, `{n}`, `{date}`, `{width}` und
`{height}`. Doppelte Namen im ZIP werden automatisch durchnummeriert.

**Funktioniert offline** als installierbare App (PWA). Oberfläche auf Englisch
und Deutsch, passend zur Browsersprache. Hell- und Dunkelmodus folgen deinem
System, oder du wählst einen im Kopfbereich.

## Datenschutz

- **Nichts verlässt dein Gerät.** Dekodieren, Bearbeiten und Kodieren laufen
  komplett im Browser, in Web Workers und WebAssembly.
- **Keine Tracker, keine Analytics, keine Cookies, keine externen Anfragen.**
  Alle Bibliotheken, Codecs und Schriften gehören zur App und kommen vom selben
  Server wie die App. Eine strenge Content Security Policy
  (`connect-src 'self'`) lässt den Browser jeden Versuch blockieren, andere
  Server zu kontaktieren, und ein End-to-End-Test prüft, dass keine Anfrage die
  eigene Domain verlässt.
- **Der Kartenlink ist nur ein Link.** OpenStreetMap wird erst kontaktiert, wenn
  du bei einem Standort auf „Auf Karte zeigen“ klickst.
- **Metadaten verschwinden durch Neukodieren.** Jedes Bild wird in Pixel
  zerlegt und neu kodiert, die neue Datei enthält also nur, was untraced
  hineinschreibt. Zur Sicherheit werden Metadatenblöcke danach noch einmal aus
  der Ausgabe entfernt. Nur wenn du Metadaten behalten willst, werden sie
  wieder hineingeschrieben, neu aufgebaut aus den gewählten Originalfeldern.
- **Hosting:** Die Seite wird von GitHub Pages ausgeliefert. GitHub speichert
  dabei aus Sicherheitsgründen die IP-Adressen der Besucher (siehe
  [GitHub General Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)).
  Die App hat einen Datenschutzhinweis im Kopfbereich.
- Einstellungen, Voreinstellungen, Sprache, Farbschema und welche Bereiche der
  Einstellungen offen sind, liegen im lokalen
  Speicher deines Browsers und nirgendwo sonst.

## So funktioniert es

```
Datei ─► Typ erkennen ─► dekodieren ─► drehen ─► skalieren ─► Transparenz füllen ─► kodieren ─► Metadaten entfernen ─► (gewählte Metadaten schreiben) ─► Download / ZIP
```

1. **Typ erkennen**: Die ersten Bytes verraten das echte Format, eine HEIC-Datei
   mit der Endung `.jpg` funktioniert also trotzdem.
2. **Dekodieren**: Die meisten Formate dekodiert der Browser selbst
   (`createImageBitmap`). TIFF übernimmt UTIF.js, HEIC libheif (WebAssembly, in
   einem eigenen Worker, nur bei Bedarf geladen), SVG wird über ein
   `<img>`-Element gerendert.
3. **Verarbeitung** in einem Pool von Web Workers, damit die Seite auch bei
   Dutzenden Fotos flüssig bleibt.
4. **Kodieren** mit WebAssembly-Versionen der Codecs, die auch hinter Squoosh
   stecken (über jSquash). ZIP, PDF, ICO, BMP und die Metadaten, die du
   behalten willst (EXIF, XMP, IPTC), schreibt untraced mit eigenen kleinen
   Modulen.
5. **Zielgröße**: Eine Binärsuche über die Qualität findet in etwa sieben
   Durchläufen die höchste Qualität, die passt. Ist selbst die niedrigste
   Qualität zu groß, wird das Bild anhand des Größenverhältnisses verkleinert.
6. **Offline**: Ein Service Worker speichert beim ersten Besuch alle Dateien.

Eine ausführliche Erklärung des Codes steht in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (Englisch).

## Lokale Entwicklung

Es gibt keinen Build-Schritt: Der Ordner `app` ist die Website.

```bash
git clone https://github.com/Slide789/untraced.git
cd untraced
npm install          # nur für Tests und Bibliotheks-Updates nötig
npm start            # liefert app/ unter http://localhost:8080/ aus
```

Jeder statische Webserver funktioniert, zum Beispiel
`python3 -m http.server -d app 8080`. Auf `localhost` wird der Service Worker
übersprungen, damit Änderungen sofort sichtbar sind; mit `?sw` in der URL lässt
sich der Offline-Modus testen.

| Befehl | Was er tut |
|---|---|
| `npm test` | Unit-Tests und End-to-End-Tests |
| `npm run test:unit` | Unit-Tests (eingebauter Test-Runner von Node) |
| `npm run test:e2e` | End-to-End-Tests in Chromium (Playwright); vorher einmal `npx playwright install chromium` |
| `npm run test:e2e:all` | dasselbe in Chromium, Firefox und WebKit; vorher einmal `npx playwright install` |
| `npm run vendor` | kopiert die Bibliotheken nach einem Update aus `node_modules` nach `app/vendor` |
| `npm run precache` | aktualisiert die Dateiliste des Service Workers nach Änderungen in `app/` |

Die Testbilder in `tests/fixtures` sind erzeugt, nicht fotografiert:
`python scripts/fixtures/make_fixtures.py` (braucht `pip install pillow pillow-heif`)
legt sie an, auch eine HEIC-Datei mit GPS-Daten.
`python scripts/fixtures/full_traces.py` erzeugt `traces-full.jpg` mit allen
Arten von Metadaten für die Tests der Metadaten-Modi.

Bei jedem Push laufen die Tests in GitHub Actions; Pushes auf `main` werden auf
GitHub Pages veröffentlicht.

## Bekannte Grenzen

- **Speichern als HEIC ist nicht möglich.** HEIC nutzt die HEVC-Kompression,
  die patentrechtlich geschützt ist; es gibt keinen Encoder, der frei in einer
  Web-App ausgeliefert werden darf. AVIF komprimiert ähnlich gut und
  funktioniert überall, wo untraced läuft.
- **Animierte GIFs als Eingabe:** Es wird nur das erste Bild übernommen.
  Animationen von untraced sind an der längsten Seite höchstens 1920 px groß.
- **Bearbeitungen gelten pro Bild.** Zuschnitt und geschwärzte Bereiche werden
  nicht auf andere Bilder übertragen; das Wasserzeichen gilt für alle.
- **Sehr große Bilder** (über etwa 50 Megapixel) können an die Speichergrenze
  des Browsers stoßen, besonders auf Handys. untraced zeigt dann eine Warnung.
- Farbprofile werden nicht übernommen: Fotos mit großem Farbraum wandelt der
  Browser beim Dekodieren nach sRGB um (HEIC wird ohne Farbmanagement dekodiert).
- Die automatischen Tests laufen in Chromium, Firefox und WebKit (der Engine von
  Safari) auf dem Desktop, vor und nach jedem Deployment. Echte Smartphones und
  Tablets sind nicht durch automatische Tests abgedeckt.

## Roadmap

- **v1.0** – Umwandeln, Komprimieren, Größe ändern, Metadaten entfernen, PWA ✓
- **v1.1** – Bearbeiten: Zuschneiden, Drehen, Schwärzen, Wasserzeichen ✓
- **v1.2** – kompakteres Design, Dunkelmodus, Wahl beim Behalten von
  Metadaten, mehrere Bilder → animiertes GIF ✓
- **v1.3** – geplant: Video → GIF (MP4 und WebM, mit Längenlimit) und
  Hintergrund entfernen mit einem lokalen KI-Modell (Apache-2.0, nur bei Bedarf
  geladen)

## Lizenz

[MIT](LICENSE) © Slide789. Drittkomponenten und ihre Lizenzen stehen in
[THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md); der HEIC-Decoder
(libheif, LGPL-3.0) liegt als separate, austauschbare Datei bei.
