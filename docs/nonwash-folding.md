# Conferma piegatura senza lavaggio

Le righe con percorso esplicitamente senza lavaggio, senza carrello macchina e
con lavorazione assegnata restavano escluse dalla coda di piegatura: il filtro
e il pulsante richiedevano `washed=true`. Per Etichettare / Senza macchina
l'intervento cucito può essere completato lasciando la conferma finale da fare.

Ora queste righe compaiono tra i capi da piegare e possono usare la conferma.
I vincoli di asciugatura, rilavaggio, interventi aperti e stato terminale restano.
La registrazione salva completamento, ora e utente della piegatura, senza
incrementare lavaggi o registrare un lavaggio fittizio. I capi già completati
senza macchina non vengono riproposti tra quelli da piegare.

In Uscita, il messaggio per un percorso senza lavaggio con soli passaggi finali
mancanti indica di confermare la piegatura; il controllo qualità resta attivo.

`tests/nonwash-folding.cjs` riproduceva l'esclusione prima della modifica;
verifica selezione, pulsante, registrazione, operatore, nessun lavaggio aggiunto,
blocchi lavaggio/asciugatura/rilavaggio e uscita. Passano anche i test DOM della
coda di scansione, ricerca, conteggi piegatura, scarti e input manuale.
Nessun dato operativo è modificato dal rilascio.
