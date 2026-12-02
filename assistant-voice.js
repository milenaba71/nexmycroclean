/* Spoken answers are optional. No microphone capture, keys or saved audio here. */
(() => {
 let current = null;
 const stopAll = () => current?.();
 window.addEventListener('pagehide', stopAll);
 document.addEventListener('visibilitychange', () => { if (document.hidden) stopAll(); });
 const element = (tag, text) => { const node = document.createElement(tag); if (text) node.textContent = text; return node; };
 // Keep complete answers, splitting at punctuation/word boundaries without dropping text.
 function split(text) {
  const parts = []; let rest = text.trim();
  while (rest.length > 1000) {
   const prefix = rest.slice(0, 1000), boundary = Math.max(prefix.lastIndexOf('. '), prefix.lastIndexOf('\n'), prefix.lastIndexOf('! '), prefix.lastIndexOf('? '));
   const end = boundary > 400 ? boundary + 1 : Math.max(prefix.lastIndexOf(' '), 0) || 1000;
   parts.push(rest.slice(0, end)); rest = rest.slice(end).trimStart();
  }
  if (rest) parts.push(rest); return parts;
 }
 window.createAssistantVoice = function({ active = () => true, beforePlay = () => {} } = {}) {
  const controls = element('div'), label = element('label'), automatic = element('input'), note = element('small', 'Voce OpenAI · generata dall’IA');
  controls.className = 'assistant-voice-controls'; controls.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;margin:10px 0';
  automatic.type = 'checkbox'; automatic.style.width = 'auto'; label.style.cssText = 'display:flex;align-items:center;gap:8px;margin:0';
  // Session-only opt-in: shared workstations never inherit another operator’s preference.
  label.append(automatic, document.createTextNode('Leggi le risposte ad alta voce')); controls.append(label, note);
  let session = null;
  const usable = box => active() && box.isConnected && (!box.closest('dialog') || box.closest('dialog').open);
  function stop() {
   const s = session; if (!s) return; session = null; if (current === stop) current = null;
   s.controller.abort(); s.audio.pause(); s.audio.removeAttribute('src'); s.audio.load();
   s.release?.(); s.observer.disconnect(); s.dialog?.removeEventListener('close', stop);
   for (const url of s.urls) URL.revokeObjectURL(url);
   s.button.textContent = '🔊 Ascolta'; s.button.setAttribute('aria-pressed', 'false'); s.status.textContent = '';
  }
  automatic.onchange = () => { if (!automatic.checked) stop(); };
  function add(host, text, { fresh = false } = {}) {
   if (!text?.trim()) return;
   const box = element('div'), button = element('button', '🔊 Ascolta'), status = element('span');
   box.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px'; box.dataset.assistantSpeech = '';
   button.type = 'button'; button.className = 'btn secondary'; button.setAttribute('aria-pressed', 'false');
   status.setAttribute('role', 'status'); box.append(button, status); host.append(box);
   const cached = new Map();
   button.onclick = async () => {
    if (session?.button === button) { stop(); return; }
    if (!usable(box)) return;
    stopAll(); beforePlay();
    const s = { button, status, controller: new AbortController(), audio: new Audio(), urls: [], dialog: box.closest('dialog') };
    session = s; current = stop; s.audio.preload = 'auto';
    const live = () => session === s && usable(box);
    s.observer = new MutationObserver(() => { if (session === s && !usable(box)) stop(); });
    s.observer.observe(document.body, { childList: true, subtree: true });
    if (s.dialog) { s.observer.observe(s.dialog, { attributes: true, attributeFilter: ['open'] }); s.dialog.addEventListener('close', stop); }
    button.textContent = '⏹ Ferma'; button.setAttribute('aria-pressed', 'true');
    try {
     const parts = split(text);
     for (let i = 0; i < parts.length; i++) {
      status.textContent = 'Preparazione voce…' + (parts.length > 1 ? ' '+(i+1)+'/'+parts.length : '');
      let blob = cached.get(i);
      if (!blob) {
       const { data: auth, error } = await appSupabase.auth.getSession();
       if (error || !auth?.session?.access_token) throw Error('Accedi nuovamente al gestionale per ascoltare la risposta.');
       // The bundled Functions client does not forward AbortSignal: use an authenticated fetch.
       const timeout = setTimeout(() => s.controller.abort(), 65000);
       try {
        const response = await fetch(window.MYCRO_CONFIG.url + '/functions/v1/mycroclean-voice', {
         method: 'POST', headers: { Authorization: 'Bearer ' + auth.session.access_token, apikey: window.MYCRO_CONFIG.key, 'Content-Type': 'application/json' },
         body: JSON.stringify({ text: parts[i] }), signal: s.controller.signal,
        });
        if (!response.ok) { const detail = await response.json().catch(() => null); throw Error(detail?.error || 'Voce non disponibile. Premi Ascolta per riprovare.'); }
        blob = await response.blob();
       } finally { clearTimeout(timeout); }
       if (!live()) { if (session === s) stop(); return; }
       if (!blob.size || !blob.type.startsWith('audio/')) throw Error('Audio non disponibile. Premi Ascolta per riprovare.');
       cached.set(i, blob);
      }
      if (!live()) { if (session === s) stop(); return; }
      const url = URL.createObjectURL(blob); s.urls.push(url); s.audio.src = url;
      await new Promise((resolve, reject) => {
       s.release = resolve;
       s.audio.onended = resolve;
       s.audio.onerror = () => reject(Error('Riproduzione audio non riuscita. Premi Ascolta per riprovare.'));
       s.audio.play().then(() => { if (live()) status.textContent = 'In ascolto' + (parts.length > 1 ? ' '+(i+1)+'/'+parts.length : ''); }).catch(e => reject(e));
      });
      if (!live()) { if (session === s) stop(); return; }
      URL.revokeObjectURL(url); s.urls.splice(s.urls.indexOf(url), 1);
     }
     if (session === s) stop();
    } catch (error) {
     if (!live()) { if (session === s) stop(); return; }
     stop(); status.textContent = error.name === 'NotAllowedError' ? 'Il browser richiede un tocco: premi Ascolta per avviare la voce.' : error.message || 'Voce non disponibile. Puoi leggere la risposta.';
    }
   };
   if (fresh && automatic.checked && usable(box)) button.click();
  }
  return { element: controls, add, stop };
 };
})();
