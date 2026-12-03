# Mein Küchenplaner

Eine mobile-first Progressive Web App für KI-gestützte Wochenpläne, Rezepte und Einkaufslisten. Als statische Website auf GitHub Pages veröffentlichbar; Plan, Favoriten und Einstellungen bleiben im Browser.

## Lokal starten

Die App braucht einen lokalen Webserver (der Service Worker läuft nicht unter `file://`). Zum Beispiel:

```sh
npx serve .
```

Öffne die angezeigte Adresse im Browser und hinterlege deinen Groq-Key über das Zahnrad. Textpläne verwenden `openai/gpt-oss-120b` mit JSON-Ausgabe; der Foto-Scan im Vorrat verwendet `meta-llama/llama-4-scout-17b-16e-instruct` für Kassenbons und Kühlschrankbilder. Fotos werden im Browser auf höchstens 1024 Pixel und JPEG-Qualität 0,8 verkleinert. Bei Kassenbons werden ausschließlich Lebensmittel mit Steuercode B (7 %) erfasst; die Positionssumme wird angezeigt und die Lebensmittel werden in den Vorrat übernommen. Unvollständige API-Antworten und technische Fehler bleiben als Hinweis sichtbar. jsPDF ist lokal eingebunden und funktioniert auch nach dem Laden der App im Offline-Modus.

## Veröffentlichung auf GitHub Pages

Repository-Einstellungen: **Pages → Deploy from a branch → `main` → `/ (root)`**. Die App verwendet relative Asset-Pfade und kann daher auch unter einem Repository-Unterpfad laufen.

## Datenschutz & API-Key

Der API-Key wird im `localStorage` dieses Browsers gespeichert. KI-Anfragen gehen direkt vom Gerät an Groq; der Key ist daher in den Browser-Entwicklertools sichtbar. Der Familien-Link überträgt ihn im URL-Fragment und ist ein Bearer-Geheimnis: nur gezielt an vertrauenswürdige Personen weitergeben und den Key bei Bedarf in Groq widerrufen. Für einen öffentlich geteilten Dienst sollte ein eigener Server-Proxy statt eines eingebetteten Keys eingesetzt werden. Einkaufslisten, Rezepte und Einstellungen werden ebenfalls nur lokal gespeichert.

## Offline

Der Service Worker cached die App-Shell einschließlich PDF-Bibliothek. Das Erstellen von KI-Plänen benötigt eine Internetverbindung.
