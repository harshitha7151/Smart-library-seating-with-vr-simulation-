mergeInto(LibraryManager.library, {
  $SeatSpaceHttp: { next: 1, requests: {} },
  SSHttpStart__deps: ['$SeatSpaceHttp'],
  SSHttpStart: function(urlPtr, methodPtr, bodyPtr, timeout) {
    var url;
    try {
      url = new URL(UTF8ToString(urlPtr), window.location.href);
      if (url.origin !== window.location.origin || !/^https?:$/.test(url.protocol)) return 0;
    } catch (_) { return 0; }
    var method = UTF8ToString(methodPtr);
    var body = UTF8ToString(bodyPtr);
    var id = SeatSpaceHttp.next++;
    var controller = new AbortController();
    var entry = { status: -1, text: "", controller: controller };
    SeatSpaceHttp.requests[id] = entry;
    var timer = setTimeout(function() { controller.abort(); }, Math.max(1, timeout) * 1000);
    var options = { method: method, credentials: "same-origin", signal: controller.signal };
    if (body && method !== "GET" && method !== "HEAD") {
      options.body = body;
      options.headers = { "Content-Type": "application/json" };
    }
    fetch(url.href, options).then(function(response) {
      return response.text().then(function(text) {
        entry.text = text;
        entry.status = response.status;
      });
    }).catch(function() { entry.status = 0; }).finally(function() { clearTimeout(timer); });
    return id;
  },
  SSHttpStatus__deps: ['$SeatSpaceHttp'],
  SSHttpStatus: function(id) {
    return SeatSpaceHttp.requests[id] ? SeatSpaceHttp.requests[id].status : 0;
  },
  SSHttpRead__deps: ['$SeatSpaceHttp'],
  SSHttpRead: function(id) {
    var text = SeatSpaceHttp.requests[id] ? SeatSpaceHttp.requests[id].text : "";
    var size = lengthBytesUTF8(text) + 1;
    var ptr = _malloc(size);
    stringToUTF8(text, ptr, size);
    return ptr;
  },
  SSHttpFree__deps: ['$SeatSpaceHttp'],
  SSHttpFree: function(id) {
    var entry = SeatSpaceHttp.requests[id];
    if (entry) { entry.controller.abort(); delete SeatSpaceHttp.requests[id]; }
  }
});
