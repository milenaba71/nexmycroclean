# Ricontrollo e campioni dismessi

Un campione non conforme poi dismesso restava nel calcolo dell'esito del lotto:
tre campioni registrati su due capi rimasti, nessuna uscita autorizzata anche
dopo aver registrato realmente conformi entrambi i capi da spedire.

Il conteggio ora esclude solo i campioni la cui riga è esplicitamente Dismesso.
Le registrazioni precedenti restano immutate e consultabili, incluso l'esito
non conforme. L'autorizzazione dei capi rimasti usa i campioni attivi e verifica
ancora che le loro impronte corrispondano all'ultimo controllo registrato.
Non viene creato un controllo conforme retroattivo e non viene riattivato il
capo dismesso. Un campione mancante non equivale a un capo dismesso.

Se servono altri controlli, un posto occupato da un campione dismesso può essere
usato per un altro capo. Restano al massimo tre campioni attivi; il campione
sostituito rimane nel registro dei controlli. Nei piccoli lotti il numero dei
campioni richiesti resta limitato ai capi effettivamente presenti.

Il pulsante **Ricontrolla capo sistemato** seleziona il campione non conforme
già registrato. Non aggiunge un campione e non salva un esito: l'operatore deve
compilare di nuovo i controlli reali. Con interventi ancora aperti viene
indicato di completarli prima del ricontrollo. I campioni dismessi sono mostrati
separatamente; i codici interni dei tag rimossi non vengono mostrati.

Verifiche locali: riproduzione lotto con un dismesso non conforme e due conformi,
ricontrollo dopo riparazione al limite dei tre campioni, sostituzione del posto
liberato, conservazione integrale dei controlli, impronte cambiate, autorizzazioni,
contatori e selettore con barcode. Nessun dato reale è usato nei test.
