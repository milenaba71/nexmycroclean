# Equistasi® Easy Start — specifica della piattaforma
Revisione 0.1 · prototipo didattico da approvare

## Scopo
Piattaforma formativa responsive per fisioterapisti: prima teoria e razionale, poi ragionamento clinico, simulazioni, sicurezza e verifica. Slogan: Conosci. Comprendi. Applica. Valuta. La tecnologia è Equistasi. La competenza è la tua.

## Navigazione e moduli (ordine definitivo)
1. Conosci Equistasi — tecnologia, propriocezione, evidenze.
2. Protocollo FPF — facilitazione propriocettiva funzionale e riprogrammazione dello schema motorio.
3. Protocollo MSD — modulazione segmentaria del dolore, metameri, dermatomeri, palpazione.
4. Impara a leggere il movimento — agonisti, antagonisti, sinergici, stabilizzatori, compensi, catene cinetiche.
5. Scegli il protocollo — dolore predominante o disfunzione motoria.
6. La tua prima applicazione — valutazione, scelta motivata e rivalutazione; solo simulazione prima del modulo sicurezza.
7. Casi clinici interattivi — cinque casi simulati con domande e spiegazioni.
8. Sicurezza e precauzioni — istruzioni d'uso, reazioni indesiderate, sospensione e vigilanza.
9. Integra Equistasi nella seduta — riabilitazione manuale e motoria, continuità.
10. Verifica delle competenze — esame teorico e verifica pratica del tutor.

## Funzionalità del prototipo
- Home con dieci moduli, raggruppati in conoscenza, ragionamento clinico, esperienza applicativa, consolidamento, autonomia professionale.
- Lezioni testuali e quiz con spiegazioni; punteggi e progressi locali.
- Casi clinici simulati: cervicale, lombare, spalla, ginocchio e reazione indesiderata.
- Test finale disponibile dopo il completamento dei nove moduli precedenti.
- Layout desktop/mobile. Nessuna dipendenza esterna, nessuna connessione a Mycroclean o al suo database.
- Il prototipo non include autenticazione, video definitivi, PDF, selezione di punti su tavola anatomica, pannello admin né attestati reali.

## Funzionalità della versione successiva
### Professionista
Accesso autenticato; dashboard con avanzamento e ripresa dall'ultima lezione; contenuti video, trascrizioni, PDF, bibliografia e tavole anatomiche versionati; esercitazioni anatomiche con scelta di lato, distretto e punto; motivazione della scelta e feedback; quiz con tentativi registrati; richiesta al tutor; verifica pratica e attestato formativo dopo approvazione umana.
### Tutor
Vede soltanto professionisti assegnati; commenta i casi simulati; verifica checklist e competenze pratiche; registra approvazione o richiesta di approfondimento.
### Amministratore
Gestisce contenuti, versioni, quiz, utenti e tutor; monitora completamenti, tassi di abbandono e qualità formativa; pubblica lezioni solo dopo approvazione clinica e regolatoria.
### Modello dati proposto
profiles (id, ruolo), courses, modules (ordine, stato), lessons (testo, video_url, pdf_url, versione), questions, answer_options, simulated_cases, case_questions, attempts, module_progress, tutor_assignments, practical_assessments, completion_records, content_approvals. Autorizzazioni per ruolo e utente, RLS su Supabase; nessun dato di pazienti reali nella piattaforma iniziale. Database e autenticazione distinti da Mycroclean.
### Sicurezza e rilascio
Contenuti FPF e MSD da validare; nessuna indicazione automatica per pazienti reali; avvertenze già nei primi moduli; simulazioni prima della verifica sicurezza; nessuna applicazione clinica senza istruzioni d'uso e appropriatezza. Attestato non ECM e non abilitante. Verifica anatomica delle immagini e approvazione dei testi. Se in futuro si gestiscono dati sanitari, valutazione GDPR, minimizzazione, accessi, conservazione e sicurezza prima dell'attivazione.
### Collaudo
1. Aprire index.html in un browser moderno (anche da server locale).
2. Verificare che l'ordine dei moduli sia 1–10.
3. Completare un quiz con risposte corrette e verificare progressi.
4. Ripetere con risposte errate e controllare il feedback.
5. Ricaricare la pagina e verificare il salvataggio locale.
6. Aprire il modulo 10 prima di completare gli altri: il test non deve essere disponibile.
7. Verificare i cinque casi simulati e il layout smartphone.
8. Verificare che nessuna richiesta di rete o integrazione Mycroclean sia necessaria.
### Pubblicazione
Prototipo isolato nella cartella equistasi-easy-start sul ramo omonimo. Per produzione preferibile repository dedicato e progetto hosting separato; nessun collegamento a database Mycroclean. Confermare il dominio esatto e configurare DNS soltanto dopo approvazione. Non unire al ramo principale o pubblicare contenuti clinici non approvati.
