/* Recovery for a saved page the service worker showed because the network was unavailable.
   The page is clearly marked as a saved copy. When the server answers again, this reloads the page —
   but only if doing so would not throw away a form the person is filling in. Otherwise it offers a
   reload button so the typed data is kept until they choose it. */
(function () {
  "use strict";
  var body = document.body;
  if (!body || body.getAttribute("data-lpms-recovery") === "1") return;
  body.setAttribute("data-lpms-recovery", "1");

  var attempts = 0;
  var timer = null;

  function dirty(el) {
    if (!el || el.disabled) return false;
    var tag = el.tagName;
    var type = (el.type || "").toLowerCase();
    if (type === "file") return true;
    if (type === "checkbox" || type === "radio") return el.checked !== el.defaultChecked;
    if (type === "hidden" || type === "submit" || type === "button" || type === "reset" || type === "image") return false;
    if (tag === "SELECT") {
      var hasDefault = false;
      for (var i = 0; i < el.options.length; i++) {
        if (el.options[i].defaultSelected) hasDefault = true;
        if (el.options[i].selected && !el.options[i].defaultSelected) return true;
      }
      return !hasDefault && el.selectedIndex > 0;
    }
    if (tag === "TEXTAREA") return el.value !== el.defaultValue;
    if (typeof el.value === "string") return el.value !== el.defaultValue;
    return false;
  }

  function dirtyForm(form) {
    for (var i = 0; i < form.elements.length; i++) {
      if (dirty(form.elements[i])) return true;
    }
    return false;
  }

  function anyDirty() {
    var forms = document.forms;
    for (var i = 0; i < forms.length; i++) {
      if (dirtyForm(forms[i])) return true;
    }
    return false;
  }

  function offerReload() {
    var notice = document.querySelector("[data-offline-notice]");
    if (!notice || notice.getAttribute("data-reload-offer") === "1") return;
    notice.setAttribute("data-reload-offer", "1");
    var button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-sm btn-success ms-2";
    button.textContent = "Connection restored — reload for the latest data";
    button.addEventListener("click", function () {
      // A reload replaces the saved page. Never do it silently when the person has typed something.
      if (anyDirty() && !window.confirm("Reloading will replace the saved page. Unsaved changes may be lost. Reload anyway?")) return;
      window.location.reload();
    });
    notice.appendChild(button);
  }

  // The copy may have been saved while the browser was offline. Once the browser is online again but the
  // server still has not answered, say that instead of blaming the connection.
  function updateLead() {
    var notice = document.querySelector("[data-offline-notice]");
    if (!notice) return;
    var strong = notice.querySelector("strong");
    if (!strong) return;
    var text = navigator.onLine ? "NyumbaPMS is not responding." : "No connection.";
    if (strong.textContent !== text) strong.textContent = text;
  }

  function schedule() {
    if (document.querySelector("[data-offline-notice]") === null) return;
    attempts += 1;
    var delay = attempts < 4 ? attempts * 2000 : 15000;
    timer = window.setTimeout(check, delay);
  }

  function check() {
    updateLead();
    if (document.hidden) { schedule(); return; }
    var controller = window.AbortController ? new AbortController() : null;
    var timeout = window.setTimeout(function () { if (controller) controller.abort(); }, 5000);
    fetch(window.location.href, {
      method: "HEAD",
      cache: "no-store",
      credentials: "same-origin",
      signal: controller ? controller.signal : undefined,
    }).then(function (response) {
      window.clearTimeout(timeout);
      if (!response.ok) { schedule(); return; }
      if (anyDirty()) { offerReload(); return; }
      window.location.reload();
    }).catch(function () {
      window.clearTimeout(timeout);
      schedule();
    });
  }

  window.addEventListener("online", check);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) check(); });
  check();
})();