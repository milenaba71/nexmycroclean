/* Loaded before app modules; keep this bootstrap compatible with older WebViews. */
(function () {
  var boot = window.MycroBoot = {started: false, compatible: true};
  try { new Function('var x={}; return x?.value ?? null;'); }
  catch (error) { boot.compatible = false; }
  function recover() {
    var app = document.getElementById('app');
    if (!app || (app.children.length && !document.getElementById('startupLoading'))) return;
    app.innerHTML = '<section class="panel" style="max-width:560px;margin:25px auto;padding:24px">' +
      '<h1>' + (boot.compatible ? 'Caricamento non completato' : 'Aggiorna il browser del palmare') + '</h1>' +
      '<p role="alert">' + (boot.compatible ? 'Una parte del gestionale non si è caricata. Verifica la connessione e premi Riprova.' :
      'Questa versione di Android System WebView non supporta il gestionale. Aggiorna Android System WebView e Chrome dal Play Store, poi riapri Mycroclean RFID.') + '</p>' +
      '<button class="btn" style="margin-top:20px" onclick="MycroBoot.reload()">Riprova</button>' +
      '<p style="margin-top:16px">I dati e le credenziali non vengono cancellati.</p></section>';
  }
  boot.reload = function () {
    var url = new URL(location.href);
    url.searchParams.set('avvio', String(Date.now()));
    location.replace(url.href);
  };
  boot.ready = function () { boot.started = true; clearTimeout(boot.timer); };
  boot.timer = setTimeout(recover, 25000);
  if (!boot.compatible) document.addEventListener('DOMContentLoaded', recover);

  // APIs used by the app that are absent from several supported Zebra WebViews.
  if (!Array.prototype.at) Object.defineProperty(Array.prototype, 'at', {configurable:true,writable:true,value:function (index) {
    var n=Number(index)||0;n=n<0?Math.ceil(n):Math.floor(n);if(n<0)n+=this.length;return this[n];
  }});
  if (!Object.hasOwn) Object.defineProperty(Object, 'hasOwn', {configurable:true,writable:true,value:function (object,key) {
    return Object.prototype.hasOwnProperty.call(object,key);
  }});
  if (window.crypto && !window.crypto.randomUUID && window.crypto.getRandomValues) {
    window.crypto.randomUUID = function () {
      var bytes=new Uint8Array(16);window.crypto.getRandomValues(bytes);bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
      var out='';for(var i=0;i<16;i++){if(i===4||i===6||i===8||i===10)out+='-';out+=('0'+bytes[i].toString(16)).slice(-2);}return out;
    };
  }
  if (window.Element && !Element.prototype.replaceChildren) Element.prototype.replaceChildren = function () {
    while(this.firstChild)this.removeChild(this.firstChild);
    for(var i=0;i<arguments.length;i++)this.appendChild(arguments[i] instanceof Node?arguments[i]:document.createTextNode(String(arguments[i])));
  };
})();
