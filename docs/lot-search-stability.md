# Ricerca capi e stabilità del lotto — 2 dicembre 2026

La vista Entrata poteva restare occupata in un ciclo di MutationObserver:
le note e lo storico confrontavano l'HTML generato con `innerHTML`, che il
browser normalizza. Un apostrofo codificato come `&#39;` diventava un apostrofo
letterale; il confronto falliva anche senza cambiamenti nei dati, riscrivendo
il DOM e attivando nuovamente tutti gli osservatori.

Ora ogni componente ricorda la sorgente HTML dell'ultimo contenuto scritto,
con una WeakMap legata al nodo. I nuovi dati aggiornano ancora i contenuti.
Le bozze delle note e il campo attivo restano conservati.

La ricerca capi raggruppa i caratteri inseriti entro 120 ms in un unico disegno;
una callback scaduta non può disegnare un altro lotto o una schermata chiusa.
Le associazioni prodotti/righe usano mappe locali al disegno anziché scansioni
annidate dell'anagrafica, anche per selezione percorsi e operatori dello storico.
Le opzioni di stato vengono ricostruite solo quando cambiano.

Verifica automatica con jsdom: `tests/lot-search-stability.cjs`.
Include osservatori reali con soglia di arresto, apostrofi/virgolette/ampersand,
aggiornamenti dello storico, note non salvate, ricerca per codice e nome,
183 righe con 20.000 prodotti sintetici, paginazione 100/83, selezione su tutte
le pagine, cambiamento stato, nessun risultato e navigazione durante l'attesa.
Il riproduttore prima della correzione superava 30 richiami degli osservatori;
dopo la correzione ciascun componente isolato si assesta in un richiamo.

Passano inoltre `tests/entry-focus-stability.cjs` e
`tests/entry-completed-counts.cjs`, controlli di sintassi e `git diff --check`.
Queste sono verifiche DOM simulate: non misurano il computer del reparto e
non sostituiscono la prova con il lettore fisico. Nessuna modifica al database.
