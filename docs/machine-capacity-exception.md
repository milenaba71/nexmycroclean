# Avvio oltre capacità standard

Tutti gli operatori già abilitati all'avvio possono registrare una macchinata con quantità superiore alla capacità standard, senza un limite numerico aggiuntivo. La capacità configurata della macchina e i limiti per tipo prodotto restano invariati.

1. Aprire Avvia macchina e scegliere macchina e programma.
2. Se il carico supera la capacità, il pulsante diventa **Avvia oltre capacità** e mostra quantità, capacità standard e capi in più.
3. Inserire una motivazione obbligatoria e premere il pulsante quando la macchina parte realmente.

Per riunire capi distribuiti automaticamente su più carrelli, selezionare i carrelli con lo stesso programma e usare **Unisci in una macchinata**. La stessa motivazione copre il totale del carico. La funzione è disponibile anche per gli essiccatoi e richiede una nuova motivazione in caso di riavvio oltre capacità.

Lo storico del carrello/ciclo mostra la motivazione, la quantità, la capacità standard, l'operatore e la data. Il registro delle operazioni conserva gli stessi dati. I carrelli già in corso non vengono modificati da questa pubblicazione.

Il server calcola le quantità effettive e la capacità applicabile, inclusi i limiti per tipo prodotto e l'intero carico unificato. Per un'eccezione verifica che quantità e capacità coincidano con quelle viste alla conferma. Restano obbligatori permessi, abilitazione alla postazione, macchina libera, assenza di guasti bloccanti, compatibilità programma/macchina e stato lavorabile dei capi.

## Verifica

- `tests/machine-capacity-exception-db.cjs`: singolo carrello, carico unificato, riavvio, essiccatoio, motivazione assente/vuota/troppo lunga, quantità/capacità cambiate, ruolo/abilitazione, guasto, macchina occupata, avvio ripetuto e storico.
- `tests/machine-capacity-exception-ui.cjs`: selezione macchine, pulsante e motivazione, invio dei valori verificati, unione carrelli, essiccatoio, compatibilità e testo dello storico.
- Regressioni: program-machine-assignment-ui/db, machine-capacity-ui, dryer-phase, combined-departments e cart-ready-alert.

I test usano dati sintetici e non avviano macchinate operative. La migrazione aggiunge un helper privato SECURITY INVOKER senza accesso diretto anon/authenticated e modifica soltanto i controlli di quantità e la registrazione delle eccezioni nelle funzioni esistenti.
