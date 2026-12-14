(function () {
  /** Will contain the GEDCOM contents when it's fetched from webtrees. */
  var gedcom = null;
  /** Set to true when the iframe has signaled it is ready to receive data. */
  var ready = false;
  var frame = null;
  var topolaOrigin = null;

  /**
   * Send GEDCOM file to iframe if the iframe is ready to receive data and
   * the GEDCOM to send is ready.
   */
  function maybeSendData() {
    if (!ready || !gedcom || !frame || !frame.contentWindow) {
      return;
    }
    frame.contentWindow.postMessage({message: 'gedcom', gedcom: gedcom}, topolaOrigin);
  }

  function sendParentReady() {
    if (!frame || !frame.contentWindow || !topolaOrigin) {
      return;
    }
    try {
      frame.contentWindow.postMessage({message: 'parent_ready'}, topolaOrigin);
    } catch (e) {
      // Ignore if iframe is still initializing.
    }
  }

  function onMessage(message) {
    if (!frame || message.origin !== topolaOrigin || message.source !== frame.contentWindow) {
      return;
    }
    if (message.data && message.data.message === 'ready') {
      ready = true;
      maybeSendData();
    }
  }

  function handleData(data) {
    gedcom = data;
    maybeSendData();
  }

  function init() {
    frame = document.getElementById('topolaFrame');
    if (!frame || !frame.src) {
      return;
    }
    topolaOrigin = new URL(frame.src, window.location.href).origin;

    // Listen to messages from the iframe.
    window.addEventListener('message', onMessage);
    frame.addEventListener('load', sendParentReady);
    // Signal the iframe that we are ready to receive messages.
    sendParentReady();

    // Fetch GEDCOM data.
    jQuery.get(GEDCOM_URL, handleData);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
