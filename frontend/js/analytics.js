/* Nature Fit analytics — GA4 only. No names, emails, or phone numbers. */
(function () {
  if (window.__nfAnalyticsBoot) return;
  window.__nfAnalyticsBoot = true;

  var MEASUREMENT_ID = "G-EYL280LKPZ";
  var CONSENT_KEY = "nf-cookie-consent";
  var DEBUG_KEY = "nf-ga-debug";
  var LEAD_KEY = "nf-ga-lead-ids";
  var PRODUCTION_HOSTS = { "naturefit.site": true, "www.naturefit.site": true };
  var PLANS = { "weight-loss": true, "muscle-gain": true, balance: true, lifestyle: true };
  var DURATIONS = { 20: true, 24: true, 30: true, 90: true };

  var mode = "off";
  var consent = "unknown";
  var started = false;
  var queue = [];
  var lastSentLocation = "";
  var sentLeads = Object.create(null);
  var lastClick = { name: "", at: 0 };

  window.NatureFitAnalytics = window.NatureFitAnalytics || {
    leadConfirmed: function () {},
    mode: "off",
  };

  function storageGet(key) {
    try {
      return localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (error) {
      /* storage can be blocked; the visit still works */
    }
  }

  function storageRemove(key) {
    try {
      localStorage.removeItem(key);
    } catch (error) {
      /* ignore */
    }
  }

  function isSensitiveParam(key, value) {
    var name = String(key || "").toLowerCase();
    if (
      name === "nf_analytics" ||
      name === "email" ||
      name === "phone" ||
      name === "name" ||
      name === "fullname" ||
      name === "full_name" ||
      name === "token" ||
      name === "password" ||
      name === "address" ||
      name === "nationalnumber" ||
      name === "national_number"
    ) {
      return true;
    }
    if (/email|phone|name|token|password|address/.test(name)) return true;
    var text = String(value || "");
    if (text.indexOf("@") !== -1) return true;
    if (/^[+\d][\d\s()-]{7,}$/.test(text)) return true;
    return false;
  }

  function sanitizeUrl(href) {
    try {
      var url = new URL(href, location.href);
      var drop = [];
      url.searchParams.forEach(function (value, key) {
        if (isSensitiveParam(key, value)) drop.push(key);
      });
      drop.forEach(function (key) {
        url.searchParams.delete(key);
      });
      if (url.hash === "#") url.hash = "";
      return url.origin + url.pathname + url.search + url.hash;
    } catch (error) {
      return location.origin + location.pathname;
    }
  }

  function pagePath(sanitized) {
    try {
      var url = new URL(sanitized);
      return url.pathname + url.search + url.hash;
    } catch (error) {
      return location.pathname;
    }
  }

  function currentLocation() {
    return sanitizeUrl(location.href);
  }

  function safeReferrer() {
    if (!document.referrer) return undefined;
    var sanitized = sanitizeUrl(document.referrer);
    if (!sanitized || sanitized === currentLocation()) return undefined;
    return sanitized;
  }

  function readMode() {
    var flag = "";
    try {
      flag = new URLSearchParams(location.search).get("nf_analytics") || "";
    } catch (error) {
      flag = "";
    }
    if (PRODUCTION_HOSTS[location.hostname]) {
      stripSensitiveParams();
      return "production";
    }
    if (flag === "off") {
      storageRemove(DEBUG_KEY);
      stripSensitiveParams();
      return "off";
    }
    if (flag === "debug") {
      storageSet(DEBUG_KEY, "1");
      stripSensitiveParams();
      return "debug";
    }
    stripSensitiveParams();
    if (storageGet(DEBUG_KEY) === "1") return "debug";
    return "off";
  }

  function stripSensitiveParams() {
    try {
      var url = new URL(location.href);
      var drop = [];
      url.searchParams.forEach(function (value, key) {
        if (isSensitiveParam(key, value)) drop.push(key);
      });
      if (!drop.length && url.hash !== "#") return;
      drop.forEach(function (key) {
        url.searchParams.delete(key);
      });
      if (url.hash === "#") url.hash = "";
      history.replaceState(history.state, "", url.pathname + url.search + url.hash);
    } catch (error) {
      /* keep the current address */
    }
  }

  function grantedState() {
    return {
      ad_storage: "granted",
      ad_user_data: "granted",
      ad_personalization: "granted",
      analytics_storage: "granted",
      functionality_storage: "denied",
      personalization_storage: "denied",
      security_storage: "granted",
    };
  }

  function deniedState() {
    return {
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "denied",
      functionality_storage: "denied",
      personalization_storage: "denied",
      security_storage: "granted",
    };
  }

  function ensureGtag() {
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function gtag() {
      window.dataLayer.push(arguments);
    };
    return window.gtag;
  }

  function requestText(value) {
    if (typeof value === "string") return value;
    if (typeof URLSearchParams !== "undefined" && value instanceof URLSearchParams) return value.toString();
    return "";
  }

  function collectEventName(blob) {
    var match = String(blob || "").match(/(?:^|[?&])en(?:=|%3D)([^&]+)/i);
    if (!match) return "";
    try {
      return decodeURIComponent(match[1]);
    } catch (error) {
      return match[1];
    }
  }

  function blockCollect(url, data) {
    var blob = requestText(url) + "&" + requestText(data);
    if (mode === "debug" && /\/ads\/ga-audiences|doubleclick\.net/i.test(blob)) return true;
    var isCollect = blob.indexOf("/g/collect") !== -1 || blob.indexOf("google-analytics.com") !== -1 || blob.indexOf("analytics.google.com") !== -1;
    if (!isCollect) return false;
    var eventName = collectEventName(blob);
    if (mode === "debug" && eventName === "page_view" && blob.indexOf("tt=internal") === -1 && blob.indexOf("tt%3Dinternal") === -1) {
      return true;
    }
    if (eventName === "click" && /wa\.me|whatsapp|tel:|tel%3A|@|%40/i.test(blob)) return true;
    return false;
  }

  function installCollectGuard() {
    if (window.__nfCollectGuard) return;
    window.__nfCollectGuard = true;
    if (navigator.sendBeacon) {
      var beacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = function (url, data) {
        if (mode === "debug") {
          window.__nfSent = window.__nfSent || [];
          window.__nfSent.push(requestText(url) + "\n" + requestText(data));
        }
        if (blockCollect(url, data)) return true;
        return beacon(url, data);
      };
    }
    if (window.fetch) {
      var originalFetch = window.fetch.bind(window);
      window.fetch = function (input, init) {
        var url = typeof input === "string" ? input : input && input.url;
        if (mode === "debug") {
          window.__nfSent = window.__nfSent || [];
          window.__nfSent.push(requestText(url) + "\n" + requestText(init && init.body));
        }
        if (blockCollect(url, init && init.body)) return Promise.resolve(new Response(null, { status: 204 }));
        return originalFetch(input, init);
      };
    }
    var open = XMLHttpRequest.prototype.open;
    var send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      this.__nfUrl = url;
      return open.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function (body) {
      if (blockCollect(this.__nfUrl, body)) return;
      return send.apply(this, arguments);
    };
    var imageSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
    if (imageSrc && imageSrc.set && !HTMLImageElement.prototype.__nfSrcGuard) {
      HTMLImageElement.prototype.__nfSrcGuard = true;
      Object.defineProperty(HTMLImageElement.prototype, "src", {
        configurable: true,
        get: function () {
          return imageSrc.get.call(this);
        },
        set: function (value) {
          if (mode === "debug" && /\/ads\/ga-audiences|doubleclick\.net/i.test(String(value || ""))) return;
          return imageSrc.set.call(this, value);
        },
      });
    }
  }

  function startGoogleTag() {
    if (started) return;
    if (document.getElementById("nf-ga4")) {
      started = true;
      return;
    }
    stripSensitiveParams();
    installCollectGuard();
    started = true;
    var gtag = ensureGtag();
    gtag("consent", "default", grantedState());
    gtag("set", "ads_data_redaction", true);
    var script = document.createElement("script");
    script.id = "nf-ga4";
    script.async = true;
    script.src = "https://www.googletagmanager.com/gtag/js?id=" + MEASUREMENT_ID;
    document.head.appendChild(script);
    gtag("js", new Date());
    var config = {
      send_page_view: false,
      allow_google_signals: true,
      allow_ad_personalization_signals: true,
      cookie_flags: location.protocol === "https:" ? "SameSite=Lax;Secure" : "SameSite=Lax",
    };
    if (mode === "production") config.cookie_domain = "naturefit.site";
    if (mode === "debug") {
      gtag("set", { traffic_type: "internal" });
      config.debug_mode = true;
      config.traffic_type = "internal";
      config.allow_google_signals = false;
      config.allow_ad_personalization_signals = false;
    }
    gtag("config", MEASUREMENT_ID, config);
    if (mode === "debug") trackPageView();
    else lastSentLocation = currentLocation();
  }

  function emit(name, params) {
    if (mode === "off" || consent === "denied") return;
    var payload = { send_to: MEASUREMENT_ID };
    if (params) {
      Object.keys(params).forEach(function (key) {
        if (params[key] !== undefined) payload[key] = params[key];
      });
    }
    if (consent !== "granted" || !started) {
      queue.push({ name: name, params: payload });
      return;
    }
    if (name === "page_view") lastSentLocation = payload.page_location;
    if (mode === "debug") {
      payload.traffic_type = "internal";
      console.info("Nature Fit analytics:", name);
    }
    window.gtag("event", name, payload);
  }

  function flushQueue() {
    var pending = queue.splice(0, queue.length);
    pending.forEach(function (item) {
      if (item.name === "page_view") {
        if (item.params.page_location === lastSentLocation) return;
        lastSentLocation = item.params.page_location;
      }
      if (mode === "debug") {
        item.params.traffic_type = "internal";
        console.info("Nature Fit analytics:", item.name);
      }
      window.gtag("event", item.name, item.params);
    });
  }

  function trackPageView() {
    var loc = currentLocation();
    if (loc === lastSentLocation) return;
    var alreadyQueued = queue.some(function (item) {
      return item.name === "page_view" && item.params.page_location === loc;
    });
    if (alreadyQueued) return;
    var referrer = safeReferrer();
    emit("page_view", {
      page_title: document.title,
      page_location: loc,
      page_path: pagePath(loc),
      page_referrer: referrer,
    });
  }

  function linkLocation(node) {
    var section = node.closest("section, header, footer");
    var id = section && section.id ? section.id : "";
    if (id && /^[a-z0-9-]{1,40}$/i.test(id)) return id;
    if (section && section.tagName === "HEADER") return "header";
    if (section && section.tagName === "FOOTER") return "footer";
    var page = document.body && document.body.dataset.page;
    if (page && /^[a-z0-9-]{1,40}$/i.test(page)) return page;
    return "page";
  }

  function findWhatsApp(target) {
    var link = target.closest("a");
    if (!link) return null;
    var href = link.getAttribute("href") || "";
    if (!href || href.charAt(0) === "#") return null;
    try {
      var url = new URL(href, location.href);
      var host = url.hostname.toLowerCase();
      if (url.protocol !== "https:") return null;
      if (host === "wa.me" || host === "api.whatsapp.com" || host === "web.whatsapp.com") return link;
    } catch (error) {
      return null;
    }
    return null;
  }

  function findPhone(target) {
    if (document.body && document.body.dataset.page === "admin") return null;
    return target.closest('a[href^="tel:"]');
  }

  function trackClick(name, params) {
    var now = Date.now();
    if (lastClick.name === name && now - lastClick.at < 1500) return;
    lastClick.name = name;
    lastClick.at = now;
    emit(name, params);
  }

  function installClicks() {
    document.addEventListener(
      "click",
      function (event) {
        var target = event.target;
        if (!target || !target.closest) return;
        var whatsapp = findWhatsApp(target);
        if (whatsapp) {
          trackClick("whatsapp_click", { link_location: linkLocation(whatsapp) });
          return;
        }
        var phone = findPhone(target);
        if (phone) trackClick("phone_click", { link_location: linkLocation(phone) });
      },
      true
    );
  }

  function installNavigation() {
    window.addEventListener("hashchange", trackPageView);
    window.addEventListener("popstate", trackPageView);
  }

  function storedLeadIds() {
    try {
      var list = JSON.parse(localStorage.getItem(LEAD_KEY) || "[]");
      return Array.isArray(list) ? list : [];
    } catch (error) {
      return [];
    }
  }

  function leadAlreadySent(id) {
    if (sentLeads[id]) return true;
    return storedLeadIds().indexOf(id) !== -1;
  }

  function rememberLead(id) {
    sentLeads[id] = true;
    var list = storedLeadIds();
    if (list.indexOf(id) === -1) list.push(id);
    try {
      localStorage.setItem(LEAD_KEY, JSON.stringify(list.slice(-30)));
    } catch (error) {
      /* the in-memory set still blocks a second hit this page */
    }
  }

  function leadConfirmed(inquiryId, meta) {
    var id = String(inquiryId == null ? "" : inquiryId);
    if (!/^[0-9]{1,12}$/.test(id)) return;
    if (leadAlreadySent(id)) return;
    rememberLead(id);
    if (mode === "off" || consent === "denied") return;
    var params = {
      transaction_id: id,
      method: "meal_plan_inquiry",
    };
    var plan = meta && typeof meta.plan === "string" ? meta.plan : "";
    if (PLANS[plan]) params.plan_id = plan;
    var duration = Number(meta && meta.duration);
    if (DURATIONS[duration]) params.duration_days = duration;
    emit("generate_lead", params);
  }

  function clearGaCookies() {
    var host = location.hostname;
    document.cookie.split(";").forEach(function (part) {
      var name = part.split("=")[0].trim();
      if (!name || (name !== "_ga" && name.indexOf("_ga_") !== 0 && name !== "_gid" && name.indexOf("_gcl_") !== 0)) {
        return;
      }
      var expiry = "; Max-Age=0; path=/";
      document.cookie = name + "=; expires=Thu, 01 Jan 1970 00:00:00 GMT" + expiry;
      document.cookie = name + "=; expires=Thu, 01 Jan 1970 00:00:00 GMT" + expiry + "; domain=" + host;
      if (mode === "production") {
        document.cookie = name + "=; expires=Thu, 01 Jan 1970 00:00:00 GMT" + expiry + "; domain=.naturefit.site";
      }
    });
  }

  function grant() {
    var wasDenied = consent === "denied";
    consent = "granted";
    storageSet(CONSENT_KEY, "granted");
    closeDialog();
    showManageButton();
    if (!started) startGoogleTag();
    else window.gtag("consent", "update", grantedState());
    flushQueue();
    if (wasDenied) trackPageView();
  }

  function deny() {
    consent = "denied";
    storageSet(CONSENT_KEY, "denied");
    queue = [];
    closeDialog();
    showManageButton();
    if (started && window.gtag) {
      window.gtag("consent", "update", deniedState());
      clearGaCookies();
    }
  }

  function injectStyles() {
    if (document.getElementById("nf-consent-styles")) return;
    var style = document.createElement("style");
    style.id = "nf-consent-styles";
    style.textContent =
      "#nf-consent{position:fixed;left:16px;bottom:16px;z-index:1100;width:min(22rem,calc(100% - 88px));" +
      "margin:0;padding:16px 16px 14px;border:1px solid var(--border,#E7E2D6);border-radius:16px;" +
      "background:var(--white,#fff);color:var(--charcoal,#1F2A24);box-shadow:var(--shadow-strong,0 12px 32px rgba(27,67,50,.18));" +
      "font-family:var(--font-body,sans-serif);}" +
      "#nf-consent h2{margin:0 0 6px;font-family:var(--font-body,sans-serif);font-size:.95rem;font-weight:800;color:var(--heading,#1B4332);}" +
      "#nf-consent p{margin:0;font-size:.82rem;line-height:1.45;color:var(--grey,#6B7570);}" +
      "#nf-consent .nf-consent-actions{display:flex;gap:8px;margin-top:12px;}" +
      "#nf-consent button{flex:1;border-radius:999px;padding:10px 12px;font:inherit;font-size:.82rem;font-weight:800;cursor:pointer;}" +
      "#nf-consent-reject{background:transparent;color:var(--heading,#1B4332);border:1.5px solid var(--border,#E7E2D6);}" +
      "#nf-consent-accept{background:var(--leaf,#2D6A4F);color:#fff;border:0;}" +
      "#nf-consent-manage{position:fixed;left:16px;bottom:16px;z-index:1100;border:1px solid var(--border,#E7E2D6);" +
      "background:var(--white,#fff);color:var(--heading,#1B4332);border-radius:999px;padding:8px 12px;" +
      "font:inherit;font-size:.75rem;font-weight:800;cursor:pointer;box-shadow:var(--shadow-soft,0 8px 20px rgba(27,67,50,.12));}";
    document.head.appendChild(style);
  }

  function dialog() {
    return document.getElementById("nf-consent");
  }

  function closeDialog() {
    var node = dialog();
    if (node) node.remove();
  }

  function showDialog() {
    injectStyles();
    closeDialog();
    var manage = document.getElementById("nf-consent-manage");
    if (manage) manage.hidden = true;
    var node = document.createElement("div");
    node.id = "nf-consent";
    node.setAttribute("role", "dialog");
    node.setAttribute("aria-modal", "true");
    node.setAttribute("aria-labelledby", "nf-consent-title");
    node.innerHTML =
      '<h2 id="nf-consent-title">Cookies on Nature Fit</h2>' +
      "<p>We use cookies to measure page visits and advertising. Your name, email, and phone number are never sent to Google.</p>" +
      '<div class="nf-consent-actions">' +
      '<button type="button" id="nf-consent-reject">Reject</button>' +
      '<button type="button" id="nf-consent-accept">Accept</button>' +
      "</div>";
    document.body.appendChild(node);
    document.getElementById("nf-consent-accept").addEventListener("click", grant);
    document.getElementById("nf-consent-reject").addEventListener("click", deny);
    document.getElementById("nf-consent-accept").focus();
  }

  function showManageButton() {
    injectStyles();
    var button = document.getElementById("nf-consent-manage");
    if (!button) {
      button = document.createElement("button");
      button.id = "nf-consent-manage";
      button.type = "button";
      button.textContent = "Cookies";
      button.addEventListener("click", showDialog);
      document.body.appendChild(button);
    }
    button.hidden = false;
  }

  function boot() {
    mode = readMode();
    window.NatureFitAnalytics = {
      leadConfirmed: leadConfirmed,
      mode: mode,
    };
    if (document.body && document.body.dataset.page === "admin") {
      window.NatureFitAnalytics = { leadConfirmed: function () {}, mode: "off" };
      return;
    }
    if (document.querySelector('meta[http-equiv="refresh" i]')) return;
    if (mode === "off") return;
    installClicks();
    installNavigation();
    var stored = storageGet(CONSENT_KEY);
    if (stored === "granted") {
      grant();
    } else if (stored === "denied") {
      consent = "denied";
      showManageButton();
    } else {
      showDialog();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
