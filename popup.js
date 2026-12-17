'use strict';
/* Opens SP Mobile as a pop-up inside the platform. The platform loads this file and calls:
     SPMobile.open({ url: 'sp-mobile/', onPart: partNo => … })
   The pop-up uses the platform's own sign-in, rights and data (window.LocalAPI). Closing keeps the photos. */
window.SPMobile = (() => {
  let dlg = null, frame = null, onPart = null;
  function build(url) {
    dlg = document.createElement('dialog'); dlg.setAttribute('aria-label', 'Scan a part');
    dlg.style.cssText = 'padding:0;border:0;overflow:hidden;width:min(460px,100vw);height:' + (innerWidth > 500 ? 'min(780px,100dvh)' : '100dvh') + ';max-width:none;max-height:none;border-radius:' + (innerWidth > 500 ? '18px' : '0') + ';box-shadow:0 20px 60px rgba(0,0,0,.4)';
    frame = document.createElement('iframe'); frame.title = 'Scan a part'; frame.allow = 'camera; clipboard-write'; frame.src = url + '#/scan';
    frame.style.cssText = 'display:block;border:0;width:100%;height:100%';
    dlg.append(frame); document.body.append(dlg);
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });   // click outside
  }
  return {
    open(o) { onPart = o.onPart; if (!dlg) build(o.url); else frame.contentWindow.boot?.(); if (!dlg.open) dlg.showModal(); },
    close() { dlg?.close(); },
    part(partNo) { dlg?.close(); onPart?.(partNo); },
  };
})();
