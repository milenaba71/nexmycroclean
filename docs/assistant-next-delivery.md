# Prossima consegna utile per un lotto scaduto

Il riepilogo di Ti aiuto io e i dati letti dall'assistente includono `nextDelivery`.
La scadenza originale e il ritardo restano visibili e non vengono riscritti.
La proposta è una opportunità di calendario, non una conferma di spedizione o
una garanzia che le lavorazioni residue finiranno in tempo.

Il calcolo prende il primo appuntamento dopo il giorno della scadenza e non
anteriore all'ora attuale italiana. Usa il giorno di arrivo più i giorni di
consegna e l'orario configurati per ricavare il giorno settimanale di consegna.
Per capi già entrati e in ritardo, cerca il prossimo passaggio utile dalla data
di validità del programma, senza imporre un nuovo ciclo completo di lavorazione.
Esempio: programma giovedì → giovedì successivo valido dal 3 dicembre: un lotto
già entrato e scaduto può essere proposto per il 3 dicembre, non deve attendere
il 10. Gli arrivi nuovi mantengono invece i 7 giorni previsti dal calendario
ordinario, che questa funzione non modifica. Un arrivo teorico antecedente
alla validità viene omesso dai dati restituiti, per non inventare un appuntamento.
Viene cercato il prossimo anno di calendario, senza presumere festività o
escludere sabati previsti dal programma: fanno fede le eccezioni registrate.

Il programma specifico del reparto prevale sul programma generale. Quello di
un altro reparto non viene utilizzato; un lotto senza reparto non eredita una
regola specifica. Programmi sospesi, reparti disattivati e periodi di validità
scaduti non generano nuove opportunità. Appuntamenti modificati, annullati o
già collegati prevalgono sulla relativa occorrenza ricorrente. Un collegamento
a un altro lotto indica una opportunità di trasporto, non assegna il nuovo lotto.

Se manca il programma, il cliente non è univoco o non esistono date utili, viene
mostrato il motivo e richiesto al responsabile di confermare la nuova consegna.
L'assistente non deve dedurre una ricorrenza dalle sole date di un vecchio lotto.

Le funzioni di calcolo sono private, senza accesso diretto anon/authenticated,
e sono chiamate dalle RPC dell'assistente con i controlli di accesso esistenti.
Nessuna tabella, data di lotto, assegnazione o appuntamento viene modificato.

Verifiche: `tests/assistant-next-delivery.sql` in transazione con rollback,
`tests/assistant-delivery-ui.cjs` con jsdom, `tests/assistant-live-edge.cjs` per
regressione dell'assistente. Il test SQL copre validità, orari passati,
precedenza del reparto, annullamenti, spostamenti, programmi assenti e date originali.
