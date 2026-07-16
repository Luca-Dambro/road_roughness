# Road Roughness Mapper

PWA personale, mobile-first, per registrare un percorso in auto e colorarne i tratti in base alle vibrazioni verticali misurate dall’iPhone.

La prima versione è progettata per:

- iPhone 12 Pro;
- una sola automobile;
- telefono libero su un tappetino antiscivolo;
- schermo rivolto verso l’alto;
- parte superiore del telefono rivolta verso destra;
- sessioni delimitate dai pulsanti **Avvia monitoraggio** e **Termina**.

> L’indice 0–100 è sperimentale e relativo a questa combinazione di telefono, auto e posizione. Non è un IRI né una misura certificata della pavimentazione.

## Cosa è già disponibile

- richiesta dei permessi Motion e GPS nel flusso di avvio;
- registrazione del percorso tra Avvia e Termina;
- mappa live Leaflet + OpenStreetMap;
- traccia colorata verde, gialla, arancione e rossa;
- grigio per tratti non valutabili;
- salvataggio incrementale in IndexedDB;
- conservazione a blocchi dei dati grezzi di accelerometro, rotazione e GPS;
- recupero di una registrazione interrotta;
- nome personalizzato e archivio locale;
- dettaglio del percorso con statistiche;
- export come mappa HTML, GeoJSON o JSON completo;
- condivisione tramite il foglio di condivisione di iOS;
- Screen Wake Lock quando supportato;
- modalità demo, utilizzabile senza guidare e senza sensori reali;
- manifest, icone e Service Worker per l’installazione come web app.

## Requisiti

### Per provarla sul computer

- Python 3 oppure un altro server HTTP statico;
- un browser moderno;
- connessione Internet per la cartografia OpenStreetMap e Leaflet.

Non sono necessarie dipendenze JavaScript né una fase di build.

### Per usarla realmente sull’iPhone

- iPhone 12 Pro con iOS aggiornato; **iOS 18.4 o successivo è fortemente consigliato** perché il Wake Lock delle web app Home Screen è stato corretto in Safari 18.4;
- Safari;
- app pubblicata su un indirizzo **HTTPS**;
- Localizzazione attiva e posizione precisa consentita;
- permesso “Movimento e orientamento” consentito;
- app visibile in primo piano e schermo acceso durante tutto il percorso;
- tappetino antiscivolo e, per viaggi lunghi, alimentazione dell’iPhone.

Non servono Xcode, TestFlight, App Store o un account Apple Developer.

## Prova locale sul Mac

Aprire Terminale e lanciare:

```bash
cd /Users/lucadambrosio/Downloads/road_roughness_map
python3 -m http.server 4173
```

Poi aprire [http://localhost:4173](http://localhost:4173) e scegliere **Prova una registrazione demo**.

Questa prova serve per verificare interfaccia, salvataggio ed export. Il collegamento `http://IP-DEL-MAC:4173` aperto dall’iPhone non è sufficiente per il test reale: Motion e Geolocation richiedono un contesto sicuro HTTPS.

## Pubblicazione HTTPS con GitHub Pages

GitHub Pages è una soluzione semplice per questo prototipo statico. Il repository conterrà soltanto il codice: i percorsi registrati rimangono nell’IndexedDB dell’iPhone e non vengono caricati su GitHub.

### 1. Creare il repository

1. Accedere a [GitHub](https://github.com).
2. Creare un nuovo repository, per esempio `road-roughness-map`.
3. Per usare GitHub Pages gratuitamente, scegliere un repository pubblico.
4. Caricare tutto il contenuto di questa cartella, mantenendo le directory `assets`, `js`, `scripts` e `tests`.

In alternativa, da Terminale, dopo aver creato il repository vuoto:

```bash
cd /Users/lucadambrosio/Downloads/road_roughness_map
git init
git add .
git commit -m "Prima versione Road Roughness Mapper"
git branch -M main
git remote add origin https://github.com/IL-TUO-UTENTE/road-roughness-map.git
git push -u origin main
```

Sostituire `IL-TUO-UTENTE` con il proprio nome utente GitHub. GitHub potrebbe richiedere l’accesso tramite browser o un token personale.

### 2. Attivare Pages

1. Aprire il repository su GitHub.
2. Andare in **Settings → Pages**.
3. In **Build and deployment**, scegliere **Deploy from a branch**.
4. Scegliere il branch `main` e la cartella `/(root)`.
5. Premere **Save**.
6. Attendere il completamento della pubblicazione.

L’indirizzo sarà simile a:

```text
https://IL-TUO-UTENTE.github.io/road-roughness-map/
```

La procedura segue la [documentazione ufficiale di GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Installazione sull’iPhone

È preferibile installare la web app **prima** di registrare qualunque percorso reale.

1. Aprire l’URL HTTPS in Safari sull’iPhone.
2. Toccare **Altro/Condividi**.
3. Scorrere e scegliere **Aggiungi alla schermata Home**.
4. Lasciare attivo **Apri come app web**.
5. Toccare **Aggiungi**.
6. Da quel momento aprire Road Roughness sempre dalla sua icona Home, non dalla scheda Safari.

La sequenza è quella indicata nella [guida Apple per usare un sito come app](https://support.apple.com/it-it/guide/iphone/iphea86e5236/ios).

Safari e la web app installata possono avere archivi locali separati: un percorso registrato prima dell’installazione potrebbe non comparire nella versione Home Screen.

## Prima registrazione reale

1. Aprire l’app dall’icona Home mentre il veicolo è fermo.
2. Mettere l’iPhone su un tappetino antiscivolo:
   - piatto;
   - schermo verso l’alto;
   - parte superiore verso destra.
3. Collegare l’alimentazione, se disponibile.
4. Premere **Avvia monitoraggio**.
5. Consentire **Movimento e orientamento**.
6. Consentire la posizione precisa durante l’uso.
7. Attendere che GPS e sensore risultino attivi, quindi partire.
8. Non bloccare lo schermo, non cambiare app e non spostare il telefono.
9. A veicolo fermo, premere **Termina** e confermare.
10. Scrivere un nome riconoscibile, per esempio `Casa – Ufficio · percorso normale`.
11. Aprire il dettaglio ed esportare almeno la **Mappa interattiva HTML** come copia.

## Impostazioni da controllare sull’iPhone

Se un permesso è stato negato:

- aprire **Impostazioni → Privacy e sicurezza → Localizzazione** e verificare che sia attiva;
- controllare le impostazioni di posizione di Safari e lasciare attiva **Posizione precisa**;
- controllare le autorizzazioni a movimento/orientamento di Safari;
- riaprire l’app dalla Home Screen.

I nomi esatti delle voci possono variare leggermente tra versioni di iOS.

## Come funzionano i file esportati

- **Mappa interattiva HTML**: incorpora percorso, colori, legenda e statistiche. Si può salvare in File, iCloud Drive o inviare con AirDrop. La traccia è incorporata; la cartografia di sfondo richiede Internet.
- **GeoJSON**: un `LineString` per ogni segmento, con indice, colore, RMS, velocità e qualità GPS. È adatto a QGIS e ad altri software cartografici.
- **Dati completi JSON**: include metadati, percorso e blocchi dei sensori grezzi. È il file più grande, ma è quello utile per ricalibrare l’algoritmo.

## Dati e backup

I percorsi sono salvati localmente in IndexedDB. Non esiste ancora un backend.

Di conseguenza:

- eliminare la web app o i suoi dati può cancellare tutti i percorsi;
- la cache offline non è un backup;
- è consigliato esportare i percorsi importanti dopo ogni giro;
- i dati non lasciano il telefono finché non si usa esplicitamente Esporta/Condividi.

Le tile OpenStreetMap non vengono scaricate in massa né salvate per uso offline. L’app usa soltanto quelle necessarie alla vista corrente e lascia al browser la normale cache HTTP, in linea con la [Tile Usage Policy di OpenStreetMap](https://operations.osmfoundation.org/policies/tiles/).

## Limiti attuali

- Su iOS, GPS e Motion non sono affidabili con app nascosta o schermo bloccato. Il Service Worker non può aggirare questa limitazione.
- Un telefono libero può scivolare o rimbalzare: in quel caso misura anche il movimento contro il cruscotto.
- GPS urbano, strade parallele e gallerie possono spostare o interrompere la traccia.
- Il punteggio live usa una normalizzazione iniziale provvisoria.
- La velocità influenza le vibrazioni; la compensazione attuale è prudente e dovrà essere calibrata.
- La cartografia di sfondo richiede Internet. Registrazione e salvataggio dei dati possono continuare anche se la mappa non è disponibile.

Le specifiche Web stabiliscono che Motion e Geolocation siano disponibili in un [contesto sicuro](https://www.w3.org/TR/orientation-event/) e che gli aggiornamenti di `watchPosition()` siano destinati a documenti [attivi e visibili](https://www.w3.org/TR/geolocation/). WebKit ha corretto il Wake Lock delle web app Home Screen a partire da [Safari 18.4](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/).

## Test automatici

Con Node.js 20 o successivo:

```bash
npm test
```

I test coprono proiezione indipendente dall’orientamento, relazione tra intensità e indice, velocità minima, statistiche, GeoJSON e generazione del file HTML.

## Prossima fase consigliata

Fare almeno tre passaggi ripetuti su:

1. strada visibilmente regolare;
2. strada mista;
3. strada chiaramente dissestata.

Tenere costanti posizione del telefono, pressione degli pneumatici e, per quanto possibile, fasce di velocità. I dati grezzi permetteranno poi di sostituire la scala provvisoria con una calibrazione empirica personale.

Per le decisioni tecniche e il modello dei dati, vedere [PROJECT_DESIGN.md](./PROJECT_DESIGN.md).

