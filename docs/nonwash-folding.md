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

## Conferma dalla schermata Uscita

La scritta “Da uscire” richiede ora completamento effettivo, nessun intervento
aperto e asciugatura conclusa quando prevista. Un capo senza lavaggio ancora
incompleto mostra “Da piegare” e il pulsante “Conferma piegatura senza lavaggio”.
Il pulsante aggiorna prima lotto e scheda, verifica nuovamente i vincoli e usa
la registrazione ordinaria con il tag attuale. Durante il salvataggio blocca
altri clic e scansioni. Resta in Uscita: l'operatore scansiona poi il capo per
registrare l'uscita, con i controlli qualità invariati.

Il test DOM `tests/exit-scan-flow.cjs` verifica il flusso completo su dati
sintetici, i vincoli, gli errori di rete, le modifiche concorrenti e l'assenza
di lavaggi aggiunti o uscite automatiche. Non è una prova sulla postazione
reale e non registra passaggi sui prodotti di produzione.
