/* Audio stays on this device. */
(() => {
  const sound = window.ChatSound = { owner: null, enabled: true, context: null, known: new Set(), initialized: false };
  let ringUntil = 0;
  let ringTimer;
  let stopChime;

  sound.ready = () => !!sound.owner && sound.enabled && sound.context?.state === 'running';

  function tones(frequencies, spacing, length, volume) {
    const ctx = sound.context;
    const stop = frequencies.map((frequency, index) => {
      const tone = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + index * spacing;
      tone.type = 'sine';
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(volume, start + .015);
      gain.gain.exponentialRampToValueAtTime(.001, start + length - .01);
      tone.connect(gain);
      gain.connect(ctx.destination);
      const disconnect = () => { tone.disconnect(); gain.disconnect(); };
      tone.onended = disconnect;
      tone.start(start);
      tone.stop(start + length);
      return () => { tone.onended = null; tone.stop(); disconnect(); };
    });
    return () => stop.forEach(cancel => cancel());
  }

  function pauseRing() {
    if (ringTimer !== undefined) clearTimeout(ringTimer);
    ringTimer = undefined;
    stopChime?.();
    stopChime = null;
  }

  function ring() {
    pauseRing();
    const remaining = ringUntil - Date.now();
    if (!sound.ready() || remaining <= 0) return;
    try { stopChime = tones([660, 880], .26, .23, .18); } catch { return; }
    ringTimer = setTimeout(ring, Math.min(2300, remaining));
  }

  sound.startCallRing = duration => {
    ringUntil = Date.now() + duration;
    ring();
  };

  sound.stopCallRing = () => {
    ringUntil = 0;
    pauseRing();
  };

  sound.sync = owner => {
    owner = owner || null;
    if (sound.owner === owner) return;
    sound.stopCallRing();
    sound.owner = owner;
    sound.known.clear();
    sound.initialized = false;
    sound.enabled = true;
    try { sound.enabled = localStorage.getItem('mycroclean.chat.sound:' + owner) !== 'off'; } catch {}
    sound.render();
  };

  sound.render = () => {
    const ready = sound.ready();
    document.querySelectorAll('[data-chat-sound]').forEach(button => {
      if (button.hasAttribute('data-call-audio-prompt')) {
        button.hidden = ready;
        return;
      }
      const caption = button.querySelector('[data-chat-sound-caption]');
      if (caption) caption.textContent = ready ? 'Suoneria attiva' : sound.enabled ? 'Attiva suoneria' : 'Suoneria spenta';
      else button.textContent = !sound.enabled ? '🔇 Suono disattivato' : ready ? '🔔 Suono attivo' : '🔔 Attiva audio';
      button.setAttribute('aria-pressed', String(ready));
      button.title = 'Avvisi sonori per messaggi e videochiamate su questo dispositivo';
    });
  };

  function audioStateChanged() {
    if (!sound.ready()) pauseRing();
    else if (ringTimer === undefined && ringUntil > Date.now()) ring();
    sound.render();
  }

  sound.unlock = async () => {
    if (!sound.owner || !sound.enabled) return false;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return false;
      if (!sound.context || sound.context.state === 'closed') {
        sound.context = new Audio();
        sound.context.onstatechange = audioStateChanged;
      }
      if (sound.context.state !== 'running') await sound.context.resume();
      audioStateChanged();
      return sound.ready();
    } catch { return false; }
  };

  sound.play = () => {
    if (!sound.ready()) return false;
    try { tones([740, 988], .16, .25, .12); return true; } catch { return false; }
  };

  sound.receive = rows => {
    if (!sound.owner) return;
    let fresh = false;
    for (const row of rows) {
      if (!sound.known.has(row.id)) fresh = true;
      sound.known.add(row.id);
    }
    if (sound.initialized && fresh) sound.play();
    sound.initialized = true;
  };

  sound.toggle = async () => {
    const owner = sound.owner;
    if (!owner) return;
    if (sound.ready()) {
      sound.enabled = false;
      pauseRing();
    } else {
      sound.enabled = true;
      const unlocked = await sound.unlock();
      if (sound.owner !== owner) return;
      if (!unlocked) notify('Audio non disponibile. Controlla il volume e le impostazioni audio del browser.');
      else if (ringUntil <= Date.now()) sound.play();
    }
    try { localStorage.setItem('mycroclean.chat.sound:' + owner, sound.enabled ? 'on' : 'off'); } catch {}
    sound.render();
  };

  for (const event of ['pointerdown', 'click', 'keydown']) {
    document.addEventListener(event, e => {
      if (e.target?.closest?.('[data-chat-sound]')) return;
      if (sound.enabled && !sound.ready()) void sound.unlock();
    }, { capture: true, passive: true });
  }
})();
