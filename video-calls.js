(() => {
  'use strict';

  const maxInvitees = 5;
  const inviteDuration = 90000;
  const connectTimeout = 45000;
  const stun = { urls: 'stun:stun.l.google.com:19302' };
  const labels = { invited: 'Invito inviato', joined: 'In collegamento', declined: 'Invito rifiutato', left: 'Uscito', missed: 'Nessuna risposta' };
  const guestPage = document.querySelector('[data-video-guest-page]');
  const newToken = () => crypto.randomUUID().replaceAll('-', '');
  const guestSession = guestPage && typeof crypto.randomUUID === 'function' ? newToken() : null;
  let room = null;
  let dialog;
  let banner;
  let pendingPoll;
  let picker;
  let invitation;
  let silencedInvitation;
  let dismissing;
  let owner;

  const identity = () => guestPage ? guestSession : cloudUser?.email?.toLowerCase();
  const get = name => dialog.querySelector(`[data-video-${name}]`);
  const active = candidate => room === candidate && candidate.owner === identity();

  async function rpc(action, payload = {}, expectedOwner = identity()) {
    if (!expectedOwner || expectedOwner !== identity()) throw Error('VIDEO_FORBIDDEN');
    const request = guestPage ? { ...payload, session: guestSession } : payload;
    const endpoint = guestPage ? 'laundry_video_guest' : 'laundry_video_call';
    const { data, error } = await appSupabase.rpc(endpoint, { p_action: action, p: request });
    if (expectedOwner !== identity()) throw Error('VIDEO_FORBIDDEN');
    if (error) throw Error(error.message);
    return data;
  }

  function show() {
    if (dialog) return;
    dialog = document.createElement('dialog');
    dialog.className = 'video-call-dialog';
    dialog.setAttribute('aria-labelledby', 'videoCallTitle');
    dialog.innerHTML = `
      <div class="video-call-header">
        <h2 id="videoCallTitle">Videochiamata</h2>
        <button type="button" class="video-call-close" data-video-close aria-label="Chiudi">×</button>
      </div>
      <p class="video-call-status" data-video-status role="status"></p>
      <form data-video-form hidden>
        <label class="video-call-search">Cerca collega
          <input type="search" placeholder="Nome o indirizzo email" data-video-search autocomplete="off">
        </label>
        <fieldset class="video-call-people">
          <legend>Invita fino a 5 persone</legend>
          <div data-video-choices></div>
        </fieldset>
        <label class="video-call-guest-choice"><input type="checkbox" data-video-invite-guest> Invita un ospite con un link</label>
        <div class="video-call-actions">
          <button type="submit" class="btn primary" data-video-start disabled>Chiama</button>
          <button type="button" class="btn secondary" data-video-cancel>Annulla</button>
        </div>
      </form>
      <div data-video-meeting hidden>
        <section class="video-call-share" data-video-share hidden>
          <label>Link di invito per l’ospite <input type="text" data-video-link readonly></label>
          <button type="button" class="btn primary" data-video-copy>Copia link</button>
          <small data-video-share-status role="status">Valido per 10 minuti e utilizzabile una sola volta.</small>
        </section>
        <div class="video-call-grid" data-video-grid></div>
        <ul class="video-call-roster" data-video-roster aria-label="Partecipanti e inviti"></ul>
        <div class="video-call-actions">
          <button type="button" class="btn secondary video-device" data-video-mic aria-pressed="false" disabled>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="9" y="2" width="6" height="13" rx="3"/>
              <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6"/>
              <path class="video-device-slash" d="M2 2l20 20"/>
            </svg>
            Microfono
          </button>
          <button type="button" class="btn secondary video-device" data-video-camera aria-pressed="false" disabled>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="2" y="5" width="13" height="14" rx="2"/>
              <path d="M15 10l7-4v12l-7-4"/>
              <path class="video-device-slash" d="M2 2l20 20"/>
            </svg>
            Videocamera
          </button>
          <button type="button" class="btn secondary" data-video-screen aria-pressed="false" hidden disabled>Condividi schermo</button>
          <button type="button" class="btn secondary" data-video-record aria-pressed="false" hidden disabled>Registra riunione</button>
          <button type="button" class="btn secondary" data-video-play hidden>Attiva l’audio della chiamata</button>
          <button type="button" class="btn video-call-end" data-video-end>Termina chiamata</button>
        </div>
        <p class="video-call-status" data-video-screen-status role="status"></p>
        <p class="video-call-recording" data-video-recording role="status" hidden></p>
      </div>`;
    document.body.append(dialog);
    get('close').onclick = get('cancel').onclick = get('end').onclick = () => closeDialog();
    dialog.addEventListener('cancel', event => { event.preventDefault(); closeDialog(); });
    get('search').addEventListener('input', filterChoices);
    get('invite-guest').onchange = updateSelection;
    get('form').addEventListener('submit', event => {
      event.preventDefault();
      if (!picker || room || get('start').disabled) return;
      void begin({ recipients: [...picker.selected], guestToken: get('invite-guest').checked ? newToken() : null });
    });
    get('copy').onclick = async () => {
      const input = get('link');
      try {
        await navigator.clipboard.writeText(input.value);
        get('share-status').textContent = 'Link copiato. Puoi mandarlo all’ospite.';
      } catch {
        input.focus();
        input.select();
        get('share-status').textContent = 'Copia il link selezionato e mandalo all’ospite.';
      }
    };
    get('mic').onclick = () => toggleTracks('audio', 'mic');
    get('camera').onclick = () => toggleTracks('video', 'camera');
    get('screen').onclick = () => { if (room) void toggleScreen(room); };
    get('record').onclick = () => {
      const call=room;
      if (!call||guestPage||!call.host) return;
      if (call.minutes?.state==='recording')window.MeetingMinutes?.stop(call);
      else if (!call.minutes)void window.MeetingMinutes?.start(call,()=>{if(active(call))updateRecording(call);});
    };
    get('play').onclick = () => {
      get('play').hidden = true;
      for (const peer of room?.peers.values() || []) playRemote(room, peer.video);
    };
  }

  function closeDialog() {
    if (room) finish(room);
    picker = null;
    dialog?.close();
    void poll();
  }

  function status(message) { get('status').textContent = message; }

  function openDialog() {
    show();
    if (!dialog.open) dialog.showModal();
  }

  function filterChoices() {
    const query = get('search').value.trim().toLocaleLowerCase('it');
    let matches = 0;
    for (const label of get('choices').querySelectorAll('label')) {
      label.hidden = !label.dataset.search.includes(query);
      if (!label.hidden) matches++;
    }
    const empty = get('choices').querySelector('p');
    if (empty) empty.hidden = matches > 0;
  }

  function updateSelection() {
    const guest = get('invite-guest');
    const count = picker.selected.size + Number(guest.checked);
    guest.disabled = count >= maxInvitees && !guest.checked;
    for (const check of get('choices').querySelectorAll('input')) check.disabled = count >= maxInvitees && !check.checked;
    get('start').disabled = count === 0;
    get('start').textContent = count ? `Chiama (${count})` : 'Chiama';
  }

  async function choosePeople() {
    if (!identity() || room) return;
    openDialog();
    const selection = picker = { owner: identity(), selected: new Set() };
    get('form').hidden = false;
    get('meeting').hidden = true;
    get('choices').replaceChildren();
    get('search').value = '';
    get('invite-guest').checked = false;
    updateSelection();
    status('Caricamento dei colleghi…');
    try {
      const users = await LotChat.rpc('users');
      if (picker !== selection || identity() !== selection.owner) return;
      for (const user of users) {
        const label = document.createElement('label');
        label.dataset.search = `${user.name || ''} ${user.email}`.toLocaleLowerCase('it');
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.addEventListener('change', () => {
          if (check.checked) selection.selected.add(user.email);
          else selection.selected.delete(user.email);
          updateSelection();
        });
        const name = document.createElement('span');
        name.textContent = user.name || user.email;
        const address = document.createElement('small');
        address.textContent = user.email;
        name.append(address);
        label.append(check, name);
        get('choices').append(label);
      }
      const empty = document.createElement('p');
      empty.textContent = users.length ? 'Nessun collega corrisponde alla ricerca.' : 'Nessun collega disponibile.';
      get('choices').append(empty);
      filterChoices();
      status('');
      get('search').focus();
    } catch (error) {
      if (picker === selection) status('Elenco dei colleghi non disponibile. Puoi comunque invitare un ospite con un link.');
    }
  }

  function hideInvitation() {
    window.ChatSound?.stopCallRing?.();
    invitation = null;
    banner?.remove();
    banner = null;
  }

  function renderInvitation(invites) {
    if (silencedInvitation && !invites.some(item => item.id === silencedInvitation)) silencedInvitation = null;
    const next = invites.find(item => item.id !== dismissing);
    if (!next) return hideInvitation();
    if (invitation?.id === next.id) return;
    hideInvitation();
    invitation = next;
    banner = document.createElement('section');
    banner.className = 'video-call-banner';
    banner.setAttribute('aria-label', 'Invito alla videochiamata');
    banner.innerHTML = `<p role="status"></p><div class="video-call-actions">
      <button type="button" class="btn primary">Rispondi</button>
      <button type="button" class="btn secondary">Rifiuta</button>
      <button type="button" class="btn secondary" data-chat-sound data-call-audio-prompt hidden>Attiva audio</button>
    </div>`;
    banner.querySelector('p').textContent = `${next.host_name} ti invita a una videochiamata.`;
    const [answer, decline, audio] = banner.querySelectorAll('button');
    answer.onclick = () => {
      silencedInvitation = next.id;
      void begin({ invite: next });
    };
    audio.onclick = () => void window.ChatSound?.toggle();
    decline.onclick = async () => {
      dismissing = next.id;
      silencedInvitation = next.id;
      hideInvitation();
      try { await rpc('decline', { id: next.id }); }
      catch (error) { notify('Impossibile rifiutare l’invito. Riprova.'); }
      finally { dismissing = null; void poll(); }
    };
    document.body.append(banner);
    const remaining = Date.parse(next.created_at) + inviteDuration - Date.now();
    const duration = Number.isFinite(remaining) ? Math.max(0, Math.min(remaining, inviteDuration)) : inviteDuration;
    if (silencedInvitation !== next.id) window.ChatSound?.startCallRing?.(duration);
    window.ChatSound?.render();
  }

  function tile(name, local = false) {
    const element = document.createElement('figure');
    element.className = 'video-call-tile';
    const video = document.createElement('video');
    video.autoplay = true;
    video.playsInline = true;
    video.muted = local;
    const caption = document.createElement('figcaption');
    caption.textContent = name;
    element.append(video, caption);
    if (!local && (element.requestFullscreen || video.webkitEnterFullscreen)) {
      const zoom = document.createElement('button');
      zoom.type = 'button';
      zoom.className = 'video-call-zoom';
      zoom.setAttribute('aria-label', `Ingrandisci il video di ${name}`);
      zoom.textContent = 'Ingrandisci';
      zoom.onclick = async () => {
        try {
          if (document.fullscreenElement === element) await document.exitFullscreen();
          else if (element.requestFullscreen) await element.requestFullscreen();
          else video.webkitEnterFullscreen();
        } catch { get('screen-status').textContent = 'La visualizzazione a schermo intero non è disponibile.'; }
      };
      element.append(zoom);
    }
    get('grid').append(element);
    return { element, video, caption };
  }

  function setMediaButtons(stream) {
    for (const [kind, control] of [['audio', 'mic'], ['video', 'camera']]) {
      const tracks = stream?.getTracks().filter(track => track.kind === kind && track.readyState === 'live') || [];
      get(control).disabled = tracks.length === 0 || (kind === 'video' && !!room?.screen);
      get(control).setAttribute('aria-pressed', String(tracks.some(track => track.enabled)));
    }
  }

  function toggleTracks(kind, control) {
    if (!room?.stream) return;
    const enabled = get(control).getAttribute('aria-pressed') !== 'true';
    for (const track of room.stream.getTracks()) if (track.kind === kind) track.enabled = enabled;
    setMediaButtons(room.stream);
  }

  function updateScreenButton(call) {
    const button = get('screen');
    const supported = typeof navigator.mediaDevices?.getDisplayMedia === 'function';
    button.hidden = false;
    button.disabled = !supported || !call.ready || call.screenBusy;
    button.setAttribute('aria-pressed', String(!!call.screen));
    button.textContent = call.screen ? 'Interrompi condivisione' : 'Condividi schermo';
    if (!supported && call.ready) get('screen-status').textContent = 'Da questo dispositivo puoi vedere lo schermo degli altri. Per condividere il tuo, usa un browser che supporta la condivisione.';
  }

  function updateRecording(call) {
    const control=get('record'),badge=get('recording');
    const state=call.minutes?.state;
    const recording=call.host?state==='recording':call.remoteRecording===true;
    control.hidden=!!guestPage||!call.host||!window.MeetingMinutes?.supported();
    control.disabled=!call.ready||state==='starting'||state==='stopping';
    control.setAttribute('aria-pressed',String(recording));
    control.textContent=state==='starting'?'Avvio registrazione…':state==='stopping'?'Salvataggio audio…':recording?'Termina registrazione':'Registra riunione';
    badge.hidden=!recording;
    badge.textContent=recording?'Registrazione audio in corso · verrà preparato un verbale.':'';
  }

  async function replaceVideo(call, track) {
    await Promise.all([...call.peers.values()].map(async peer => {
      try { await peer.videoSender?.replaceTrack(track); }
      catch (error) { if (call.peers.get(peer.id) === peer && peer.pc.signalingState !== 'closed') throw error; }
    }));
  }

  async function restoreCamera(call) {
    const shared = call.screen;
    if (!shared) return;
    call.screen = null;
    for (const track of shared.getTracks()) track.stop();
    const camera = call.stream.getVideoTracks()[0];
    if (camera) camera.enabled = call.cameraWasEnabled;
    call.local.video.srcObject = call.stream;
    call.local.caption.textContent = 'Tu';
    setMediaButtons(call.stream);
    await replaceVideo(call, camera?.readyState === 'live' ? camera : null);
  }

  async function toggleScreen(call) {
    if (!active(call) || !call.ready || call.screenBusy) return;
    call.screenBusy = true;
    updateScreenButton(call);
    const status = get('screen-status');
    status.textContent = '';
    try {
      if (call.screen) {
        await restoreCamera(call);
        status.textContent = 'Condivisione terminata.';
        return;
      }
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 12, max: 15 } }, audio: false
      });
      if (!active(call)) { for (const track of stream.getTracks()) track.stop(); return; }
      for (const track of stream.getAudioTracks()) track.stop();
      const screen = stream.getVideoTracks()[0];
      if (!screen) throw Error('VIDEO_SCREEN_UNAVAILABLE');
      const camera = call.stream.getVideoTracks()[0];
      call.screen = stream;
      call.cameraWasEnabled = camera?.enabled ?? false;
      if (camera) camera.enabled = false;
      setMediaButtons(call.stream);
      await replaceVideo(call, screen);
      if (!active(call)) return;
      if (screen.readyState !== 'live') { await restoreCamera(call); return; }
      screen.addEventListener('ended', () => {
        if (active(call) && call.screen === stream) void toggleScreen(call);
      }, { once: true });
      call.local.video.srcObject = stream;
      call.local.caption.textContent = 'Il tuo schermo';
      status.textContent = 'Schermo condiviso in diretta.';
    } catch (error) {
      if (!active(call)) return;
      await restoreCamera(call).catch(() => {});
      if (error.name !== 'NotAllowedError') status.textContent = 'Impossibile condividere lo schermo. Riprova.';
    } finally {
      call.screenBusy = false;
      if (active(call)) updateScreenButton(call);
    }
  }

  function callError(error) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return 'Consenti l’uso di microfono e fotocamera nelle impostazioni del browser, poi riprova.';
    if (error.name === 'NotFoundError') return 'Microfono o fotocamera assenti. Collega i dispositivi e riprova.';
    if (error.name === 'NotReadableError') return 'Microfono o fotocamera non disponibili. Verifica che siano liberi e riprova.';
    if (error.message === 'VIDEO_BUSY') return 'Hai già una videochiamata aperta su un altro dispositivo o scheda.';
    if (error.message === 'VIDEO_ROOM_NOT_FOUND') return 'L’invito è scaduto o la videochiamata è terminata.';
    if (error.message === 'VIDEO_INVALID_NAME') return 'Inserisci un nome tra 1 e 60 caratteri.';
    if (error.message === 'VIDEO_UNSUPPORTED') return 'Questo browser non supporta la videochiamata. Apri il gestionale in un browser aggiornato.';
    return 'Impossibile avviare la videochiamata. Riprova.';
  }

  async function begin({ recipients, invite, guestToken, guestJoin }) {
    const currentOwner = identity();
    if (!currentOwner || room) return;
    openDialog();
    picker = null;
    hideInvitation();
    const call = room = {
      id: guestJoin ? null : invite?.id || crypto.randomUUID(), owner: currentOwner, host: !invite && !guestJoin, peers: new Map(),
      ready: false, requested: false, people: []
    };
    get('form').hidden = true;
    get('meeting').hidden = false;
    get('share').hidden = true;
    get('link').value = '';
    get('grid').replaceChildren();
    get('roster').replaceChildren();
    get('play').hidden = true;
    get('screen-status').textContent = '';
    updateScreenButton(call);
    updateRecording(call);
    get('end').textContent = call.host ? 'Termina chiamata' : 'Esci dalla chiamata';
    setMediaButtons(null);
    status('Attendi l’accesso a microfono e fotocamera…');
    try {
      if (!window.RTCPeerConnection || !navigator.mediaDevices?.getUserMedia) throw Error('VIDEO_UNSUPPORTED');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: { ideal: 640 }, height: { ideal: 360 } } });
      if (!active(call)) { for (const track of stream.getTracks()) track.stop(); return; }
      call.stream = stream;
      for (const track of stream.getTracks()) track.addEventListener('ended', () => {
        if (active(call)) setMediaButtons(stream);
      });
      call.local = tile('Tu', true);
      call.local.video.srcObject = stream;
      setMediaButtons(stream);
      status('Collegamento…');
      call.requested = true;
      const result = guestJoin
        ? await rpc('join', guestJoin, currentOwner)
        : await rpc(invite ? 'join' : 'start', { id: call.id, recipients, guest_token: guestToken }, currentOwner);
      if (!active(call)) { void rpc('leave', { id: call.id }, currentOwner).catch(() => {}); return; }
      if (!result?.ok) throw Error('VIDEO_ROOM_NOT_FOUND');
      if (guestJoin) {
        history.replaceState(null, '', location.pathname);
        guestPage.querySelector('form').hidden = true;
        guestPage.querySelector('[data-guest-status]').textContent = 'Hai risposto all’invito.';
      }
      const relayServers = await requestRelay(call, !!guestJoin);
      if (!active(call)) return;
      call.iceServers = [stun, ...(Array.isArray(relayServers) ? relayServers : [])];
      if (guestToken) {
        const url = new URL('video-invito.html', location.href);
        url.hash = guestToken;
        get('link').value = url.href;
        get('share-status').textContent = 'Valido per 10 minuti e utilizzabile una sola volta.';
        get('share').hidden = false;
      }
      call.ready = true;
      updateScreenButton(call);
      updateRecording(call);
      void poll();
    } catch (error) {
      if (active(call)) finish(call, callError(error));
    }
  }

  async function requestRelay(call, guest) {
    try {
      const { data, error } = await appSupabase.functions.invoke('mycroclean-video-turn', {
        body: guest ? { guest: true, session: guestSession } : { id: call.id }
      });
      if (!error && Array.isArray(data?.iceServers) && data.iceServers.some(server => server.username && server.credential)) return data.iceServers;
    } catch { /* Existing direct/legacy relay remains available if Cloudflare is temporarily unavailable. */ }
    if (!active(call)) return [];
    return rpc('ice', guest ? {} : { id: call.id }, call.owner).catch(() => []);
  }

  function playRemote(call, video) {
    void video.play().catch(() => { if (active(call) && video.isConnected) get('play').hidden = false; });
  }

  function makePeer(call, person) {
    const pc = new RTCPeerConnection({ iceServers: call.iceServers });
    const remote = tile(person.guest ? `${person.name} (ospite)` : person.name);
    const peer = { ...remote, pc, stream: new MediaStream(), id: person.id, offers: call.self < person.id, createdAt: Date.now() };
    call.peers.set(person.id, peer);
    for (const track of call.stream.getAudioTracks()) pc.addTrack(track, call.stream);
    const video = call.screen?.getVideoTracks()[0] || call.stream.getVideoTracks()[0];
    if (video) peer.videoSender = pc.addTrack(video, call.stream);
    pc.ontrack = event => {
      if (!active(call) || call.peers.get(person.id) !== peer) return;
      if (!peer.stream.getTracks().some(track => track.id === event.track.id)) peer.stream.addTrack(event.track);
      if (event.track.kind==='audio')window.MeetingMinutes?.sync(call);
      if (peer.video.srcObject !== peer.stream) peer.video.srcObject = peer.stream;
      playRemote(call, peer.video);
    };
    pc.onconnectionstatechange = () => { if (active(call)) updateMeeting(call); };
    return peer;
  }

  function waitForIce(pc) {
    if (pc.iceGatheringState === 'complete' || pc.signalingState === 'closed') return Promise.resolve();
    return new Promise(resolve => {
      function complete() {
        clearTimeout(timeout);
        pc.removeEventListener('icegatheringstatechange', onChange);
        resolve();
      }
      function onChange() { if (pc.iceGatheringState === 'complete') complete(); }
      const timeout = setTimeout(complete, 12000);
      pc.addEventListener('icegatheringstatechange', onChange);
    });
  }

  async function connectPeer(call, peer, signal) {
    if (peer.processing || peer.done) return;
    peer.processing = true;
    const { pc } = peer;
    try {
      if (!peer.offers && !signal && !pc.localDescription) return;
      if (signal && !pc.remoteDescription) await pc.setRemoteDescription({ type: signal.type, sdp: signal.sdp });
      if (!pc.localDescription) {
        await pc.setLocalDescription(peer.offers ? await pc.createOffer() : await pc.createAnswer());
        await waitForIce(pc);
      }
      if (!active(call) || call.peers.get(peer.id) !== peer) return;
      if (!peer.sent) {
        const { type, sdp } = pc.localDescription;
        const result = await rpc('signal', { id: call.id, peer: peer.id, kind: type, sdp }, call.owner);
        peer.sent = result?.ok;
      }
      peer.done = peer.sent && !!pc.remoteDescription;
    } catch (error) {
      if (active(call) && call.peers.get(peer.id) === peer && !pc.localDescription) {
        peer.done = true;
        peer.failed = true;
        updateMeeting(call);
      }
    } finally { peer.processing = false; }
  }

  function dropPeer(peer) {
    peer.pc.onconnectionstatechange = null;
    peer.pc.ontrack = null;
    peer.pc.close();
    peer.video.srcObject = null;
    peer.element.remove();
  }

  function failedConnection(peer) {
    const state = peer.pc.connectionState;
    return peer.failed || state === 'failed' || ((state === 'new' || state === 'connecting') && Date.now() - peer.createdAt > connectTimeout);
  }

  function updateMeeting(call) {
    const items = call.people.map(person => {
      const peer = call.peers.get(person.id);
      const state = peer?.pc.connectionState;
      const item = document.createElement('li');
      const attendance = person.guest && person.state === 'invited' ? 'Link disponibile'
        : person.guest && person.state === 'missed' ? 'Link scaduto' : labels[person.state];
      const connection = state === 'connected' ? 'In chiamata'
        : peer && failedConnection(peer) ? 'Collegamento non riuscito'
        : state === 'disconnected' ? 'Connessione interrotta' : attendance;
      item.textContent = `${person.name}${person.guest && person.name !== 'Ospite' ? ' (ospite)' : ''} · ${connection}`;
      return item;
    });
    const peers = [...call.peers.values()];
    const joined = peers.filter(peer => peer.pc.connectionState === 'connected').length;
    const waiting = call.people.some(person => person.state === 'invited');
    const message = joined > 0 ? `In chiamata con ${joined} ${joined === 1 ? 'partecipante' : 'partecipanti'}`
      : peers.some(peer => !failedConnection(peer) && peer.pc.connectionState !== 'closed') ? 'Collegamento con i partecipanti…'
      : peers.length ? 'Connessione non riuscita. Riprova o cambia rete.'
      : waiting || !call.host ? 'In attesa dei partecipanti…' : 'Nessun collega è in chiamata.';
    const roster = get('roster');
    const displayed = Array.from(roster.children, item => item.textContent);
    if (items.length !== displayed.length || items.some((item, index) => item.textContent !== displayed[index])) {
      roster.replaceChildren(...items);
    }
    if (get('status').textContent !== message) status(message);
  }

  function finish(call, message = '') {
    if (room !== call) return;
    call.ending=true;
    window.MeetingMinutes?.stop(call);
    room = null;
    for (const peer of call.peers.values()) dropPeer(peer);
    for (const track of call.stream?.getTracks() || []) track.stop();
    for (const track of call.screen?.getTracks() || []) track.stop();
    if (call.requested) void rpc('leave', { id: call.id }, call.owner).catch(() => {});
    get('grid').replaceChildren();
    get('link').value = '';
    get('recording').hidden=true;
    if (guestPage?.querySelector('form').hidden) guestPage.querySelector('[data-guest-status]').textContent = 'Videochiamata terminata.';
    if (message) {
      get('meeting').hidden = true;
      status(message);
      get('close').focus();
    }
  }

  async function poll() {
    const currentOwner = identity();
    if (currentOwner !== owner) {
      if (room) finish(room);
      picker = null;
      silencedInvitation = null;
      hideInvitation();
      dialog?.close();
      owner = currentOwner;
    }
    if (!currentOwner || pendingPoll || (!room && (guestPage || (document.hidden && !window.ChatSound?.ready?.())))) return;
    const request = pendingPoll = {};
    const call = room;
    try {
      if (!call) {
        const invites = await rpc('invites', {}, currentOwner);
        if (currentOwner === identity() && !room) renderInvitation(invites || []);
      } else if (call.ready) {
        const result = await rpc('poll', { id: call.id }, currentOwner);
        if (!active(call)) return;
        if (result.ended) return finish(call, 'Videochiamata terminata.');
        call.self = result.self;
        call.people = result.people;
        call.remoteRecording=result.recording===true;
        updateRecording(call);
        if (call.people.some(person => person.guest && person.state !== 'invited')) {
          get('share').hidden = true;
          get('link').value = '';
        }
        for (const [key, peer] of call.peers) {
          if (!call.people.some(person => person.id === key && person.state === 'joined')) {
            dropPeer(peer);
            call.peers.delete(key);
          }
        }
        for (const person of call.people.filter(item => item.state === 'joined')) {
          const peer = call.peers.get(person.id) || makePeer(call, person);
          const incomingType = peer.offers ? 'answer' : 'offer';
          void connectPeer(call, peer, result.signals.find(signal => signal.peer === person.id && signal.type === incomingType));
        }
        window.MeetingMinutes?.sync(call);
        updateMeeting(call);
      }
    } catch (error) {
      if (call && active(call)) {
        if (/VIDEO_FORBIDDEN|VIDEO_ROOM_NOT_FOUND/.test(error.message)) finish(call, 'Videochiamata terminata.');
        else status('Connessione al gestionale interrotta. Riconnessione in corso…');
      }
    } finally { if (request === pendingPoll) pendingPoll = null; }
  }

  function mount(root) {
    const toolbar = root?.querySelector('.chat-main-toolbar');
    if (!toolbar) return;
    let button = toolbar.querySelector('[data-video-launch]');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'floor-button video-call-launch';
      button.dataset.videoLaunch = '';
      button.textContent = 'Videochiamata';
      toolbar.firstElementChild?.after(button);
    }
    button.onclick = () => void choosePeople();
    button.hidden = false;
    window.MeetingMinutes?.mount(toolbar);
  }

  async function guestLobby() {
    const label = guestPage.querySelector('[data-guest-status]');
    const form = guestPage.querySelector('form');
    const token = location.hash.slice(1);
    if (!guestSession || !/^[a-f0-9]{32}$/.test(token)) {
      label.textContent = 'Apri il link completo che hai ricevuto per entrare nella videochiamata.';
      return;
    }
    try {
      const result = await rpc('preview', { token });
      if (result.ended) {
        label.textContent = 'Questo invito è scaduto o è già stato usato. Chiedi un nuovo link a chi organizza la chiamata.';
        return;
      }
      label.textContent = `${result.host_name} ti ha invitato a una videochiamata.`;
      form.hidden = false;
      form.onsubmit = event => {
        event.preventDefault();
        const name = form.elements.guestName.value.trim();
        if (!name || room) return;
        void begin({ guestJoin: { token, name } });
      };
    } catch {
      label.textContent = 'Il servizio di videochiamata non risponde. Ricarica la pagina per riprovare.';
    }
  }

  document.addEventListener('visibilitychange', () => void poll());
  window.addEventListener('pagehide', () => { hideInvitation(); if (room) finish(room); dialog?.close(); });
  if (guestPage) {
    void guestLobby();
  } else {
    window.VideoChat = { mount };
    mount(document.getElementById('lotChatRoot'));
    const login = standaloneLogin;
    standaloneLogin = function (...args) {
      if (room) finish(room);
      hideInvitation();
      picker = null;
      dialog?.close();
      return login.apply(this, args);
    };
  }
  setInterval(() => void poll(), 3500);
  void poll();
})();
