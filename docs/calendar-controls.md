# Programmi fissi: pagine e rimozione

La tabella in Produzione → Calendario usa il selettore condiviso 10/50/100/1.000 righe, Precedente e Successiva. La preferenza resta nel browser. Filtri cliente/reparto e ricerca azzerano la pagina; la ricerca considera tutti i record della tabella, non solo quelli visibili. Esportazione della pagina visibile e stampa dell'elenco completo conservano il comportamento esistente.

Gli utenti con `production_manage` vedono **Rimuovi programma** accanto a ogni programma. La finestra identifica cliente, reparto e orari e chiede conferma. La rimozione elimina la regola e le date ricorrenti automatiche da oggi in avanti, conservando appuntamenti passati, collegati a lotti o modificati singolarmente. La regola e gli appuntamenti precedenti sono conservati nell'audit. Nessun lotto o prodotto viene eliminato.

L'azione `remove` dell'RPC esistente verifica autenticazione, permesso, conferma e revisione. Usa lo stesso lock della produzione e il generatore esistente. Una scheda di modifica rimasta aperta non può ricreare una regola rimossa. La migrazione aggiunge la funzione: non rimuove programmi esistenti.

Verifiche con dati sintetici:

- `NODE_PATH=/percorso/node_modules node tests/calendar-controls-ui.cjs` (jsdom).
- `PGLITE_PATH=/percorso/@electric-sql/pglite node tests/client-schedule-remove.cjs`.

I test DOM verificano il comportamento dell'interfaccia, non il rendering grafico in un browser reale.
