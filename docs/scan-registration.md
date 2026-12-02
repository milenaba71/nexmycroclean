# Registrazione dei codici stampati — 2 dicembre 2026

Il caricamento su richiesta delle schede recuperava il prodotto ma inoltrava
ancora il codice ricevuto prima del caricamento. Quando il barcode stampato
è diverso dall'ID interno e la scheda non è nella cache, controlli qualità e
registrazione devono ricevere l'ID risolto dopo il caricamento.

La registrazione ora risolve nuovamente il codice dopo l'idratazione, mantiene
i controlli esistenti ed esclude il cambio di lotto/fase durante l'attesa.
La sola lettura della scheda ha un timeout di 20 secondi e viene annullata;
il timeout non riguarda le scritture e non avvia tentativi automatici.

Il riquadro operativo mostra subito la registrazione in corso, poi il risultato.
Gli errori che si verificano prima del flusso di lavorazione (ad esempio nella
ricerca della scheda) non lasciano più visibile il successo del capo precedente.

Verifiche:
- `node tests/scan-product-resolution.cjs`: falliva prima della correzione con
  codice stampato non caricato, passa con risoluzione e protezione navigazione.
- `NODE_PATH=<jsdom node_modules> node tests/exit-scan-flow.cjs`: DOM simulato
  con le funzioni reali di input, coda, lavorazione, qualità e risoluzione;
  pulsante, Invio, Tab, conteggi, duplicati, rifiuto qualità, errore rete,
  timeout della lettura e scansione successiva. Dati/server simulati.
- Test esistenti di ricerca, stabilità del focus, conteggi e refresh reparto.

Non è una prova sul lettore fisico della postazione e non identifica da sola
quale condizione fosse presente in quella sessione. Nessuna modifica alle
regole di qualità, ai permessi o ai dati operativi è richiesta dal rilascio.

## Tag sostituiti

Ulteriore causa riprodotta: la coda risolveva subito un tag attivo nell'ID
storico del prodotto. Se quell'ID corrispondeva a un vecchio tag disattivato,
la successiva ricerca per tag restituiva `TAG_NOT_IN_USE`. Il nuovo tag era
correttamente assegnato: il problema era l'identificatore inviato alla ricerca.

La coda conserva ora anche il codice realmente letto. La ricerca autorevole
valida quel codice e il flusso usa poi l'ID del prodotto restituito. Le azioni
sui prodotti selezionati usano il barcode attuale; i lettori RFID mantengono
il tag letto fino alla risoluzione. Non si riattivano tag rilasciati e non si
salta il controllo di assegnazione.

Il test DOM riproduce ora un prodotto già in cache, con il vecchio tag/ID
rilasciato e il nuovo tag attivo: falliva prima di questa modifica. Verifica
anche il rifiuto della lettura del vecchio tag e il comando di piegatura.
