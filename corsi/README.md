# Aggiornare NEX Academy

Quando cambia una procedura del gestionale, controllare i moduli interessati prima di pubblicare.

1. Ripercorrere la procedura con un account di prova del reparto. Verificare nomi dei comandi, permessi, passaggi e messaggi anche su telefono.
2. Confrontare le schermate con il PDF e il video aperti da Academy. Per le immagini da sostituire usare dati dimostrativi. Aggiornare le risorse protette tramite il flusso di pubblicazione autorizzato, mantenendo le chiavi fuori dal repository.
3. In catalogo.js conservare l’identificativo del modulo e aggiornare descrizione, durata, pagine e rimandi. In corsi.js verificare i capitoli dei video di Entrata e Chat.
4. In domande.js aggiornare le domande associate allo stesso identificativo. Ogni riga contiene la domanda, la risposta corretta e due alternative. La pagina mescola le opzioni a ogni tentativo.
5. Aggiornare in index.html la versione dei file modificati. Dalla radice del progetto eseguire `node tests/academy.cjs`. Il controllo verifica la copertura dei moduli e la struttura delle domande. La corrispondenza con i materiali va verificata a parte.
6. Provare ricerca, video, manuale e test su telefono e computer. Verificare il punteggio, la correzione, il nuovo tentativo e la disconnessione.

Il test è un’autovalutazione. Le risposte sono corrette nel browser. Il punteggio scompare al ricaricamento o al cambio di account e non viene inviato al registro amministrativo.
