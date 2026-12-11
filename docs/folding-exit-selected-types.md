# Uscita alla piegatura per le tipologie confermate

Camicie, gilet, giubbotti, pantaloni, pile e vestaglie (anche vestaglie AC)
passano automaticamente a Uscito quando la piegatura è salvata. Non occorre
registrare un controllo qualità separato per queste tipologie. La conferma
comprende le varianti al plurale; CAMICE/CAMICI rimangono esclusi.

La regola vale per tutti i clienti, indipendentemente dalla proprietà del capo.
Le altre tipologie mantengono le regole precedenti. Nei lotti misti l'eccezione
si applica al singolo capo, senza disattivare la qualità dell'intero lotto.

Lavaggio e asciugatura quando previsti, piegatura effettivamente registrata,
interventi aperti, scarti e non conformità esplicitamente registrate continuano
a bloccare l'uscita. Nessun controllo conforme viene creato automaticamente.
Non vengono alterati codici, conteggi dei lavaggi o registrazioni di piegatura.

La migrazione modifica la regola sul server; non riscrive lotti storici.
L'applicazione ai capi già piegati del lotto indicato dall'amministratore è
registrata separatamente nell'audit tramite la funzione ordinaria di uscita.

Verifica: `tests/folding-auto-exit.cjs` con PGlite 0.3.14 copre tipi inclusi,
camici esclusi, lotti misti, percorso senza lavaggio, interventi, asciugatura,
esito negativo, assenza di controlli inventati, contatori e doppie scansioni.
`tests/folding-auto-exit-sync.cjs` verifica la ricezione dello stato dal server
conservando scansioni in coda e bozze.
