// ================================================================
// FIREBASE SYNC LAYER (FIXED)
// ================================================================
var SYNC_ENABLED = false;
var CURRENT_USER = null;

// ================================================================
// SALES LINK (PIN login) — เปิดผ่าน index.html?sales=<salesMemberId> แทน Google login
// ตอนนี้ยัง route ข้อมูลไป salesMembers/{id}/... แบบ "ส่วนตัวทั้งหมด" เหมือนกันทุกประเภทไปก่อน
// (ยังไม่แยกใช้ร่วมกัน/อ่านอย่างเดียวตาม cfg.salesLinkPermissions.dataMode — เป็นงานขั้นต่อไป)
var SALES_MODE = false;
var SALES_ID = null;
var SALES_PROFILE = null;

(function() {
  var p = new URLSearchParams(location.search);
  var salesId = p.get('sales');
  if (!salesId) return;
  SALES_ID = salesId;
  document.addEventListener('DOMContentLoaded', function() { showSalesPinScreen(); });
})();

function showSalesPinScreen() {
  var loginScreen = document.getElementById('loginScreen');
  var pinScreen = document.getElementById('salesPinScreen');
  if (!loginScreen || !pinScreen) return;
  loginScreen.querySelector('.login-google-box').style.display = 'none';
  pinScreen.style.display = 'block';
  loginScreen.style.display = 'flex';

  db.collection('salesMembers').doc(SALES_ID).get().then(function(doc) {
    if (!doc.exists) { document.getElementById('salesPinMsg').textContent = '❌ ไม่พบบัญชีนี้ — ขอลิงก์ใหม่จาก Admin'; return; }
    var profile = doc.data();
    if (profile.active === false) { document.getElementById('salesPinMsg').textContent = '⛔ บัญชีนี้ถูกปิดใช้งาน'; return; }
    SALES_PROFILE = profile;
    document.getElementById('salesPinTitle').textContent = '👤 ' + (profile.name || 'Sales');
    document.getElementById('salesPinMsg').textContent = 'กรุณาใส่ PIN เพื่อเข้าใช้งาน';
    var input = document.getElementById('salesPinInput');
    if (input) input.focus();
  }).catch(function(e) {
    document.getElementById('salesPinMsg').textContent = '⚠️ โหลดข้อมูลไม่ได้ — ตรวจสอบการเชื่อมต่อแล้วรีเฟรช';
    console.error('showSalesPinScreen:', e);
  });
}

function doSalesLinkLogin() {
  var input = document.getElementById('salesPinInput');
  var pin = input ? input.value.trim() : '';
  var msg = document.getElementById('salesPinMsg');
  if (!SALES_PROFILE) { msg.textContent = 'กำลังโหลด...'; return; }
  if (!pin) { msg.textContent = 'กรุณาใส่ PIN'; return; }
  if (pin !== String(SALES_PROFILE.pin)) { msg.textContent = '❌ PIN ไม่ถูกต้อง'; return; }

  // ไม่ใช้ Firebase Auth เลย (เหมือน sales-view.html ที่ทำงานแบบนี้อยู่แล้ว) — ลองใช้ signInAnonymously()
  // ไปก่อนหน้านี้แล้วเจอ auth/admin-restricted-operation เพราะ Anonymous Auth ยังไม่ได้เปิดใน Firebase
  // Console ของโปรเจกต์นี้ — เลี่ยงปัญหาด้วยการพึ่ง Firestore rules ที่เปิดกว้างอยู่แล้วแทน (ดู
  // security-deferred memory) ไม่ต้อง sign-in จริงก็ยิง Firestore ได้ปกติ
  SALES_MODE = true;
  CURRENT_USER = { uid: 'sales_' + SALES_ID, displayName: SALES_PROFILE.name, email: null, isAnonymous: true };
  SYNC_ENABLED = true;

  var loginScreen = document.getElementById('loginScreen');
  if (loginScreen) loginScreen.style.display = 'none';
  var main = document.getElementById('main');
  if (main) main.style.display = 'flex';
  toast('✅ เข้าสู่ระบบในนาม: ' + SALES_PROFILE.name);
  initFirebaseListeners();
  if (typeof render === 'function') render();
  // sync Pipeline ของเซลคนนี้ขึ้น teamPipeline กลาง (collection เดิมที่แอปหลักใช้อยู่แล้วสำหรับเช็ค
  // "โครงการชนกัน" และ gm-view.html) ให้เมนู "Pipeline รวมทีม" กับ Manager view เห็นครบทุกคน
  setTimeout(function() {
    if (typeof syncMainPipelineToShared === 'function') syncMainPipelineToShared();
    if (typeof loadSharedTeamPipeline === 'function') loadSharedTeamPipeline();
  }, 2000);
  // ต้องเรียกหลัง render() เสมอ เพราะ sidebar ถูกวาดใหม่จาก render — ถ้าเรียกก่อนจะซ่อนแล้วโดนเขียนทับ
  if (typeof applySalesLinkMenuGating === 'function') applySalesLinkMenuGating();
  // ถ้าหน้าปัจจุบัน (default 'today') ดันไม่อยู่ในสิทธิ์ ให้พาไปเมนูแรกที่อนุญาต
  if (_salesLinkMenuBlocked(S.view)) {
    var cfg = getConfig();
    var allowed = (cfg.salesLinkPermissions && cfg.salesLinkPermissions.allowedMenus) || [];
    if (allowed.length) go(allowed[0]);
  }
}

// ================================================================
// GUEST VIEW (PIN) — เปิดผ่าน index.html?guest=1&uid=<ownerUid>&profile=<profileId> แทน Google login
// users/{uid}/... เขียน/อ่านได้เฉพาะ auth ตรง uid จริงเท่านั้น (พิสูจน์แล้วว่า "rules เปิดกว้าง" ไม่ใช้กับ
// path นี้) เลยอ่านไม่ได้ตรงๆ แบบไม่ login — ใช้วิธีเดียวกับ publishCatalogToClientView(): เจ้าของ publish
// สำเนา Stock/SO/Dealers/Pipeline ไปที่ guestViewData/{ownerUid}/{collection} (collection เปิดใหม่ อ่านได้
// ทุกคน เขียนได้แค่เจ้าของจริง — ดู Firestore rules ส่วน "8. GUEST VIEW") แล้วลิงก์นี้อ่านจากสำเนานั้นแทน
// ไม่ใช่ของจริงตรงๆ — ข้อมูลชุดเดียวกันสำหรับทุกโปรไฟล์ (publishAllGuestViewData ไม่ได้แยกตามโปรไฟล์)
// รองรับหลายโปรไฟล์ (Tier A: แต่ละคน/แต่ละลิงก์มี PIN+เมนูที่ดูได้ของตัวเอง, Tier B: แต่ละโปรไฟล์เลือกได้ว่า
// เมนูไหนแก้ไขได้ด้วยไม่ใช่ดูอย่างเดียว) เก็บที่ guestViewData/{uid}.profiles = [{id,name,pin,menus,editMenus}]
// GUEST_VIEW_EDIT_MENUS ว่างเปล่า = อ่านอย่างเดียวทุกเมนูเสมอ (ค่าเริ่มต้นปลอดภัยสุด) ดู ST._guestBlocked ใน
// storage.js เป็นด่านหลัก, SYNC_ENABLED=false ที่นี่เป็นด่านรอง กัน syncToFirebase ตรงๆ ที่ไม่ผ่าน ST (เช่น
// quotation) — เมนูที่ยัง "แก้ไขได้" ไม่รองรับจริงคือเมนูที่ไม่ผ่าน ST เลย (เช่น สินค้าทั้งหมด/products)
var GUEST_VIEW_READONLY = false;
var GUEST_VIEW_ALLOWED_MENUS = ['stock', 'salesOrders']; // ค่าเริ่มต้น ถูกแทนที่ด้วยค่าจริงจากโปรไฟล์ที่ล็อกอินตอน login
var GUEST_VIEW_EDIT_MENUS = []; // เมนูที่โปรไฟล์นี้ "แก้ไขได้" ไม่ใช่ดูอย่างเดียว — ว่าง = อ่านอย่างเดียวทุกเมนู
// ฟิลด์ย่อยที่โปรไฟล์นี้ถูกซ่อน (Tier ต่อจาก A/B — ซ่อนแค่บางจุดในเมนูที่ยังดูได้ปกติ เช่น ดู Stock ได้แต่ไม่เห็น
// ต้นทุน) ว่างเปล่า = เห็นทุกฟิลด์ปกติ ดู _gvHidden() ด้านล่าง — ใช้ตรวจก่อน render ทุกจุดที่เกี่ยวข้อง
// สำคัญ: นี่คือการซ่อนที่ "หน้าจอ UI" เท่านั้น ข้อมูลจริงยัง sync ลงเครื่อง Guest เต็มชุดเหมือนเดิม (คนที่เปิด
// DevTools ดู localStorage/Network ยังเห็นค่าจริงได้) ไม่ใช่การป้องกันข้อมูลระดับ data-layer — ตกลงกับ user แล้ว
var GUEST_VIEW_HIDE_FIELDS = [];
function _gvHidden(key) {
  return !!(typeof GUEST_VIEW_READONLY !== 'undefined' && GUEST_VIEW_READONLY &&
    typeof GUEST_VIEW_HIDE_FIELDS !== 'undefined' && GUEST_VIEW_HIDE_FIELDS.indexOf(key) !== -1);
}
// เฉพาะ collection ที่หน้า Stock/SO/Dealers/Pipeline ใช้จริง — ทั้งฝั่ง publish (ST._set override) และฝั่งอ่าน
// (listener ด้านล่าง) ใช้ list เดียวกัน ไม่ publish ทุก collection ของเจ้าของ (Visit ฯลฯ) ซึ่งรั่วเกินความจำเป็น
var GUEST_VIEW_COLLECTIONS = ['stockLevels', 'stockLog', 'stockFavs', 'stockReservations', 'stockLocations', 'salesOrders', 'dealers', 'pipeline', 'pipeLog'];
// collection ST → เมนูที่ใช้กำหนดสิทธิ์แก้ไข (Tier B) — เฉพาะ 4 เมนูนี้ที่เขียนผ่าน ST.add/update/delete จริง
// (products ไม่ผ่าน ST เลย ดู products.js — "แก้ไขได้" จึงยังไม่มีผลกับเมนูนั้น ต่อให้ติ๊กไว้)
var GUEST_VIEW_COLL_TO_MENU = {
  stockLevels: 'stock', stockLog: 'stock', stockFavs: 'stock', stockReservations: 'stock', stockLocations: 'stock',
  salesOrders: 'salesOrders',
  dealers: 'dealers',
  pipeline: 'pipeline', pipeLog: 'pipeline'
};

(function() {
  var p = new URLSearchParams(location.search);
  var ownerUid = p.get('uid');
  if (!p.has('guest') || !ownerUid) return;
  window._guestProfileId = p.get('profile') || '';
  document.addEventListener('DOMContentLoaded', function() { showGuestPinScreen(ownerUid); });
})();

function showGuestPinScreen(ownerUid) {
  var loginScreen = document.getElementById('loginScreen');
  var pinScreen = document.getElementById('guestPinScreen');
  if (!loginScreen || !pinScreen) return;
  loginScreen.querySelector('.login-google-box').style.display = 'none';
  pinScreen.style.display = 'block';
  loginScreen.style.display = 'flex';
  window._guestOwnerUid = ownerUid;

  db.collection('guestViewData').doc(ownerUid).get().then(function(doc) {
    var data = doc.exists ? doc.data() : {};
    // profiles ใหม่ (multi-profile) — ถ้ายังไม่เคยบันทึกแบบใหม่ (ลิงก์เก่าก่อนอัปเดต ไม่มี &profile= มาด้วย)
    // fallback ไปใช้ guestViewPin/guestViewMenus แบบเดิมเป็นโปรไฟล์เดียวชื่อ "ทีม" กันลิงก์เก่าใช้ไม่ได้ทันที
    var profiles = data.profiles && data.profiles.length ? data.profiles : (data.guestViewPin ? [{ id: 'legacy', name: 'ทีม', pin: data.guestViewPin, menus: data.guestViewMenus || ['stock', 'salesOrders'], editMenus: [] }] : []);
    var profile = window._guestProfileId ? profiles.filter(function(pr) { return pr.id === window._guestProfileId; })[0] : profiles[0];
    if (!profile || !profile.pin) {
      document.getElementById('guestPinMsg').textContent = '❌ ลิงก์นี้ยังไม่เปิดใช้งาน — ขอลิงก์ใหม่จาก Admin';
      return;
    }
    window._guestProfile = profile;
    window._guestViewPin = String(profile.pin);
    window._guestViewAllowedMenus = (profile.menus && profile.menus.length) ? profile.menus : ['stock', 'salesOrders'];
    window._guestViewEditMenus = profile.editMenus || [];
    window._guestViewHideFields = profile.hideFields || [];
    // ลอง auto-login จาก PIN ที่ซ่อนไว้ใน hash ก่อน (#pin=...) — ถ้าตรงเข้าได้เลยไม่ต้องพิมพ์เอง
    var hashMatch = location.hash.match(/pin=([^&]+)/);
    var hashPin = hashMatch ? decodeURIComponent(hashMatch[1]) : '';
    if (hashPin && hashPin === window._guestViewPin) { doGuestViewLogin(hashPin); return; }
    document.getElementById('guestPinMsg').textContent = 'กรุณาใส่ PIN' + (profile.name ? ' (' + profile.name + ')' : '');
    var input = document.getElementById('guestPinInput');
    if (input) input.focus();
  }).catch(function(e) {
    document.getElementById('guestPinMsg').textContent = '⚠️ โหลดข้อมูลไม่ได้ — ตรวจสอบการเชื่อมต่อแล้วรีเฟรช';
    console.error('showGuestPinScreen:', e);
  });
}

function doGuestViewLogin(presetPin) {
  var input = document.getElementById('guestPinInput');
  var pin = presetPin || (input ? input.value.trim() : '');
  var msg = document.getElementById('guestPinMsg');
  if (!window._guestViewPin) { if (msg) msg.textContent = 'กำลังโหลด...'; return; }
  if (!pin) { if (msg) msg.textContent = 'กรุณาใส่ PIN'; return; }
  if (pin !== window._guestViewPin) { if (msg) msg.textContent = '❌ PIN ไม่ถูกต้อง'; return; }

  GUEST_VIEW_READONLY = true;
  GUEST_VIEW_ALLOWED_MENUS = window._guestViewAllowedMenus || ['stock', 'salesOrders'];
  GUEST_VIEW_HIDE_FIELDS = window._guestViewHideFields || [];
  GUEST_VIEW_EDIT_MENUS = window._guestViewEditMenus || [];
  CURRENT_USER = { uid: window._guestOwnerUid, displayName: (window._guestProfile && window._guestProfile.name) ? window._guestProfile.name + ' (Guest)' : 'ทีม (Guest)', email: null, isAnonymous: true };
  SYNC_ENABLED = false; // ด่านรอง — กันการ push ขึ้นคลาวด์ทุกทาง แม้จากโค้ดที่ไม่ผ่าน ST (เช่น quotation)

  var loginScreen = document.getElementById('loginScreen');
  if (loginScreen) loginScreen.style.display = 'none';
  var main = document.getElementById('main');
  if (main) main.style.display = 'flex';
  var banner = document.getElementById('guestViewBanner');
  if (banner) {
    banner.style.display = 'flex';
    // วัดความสูงจริงของแถบแล้วเผื่อที่ให้ sidebar/topbar/เนื้อหาไม่โดนทับ (เดิม banner เป็น position:fixed
    // ลอยทับ sidebar/topbar อยู่ตรงๆ ไม่มีการเผื่อที่เลย) — รอ 1 frame ให้ display:flex มีผลก่อนค่อยวัด offsetHeight
    requestAnimationFrame(function() {
      document.documentElement.style.setProperty('--top-banner-h', banner.offsetHeight + 'px');
      document.body.classList.add('top-banner-active');
    });
  }
  var bannerText = document.getElementById('guestViewBannerText');
  if (bannerText) {
    var editNames = GUEST_VIEW_EDIT_MENUS.map(function(id) {
      var m = (typeof GV_EDITABLE_MENUS !== 'undefined' ? GV_EDITABLE_MENUS : []).filter(function(x) { return x.id === id; })[0];
      return m ? m.name : id;
    });
    bannerText.textContent = editNames.length
      ? '✏️ โหมดทีม — แก้ไขได้เฉพาะ: ' + editNames.join(', ') + ' (เมนูอื่นดูอย่างเดียว)'
      : '👁️ โหมดดูอย่างเดียว — แก้ไขไม่ได้';
  }
  toast(GUEST_VIEW_EDIT_MENUS.length ? '👁️ เข้าดู (แก้ไขได้บางเมนู)' : '👁️ เข้าดูแบบอ่านอย่างเดียว');

  initGuestViewListeners();
  _loadGuestViewProducts(window._guestOwnerUid);
  if (typeof render === 'function') render();
  if (typeof applyGuestViewMenuGating === 'function') applyGuestViewMenuGating();
  if (typeof go === 'function') go(GUEST_VIEW_ALLOWED_MENUS[0] || 'stock');
}

function initGuestViewListeners() {
  activeListeners.forEach(function(unsub) { if (typeof unsub === 'function') unsub(); });
  activeListeners = [];
  var ownerUid = window._guestOwnerUid;
  GUEST_VIEW_COLLECTIONS.forEach(function(key) {
    var lsKey = 'v7_' + key;
    var ref = db.collection('guestViewData').doc(ownerUid).collection(key);
    var unsub = ref.onSnapshot(function(snapshot) {
      try {
        var items = [];
        snapshot.forEach(function(doc) {
          if (doc.id === '_data') return;
          var data = normalizeFirestoreValue(doc.data());
          data.id = doc.id;
          items.push(data);
        });
        localStorage.setItem(lsKey, JSON.stringify(items));
        if (typeof ST !== 'undefined') ST.touch();
        if (typeof render === 'function') render();
      } catch (e) { console.warn('Guest listener error for', key, e); }
    }, function(error) { console.warn('Guest listener error:', key, error); });
    activeListeners.push(unsub);
  });
}

// สินค้า (v7_products) มี sync path พิเศษของตัวเองแยกจาก SYNC_KEY_MAP เสมอ (ดู products.js) — ฝั่ง publish
// อยู่ที่ _publishGuestViewProducts() ในไฟล์เดียวกัน เก็บเฉพาะฟิลด์ที่หน้า Stock ใช้จริง ไม่เอาราคาทุก level ไปด้วย
function _loadGuestViewProducts(ownerUid) {
  db.collection('guestViewData').doc(ownerUid).collection('products').doc('_data').get().then(function(doc) {
    var models = doc.exists ? (doc.data().value || []) : [];
    localStorage.setItem('v7_products', JSON.stringify({ models: models, bundles: [], demoUnits: [], lastUpdated: new Date().toISOString() }));
    if (typeof render === 'function') render();
  }).catch(function(e) { console.warn('load guest products error:', e); });
}

// เผยแพร่สำเนา Stock/SO/Dealers ทั้งชุดครั้งเดียว ให้ลิงก์ Guest View ใช้ได้ทันทีตั้งแต่ตั้ง PIN ครั้งแรก
// ไม่ต้องรอให้มีใครแก้ไขข้อมูลก่อนถึงจะ publish (เรียกจาก saveGuestViewProfile() ใน admin.js)
function publishAllGuestViewData() {
  if (typeof db === 'undefined' || !CURRENT_USER || !CURRENT_USER.uid || SALES_MODE || GUEST_VIEW_READONLY) return;
  var uid = CURRENT_USER.uid;
  GUEST_VIEW_COLLECTIONS.forEach(function(collName) {
    try {
      var ref = db.collection('guestViewData').doc(uid).collection(collName);
      _syncPushValue(ref, ST.getAll(collName));
    } catch (e) { console.warn('publishAllGuestViewData error:', collName, e); }
  });
  if (typeof _publishGuestViewProducts === 'function') {
    try {
      var raw = JSON.parse(localStorage.getItem('v7_products') || '{}');
      _publishGuestViewProducts(raw);
    } catch (e) { console.warn('publishAllGuestViewData products error:', e); }
  }
}

// ================================================================
// ATTACHMENTS (Firebase Storage) — ใช้ร่วมกันทุกเมนู (Note/Task/Visit/Pipeline/Dealer/Feedback)
// ================================================================
// บีบรูปฝั่ง browser ก่อน upload กันไฟล์ใหญ่เปลืองโควต้า
function _compressImageFile(file, maxDim, quality, cb) {
  var reader = new FileReader();
  reader.onload = function(e) {
    var img = new Image();
    img.onload = function() {
      var w = img.width, h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
        else { w = Math.round(w * maxDim / h); h = maxDim; }
      }
      var canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      canvas.toBlob(function(blob) { cb(blob); }, 'image/jpeg', quality);
    };
    img.onerror = function() { cb(null); };
    img.src = e.target.result;
  };
  reader.onerror = function() { cb(null); };
  reader.readAsDataURL(file);
}

var ATTACH_MAX_SIZE = 10 * 1024 * 1024; // 10MB

// folder เช่น 'notes', 'tasks', 'visits', 'pipeline', 'dealers', 'feedback', 'quotations', 'salesOrders'
// onDone(attachment|null) — attachment = {url, name, size, path, type}
// รูป: บีบอัดก่อนเสมอ (กันโควต้า) | ไฟล์อื่น (PDF/Word/Excel ฯลฯ): อัปโหลดตรง ไม่เกิน ATTACH_MAX_SIZE
function uploadAttachment(file, folder, onDone) {
  if (!file) return onDone(null);
  if (!SYNC_ENABLED || typeof firebase === 'undefined' || !firebase.storage) {
    toast('⚠️ ต้องเชื่อมต่อ Cloud (login) ก่อนจึงแนบไฟล์ได้');
    return onDone(null);
  }
  if (file.size > ATTACH_MAX_SIZE) {
    toast('❌ ไฟล์ใหญ่เกิน 10MB (' + (file.size / 1024 / 1024).toFixed(1) + 'MB)');
    return onDone(null);
  }
  var isImage = (file.type || '').indexOf('image/') === 0;
  if (isImage) {
    _compressImageFile(file, 1280, 0.75, function(blob) {
      if (!blob) { toast('❌ ไฟล์รูปไม่ถูกต้อง'); return onDone(null); }
      var path = 'attachments/' + folder + '/' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.jpg';
      var ref = firebase.storage().ref(path);
      ref.put(blob).then(function() { return ref.getDownloadURL(); }).then(function(url) {
        onDone({ url: url, name: file.name || 'image.jpg', size: blob.size, path: path, type: 'image/jpeg' });
      }).catch(function(e) {
        toast('❌ แนบไฟล์ไม่ได้: ' + e.message);
        onDone(null);
      });
    });
  } else {
    var ext = (String(file.name || '').match(/\.([a-z0-9]+)$/i) || [])[1] || 'dat';
    var path = 'attachments/' + folder + '/' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.' + ext.toLowerCase();
    var ref = firebase.storage().ref(path);
    ref.put(file).then(function() { return ref.getDownloadURL(); }).then(function(url) {
      onDone({ url: url, name: file.name || ('file.' + ext), size: file.size, path: path, type: file.type || '' });
    }).catch(function(e) {
      toast('❌ แนบไฟล์ไม่ได้: ' + e.message);
      onDone(null);
    });
  }
}

function deleteAttachment(path) {
  if (!path || !SYNC_ENABLED || typeof firebase === 'undefined' || !firebase.storage) return;
  firebase.storage().ref(path).delete().catch(function(e) { console.warn('deleteAttachment:', e); });
}

// Key mapping: localStorage key (without v7_) → Firebase collection
var SYNC_KEY_MAP = {
  'dealers': 'dealers',
  'pipeline': 'pipeline',
  'runrate': 'runrate',
  'pipelog': 'pipelog',
  'visits': 'visits',
  'followups': 'followups',
  'tasks': 'tasks',
  'tasklogs': 'tasklogs',
  'feedback': 'feedback',
  'emails': 'emails',
  'pins': 'pins',
  'linelog': 'linelog',
  'qn': 'qn',
  'rt': 'rt',
  'rc': 'rc',
  'mc': 'mc',
  'notes': 'notes',
  // เมนู "Note" (sidebar, rNotes ใน views-notes.js) จริงๆ เก็บข้อมูลใน key 'postit' (คนละอันกับ 'notes'
  // ด้านบนที่เป็นของเมนู Knowledge) — เดิมไม่ได้ลงทะเบียนตรงนี้ push ขึ้น Firestore ได้ปกติ (getCollectionRef
  // ไม่เช็ค SYNC_KEY_MAP) แต่ initFirebaseListeners()/pull ตอน login ใช้ ALL_SYNC_KEYS ที่มาจาก map นี้
  // เท่านั้น เลยไม่เคยดึงกลับมาที่เครื่อง/เซสชันอื่นเลย (ข้อมูลค้างอยู่ device เดิม)
  'postit': 'postit',
  'pipeActions': 'pipeActions',
  'visitPlans': 'visitPlans',
  'agendaTemplates': 'agendaTemplates',
  'demo': 'demo',
  'demoLoans': 'demoLoans',
  'quotes': 'quotes',
'quotations_v2': 'quotations_v2',
  'goals_v2': 'goals_v2',
  'kpiConfig': 'kpiConfig',
  'kpiEntries': 'kpiEntries',
  // ✅ เพิ่ม 2026-12-28 — views-kpi.js push ขึ้น Firestore อยู่แล้ว (syncToFirebase('kpiRunRateLogs', ...),
  // getCollectionRef ไม่เช็ค map นี้) แต่ initFirebaseListeners()/migrateLocalToFirebase() ใช้ ALL_SYNC_KEYS
  // ที่มาจาก map นี้เท่านั้น ไม่มี key นี้เลยไม่เคยถูกดึงกลับลงเครื่อง/เซสชันอื่น (ข้อมูล Run Rate log ค้าง
  // อยู่ device เดิมที่กดบันทึก) — รายการมี .id ของตัวเองทุกอัน (kpirr_...) จึงรวมกับของบนคลาวด์ตาม id ได้
  // โดยไม่ทับข้อมูลเดิม (เหมือนคอลเลกชัน array-with-id อื่นๆ ทั้งหมด)
  'kpiRunRateLogs': 'kpiRunRateLogs',
  'lineTmpl': 'lineTmpl',
  'emailTmpl': 'emailTmpl',
  'dailylog': 'dailylog',
  'favorites': 'favorites',
  'hiddenMenus': 'hiddenMenus',
  'appearance': 'appearance',
  'actions': 'actions',
  'backup': 'backup',
  // 'products' ไม่ลงทะเบียนตรงนี้โดยตั้งใจ — v7_products เป็น object {models,bundles,demoUnits}
  // ไม่ใช่ array ธรรมดา มี loadProductsFromFirebase() ใน products.js ดึงข้อมูลแบบถูกโครงสร้างอยู่แล้ว
  // ถ้าลงทะเบียนตรงนี้ listener ทั่วไปจะเขียน v7_products ทับด้วย array ดิบ ทำให้ราคาสินค้าหาย
  'bundles': 'bundles',    // ✅ เพิ่ม
  'demoUnits': 'demoUnits', // ✅ เพิ่ม
  // 'djiMovements' / 'djiProjects' ไม่ลงทะเบียนตรงนี้โดยตั้งใจ — เหตุผลเดียวกับ 'products' ด้านบนแต่คนละอาการ
  // ทั้งสองเป็นข้อมูลนำเข้าจากไฟล์ DJI ที่มีหลักพันแถว ถ้าเก็บเป็น doc ละแถวตามกลไกทั่วไปจะเจ็บสองทาง:
  //   เขียน — import ครั้งเดียวยิง .set() 4,500 ครั้งพร้อมกันแบบไม่รอผล ส่วนใหญ่ไม่ทันลง แล้ว onSnapshot
  //           ที่ฟังอยู่ก็เอา "เท่าที่ลงแล้ว" มาเขียนทับ localStorage ทันที ข้อมูลหายทั้งก้อน (เจอจริง 2026-09-12)
  //   อ่าน  — onSnapshot บน collection 4,500 doc = 4,500 document reads ทุกครั้งที่เปิดแอป โควตา Spark
  //           50,000 reads/วัน หมดภายในเปิดแอปสิบกว่าครั้ง ซึ่งจะพังทั้งแอป ไม่ใช่แค่เมนูนี้
  // จึงเก็บเป็นก้อน (chunk ละ 400 แถว) ผ่าน saveChunkedToFirebase/loadChunkedFromFirebase ด้านล่างแทน
  // 4,541 แถวเหลือ 12 doc → อ่าน 12 ครั้งต่อการเปิดแอป และเขียนเป็น batch ที่รอผลจริง
  'audit_logs': 'auditLogs',
  'salesMembers': 'salesMembers',
  'customer_updates': 'customerUpdates',
  'customer_forecasts': 'customerForecasts',
  'kpiMonthlyPlan': 'kpiMonthlyPlan',
  'improvementActions': 'improvementActions',
  'summaryTemplates': 'summaryTemplates',
  'dealerEndUsers': 'dealerEndUsers',
  'contact_logs': 'contactLogs',
  'pending_followups': 'pendingFollowups',
  'dealer_pins': 'dealerPins',
  'email_drafts': 'emailDrafts',
  'kpiQuarterPlans': 'kpiQuarterPlans',
  'kpiQuarterLogs': 'kpiQuarterLogs',
  'solutionPresets': 'solutionPresets',
  'prospects': 'prospects',
  'postit': 'postit',
  'salesOrders': 'salesOrders',
  // ✅ เพิ่ม 2026-07-18 — พบว่าไม่เคย sync ขึ้น cloud มาก่อนเลย (เสี่ยงหายถ้าเครื่องพัง) ตรวจสอบพบตอนไล่ทวน
  // ทุก collection ในระบบ — shortKey ต้องตรงกับ ST._keys (v7_meetings→'meetings', v7_wait→'wait', v7_tpl→'tpl')
  'meetings': 'meetings',
  'wait': 'waiting',
  'tpl': 'templates',
  'leadFormFields': 'leadFormFields',
  'meetingTemplates': 'meetingTemplates',
  'recent_models': 'recentModels',
  // ✅ เพิ่ม — ประวัติจับเวลางาน (app.js startTimer/stopTimer) ไม่เคยลงทะเบียนตรงนี้มาก่อน
  // ไม่เคย sync ขึ้น cloud เลย เสี่ยงหายถ้าเปลี่ยนเครื่อง/ล้างแคช
  'timerState': 'timerState',
  'timerLogs': 'timerLogs',
  // ✅ Stock สินค้า (Phase 1) — คนละ collection กับ 'products' เดิม (ดูคอมเมนต์ด้านบน) เก็บเป็น array ปกติ
  // sync ผ่าน listener ทั่วไปได้เลย ไม่ต้องมี loader พิเศษแบบ products
  'stockLevels': 'stockLevels',
  'stockLog': 'stockLog',
  'stockFavs': 'stockFavs',
  'stockReservations': 'stockReservations',
  'stockLocations': 'stockLocations',
  'creditRequests': 'creditRequests',
  'otherCatalog': 'otherCatalog'
};

var ALL_SYNC_KEYS = Object.keys(SYNC_KEY_MAP);

// ================================================================
// SAFETY: แปลง Firestore Timestamp → ISO string + กันค่า null ก่อนเก็บ localStorage
// (กันบั๊กแบบ "dateStr.split is not a function" และ ".filter of null")
// ================================================================
function normalizeFirestoreValue(val) {
  if (val === null || val === undefined) return val;
  if (typeof val !== 'object') return val;
  // Firestore Timestamp (มี toDate)
  if (typeof val.toDate === 'function') {
    try { return val.toDate().toISOString(); } catch(e) { return val; }
  }
  // Timestamp แบบ plain object {seconds, nanoseconds}
  if (typeof val.seconds === 'number' && typeof val.nanoseconds === 'number') {
    try { return new Date(val.seconds * 1000).toISOString(); } catch(e) { return val; }
  }
  if (Array.isArray(val)) return val.map(normalizeFirestoreValue);
  var out = {};
  for (var k in val) { if (val.hasOwnProperty(k)) out[k] = normalizeFirestoreValue(val[k]); }
  return out;
}

// ✅ ลบ key ที่เก็บค่าพิษ ("null"/"undefined") ตอนเปิดแอป — แก้ getter ทั้งหมดที่ทำ .filter/.map พร้อมกัน
(function sanitizePoisonedLocalStorage() {
  try {
    Object.keys(localStorage).forEach(function(k) {
      if (!k || k.indexOf('v7_') !== 0) return;
      var v = localStorage.getItem(k);
      if (v === 'null' || v === 'undefined') {
        localStorage.removeItem(k);
        console.warn('🧹 ลบ localStorage key ที่เป็นค่าพิษ:', k);
      }
    });
  } catch(e) { console.warn('sanitizePoisonedLocalStorage error:', e); }
})();

// ✅ ซ่อม v7_products อัตโนมัติทุกครั้งที่เปิดแอป ถ้าเพี้ยนเป็น array ดิบ (เช่นจาก listener เก่าทับผิดโครงสร้าง)
// ให้กลับเป็น object {models,bundles,demoUnits} เสมอ ก่อนโค้ดอื่นจะอ่านค่านี้ไปใช้
(function selfHealProductsStructure() {
  try {
    var raw = localStorage.getItem('v7_products');
    if (!raw) return;
    var parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      localStorage.setItem('v7_products', JSON.stringify({
        models: parsed, bundles: [], demoUnits: [], lastUpdated: new Date().toISOString()
      }));
      console.warn('🧹 ซ่อมโครงสร้าง v7_products ที่เพี้ยนเป็น array กลับเป็น object แล้ว');
    }
  } catch(e) { console.warn('selfHealProductsStructure error:', e); }
})();

// ================================================================
// AUTH (ใช้ popup แทน redirect เพื่อความเสถียร)
// ================================================================

function loginWithGoogle() {
  console.log('🔑 Login with Google clicked');
  var provider = new firebase.auth.GoogleAuthProvider();
  
  // ใช้ popup แทน redirect (เสถียรกว่า)
  auth.signInWithPopup(provider)
    .then(function(result) {
      console.log('✅ Login success:', result.user.email);
      // onAuthStateChanged จะจัดการส่วนที่เหลือ
    })
    .catch(function(error) {
      console.error('❌ Login error:', error);
      var errorEl = document.getElementById('loginError');
      if (errorEl) errorEl.textContent = error.message;
      toast('❌ เข้าสู่ระบบล้มเหลว: ' + error.message);
    });
}

function useOffline() {
  SYNC_ENABLED = false;
  CURRENT_USER = null;
  var loginScreen = document.getElementById('loginScreen');
  if (loginScreen) loginScreen.style.display = 'none';
  var main = document.getElementById('main');
  if (main) main.style.display = 'flex';
  if (typeof render === 'function') render();
  toast('📱 โหมด Offline (ข้อมูลไม่ sync)');
}

function logoutUser() {
  auth.signOut().then(function() {
    CURRENT_USER = null;
    SYNC_ENABLED = false;
    toast('👋 Logout แล้ว');
    location.reload();
  });
}

// ✅ Auth State Listener (หลัก)
auth.onAuthStateChanged(function(user) {
  console.log('🔥 Auth state changed:', user ? user.email : 'No user');
  
  if (user) {
    CURRENT_USER = user;
    SYNC_ENABLED = true;
    
    // ซ่อน login screen
    var loginScreen = document.getElementById('loginScreen');
    if (loginScreen) loginScreen.style.display = 'none';
    
    // แสดง main
    var main = document.getElementById('main');
    if (main) main.style.display = 'flex';
    
    // Toast แจ้งเตือน — โหมดลิงก์เซล (PIN, ใช้ anonymous auth) ไม่มี displayName/email ให้ใช้ชื่อจาก SALES_PROFILE แทน
    toast('✅ เข้าสู่ระบบ: ' + (SALES_MODE && SALES_PROFILE ? SALES_PROFILE.name : (user.displayName || user.email)));
    
    // Migrate และ sync
    migrateLocalToFirebase();
    initFirebaseListeners();

    // ✅ ดึงข้อมูลสินค้าจาก cloud ทันทีหลัง login — จุดนี้สำคัญเพราะ initProductsModule()
    // รันตอนโหลดไฟล์ซึ่ง login ยังไม่เสร็จ (CURRENT_USER ว่าง) เครื่องใหม่จะไม่มีสินค้าเลยถ้าไม่ดึงตรงนี้
    if (typeof loadProductsFromFirebase === 'function') {
      loadProductsFromFirebase().then(function(loaded) {
        if (loaded && typeof render === 'function') render();
      });
    }

    // ✅ ข้อมูลนำเข้าจากไฟล์ DJI เก็บเป็นก้อน ไม่ได้อยู่ใน listener ทั่วไป จึงต้องดึงเองตรงนี้
    Promise.all([
      loadChunkedFromFirebase('djiMovements', 'v7_djiMovements'),
      loadChunkedFromFirebase('djiProjects', 'v7_djiProjects')
    ]).then(function(res) {
      if ((res[0] || res[1]) && typeof render === 'function') render();
    });

    // ✅ Publish แคตตาล็อกสินค้าให้ client-view (รอ products sync ลง localStorage ก่อน)
    setTimeout(function() { if (typeof publishCatalogToClientView === 'function') publishCatalogToClientView(); }, 5000);

    // ✅ Publish แคตตาล็อก Demo (สำหรับหน้ายืมของลูกค้า) + โหลดคำขอยืมที่รออนุมัติมาอัปเดตตัวเลขแจ้งเตือน sidebar
    // ไว้ล่วงหน้า ไม่ต้องรอให้เปิดเมนู Demo Equipment ก่อนถึงจะเห็นว่ามีคำขอค้างอยู่กี่รายการ
    setTimeout(function() {
      if (typeof publishDemoCatalog === 'function') publishDemoCatalog();
      if (typeof loadDemoRequests === 'function') loadDemoRequests();
    }, 5500);

    // ✅ Sync pipeline to shared teamPipeline + load other team members' pipeline
    setTimeout(function() {
      if (typeof syncMainPipelineToShared === 'function') syncMainPipelineToShared();
      if (typeof loadSharedTeamPipeline === 'function') loadSharedTeamPipeline();
      if (typeof publishTeamConfig === 'function' && typeof getSalesMembers === 'function') publishTeamConfig(getSalesMembers());
    }, 7000);
    
    // โหลด Gemini config จาก Firestore (ปิดไว้ตอนนี้ — ดู AI_FEATURES_ENABLED ใน app.js)
    if (AI_FEATURES_ENABLED) {
      db.collection('appConfig').doc('gemini').get().then(function(doc) {
        if (!doc.exists) return;
        var d = doc.data();
        if (d.proxyUrl) GEMINI_PROXY_URL = d.proxyUrl;
        if (d.apiKey) GEMINI_API_KEY = d.apiKey;
      }).catch(function() {});
    }

    // โหลด Google Sheet Sync config จาก Firestore (แอป → Sheet ทางเดียว ดู sheet-sync.js)
    db.collection('appConfig').doc('sheetSync').get().then(function(doc) {
      if (!doc.exists) return;
      var d = doc.data();
      SHEET_SYNC_URL = d.url || '';
      SHEET_SYNC_SECRET = d.secret || '';
      SHEET_SYNC_ENABLED = !!d.enabled;
    }).catch(function() {});

    // รีเฟรช UI
    if (typeof render === 'function') render();
    
  } else {
    // ไม่มี user → แสดง login screen
    var loginScreen = document.getElementById('loginScreen');
    if (loginScreen) loginScreen.style.display = 'flex';
    
    var main = document.getElementById('main');
    if (main) main.style.display = 'none';
  }
});

// ================================================================
// FIRESTORE HELPERS
// ================================================================
function getUserDocPath() {
  if (!CURRENT_USER) return null;
  return 'users/' + CURRENT_USER.uid;
}

function getCollectionRef(collName) {
  if (!CURRENT_USER) return null;
  // โหมดลิงก์เซล (PIN login) — เก็บข้อมูลแยกใต้ salesMembers/{id}/... แทน users/{uid}/...
  // (ยังไม่แยกใช้ร่วมกัน/อ่านอย่างเดียวตาม cfg.salesLinkPermissions.dataMode — งานขั้นต่อไป)
  if (SALES_MODE && SALES_ID) return db.collection('salesMembers').doc(SALES_ID).collection(collName);
  return db.collection('users').doc(CURRENT_USER.uid).collection(collName);
}

// แจ้งเตือนผู้ใช้เมื่อ sync ขึ้น Firestore ล้มเหลว (เดิมแค่ console.warn ทำให้ข้อมูลหายไปเงียบๆ
// โดยผู้ใช้ไม่รู้ตัว) — กันสแปม toast ด้วย debounce 8 วิ เผื่อพังพร้อมกันหลายรายการรวด (เช่นตอนออฟไลน์)
var _lastSyncFailToast = 0;
function _notifySyncFail(e) {
  console.warn('Sync error:', e);
  if (typeof window !== 'undefined') window._syncErrorUntil = Date.now() + 15000;
  if (typeof updateSyncStatus === 'function') updateSyncStatus();
  var now = Date.now();
  if (now - _lastSyncFailToast < 8000) return;
  _lastSyncFailToast = now;
  if (typeof toast === 'function') {
    toast('⚠️ บันทึกขึ้น Cloud ไม่สำเร็จ (เน็ตหลุด?) ข้อมูลยังอยู่ในเครื่องนี้ ลองเช็คอินเทอร์เน็ตแล้วรีเฟรชอีกที', true);
  }
}

// ================================================================
// SYNC: localStorage → Firebase
// ================================================================
// ดัน array/ค่าเดี่ยวขึ้น Firestore — array ที่ทุกรายการมี .id เก็บเป็น doc แยก (sync ละเอียด/ลบทีละรายการได้)
// ส่วน array ที่ไม่มี .id (เช่น recent_models เป็น string[], meetingTemplates ไม่มี id) หรือไม่ใช่ array
// เลย เก็บทั้งก้อนเป็น doc เดียว '_data' — เดิมโค้ดนี้ข้าม array ไม่มี id ไปเงียบๆ ทำให้ไม่เคย sync เลย
// คืน array ของ Promise การเขียนแต่ละ doc ไว้ด้วย (เดิม fire-and-forget ไม่คืนอะไรเลย ทำให้
// importFullBackup() ไม่มีทางรู้ว่า push เสร็จจริงหรือยังก่อน reload หน้า) — ผู้เรียกเดิมที่ไม่สนใจ
// ค่าที่คืนมา (syncToFirebase) ยังทำงานแบบ fire-and-forget เหมือนเดิมทุกอย่าง
function _syncPushValue(ref, data) {
  if (Array.isArray(data)) {
    var hasIds = data.length > 0 && data.every(function(item) { return item && item.id; });
    if (hasIds) {
      return data.map(function(item) {
        return ref.doc(item.id).set(item).catch(_notifySyncFail);
      });
    }
  }
  return [ref.doc('_data').set({ value: data }).catch(_notifySyncFail)];
}

function syncToFirebase(collName, data) {
  if (!SYNC_ENABLED || !CURRENT_USER) return;
  var ref = getCollectionRef(collName);
  if (!ref) return;
  _syncPushValue(ref, data);
}

// ดันแค่ 1 รายการที่เพิ่ง add/update ขึ้น Firestore — ต่างจาก syncToFirebase(coll, ST.getAll(coll)) ที่เขียน
// .set() ทับทุก doc ในทั้ง collection ซ้ำทุกครั้งที่แก้แค่รายการเดียว (เจอจากการสแกนหาจุดช้า 2026-08-22 — ถ้า
// Pipeline มี 300 รายการ แก้ 1 อัน = เขียนขึ้น cloud 300 ครั้ง) ใช้ตัวนี้แทนตรงจุดที่รู้ชัดว่าแก้/เพิ่มรายการ
// เดียว ส่วนจุด import/migrate ทั้งก้อนยังใช้ syncToFirebase(coll, ST.getAll(coll)) เหมือนเดิม (ถูกต้องแล้ว
// เพราะเปลี่ยนหลายรายการพร้อมกันจริง) — item ต้องมี .id เสมอ (ตาม rule ของ ST ทุก collection)
function syncItemToFirebase(collName, item) {
  if (!SYNC_ENABLED || !CURRENT_USER || !item || !item.id) return;
  var ref = getCollectionRef(collName);
  if (!ref) return;
  ref.doc(item.id).set(item).catch(_notifySyncFail);
}

// คืนค่าเป็น Promise เสมอ (แต่เดิมไม่ return อะไรเลย เรียกแบบ fire-and-forget อย่างเดียว) — ให้จุดที่ต้องการ
// "รอให้ลบเสร็จจริงบน Cloud ก่อนค่อยทำอย่างอื่นต่อ" (เช่น ล้าง Timeline ก่อน import ใหม่) ใช้ Promise.all() รอได้
// เจตนาเดิมที่เรียกแบบไม่รอผล (ส่วนใหญ่ในระบบ) ยังทำงานเหมือนเดิมทุกประการ แค่ไม่ได้ใช้ค่าที่ return มา
function syncDeleteFromFirebase(collName, docId) {
  if (!SYNC_ENABLED || !CURRENT_USER) return Promise.resolve();
  var ref = getCollectionRef(collName);
  if (!ref || !docId) return Promise.resolve();
  return ref.doc(docId).delete().catch(_notifySyncFail);
}

// ================================================================
// REAL-TIME LISTENERS
// ================================================================
var activeListeners = [];

// ================================================================
// เก็บข้อมูลนำเข้าก้อนใหญ่เป็น chunk — ใช้กับ djiMovements / djiProjects
// 1 doc = 400 แถว บวก doc '_meta' ไว้บอกว่ามีกี่ก้อน เพื่อให้ลบก้อนที่เกินทิ้งได้เวลาข้อมูลหดลง
// (ไม่งั้นก้อนเก่าที่ค้างอยู่จะถูกอ่านกลับมาต่อท้ายจนข้อมูลผีเพิ่มขึ้นเอง)
// ================================================================
// ตั้งใจไม่ประกาศเป็น var ระดับไฟล์ — ไฟล์นี้มีโค้ด top-level ที่พึ่ง firebase SDK อยู่ก่อนหน้า ถ้า SDK โหลด
// ไม่ได้ (เน็ตล่ม/โดนบล็อก) สคริปต์จะหยุดกลางคัน ฟังก์ชันยังถูก hoist เรียกได้ แต่ var หลังจุดนั้นไม่เคยถูกรัน
// กลายเป็น undefined แล้ว rows.slice(0, undefined) คืนค่าว่าง = เขียนก้อนเปล่าขึ้น cloud โดยไม่มีใครรู้
function _chunkSize() { return 400; }

// ใช้ getCollectionRef ตัวเดียวกับ sync ปกติ ไม่ประกอบ path เอง — ไม่งั้นโหมดล็อกอินด้วย PIN (SALES_MODE)
// ที่เก็บข้อมูลใต้ salesMembers/{id}/ จะถูกเขียนลง users/{uid}/ แทน คนละที่กับข้อมูลอื่นทั้งหมดของคนนั้น
function _chunkRef(collName) {
  if (typeof db === 'undefined' || !CURRENT_USER) return null;
  return (typeof getCollectionRef === 'function') ? getCollectionRef(collName) : null;
}

// คืน Promise เสมอ — จุดที่เรียกต้องรอให้เขียนเสร็จก่อนค่อยบอกผู้ใช้ว่าบันทึกแล้ว
function saveChunkedToFirebase(collName, rows) {
  var ref = _chunkRef(collName);
  if (!ref) return Promise.resolve(false);
  rows = rows || [];
  var chunks = [];
  var size = _chunkSize();
  for (var i = 0; i < rows.length; i += size) chunks.push(rows.slice(i, i + size));

  return Promise.all([ref.doc('_meta').get(), ref.get()]).then(function(r) {
    var doc = r[0], snap = r[1];
    var oldCount = (doc.exists && Number(doc.data().chunks)) || 0;
    // เวอร์ชันก่อนหน้าเก็บเป็น doc ละแถว ถ้ายังค้างอยู่ให้เก็บกวาดทิ้งตอนเขียนรอบนี้ — มันไม่ถูกอ่านอยู่แล้ว
    // (id ไม่ตรงรูปแบบ c0, c1, …) แต่กินที่และทำให้ ref.get() แพงขึ้นทุกครั้งที่โหลด
    var legacy = [];
    snap.forEach(function(d) { if (d.id !== '_meta' && !/^c\d+$/.test(d.id)) legacy.push(d.id); });
    // กันเคสที่เคยพลาดมาแล้ว: ถ้าแบ่งก้อนพลาดจนได้ก้อนเปล่าทั้งที่มีแถวจริง อย่าเขียนทับของบน cloud เด็ดขาด
    var packed = chunks.reduce(function(t, c) { return t + c.length; }, 0);
    if (packed !== rows.length) {
      return Promise.reject(new Error('แบ่งก้อนข้อมูลผิดพลาด (' + packed + '/' + rows.length + ') — ยกเลิกการเขียนขึ้น cloud'));
    }
    var ops = [];
    chunks.forEach(function(c, idx) { ops.push({ type: 'set', ref: ref.doc('c' + idx), data: { rows: c } }); });
    // ก้อนเก่าที่เกินจำนวนใหม่ต้องลบ ไม่งั้นตอนอ่านกลับจะได้แถวที่ถูกลบไปแล้วคืนมาด้วย
    for (var j = chunks.length; j < oldCount; j++) ops.push({ type: 'delete', ref: ref.doc('c' + j) });
    legacy.forEach(function(id) { ops.push({ type: 'delete', ref: ref.doc(id) }); });
    ops.push({ type: 'set', ref: ref.doc('_meta'), data: { chunks: chunks.length, count: rows.length, savedAt: new Date().toISOString() } });

    var groups = [];
    for (var k = 0; k < ops.length; k += 400) groups.push(ops.slice(k, k + 400));
    return groups.reduce(function(chain, group) {
      return chain.then(function() {
        var batch = db.batch();
        group.forEach(function(op) {
          if (op.type === 'delete') batch.delete(op.ref); else batch.set(op.ref, op.data);
        });
        return batch.commit();
      });
    }, Promise.resolve()).then(function() { return true; });
  });
}

function loadChunkedFromFirebase(collName, lsKey) {
  var ref = _chunkRef(collName);
  if (!ref) return Promise.resolve(false);
  // ครั้งก่อน push ไม่ขึ้น → ของในเครื่องใหม่กว่า ห้ามดึงของเก่ามาทับ ให้ส่งขึ้นไปแทน
  if (typeof djiHasUnsyncedChanges === 'function' && djiHasUnsyncedChanges(collName)) {
    if (typeof toast === 'function') toast('⏳ มีข้อมูล ' + collName + ' ที่ยังไม่ขึ้น Cloud — กำลังส่งขึ้นให้');
    return pushDjiDataToCloud(collName).then(function() { return false; });
  }
  return ref.get().then(function(snap) {
    if (snap.empty) return false;
    var meta = null, byIdx = {};
    snap.forEach(function(doc) {
      if (doc.id === '_meta') { meta = doc.data(); return; }
      var m = doc.id.match(/^c(\d+)$/);
      if (m) byIdx[Number(m[1])] = (doc.data().rows || []);
    });
    var total = meta ? Number(meta.chunks) || 0 : Object.keys(byIdx).length;
    var rows = [];
    for (var i = 0; i < total; i++) rows = rows.concat(byIdx[i] || []);
    if (!rows.length && !meta) return false;
    // รอให้รู้ก่อนว่า ST เปิด IndexedDB สำเร็จหรือยัง (ST.initBig() เรียกตอนโหลดสคริปต์ อาจยัง resolve
    // ไม่ทัน) — ฟังก์ชันนี้ถูกยิงทันทีตอน auth state เปลี่ยน (ดู onAuthStateChanged) ซึ่งแข่งกับ initBig()
    // อยู่แล้ว ถ้า Firestore ตอบกลับมาก่อน initBig() resolve, ST._set จะเห็น bigOK ยังเป็น false แล้วตกไป
    // เขียน localStorage ทั้งก้อนแทน (คอลเลกชันนี้ใหญ่พอชนโควต้า localStorage ~5-10MB ได้ทันทีทั้งที่
    // IndexedDB จริงๆ ใช้ได้ปกติ) — เจอจากเคสผู้ใช้จริงที่พึ่งเคลียร์ site data แล้ว IndexedDB เปิดช้ากว่า
    // ปกติ (เครื่อง cold start) จน sync ชนะ race ไป (2026-12-22)
    var bigReady = ST._BIG[lsKey] ? (ST._bigP || Promise.resolve()) : Promise.resolve();
    return bigReady.then(function() {
      // ผ่าน ST._set ไม่ใช่ localStorage ตรงๆ — คอลเลกชันก้อนใหญ่ถูกย้ายไปอยู่ IndexedDB แล้ว (ดู idb.js)
      // และ ST รู้เองว่าก้อนไหนอยู่ที่ไหน
      if (!ST._set(lsKey, rows)) {
        console.warn('เก็บ ' + lsKey + ' ลงเครื่องไม่สำเร็จ');
        if (typeof toast === 'function') toast('⚠️ พื้นที่เก็บข้อมูลในเบราว์เซอร์ไม่พอสำหรับ ' + collName + ' — ไปที่ ⚙️ ตั้งค่า ▸ ขั้นสูง ดูว่าอะไรกินที่อยู่', true);
        return false;
      }
      return true;
    });
  }).catch(function(e) {
    console.warn('โหลด ' + collName + ' จาก cloud ไม่สำเร็จ', e);
    return false;
  });
}

// เรียกจากจุดที่เพิ่งแก้ข้อมูลเสร็จ — คืน Promise ให้รอได้ และแจ้งเตือนเมื่อพลาดจริง
// ธงบอกว่า "ของในเครื่องใหม่กว่าบน cloud" — ตั้งเมื่อ push ล้ม และล้างเมื่อ push สำเร็จ
// จำเป็นเพราะตอน login เราดึงจาก cloud มาทับเครื่องเสมอ ถ้าครั้งก่อน push ไม่ขึ้น การดึงครั้งถัดไป
// จะเอาของเก่ากว่ามาทับงานที่เพิ่งทำไปทั้งหมดแบบเงียบๆ
function _djiDirtyKey(which) { return 'v7_djiDirty_' + which; }
function djiHasUnsyncedChanges(which) { return localStorage.getItem(_djiDirtyKey(which)) === '1'; }

function pushDjiDataToCloud(which) {
  var map = { djiMovements: 'v7_djiMovements', djiProjects: 'v7_djiProjects' };
  var lsKey = map[which];
  if (!lsKey) return Promise.resolve(false);
  if (typeof SYNC_ENABLED === 'undefined' || !SYNC_ENABLED || !CURRENT_USER) return Promise.resolve(false);
  var rows = ST._get(lsKey) || [];
  localStorage.setItem(_djiDirtyKey(which), '1');
  return saveChunkedToFirebase(which, rows).then(function(r) {
    localStorage.removeItem(_djiDirtyKey(which));
    return r;
  }).catch(function(e) {
    console.warn('sync ' + which + ' ล้มเหลว', e);
    if (typeof toast === 'function') toast('⚠️ บันทึกขึ้น Cloud ไม่สำเร็จ — ข้อมูลยังอยู่ในเครื่องนี้ ระบบจะลองส่งใหม่ให้ตอนเข้าใช้งานครั้งหน้า', true);
    return false;
  });
}

function initFirebaseListeners() {
  // ลบ listeners เดิม
  activeListeners.forEach(function(unsub) { 
    if (typeof unsub === 'function') unsub(); 
  });
  activeListeners = [];

  ALL_SYNC_KEYS.forEach(function(key) {
    var lsKey = 'v7_' + key;
    var collName = SYNC_KEY_MAP[key];
    var ref = getCollectionRef(collName);
    if (!ref) return;

    var unsub = ref.onSnapshot(function(snapshot) {
      try {
        var items = [];
        var singleDocVal, hasSingleDoc = false;
        snapshot.forEach(function(doc) {
          if (doc.id === '_data') {
            singleDocVal = normalizeFirestoreValue(doc.data().value);
            hasSingleDoc = true;
            return;
          }
          var data = normalizeFirestoreValue(doc.data());
          data.id = doc.id;
          items.push(data);
        });
        // ✅ ถ้ามี doc รายชิ้นจริง (array-style) ให้ใช้ก่อนเสมอ — กัน doc "_data" เก่าที่ตกค้างมาทับข้อมูลจริง
        if (items.length) {
          // migrate pipeline status IDs เก่า → ใหม่ ถ้ายังไม่ได้อัปเดตใน Firebase
          if (key === 'pipeline') {
            var _sm = {prospect:'initial',tor_review:'draft_tor',quotation:'on_process',negotiation:'on_process',ordered:'contracting',delivered:'deliver',lost:'fail_lost',on_hold:'initial',recurring:'deliver'};
            items.forEach(function(p) { if (_sm[p.status]) p.status = _sm[p.status]; });
          }
          localStorage.setItem(lsKey, JSON.stringify(items));
          if (typeof ST !== 'undefined') ST.touch();
        } else if (hasSingleDoc) {
          // ✅ กันค่า null/undefined ไม่ให้เก็บเป็นสตริง "null" (ทำให้ getter พังตอน .filter/.map)
          if (singleDocVal === null || singleDocVal === undefined) {
            localStorage.removeItem(lsKey);
          } else {
            localStorage.setItem(lsKey, JSON.stringify(singleDocVal));
          }
          if (typeof ST !== 'undefined') ST.touch();
        }
      } catch(e) {
        console.warn('Listener error for', collName, e);
      }
    }, function(error) {
      console.warn('Listener error:', collName, error);
    });

    activeListeners.push(unsub);
  });

  // Config sync — ข้ามในโหมดลิงก์เซล (PIN) เสมอ: users/{uid} ต้องมี real Firebase Auth session
  // จริง (request.auth.uid==userId) ซึ่งโหมดนี้ไม่มี (ไม่ signInAnonymously แล้ว ดู doSalesLinkLogin)
  // ต่อให้ชี้ไปที่ SALES_PROFILE.mainUid ของเจ้าของก็ยัง permission-denied อยู่ดี — รอทำเป็นระบบ
  // "อ่านอย่างเดียวจากแอปหลัก" ผ่าน teamConfig ในงานขั้นต่อไปแทน
  if (CURRENT_USER && !SALES_MODE) {
    var configRef = db.collection('users').doc(CURRENT_USER.uid).collection('_config');
    var unsub2 = configRef.doc('main').onSnapshot(function(doc) {
      try {
        if (doc.exists) {
          localStorage.setItem('v7_config', JSON.stringify(doc.data()));
          // เขียนตรงลง localStorage ไม่ผ่าน saveConfig() (จะได้ไม่ push กลับขึ้น Firestore ซ้ำ) แต่ต้อง
          // เรียก refreshPipeNames() เองไม่งั้น cache ชื่อสถานะ (PIPE_NAMES) ค้างจนกว่าจะโหลดหน้าใหม่
          if (typeof refreshPipeNames === 'function') refreshPipeNames();
          if (typeof render === 'function') render();
        }
      } catch(e) {
        console.warn('Config listener error:', e);
      }
    });
    activeListeners.push(unsub2);
  }
}

// ================================================================
// MIGRATE: localStorage → Firebase (first time)
// ================================================================
function migrateLocalToFirebase() {
  if (!SYNC_ENABLED || !CURRENT_USER) return;
  // โหมดลิงก์เซล (PIN) ห้าม migrate ข้อมูล local ขึ้นคลาวด์เด็ดขาด — localStorage เป็นของ origin
  // เดียวกันทั้งเบราว์เซอร์ ถ้าเครื่องนี้เคยมีข้อมูลของเจ้าของ/เซลคนอื่นค้างอยู่ จะหลุดไปปนกับ
  // salesMembers/{id} ของคนละคนได้ทันที ให้พึ่ง initFirebaseListeners() ดึงจากคลาวด์ลงมาแทนเสมอ
  if (SALES_MODE) return;

  var migrated = localStorage.getItem('v7_migrated_' + CURRENT_USER.uid);
  if (migrated) {
    console.log('Already migrated');
    return;
  }

  toast('🔄 กำลัง sync ข้อมูลไป Cloud...');

  // ✅ เพิ่ม: ตรวจสอบและซ่อมแซมโครงสร้างก่อน sync
  fixProductsStructureBeforeSync();

  ALL_SYNC_KEYS.forEach(function(key) {
    var lsKey = 'v7_' + key;
    var data = localStorage.getItem(lsKey);
    if (!data) return;
    try {
      var parsed = JSON.parse(data);
      var collName = SYNC_KEY_MAP[key];
      
      // ✅ เพิ่ม: สำหรับ products ให้แปลงเป็นโครงสร้างที่ถูกต้อง
      if (key === 'products' && Array.isArray(parsed)) {
        parsed = { models: parsed, bundles: [], demoUnits: [] };
      }
      
      syncToFirebase(collName, parsed);
    } catch(e) {
      console.warn('Migration error for ' + key, e);
    }
  });

  localStorage.setItem('v7_migrated_' + CURRENT_USER.uid, 'true');
  toast('✅ Sync เสร็จแล้ว!');
}

// ✅ เพิ่มฟังก์ชันนี้
function fixProductsStructureBeforeSync() {
  var raw = localStorage.getItem('v7_products');
  if (!raw) return;
  
  try {
    var parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      var fixed = {
        models: parsed,
        bundles: [],
        demoUnits: [],
        lastUpdated: new Date().toISOString()
      };
      localStorage.setItem('v7_products', JSON.stringify(fixed));
      console.log('✅ ซ่อมแซมโครงสร้าง v7_products ก่อน sync');
    }
  } catch(e) { console.warn('fixProductsStructureBeforeSync error:', e); }
}
// ================================================================
// AUTO SYNC — Override ST._set
// ================================================================
(function() {
  var checkST = setInterval(function() {
    if (typeof ST === 'undefined' || !ST._set) return;
    clearInterval(checkST);
    
    var _origSet = ST._set.bind(ST);
    
    ST._set = function(key, data) {
      // Call original
      _origSet(key, data);
      
      // Auto sync to Firebase
      if (typeof SYNC_ENABLED !== 'undefined' && SYNC_ENABLED && CURRENT_USER) {
        if (!key || typeof key !== 'string') return;
        var shortKey = key.replace('v7_', '');
        if (!SYNC_KEY_MAP[shortKey]) return;
        
        try {
          var collName = SYNC_KEY_MAP[shortKey];
          var ref = getCollectionRef(collName);
          if (ref) _syncPushValue(ref, data);
          // เผยแพร่สำเนาให้ลิงก์ Guest View (Stock/SO อ่านอย่างเดียว) อ่านได้ — เฉพาะตอนเป็นเจ้าของบัญชีจริง
          // เท่านั้น (ข้ามตอนอยู่ใน SALES_MODE/GUEST_VIEW_READONLY เอง กันข้อมูลที่ไม่ครบ/ไม่ใช่ของจริงหลุดไปทับ)
          if (!SALES_MODE && !GUEST_VIEW_READONLY && typeof GUEST_VIEW_COLLECTIONS !== 'undefined' && GUEST_VIEW_COLLECTIONS.indexOf(collName) !== -1) {
            var gRef = db.collection('guestViewData').doc(CURRENT_USER.uid).collection(collName);
            _syncPushValue(gRef, data);
          }
        } catch(e) {
          console.warn('Sync error:', key, e);
        }
      }
    };
    
    // Override ST.delete for sync
    var _origDelete = ST.delete.bind(ST);

    ST.delete = function(coll, id) {
      // ✅ ต้องอ่าน dealerId ก่อนลบจริง (หลัง _origDelete ตัว record จะหายจาก local แล้ว หา dealerId ไม่ได้)
      // เอาไว้ลบ doc ฝั่ง client-view (dealerUpdates/{dealerId}/pipeline) คู่กันด้วย ดู autoSyncPipelineToCustomer
      var _pipeDealerIdForSync = null;
      if (coll === 'pipeline') {
        var _p = ST.getOne('pipeline', id);
        _pipeDealerIdForSync = _p ? _p.dealerId : null;
      }

      _origDelete(coll, id);

      if (coll === 'pipeline' && _pipeDealerIdForSync && typeof SYNC_ENABLED !== 'undefined' && SYNC_ENABLED && CURRENT_USER) {
        db.collection('dealerUpdates').doc(_pipeDealerIdForSync).collection('pipeline').doc(id).delete()
          .catch(function(e) { console.warn('autoSyncPipelineToCustomer delete error:', e); });
      }

      if (typeof SYNC_ENABLED !== 'undefined' && SYNC_ENABLED && CURRENT_USER) {
        var key = ST._keys[coll];
        if (!key) return;
        var shortKey = key.replace('v7_', '');
        var _isGuestColl = !SALES_MODE && !GUEST_VIEW_READONLY && typeof GUEST_VIEW_COLLECTIONS !== 'undefined' && GUEST_VIEW_COLLECTIONS.indexOf(shortKey) !== -1;

        var _delRef = getCollectionRef(shortKey);
        if (id && _delRef) {
          // เดิม catch แค่ console.warn — ถ้าลบไม่สำเร็จจริง (ออฟไลน์/เน็ตหลุดจังหวะนั้น) local จะลบไปแล้ว
          // (ดูเหมือนลบสำเร็จ) แต่ doc บน Firestore ยังอยู่ พอมีจุดอื่นในแอปเขียนคอลเลกชันเดียวกันอีกครั้ง (เช่น
          // pipeLog ถูกเขียนบ่อยมากจากทุกโครงการ) onSnapshot listener จะดึง doc ที่ "ลบไม่สำเร็จ" ตัวนี้กลับมา
          // ทับ local เงียบๆ ดูเหมือน "ลบไปแล้วแต่กลับมาอีก" (ผู้ใช้แจ้ง 2026-08-27) — เปลี่ยนมาแจ้งเตือนผู้ใช้แทน
          // เงียบๆ ให้ตรงกับ syncDeleteFromFirebase() ที่ใช้ _notifySyncFail() อยู่แล้ว
          _delRef.doc(id).delete().catch(function(e) {
            console.warn('Delete sync error:', coll, id, e);
            _notifySyncFail(e);
          });
        }
        if (id && _isGuestColl) {
          db.collection('guestViewData').doc(CURRENT_USER.uid).collection(shortKey).doc(id).delete()
            .catch(function(e) { console.warn('Guest mirror delete error:', coll, id, e); });
        }
        // (เดิมมี loop เขียนทับ record ที่เหลือทั้งหมดกลับขึ้น Firestore ทีละตัวหลังลบ — ไม่จำเป็น เพราะ
        // .doc(id).delete() ด้านบนลบตัวที่ต้องการไปแล้ว ส่วนที่เหลือไม่มีอะไรเปลี่ยนไม่ต้องเขียนซ้ำ ตัดออกเพราะ
        // คอลเลกชันใหญ่ (เช่น pipeLog เป็นพันรายการ) ทำให้ลบ 1 รายการ = ยิง Firestore write เป็นพันครั้ง แอปค้าง
        // นาน (พบ 2026-08-21) ถ้าสงสัยว่าข้อมูล local/cloud ไม่ตรงกันจริงๆ ใช้ปุ่ม "🔄 Sync" (forceSyncAll) แทน)
      }
    };

    // ✅ Pipeline เท่านั้น — เสริมจาก ST._set ด้านบน (sync ก้อนข้อมูลทั้งหมดขึ้น users/{uid}/pipeline ของเซล
    // เอง ที่ client-view อ่านไม่ถึง) อันนี้ sync เฉพาะ record ที่เพิ่งแก้ ไปที่ path ที่ client-view อ่านจริง
    // (dealerUpdates/{dealerId}/pipeline) ทุกครั้งที่บันทึกจากแอปหลัก ไม่ต้องรอกดปุ่ม "🔄 Sync" (ปุ่มเดิมยังใช้ได้
    // ตามปกติ ไม่ชนกัน เพราะเขียนทับด้วย merge:true) ครอบคลุมทุกจุดที่เรียก ST.add/ST.update('pipeline',...)
    // เพราะ wrap ที่ตัว method เอง ไม่ต้องไปแก้ทีละจุดเรียกใช้ (มีมากกว่า 20 จุดทั่วแอป)
    var _origAdd = ST.add.bind(ST);
    ST.add = function(coll, data) {
      var saved = _origAdd(coll, data);
      if (coll === 'pipeline') autoSyncPipelineToCustomer(saved.id);
      return saved;
    };

    var _origUpdate = ST.update.bind(ST);
    ST.update = function(coll, id, updates) {
      var result = _origUpdate(coll, id, updates);
      if (coll === 'pipeline') autoSyncPipelineToCustomer(id);
      return result;
    };

    console.log('✅ ST._set / ST.add / ST.update / ST.delete override ready');
  }, 100);
})();

// ================================================================
// Override ST.setObj for config sync
// ================================================================
(function() {
  var checkST2 = setInterval(function() {
    if (typeof ST === 'undefined' || !ST.setObj) return;
    clearInterval(checkST2);
    
    var _origSetObj = ST.setObj.bind(ST);
    
    ST.setObj = function(key, data) {
      _origSetObj(key, data);
      
      // โหมดลิงก์เซล (PIN) ไม่ให้บันทึก config ทับ — config (Level requirement ฯลฯ) ควรอิงจากแอปหลัก
      // เท่านั้น (ดูหมายเหตุใน initFirebaseListeners ส่วน config listener)
      if (typeof SYNC_ENABLED !== 'undefined' && SYNC_ENABLED && CURRENT_USER && key === 'config' && !SALES_MODE) {
        db.collection('users').doc(CURRENT_USER.uid).collection('_config').doc('main').set(data).catch(_notifySyncFail);
      }
    };
    
    console.log('✅ ST.setObj override ready');
  }, 100);
})();

// ================================================================
// FULL SYNC — Force push all localStorage to Firebase
// ================================================================
function forceSyncAll() {
  if (!SYNC_ENABLED || !CURRENT_USER) {
    toast('❌ ต้อง Login ก่อน');
    return;
  }

  if (!confirm('⚠️ Sync ข้อมูลทั้งหมดไป Firebase?\nข้อมูลบน Cloud จะถูกเขียนทับ')) return;

  toast('🔄 กำลัง Sync ทั้งหมด...');
  _pushAllLocalToFirebase().then(function(results) {
    toast('✅ Sync เสร็จ! ' + results.length + ' รายการ');
  });
}

// แยกออกจาก forceSyncAll() เพื่อให้ importFullBackup() เรียกใช้ push จริงได้โดยไม่โดน confirm()
// ของ forceSyncAll() ผุดซ้ำ (ผู้ใช้กด import ไฟล์แล้วคือ consent อยู่แล้ว) และคืน Promise ที่ resolve
// เมื่อ push ขึ้น Firestore เสร็จจริง (สำเร็จหรือพังก็ตาม) ให้ importFullBackup() รอก่อน reload หน้า
function _pushAllLocalToFirebase() {
  var promises = [];

  Object.keys(localStorage).forEach(function(key) {
    if (!key || typeof key !== 'string') return;
    if (key.indexOf('v7_') !== 0) return;
    if (key === 'v7_config') return;
    if (key.indexOf('v7_migrated') === 0) return;
    if (key === 'v7_sbCollapsed') return;
    if (key === 'v7_appearance') return;
    if (key === 'v7_viewMode') return;
    if (key === 'v7_favorites') return;
    if (key === 'v7_hiddenMenus') return;

    var shortKey = key.replace('v7_', '');
    var data = localStorage.getItem(key);
    if (!data) return;

    try {
      var parsed = JSON.parse(data);
      // ✅ ใช้ชื่อ collection ตาม SYNC_KEY_MAP ถ้ามี (กันชื่อ collection ไม่ตรงกับฝั่ง pull listener)
      var collName = SYNC_KEY_MAP[shortKey] || shortKey;
      var ref = getCollectionRef(collName);
      if (ref) promises = promises.concat(_syncPushValue(ref, parsed));
    } catch(e) {
      console.warn('Parse error:', key, e);
    }
  });

  var cfg = localStorage.getItem('v7_config');
  if (cfg && !SALES_MODE) {
    try {
      promises.push(db.collection('users').doc(CURRENT_USER.uid).collection('_config').doc('main').set(JSON.parse(cfg)));
    } catch(e) { console.warn('Config sync error in forceSyncAll:', e); }
  }

  return Promise.allSettled(promises);
}

// ================================================================
// FULL IMPORT — Import backup + sync to Firebase
// ================================================================
function importFullBackup() {
  var input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json';
  input.onchange = function(e) {
    var reader = new FileReader();
    reader.onload = function(ev) {
      try {
        var data = JSON.parse(ev.target.result);
        var count = 0;
        Object.keys(data).forEach(function(k) {
          // ผ่าน ST._set — คอลเลกชันก้อนใหญ่อยู่ใน IndexedDB แล้ว เขียน localStorage ตรงๆ จะไม่มีผล
          if (typeof ST !== 'undefined') ST._set(k, data[k]);
          else localStorage.setItem(k, JSON.stringify(data[k]));
          count++;
        });
        toast('✅ Import สำเร็จ! ' + count + ' keys');

        if (SYNC_ENABLED && CURRENT_USER) {
          localStorage.removeItem('v7_migrated_' + CURRENT_USER.uid);
          toast('🔄 กำลัง sync ขึ้น Cloud ก่อนโหลดหน้าใหม่...');
          // เดิม reload หน้าตายตัวที่ 3 วิ โดยไม่รอว่า push ขึ้น Firestore เสร็จจริงหรือยัง — backup
          // ไฟล์ใหญ่ push ไม่ทันแล้วโดน reload ตัดตอนกลางคัน ข้อมูลบางส่วนไม่ขึ้น cloud
          _pushAllLocalToFirebase().then(function() {
            location.reload();
          });
        } else {
          setTimeout(function() {
            location.reload();
          }, 1500);
        }
      } catch(err) {
        toast('❌ Error: ' + err.message);
      }
    };
    reader.readAsText(e.target.files[0]);
  };
  input.click();
}

// ================================================================
// FULL EXPORT — Export all localStorage
// ================================================================
function exportFullBackup() {
  var allData = {};
  Object.keys(localStorage).forEach(function(k) {
    if (k.indexOf('v7_') === 0) {
      try { allData[k] = JSON.parse(localStorage.getItem(k)); } catch(e) { allData[k] = localStorage.getItem(k); }
    }
  });
  var blob = new Blob([JSON.stringify(allData, null, 2)], {type: 'application/json'});
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'full-backup-' + _td() + '.json';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  ST.setLastBackup();
  if (typeof checkBackupReminder === 'function') checkBackupReminder();
  toast('📥 Export Full Backup แล้ว!');
}

// ================================================================
// TEAM PIPELINE SYNC (cross-team conflict detection)
// ================================================================
var _teamPipelineData = []; // pipeline จาก sales members อื่น (ใช้ใน conflict detection)

function syncMainPipelineToShared() {
  if (!SYNC_ENABLED || !CURRENT_USER) return;
  var pipes = [];
  try { pipes = (ST._get('v7_pipeline') || []); } catch(e) {}
  if (!pipes.length) return;
  var dealers = [];
  try { dealers = JSON.parse(localStorage.getItem('v7_dealers') || '[]'); } catch(e) {}
  var dealerMap = {};
  dealers.forEach(function(d) { if (d && d.id) dealerMap[d.id] = d.name || ''; });
  var ownerName = CURRENT_USER.displayName || CURRENT_USER.email || 'Main';
  var colRef = db.collection('teamPipeline');
  pipes.forEach(function(p) {
    if (!p || !p.id) return;
    if (!pipeIsOpen(p)) {
      colRef.doc(p.id).delete().catch(function(e) { console.warn('teamPipeline delete:', e); });
    } else {
      var modelSummary = '';
      var totalQty = 0;
      if (p.items && p.items.length) {
        modelSummary = p.items.map(function(it) { return (it.model || '') + (it.qty > 1 ? ' x' + it.qty : ''); }).filter(Boolean).join(', ');
        p.items.forEach(function(it) { totalQty += Number(it.qty) || 1; });
      } else if (p.model) {
        modelSummary = p.model + (p.modelQty > 1 ? ' x' + p.modelQty : '');
        totalQty = Number(p.modelQty) || 1;
      }
      colRef.doc(p.id).set({
        id: p.id,
        dealerId: p.dealerId || '',
        dealerName: dealerMap[p.dealerId] || '',
        projectName: p.projectName || '',
        rowNo: p.rowNo || '',
        endUserTH: p.endUserTH || '',
        endUserEN: p.endUserEN || '',
        // ✅ เพิ่มไว้ให้ pipeMatchScore() เทียบ "โครงการชนกัน" ข้ามทีมได้แม่นขึ้น — เดิมไม่มี 3 ฟิลด์นี้
        // เลยได้คะแนน agencyMain/agencySub/bidding เป็น 0 เสมอเวลาเทียบกับของทีม (รวม 25% ของสูตร)
        agencyMain: p.agencyMain || '',
        agencySub: p.agencySub || '',
        biddingDate: p.biddingDate || '',
        forecastAmount: Number(p.forecastAmount) || 0,
        status: p.status || 'initial',
        model: modelSummary,
        totalQty: totalQty,
        ownerName: ownerName,
        ownerId: CURRENT_USER.uid,
        ownerType: 'main',
        updatedAt: new Date().toISOString()
      }).catch(function(e) { console.warn('teamPipeline write:', e); });
    }
  });
}

function loadSharedTeamPipeline() {
  if (!SYNC_ENABLED || !CURRENT_USER) return;
  var myUid = CURRENT_USER.uid;
  db.collection('teamPipeline').get().then(function(snapshot) {
    var items = [];
    snapshot.forEach(function(doc) {
      var d = doc.data();
      if (!d || d.ownerId === myUid) return;
      d._isTeam = true;
      d._ownerName = d.ownerName || '';
      d._dealerName = d.dealerName || '';
      items.push(d);
    });
    _teamPipelineData = items;
    console.log('✅ loadSharedTeamPipeline:', items.length, 'items from team');
  }).catch(function(e) { console.warn('loadSharedTeamPipeline error:', e); });
}

function publishTeamConfig(members) {
  if (typeof db === 'undefined' || !SYNC_ENABLED || !CURRENT_USER) return;
  db.collection('teamConfig').doc('main').set({
    mainUid: CURRENT_USER.uid,
    mainName: CURRENT_USER.displayName || CURRENT_USER.email || 'Main',
    members: members || [],
    updatedAt: new Date().toISOString()
  }).catch(function(e) { console.warn('publishTeamConfig error:', e); });
}