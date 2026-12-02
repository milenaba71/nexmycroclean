# Cruscotto direzione

Voce del menu nella vista ufficio, disponibile agli amministratori e agli utenti con il permesso `production_manage`. Il collegamento è presente anche nella dashboard esistente. Usa le API autenticate già disponibili; non introduce tabelle o scritture applicative.

## Dati e significato

- **Consegne:** situazione attuale dei lotti non archiviati. Scadenza dal lotto, con eventuale orario dal calendario. Un lotto incompleto scaduto è in ritardo; uno incompleto in scadenza oggi è segnalato prudenzialmente a rischio. Le previsioni future provengono solo da un piano non obsoleto. Gli aperti senza scadenza sono contati a parte. Uscite complete non attestano la ricezione del cliente.
- **Produzione:** eventi datati di entrata, lavorazione, piegatura, riparazione e uscita; timestamp del capo per piegatura/uscita quando manca l'evento. Ogni capo conta una volta per lotto e fase nel periodo. Riparazioni attribuite a cucito; altre attività al reparto attuale del prodotto. I prodotti vengono letti per tutti i codici dei lotti, anche oltre la prima pagina. Reparti mancanti restano “Da definire”. Eventi di righe annullate esclusi; lotti archiviati inclusi nello storico.
- **Tempi:** attività completate nel periodo. Confronto delle ore-persona totali dei timer chiusi con lo standard conservato all'avvio, solo per attività con entrambi i dati. Il dettaglio rende visibili le attività incomplete nei dati. Timer aperti esclusi. Le sessioni di un'attività possono essere iniziate prima del periodo; non si tratta di presenze o ore macchina.
- **Rilavaggi:** eventi di completamento datati nel periodo, conteggiati per ciclo registrato. **Scarti:** capi con segnalazione datata nel periodo, distinti per lotto; non dismissioni definitive. Le pendenze attuali sono mostrate separatamente.
- **Reclami:** “Non disponibile” finché non esiste un registro dedicato; i controlli qualità non sostituiscono i reclami.
- **Fermi:** intervalli documentati, ritagliati sul periodo e uniti per macchina per evitare sovrapposizioni. Ore solari incluse quelle fuori turno; durata mancante segnalata senza stime. Test esclusi, guasti e manutenzioni programmate distinti. Stato corrente macchina mostrato separatamente dal periodo.

Date riferite a Europe/Rome, inclusi cambi d'ora. Le consegne e le pendenze restano attuali anche selezionando un periodo storico. Filtri oggi/settimana/mese/intervallo fino a 367 giorni; esportazione CSV con neutralizzazione delle formule nei dati testuali.

La lettura controlla revisioni di lotti e produzione; un errore non viene trasformato in un cruscotto con zeri. “Aggiorna dati” rilegge le fonti. La navigazione e il cambio utente invalidano le letture pendenti.

## Verifiche

`node tests/management-dashboard.cjs`

`NODE_PATH=/percorso/node_modules node tests/management-dashboard-ui.cjs` (jsdom 26)

Regressioni: `node tests/production-analytics.cjs` e `node tests/maintenance-core.cjs`.

I test usano esclusivamente dati sintetici. Il test DOM non sostituisce una verifica grafica in un browser reale.
