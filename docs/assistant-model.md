# Modello dell'assistente operativo

Dal 3 dicembre 2026 la chat unificata di Ti aiuto io e le guide di reparto usano
OpenAI `gpt-6.2-astra`, Responses API, reasoning effort `medium`, con budget di
8192 token di output comprensivi del ragionamento. Sostituisce GPT-4.1 mini.
La sintesi vocale e gli altri servizi indipendenti non vengono cambiati.

Il passaggio usa gli stessi strumenti consentiti e gli stessi controlli di
accesso. Nessuna modifica operativa viene eseguita dal modello: le proposte
di modifica richiedono ancora anteprima e conferma. Non esiste un fallback
silenzioso a un modello più leggero. Le risposte incomplete o gli errori del
provider vengono segnalati senza presentare un risultato parziale come certo.

`store:false` evita lo storage della conversazione previsto dalla Responses API;
gli elementi di ragionamento cifrati vengono inoltrati fra le consultazioni
degli strumenti della singola richiesta, senza salvarli nel database. Restano
applicabili le politiche di conservazione del provider. Non è apprendimento o
addestramento automatico. Le procedure permanenti restano nella memoria approvata.

Le istruzioni per le stime richiedono quantità residue per fase, fonte dei tempi,
unità esplicite, formule e intervalli, distinguendo ore-persona da tempo trascorso.
Le correzioni dell'utente sono ipotesi dichiarate, non nuovi standard salvati.
Piegatura e imbustamento non si sommano due volte se la produttività è combinata.
Per questi calcoli non vale il precedente limite rigido di tre frasi.

Esempio da verificare con un utente autenticato: 79 capi, 10–12 minuti per
etichetta, piegatura e imbustamento insieme a 85 capi/ora, un solo operatore.
Etichette: 790–948 minuti; fase combinata: 55,76 minuti; totale 845,76–1003,76
minuti, circa 14h06–16h44 di lavoro. Non è una promessa sull'ora di fine.
Se le unità della dettatura sono ambigue, occorre chiarirle, non trasformare
arbitrariamente minuti in secondi. Nessuno di questi valori dimostrativi è
uno standard aziendale inserito nel database.

Verifiche automatiche: `node tests/assistant-live-edge.cjs` controlla il protocollo
Responses, il passaggio cifrato del ragionamento, gli strumenti, le autorizzazioni,
le fonti e gli errori. I test simulati non dimostrano l'accesso del progetto OpenAI
al modello né la qualità di una risposta reale. Per questo serve una domanda
dal gestionale con sessione autenticata.

Riferimenti di compatibilità consultati:
- https://developers.openai.com/api/docs/models/gpt-6.2-astra
- https://developers.openai.com/api/docs/guides/reasoning

Il modello più potente ha costi API superiori e può rispondere più lentamente.


L’assistente può individuare un carrello per lotto, cliente, codice capo o numero. Il contesto `machines` restituisce quantità e tipi, fino a 10 codici di esempio, stato, macchina e programma, percorso della vista reparto e occupazione della macchina anche da altri lotti. I limiti sono espliciti (`matches`, `limited`, `itemsLimited`). La guida di un lotto fuori dal cucito carica anche questo contesto prima della risposta.

Le letture non avviano né completano cicli. Una fine prevista trascorsa non viene presentata come conferma fisica; i carrelli pronti restano distinti dai carrelli in lavaggio. L’assistente indica come raggiungere Lavaggio quando la guida è in Piegatura e il capo deve ancora essere lavato. I programmi dedicati mantengono il vincolo alla macchina.

Collaudo ripetibile: `tests/assistant-context-db.cjs` (PGlite) verifica ricerca, occupazione da altri lotti, campioni, limiti, archivi e assenza di scritture; `tests/assistant-live-edge.cjs` verifica il passaggio delle prove al modello e il contesto della guida.
