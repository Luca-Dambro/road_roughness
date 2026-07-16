# Progettazione tecnica

## Obiettivo del prodotto

L’app misura un **indice continuo della strada** e visualizza il tragitto come una successione di segmenti colorati. Il prodotto non nasce, nella v1, come rilevatore di singole buche.

Il flusso utente è:

```text
Home → permessi → Avvia → registrazione e autosalvataggio → Termina
                                                    ↓
                                      nome → archivio → dettaglio/export
```

## Decisioni di progetto

- PWA statica, senza backend.
- iPhone 12 Pro come piattaforma iniziale.
- Una sola automobile, quindi la variabilità fra veicoli è fuori dallo scope v1.
- Posizione ripetibile: schermo in alto, parte superiore del telefono verso destra.
- IndexedDB al posto di `localStorage`.
- Conservazione di risultato, feature e dati grezzi durante lo sviluppo.
- Mappa Leaflet 1.9.4, attuale versione stabile, con tile OpenStreetMap.
- Export principale come HTML apribile, più GeoJSON e JSON tecnico.

## Road Roughness Score

Il nome di lavoro dell’indicatore è **RRS – Road Roughness Score**:

| Indice | Categoria | Colore |
|---:|---|---|
| 0–24 | Regolare | verde |
| 25–49 | Irregolare | giallo |
| 50–74 | Dissestata | arancione |
| 75–100 | Molto dissestata | rosso |
| non disponibile | Non valutato | grigio tratteggiato |

È sempre necessario conservare le feature fisiche originali, soprattutto RMS in m/s². Il punteggio potrà così essere ricalcolato quando la calibrazione migliorerà.

## Pipeline implementata nella v0.1

```text
DeviceMotionEvent
  → timeline epoch comune
  → stima dinamica della gravità
  → proiezione dell’accelerazione sulla verticale
  → passa-alto 1 Hz + passa-basso 15 Hz con coefficienti dipendenti da Δt
  → finestra mobile 1,5 s
  → RMS, p95, picco, sample rate
  → energia combinata e correzione prudente per velocità
  → indice provvisorio 0–100

watchPosition
  → controllo accuratezza, gap e salti
  → segmento tra fix consecutivi
  → associazione delle feature più vicine nel tempo
  → colore o stato non valutato
```

Il filtro usa il `delta time` reale e non presuppone che il browser produca esattamente 60 campioni al secondo.

### Criteri iniziali di qualità

Un segmento non riceve un indice quando:

- velocità inferiore a circa 8 km/h;
- accuratezza GPS peggiore di 35 metri;
- distanza temporale tra fix superiore a 6 secondi;
- salto maggiore di 120 metri;
- velocità implicita superiore a 55 m/s;
- finestra sensore insufficiente.

Il segmento può essere mostrato in grigio senza inventare un valore.

## Miglioramento previsto dopo i primi dati

La v0.1 calcola segmenti live fra fix GPS. La v0.2 dovrebbe rieseguire l’elaborazione alla fine del giro:

1. ricampionare la verticale a 50 Hz;
2. applicare filtri biquad Butterworth 1,5–15 Hz;
3. interpolare la distanza fra fix GPS validi;
4. dividere il percorso in segmenti spaziali da circa 15 metri;
5. assegnare i campioni a ogni segmento;
6. calcolare RMS, p95, picco e crest factor;
7. normalizzare rispetto al profilo personale auto/telefono e a fasce di velocità;
8. ricalcolare tutti i colori.

Quindici metri sono un compromesso coerente con l’incertezza del GPS di uno smartphone. Segmenti di pochi metri darebbero un’impressione di precisione non reale.

### Calibrazione empirica proposta

Per i primi viaggi completi:

```text
L = ln(RMS + 0,02)
anchor regolare = percentile 20 di L
anchor dissestato = percentile 90 di L
score = 100 × clamp((L - anchor regolare) / (anchor dissestato - anchor regolare), 0, 1)
```

Successivamente si mantengono anchor robusti per fasce indicative di velocità:

- 8–20 km/h;
- 20–40 km/h;
- 40–70 km/h;
- 70–130 km/h.

Questa normalizzazione dovrà derivare dai dati reali e non da una formula fisica arbitraria `RMS / velocità`.

## Orientamento e posizione del telefono

Con il telefono piatto, `z` è approssimativamente verticale. L’implementazione non hardcoda comunque l’asse `z`:

1. stima il vettore di gravità;
2. lo normalizza;
3. proietta l’accelerazione lineare su tale direzione.

Questo tollera piccole inclinazioni. L’interfaccia avverte quando il rapporto verticale della gravità scende sotto 0,8 circa.

La parte superiore rivolta verso destra serve soprattutto a mantenere una configurazione ripetibile. Il tappetino antiscivolo resta indispensabile: un telefono che rimbalza misura anche il contatto col supporto.

## Persistenza

Database IndexedDB `road-roughness-mapper`, versione 1.

### Store `trips`

Ogni record contiene:

- `id`, nome e stato;
- orari di creazione, avvio e termine;
- versione dell’algoritmo;
- profilo dispositivo, auto e posizione;
- punti GPS utili alla UI;
- segmenti con geometria, indice, feature e flag di qualità;
- statistiche aggregate;
- gap e interruzioni;
- conteggi di qualità;
- data dell’ultimo export.

Stati principali:

```text
recording → awaiting-name → completed
         ↘ interrupted ───↗
```

### Store `chunks`

Blocchi di circa 5 secondi, separati per `motion` e `gps`.

Campi Motion:

```text
timestamp
accelerationIncludingGravity x/y/z
acceleration x/y/z
rotationRate alpha/beta/gamma
accelerazione verticale stimata
segnale filtrato
intervallo dichiarato dal browser
```

Campi GPS:

```text
timestamp, latitudine, longitudine
accuracy, altitude, altitudeAccuracy
speed, heading
```

I blocchi vengono scritti progressivamente per limitare la perdita dati se Safari interrompe l’esecuzione.

## Sincronizzazione temporale

- `DeviceMotionEvent.timeStamp` viene convertito in epoch mediante `performance.timeOrigin`.
- `GeolocationPosition.timestamp` è già un timestamp epoch.
- Le feature della finestra Motion vengono lette al timestamp del fix GPS.
- I gap vengono salvati esplicitamente e non interpolati artificialmente.

## Background e Wake Lock

All’avvio viene richiesto `navigator.wakeLock.request("screen")` quando disponibile. Alla transizione verso pagina nascosta:

- i buffer vengono chiusi;
- il viaggio viene salvato immediatamente;
- si apre un gap `PAGE_HIDDEN`.

Al ritorno in primo piano l’app tenta di riacquisire il Wake Lock. Questo non rende possibile il vero monitoraggio in background su iOS; serve solo a ridurre gli spegnimenti automatici dello schermo.

## Export

### HTML

- dati percorso incorporati nel file;
- mappa Leaflet e tile richieste online;
- fallback SVG della traccia se Leaflet non si carica;
- statistiche e legenda;
- nessun dato recuperato da un backend.

### GeoJSON

Una feature `LineString` per segmento con:

- score e categoria;
- colore `stroke`;
- affidabilità e flag;
- RMS, p95 e picco;
- velocità e accuratezza GPS.

### JSON tecnico

Include sessione e blocchi grezzi. È destinato a calibrazione e debugging, non alla consultazione quotidiana.

## Privacy e sicurezza

- Nessuna sincronizzazione automatica.
- Nessun account.
- Nessuna API key.
- Dati locali finché l’utente non avvia un export.
- Nessun controllo da usare durante la guida, tranne il grande pulsante Termina.
- Nome e gestione del percorso soltanto a veicolo fermo.

## Test sul campo

Per ogni giro annotare separatamente:

- nome della strada o del tratto;
- impressione soggettiva regolare/mista/dissestata;
- pressione pneumatici;
- eventuale carico anomalo;
- spostamenti del telefono;
- pioggia, pavé, galleria o traffico intenso.

Protocollo minimo consigliato:

1. scegliere tre tratti rappresentativi;
2. percorrerli almeno tre volte;
3. mantenere il telefono nella stessa posizione;
4. ripetere, quando sicuro e legale, in fasce di velocità simili;
5. esportare sempre i dati completi;
6. confrontare distribuzioni RMS, copertura GPS e coerenza fra passaggi.

## Criteri per considerare valida la fase successiva

- Nessuna perdita completa di sessioni in almeno dieci prove.
- Copertura valutata superiore al 75% dei tratti percorsi fuori dalle soste.
- Traccia GPS coerente con la strada nella maggior parte del percorso.
- Ordinamento RMS consistente fra strada regolare, mista e dissestata.
- Risultati simili nei passaggi ripetuti sullo stesso tratto.
- Dimensione dati e autonomia accettabili per un tragitto di almeno un’ora.

