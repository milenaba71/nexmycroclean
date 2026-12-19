'use strict';

function apriTest([id, titolo], pulsante) {
 const dialog = $('testModulo');
 const form = $('domande');
 const esito = $('esito');
 const verifica = $('verifica');
 const domandeModulo = domande[id];
 $('titoloTest').textContent = titolo;
 form.replaceChildren();
 esito.hidden = true;
 verifica.textContent = 'Verifica risposte';
 domandeModulo.forEach(([testo, ...opzioni], indice) => {
  const gruppo = document.createElement('fieldset');
  const legenda = document.createElement('legend');
  legenda.textContent = (indice + 1) + '. ' + testo;
  gruppo.append(legenda);
  const ordine = opzioni.map((_, i) => i);
  for (let i = ordine.length - 1; i > 0; i--) {
   const j = Math.floor(Math.random() * (i + 1));
   [ordine[i], ordine[j]] = [ordine[j], ordine[i]];
  }
  for (const i of ordine) {
   const label = document.createElement('label');
   const radio = document.createElement('input');
   radio.type = 'radio';
   radio.name = 'risposta' + indice;
   radio.value = i;
   radio.required = true;
   label.append(radio, opzioni[i]);
   gruppo.append(label);
  }
  form.append(gruppo);
 });
 form.onsubmit = event => {
  event.preventDefault();
  if (!esito.hidden) {
   apriTest([id, titolo], pulsante);
   return;
  }
  let punti = 0;
  form.querySelectorAll('fieldset').forEach((gruppo, indice) => {
   const corretta = gruppo.querySelector(':checked').value === '0';
   if (corretta) punti++;
   gruppo.disabled = true;
   const nota = document.createElement('strong');
   nota.className = corretta ? 'giusta' : 'err';
   nota.textContent = corretta ? 'Risposta corretta' : 'Risposta errata. La risposta corretta è “' + domandeModulo[indice][1] + '”.';
   gruppo.append(nota);
  });
  const risultato = punti + '/' + domandeModulo.length;
  esito.textContent = 'Risposte corrette ' + risultato + (punti === domandeModulo.length ? ' · Ottimo lavoro!' : ' · Rivedi le risposte e riprova.');
  esito.hidden = false;
  pulsante.textContent = 'Ripeti test · ' + risultato;
  verifica.textContent = 'Riprova';
  esito.focus();
  dialog.scrollTop = 0;
 };
 if (!dialog.open) dialog.showModal();
 $('titoloTest').focus();
 dialog.scrollTop = 0;
}

function aggiungiTest(card, course, ids, scheda = false) {
 const [id, titolo] = course;
 if (!domande[id]) return;
 const button = document.createElement('button');
 button.className = 'apriTest';
 button.textContent = 'Test di apprendimento';
 button.setAttribute('aria-description', titolo);
 button.disabled = !scheda && !ids.has(id + 'mp4') && !ids.has(id + 'pdf');
 button.onclick = () => apriTest(course, button);
 card.querySelector('.copy').append(button);
}

document.getElementById('chiudiTest').onclick = () => $('testModulo').close();
document.getElementById('testModulo').onclose = () => {
 $('domande').replaceChildren();
 $('domande').onsubmit = null;
 $('esito').textContent = '';
};
