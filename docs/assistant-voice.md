# Voce di Ti aiuto io

Ogni risposta della chat e delle guide di reparto ha **Ascolta / Ferma**. La casella
**Leggi le risposte ad alta voce** abilita la lettura delle nuove risposte per la
sola conversazione aperta, senza avviare audio al login né ricordare preferenze
di altri operatori sulla stessa postazione. La dettatura esistente resta separata:
l'operatore controlla il testo e preme Invia.

La voce è OpenAI Marin, generata dall'IA; non importa le impostazioni vocali di un
account ChatGPT. Il testo resta visibile e utilizzabile se l'audio fallisce.
Un browser che blocca l'avvio automatico propone di premere Ascolta. Chiudere la
guida, cambiare pagina, iniziare una domanda o dettare interrompe l'ascolto.

## Servizio

`mycroclean-voice` richiede JWT valido e verifica l'accesso con la stessa RPC
`laundry_assistant_knowledge(status)` dell'assistente testuale. Usa solo sul
server il segreto esistente `PRODUCT_PHOTO_OPENAI_KEY`; nessuna chiave OpenAI
arriva al browser. Non modifica capi, lotti, memoria o quote delle domande.

La sintesi usa `gpt-realtime-2.1-mini` via WebSocket, output PCM mono 24 kHz,
voce `marin`, risposta fuori conversazione, senza strumenti. Il testo passato è
solo da leggere, non una nuova domanda. L'audio viene restituito come WAV con
MIME audio/wav. Il client usa fetch autenticato con il JWT della sessione per
propagare anche l’annullamento (non supportato dal client Functions incluso). Segmenti fino a
1000 caratteri lato UI, limite server 1600; risposte lunghe non vengono tagliate.
Timeout 55 secondi, audio massimo 8 MiB per segmento. Audio e cache restano
soltanto in memoria nella conversazione aperta, senza storage persistente.

Scelta basata sulla documentazione OpenAI del 2 dicembre 2026: il precedente
Speech API (`gpt-4o-mini-tts`, `tts-1`) termina il 6 gennaio 2027, con migrazione
raccomandata alla Realtime API. Riferimenti:
- https://developers.openai.com/api/docs/guides/text-to-speech
- https://developers.openai.com/api/docs/guides/realtime-conversations
- https://developers.openai.com/api/docs/guides/voice-websockets?api=realtime

## Verifica

- `node tests/assistant-voice-edge.cjs`: accessi, payload, audio, errori e annullamento.
- `NODE_PATH=/tmp/mycroclean-ui-check/node_modules node tests/assistant-voice-ui.cjs`:
  consenso, cache, recupero blocco autoplay, chiusura durante richiesta,
  lettura integrale di risposte lunghe e integrazione nella chat.
- Verifica manuale su postazione: aprire Ti aiuto io, inviare una domanda,
  premere Ascolta, verificare lingua e intelligibilità, Ferma, dettatura e
  chiusura guida; ripetere da smartphone. I test simulati non attestano la
  riproduzione negli altoparlanti né l'abilitazione del modello nel progetto OpenAI.
