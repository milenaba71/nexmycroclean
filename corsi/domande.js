'use strict';
// Per ogni domanda la prima risposta è corretta. Il test varia l’ordine delle opzioni.
const domande = {
 generale: [
  ['Dove trovi le attività che ti sono state assegnate?', 'Il mio lavoro', 'Archivio lotti', 'Utenti'],
  ['Prima di lavorare su un lotto, quali riferimenti controlli?', 'Cliente, reparto e numero del lotto', 'Solo la data di consegna', 'Solo il nome del cliente'],
  ['Un collega vede un comando che a te manca. Cosa verifichi?', 'I permessi del tuo profilo', 'La data di arrivo del lotto', 'Il numero di capi in coda']
 ],
 entrata: [
  ['Cosa imposti prima delle scansioni in entrata?', 'Percorso e tipo di lavaggio', 'Esito del controllo qualità', 'Data di restituzione degli scarti'],
  ['Devi leggere più barcode di seguito. Quale funzione usi?', 'Scansione multipla', 'Trasferisci cliente', 'Termina controllo in entrata'],
  ['Prima di confermare uno scarto, quale dato distingui esplicitamente?', 'La proprietà del capo', 'Il turno di piegatura', 'Il numero del carrello']
 ],
 uscita: [
  ['Come verifichi quali capi restano da consegnare?', 'Confronto i mancanti con le letture di uscita', 'Conto i carrelli lavati', 'Considero i capi piegati già consegnati'],
  ['Stai usando il lettore in uscita. Quando controlli il codice del capo?', 'Durante la registrazione nel lotto corretto', 'Soltanto alla prossima entrata', 'Solo dopo aver archiviato il lotto'],
  ['Restituisci uno scarto di proprietà del cliente. Come lo registri?', 'Come restituzione di scarto', 'Come consegna ordinaria', 'Come scorta disponibile']
 ],
 cucito: [
  ['In Vista reparto dove cerchi un capo da sistemare?', 'Riparazioni', 'Carrelli e macchinate', 'Lotti finiti'],
  ['Come identifichi il capo prima di applicare l’etichetta?', 'Verifico codice, indumento e utilizzatore', 'Mi basta la taglia', 'Uso il primo capo dello stesso reparto'],
  ['Cosa registri per rendere attendibile lo storico?', 'Intervento eseguito, quantità o minuti e note', 'Solo la segnalazione iniziale', 'La durata prevista del lavaggio']
 ],
 noleggio: [
  ['Quale scorta scegli per una sostituzione?', 'Compatibile per tipo, taglia e colore', 'La prima dello stesso colore', 'Una già assegnata a un altro utilizzatore'],
  ['Quando puoi dichiarare recuperato un tag?', 'Dopo averlo recuperato fisicamente', 'Alla richiesta del sostitutivo', 'Quando il capo viene dichiarato smarrito'],
  ['Un tag recuperato supera la verifica. Quale stato registri?', 'Libero', 'Distrutto', 'Da verificare']
 ],
 caricanoleggi: [
  ['Dove inserisci un contratto di noleggio per un cliente?', 'In Noleggi e dotazioni, con Nuovo contratto per cliente', 'Nella schermata Uscita di un lotto', 'Nel filtro Stato scorta dei prodotti'],
  ['Dove registri tipo e quantità concordati?', 'In Dotazioni, con Aggiungi dotazione prevista', 'Nella scheda di un solo capo', 'Nello storico dei lavaggi'],
  ['Come assegni capi già censiti alla dotazione?', 'Apri la riga della dotazione, scegli Assegna prodotti e conferma Assegna selezionati', 'Aumenti la quantità prevista per ogni capo già presente', 'Generi un nuovo codice per tutti i capi esistenti'],
  ['Dove spunti Metti in scorta per un capo nuovo?', 'Nella scheda Nuovo prodotto, prima di salvare', 'Nella schermata Nuovo contratto', 'Nella riga della dotazione prevista'],
  ['La dotazione prevede 10 capi e ne risultano assegnati 8 utilizzabili. Quanti sono mancanti?', '2', '8', '10'],
 ],
 piegatura: [
  ['Prima di registrare i capi, quale destinazione verifichi?', 'Il reparto di piegatura', 'Il magazzino dei sacchetti', 'L’essiccatoio di provenienza'],
  ['Durante la lettura appare un avviso di scarto. Come procedi?', 'Verifico il capo e la segnalazione prima di proseguire', 'Lo conto tra i conformi', 'Cambio il codice per evitare l’avviso'],
  ['Dopo una lettura RFID come controlli il risultato?', 'Confronto i capi acquisiti con quelli presenti', 'Uso il peso stimato del lotto', 'Considero registrato tutto il carrello']
 ],
 qualita: [
  ['Quale codice scegli per il controllo?', 'Quello del capo esaminato', 'Il primo codice disponibile a video', 'Il codice del capo precedente'],
  ['Quando registri un controllo conforme?', 'Dopo aver compilato tutti gli esiti della checklist', 'Appena scelto il campione', 'Alla prima voce positiva'],
  ['Un difetto è stato riparato. Come verifichi la conformità?', 'Ricontrollo il capo riparato', 'Copio l’esito di un altro capo', 'Uso la durata della riparazione']
 ],
 lavaggio: [
  ['Da cosa dipende la composizione dei carrelli?', 'Lotto, programma e capacità configurata', 'Un limite fisso di 50 capi', 'Solo il turno di lavoro'],
  ['Come avvii un carrello non pieno?', 'Avvia macchinata parziale', 'Termina controllo in entrata', 'Segnala interruzione'],
  ['Dove verifichi un lavaggio già concluso?', 'Nello storico dei cicli', 'Nelle presenze', 'Nella coda dei capi da scansionare']
 ],
 acqua: [
  ['Per scegliere il prossimo carrello da lavare, cosa consulti?', 'La coda di lavaggio ad acqua', 'La coda di asciugatura', 'Le consegne confermate'],
  ['Quale lavatrice scegli per il carrello?', 'Una disponibile, compatibile e capiente', 'La prima libera anche se troppo piccola', 'Quella con il ciclo più breve a prescindere dal programma'],
  ['Dove trovi il carrello al termine del lavaggio ad acqua?', 'Da asciugare', 'Lotti archiviati', 'Controllo in entrata']
 ],
 asciugatura: [
  ['Quando confermi l’avvio del ciclo?', 'Alla partenza reale dell’essiccatoio', 'Quando il carrello entra in coda', 'Alla fine del turno'],
  ['L’essiccatoio si ferma durante il ciclo. Quale comando usi?', 'Segnala interruzione', 'Fine ciclo', 'Avvia macchinata parziale'],
  ['Con Riavvia asciugatura quale durata viene applicata?', 'La durata intera del programma', 'Solo i minuti residui', 'La metà del tempo iniziale']
 ],
 magazzino: [
  ['Quale evento registri negli arrivi?', 'La ricezione dello sporco', 'La riconsegna del pulito', 'La fine del lavaggio'],
  ['Quale lotto apri per lavorare la merce ricevuta?', 'Quello collegato all’arrivo', 'L’ultimo chiuso per lo stesso cliente', 'Il primo in scadenza di qualunque reparto'],
  ['Due arrivi hanno lo stesso cliente. Come eviti di confonderli?', 'Controllo reparto e riferimenti dell’arrivo', 'Accorpo sempre i due arrivi', 'Scelgo quello con più capi']
 ],
 manutenzioni: [
  ['Una macchina si blocca in modo imprevisto. Cosa registri?', 'Un guasto', 'Una scadenza periodica futura', 'Una manutenzione già conclusa'],
  ['Dove verifichi quando effettuare un controllo ricorrente?', 'Nelle scadenze periodiche', 'Solo nei guasti aperti', 'Nella durata dei programmi'],
  ['A intervento concluso cosa documenti?', 'Macchina e lavoro effettivamente svolto', 'Solo la prossima scadenza', 'Solo il guasto iniziale']
 ],
 consulta: [
  ['Devi identificare un capo fuori lotto. Cosa apri?', 'Consulta prodotti', 'Apri nuovo lotto', 'Report di consegna'],
  ['Due capi hanno la stessa taglia. Come distingui le schede?', 'Verifico il codice del singolo capo', 'Scelgo la scheda più recente', 'Uso solo il colore'],
  ['Per stabilire a chi appartiene il capo, cosa controlli?', 'Cliente e proprietà nella scheda', 'Solo il reparto di piegatura', 'Solo la data dell’ultimo lavaggio']
 ],
 mascherine: [
  ['In quale unità registri gli imbustati?', 'Singole mascherine', 'Buste', 'Scatole'],
  ['Hai già registrato 30 pezzi e ne imbusti altri 12. Quanto carichi ora?', '12', '42', '30'],
  ['Mancano i rientri necessari per il carico. Cosa fai?', 'Registro i rientri in DDT fornitori e verifico la sincronizzazione', 'Ripeto il carico degli imbustati', 'Scarico i pezzi dalla giacenza']
 ],
 ddt: [
  ['Su quale documento registri un rientro?', 'Sul DDT del fornitore e della spedizione interessata', 'Sul DDT più recente di qualsiasi fornitore', 'Sul primo DDT già chiuso'],
  ['Su 100 pezzi attesi ne arrivano 80. Quale quantità registri come rientrata?', '80', '100', '20'],
  ['Il rientro salvato non compare nel reparto collegato. Cosa verifichi prima?', 'Sincronizzazione e aggiornamento dell’elenco', 'Se posso registrare di nuovo gli stessi pezzi', 'Se posso azzerare la giacenza']
 ],
 chat: [
  ['Come coinvolgi un partecipante esterno in videochiamata?', 'Uso Invita un ospite', 'Gli assegno un reparto', 'Gli inoltro le mie credenziali'],
  ['Senti gli altri ma loro non ti sentono. Quale controllo fai sul tuo dispositivo?', 'Microfono selezionato, permessi e stato audio', 'Volume degli altoparlanti', 'Permesso della videocamera'],
  ['Vuoi lasciare un messaggio audio senza avviare una chiamata. Cosa usi?', 'Un vocale nella conversazione', 'Un invito video', 'La selezione della videocamera']
 ],
 verbali: [
  ['Quale comando avvia la registrazione audio?', 'Registra riunione', 'Condividi schermo', 'Attiva videocamera'],
  ['Come includi un collega interessato che non era in chiamata?', 'Lo aggiungo da Destinatari e conferme', 'Lo cerco tra gli ospiti del link', 'Gli assegno lo stesso reparto'],
  ['Come segnali di aver letto il PDF?', 'Premo Conferma lettura dopo averlo letto', 'Lo scarico e basta', 'Archivio il messaggio'],
  ['Dove verifica l’organizzatore chi ha letto?', 'In Destinatari e conferme', 'Nel calendario degli arrivi', 'Nelle impostazioni del microfono'],
 ],
 aiuto: [
  ['Quale richiesta aiuta a ricostruire l’inizio delle attività in NEX?', 'Qual è la prima attività registrata oggi?', 'Qual è la prossima consegna?', 'Qual è l’ultima attività di ieri?'],
  ['NEX Assist propone di cambiare la proprietà di un capo. Cosa controlli?', 'Codice, cliente e proprietà prevista', 'Solo la taglia', 'Solo l’orario della proposta'],
  ['La proposta riguarda un codice diverso dal capo in mano. Come procedi?', 'Sospendo la conferma e verifico la scheda corretta', 'Confermo se il cliente coincide', 'Confermo se il modello coincide']
 ],
 finiti: [
  ['La lavorazione è terminata. Come distingui una consegna ancora da confermare?', 'Controllo lo stato della consegna', 'Considero consegnati tutti i lotti finiti', 'Uso solo la data di arrivo'],
  ['Dove cerchi un lotto già archiviato?', 'Nell’archivio', 'Tra i nuovi arrivi', 'Nelle macchinate in corso'],
  ['Come ricostruisci i cicli eseguiti?', 'Consulto lo storico dei lavaggi', 'Leggo solo il programma predefinito', 'Controllo la prossima consegna']
 ],
 dashboard: [
  ['Come valuti l’andamento degli ingressi nel tempo?', 'Confronto gli ingressi per mese', 'Confronto le sole uscite di oggi', 'Leggo solo le scadenze future'],
  ['Quale indicatore consulti per capire quanto resta da evadere?', 'Ordini residui', 'Totale degli ordini già evasi', 'Ingressi del mese precedente'],
  ['Per individuare gli impegni più urgenti cosa controlli?', 'Le scadenze più vicine', 'Solo la dimensione degli ordini', 'Solo la data di creazione del cliente']
 ],
 pianificazione: [
  ['Cosa verifichi prima di distribuire le attività?', 'Presenze, turni, pause e abilitazioni', 'Solo il numero totale degli utenti', 'Solo la produzione di ieri'],
  ['A chi assegni una fase di lavoro?', 'A un operatore presente e abilitato alla postazione', 'A chi ha finito prima ieri, anche se assente', 'Al primo profilo disponibile senza controllarne i permessi'],
  ['Per stimare il lavoro ancora da fare in una fase cosa usi?', 'Il residuo della fase', 'Sempre il totale iniziale del lotto', 'Il totale già completato']
 ],
 macchine: [
  ['Quale parametro limita il carico della macchina?', 'Capacità configurata', 'Durata del turno', 'Numero di programmi disponibili'],
  ['Cosa verifichi per stimare la fine di un ciclo?', 'Durata del programma e ora di avvio', 'Solo la capacità della macchina', 'Solo la data di ingresso del lotto'],
  ['Un programma non è disponibile per una macchina. Cosa controlli?', 'Compatibilità e collegamenti configurati', 'Nome del cliente', 'Quantità di sacchetti']
 ],
 anagrafiche: [
  ['Un cliente esistente aggiunge un reparto. Dove lo associ?', 'Alla scheda del cliente corretto', 'A un duplicato del cliente', 'Al primo cliente in elenco'],
  ['Come eviti di creare schede doppie?', 'Cerco prima il cliente e confronto i riferimenti', 'Creo sempre una scheda per ogni ordine', 'Modifico il nome di una scheda simile'],
  ['Prima di cancellare un cliente cosa verifichi?', 'I dati collegati e le conseguenze della cancellazione', 'Solo la data di creazione', 'Solo il numero di reparti']
 ],
 prodotti: [
  ['Come restringi l’elenco ai prodotti da gestire?', 'Applico i filtri alle schede', 'Cambio il reparto dei prodotti', 'Creo nuove schede per i risultati'],
  ['Prima di preparare le etichette cosa controlli?', 'Schede selezionate e codici dei capi', 'Solo il numero di pagine', 'Solo il formato della carta'],
  ['Non trovi una scorta compatibile. Quale soluzione prevede il gestionale?', 'Registrare un nuovo capo idoneo', 'Usare una taglia diversa senza verifica', 'Duplicare il codice del capo scartato']
 ],
 codifica: [
  ['Quale dato associa la lettura al singolo prodotto?', 'Il codice registrato in scheda', 'Il solo colore', 'La data di consegna'],
  ['Il reparto di piegatura viene proposto automaticamente. Cosa fai?', 'Verifico che corrisponda alla destinazione prevista', 'Lo sostituisco sempre con l’ultimo usato', 'Cancello il codice prodotto'],
  ['Dove controlli un reparto di piegatura scelto manualmente per il capo?', 'Nella scheda del prodotto', 'Nella scheda della lavatrice', 'Nelle presenze']
 ],
 ordini: [
  ['Prima di aprire un lotto da un ordine Airtable cosa verifichi?', 'L’abbinamento del cliente', 'La chiusura di tutti gli ordini', 'La stampa delle etichette'],
  ['Due ordini appartengono allo stesso cliente. Come scegli quello corretto?', 'Confronto i riferimenti dell’ordine', 'Scelgo sempre il più recente', 'Uso solo il nome del cliente'],
  ['Dopo aver aperto il lotto come controlli il collegamento?', 'Confronto cliente e riferimenti con l’ordine originale', 'Controllo solo che esista un lotto nuovo', 'Apro un secondo lotto per confronto']
 ],
 resi: [
  ['Un capo atteso non è presente. Come lo segnali?', 'Come mancante', 'Come reso ricevuto', 'Come già riconsegnato'],
  ['Rientra un capo segnalato mancante. Cosa registri?', 'Il reso sul codice corrispondente', 'Un secondo mancante', 'Un nuovo prodotto con un altro codice'],
  ['Prima di rimettere in servizio un capo reso cosa verifichi?', 'Identità del capo, stato e idoneità', 'Solo il giorno della settimana', 'Solo la quantità dei resi']
 ],
 sacchetti: [
  ['Ricevi una fornitura di sacchetti. Quale movimento registri?', 'Un carico', 'Uno scarico', 'Una variazione del consumo per confezione'],
  ['Dove definisci quanti sacchetti servono per ciascuna confezione?', 'Nei consumi per confezione', 'Nella giacenza iniziale', 'Nel numero di confezioni prodotte'],
  ['Ogni confezione usa due sacchetti. Quanti ne consumi per 15 confezioni?', '30', '15', '17']
 ],
 report: [
  ['Il report mostra una quantità inattesa. Cosa controlli prima?', 'Dati salvati e stato della riconsegna del lotto', 'Formato della carta', 'Nome del file PDF'],
  ['Come distingui gli scarti dalle consegne ordinarie?', 'Verifico separatamente le relative voci', 'Sommo tutti gli scarti alle consegne', 'Considero ogni scarto un mancante'],
  ['Devi consegnare una copia senza annotazioni. Come procedi?', 'Scelgo la stampa senza note', 'Cancello le note dal lotto', 'Elimino gli interventi registrati']
 ],
 utenti: [
  ['Un operatore deve accedere a una funzione di reparto. Dove intervieni?', 'Nel profilo e nelle abilitazioni operative', 'Nell’anagrafica cliente', 'Nel programma della macchina'],
  ['Quali permessi assegni a un nuovo operatore?', 'Quelli necessari alle mansioni previste', 'Tutti i permessi amministrativi', 'Quelli del primo utente in elenco'],
  ['Dopo la modifica come verifichi il profilo?', 'Controllo le funzioni consentite e quelle riservate', 'Controllo solo il nome visualizzato', 'Provo solo con il profilo amministratore']
 ]
};
