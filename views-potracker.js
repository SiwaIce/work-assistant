// ================================================================
// views-potracker.js — PO Tracker: ภาพรวมการติดตาม PO → SO → DO ทั้งหมด (และแยกตาม Dealer)
// อ่านข้อมูลจาก salesOrders/creditRequests/stock ที่มีอยู่แล้วเท่านั้น ไม่มี collection ใหม่ของตัวเอง
// ================================================================

var poTrackerFlt = 'all'; // all | notdone | done
var poTrackerDealerFlt = '';
var poTrackerTypeFlt = ''; // '' | project | runrate — แยก SO โครงการ กับ Run rate
var poTrackerMainTab = 'summary'; // summary | cards — แยก tab สรุปรายการสินค้า กับ การ์ด PO/SO (แสดงเฉพาะตอนเลือก Dealer แล้ว) | reserve1021 — แท็บติดตามการจองคลัง 1021 (แสดงได้ทุกเมื่อ ไม่ต้องเลือก Dealer) | byProduct — แท็บ "📦 ตาม PO / 📋 ตาม SO / 🧰 ตามสินค้า" (ของเดิมในหน้า Dealer มาไว้ตรงนี้ด้วย + โหมดรวมทุก Dealer, เปิดได้ทุกเมื่อไม่ต้องเลือก Dealer ก่อนก็ได้) | duplicates — แท็บตรวจรายการ PO/Invoice ที่น่าสงสัยว่าซ้ำ (ดู _poTrackerDuplicatesHtml)
var poTrackerProductAllDealer = false; // ใช้เฉพาะแท็บ byProduct — false = ดูเฉพาะ Dealer ที่เลือกอยู่ (poTrackerDealerFlt) | true = รวมทุก Dealer
var poTrackerSearch = '';
var poTrackerStatusFlt = ''; // '' = ทุกสถานะ, ไม่งั้นตรงกับ key ใน SO_STATUS
var poTrackerReadyFlt = '';  // '' | ready | notready
var poTrackerCreditFlt = ''; // '' | yes | no
var poTrackerPrpoFlt = '';   // '' | pending | overdue
var poTrackerRestockFlt = ''; // '' | pending | overdue
var poTrackerBackdatedFlt = ''; // '' | pending — SO ที่มีรายการบันทึก "ส่งมอบย้อนหลัง" ค้างรอสต็อกจริง
var poTrackerReserve1021Flt = 'pending'; // pending (ยังไม่ส่ง, default) | delivered (ส่งครบแล้ว) | partial (ส่งบางส่วน — เหลือจองต้องพิจารณาดีดออก) | all
var poTrackerDateFrom = '';  // createdAt >= (YYYY-MM-DD)
var poTrackerDateTo = '';    // createdAt <= (YYYY-MM-DD)
var poTrackerSort = 'newest'; // newest | oldest | amount_desc | amount_asc | dealer | urgent
var poTrackerMoreFlt = false; // เปิด/ปิดแผงตัวกรองเพิ่มเติม
var poTrackerExpandedItems = {}; // soId -> เปิด/ปิดแผงรายการสินค้า (สรุปสไตล์ Pipeline + ปรับยอด Stock ด่วน)
var poTrackerExpandedStockEdit = {}; // soId -> เปิด/ปิดแผงปรับยอด Stock ด่วน (ซ้อนอยู่ในแผงรายการสินค้า ซ่อนไว้โดยปริยายกันรก)
var poTrackerStockSnapshot = {}; // "soId|sku" -> เวลา stockLog ล่าสุดตอนเปิดแผง ใช้เช็ค conflict ก่อนบันทึกทับ
var poTrackerSummarySelectedBuckets = []; // แท็ปสถานะที่เลือกไว้ในแผงสรุปรายการสินค้า — [] = เลือกทุกสถานะ (แท็ป "ทั้งหมด") เลือกได้พร้อมกันหลายแท็ป
var POTRACKER_SUMMARY_VIEWMODE_LS_KEY = 'v7_poTracker_summaryViewMode';
var poTrackerSummaryViewMode = 'product'; // product | so — จัดกลุ่มแผงสรุปรายการสินค้า จำค่าไว้ (localStorage) ต่อเครื่อง ค่าเริ่มต้น "สินค้า" กันพฤติกรรมเดิมเปลี่ยน
try { poTrackerSummaryViewMode = localStorage.getItem(POTRACKER_SUMMARY_VIEWMODE_LS_KEY) || 'product'; } catch (e) {}
var POTRACKER_SUMMARY_COLLAPSED_LS_KEY = 'v7_poTracker_summaryCollapsedSO';
var poTrackerSummaryCollapsedSO = {}; // soId -> พับ/กางอยู่ (เฉพาะโหมดดูตาม SO) ไม่มี key = กางอยู่ (ค่าเริ่มต้น) — จำข้าม session ด้วย localStorage
try { poTrackerSummaryCollapsedSO = JSON.parse(localStorage.getItem(POTRACKER_SUMMARY_COLLAPSED_LS_KEY) || '{}') || {}; } catch (e) { poTrackerSummaryCollapsedSO = {}; }
var poTrackerSummaryMinWaitDays = ''; // '' = ไม่กรอง, ไม่งั้นแสดงเฉพาะ SO ที่รอ >= ค่านี้ (วัน) ในแผงสรุปรายการสินค้า
var poTrackerSummaryExcelExpanded = {}; // key "sku||bucket" -> กางดู SO ย่อยอยู่ไหม (โหมด "ตาราง")
var poTrackerSummaryExcelSelected = {}; // key "sku||bucket" -> ติ๊กเลือกไว้คัดลอกเฉพาะแถวนี้ (โหมด "ตาราง")
var poTrackerExcelRowsCache = []; // รายการแถว (สินค้า+สถานะ) ที่กำลังแสดงในโหมด "ตาราง" ขณะ render ล่าสุด — ใช้ตอนกด copy
var poTrackerSelectMode = false; // โหมดเลือกหลายใบ — ใช้สำหรับปุ่ม "📦 สรุปของพร้อมส่งให้ลูกค้า" (เหมือนหน้า Sales Orders)
var poTrackerSelected = {};
var _poTrackerVisibleIds = [];
var poTrackerViewMode = 'cards'; // cards | table — สลับมุมมองรายการหลัก (แบบเดียวกับหน้า "สินค้าตาม Dealer")
var poTrackerReserveUrgentFlt = ''; // '' | 'yes' — กรองเฉพาะ SO ที่มีรายการจองคลัง 1021/8D01 ใกล้/เลยกำหนด (คลิกจากแถบงานด่วน)
var poTrackerShowFunnel = false; // พับ/กางแผงสรุป "รายการสินค้าตามสถานะ" แบบ funnel (ใหม่ — ค่าเริ่มต้นพับไว้กันหน้ารก)

// 5 สถานะสรุปต่อรายการสินค้า (ใช้ในแผงสรุปตามบริษัท และหน้าแยก Dealer) — เรียงตามลำดับที่ควรแสดง
var POTRACKER_ITEM_BUCKETS = [
  { key: 'not_sent',        label: 'ยังไม่ส่ง',   icon: '⬜', color: '#94a3b8' },
  { key: 'pending_prpo',    label: 'รอ PR/PO',    icon: '🛒', color: '#ef4444' },
  { key: 'pending_restock', label: 'รอของเข้า',   icon: '⏳', color: '#d97706' },
  { key: 'reserved',        label: 'จอง',         icon: '📌', color: '#f59e0b' },
  { key: 'ready',           label: 'พร้อมส่ง',    icon: '📦', color: '#3b82f6' },
  { key: 'shipped',         label: 'ส่งแล้ว',     icon: '✅', color: '#22c55e' }
];

// จัดรายการสินค้า 1 ชิ้นเข้า 1 ใน 5 bucket ด้านบน — ใช้ข้อมูลเดียวกับ _poTrackerItemRemark/_soSummaryItemStatusInfo
// แต่บีบให้เหลือ key คงที่ 5 ค่า เพื่อเอาไปกรุ๊ปและนับจำนวนได้ (ต่างจากสองฟังก์ชันนั้นที่ทำข้อความอธิบายอย่างเดียว)
function _poTrackerItemBucket(it, so) {
  var qty = Number(it.qty) || 0;
  var info = (it.sku && typeof stockSOItemReadyInfo === 'function') ? stockSOItemReadyInfo(it.sku, qty, so) : null;
  if (info) {
    if (qty > 0 && info.deliveredForThisSO >= qty) return 'shipped';
    // จองคลังจริงครบจำนวนแล้ว (หรือรวมกับส่งไปแล้วครบ) ถือว่า "จอง" เต็มรายการ — แต่ถ้าจองจริงมาแค่บางส่วน
    // (partial lock) ส่วนที่เหลือยังต้องไปต่อตาม sourceType ที่ประกาศไว้ (เช่น pr_po) ไม่งั้น PO Tracker จะไม่เห็นว่า
    // ยังต้องเปิด PR/PO เพิ่มสำหรับส่วนที่เหลือ เพราะถูกจัดเป็น "จอง" เต็มๆไปแล้วทั้งที่จองจริงแค่บางส่วน
    if (info.bookedForThisSO > 0 && (info.bookedForThisSO + info.deliveredForThisSO) >= qty) return 'reserved';
    // สต็อกจริงพอส่งครบแล้ว (ไม่ขาด — shortfall===0 จาก stockSOItemReadyInfo) ถือว่า "พร้อมส่ง" เสมอ แม้ sourceType
    // จะยังค้างเป็น pr_po/restock/reserve_1021 ฯลฯ อยู่ก็ตาม (เช่น ของเข้าคลังจริงแล้วแต่ยังไม่ได้กดเปลี่ยนสถานะที่ตั้งเอง)
    // ต้องเช็คก่อนเช็ค sourceType ด้านล่าง ไม่งั้น PO Tracker จะค้างโชว์ "รอ PR/PO" ทั้งที่ของเข้าสต็อกจริงแล้ว —
    // คลังจริงคือ source of truth ชนะสถานะที่ประกาศเองเสมอ (เหมือนเช็ค bookedForThisSO ด้านบน)
    if (qty > 0 && info.shortfall === 0) return 'ready';
  }
  if (it.sourceType === 'pr_po') return 'pending_prpo';
  if (it.sourceType === 'restock') return 'pending_restock';
  if (_soIsReserveSrc(it.sourceType)) return 'reserved';
  if (it.sourceType === 'central_wh') return 'ready';
  return 'not_sent';
}

// รายการสินค้าที่ต้อง PR/PO เพิ่ม หรือจองจากคลังยังไม่ครบ ใช้สรุป remark ต่อรายการ (คล้าย mockup เดิม)
function _poTrackerItemRemark(it, so) {
  var qty = Number(it.qty) || 0;
  // จองคลังจริงมาแล้วบางส่วน (partial lock, ดู _soItemRowHtml) — ฟิลด์ sourceType/prpo/restock ด้านล่างอธิบาย
  // แค่ "ส่วนที่เหลือ" ไม่ใช่ทั้งรายการ ต้องโชว์จำนวนที่เหลือจริง + บอกไว้ว่าจองคลังแล้วกี่ชิ้น ไม่งั้นจะดูเหมือน
  // ต้อง PR/PO ทั้ง qty ทั้งที่จริงจองคลังไปแล้วส่วนหนึ่ง
  var info = (it.sku && typeof stockSOItemReadyInfo === 'function') ? stockSOItemReadyInfo(it.sku, qty, so) : null;
  var bookedNote = (info && info.bookedForThisSO > 0 && info.bookedForThisSO < qty) ? ' (จองคลังแล้ว ' + info.bookedForThisSO + '/' + qty + ' ชิ้น)' : '';
  var remQty = (info && info.bookedForThisSO > 0) ? Math.max(0, qty - info.bookedForThisSO - info.deliveredForThisSO) : qty;
  if (info && qty > 0 && info.deliveredForThisSO >= qty) return '✅ ส่งแล้ว';
  // สต็อกจริงพอส่งครบแล้ว (ไม่ขาด) ถือว่า "พร้อมส่ง" เสมอ ชนะสถานะ PR/PO/รอของเข้า/จองคลังที่ประกาศเองไว้ค้าง
  // เหมือน _poTrackerItemBucket ด้านบน (ของเข้าคลังจริงแล้วไม่ควรขึ้น remark "รอ PR/PO" ค้างต่อ)
  if (info && qty > 0 && info.shortfall === 0) return '✅ พร้อมส่ง';
  if (it.sourceType === 'pr_po') {
    var bits = ['🛒 PR/PO ' + remQty + ' ชิ้น' + bookedNote];
    var stLabel = (typeof _soPrpoStatusLabel === 'function') ? _soPrpoStatusLabel(it) : (it.prpoStatus || '');
    if (stLabel) bits.push(stLabel);
    if (it.prpoExpectedDate) bits.push('คาดว่าได้ ' + fD(it.prpoExpectedDate));
    return bits.join(' — ');
  }
  if (it.sourceType === 'restock') {
    var rbits = ['⏳ รอของเข้า (Run rate) ' + remQty + ' ชิ้น' + bookedNote];
    if (it.restockExpectedDate) rbits.push('คาดว่าเข้า stock ' + fD(it.restockExpectedDate));
    return rbits.join(' — ');
  }
  if (_soIsReserveSrc(it.sourceType)) {
    var remLoc = _soLocForSrc(it.sourceType) || '1021';
    var remIcon = remLoc === '1021' ? '📌' : (remLoc === '8D01' ? '🧳' : '📦');
    return remIcon + ' จองคลัง ' + remLoc + ' ' + remQty + ' ชิ้น' + bookedNote;
  }
  if (it.sourceType === 'central_wh') return '🏢 ส่งจากคลังกลาง';
  // ยังไม่ระบุ sourceType (หรือระบุไว้แต่ของยังไม่พร้อมตามที่เช็คไปแล้วด้านบน) — fallback ไปดูความพร้อมส่งจริงจากสต็อก
  if (info && info.shortfall > 0) return '⚠️ ขาดอีก ' + info.shortfall + ' ชิ้น';
  return '—';
}

// ลำดับความสำคัญของ bucket เวลาต้องเรียงให้รายการที่พร้อมส่ง/ส่งแล้วขึ้นก่อน (ใช้ตอน export Excel ชีต Dealer)
var POTRACKER_BUCKET_SORT_PRIORITY = { shipped: 0, ready: 1, reserved: 2, pending_restock: 3, pending_prpo: 4, not_sent: 5 };

// ข้อมูลความพร้อมส่งของ 1 รายการ สำหรับ export Excel — ใช้ bucket เดียวกับหน้าจอ (_poTrackerItemBucket) และดึงจำนวน/วันที่จาก stockSOItemReadyInfo
function _poTrackerItemReadinessForExport(it, so) {
  var qty = Number(it.qty) || 0;
  var bucket = _poTrackerItemBucket(it, so);
  var b = _poTrackerBucketInfo(bucket);
  var info = (it.sku && typeof stockSOItemReadyInfo === 'function') ? stockSOItemReadyInfo(it.sku, qty, so) : null;
  var delivered = info ? info.deliveredForThisSO : 0;
  var remainingQty = Math.max(0, qty - delivered);
  var readyNowQty = info ? Math.min(remainingQty, info.bookedForThisSO) : 0;
  var shortageQty = info ? info.shortfall : remainingQty;
  var canAcceptFirst = (bucket === 'ready' || bucket === 'shipped');
  return {
    bucket: bucket,
    statusLabel: b.icon + ' ' + b.label,
    canAcceptFirst: canAcceptFirst ? '✅ รับก่อนได้' : '',
    readyNowQty: readyNowQty,
    shortageQty: shortageQty,
    waitUntilDate: (info && info.bookingExpiryDate) ? fD(info.bookingExpiryDate) : ''
  };
}

function _poTrackerSOTotal(s) {
  // ใช้ soComputeTotal (views-so.js) กันมูลค่าของที่ส่งไปแล้วถูกตีราคาใหม่ผิดๆ ถ้ามีการแก้ราคาใน SO หลังส่งไปแล้วบางส่วน
  if (typeof soComputeTotal === 'function') return soComputeTotal(s);
  return (s.items || []).reduce(function(sum, it) { return sum + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0); }, 0);
}

// ตัวเรียงลำดับกลาง ใช้ร่วมกันทั้งมุมมองการ์ด/ตาราง และแท็บสรุปรายการสินค้าตอนเลือก Dealer —
// เดิมแท็บสรุปไม่ได้เรียกฟังก์ชันนี้เลย ทำให้เลือก "ใหม่สุด"/"เก่าสุด" ฯลฯ จากตัวกรองด้านบนแล้วไม่มีผลกับแท็บสรุป
function _poTrackerSortRows(rowsArr) {
  rowsArr.sort(function(a, b) {
    if (poTrackerSort === 'oldest') return (a.so.createdAt || '').localeCompare(b.so.createdAt || '');
    if (poTrackerSort === 'urgent') return (a.so.customerPODate || a.so.createdAt || '').localeCompare(b.so.customerPODate || b.so.createdAt || '');
    if (poTrackerSort === 'amount_desc') return b.total - a.total;
    if (poTrackerSort === 'amount_asc') return a.total - b.total;
    if (poTrackerSort === 'dealer') return (a.so.dealerName || '').localeCompare(b.so.dealerName || '');
    return (b.so.createdAt || '').localeCompare(a.so.createdAt || ''); // newest (ค่าเริ่มต้น)
  });
  return rowsArr;
}

function _poTrackerBuildRow(s) {
  var readiness = soComputeReadiness(s);
  var credit = creditRequestOpenForSO(s.id);
  var total = _poTrackerSOTotal(s);
  // ใช้ _poTrackerItemBucket เดียวกับที่แผงสรุปรายการสินค้าใช้ (ไม่ใช่แค่ sourceType ดิบ) กันป้าย/ตัวกรอง "รอ PR/PO"
  // บนการ์ดหลักโชว์ไม่ตรงกับรายละเอียดตอนกางออกดู เช่น ของที่ถูก PR/PO มาแล้วและจองคลังครบแล้วไม่ควรนับว่า "รอ" อีก
  var pendingPRPO = (s.items || []).filter(function(it) { return _poTrackerItemBucket(it, s) === 'pending_prpo'; }).length;
  var pendingRestock = (s.items || []).filter(function(it) { return _poTrackerItemBucket(it, s) === 'pending_restock'; }).length;
  // เลยกำหนดที่คาดว่าจะได้ของ (PR/PO) หรือของเข้า (restock) — ไม่มีการแจ้งเตือนแบบนี้มาก่อน ต่างจากแท็บจองคลัง 1021 ที่มีตัวนับวันหมดเขตอยู่แล้ว
  var prpoOverdue = (s.items || []).filter(function(it) {
    return _poTrackerItemBucket(it, s) === 'pending_prpo' && it.prpoExpectedDate && it.prpoExpectedDate < _td();
  }).length;
  var restockOverdue = (s.items || []).filter(function(it) {
    return _poTrackerItemBucket(it, s) === 'pending_restock' && it.restockExpectedDate && it.restockExpectedDate < _td();
  }).length;
  // รายการที่จองคลัง (1021/8D01) ใกล้หมดเขต (<=2 วัน) หรือเลยกำหนดแล้ว — เดิมเห็นได้แค่ตอนสลับไปแท็บ "จองคลัง 1021" เท่านั้น
  var reserveUrgent = (s.items || []).filter(function(it) {
    if (!_soIsReserveSrc(it.sourceType)) return false;
    if (!it.sku || typeof stockSOItemReadyInfo !== 'function') return false;
    var info = stockSOItemReadyInfo(it.sku, Number(it.qty) || 0, s);
    if (!info || !info.bookingExpiryDate) return false;
    var days = _poTrackerReserve1021Days(info.bookingExpiryDate);
    return days !== null && days <= 2;
  }).length;
  // ชิ้นที่บันทึก "ส่งมอบย้อนหลัง" ไว้ (stockDeliverSOItemBackdated) — ของยังไม่เข้าสต็อกจริง รอกระทบยอดจริงเมื่อ PR/PO เข้า
  // เดิมไม่มีที่ไหนในแอปโชว์รายการนี้เลยหลังบันทึกแล้ว ทำให้ตามคืนทีหลังว่า SO ไหนยังค้างของจริงอยู่ยาก
  var backdatedQty = 0;
  (s.items || []).forEach(function(it) {
    if (!it.sku || typeof stockGetLots !== 'function') return;
    stockGetLots(it.sku).forEach(function(lot) {
      if (lot.backdated && lot.soId === s.id) backdatedQty += Number(lot.qty) || 0;
    });
  });
  return {
    so: s,
    total: total,
    readiness: readiness,
    credit: credit,
    pendingPRPO: pendingPRPO,
    pendingRestock: pendingRestock,
    prpoOverdue: prpoOverdue,
    restockOverdue: restockOverdue,
    reserveUrgent: reserveUrgent,
    backdatedQty: backdatedQty,
    done: _soIsDone(s.status)
  };
}

// หาหมวดหมู่สินค้าของรายการ 1 ชิ้นในแผงสรุป — ดึงจาก products.js ถ้ามี sku ตรงกับสินค้าที่ลงทะเบียนไว้
// ไม่เจอก็เดาจากชื่อรุ่นแบบเดียวกับ heuristic ที่ใช้ตอน import สินค้า (ดู products.js บรรทัด ~1047)
function _poTrackerItemCategory(it) {
  if (it.sku && typeof getProductBySku === 'function') {
    var p = getProductBySku(it.sku);
    if (p && p.category) return p.category;
  }
  var n = (it.model || '').toLowerCase();
  if (n.indexOf('matrice') !== -1 || n.indexOf('mavic') !== -1 || n.indexOf('dock') !== -1) return 'drone';
  if (n.indexOf('zenmuse') !== -1 || n.indexOf('speaker') !== -1) return 'payload';
  if (n.indexOf('battery') !== -1) return 'battery';
  if (n.indexOf('charger') !== -1 || n.indexOf('propeller') !== -1 || n.indexOf('station') !== -1 || n.indexOf('rtk') !== -1 || n.indexOf('adapter') !== -1) return 'charger';
  if (n.indexOf('flighthub') !== -1 || n.indexOf('terra') !== -1) return 'software';
  if (n.indexOf('warranty') !== -1 || n.indexOf('service') !== -1 || n.indexOf('staffing') !== -1) return 'service';
  return 'other';
}

// จำนวนวันที่ลูกค้ารอมาแล้ว นับจากวันที่ PO ลูกค้าก่อน (จุดที่ลูกค้าเริ่มรอจริง) ไม่มีก็ fallback เป็นวันสร้าง SO
function _poTrackerSoWaitDays(so) {
  var ref = so.customerPODate || so.createdAt;
  return ref ? (_poTrackerDaysSince(ref) || 0) : 0;
}
function _poTrackerSoWaitColor(days) {
  return days >= 14 ? '#ef4444' : (days >= 7 ? '#f59e0b' : '#22c55e');
}
function _poTrackerWaitBadgeHtml(so) {
  var days = _poTrackerSoWaitDays(so);
  var color = _poTrackerSoWaitColor(days);
  var icon = days >= 14 ? '🔥' : (days >= 7 ? '⏳' : '🕐');
  var title = [so.customerPODate ? 'PO ลูกค้า ' + fD(so.customerPODate) : '', so.createdAt ? 'สร้าง SO ' + fD(so.createdAt) : ''].filter(Boolean).join(' · ');
  return '<span title="' + sanitize(title) + '" style="font-size:10px;font-weight:700;color:' + color + ';background:' + color + '1f;border-radius:6px;padding:2px 7px;white-space:nowrap">' + icon + ' รอ ' + days + ' วัน</span>';
}
function _poTrackerDateLineHtml(so) {
  var bits = [];
  if (so.customerPODate) bits.push('PO ลูกค้า ' + fD(so.customerPODate));
  if (so.createdAt) bits.push('สร้าง SO ' + fD(so.createdAt));
  return bits.length ? '<div style="font-size:10px;color:var(--text3,var(--text2));margin-top:1px">' + bits.join(' · ') + '</div>' : '';
}
function _poTrackerSoLinksHtml(so) {
  var html = '<a href="#" onclick="go(\'soDetail\',{soId:\'' + so.id + '\'});return false" style="font-size:11px;color:var(--accent)">📋 ' + sanitize(so.soNumber || so.customerPO || '-') + '</a>';
  if (so.pipelineId) html += ' <a href="#" onclick="go(\'pipeDetail\',{pipeId:\'' + so.pipelineId + '\'});return false" style="font-size:11px;color:var(--accent)">📋 Pipeline</a>';
  if (so.quotationId) html += ' <a href="#" onclick="editQuotation(\'' + so.quotationId + '\');return false" style="font-size:11px;color:var(--accent)">💰 Quotation</a>';
  return html;
}
// ป้าย Project/Run rate บนการ์ด PO/SO — ดูง่ายว่า SO ใบนี้เป็นโครงการหรือถัง Run rate พร้อมเลข Project ID (ถ้ามี)
function _poTrackerTypeBadgeHtml(s) {
  var type = s.type || (s.runrateId ? 'runrate' : 'project');
  var pid = (typeof _soDisplayProjectId === 'function' ? _soDisplayProjectId(s) : (s.projectId || s.runrateProjectId || ''));
  var isProject = type === 'project';
  var label = (isProject ? '📋 Project' : '🏪 Run rate') + (pid ? ' · ' + sanitize(pid) : '');
  var color = isProject ? '#2563eb' : '#f59e0b';
  return '<span style="display:inline-block;margin-top:3px;font-size:10px;font-weight:700;color:' + color + ';background:' + color + '1f;border-radius:6px;padding:2px 7px;white-space:nowrap">' + label + '</span>';
}

// ป้ายเลข Invoice + ปุ่ม copy — ใช้ร่วมกันทุกมุมมอง (PO/SO Cards, ตาราง, ตาม PO, ตาม SO) ดึงจากทุกรอบส่งมอบ (shipments[])
// ไม่ใช่แค่ s.invoiceNumber ตัวเดียว เพราะ 1 SO อาจมีหลายรอบส่ง/หลายเลข Invoice (ดู [[so-header-multi-invoice-fix-2026-11-04]])
function _poTrackerInvoiceNumbers(so) {
  var rounds = (typeof _soMigrateLegacyShipment === 'function') ? _soMigrateLegacyShipment(so) : (so.invoiceNumber ? [{ invoiceNumber: so.invoiceNumber }] : []);
  return rounds.filter(function(r) { return r.invoiceNumber; }).map(function(r) { return r.invoiceNumber; });
}
function _poTrackerInvoiceBadgeHtml(so) {
  var nums = _poTrackerInvoiceNumbers(so);
  if (!nums.length) return '';
  var txt = nums.length > 1 ? ('×' + nums.length) : sanitize(nums[0]);
  var title = nums.length > 1 ? ' title="' + sanitize(nums.join(', ')) + '"' : '';
  var copyVal = nums.join(', ');
  return '<span' + title + ' style="display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:8px;background:rgba(13,148,136,.12);color:#0d9488;white-space:nowrap">🧾 Invoice ' + txt +
    '<button onclick="event.stopPropagation();copyToClip(' + jsArg(copyVal) + ')" title="คัดลอกเลข Invoice" style="all:unset;cursor:pointer;line-height:1;font-size:11px">📋</button></span>';
}

function _poTrackerBucketInfo(key) {
  for (var i = 0; i < POTRACKER_ITEM_BUCKETS.length; i++) if (POTRACKER_ITEM_BUCKETS[i].key === key) return POTRACKER_ITEM_BUCKETS[i];
  return POTRACKER_ITEM_BUCKETS[0];
}

// แถวสินค้าปกติ — อยู่สถานะเดียว SO เดียว
function _poTrackerSimpleRowHtml(sg) {
  var p = sg.parts[0];
  var html = '<div data-potrk-bk="' + p.bucket + '" style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 10px;border-radius:7px;background:var(--bg2);margin-bottom:5px;flex-wrap:wrap">';
  html += '<div style="min-width:0">';
  html += '<div style="font-size:12px;font-weight:600">' + sanitize(sg.name) + (sg.sku ? ' <span style="font-weight:400;color:var(--text3,var(--text2));font-size:10px">' + sanitize(sg.sku) + '</span>' : '') + '</div>';
  html += _poTrackerDateLineHtml(sg.so);
  html += '</div>';
  html += '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end">';
  html += '<span style="font-weight:700;font-size:11px;background:var(--card,var(--bg));border:1px solid var(--border);border-radius:6px;padding:3px 8px;min-width:36px;text-align:center">×' + p.qty + '</span>';
  html += _poTrackerWaitBadgeHtml(sg.so);
  html += _poTrackerSoLinksHtml(sg.so);
  html += '</div></div>';
  return html;
}

// สินค้าที่ถูกแบ่งส่งหลายสถานะในใบเดียวกัน — แท่ง progress ตามสัดส่วนจริง + ชิปสรุปทีละสถานะ
function _poTrackerSplitRowHtml(sg, selectedBuckets) {
  var bks = sg.parts.map(function(p) { return p.bucket; }).join(' ');
  var html = '<div data-potrk-bk="' + bks + '" style="padding:8px 10px;border-radius:7px;background:var(--bg2);margin-bottom:5px">';
  html += '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap">';
  html += '<div style="min-width:0"><div style="font-size:12px;font-weight:600">' + sanitize(sg.name) + (sg.sku ? ' <span style="font-weight:400;color:var(--text3,var(--text2));font-size:10px">' + sanitize(sg.sku) + '</span>' : '') + '</div>' + _poTrackerDateLineHtml(sg.so) + '</div>';
  html += '<div style="font-size:10px;color:var(--text3,var(--text2));font-weight:600;white-space:nowrap">รวม ' + sg.total + ' ชิ้น</div>';
  html += '</div>';
  html += '<div style="display:flex;width:100%;height:6px;border-radius:999px;overflow:hidden;background:var(--card,var(--bg));margin:6px 0">';
  sg.parts.forEach(function(p) {
    var b = _poTrackerBucketInfo(p.bucket);
    var pct = (p.qty / sg.total * 100).toFixed(2);
    var op = selectedBuckets.indexOf(p.bucket) !== -1 ? '1' : '.25';
    html += '<div style="width:' + pct + '%;background:' + b.color + ';opacity:' + op + '" title="' + b.label + ' ' + p.qty + '"></div>';
  });
  html += '</div>';
  html += '<div style="display:flex;gap:7px;flex-wrap:wrap">';
  sg.parts.forEach(function(p) {
    var b = _poTrackerBucketInfo(p.bucket);
    var op = selectedBuckets.indexOf(p.bucket) !== -1 ? '1' : '.35';
    html += '<span style="font-size:10px;font-weight:600;color:' + b.color + ';opacity:' + op + '">' + b.icon + ' ' + b.label + ' ' + p.qty + '/' + sg.total + '</span>';
  });
  html += '</div>';
  html += '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px">' + _poTrackerWaitBadgeHtml(sg.so) + _poTrackerSoLinksHtml(sg.so) + '</div>';
  html += '</div>';
  return html;
}

// สินค้าตัวเดียวกันแต่มาจากหลาย SO คนละใบ — ชื่อขึ้นครั้งเดียวบนหัวการ์ด แตกเป็นบรรทัดย่อยทีละ SO
// (เรียงใบที่ลูกค้ารอนานสุดขึ้นก่อน) กันสับสนกับ "แบ่งส่งในใบเดียว" ของ _poTrackerSplitRowHtml ด้านบน
function _poTrackerClusterRowHtml(c, selectedBuckets) {
  var html = '<div style="border-radius:7px;background:var(--bg2);margin-bottom:5px;overflow:hidden">';
  html += '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;padding:6px 10px;background:var(--card,var(--bg));border-bottom:1px solid var(--border)">';
  html += '<div style="font-size:12px;font-weight:600">' + sanitize(c.name) + (c.sku ? ' <span style="font-weight:400;color:var(--text3,var(--text2));font-size:10px">' + sanitize(c.sku) + '</span>' : '') + '</div>';
  html += '<div style="display:flex;gap:6px;align-items:center;white-space:nowrap">';
  html += '<span style="font-size:10px;font-weight:700;color:var(--text3,var(--text2));border:1px solid var(--border);border-radius:5px;padding:1px 6px">' + c.soGroups.length + ' SO</span>';
  html += '<span style="font-size:10px;color:var(--text3,var(--text2));font-weight:600">รวม ' + c.total + ' ชิ้น</span>';
  html += '</div></div>';
  var ordered = c.soGroups.slice().sort(function(a, b) { return _poTrackerSoWaitDays(b.so) - _poTrackerSoWaitDays(a.so); });
  ordered.forEach(function(sg, i) {
    var bks = sg.parts.map(function(p) { return p.bucket; }).join(' ');
    html += '<div data-potrk-bk="' + bks + '" style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 10px;flex-wrap:wrap;' + (i > 0 ? 'border-top:1px solid var(--border-light,var(--border))' : '') + '">';
    html += '<div style="min-width:0">' + _poTrackerSoLinksHtml(sg.so) + _poTrackerDateLineHtml(sg.so) + '</div>';
    html += '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end">';
    sg.parts.forEach(function(p) {
      var b = _poTrackerBucketInfo(p.bucket);
      var op = selectedBuckets.indexOf(p.bucket) !== -1 ? '1' : '.35';
      html += '<span style="font-size:10px;font-weight:600;color:' + b.color + ';opacity:' + op + '">' + b.icon + ' ' + (sg.parts.length > 1 ? p.qty : b.label) + '</span>';
    });
    html += '<span style="font-weight:700;font-size:11px;background:var(--card,var(--bg));border:1px solid var(--border);border-radius:6px;padding:3px 8px;min-width:30px;text-align:center">×' + sg.total + '</span>';
    html += _poTrackerWaitBadgeHtml(sg.so);
    html += '</div></div>';
  });
  html += '</div>';
  return html;
}

// แท็บ "📦 ตาม PO ลูกค้า / 📋 ตาม SO / 🧰 ตามสินค้า" ของ PO Tracker — เอา 3 มุมมองของหน้า Dealer
// (dealerARSummaryTab ใน views-dealer.js, เรนเดอร์จริงใน _csRenderByPO/_csRenderBySO/_csRenderByProduct ที่
// views-customersummary.js) มาไว้ตรงนี้ด้วย ไม่ต้องออกไปหน้า Dealer ใช้ฟังก์ชันชุดเดียวกับหน้า Dealer ไม่ได้
// เขียนซ้ำ (ของเดิมในหน้า Dealer ไม่ถูกแตะ ยังทำงานเหมือนเดิมทุกอย่าง) ใช้ตัวแปร view mode เดียวกับหน้า Dealer
// (csViewMode) และตัวกรองค้นหา/ยังไม่ส่ง-ส่งแล้ว/หมวดสินค้า (csSearch/csDeliveryFlt/csCatFilter) ร่วมกันด้วย
// เพื่อให้พฤติกรรมคุ้นเคยเหมือนเดิม — เรียกได้ทั้งตอนเลือก Dealer แล้ว (ดู Dealer นั้น หรือสลับไปรวมทุก Dealer
// ก็ได้) และตอนไม่ได้เลือก Dealer เลย (บังคับเป็นโหมดรวมทุก Dealer เสมอ เพราะไม่มี Dealer ให้เจาะจงดู)
function _poTrackerByItemHtml(dealerName) {
  var h = '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">' +
    '<button class="btn bsm ' + (csViewMode === 'po' ? 'bp' : 'bo') + '" onclick="csViewMode=\'po\';render()">📦 ตาม PO ลูกค้า</button>' +
    '<button class="btn bsm ' + (csViewMode === 'so' ? 'bp' : 'bo') + '" onclick="csViewMode=\'so\';render()">📋 ตาม SO</button>' +
    '<button class="btn bsm ' + (csViewMode === 'product' ? 'bp' : 'bo') + '" onclick="csViewMode=\'product\';render()">🧰 ตามสินค้า</button>' +
    '</div>';

  var allDealer = !dealerName || poTrackerProductAllDealer;
  if (dealerName) {
    h += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">' +
      '<button class="btn bsm ' + (!poTrackerProductAllDealer ? 'bp' : 'bo') + '" onclick="poTrackerProductAllDealer=false;render()">👤 Dealer นี้</button>' +
      '<button class="btn bsm ' + (poTrackerProductAllDealer ? 'bp' : 'bo') + '" onclick="poTrackerProductAllDealer=true;render()">🏭 ดูรวมทุก Dealer</button>' +
      '</div>';
  }

  if (allDealer) {
    // _csRenderFilterBar ต้องมี st.poGroups/st.sos ไว้คำนวณชิปเดือน PO (ดู _csAvailableMonths) แต่โหมดนี้ไม่ได้
    // เจาะจง Dealer เดียว รวม poGroups/sos จากทุก Dealer เข้า st ปลอมๆ ไว้ใช้แค่กับแถบ filter นี้
    var allSt = { poGroups: [], sos: [] };
    ST.getAll('dealers').forEach(function(d) {
      var dst = _csDealerStats(d);
      allSt.poGroups = allSt.poGroups.concat(dst.poGroups);
      allSt.sos = allSt.sos.concat(dst.sos);
    });
    h += _csRenderFilterBar(allSt);
    if (csViewMode === 'po') return h + _csAllDealersPOHtml();
    if (csViewMode === 'so') return h + _csAllDealersSOHtml();
    return h + _csAllDealersProductHtml();
  }

  var dealerRec = ST.getAll('dealers').filter(function(dl) { return dl.name === dealerName; })[0];
  if (!dealerRec) {
    return h + '<div style="color:var(--text2);font-size:13px">ไม่พบ Dealer "' + sanitize(dealerName) + '" ในรายชื่อ Dealer ของระบบ (ชื่ออาจไม่ตรงกัน) — ลองดูโหมด "ดูรวมทุก Dealer" แทน</div>';
  }
  var st = _csDealerStats(dealerRec);
  if (!st.sos.length) return h + '<div style="color:var(--text2);font-size:13px">Dealer นี้ยังไม่มี Sales Order</div>';
  h += _csRenderFilterBar(st);
  if (csViewMode === 'po') return h + _csRenderByPO(dealerRec, st);
  if (csViewMode === 'so') return h + _csRenderBySO(dealerRec, st);
  return h + _csRenderByProduct(dealerRec, st);
}

// แผงสรุปรายการสินค้าของ Dealer ที่กำลังกรองอยู่ — แบ่งแท็ปตามสถานะ (เลือกได้พร้อมกันหลายแท็ป) แล้วจัดกลุ่มตามหมวดหมู่สินค้า
// สินค้าที่แบ่งส่งหลายสถานะในใบเดียวกันจะโชว์เป็น progress bar ส่วนสินค้าเดียวกันที่มาจากหลาย SO จะรวมหัวข้อเดียวแล้วแตกเป็น
// บรรทัดย่อยทีละ SO เรียงตามจำนวนวันที่ลูกค้ารอมากสุดก่อน จะได้รู้ว่าต้องเร่งติดตามรายการไหนก่อน
function _poTrackerCompanySummaryHtml(dealerName, dealerRows) {
  var sq = (poTrackerSearch || '').trim().toLowerCase();
  var minWait = Number(poTrackerSummaryMinWaitDays) || 0;
  var flat = [];
  dealerRows.forEach(function(r) {
    if (minWait && _poTrackerSoWaitDays(r.so) < minWait) return;
    (r.so.items || []).forEach(function(it) {
      if (sq && !_poTrackerSummaryItemMatchesSearch(it, r.so, sq)) return;
      flat.push({ it: it, so: r.so, bucket: _poTrackerItemBucket(it, r.so) });
    });
  });

  // ชั้นที่ 1: รวมตาม SO + sku/model เดียวกัน เผื่อสินค้าชิ้นเดียวกันถูกแบ่งเข้าหลายสถานะในใบเดียว
  var soMap = {}, soOrder = [];
  flat.forEach(function(x) {
    var key = x.so.id + '|' + (x.it.sku || x.it.model);
    if (!soMap[key]) {
      soMap[key] = { name: x.it.model || x.it.sku || '-', sku: x.it.sku || '', cat: _poTrackerItemCategory(x.it), so: x.so, parts: [], total: 0 };
      soOrder.push(key);
    }
    soMap[key].parts.push({ bucket: x.bucket, qty: Number(x.it.qty) || 0 });
    soMap[key].total += Number(x.it.qty) || 0;
  });
  var soGroups = soOrder.map(function(k) { return soMap[k]; });

  var allKeys = POTRACKER_ITEM_BUCKETS.map(function(b) { return b.key; });
  var selectedBuckets = (poTrackerSummarySelectedBuckets && poTrackerSummarySelectedBuckets.length) ? poTrackerSummarySelectedBuckets : allKeys;
  var allActive = selectedBuckets.length === allKeys.length;

  var html = '<div class="card" style="margin-bottom:10px;padding:14px">';
  html += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">';
  html += '<div style="font-weight:600">📊 สรุปรายการสินค้า — ' + sanitize(dealerName) + '</div>';
  html += '<div style="display:flex;gap:4px;align-items:center;font-size:11px;color:var(--text2)">';
  html += 'จัดกลุ่มตาม:';
  html += ' <button class="btn bsm ' + (poTrackerSummaryViewMode === 'product' ? 'bp' : 'bo') + '" onclick="poTrackerSetSummaryViewMode(\'product\')">สินค้า</button>';
  html += ' <button class="btn bsm ' + (poTrackerSummaryViewMode === 'so' ? 'bp' : 'bo') + '" onclick="poTrackerSetSummaryViewMode(\'so\')">SO</button>';
  html += ' <button class="btn bsm ' + (poTrackerSummaryViewMode === 'excel' ? 'bp' : 'bo') + '" onclick="poTrackerSetSummaryViewMode(\'excel\')" title="ตารางเรียบ ๆ แบบ Excel: สินค้า/จำนวน/สถานะ กางดู SO ย่อยได้ คัดลอกวาง Excel ได้ตรง ๆ">📋 ตาราง</button>';
  html += '</div></div>';

  html += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">';
  html += '<button class="btn bsm ' + (allActive ? 'bp' : 'bo') + '" onclick="poTrackerSummarySelectedBuckets=[];render()">ทั้งหมด (' + flat.length + ')</button>';
  POTRACKER_ITEM_BUCKETS.forEach(function(b) {
    var cnt = flat.filter(function(x) { return x.bucket === b.key; }).length;
    var active = selectedBuckets.indexOf(b.key) !== -1;
    html += '<button class="btn bsm ' + (active ? 'bp' : 'bo') + '" ' + (active ? 'style="background:' + b.color + ';border-color:' + b.color + '"' : '') +
      ' onclick="poTrackerToggleSummaryBucketAndScroll(\'' + b.key + '\')">' + b.icon + ' ' + b.label + ' (' + cnt + ')</button>';
  });
  html += '</div>';
  if (!allActive) html += '<div style="font-size:11px;color:var(--text2);margin-bottom:8px">กำลังดู ' + selectedBuckets.length + ' สถานะพร้อมกัน — กด "ทั้งหมด" เพื่อล้างตัวกรอง — กดชิปสถานะเดิมซ้ำเพื่อเลื่อนไปหารายการนั้น</div>';

  html += '<div style="display:flex;gap:6px;align-items:center;margin-bottom:10px">';
  html += '<label class="lbl" style="margin:0;font-size:11px;color:var(--text2)">แสดงเฉพาะ SO ที่รอเกิน</label>';
  html += '<input type="number" min="0" class="inp bsm" style="width:60px" value="' + sanitize(String(poTrackerSummaryMinWaitDays || '')) + '" placeholder="0" oninput="poTrackerSummaryMinWaitDays=this.value;render()">';
  html += '<label class="lbl" style="margin:0;font-size:11px;color:var(--text2)">วัน</label>';
  if (poTrackerSummaryMinWaitDays) html += '<button class="btn bsm bo" onclick="poTrackerSummaryMinWaitDays=\'\';render()">✕ ล้าง</button>';
  html += '</div>';

  if (!flat.length) {
    var emptyMsg = sq ? ('ไม่พบรายการสินค้าที่ตรงกับ "' + sanitize(sq) + '"') : 'ไม่มีรายการสินค้าตรงเงื่อนไข';
    html += '<div style="font-size:12px;color:var(--text2)">' + emptyMsg + '</div></div>';
    return html;
  }

  html += (poTrackerSummaryViewMode === 'so')
    ? _poTrackerSummaryBySOHtml(soGroups, selectedBuckets)
    : (poTrackerSummaryViewMode === 'excel')
    ? _poTrackerSummaryExcelHtml(soGroups, selectedBuckets)
    : _poTrackerSummaryByProductHtml(soGroups, selectedBuckets);

  html += '</div>';
  return html;
}

// เทียบ 1 รายการสินค้ากับคำค้นในช่องค้นหาของ PO Tracker (ชื่อ/SKU สินค้า หรือเลข SO/PO ลูกค้าของใบที่สินค้านั้นอยู่)
function _poTrackerSummaryItemMatchesSearch(it, so, sq) {
  var hay = ((it.model || '') + ' ' + (it.sku || '') + ' ' + (so.soNumber || '') + ' ' + (so.customerPO || '')).toLowerCase();
  return hay.indexOf(sq) !== -1;
}

// โหมด "จัดกลุ่มตาม: สินค้า" (ค่าเริ่มต้นเดิม) — รวมสินค้าเดียวกันข้าม SO เป็นหัวข้อเดียว จัดหมวดหมู่สินค้า เรียงตามรอนานสุดก่อน
function _poTrackerSummaryByProductHtml(soGroups, selectedBuckets) {
  var clusterMap = {}, clusterOrder = [];
  soGroups.forEach(function(sg) {
    var key = sg.sku || sg.name;
    if (!clusterMap[key]) { clusterMap[key] = { name: sg.name, sku: sg.sku, cat: sg.cat, soGroups: [], total: 0 }; clusterOrder.push(key); }
    clusterMap[key].soGroups.push(sg);
    clusterMap[key].total += sg.total;
  });
  var clusters = clusterOrder.map(function(k) { return clusterMap[k]; });
  clusters.forEach(function(c) {
    c.maxWait = Math.max.apply(null, c.soGroups.map(function(sg) { return _poTrackerSoWaitDays(sg.so); }));
  });

  var shown = clusters.filter(function(c) {
    return c.soGroups.some(function(sg) { return sg.parts.some(function(p) { return selectedBuckets.indexOf(p.bucket) !== -1; }); });
  });

  if (!shown.length) return '<div style="font-size:12px;color:var(--text2)">ไม่มีรายการสินค้าในสถานะที่เลือก</div>';

  var byCat = {};
  shown.forEach(function(c) {
    var k = c.cat || 'other';
    if (!byCat[k]) byCat[k] = [];
    byCat[k].push(c);
  });
  Object.keys(byCat).forEach(function(k) { byCat[k].sort(function(a, b) { return b.maxWait - a.maxWait; }); });

  var html = '';
  PRODUCT_CATEGORIES.forEach(function(cat) {
    var list = byCat[cat.id];
    if (!list || !list.length) return;
    html += '<div style="margin-bottom:12px">';
    html += '<div style="font-size:12px;font-weight:700;margin-bottom:6px;padding-bottom:4px;border-bottom:1px solid var(--border-light,var(--border))">' + sanitize(cat.name) + ' <span style="color:var(--text3,var(--text2));font-weight:400">(' + list.length + ')</span></div>';
    list.forEach(function(c) {
      if (c.soGroups.length > 1) { html += _poTrackerClusterRowHtml(c, selectedBuckets); return; }
      var sg = c.soGroups[0];
      html += sg.parts.length > 1 ? _poTrackerSplitRowHtml(sg, selectedBuckets) : _poTrackerSimpleRowHtml(sg);
    });
    html += '</div>';
  });
  return html;
}

// โหมด "จัดกลุ่มตาม: ตาราง" — เวอร์ชัน Excel-like ดูง่ายที่สุด: หัวข้อสินค้า (ชื่อ+SKU) ขึ้นครั้งเดียว แตกเป็นบรรทัดย่อยทีละ
// "สถานะ" ด้านล่าง (สินค้าตัวเดียวแต่มาจากหลาย SO คนละสถานะ จะไม่ถูกรวมปนกัน แยกคนละบรรทัดสถานะเสมอ) แต่ละบรรทัดสถานะกดกาง
// ดู SO ที่ประกอบกันได้อีกที ติ๊กเลือกเฉพาะบางแถวแล้วคัดลอกเป็น TSV วางลง Excel ได้ตรง ๆ (ดีไซน์ตาม mockup ที่ผู้ใช้ยืนยันแล้ว)
function _poTrackerSummaryExcelHtml(soGroups, selectedBuckets) {
  var clusterMap = {}, clusterOrder = [];
  soGroups.forEach(function(sg) {
    var key = sg.sku || sg.name;
    if (!clusterMap[key]) { clusterMap[key] = { name: sg.name, sku: sg.sku, rowsByBucket: {}, rowOrder: [] }; clusterOrder.push(key); }
    var c = clusterMap[key];
    sg.parts.forEach(function(p) {
      if (!c.rowsByBucket[p.bucket]) { c.rowsByBucket[p.bucket] = { bucket: p.bucket, qty: 0, lines: [] }; c.rowOrder.push(p.bucket); }
      c.rowsByBucket[p.bucket].qty += p.qty;
      c.rowsByBucket[p.bucket].lines.push({ so: sg.so, qty: p.qty });
    });
  });
  var clusters = clusterOrder.map(function(k) { return clusterMap[k]; });

  var shown = clusters.filter(function(c) {
    return c.rowOrder.some(function(bk) { return selectedBuckets.indexOf(bk) !== -1; });
  });
  if (!shown.length) return '<div style="font-size:12px;color:var(--text2)">ไม่มีรายการสินค้าในสถานะที่เลือก</div>';

  shown.sort(function(a, b) { return a.name.localeCompare(b.name, 'th'); });
  var bucketOrder = {};
  POTRACKER_ITEM_BUCKETS.forEach(function(b, i) { bucketOrder[b.key] = i; });
  shown.forEach(function(c) {
    c.rowOrder.sort(function(a, b) { return bucketOrder[a] - bucketOrder[b]; });
    c.rowOrder.forEach(function(bk) { c.rowsByBucket[bk].lines.sort(function(x, y) { return _poTrackerSoWaitDays(y.so) - _poTrackerSoWaitDays(x.so); }); });
  });

  poTrackerExcelRowsCache = [];
  shown.forEach(function(c) {
    c.rowOrder.forEach(function(bk) {
      var r = c.rowsByBucket[bk];
      poTrackerExcelRowsCache.push({ key: (c.sku || c.name) + '||' + bk, name: c.name, sku: c.sku, bucket: bk, qty: r.qty, lines: r.lines });
    });
  });
  var selCount = poTrackerExcelRowsCache.filter(function(r) { return poTrackerSummaryExcelSelected[r.key]; }).length;

  var html = '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px">';
  html += '<label style="font-size:11px;color:var(--text2);display:flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" onchange="poTrackerToggleExcelExpandAll(this.checked)"> กางดูทุกแถว</label>';
  html += '<div style="display:flex;gap:6px">';
  html += '<button class="btn bsm bo" ' + (selCount ? '' : 'disabled') + ' onclick="poTrackerCopyExcelTable(true)">📋 Copy ที่เลือก (' + selCount + ')</button>';
  html += '<button class="btn bsm bp" onclick="poTrackerCopyExcelTable(false)">📋 Copy ตารางนี้ทั้งหมด</button>';
  html += '</div></div>';

  html += '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12.5px">';
  html += '<thead><tr style="text-align:left;color:var(--text2);border-bottom:2px solid var(--border)">' +
    '<th style="padding:6px 8px;width:22px"></th><th style="padding:6px 8px">สินค้า</th>' +
    '<th style="padding:6px 8px;text-align:right">จำนวน</th><th style="padding:6px 8px">สถานะ</th></tr></thead><tbody>';

  var totalQty = 0;
  shown.forEach(function(c) {
    var cTotal = c.rowOrder.reduce(function(s, bk) { return s + c.rowsByBucket[bk].qty; }, 0);
    totalQty += cTotal;
    html += '<tr style="background:var(--bg2)"><td></td><td colspan="3" style="padding:7px 8px;font-weight:700">' + sanitize(c.name) +
      (c.sku ? ' <span style="font-weight:400;color:var(--text3,var(--text2));font-size:10.5px">' + sanitize(c.sku) + '</span>' : '') +
      ' <span style="font-weight:400;color:var(--text3,var(--text2));font-size:10.5px">· รวม ' + cTotal + ' ชิ้น · ' + c.rowOrder.length + ' สถานะ</span></td></tr>';

    c.rowOrder.forEach(function(bk) {
      var r = c.rowsByBucket[bk];
      var b = _poTrackerBucketInfo(bk);
      var key = (c.sku || c.name) + '||' + bk;
      var op = selectedBuckets.indexOf(bk) !== -1 ? '1' : '.4';
      var isOpen = !!poTrackerSummaryExcelExpanded[key];
      var checked = !!poTrackerSummaryExcelSelected[key];
      html += '<tr data-potrk-bk="' + bk + '" style="opacity:' + op + ';border-bottom:1px solid var(--border-light,var(--border))">';
      html += '<td style="padding:5px 8px"><input type="checkbox" ' + (checked ? 'checked' : '') + ' onchange="poTrackerToggleExcelSelect(\'' + key + '\')"></td>';
      html += '<td style="padding:5px 8px 5px 22px;cursor:pointer" onclick="poTrackerToggleExcelExpand(\'' + key + '\')">' +
        '<span style="display:inline-block;width:12px;color:var(--text3,var(--text2));transform:rotate(' + (isOpen ? '90' : '0') + 'deg)">▶</span> ' +
        (r.lines.length > 1 ? r.lines.length + ' SO' : 'SO ' + sanitize(r.lines[0].so.soNumber || r.lines[0].so.customerPO || '-')) + '</td>';
      html += '<td style="padding:5px 8px;text-align:right;font-weight:700">' + r.qty + '</td>';
      html += '<td style="padding:5px 8px"><span style="font-size:11px;font-weight:600;color:' + b.color + '">' + b.icon + ' ' + b.label + '</span></td>';
      html += '</tr>';

      if (isOpen) {
        r.lines.forEach(function(ln) {
          html += '<tr style="background:var(--bg2)"><td></td><td colspan="3" style="padding:4px 8px 4px 34px">' +
            _poTrackerSoLinksHtml(ln.so) + ' <span style="color:var(--text3,var(--text2))">×' + ln.qty + '</span> ' + _poTrackerWaitBadgeHtml(ln.so) + '</td></tr>';
        });
      }
    });
  });

  html += '</tbody><tfoot><tr style="border-top:2px solid var(--border);font-weight:700">' +
    '<td></td><td style="padding:7px 8px">รวม (' + shown.length + ' สินค้า)</td>' +
    '<td style="padding:7px 8px;text-align:right">' + totalQty + '</td><td></td></tr></tfoot>';
  html += '</table></div>';
  return html;
}

// กาง/ยุบ SO ย่อยของ 1 แถวสินค้า+สถานะ ในโหมด "ตาราง"
function poTrackerToggleExcelExpand(key) {
  poTrackerSummaryExcelExpanded[key] = !poTrackerSummaryExcelExpanded[key];
  render();
}
// ปุ่ม "กางดูทุกแถว" — กาง/ยุบทุกแถวสินค้า+สถานะที่กำลังแสดงอยู่พร้อมกัน
function poTrackerToggleExcelExpandAll(open) {
  poTrackerExcelRowsCache.forEach(function(r) { poTrackerSummaryExcelExpanded[r.key] = open; });
  render();
}
// ติ๊ก/ถอดติ๊กแถวสินค้า+สถานะ เพื่อเลือกเฉพาะบางแถวก่อนกด "Copy ที่เลือก"
function poTrackerToggleExcelSelect(key) {
  poTrackerSummaryExcelSelected[key] = !poTrackerSummaryExcelSelected[key];
  render();
}
// คัดลอกตารางโหมด "ตาราง" เป็น TSV (onlySelected=true คัดลอกเฉพาะแถวที่ติ๊กไว้) — วางลง Excel/Sheets ได้ตรง ๆ
function poTrackerCopyExcelTable(onlySelected) {
  var rows = poTrackerExcelRowsCache.filter(function(r) { return !onlySelected || poTrackerSummaryExcelSelected[r.key]; });
  if (!rows.length) { toast(onlySelected ? 'ยังไม่ได้เลือกแถว' : 'ไม่มีรายการ'); return; }
  var clean = function(v) { return String(v == null ? '' : v).replace(/[\t\n\r]+/g, ' ').trim(); };
  var lines = [['สินค้า', 'SKU', 'จำนวน', 'สถานะ'].join('\t')];
  rows.forEach(function(r) {
    var b = _poTrackerBucketInfo(r.bucket);
    lines.push([clean(r.name), clean(r.sku), r.qty, b.label].join('\t'));
  });
  var totalQty = rows.reduce(function(s, r) { return s + r.qty; }, 0);
  lines.push(['รวม', '', totalQty, ''].join('\t'));
  copyText(lines.join('\n'), onlySelected ? ('📋 คัดลอก ' + rows.length + ' รายการที่เลือกแล้ว') : '📋 คัดลอกตารางสรุปสินค้าแล้ว (วางลง Excel ได้เลย)');
}

// โหมด "จัดกลุ่มตาม: SO" — หัวข้อละ 1 SO (เลข SO/PO ลูกค้า/Project ID ถ้ามี + จำนวนรายการแยกตามสถานะ + ยอดรวม) พับ/กางได้ทีละใบหรือทั้งหมด
function _poTrackerSummaryBySOHtml(soGroups, selectedBuckets) {
  var bySO = {}, soOrder = [];
  soGroups.forEach(function(sg) {
    var id = sg.so.id;
    if (!bySO[id]) { bySO[id] = { so: sg.so, items: [] }; soOrder.push(id); }
    bySO[id].items.push(sg);
  });
  soOrder.sort(function(a, b) { return _poTrackerSoWaitDays(bySO[b].so) - _poTrackerSoWaitDays(bySO[a].so); });

  var groups = soOrder.map(function(id) { return bySO[id]; }).filter(function(g) {
    return g.items.some(function(sg) { return sg.parts.some(function(p) { return selectedBuckets.indexOf(p.bucket) !== -1; }); });
  });

  if (!groups.length) return '<div style="font-size:12px;color:var(--text2)">ไม่มีรายการสินค้าในสถานะที่เลือก</div>';

  var itemCount = groups.reduce(function(sum, g) { return sum + g.items.length; }, 0);
  var ids = groups.map(function(g) { return g.so.id; });

  var html = '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">';
  html += '<div style="font-size:11px;color:var(--text2)">📦 ' + groups.length + ' SO / ' + itemCount + ' รายการ</div>';
  html += '<div style="display:flex;gap:6px">';
  var idsArg = '[' + ids.map(jsArg).join(',') + ']';
  html += '<button class="btn bsm bo" onclick="poTrackerSetAllSummarySOCollapse(' + idsArg + ',false)">▼ กางทั้งหมด</button>';
  html += '<button class="btn bsm bo" onclick="poTrackerSetAllSummarySOCollapse(' + idsArg + ',true)">▶ พับทั้งหมด</button>';
  html += '</div></div>';

  groups.forEach(function(g) {
    html += _poTrackerSOGroupHtml(g.so, g.items, selectedBuckets);
  });
  return html;
}

// 1 หัวข้อ SO ในโหมด "จัดกลุ่มตาม: SO" — คลิกหัวข้อเพื่อพับ/กาง รายการสินค้าข้างใต้ใช้ชิปสถานะเดียวกับโหมดสินค้า
function _poTrackerSOGroupHtml(so, items, selectedBuckets) {
  var collapsed = !!poTrackerSummaryCollapsedSO[so.id];
  var counts = {};
  items.forEach(function(sg) { sg.parts.forEach(function(p) { counts[p.bucket] = (counts[p.bucket] || 0) + 1; }); });
  var totalQty = items.reduce(function(s, sg) { return s + sg.total; }, 0);
  var pid = (typeof _soDisplayProjectId === 'function') ? _soDisplayProjectId(so) : '';

  var html = '<div data-potrk-bk="' + Object.keys(counts).join(' ') + '" style="border-radius:7px;background:var(--bg2);margin-bottom:6px;overflow:hidden">';
  html += '<div style="padding:8px 10px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap" onclick="poTrackerToggleSummarySOCollapse(\'' + so.id + '\')">';
  html += '<div style="min-width:0;display:flex;align-items:center;gap:6px">';
  html += '<span style="font-size:10px;color:var(--text3,var(--text2))">' + (collapsed ? '▶' : '▼') + '</span>';
  html += '<div>';
  html += '<div style="font-size:12px;font-weight:700" onclick="event.stopPropagation()">' + _poTrackerSoLinksHtml(so) + (so.customerPO ? ' <span style="font-weight:400;color:var(--text2);font-size:11px">· PO ' + sanitize(so.customerPO) + '</span>' : '') + _soClosedBadgeHtml(so) + '</div>';
  var sub = [];
  if (pid) sub.push('Project ID ' + sanitize(pid));
  if (sub.length) html += '<div style="font-size:10px;color:var(--text3,var(--text2));margin-top:1px">' + sub.join(' · ') + '</div>';
  html += _poTrackerDateLineHtml(so);
  html += '</div></div>';
  html += '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end">';
  POTRACKER_ITEM_BUCKETS.forEach(function(b) {
    if (!counts[b.key]) return;
    html += '<span style="font-size:10px;font-weight:600;color:' + b.color + '">' + b.icon + ' ' + counts[b.key] + '</span>';
  });
  html += '<span style="font-weight:700;font-size:11px;background:var(--card,var(--bg));border:1px solid var(--border);border-radius:6px;padding:3px 8px;white-space:nowrap">รวม ' + totalQty + ' ชิ้น</span>';
  html += _poTrackerInvoiceBadgeHtml(so);
  html += _poTrackerWaitBadgeHtml(so);
  html += '</div></div>';

  if (!collapsed) {
    html += '<div style="padding:0 10px 8px">';
    items.forEach(function(sg) {
      html += sg.parts.length > 1 ? _poTrackerSOItemSplitRowHtml(sg, selectedBuckets) : _poTrackerSOItemSimpleRowHtml(sg, selectedBuckets);
    });
    html += '</div>';
  }
  html += '</div>';
  return html;
}

// แถวสินค้า 1 รายการใต้หัวข้อ SO — สถานะเดียว (ไม่ต้องซ้ำลิงก์ SO/วันที่รอ เพราะหัวข้อข้างบนมีแล้ว)
function _poTrackerSOItemSimpleRowHtml(sg, selectedBuckets) {
  var p = sg.parts[0];
  var b = _poTrackerBucketInfo(p.bucket);
  var op = selectedBuckets.indexOf(p.bucket) !== -1 ? '1' : '.4';
  var html = '<div data-potrk-bk="' + p.bucket + '" style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 8px;border-radius:6px;background:var(--card,var(--bg));margin-bottom:4px;flex-wrap:wrap;opacity:' + op + '">';
  html += '<div style="font-size:12px;font-weight:600;min-width:0">' + sanitize(sg.name) + (sg.sku ? ' <span style="font-weight:400;color:var(--text3,var(--text2));font-size:10px">' + sanitize(sg.sku) + '</span>' : '') + '</div>';
  html += '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end">';
  html += '<span style="font-size:10px;font-weight:600;color:' + b.color + '">' + b.icon + ' ' + b.label + '</span>';
  html += '<span style="font-weight:700;font-size:11px;background:var(--bg2);border:1px solid var(--border);border-radius:6px;padding:2px 7px;min-width:30px;text-align:center">×' + p.qty + '</span>';
  html += '</div></div>';
  return html;
}

// แถวสินค้า 1 รายการใต้หัวข้อ SO — แบ่งส่งหลายสถานะในใบเดียวกัน
function _poTrackerSOItemSplitRowHtml(sg, selectedBuckets) {
  var bks = sg.parts.map(function(p) { return p.bucket; }).join(' ');
  var html = '<div data-potrk-bk="' + bks + '" style="padding:6px 8px;border-radius:6px;background:var(--card,var(--bg));margin-bottom:4px">';
  html += '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap">';
  html += '<div style="font-size:12px;font-weight:600;min-width:0">' + sanitize(sg.name) + (sg.sku ? ' <span style="font-weight:400;color:var(--text3,var(--text2));font-size:10px">' + sanitize(sg.sku) + '</span>' : '') + '</div>';
  html += '<div style="display:flex;gap:7px;flex-wrap:wrap">';
  sg.parts.forEach(function(p) {
    var b = _poTrackerBucketInfo(p.bucket);
    var op = selectedBuckets.indexOf(p.bucket) !== -1 ? '1' : '.4';
    html += '<span style="font-size:10px;font-weight:600;color:' + b.color + ';opacity:' + op + '">' + b.icon + ' ' + p.qty + '</span>';
  });
  html += '</div></div></div>';
  return html;
}

// บันทึก poTrackerSummaryCollapsedSO ลง localStorage — จำพับ/กางไว้ข้าม session กันรกจนรีเฟรชแล้วหาย
function _poTrackerSaveSummaryCollapsedSO() {
  try { localStorage.setItem(POTRACKER_SUMMARY_COLLAPSED_LS_KEY, JSON.stringify(poTrackerSummaryCollapsedSO)); } catch (e) {}
}

// toggle พับ/กางหัวข้อ 1 SO ในโหมด "จัดกลุ่มตาม: SO"
function poTrackerToggleSummarySOCollapse(soId) {
  poTrackerSummaryCollapsedSO[soId] = !poTrackerSummaryCollapsedSO[soId];
  _poTrackerSaveSummaryCollapsedSO();
  render();
}

// พับ/กางหัวข้อ SO ทั้งหมดที่กำลังแสดงอยู่ในคราวเดียว (ปุ่ม "กางทั้งหมด"/"พับทั้งหมด")
function poTrackerSetAllSummarySOCollapse(soIds, collapsed) {
  soIds.forEach(function(id) { poTrackerSummaryCollapsedSO[id] = collapsed; });
  _poTrackerSaveSummaryCollapsedSO();
  render();
}

// สลับโหมดจัดกลุ่มแผงสรุปรายการสินค้า (สินค้า/SO) — จำค่าไว้ต่อเครื่องด้วย localStorage
function poTrackerSetSummaryViewMode(mode) {
  poTrackerSummaryViewMode = mode;
  try { localStorage.setItem(POTRACKER_SUMMARY_VIEWMODE_LS_KEY, mode); } catch (e) {}
  render();
}

// toggle แท็ปสถานะในแผงสรุป — เลือกได้พร้อมกันหลายแท็ป ถ้าเลือกครบทุกสถานะแล้วกลับเป็นโหมด "ทั้งหมด" ให้อัตโนมัติ
function poTrackerToggleSummaryBucket(key) {
  var all = POTRACKER_ITEM_BUCKETS.map(function(b) { return b.key; });
  var cur = (poTrackerSummarySelectedBuckets && poTrackerSummarySelectedBuckets.length) ? poTrackerSummarySelectedBuckets.slice() : all.slice();
  var idx = cur.indexOf(key);
  if (idx !== -1) { if (cur.length > 1) cur.splice(idx, 1); }
  else cur.push(key);
  poTrackerSummarySelectedBuckets = (cur.length === all.length) ? [] : cur;
  render();
}

// เหมือน poTrackerToggleSummaryBucket แต่เลื่อนจอไปหารายการแรกของสถานะนั้นในแผงสรุปด้วย (กันต้องไล่หาเองเวลารายการเยอะ)
// ใช้ data-potrk-bk ที่แปะไว้บนแถวสินค้า/หัวข้อ SO ของแต่ละโหมดมุมมอง — หาไม่เจอ (เช่นกดสถานะที่ถูกซ่อนไปแล้ว) ก็แค่ไม่เลื่อน
function poTrackerToggleSummaryBucketAndScroll(key) {
  poTrackerToggleSummaryBucket(key);
  var el = document.querySelector('[data-potrk-bk~="' + key + '"]');
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// เช็คว่าแถว SO ผ่านตัวกรองหลัก (สถานะเสร็จ/ยังไม่เสร็จ, ประเภท, สถานะ, พร้อมส่ง, เครดิต, PR/PO, รอของเข้า,
// บันทึกย้อนหลัง, จองคลังเร่งด่วน, ช่วงวันที่สร้าง) หรือไม่ — ไม่รวม Dealer/คำค้น เพราะแต่ละจุดที่ใช้จัดการเอง
// ใช้ร่วมกันทั้งมุมมองการ์ด/ตาราง (rows ทั้งหมด) และแผงสรุปรายการสินค้าของ Dealer เดียว กันแผงสรุปโชว์ SO
// ที่ถูกตัวกรองด้านบนซ่อนไปแล้ว (เช่นเลือก "ยังไม่เสร็จ" แต่แผงสรุปยังโชว์ SO ที่เสร็จแล้วอยู่)
function _poTrackerRowMatchesTopFilters(r) {
  if (poTrackerFlt === 'done' && !r.done) return false;
  if (poTrackerFlt === 'notdone' && r.done) return false;
  if (poTrackerTypeFlt && (r.so.type || (r.so.runrateId ? 'runrate' : 'project')) !== poTrackerTypeFlt) return false;
  if (poTrackerStatusFlt && r.so.status !== poTrackerStatusFlt) return false;
  if (poTrackerReadyFlt === 'ready' && !(r.readiness.total && r.readiness.allReady)) return false;
  if (poTrackerReadyFlt === 'notready' && !(r.readiness.total && !r.readiness.allReady)) return false;
  if (poTrackerCreditFlt === 'yes' && !r.credit) return false;
  if (poTrackerCreditFlt === 'no' && r.credit) return false;
  if (poTrackerPrpoFlt === 'pending' && !r.pendingPRPO) return false;
  if (poTrackerPrpoFlt === 'overdue' && !r.prpoOverdue) return false;
  if (poTrackerRestockFlt === 'pending' && !r.pendingRestock) return false;
  if (poTrackerRestockFlt === 'overdue' && !r.restockOverdue) return false;
  if (poTrackerBackdatedFlt === 'pending' && !r.backdatedQty) return false;
  if (poTrackerReserveUrgentFlt === 'yes' && !r.reserveUrgent) return false;
  if (poTrackerDateFrom && (!r.so.createdAt || r.so.createdAt.slice(0, 10) < poTrackerDateFrom)) return false;
  if (poTrackerDateTo && (!r.so.createdAt || r.so.createdAt.slice(0, 10) > poTrackerDateTo)) return false;
  return true;
}

function poTrackerResetFilters() {
  poTrackerStatusFlt = ''; poTrackerReadyFlt = ''; poTrackerCreditFlt = ''; poTrackerPrpoFlt = ''; poTrackerRestockFlt = ''; poTrackerBackdatedFlt = '';
  poTrackerReserveUrgentFlt = '';
  poTrackerDateFrom = ''; poTrackerDateTo = ''; poTrackerDealerFlt = ''; poTrackerTypeFlt = '';
  poTrackerSummarySelectedBuckets = []; poTrackerSummaryMinWaitDays = '';
  render();
}

// นับจำนวน SO ที่มีงานด่วนแต่ละประเภท ใช้ทำแถบสรุป "งานด่วน" บนสุดของหน้า — เดิมต้องไล่อ่าน badge ทีละการ์ด
// ถึงจะรู้ว่ามีกี่ใบที่ต้องรีบ ใช้ field เดียวกับที่การ์ดแต่ละใบโชว์อยู่แล้ว (_poTrackerBuildRow) ไม่คำนวณซ้ำ
function _poTrackerUrgentCounts(rows) {
  return {
    prpoOverdue: rows.filter(function(r) { return r.prpoOverdue > 0; }).length,
    restockOverdue: rows.filter(function(r) { return r.restockOverdue > 0; }).length,
    reserveUrgent: rows.filter(function(r) { return r.reserveUrgent > 0; }).length,
    backdatedQty: rows.filter(function(r) { return r.backdatedQty > 0; }).length
  };
}

// นับรายการสินค้า (ไม่ใช่ใบ SO) เข้า 6 bucket เดียวกับ POTRACKER_ITEM_BUCKETS ทั่วทั้ง rows ที่ส่งเข้ามา
// ใช้ร่วมกันทั้งแถบ KPI และแผงสรุปตามสถานะด้านล่าง เพื่อให้ตัวเลขตรงกันเสมอ ไม่คำนวณซ้ำคนละที่คนละแบบ
function _poTrackerItemBucketCounts(rows) {
  var counts = {};
  POTRACKER_ITEM_BUCKETS.forEach(function(b) { counts[b.key] = 0; });
  var pendingAmount = 0, totalItems = 0;
  rows.forEach(function(r) {
    var hasPending = false;
    (r.so.items || []).forEach(function(it) {
      var bk = _poTrackerItemBucket(it, r.so);
      counts[bk] = (counts[bk] || 0) + 1;
      totalItems++;
      if (bk !== 'shipped') hasPending = true;
    });
    if (hasPending) pendingAmount += r.total;
  });
  return { counts: counts, totalItems: totalItems, pendingAmount: pendingAmount };
}

// แถบ KPI สรุปภาพรวม — ใหม่ (เพิ่มต่อจากแถวตัวเลข "ทั้งหมด/เสร็จแล้ว/ยังไม่เสร็จ" เดิม ไม่ได้แทนที่)
// ใช้ตัวเลขชุดเดียวกับที่หน้านี้คำนวณอยู่แล้ว (rows, _poTrackerItemBucketCounts) ไม่ได้ดึงข้อมูลเพิ่ม
function _poTrackerKpiRowHtml(rows) {
  var agg = _poTrackerItemBucketCounts(rows);
  var tiles = [
    ['SO ทั้งหมด', rows.length, 'var(--text)'],
    ['รายการ "ยังไม่ส่ง"', agg.counts.not_sent || 0, '#94a3b8'],
    ['รายการ "รอของเข้า"', agg.counts.pending_restock || 0, '#d97706'],
    ['รายการ "พร้อมส่ง"', agg.counts.ready || 0, '#3b82f6'],
    ['มูลค่ารอส่งรวม', '฿' + nmI(agg.pendingAmount), '#8b5cf6']
  ];
  var html = '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:8px;margin-bottom:10px">';
  tiles.forEach(function(t) {
    html += '<div style="background:var(--bg2);border:1px solid var(--border);border-radius:10px;padding:9px 11px">' +
      '<div style="font-size:10px;color:var(--text2);font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:3px">' + t[0] + '</div>' +
      '<div style="font-size:17px;font-weight:700;color:' + t[2] + '">' + t[1] + '</div></div>';
  });
  html += '</div>';
  return html;
}

// แผงสรุป "รายการสินค้า" ตามสถานะ แบบ funnel — ใหม่ พับ/กางได้ (poTrackerShowFunnel, ค่าเริ่มต้นพับไว้กันหน้ารก)
// นับหน่วยเป็นบรรทัดสินค้า (เหมือนชิปในแผงสรุปรายการสินค้าของ Dealer) ไม่ใช่นับเป็นใบ SO เพราะ 1 ใบมีได้หลายสถานะพร้อมกัน
function _poTrackerFunnelPanelHtml(rows) {
  var agg = _poTrackerItemBucketCounts(rows);
  var html = '<div style="border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-bottom:10px;background:var(--bg2)">';
  html += '<div style="display:flex;align-items:center;gap:8px;cursor:pointer" onclick="poTrackerShowFunnel=!poTrackerShowFunnel;render()">';
  html += '<strong style="font-size:12.5px">📊 ภาพรวมรายการสินค้าตามสถานะ</strong>';
  html += '<span style="margin-left:auto;font-size:11px;color:var(--text2)">' + (poTrackerShowFunnel ? '▲ ซ่อน' : '▼ แสดง (' + agg.totalItems + ' รายการ)') + '</span>';
  html += '</div>';
  if (poTrackerShowFunnel) {
    var max = 1;
    POTRACKER_ITEM_BUCKETS.forEach(function(b) { if ((agg.counts[b.key] || 0) > max) max = agg.counts[b.key]; });
    html += '<div style="display:flex;flex-direction:column;gap:6px;margin-top:10px">';
    POTRACKER_ITEM_BUCKETS.forEach(function(b) {
      var n = agg.counts[b.key] || 0;
      html += '<div style="display:grid;grid-template-columns:90px 1fr 34px;gap:8px;align-items:center;font-size:11px">' +
        '<span style="color:var(--text2);font-weight:600;white-space:nowrap">' + b.icon + ' ' + b.label + '</span>' +
        '<div style="height:12px;background:var(--bg3,var(--bg));border-radius:4px;overflow:hidden"><div style="height:100%;width:' + (n / max * 100).toFixed(0) + '%;background:' + b.color + '"></div></div>' +
        '<span style="text-align:right;font-weight:700">' + n + '</span></div>';
    });
    html += '</div>';
  }
  html += '</div>';
  return html;
}

// Quick View — ใหม่ โชว์รายการสินค้า (ชื่อ/จำนวน/สถานะ) ของ SO ใบเดียวแบบเร็ว ไม่ต้องเข้าไปหน้า SO เต็ม
// ใช้ modal กลางของแอป (openM/closeM ใน app.js) ไม่ได้สร้างระบบ popup ใหม่ ปุ่ม "เปิดหน้า SO เต็ม" ยังอยู่ด้านล่างเสมอ
function _poTrackerQuickViewItemsHtml(so) {
  var items = so.items || [];
  if (!items.length) return '<div style="padding:10px 4px;color:var(--text2);font-size:12px">ไม่มีรายการสินค้า</div>';
  var html = '<div style="display:flex;gap:8px;padding:0 4px 6px;border-bottom:1px solid var(--border);font-size:10px;color:var(--text2);text-transform:uppercase;letter-spacing:.02em">' +
    '<span style="flex:1 1 auto">สินค้า</span><span style="flex:0 0 36px;text-align:right">จำนวน</span><span style="flex:0 0 102px;text-align:right">สถานะ</span></div>';
  items.forEach(function(it) {
    var b = _poTrackerBucketInfo(_poTrackerItemBucket(it, so));
    var name = it.model || it.sku || '-';
    html += '<div style="display:flex;align-items:center;gap:8px;padding:7px 4px;border-bottom:1px solid var(--border-light,var(--border))">' +
      '<span style="flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px" title="' + sanitize(name) + '">' + sanitize(name) + '</span>' +
      '<span style="flex:0 0 36px;text-align:right;font-weight:700;font-variant-numeric:tabular-nums">' + (Number(it.qty) || 0) + '</span>' +
      '<span style="flex:0 0 102px;display:flex;justify-content:flex-end;min-width:0">' +
      '<span style="font-size:11px;font-weight:700;color:' + b.color + ';background:' + b.color + '1f;border-radius:6px;padding:2px 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%" title="' + b.label + '">' + b.icon + ' ' + b.label + '</span></span></div>';
  });
  return html;
}
function _poTrackerQuickViewHtml(so) {
  var html = '<div style="font-size:12px;color:var(--text2);margin-bottom:8px">' + sanitize(so.dealerName || '-') + (so.customerPO ? ' · PO ' + sanitize(so.customerPO) : '') + '</div>';
  html += _poTrackerQuickViewItemsHtml(so);
  html += '<div style="margin-top:12px;display:flex;gap:8px">';
  html += '<button class="btn bo" style="flex:1;justify-content:center" onclick="closeM();copySOSummaryForSalesSupport(\'' + so.id + '\')">📋 Copy สรุป</button>';
  html += '<button class="btn bp" style="flex:1;justify-content:center" onclick="closeM();go(\'soDetail\',{soId:\'' + so.id + '\'})">เปิดหน้า SO เต็ม →</button>';
  html += '</div>';
  return html;
}
function poTrackerShowQuickView(soId, ev) {
  if (ev) ev.stopPropagation();
  var so = ST.getOne('salesOrders', soId);
  if (!so) return;
  openM('👁️ ' + sanitize(so.soNumber || so.customerPO || soId), _poTrackerQuickViewHtml(so));
}

// toggle filter จากแถบงานด่วน — กดซ้ำอันที่ active อยู่แล้วเพื่อล้างกลับ (เหมือนปุ่ม filter ทั่วไปในแอป)
function poTrackerToggleUrgentFlt(which) {
  if (which === 'prpo') poTrackerPrpoFlt = (poTrackerPrpoFlt === 'overdue') ? '' : 'overdue';
  if (which === 'restock') poTrackerRestockFlt = (poTrackerRestockFlt === 'overdue') ? '' : 'overdue';
  if (which === 'reserve') poTrackerReserveUrgentFlt = (poTrackerReserveUrgentFlt === 'yes') ? '' : 'yes';
  if (which === 'backdated') poTrackerBackdatedFlt = (poTrackerBackdatedFlt === 'pending') ? '' : 'pending';
  render();
}

// เมนู "⋯ เพิ่มเติม" ของ toolbar PO Tracker — ใช้ตัวช่วยกลาง toggleOvMenu()/closeOvMenu() จาก app.js (เดิมใช้ที่หน้า Pipeline)
// รวมปุ่ม Export/Import/มุมมอง Dealer/จองคลัง/Invoice ที่เดิมเรียงเป็นแถวแยก กินพื้นที่ก่อนเจอรายการจริง
function _poTrackerMoreMenuHtml() {
  var dealerGo = poTrackerDealerFlt ? ',{dealerName:\'' + sanitize(poTrackerDealerFlt).replace(/'/g, "\\'") + '\'}' : '';
  var dupCount = (typeof _poTrackerDuplicateInvoiceGroups === 'function' ? _poTrackerDuplicateInvoiceGroups().length : 0) +
    (typeof _poTrackerDuplicatePOGroups === 'function' ? _poTrackerDuplicatePOGroups().length : 0);
  return (
    '<div class="ov-grp-label">มุมมอง</div>' +
    '<button onclick="closeOvMenu();go(\'poTrackerDealer\'' + dealerGo + ')">🏪 ดูแยกตาม Dealer</button>' +
    '<button onclick="closeOvMenu();poTrackerMainTab=(poTrackerMainTab===\'reserve1021\'?\'summary\':\'reserve1021\');render()">🔖 จองคลัง 1021</button>' +
    '<button onclick="closeOvMenu();poTrackerMainTab=(poTrackerMainTab===\'invoice\'?\'summary\':\'invoice\');render()">🧾 Track Invoice</button>' +
    '<button onclick="closeOvMenu();poTrackerMainTab=(poTrackerMainTab===\'duplicates\'?\'summary\':\'duplicates\');render()">🔁 ตรวจรายการซ้ำ' + (dupCount ? ' <span class="nb">' + dupCount + '</span>' : '') + '</button>' +
    '<hr>' +
    '<div class="ov-grp-label">Export / Import</div>' +
    '<button onclick="closeOvMenu();poTrackerExportXlsx()">📤 Export Excel</button>' +
    '<button onclick="closeOvMenu();poTrackerExportEditTemplateXlsx()" title="Export แบบฟอร์มแก้ไขที่เอากลับมา Import ได้">📝 Export แบบฟอร์มแก้ไข</button>' +
    '<button onclick="closeOvMenu();showPoTrackerImportModal()" title="นำเข้าแบบฟอร์มแก้ไขที่กรอกแล้วกลับเข้าระบบ">📥 Import แก้ไข</button>'
  );
}

function rPOTracker(el) {
  document.getElementById('pgT').textContent = '🗺️ PO Tracker';
  var all = ST.getAll('salesOrders').slice().sort(function(a, b) { return (b.createdAt || '').localeCompare(a.createdAt || ''); });
  var rows = all.map(_poTrackerBuildRow);

  var dealers = Array.from(new Set(rows.map(function(r) { return r.so.dealerName || ''; }).filter(Boolean))).sort();

  var doneCount = rows.filter(function(r) { return r.done; }).length;
  var notDoneCount = rows.length - doneCount;
  var urgentCounts = _poTrackerUrgentCounts(rows);

  var html = '<div class="card" style="margin-bottom:12px;padding:16px">';

  // แถวบนสุด: ช่องค้นหา (ของที่ใช้บ่อยสุด) ขึ้นมาอยู่แถวแรกแทนที่จะอยู่แถวที่ 4 เหมือนเดิม + ปุ่มสร้าง/เลือก/เพิ่มเติม
  // ปุ่ม "สร้าง PO/SO ใหม่" เป็นปุ่มรอง (bo) เพราะมีปุ่ม + ลอย (fab) เป็นปุ่มหลักของการสร้างอยู่แล้วทุกหน้าในแอป
  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px">';
  html += '<input class="inp" style="flex:1;min-width:160px" placeholder="🔍 ค้นหา PO / SO / Dealer" value="' + sanitize(poTrackerSearch) + '" oninput="poTrackerSearch=this.value;render()">';
  html += '<button class="btn bo" onclick="showCreateSOModal({})">➕ สร้าง PO/SO ใหม่</button>';
  html += '<button class="btn bo" onclick="showPdfImportModal()" title="นำเข้าใบกำกับภาษี/invoice PDF เพื่อสร้าง SO พร้อมบันทึกส่งมอบย้อนหลังให้อัตโนมัติ">📄 นำเข้าจาก PDF</button>';
  html += '<button class="btn bo" onclick="showQuotePdfImportModal()" title="นำเข้าใบเสนอราคา (Quotation) PDF เพื่อดึง Dealer/เซล/รายการสินค้ามากรอกตอนสร้าง SO ใหม่">📄 นำเข้าใบเสนอราคา PDF</button>';
  html += '<button class="btn bo" onclick="showPoPdfImportModal()" title="นำเข้า PO ลูกค้า (PDF) — รองรับไฟล์สแกน/รูปภาพด้วย OCR ดึง Dealer/รายการสินค้ามากรอกตอนสร้าง SO ใหม่ หรือจับคู่กับ SO เดิมถ้าเป็น PO ฉบับแก้ไข (REV)">📥 นำเข้า PO ลูกค้า (PDF)</button>';
  html += '<button class="btn ' + (poTrackerSelectMode ? 'bd' : 'bo') + '" onclick="togglePOTrackerSelectMode()">☑️ ' + (poTrackerSelectMode ? 'ยกเลิก' : 'เลือก') + '</button>';
  html += '<button class="btn bo ov-trigger" onclick="event.stopPropagation();toggleOvMenu(this, _poTrackerMoreMenuHtml())">⋯ เพิ่มเติม</button>';
  html += '</div>';

  html += '<div style="display:flex;gap:14px;flex-wrap:wrap;margin-bottom:10px">';
  html += '<div><div style="font-size:22px;font-weight:600">' + rows.length + '</div><div style="font-size:11px;color:var(--text2)">ทั้งหมด</div></div>';
  html += '<div><div style="font-size:22px;font-weight:600;color:#22c55e">' + doneCount + '</div><div style="font-size:11px;color:var(--text2)">เสร็จแล้ว</div></div>';
  html += '<div><div style="font-size:22px;font-weight:600;color:#f59e0b">' + notDoneCount + '</div><div style="font-size:11px;color:var(--text2)">ยังไม่เสร็จ</div></div>';
  html += '</div>';

  // แถบ KPI + แผงสรุปตามสถานะ — ใหม่ ต่อจากตัวเลขสรุปเดิมด้านบน ไม่ได้แทนที่อะไร
  html += _poTrackerKpiRowHtml(rows);
  html += _poTrackerFunnelPanelHtml(rows);

  // แถบสรุป "งานด่วน" — เดิมต้องไล่อ่าน badge ทีละการ์ดถึงจะรู้ว่ามีกี่ใบที่ร้อน ตอนนี้เห็นตัวเลขรวมทันที
  // กดแล้ว toggle filter ตรงไปที่กลุ่มนั้นเลย (ไม่โชว์แถบนี้เลยถ้าไม่มีงานด่วนอะไรค้าง)
  var urgentChips = [];
  if (urgentCounts.prpoOverdue) urgentChips.push(['prpo', urgentCounts.prpoOverdue, '🛒 PR/PO เลยกำหนด', poTrackerPrpoFlt === 'overdue']);
  if (urgentCounts.reserveUrgent) urgentChips.push(['reserve', urgentCounts.reserveUrgent, '🔴 จองคลังใกล้หมดเขต', poTrackerReserveUrgentFlt === 'yes']);
  if (urgentCounts.restockOverdue) urgentChips.push(['restock', urgentCounts.restockOverdue, '⏳ ของเข้าเลยกำหนด', poTrackerRestockFlt === 'overdue']);
  if (urgentCounts.backdatedQty) urgentChips.push(['backdated', urgentCounts.backdatedQty, '⚠️ รอสต็อกจริง', poTrackerBackdatedFlt === 'pending']);
  if (urgentChips.length) {
    html += '<div style="display:flex;gap:8px;overflow-x:auto;padding-bottom:2px;margin-bottom:10px">';
    urgentChips.forEach(function(c) {
      html += '<div onclick="poTrackerToggleUrgentFlt(\'' + c[0] + '\')" style="flex:0 0 auto;cursor:pointer;display:flex;align-items:center;gap:7px;border-radius:10px;padding:7px 11px;' +
        'background:rgba(239,68,68,' + (c[3] ? '.28' : '.12') + ');border:1px solid rgba(239,68,68,' + (c[3] ? '.6' : '.3') + ');color:#ef4444">' +
        '<span style="font-size:15px;font-weight:700">' + c[1] + '</span><span style="font-size:11px;font-weight:600;white-space:nowrap">' + c[2] + '</span></div>';
    });
    html += '</div>';
  }

  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">';
  ['all', 'notdone', 'done'].forEach(function(f) {
    var label = f === 'all' ? 'ทั้งหมด' : (f === 'notdone' ? 'ยังไม่เสร็จ' : 'เสร็จแล้ว');
    html += '<button class="btn bsm ' + (poTrackerFlt === f ? 'bp' : 'bo') + '" onclick="poTrackerFlt=\'' + f + '\';render()">' + label + '</button>';
  });
  html += '</div>';

  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">';
  html += '<select class="inp" style="max-width:200px" onchange="poTrackerDealerFlt=this.value;render()">';
  html += '<option value="">-- ทุก Dealer --</option>';
  dealers.forEach(function(d) { html += '<option value="' + sanitize(d) + '"' + (poTrackerDealerFlt === d ? ' selected' : '') + '>' + sanitize(d) + '</option>'; });
  html += '</select>';
  html += '<select class="inp" style="max-width:150px" onchange="poTrackerTypeFlt=this.value;render()">';
  html += '<option value="">-- ทุกประเภท --</option>';
  html += '<option value="project"' + (poTrackerTypeFlt === 'project' ? ' selected' : '') + '>📋 Project</option>';
  html += '<option value="runrate"' + (poTrackerTypeFlt === 'runrate' ? ' selected' : '') + '>🏪 Run rate</option>';
  html += '</select>';
  html += '<select class="inp" style="max-width:150px" onchange="poTrackerSort=this.value;render()" title="เรียงลำดับรายการ">';
  [['newest','🕒 ใหม่สุด',''],['oldest','🕒 เก่าสุด',''],['urgent','🔥 รอนานสุด','รอนานสุดก่อน นับจากวันที่ PO ลูกค้า'],['amount_desc','💰 มาก→น้อย',''],['amount_asc','💰 น้อย→มาก',''],['dealer','🏪 Dealer A-Z','']].forEach(function(o) {
    html += '<option value="' + o[0] + '"' + (poTrackerSort === o[0] ? ' selected' : '') + (o[2] ? ' title="' + sanitize(o[2]) + '"' : '') + '>' + o[1] + '</option>';
  });
  html += '</select>';
  // ซ่อนตัวสลับนี้ตอนกำลังดูแท็บ "สรุปรายการสินค้า" (poTrackerMainTab==='summary', ต้องเลือก Dealer ก่อน) หรือ
  // แท็บ "📦/📋/🧰" (poTrackerMainTab==='byProduct') เพราะทั้งคู่มีปุ่มสลับมุมมองของตัวเองอยู่ในแผงแล้ว —
  // ตัวสลับนี้ไม่มีผลกับ 2 แท็บนั้นเลย เดิมโชว์ค้างไว้ตลอด กดแล้วไม่เห็นอะไรเปลี่ยนเพราะดันไปเปลี่ยน state คนละตัว
  if (!((poTrackerDealerFlt && poTrackerMainTab === 'summary') || poTrackerMainTab === 'byProduct')) {
    html += '<div class="viewtoggle" style="display:flex;border:1px solid var(--border);border-radius:8px;overflow:hidden">';
    html += '<button class="btn bsm ' + (poTrackerViewMode === 'cards' ? 'bp' : 'bo') + '" style="border:none;border-radius:0" onclick="poTrackerViewMode=\'cards\';render()">🗂️ การ์ด</button>';
    html += '<button class="btn bsm ' + (poTrackerViewMode === 'table' ? 'bp' : 'bo') + '" style="border:none;border-radius:0" onclick="poTrackerViewMode=\'table\';render()">📋 ตาราง</button>';
    html += '</div>';
  }
  html += '<button class="btn bo" style="margin-left:auto" onclick="poTrackerMoreFlt=!poTrackerMoreFlt;render()">' + (poTrackerMoreFlt ? '▲ ซ่อนตัวกรอง' : '▼ ตัวกรองเพิ่มเติม') + '</button>';
  html += '</div>';

  // ตัวกรองที่ใช้บ่อย ดึงออกมาเป็น chip กดครั้งเดียว แทนที่ต้องเปิด "ตัวกรองเพิ่มเติม" ทุกครั้ง (ตัวกรองละเอียดอื่นยังอยู่ด้านล่างเหมือนเดิม)
  html += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">';
  html += '<div onclick="poTrackerCreditFlt=(poTrackerCreditFlt===\'no\'?\'\':\'no\');render()" style="cursor:pointer;border-radius:999px;padding:5px 10px;font-size:11px;border:1px solid ' +
    (poTrackerCreditFlt === 'no' ? 'var(--accent)' : 'var(--border)') + ';background:' + (poTrackerCreditFlt === 'no' ? 'var(--accent-light,rgba(59,130,246,.15))' : 'var(--bg2)') +
    ';color:' + (poTrackerCreditFlt === 'no' ? 'var(--accent)' : 'var(--text2)') + '">💳 ยังไม่ขอเครดิต</div>';
  html += '<div onclick="poTrackerReadyFlt=(poTrackerReadyFlt===\'notready\'?\'\':\'notready\');render()" style="cursor:pointer;border-radius:999px;padding:5px 10px;font-size:11px;border:1px solid ' +
    (poTrackerReadyFlt === 'notready' ? 'var(--accent)' : 'var(--border)') + ';background:' + (poTrackerReadyFlt === 'notready' ? 'var(--accent-light,rgba(59,130,246,.15))' : 'var(--bg2)') +
    ';color:' + (poTrackerReadyFlt === 'notready' ? 'var(--accent)' : 'var(--text2)') + '">📦 ยังขาดของ</div>';
  html += '</div>';

  if (poTrackerMoreFlt) {
    html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;padding:10px;background:var(--bg2);border-radius:8px">';
    html += '<select class="inp" style="max-width:180px" onchange="poTrackerStatusFlt=this.value;render()">';
    html += '<option value="">-- ทุกสถานะ --</option>';
    Object.keys(SO_STATUS).forEach(function(k) { html += '<option value="' + k + '"' + (poTrackerStatusFlt === k ? ' selected' : '') + '>' + SO_STATUS[k].icon + ' ' + SO_STATUS[k].label + '</option>'; });
    html += '</select>';
    html += '<select class="inp" style="max-width:160px" onchange="poTrackerReadyFlt=this.value;render()">';
    html += '<option value="">-- พร้อมส่ง: ทั้งหมด --</option>';
    html += '<option value="ready"' + (poTrackerReadyFlt === 'ready' ? ' selected' : '') + '>📦 พร้อมส่งครบ</option>';
    html += '<option value="notready"' + (poTrackerReadyFlt === 'notready' ? ' selected' : '') + '>📦 ยังขาด</option>';
    html += '</select>';
    html += '<select class="inp" style="max-width:160px" onchange="poTrackerCreditFlt=this.value;render()">';
    html += '<option value="">-- เครดิต: ทั้งหมด --</option>';
    html += '<option value="yes"' + (poTrackerCreditFlt === 'yes' ? ' selected' : '') + '>💳 ขอเครดิตแล้ว</option>';
    html += '<option value="no"' + (poTrackerCreditFlt === 'no' ? ' selected' : '') + '>💳 ยังไม่ขอ</option>';
    html += '</select>';
    html += '<select class="inp" style="max-width:170px" onchange="poTrackerPrpoFlt=this.value;render()">';
    html += '<option value="">-- PR/PO: ทั้งหมด --</option>';
    html += '<option value="pending"' + (poTrackerPrpoFlt === 'pending' ? ' selected' : '') + '>🛒 รอ PR/PO</option>';
    html += '<option value="overdue"' + (poTrackerPrpoFlt === 'overdue' ? ' selected' : '') + '>🔴 PR/PO เลยกำหนด</option>';
    html += '</select>';
    html += '<select class="inp" style="max-width:170px" onchange="poTrackerRestockFlt=this.value;render()">';
    html += '<option value="">-- รอของเข้า: ทั้งหมด --</option>';
    html += '<option value="pending"' + (poTrackerRestockFlt === 'pending' ? ' selected' : '') + '>⏳ รอของเข้า</option>';
    html += '<option value="overdue"' + (poTrackerRestockFlt === 'overdue' ? ' selected' : '') + '>🔴 ของเข้าเลยกำหนด</option>';
    html += '</select>';
    html += '<select class="inp" style="max-width:200px" onchange="poTrackerBackdatedFlt=this.value;render()">';
    html += '<option value="">-- บันทึกย้อนหลัง: ทั้งหมด --</option>';
    html += '<option value="pending"' + (poTrackerBackdatedFlt === 'pending' ? ' selected' : '') + '>⚠️ รอสต็อกจริง (ส่งย้อนหลังไว้)</option>';
    html += '</select>';
    html += '<div style="display:flex;gap:4px;align-items:center">';
    html += '<label class="lbl" style="margin:0;font-size:11px;color:var(--text2)">สร้างเมื่อ</label>';
    html += '<input type="date" class="inp" style="width:140px" value="' + sanitize(poTrackerDateFrom) + '" onchange="poTrackerDateFrom=this.value;render()">';
    html += '<span style="color:var(--text2)">–</span>';
    html += '<input type="date" class="inp" style="width:140px" value="' + sanitize(poTrackerDateTo) + '" onchange="poTrackerDateTo=this.value;render()">';
    html += '</div>';
    html += '<button class="btn bsm bo" onclick="poTrackerResetFilters()">↺ ล้างตัวกรอง</button>';
    html += '</div>';
  }
  html += '</div>';

  if (poTrackerMainTab === 'reserve1021') {
    var rsvQ = poTrackerSearch.trim().toLowerCase();
    var rsvBaseRows = rows.filter(function(r) {
      if (poTrackerDealerFlt && r.so.dealerName !== poTrackerDealerFlt) return false;
      if (rsvQ) {
        var hay = ((r.so.soNumber || '') + ' ' + (r.so.customerPO || '') + ' ' + (r.so.dealerName || '')).toLowerCase();
        if (hay.indexOf(rsvQ) === -1) return false;
      }
      return true;
    });
    html += _poTrackerReserve1021Html(rsvBaseRows);
    el.innerHTML = html;
    return;
  }

  if (poTrackerMainTab === 'invoice') {
    html += _poTrackerInvoiceTrackHtml();
    el.innerHTML = html;
    return;
  }

  if (poTrackerMainTab === 'duplicates') {
    html += _poTrackerDuplicatesHtml();
    el.innerHTML = html;
    return;
  }

  // แท็บ "📦/📋/🧰" เปิดได้เสมอ ไม่ว่าจะเลือก Dealer ไว้หรือไม่ (ไม่เลือก Dealer = บังคับโหมดรวมทุก Dealer)
  // ส่วน "📊 สรุปรายการสินค้า" กับ "🗂️ PO/SO Cards" ยังต้องเลือก Dealer ก่อนเหมือนเดิม ไม่ได้แตะของเดิม
  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">';
  if (poTrackerDealerFlt) {
    html += '<button class="btn bsm ' + (poTrackerMainTab === 'summary' ? 'bp' : 'bo') + '" onclick="poTrackerMainTab=\'summary\';render()">📊 สรุปรายการสินค้า</button>';
    html += '<button class="btn bsm ' + (poTrackerMainTab === 'cards' ? 'bp' : 'bo') + '" onclick="poTrackerMainTab=\'cards\';render()">🗂️ PO/SO Cards</button>';
  }
  html += '<button class="btn bsm ' + (poTrackerMainTab === 'byProduct' ? 'bp' : 'bo') + '" onclick="poTrackerMainTab=\'byProduct\';render()" title="หน้าตาเดียวกับแท็บ ตาม PO ลูกค้า/ตาม SO/ตามสินค้า ในหน้า Dealer แต่เปิดจาก PO Tracker ตรงนี้ได้เลย + ดูรวมทุก Dealer ได้">📦 ตาม PO / 📋 ตาม SO / 🧰 ตามสินค้า</button>';
  html += '</div>';
  if (poTrackerDealerFlt && poTrackerMainTab === 'summary') {
    var dealerRows = _poTrackerSortRows(rows.filter(function(r) { return r.so.dealerName === poTrackerDealerFlt && _poTrackerRowMatchesTopFilters(r); }));
    html += _poTrackerCompanySummaryHtml(poTrackerDealerFlt, dealerRows);
    el.innerHTML = html;
    return;
  }
  if (poTrackerMainTab === 'byProduct') {
    html += _poTrackerByItemHtml(poTrackerDealerFlt);
    el.innerHTML = html;
    return;
  }
  // ถ้าไม่ได้เลือก Dealer และ mainTab ยังเป็นค่าที่ใช้ได้แค่ตอนเลือก Dealer อยู่ (เช่น 'summary' ค่าเริ่มต้น)
  // ให้ตกลงมาที่รายการ PO/SO หลักตามปกติด้านล่าง (พฤติกรรมเดิมของหน้านี้ตอนไม่ได้เลือก Dealer ไม่เปลี่ยน)

  var q = poTrackerSearch.trim().toLowerCase();
  var filtered = rows.filter(function(r) {
    if (poTrackerDealerFlt && r.so.dealerName !== poTrackerDealerFlt) return false;
    if (!_poTrackerRowMatchesTopFilters(r)) return false;
    if (q) {
      var hay = ((r.so.soNumber || '') + ' ' + (r.so.customerPO || '') + ' ' + (r.so.dealerName || '')).toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });

  _poTrackerSortRows(filtered);

  _poTrackerVisibleIds = filtered.map(function(r) { return r.so.id; });

  if (!filtered.length) {
    html += '<div class="card" style="padding:20px;text-align:center;color:var(--text2)">ไม่พบรายการ</div>';
    el.innerHTML = html;
    return;
  }

  if (poTrackerViewMode === 'table') {
    html += _poTrackerMainTableHtml(filtered);
    if (poTrackerSelectMode) html += _poTrackerSelectBarHtml();
    el.innerHTML = html;
    return;
  }

  filtered.forEach(function(r, idx) {
    var s = r.so;
    var cardClick = poTrackerSelectMode ? "togglePOTrackerSelect('" + s.id + "')" : "go('soDetail',{soId:'" + s.id + "'})";
    html += '<div class="card" style="position:relative;margin-bottom:10px;padding:14px;cursor:pointer;border:1px solid ' + (poTrackerSelected[s.id] ? 'var(--accent)' : 'var(--border)') + '" onclick="' + cardClick + '">';
    if (poTrackerSelectMode) html += '<input type="checkbox" id="poTrkChk_' + s.id + '" ' + (poTrackerSelected[s.id] ? 'checked' : '') + ' onclick="event.stopPropagation();togglePOTrackerSelect(\'' + s.id + '\')" style="position:absolute;top:12px;right:12px;width:18px;height:18px">';
    html += '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap">';
    html += '<div>';
    html += '<div style="font-weight:600;font-size:14px"><span style="color:var(--text2);font-weight:400">#' + (idx + 1) + '</span> ' + sanitize(s.soNumber || '-') + (s.customerPO ? ' <span style="font-weight:400;color:var(--text2);font-size:12px">· PO ' + sanitize(s.customerPO) + '</span>' : '') + _soClosedBadgeHtml(s) + '</div>';
    html += '<div style="font-size:12px;color:var(--text2)">🏪 ' + sanitize(s.dealerName || '-') + '</div>';
    html += '<div style="font-size:11px;color:var(--text2)">📅 สร้าง ' + fD(s.createdAt) + (s.customerPODate ? ' · 📄 PO ลูกค้า ' + fD(s.customerPODate) : '') + '</div>';
    html += _poTrackerTypeBadgeHtml(s);
    html += '<div onclick="event.stopPropagation()" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">';
    if (s.dealerId) html += '<a href="#" onclick="go(\'dealerDetail\',{dealerId:\'' + s.dealerId + '\'});return false" style="font-size:11px;color:var(--accent)">🏪 Dealer</a>';
    if (s.pipelineId) html += '<a href="#" onclick="go(\'pipeDetail\',{pipeId:\'' + s.pipelineId + '\'});return false" style="font-size:11px;color:var(--accent)">📋 Pipeline</a>';
    if (s.quotationId) html += '<a href="#" onclick="editQuotation(\'' + s.quotationId + '\');return false" style="font-size:11px;color:var(--accent)">💰 Quotation</a>';
    html += '</div>';
    html += '</div>';
    html += '<div style="text-align:right">' + _soStatusBadge(s.status) + '</div>';
    html += '</div>';

    html += '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px;font-size:11px">';
    if (r.readiness.total) {
      html += '<span style="padding:2px 8px;border-radius:8px;background:' + (r.readiness.allReady ? 'rgba(34,197,94,.12)' : 'rgba(245,158,11,.12)') + ';color:' + (r.readiness.allReady ? '#22c55e' : '#f59e0b') + '">📦 ' + r.readiness.readyCount + '/' + r.readiness.total + ' พร้อมส่ง</span>';
    }
    if (r.pendingPRPO) html += '<span style="padding:2px 8px;border-radius:8px;background:rgba(239,68,68,.12);color:#ef4444' + (r.prpoOverdue ? ';font-weight:700' : '') + '">🛒 รอ PR/PO ' + r.pendingPRPO + ' รายการ' + (r.prpoOverdue ? ' (เลยกำหนด ' + r.prpoOverdue + ')' : '') + '</span>';
    if (r.pendingRestock) html += '<span style="padding:2px 8px;border-radius:8px;background:rgba(217,119,6,.12);color:#d97706' + (r.restockOverdue ? ';font-weight:700' : '') + '">⏳ รอของเข้า ' + r.pendingRestock + ' รายการ' + (r.restockOverdue ? ' (เลยกำหนด ' + r.restockOverdue + ')' : '') + '</span>';
    if (r.reserveUrgent) html += '<span style="padding:2px 8px;border-radius:8px;background:rgba(239,68,68,.12);color:#ef4444;font-weight:700" title="ใกล้/เลยกำหนดจองคลัง ดูในแท็บจองคลัง 1021">🔴 จองคลังใกล้หมดเขต ' + r.reserveUrgent + ' รายการ</span>';
    if (r.backdatedQty) html += '<span style="padding:2px 8px;border-radius:8px;background:rgba(234,88,12,.12);color:#ea580c;font-weight:700" title="บันทึกว่าส่งมอบแล้วตอนของยังไม่เข้าสต็อกจริง — รอ PR/PO เข้ามาสะท้อนยอดจริง">⚠️ บันทึกย้อนหลังรอสต็อกจริง ' + r.backdatedQty + ' ชิ้น</span>';
    html += '<span style="padding:2px 8px;border-radius:8px;background:' + (r.credit ? 'rgba(37,99,235,.12);color:#2563eb' : 'var(--bg2);color:var(--text2)') + '">💳 ' + (r.credit ? sanitize(r.credit.status) : 'ไม่ได้ขอเครดิต') + '</span>';
    var _poTrkDoRounds = (typeof _soMigrateLegacyShipment === 'function') ? _soMigrateLegacyShipment(s).filter(function(r) { return r.doNumber; }) : (s.doNumber ? [{ doNumber: s.doNumber }] : []);
    if (_poTrkDoRounds.length) {
      var _poTrkDoTxt = _poTrkDoRounds.length > 1 ? ('×' + _poTrkDoRounds.length) : sanitize(_poTrkDoRounds[0].doNumber);
      var _poTrkDoTitle = _poTrkDoRounds.length > 1 ? ' title="' + sanitize(_poTrkDoRounds.map(function(r) { return r.doNumber; }).join(', ')) + '"' : '';
      html += '<span' + _poTrkDoTitle + ' style="padding:2px 8px;border-radius:8px;background:rgba(139,92,246,.12);color:#8b5cf6">🚚 DO ' + _poTrkDoTxt + '</span>';
    }
    html += _poTrackerInvoiceBadgeHtml(s);
    if (s.pendingSoNumber) html += '<span style="padding:2px 8px;border-radius:8px;background:rgba(245,158,11,.12);color:#f59e0b">🕗 รอเลข SO</span>';
    html += '<span style="padding:2px 8px;border-radius:8px;background:var(--bg2);color:var(--text2)">฿' + nmI(r.total) + '</span>';
    html += '</div>';

    html += '<div onclick="event.stopPropagation()" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">';
    html += _poTrackerAttachSectionHtml(s, 'customerPO', 'PO ลูกค้า', '📄');
    html += _poTrackerAttachSectionHtml(s, 'invoice', 'Invoice', '🧾');
    html += '</div>';

    html += '<div onclick="event.stopPropagation()" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">';
    html += '<button class="btn bsm bo" onclick="copySOSummaryForSalesSupport(\'' + s.id + '\')">📋 Copy สรุป</button>';
    html += '<button class="btn bsm bo" onclick="poTrackerToggleItems(\'' + s.id + '\',event)">' + (poTrackerExpandedItems[s.id] ? '▲ ซ่อนรายการสินค้า' : '▼ รายการสินค้า') + '</button>';
    html += '<button class="btn bsm bo" onclick="poTrackerShowQuickView(\'' + s.id + '\',event)" title="ดูสินค้า/จำนวน/สถานะแบบเร็ว ไม่ต้องเข้าไปหน้าเต็ม">👁️ Quick View</button>';
    html += '</div>';
    if (poTrackerExpandedItems[s.id]) html += '<div onclick="event.stopPropagation()" style="margin-top:8px">' + _poTrackerCardSummaryHtml(s) + '</div>';

    html += '</div>';
  });

  if (poTrackerSelectMode) html += _poTrackerSelectBarHtml();

  el.innerHTML = html;
}

// แถบ bulk action ตอนเปิดโหมด "เลือก" — ดึงออกมาเป็นฟังก์ชันเดียวเพราะใช้ร่วมกันทั้งมุมมองการ์ดและตาราง
// เพิ่มปุ่ม "Export เฉพาะที่เลือก" จากเดิมที่มีแค่ "สรุปของพร้อมส่ง" ปุ่มเดียว (bulk เปลี่ยนสถานะพร้อมกันไม่ทำ เพราะการเปลี่ยนสถานะ
// แต่ละ SO ต้องกรอกข้อมูลเฉพาะใบ เช่น Serial/DO/Invoice — ทำพร้อมกันหลายใบแล้วเสี่ยงกรอกผิดใบมากกว่าจะประหยัดเวลา)
function _poTrackerSelectBarHtml() {
  var selCnt = Object.keys(poTrackerSelected).length;
  return '<div id="poTrkSelBar" class="sel-bar" style="background:var(--card);border-top:2px solid var(--accent);padding:10px 14px;margin-top:12px;border-radius:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">' +
    '<span id="poTrkSelCount" style="font-size:13px;font-weight:600;min-width:80px">' + selCnt + ' รายการที่เลือก</span>' +
    '<button class="btn bo bsm" onclick="togglePOTrackerSelectAll(true)">เลือกทั้งหมด (' + _poTrackerVisibleIds.length + ')</button>' +
    '<button class="btn bo bsm" onclick="togglePOTrackerSelectAll(false)">ยกเลิกเลือก</button>' +
    '<button class="btn bo bsm" id="poTrkSelReadyBtn" ' + (!selCnt ? 'disabled' : '') + ' onclick="showReadySummaryForSelectedPOTracker()">📦 สรุปของพร้อมส่งให้ลูกค้า</button>' +
    '<button class="btn bo bsm" ' + (!selCnt ? 'disabled' : '') + ' onclick="poTrackerExportSelectedXlsx()">📤 Export เฉพาะที่เลือก</button>' +
    '<button class="btn bo bsm" style="margin-left:auto" onclick="togglePOTrackerSelectMode()">✕ ออก</button>' +
    '</div>';
}

// มุมมองตาราง — ทางเลือกแทนการ์ด เวลาต้องไล่ดู PO/SO เยอะๆ ทีเดียว (แบบเดียวกับหน้า "สินค้าตาม Dealer")
// หัวตารางที่เรียงลำดับได้ด้วยการคลิก — ใหม่ ใช้ state poTrackerSort เดิมตัวเดียวกับ select เรียงลำดับในแถบ
// ตัวกรอง (ไม่ได้สร้างระบบเรียงใหม่) แค่เพิ่มทางลัดคลิกหัวคอลัมน์แทนการเปิด dropdown ทุกครั้ง
function _poTrackerSortableTh(label, sortKey, oppositeKey) {
  var active = poTrackerSort === sortKey || (oppositeKey && poTrackerSort === oppositeKey);
  var arrow = poTrackerSort === sortKey ? ' ▼' : (poTrackerSort === oppositeKey ? ' ▲' : '');
  var nextKey = (poTrackerSort === sortKey && oppositeKey) ? oppositeKey : sortKey;
  return '<th style="text-align:left;color:' + (active ? 'var(--accent)' : 'var(--text2)') + ';font-weight:600;padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap;cursor:pointer;user-select:none" ' +
    'title="คลิกเพื่อเรียงลำดับ" onclick="poTrackerSort=\'' + nextKey + '\';render()">' + sanitize(label) + arrow + '</th>';
}
function _poTrackerMainTableHtml(filtered) {
  var html = '<div style="overflow-x:auto">';
  html += '<table style="width:100%;border-collapse:collapse;font-size:11.5px">';
  html += '<tr>';
  html += '<th style="text-align:left;color:var(--text2);font-weight:600;padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">ลำดับ</th>';
  html += '<th style="text-align:left;color:var(--text2);font-weight:600;padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">SO</th>';
  html += _poTrackerSortableTh('Dealer', 'dealer');
  html += _poTrackerSortableTh('วันที่สร้าง', 'newest', 'oldest');
  html += '<th style="text-align:left;color:var(--text2);font-weight:600;padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">วันที่ PO ลูกค้า</th>';
  html += '<th style="text-align:left;color:var(--text2);font-weight:600;padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">สถานะ</th>';
  html += '<th style="text-align:left;color:var(--text2);font-weight:600;padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">Invoice</th>';
  html += '<th style="text-align:left;color:var(--text2);font-weight:600;padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">พร้อมส่ง</th>';
  html += '<th style="text-align:left;color:var(--text2);font-weight:600;padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">เตือน</th>';
  html += _poTrackerSortableTh('มูลค่า', 'amount_desc', 'amount_asc');
  html += '<th style="text-align:left;color:var(--text2);font-weight:600;padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">ดู</th>';
  html += '</tr>';
  filtered.forEach(function(r, idx) {
    var s = r.so;
    var warn = [];
    if (r.prpoOverdue) warn.push('🛒 PR/PO เลยกำหนด ' + r.prpoOverdue);
    if (r.restockOverdue) warn.push('⏳ ของเข้าเลยกำหนด ' + r.restockOverdue);
    if (r.reserveUrgent) warn.push('🔴 จองคลังใกล้หมดเขต ' + r.reserveUrgent);
    if (r.backdatedQty) warn.push('⚠️ รอสต็อกจริง ' + r.backdatedQty);
    html += '<tr style="cursor:pointer" onclick="go(\'soDetail\',{soId:\'' + s.id + '\'})">';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap;color:var(--text2)">' + (idx + 1) + '</td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">' + sanitize(s.soNumber || '-') + '</td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">' + sanitize(s.dealerName || '-') + '</td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">' + fD(s.createdAt) + '</td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">' + fD(s.customerPODate) + '</td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">' + (s.status === 'closed' ? _soClosedBadgeHtml(s) : (SO_STATUS[s.status] ? SO_STATUS[s.status].icon + ' ' + SO_STATUS[s.status].label : '-')) + '</td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap" onclick="event.stopPropagation()">' + (_poTrackerInvoiceBadgeHtml(s) || '<span style="color:var(--text2)">-</span>') + '</td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">' + (r.readiness.total ? r.readiness.readyCount + '/' + r.readiness.total : '-') + '</td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap;color:' + (warn.length ? '#ef4444' : 'var(--text2)') + ';font-weight:' + (warn.length ? '700' : '400') + '">' + (warn.length ? sanitize(warn.join(' · ')) : '-') + '</td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">฿' + nmI(r.total) + '</td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap" onclick="event.stopPropagation()"><button class="btn bsm bo" onclick="poTrackerShowQuickView(\'' + s.id + '\',event)" title="Quick View">👁️</button></td>';
    html += '</tr>';
  });
  html += '</table></div>';
  return html;
}

// Export เฉพาะ SO ที่เลือกไว้ในโหมด "เลือก" — ใช้ implementation เดิมของ Export Excel ทั้งหน้า ส่ง list มาเองแทน
function poTrackerExportSelectedXlsx() {
  var ids = Object.keys(poTrackerSelected);
  if (!ids.length) return;
  var list = ids.map(function(id) { return ST.getOne('salesOrders', id); }).filter(Boolean);
  ensureXLSX().then(function() {
    _poTrackerExportXlsxImpl(list, '-ที่เลือก');
  }).catch(function(e) {
    if (typeof toast === 'function') toast('⚠️ โหลดไลบรารีไม่สำเร็จ: ' + (e && e.message || e), true);
  });
}

function togglePOTrackerSelectMode() {
  poTrackerSelectMode = !poTrackerSelectMode;
  poTrackerSelected = {};
  render();
}

function togglePOTrackerSelect(id) {
  if (poTrackerSelected[id]) delete poTrackerSelected[id];
  else poTrackerSelected[id] = true;
  render();
}

function togglePOTrackerSelectAll(selectAll) {
  if (selectAll) _poTrackerVisibleIds.forEach(function(id) { poTrackerSelected[id] = true; });
  else poTrackerSelected = {};
  render();
}

// ปุ่ม "📦 สรุปของพร้อมส่งให้ลูกค้า" ใน PO Tracker — ใช้ modal/logic เดิมจาก views-so.js (showReadySummaryModal)
// เพราะอ่าน/บันทึกจาก collection salesOrders เดียวกัน ไม่ต้องสร้างใหม่ซ้ำ จำกัดดีลเลอร์เดียวกันเหมือนหน้า Sales Orders
function showReadySummaryForSelectedPOTracker() {
  var ids = Object.keys(poTrackerSelected);
  if (!ids.length) return;
  var list = ids.map(function(id) { return ST.getOne('salesOrders', id); }).filter(Boolean);
  var dealerKeys = {};
  list.forEach(function(s) { dealerKeys[s.dealerId || s.dealerName || '-'] = true; });
  if (Object.keys(dealerKeys).length > 1) { toast('⚠️ เลือก PO/SO ของดีลเลอร์เดียวกันเท่านั้น'); return; }
  showReadySummaryModal(ids);
}

// ไฟล์แนบต่อ PO/SO แยกประเภท (PO ลูกค้า / Invoice) — ใช้ attachments[] เดิมของ SO ร่วมกับหน้า SO Detail
// (ดู attachGalleryHtml ใน utils.js) เพียงเติม category ต่อไฟล์ เพื่อกรองแสดงแยกช่องในหน้านี้
// ช่องลากวาง (drop) + คลิกเลือกไฟล์ในปุ่มเดียวกัน แบบย่อ — ข้อความ MB/Cloud Storage ย้ายไปเป็น tooltip (title) แทนที่จะโชว์ค้างเต็มการ์ด
var POTRACKER_ATTACH_HINT = 'รูป/PDF/Word/Excel ไม่เกิน 10MB ต่อไฟล์ — ลากไฟล์มาวางหรือคลิกเพื่อเลือก (เก็บบน Cloud Storage ต้อง login คลาวด์ก่อน)';
function _poTrackerAttachSectionHtml(s, category, label, icon) {
  var atts = s.attachments || [];
  var dzId = 'podz_' + s.id + '_' + category;
  var html = '<div style="flex:1;min-width:150px">';
  html += '<div id="' + dzId + '" class="potracker-dz" title="' + sanitize(POTRACKER_ATTACH_HINT) + '" ' +
    'ondragover="event.preventDefault();this.classList.add(\'potracker-dz-over\')" ' +
    'ondragleave="this.classList.remove(\'potracker-dz-over\')" ' +
    'ondrop="poTrackerDropAttach(event,\'' + s.id + '\',\'' + category + '\',this)">';
  html += '<label style="display:flex;align-items:center;gap:6px;cursor:pointer;padding:6px 8px">';
  html += '<span style="font-size:14px">' + icon + '</span>';
  html += '<span style="font-size:11px;color:var(--text2);flex:1">' + label + '</span>';
  html += '<span style="font-size:10px;font-weight:700;color:var(--text2)">' + (atts.filter(function(a) { return a.category === category; }).length || '📎') + '</span>';
  html += '<input type="file" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx" style="display:none" onchange="poTrackerAttachFile(\'' + s.id + '\',\'' + category + '\',this)">';
  html += '</label>';
  var thumbs = '';
  atts.forEach(function(a, idx) {
    if (a.category !== category) return;
    thumbs += '<div style="position:relative;width:40px;height:40px">' +
      _attachItemHtml(a, "window.open('" + a.url + "','_blank')") +
      '<button type="button" onclick="event.stopPropagation();poTrackerRemoveAttach(\'' + s.id + '\',' + idx + ')" class="potracker-dz-thumb-remove">✕</button></div>';
  });
  if (thumbs) html += '<div style="display:flex;gap:6px;flex-wrap:wrap;padding:0 8px 6px">' + thumbs + '</div>';
  html += '</div></div>';
  return html;
}

function _poTrackerUploadAttach(soId, category, file) {
  if (!file) return;
  toast('⏳ กำลังอัปโหลด...');
  uploadAttachment(file, 'salesOrders', function(att) {
    if (!att) return;
    att.category = category;
    var so = ST.getOne('salesOrders', soId);
    if (!so) return;
    var attachments = (so.attachments || []).concat([att]);
    ST.update('salesOrders', soId, { attachments: attachments });
    toast('📎 แนบไฟล์แล้ว');
    render();
  });
}

function poTrackerAttachFile(soId, category, inputEl) {
  var file = inputEl.files && inputEl.files[0];
  inputEl.value = '';
  _poTrackerUploadAttach(soId, category, file);
}

// ลากไฟล์มาวางบนช่องแนบ — รับไฟล์แรกที่ถูกวาง ชนิดเดียวกับที่ปุ่มคลิกเลือกไฟล์รับ (รูป/PDF/Word/Excel)
function poTrackerDropAttach(ev, soId, category, zoneEl) {
  ev.preventDefault();
  if (zoneEl) zoneEl.classList.remove('potracker-dz-over');
  var files = ev.dataTransfer && ev.dataTransfer.files;
  var file = files && files[0];
  if (!file) return;
  _poTrackerUploadAttach(soId, category, file);
}

function poTrackerRemoveAttach(soId, idx) {
  var so = ST.getOne('salesOrders', soId);
  if (!so) return;
  var attachments = (so.attachments || []).slice();
  var a = attachments[idx];
  if (!a) return;
  if (!confirm('ลบไฟล์นี้?')) return;
  if (a.path) deleteAttachment(a.path);
  attachments.splice(idx, 1);
  ST.update('salesOrders', soId, { attachments: attachments });
  render();
}

// เปิด/ปิดแผงรายการสินค้า+ปรับยอด Stock ด่วนของ SO ใบนี้ — ตอนเปิดครั้งแรก จำเวลา stockLog ล่าสุดของแต่ละ SKU ไว้เช็ค conflict ตอนบันทึก
function poTrackerToggleItems(soId, ev) {
  if (ev) ev.stopPropagation();
  var opening = !poTrackerExpandedItems[soId];
  poTrackerExpandedItems[soId] = opening;
  if (opening) {
    var so = ST.getAll('salesOrders').find(function(s) { return s.id === soId; });
    (so && so.items || []).forEach(function(it) {
      if (it.sku) poTrackerStockSnapshot[soId + '|' + it.sku] = stockLastLogTime(it.sku);
    });
  }
  render();
}

// สรุปรายการสินค้าของ SO ใบเดียว ตอนกดขยายการ์ด — หน้าตาเดียวกับ "สรุปรายการสินค้า" ใน Pipeline
// (ชิปหมวดหมู่ + ตาราง SKU/Model/QTY/มูลค่า + แถวรวม) ต่างกันตรงเติมคอลัมน์ "สถานะ" ต่อรายการ (bucket เดียวกับแผงสรุป Dealer)
function _poTrackerCardSummaryHtml(s) {
  var items = s.items || [];
  if (!items.length) return '<div style="font-size:12px;color:var(--text2);padding:4px 0 8px">ไม่มีรายการสินค้า</div>';

  var catTotals = {}, totalQty = 0, totalAmt = 0;
  items.forEach(function(it) {
    var qty = Number(it.qty) || 0;
    var cat = _poTrackerItemCategory(it);
    catTotals[cat] = (catTotals[cat] || 0) + qty;
    totalQty += qty;
    totalAmt += qty * (Number(it.unitPrice) || 0);
  });
  var catOrder = (typeof PRODUCT_CATEGORIES !== 'undefined') ? PRODUCT_CATEGORIES.map(function(c) { return c.id; }) : Object.keys(catTotals);
  var catIds = Object.keys(catTotals).sort(function(a, b) { return catOrder.indexOf(a) - catOrder.indexOf(b); });

  var html = '';
  if (catIds.length > 1) {
    html += '<div class="fcd-cats" style="margin-bottom:8px">';
    catIds.forEach(function(cid) {
      var name = (typeof getCategoryName === 'function') ? getCategoryName(cid) : cid;
      html += '<div class="fcd-cat-chip"><span class="fcd-cat-chip-name">' + sanitize(name) + '</span><span class="fcd-cat-chip-qty">' + catTotals[cid] + ' ชิ้น</span></div>';
    });
    html += '</div>';
  }

  html += '<button class="btn bsm bo" style="margin-bottom:6px" onclick="poTrackerCopyItemsTableTSV(\'' + s.id + '\',event)" title="คัดลอกตารางนี้แบบ TSV ไปวางต่อใน Excel/Google Sheets ได้เลย">📋 Copy ตาราง (วางลง Excel ได้)</button>';
  html += '<div style="overflow-x:auto"><table class="fcd-table" style="min-width:100%">';
  html += '<thead><tr><th>SKU</th><th>Model</th><th style="text-align:center">QTY</th><th style="text-align:right">มูลค่า</th><th>สถานะ</th><th style="min-width:140px">คอมเมนต์</th></tr></thead><tbody>';
  items.forEach(function(it, idx) {
    var qty = Number(it.qty) || 0;
    var amt = qty * (Number(it.unitPrice) || 0);
    var b = _poTrackerBucketInfo(_poTrackerItemBucket(it, s));
    html += '<tr>';
    html += '<td style="font-size:11px">' + (it.sku ? sanitize(it.sku) : '-') + '</td>';
    html += '<td>' + sanitize(it.model || '-') + '</td>';
    html += '<td style="text-align:center">' + qty + '</td>';
    html += '<td style="text-align:right">฿' + nmI(amt) + '</td>';
    html += '<td><span style="font-size:10px;font-weight:600;color:' + b.color + '">' + b.icon + ' ' + b.label + '</span>' +
      (!_soIsDone(s.status) ? ' <a href="#" onclick="event.stopPropagation();showSOItemStatusM(\'' + s.id + '\',' + idx + ');return false" style="font-size:10px;color:var(--accent)" title="แก้ไขสถานะรายการนี้">✏️</a>' : '') + '</td>';
    html += '<td><input type="text" value="' + sanitize(it.comment || '') + '" placeholder="พิมพ์โน้ต..." style="width:100%;font-size:11px" onclick="event.stopPropagation()" onblur="poTrackerDealerUpdateItemField(\'' + s.id + '\',' + idx + ',\'comment\',this.value)"></td>';
    html += '</tr>';
  });
  html += '<tr style="font-weight:700;border-top:2px solid var(--border)"><td colspan="2">รวม</td><td style="text-align:center">' + totalQty + '</td><td style="text-align:right">฿' + nmI(totalAmt) + '</td><td></td><td></td></tr>';
  html += '</tbody></table></div>';

  var stockOpen = !!poTrackerExpandedStockEdit[s.id];
  html += '<button class="btn bsm bo" style="margin-top:8px" onclick="poTrackerToggleStockEdit(\'' + s.id + '\',event)">' + (stockOpen ? '▲ ซ่อนช่องปรับยอด Stock' : '🔧 ปรับยอด Stock') + '</button>';
  if (stockOpen) html += _poTrackerItemsPanelHtml(s);
  return html;
}

// คัดลอกตารางรายการสินค้าของ SO ใบนี้เป็น TSV (คั่นด้วย Tab) — วางลง Excel/Google Sheets ได้เลยทั้งตาราง รวมแถวหัวและแถวรวม
function poTrackerCopyItemsTableTSV(soId, ev) {
  if (ev) ev.stopPropagation();
  var s = ST.getOne('salesOrders', soId);
  if (!s || !(s.items || []).length) { toast('ไม่มีรายการสินค้า'); return; }
  var clean = function(v) { return String(v == null ? '' : v).replace(/[\t\n\r]+/g, ' ').trim(); };
  var totalQty = 0, totalAmt = 0;
  var lines = [['SKU', 'Model', 'QTY', 'มูลค่า', 'สถานะ', 'คอมเมนต์'].join('\t')];
  s.items.forEach(function(it) {
    var qty = Number(it.qty) || 0;
    var amt = qty * (Number(it.unitPrice) || 0);
    totalQty += qty;
    totalAmt += amt;
    var b = _poTrackerBucketInfo(_poTrackerItemBucket(it, s));
    lines.push([clean(it.sku || '-'), clean(it.model || '-'), qty, amt, b.label, clean(it.comment || '')].join('\t'));
  });
  lines.push(['รวม', '', totalQty, totalAmt, '', ''].join('\t'));
  copyText(lines.join('\n'), '📋 คัดลอกตารางรายการสินค้าแล้ว (วางลง Excel ได้เลย)');
}

// เปิด/ปิดแผงปรับยอด Stock ด่วน (ซ้อนในแผงสรุปรายการสินค้า) — เปิดครั้งแรกจำเวลา stockLog ล่าสุดไว้เช็ค conflict เหมือนเดิม
function poTrackerToggleStockEdit(soId, ev) {
  if (ev) ev.stopPropagation();
  var opening = !poTrackerExpandedStockEdit[soId];
  poTrackerExpandedStockEdit[soId] = opening;
  if (opening) {
    var so = ST.getAll('salesOrders').find(function(s) { return s.id === soId; });
    (so && so.items || []).forEach(function(it) {
      if (it.sku) poTrackerStockSnapshot[soId + '|' + it.sku] = stockLastLogTime(it.sku);
    });
  }
  render();
}

// แผงต่อรายการสินค้าของ SO: ช่องกรอกยอดต่อคลัง (ดึงคลังจริงจาก getStockLocations() ไม่ hardcode) + ปุ่มบันทึกกลับไป Stock
function _poTrackerItemsPanelHtml(s) {
  var locs = getStockLocations();
  var html = '<div style="margin-top:8px;border-top:1px solid var(--border);padding-top:8px">';
  (s.items || []).forEach(function(it, idx) {
    if (!it.sku) return;
    var lots = stockGetLots(it.sku);
    var inputId = 'poqa_' + s.id + '_' + idx;
    html += '<div style="margin-bottom:10px;padding:8px;background:var(--bg2);border-radius:8px">';
    html += '<div style="font-size:12px;font-weight:600;margin-bottom:6px">' + sanitize(it.model || it.sku) + ' <span style="color:var(--text2);font-weight:400">(' + sanitize(it.sku) + ')</span></div>';
    html += '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:flex-end">';
    locs.forEach(function(loc) {
      var cur = stockLocTotal(lots, loc.code);
      html += '<div style="min-width:90px">';
      html += '<div style="font-size:10px;color:var(--text2)">' + sanitize(loc.name) + ' (' + sanitize(loc.code) + ')</div>';
      html += '<input type="number" min="0" class="inp" id="' + inputId + '_' + sanitize(loc.code) + '" value="' + cur + '" style="width:90px">';
      html += '</div>';
    });
    html += '<button class="btn bsm bp" onclick="poTrackerSaveStockQuick(\'' + s.id + '\',' + idx + ')">💾 บันทึกกลับไป Stock</button>';
    html += '</div></div>';
  });
  html += '</div>';
  return html;
}

// อ่านค่าที่พิมพ์ในแผง เทียบกับยอดปัจจุบัน ส่งเฉพาะคลังที่เปลี่ยนไปให้ stockQuickAdjust (สร้าง lot ปรับยอดแยก ไม่แก้ lot เดิม)
function poTrackerSaveStockQuick(soId, idx) {
  var so = ST.getAll('salesOrders').find(function(s) { return s.id === soId; });
  if (!so) return;
  var it = (so.items || [])[idx];
  if (!it || !it.sku) return;
  var locs = getStockLocations();
  var inputId = 'poqa_' + soId + '_' + idx;
  var lots = stockGetLots(it.sku);
  var deltas = {};
  locs.forEach(function(loc) {
    var elInp = document.getElementById(inputId + '_' + loc.code);
    if (!elInp) return;
    var val = Math.max(0, Math.round(Number(elInp.value) || 0));
    var cur = stockLocTotal(lots, loc.code);
    if (val !== cur) deltas[loc.code] = val;
  });
  if (!Object.keys(deltas).length) { toast('ไม่มีอะไรเปลี่ยน'); return; }
  var p = getProductBySku(it.sku);
  var productName = it.model || (p && p.name) || it.sku;
  var ref = so.customerPO ? so.customerPO : (so.soNumber ? ('SO ' + so.soNumber) : soId);
  var sinceTs = poTrackerStockSnapshot[soId + '|' + it.sku];
  var ok = stockQuickAdjust(it.sku, productName, deltas, { note: 'ปรับยอดด่วนจากหน้า PO ' + ref, sinceTs: sinceTs });
  if (ok) {
    poTrackerStockSnapshot[soId + '|' + it.sku] = stockLastLogTime(it.sku);
    toast('💾 บันทึกยอด Stock แล้ว');
    render();
  }
}

// ---------------------------------------------------------------- export .xlsx จริง (ไม่ใช่ copy/TSV เหมือน mockup)

function poTrackerExportXlsx() {
  ensureXLSX().then(function() {
    _poTrackerExportXlsxImpl();
  }).catch(function(e) {
    if (typeof toast === 'function') toast('⚠️ โหลดไลบรารีไม่สำเร็จ: ' + (e && e.message || e), true);
  });
}

// soList: ให้มาเอง (เช่นจากปุ่ม export เฉพาะ Dealer) ไม่งั้นดึงทั้งหมด — filenameSuffix ต่อท้ายชื่อไฟล์ (เช่น '-ชื่อDealer')
function _poTrackerExportXlsxImpl(soList, filenameSuffix) {
  var all = soList || ST.getAll('salesOrders').slice().sort(function(a, b) { return (b.createdAt || '').localeCompare(a.createdAt || ''); });
  if (!all.length) { toast('ไม่มี SO ให้ export'); return; }

  // ชีต 1: ภาพรวมต่อ PO/SO
  var overviewHeader = ['PO ลูกค้า', 'SO Number', 'Dealer', 'เลขที่โครงการ (Project ID)', 'ชื่อโครงการ', 'สถานะ', 'พร้อมส่ง', 'เครดิต', 'จำนวนวันเครดิต', 'ผู้อนุมัติเครดิต', 'PR ภายใน', 'DO Number', 'Invoice Number', 'วันที่ Invoice', 'ยอดรวม (ไม่รวม VAT)', 'สร้างเมื่อ'];
  var overviewRows = all.map(function(s) {
    var readiness = soComputeReadiness(s);
    var credit = creditRequestOpenForSO(s.id);
    // รวม DO/Invoice ของ "ทุกรอบ" ที่เคยบันทึก คั่นด้วย ; — กันเลขรอบแรกๆ หายไปตอนแบ่งส่งหลายรอบ (เดิมใช้แค่ s.doNumber/invoiceNumber ซึ่ง mirror รอบล่าสุด)
    var _xlsShipRounds = (typeof _soMigrateLegacyShipment === 'function') ? _soMigrateLegacyShipment(s) : [];
    var _xlsDoNums = _xlsShipRounds.filter(function(r) { return r.doNumber; }).map(function(r) { return r.doNumber; });
    var _xlsInvNums = _xlsShipRounds.filter(function(r) { return r.invoiceNumber; }).map(function(r) { return r.invoiceNumber + (r.invoiceDate ? ' (' + fD(r.invoiceDate) + ')' : ''); });
    return [
      s.customerPO || '', s.soNumber || '', s.dealerName || '',
      (typeof _soDisplayProjectId === 'function' ? _soDisplayProjectId(s) : (s.projectId || s.runrateProjectId || '')), s.projectName || '',
      (SO_STATUS[s.status] || {}).label || s.status || '',
      readiness.total ? (readiness.readyCount + '/' + readiness.total) : '-',
      credit ? credit.status : 'ยังไม่ได้ขอ',
      credit ? (credit.creditDaysRequested || '') : '',
      credit ? (credit.approvedBy || '') : '',
      s.prNumber || '', (_xlsDoNums.length ? _xlsDoNums.join('; ') : (s.doNumber || '')), (_xlsInvNums.length ? _xlsInvNums.join('; ') : (s.invoiceNumber || '')), s.invoiceDate ? fD(s.invoiceDate) : '',
      _poTrackerSOTotal(s),
      s.createdAt ? s.createdAt.slice(0, 10) : ''
    ];
  });
  var wsOverview = XLSX.utils.aoa_to_sheet([overviewHeader].concat(overviewRows));
  wsOverview['!cols'] = [{ wch: 16 }, { wch: 14 }, { wch: 22 }, { wch: 18 }, { wch: 22 }, { wch: 16 }, { wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 16 }, { wch: 12 }];

  // ชีต 2: รายการสินค้าต่อบรรทัด — คอลัมน์ตรงกับ Excel ที่ทีมใช้จริง (No/SKU/รายการสินค้า/จำนวน/ราคาต่อหน่วย/ราคารวม/Remark)
  // + คอลัมน์ความพร้อมส่ง (สถานะ/รับก่อนได้/พร้อมส่งตอนนี้/ขาดอีก/วันที่จองถึง) ใช้ตัดสินใจตอนส่งสรุปให้ลูกค้าว่ารับอันไหนก่อนได้
  var itemHeader = ['PO ลูกค้า', 'SO Number', 'Dealer', 'เลขที่โครงการ (Project ID)', 'ชื่อโครงการ', 'No.', 'SKU', 'รายการสินค้า', 'จำนวน', 'ราคาต่อหน่วย', 'ราคารวม',
    'สถานะความพร้อม', 'รับก่อนได้', 'จำนวนพร้อมส่งตอนนี้', 'จำนวนค้าง/ขาดอีก', 'วันที่พร้อม/จองถึง', 'Remark'];
  var itemRows = [];
  all.forEach(function(s) {
    var pid = (typeof _soDisplayProjectId === 'function' ? _soDisplayProjectId(s) : (s.projectId || s.runrateProjectId || ''));
    (s.items || []).forEach(function(it, idx) {
      var qty = Number(it.qty) || 0;
      var price = Number(it.unitPrice) || 0;
      var r = _poTrackerItemReadinessForExport(it, s);
      itemRows.push([s.customerPO || '', s.soNumber || '', s.dealerName || '', pid, s.projectName || '', idx + 1, it.sku || '', it.model || '', qty, price, qty * price,
        r.statusLabel, r.canAcceptFirst, r.readyNowQty, r.shortageQty, r.waitUntilDate, _poTrackerItemRemark(it, s)]);
    });
  });
  var wsItems = XLSX.utils.aoa_to_sheet([itemHeader].concat(itemRows));
  wsItems['!cols'] = [{ wch: 16 }, { wch: 14 }, { wch: 22 }, { wch: 18 }, { wch: 22 }, { wch: 5 }, { wch: 14 }, { wch: 28 }, { wch: 8 }, { wch: 12 }, { wch: 14 },
    { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 34 }];

  var wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, wsOverview, 'ภาพรวม');
  XLSX.utils.book_append_sheet(wb, wsItems, 'รายการสินค้า');
  _poTrackerAddDealerSheets(wb, all);
  XLSX.writeFile(wb, 'po-tracker-export' + (filenameSuffix || '') + '-' + _td() + '.xlsx');
  toast('📤 Export PO Tracker แล้ว (' + all.length + ' PO/SO, ' + itemRows.length + ' รายการ)');
}

// เพิ่ม 1 ชีตต่อ Dealer สรุปรายการสินค้า จัดกลุ่มตาม PO ลูกค้า (เรียง PO ก่อน แล้วค่อยรายการในนั้น) มีแถวหัว PO + แถวรวมท้ายกลุ่ม
// ชื่อชีตตัดให้ไม่เกิน 31 ตัวอักษร (ข้อจำกัดของ Excel) และกันชื่อซ้ำกันหลัง normalize/ตัด
function _poTrackerAddDealerSheets(wb, all) {
  var byDealer = {};
  var dealerOrder = [];
  all.forEach(function(s) {
    var d = s.dealerName || '(ไม่ระบุ Dealer)';
    if (!byDealer[d]) { byDealer[d] = []; dealerOrder.push(d); }
    byDealer[d].push(s);
  });
  dealerOrder.sort();

  // + คอลัมน์ความพร้อมส่ง เหมือนชีตรายการสินค้าหลัก — และเรียงรายการพร้อมส่ง/ส่งแล้วขึ้นก่อนในแต่ละ PO พร้อมสรุปจำนวนพร้อมส่งต่อ PO
  // ใช้ตัดสินใจได้ไวตอนส่งสรุปให้ลูกค้าว่ารับอันไหนก่อนได้
  var header = ['No.', 'SKU', 'รายการสินค้า', 'จำนวน', 'ราคาต่อหน่วย', 'ราคารวม', 'ส่งแล้ว', 'คงเหลือ',
    'สถานะความพร้อม', 'รับก่อนได้', 'จำนวนพร้อมส่งตอนนี้', 'จำนวนค้าง/ขาดอีก', 'วันที่พร้อม/จองถึง', 'Remark', 'เลขที่โครงการ (Project ID)', 'ชื่อโครงการ'];
  var usedNames = {};
  dealerOrder.forEach(function(dealerName) {
    var sos = byDealer[dealerName].slice().sort(function(a, b) { return (a.customerPO || '').localeCompare(b.customerPO || ''); });
    var rows = [header];
    sos.forEach(function(s) {
      var pid = (typeof _soDisplayProjectId === 'function' ? _soDisplayProjectId(s) : (s.projectId || s.runrateProjectId || ''));
      rows.push(['PO ' + (s.customerPO || '-') + (s.soNumber ? ' / SO ' + s.soNumber : ''), '', '', '', '', '', '', '', '', '', '', '', '', '', pid, s.projectName || '']);
      var subtotal = 0;
      var readyItemCount = 0, readyQtySum = 0;
      var itemsWithReadiness = (s.items || []).map(function(it, idx) {
        var qty = Number(it.qty) || 0;
        var price = Number(it.unitPrice) || 0;
        var info = (it.sku && typeof stockSOItemReadyInfo === 'function') ? stockSOItemReadyInfo(it.sku, qty, s) : null;
        var delivered = Math.min(qty, (info && info.deliveredForThisSO) || 0);
        var r = _poTrackerItemReadinessForExport(it, s);
        return { idx: idx, it: it, qty: qty, price: price, delivered: delivered, r: r };
      }).sort(function(a, b) { return POTRACKER_BUCKET_SORT_PRIORITY[a.r.bucket] - POTRACKER_BUCKET_SORT_PRIORITY[b.r.bucket]; });
      itemsWithReadiness.forEach(function(x) {
        var amount = x.qty * x.price;
        subtotal += amount;
        if (x.r.canAcceptFirst) { readyItemCount++; readyQtySum += x.qty; }
        rows.push([x.idx + 1, x.it.sku || '', x.it.model || '', x.qty, x.price, amount, x.delivered, x.qty - x.delivered,
          x.r.statusLabel, x.r.canAcceptFirst, x.r.readyNowQty, x.r.shortageQty, x.r.waitUntilDate, _poTrackerItemRemark(x.it, s), pid, s.projectName || '']);
      });
      rows.push(['', '', 'รวม PO นี้', '', '', subtotal, '', '',
        readyItemCount ? '📦 พร้อมส่งแล้ว ' + readyItemCount + '/' + itemsWithReadiness.length + ' รายการ (' + readyQtySum + ' ชิ้น)' : 'ยังไม่มีรายการพร้อมส่ง', '', '', '', '', '', '', '']);
    });

    var sheetName = dealerName.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Dealer';
    if (usedNames[sheetName]) {
      usedNames[sheetName]++;
      sheetName = sheetName.slice(0, 28) + '-' + usedNames[sheetName];
    } else {
      usedNames[sheetName] = 1;
    }

    var ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{ wch: 26 }, { wch: 14 }, { wch: 28 }, { wch: 8 }, { wch: 12 }, { wch: 14 }, { wch: 9 }, { wch: 9 },
      { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 34 }, { wch: 18 }, { wch: 22 }];
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  });
}

// ==================================================================
// Export/Import "แบบฟอร์มแก้ไข" ของ PO Tracker — ต่างจาก Export Excel ปกติ (ซึ่งเป็นรายงานอ่านอย่างเดียว
// มีคอลัมน์คำนวณจาก stock จริงปนอยู่) ไฟล์นี้ออกแบบมาให้แก้ค่าแล้ว import กลับเข้าระบบได้โดยตรง
// - คอลัมน์ SO_ID/ITEM_IDX/SKU เป็น key ซ่อน ห้ามแก้ — ใช้ยืนยันว่าแถวที่ import กลับมาคือ item เดิมจริงๆ
//   (ไลบรารี SheetJS รุ่น community ที่ใช้อยู่ไม่รองรับ sheet protection/data validation ตอนเขียนไฟล์ จึงป้องกัน
//   ด้วยการเช็ค SKU ตรงกับของเดิมตอน import แทน ถ้าไม่ตรงถือว่าแถวถูกสลับ/แทรก แล้ว reject ทั้งแถว)
// - คอลัมน์ 🔒 เป็นค่าจาก stock จริง (เหมือนหน้า Export Excel ปกติ) ใส่มาให้ดูอ้างอิงเท่านั้น ไม่ถูกอ่านตอน import
// - คอลัมน์ enum (สถานะ SO/ประเภทแหล่งที่มา/สถานะ PR/PO) ไม่มี dropdown จริงในไฟล์ (ข้อจำกัดไลบรารี) ต้องกรอกเป็น
//   label ให้ตรงกับชีต "📖 คำแนะนำ" เท่านั้น — ถ้าไม่ตรง import จะ reject แถวนั้น ไม่เดาค่าให้
// - ทุกการ import ต้องผ่านหน้า preview (เดิม→ใหม่ ทุกฟิลด์ที่เปลี่ยน + รายการที่ถูก reject พร้อมเหตุผล) และติ๊ก
//   ยืนยันก่อนบันทึกจริง แล้วมีปุ่ม Undo ย้อนกลับได้ทันทีหลัง apply (เก็บ snapshot ไว้ในตัวแปร session เท่านั้น)
var POTRACKER_IMPORT_HEADERS = {
  soId: 'SO_ID (ห้ามแก้)', itemIdx: 'ITEM_IDX (ห้ามแก้)', sku: 'SKU (ห้ามแก้)',
  po: 'PO ลูกค้า', soNumber: 'SO Number', dealer: 'Dealer', product: 'สินค้า',
  readyStatus: '🔒 สถานะความพร้อม (อ้างอิงอย่างเดียว)', readyDate: '🔒 วันที่พร้อม/จองถึง (อ้างอิงอย่างเดียว)',
  status: 'สถานะ SO', sourceType: 'ประเภทแหล่งที่มา', qty: 'จำนวน', unitPrice: 'ราคาต่อหน่วย',
  comment: 'คอมเมนต์', link: 'Link', prNumber: 'เลขที่ PR ภายใน', prpoStatus: 'สถานะ PR/PO',
  reserveDate: 'วันที่จอง', reserveExpiryDate: 'วันที่หมดจอง/ครบกำหนด',
  // 🔒 ใช้เช็คว่า SO ถูกแก้ไขในหน้าเว็บไปแล้วหลัง export ไฟล์นี้หรือยัง (กันไฟล์เก่าที่กรอกทิ้งไว้นานมาทับข้อมูลใหม่กว่าโดยไม่รู้ตัว)
  // ไฟล์ export เก่าก่อนมีคอลัมน์นี้จะไม่มีค่า — ถือว่าไม่รู้ ไม่เตือน (backward compatible)
  exportedAt: '🔒 แก้ไขล่าสุดตอน Export (ระบบ)'
};

function poTrackerExportEditTemplateXlsx(soList, filenameSuffix) {
  ensureXLSX().then(function() {
    _poTrackerExportEditTemplateXlsxImpl(soList, filenameSuffix);
  }).catch(function(e) {
    if (typeof toast === 'function') toast('⚠️ โหลดไลบรารีไม่สำเร็จ: ' + (e && e.message || e), true);
  });
}

function _poTrackerSourceTypeLabel(key) { return (_soItemSourceTypes()[key || ''] || {}).label || (key || ''); }
function _poTrackerSoStatusLabel(key) { return (SO_STATUS[key] || {}).label || (key || ''); }

function _poTrackerExportEditTemplateXlsxImpl(soList, filenameSuffix) {
  var all = soList || ST.getAll('salesOrders').slice().sort(function(a, b) { return (b.createdAt || '').localeCompare(a.createdAt || ''); });
  if (!all.length) { toast('ไม่มี SO ให้ export'); return; }
  var cfg = getConfig();
  var H = POTRACKER_IMPORT_HEADERS;

  var rows = [];
  all.forEach(function(s) {
    (s.items || []).forEach(function(it, idx) {
      var r = _poTrackerItemReadinessForExport(it, s);
      var row = {};
      row[H.soId] = s.id; row[H.itemIdx] = idx; row[H.sku] = it.sku || '';
      row[H.po] = s.customerPO || ''; row[H.soNumber] = s.soNumber || ''; row[H.dealer] = s.dealerName || ''; row[H.product] = it.model || it.sku || '';
      row[H.readyStatus] = r.statusLabel; row[H.readyDate] = r.waitUntilDate;
      row[H.status] = _poTrackerSoStatusLabel(s.status);
      row[H.sourceType] = _poTrackerSourceTypeLabel(it.sourceType);
      row[H.qty] = Number(it.qty) || 0;
      row[H.unitPrice] = Number(it.unitPrice) || 0;
      row[H.comment] = it.comment || '';
      row[H.link] = it.link || '';
      row[H.prNumber] = it.prNumber || '';
      row[H.prpoStatus] = (cfg.prpoStatuses || []).filter(function(p) { return p.id === it.prpoStatus; }).map(function(p) { return p.name; })[0] || '';
      row[H.reserveDate] = it.reserveDate || '';
      row[H.reserveExpiryDate] = it.reserveExpiryDate || '';
      row[H.exportedAt] = s.updatedAt || s.createdAt || '';
      rows.push(row);
    });
  });
  if (!rows.length) { toast('⚠️ ไม่มีรายการสินค้าให้ export'); return; }

  var wb = XLSX.utils.book_new();

  // ชีตคำแนะนำ + รายชื่อค่าที่ใส่ได้ของแต่ละคอลัมน์ enum (ไม่มี dropdown จริงเพราะข้อจำกัดไลบรารี ต้อง copy label ให้ตรง)
  var guide = [];
  guide.push(['📖 คำแนะนำการแก้ไขและ Import กลับ']);
  guide.push(['']);
  guide.push(['1. ห้ามแก้ 3 คอลัมน์แรก (SO_ID / ITEM_IDX / SKU) ของชีต "แก้ไขรายการ" — ใช้ยืนยันว่าเป็นแถวเดิม ถ้าแก้ import จะ reject แถวนั้น']);
  guide.push(['2. คอลัมน์ที่ขึ้นต้นด้วย 🔒 เป็นข้อมูลอ้างอิงจาก stock จริง ดูได้อย่างเดียว แก้แล้วไม่มีผลตอน import']);
  guide.push(['3. ห้ามลบ/เพิ่ม/สลับแถว — ถ้าต้องการเพิ่ม/ลบรายการสินค้าให้ทำผ่านหน้าเว็บตามปกติ']);
  guide.push(['4. คอลัมน์ "สถานะ SO", "ประเภทแหล่งที่มา", "สถานะ PR/PO" ต้องกรอกเป็นข้อความให้ตรงกับรายการด้านล่างทุกตัวอักษร (ไม่มี dropdown ให้เลือกในไฟล์นี้) ถ้าพิมพ์ไม่ตรง ระบบจะปฏิเสธการแก้ไขค่านั้นแถวนั้น ไม่เดาค่าให้']);
  guide.push(['5. เว้นคอลัมน์ "จำนวน"/"ราคาต่อหน่วย" ไว้ว่าง = ไม่แก้ค่าเดิม ถ้ากรอกต้องเป็นเลข ≥ 0']);
  guide.push(['6. เว้นคอลัมน์ข้อความ (คอมเมนต์/Link/เลขที่ PR) ไว้ว่าง = ลบค่าเดิมให้เป็นค่าว่าง (เพราะตอน export เติมค่าเดิมมาให้แล้ว)']);
  guide.push(['7. ก่อน import จริงจะมีหน้าสรุปให้ตรวจทุกการเปลี่ยนแปลง (เดิม→ใหม่) และรายการที่ถูกปฏิเสธ ต้องติ๊กยืนยันก่อนบันทึก']);
  guide.push(['']);
  guide.push(['ค่าที่ใส่ได้ — สถานะ SO']);
  Object.keys(SO_STATUS).forEach(function(k) { guide.push(['', SO_STATUS[k].label]); });
  guide.push(['']);
  guide.push(['ค่าที่ใส่ได้ — ประเภทแหล่งที่มา']);
  var srcTypesGuide = _soItemSourceTypes();
  Object.keys(srcTypesGuide).forEach(function(k) { guide.push(['', srcTypesGuide[k].label]); });
  guide.push(['']);
  guide.push(['ค่าที่ใส่ได้ — สถานะ PR/PO (ค่า ณ ตอน export นี้ — ถ้ามีการเพิ่ม/แก้ที่ ⚙️ ตั้งค่าหลังจากนี้ ให้ export ใหม่)']);
  (cfg.prpoStatuses || []).forEach(function(p) { guide.push(['', p.name]); });
  guide.push(['', '(เว้นว่าง = ยังไม่ระบุ)']);
  var wsGuide = XLSX.utils.aoa_to_sheet(guide);
  wsGuide['!cols'] = [{ wch: 4 }, { wch: 60 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, '📖 คำแนะนำ');

  var ws = XLSX.utils.json_to_sheet(rows, { header: Object.keys(H).map(function(k) { return H[k]; }) });
  ws['!cols'] = [{ wch: 24 }, { wch: 10 }, { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 22 }, { wch: 26 },
    { wch: 20 }, { wch: 18 }, { wch: 16 }, { wch: 20 }, { wch: 8 }, { wch: 12 }, { wch: 28 }, { wch: 22 }, { wch: 14 }, { wch: 16 }, { wch: 12 }, { wch: 14 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, ws, 'แก้ไขรายการ');

  XLSX.writeFile(wb, 'po-tracker-edit-template' + (filenameSuffix || '') + '-' + _td() + '.xlsx');
  toast('📝 Export แบบฟอร์มแก้ไขแล้ว (' + rows.length + ' รายการ) — อ่านชีต "📖 คำแนะนำ" ก่อนแก้');
}

function showPoTrackerImportModal() {
  _poTrkImportSearchTerm = '';
  var html = '<div class="hint" style="margin-bottom:8px">ใช้ไฟล์ที่ได้จากปุ่ม "📝 Export แบบฟอร์มแก้ไข" เท่านั้น (ต้องมีชีต "แก้ไขรายการ" พร้อมคอลัมน์ SO_ID/ITEM_IDX/SKU) — ห้ามแก้ 3 คอลัมน์นั้น แก้ได้แค่คอลัมน์อื่น แล้วอัปโหลดไฟล์กลับมาที่นี่ หลัง preview ขึ้นแล้ว ค้นหา/ติ๊กเลือกเฉพาะแถวที่ต้องการ import ได้ก่อนกดบันทึกจริง</div>';
  html += '<input type="file" id="poTrkImpFile" accept=".xlsx,.xls" class="fi" onchange="previewPoTrackerImport(this)">';
  html += '<div id="poTrkImpPreview"></div>';
  html += '<label class="hint" id="poTrkImpConfirmWrap" style="display:none;margin-top:10px;display:flex;gap:6px;align-items:flex-start">' +
    '<input type="checkbox" id="poTrkImpConfirm" style="margin-top:3px"> <span>ฉันตรวจสอบรายการเปลี่ยนแปลงที่ "✅ เลือกไว้" ด้านบนแล้ว และต้องการบันทึกทับข้อมูลเดิม</span></label>';
  html += '<button class="btn bp btn-full" id="poTrkImpBtn" style="margin-top:8px;display:none" onclick="applyPoTrackerImport()">💾 บันทึกเฉพาะรายการที่เลือกไว้</button>';
  html += '<div id="poTrkImpUndoWrap"></div>';
  openM('📥 Import แบบฟอร์มแก้ไข PO Tracker', html);
}

// state ของหน้า preview import — ไม่เก็บใน window._poTrkImportPending เพราะอันนั้นคือผลจากการ parse ไฟล์
// (parse ใหม่ทุกครั้งที่เลือกไฟล์) ส่วนพวกนี้คือ UI state ของหน้า preview เอง อยู่ได้ข้ามการ re-render
var _poTrkImportSearchTerm = '';
var _poTrkImportSel = { items: {}, status: {} }; // key: soId+'|'+idx หรือ soId → true/false (เลือก/ไม่เลือกจะ import)

function _poTrackerImportSearchChanged(v) {
  _poTrkImportSearchTerm = (v || '').trim().toLowerCase();
  _poTrackerRenderImportPreview();
}
function _poTrackerImportToggleItem(key, checked) { _poTrkImportSel.items[key] = checked; _poTrackerRenderImportPreview(); }
function _poTrackerImportToggleStatus(soId, checked) { _poTrkImportSel.status[soId] = checked; _poTrackerRenderImportPreview(); }
function _poTrackerImportBulkSelectFiltered(val) {
  var pending = window._poTrkImportPending;
  if (!pending) return;
  var view = _poTrackerImportFilteredView();
  view.statusRows.forEach(function(r) { _poTrkImportSel.status[r.soId] = val; });
  view.itemRows.forEach(function(r) { _poTrkImportSel.items[r.key] = val; });
  _poTrackerRenderImportPreview();
}

function _poTrackerImportMatches(hay) { return !_poTrkImportSearchTerm || hay.toLowerCase().indexOf(_poTrkImportSearchTerm) !== -1; }

// รวมข้อมูลที่ parse ไว้ (pending) เข้ากับคำค้นหาปัจจุบัน — คืนรายการที่ "ตรงกับคำค้นหา" (ใช้ทั้งแสดงผลและ bulk select)
function _poTrackerImportFilteredView() {
  var pending = window._poTrkImportPending;
  var statusRows = [], itemRows = [];
  if (!pending) return { statusRows: statusRows, itemRows: itemRows };
  Object.keys(pending.statusBySO).forEach(function(soId) {
    var c = pending.statusBySO[soId], so = ST.getOne('salesOrders', soId);
    if (!so) return;
    if (_poTrackerImportMatches(so.soNumber + ' ' + so.dealerName)) statusRows.push({ soId: soId, so: so, change: c });
  });
  Object.keys(pending.changedBySO).forEach(function(soId) {
    var g = pending.changedBySO[soId];
    g.items.forEach(function(x) {
      var key = soId + '|' + x.idx;
      if (_poTrackerImportMatches(g.so.soNumber + ' ' + g.so.dealerName + ' ' + (x.it.sku || '') + ' ' + (x.it.model || ''))) {
        itemRows.push({ key: key, soId: soId, so: g.so, x: x });
      }
    });
  });
  return { statusRows: statusRows, itemRows: itemRows };
}

function previewPoTrackerImport(input) {
  ensureXLSX().then(function() {
    _previewPoTrackerImport_impl(input);
  }).catch(function(e) {
    if (typeof toast === 'function') toast('⚠️ โหลดไลบรารีไม่สำเร็จ: ' + (e && e.message || e), true);
  });
}

// เลขวันที่จาก Excel มาได้ทั้ง string / serial number / Date object ขึ้นกับการตั้งค่าเครื่องผู้ใช้ — แปลงให้เป็น YYYY-MM-DD เสมอ
function _poTrackerParseDateCell(v) {
  if (v === '' || v === null || v === undefined) return { ok: true, val: '' };
  if (v instanceof Date && !isNaN(v)) return { ok: true, val: v.toISOString().slice(0, 10) };
  if (typeof v === 'number') {
    var d = (typeof XLSX !== 'undefined' && XLSX.SSF && XLSX.SSF.parse_date_code) ? XLSX.SSF.parse_date_code(v) : null;
    if (d) return { ok: true, val: d.y + '-' + String(d.m).padStart(2, '0') + '-' + String(d.d).padStart(2, '0') };
    return { ok: false };
  }
  var s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return { ok: true, val: s.slice(0, 10) };
  var parsed = new Date(s);
  if (!isNaN(parsed)) return { ok: true, val: parsed.toISOString().slice(0, 10) };
  return { ok: false };
}

function _poTrackerFindEnumKeyByLabel(map, label) {
  var want = String(label || '').trim();
  if (!want) return { ok: true, key: '' };
  var found = Object.keys(map).filter(function(k) { return (map[k].label || '').trim() === want; })[0];
  return found !== undefined ? { ok: true, key: found } : { ok: false };
}

function _previewPoTrackerImport_impl(input) {
  var file = input.files[0];
  if (!file) return;
  var H = POTRACKER_IMPORT_HEADERS;
  var cfg = getConfig();
  var reader = new FileReader();
  reader.onload = function(e) {
    var wb = XLSX.read(e.target.result, { type: 'array', cellDates: true });
    var sheetName = wb.SheetNames.indexOf('แก้ไขรายการ') !== -1 ? 'แก้ไขรายการ' : wb.SheetNames[0];
    var ws = wb.Sheets[sheetName];
    var rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
    var prev = document.getElementById('poTrkImpPreview');
    if (!prev) return;
    if (!rows.length) { prev.innerHTML = '<div style="color:#ef4444;font-size:12px">ไม่พบข้อมูลในไฟล์</div>'; return; }

    var changedBySO = {}; // soId -> { so, changes: [{idx, fields:[{key,label,old,new,big}]}] }
    var rejects = []; // { rowNum, reason }
    var soStatusCandidates = {}; // soId -> { value: count }
    var staleSO = {}; // soId -> so — ไฟล์ export ไว้ก่อนที่ SO นี้จะถูกแก้ไขในหน้าเว็บอีกรอบ (updatedAt ไม่ตรง) เสี่ยงทับข้อมูลใหม่กว่า

    rows.forEach(function(r, i) {
      var rowNum = i + 2; // +1 header, +1 1-indexed
      var soId = String(r[H.soId] || '').trim();
      var itemIdx = parseInt(r[H.itemIdx], 10);
      var sku = String(r[H.sku] || '').trim();
      if (!soId || isNaN(itemIdx)) { rejects.push({ rowNum: rowNum, reason: 'ไม่มี SO_ID/ITEM_IDX (แถวนี้อาจถูกแก้คอลัมน์ key)' }); return; }
      var so = ST.getOne('salesOrders', soId);
      if (!so) { rejects.push({ rowNum: rowNum, reason: 'ไม่พบ SO (SO_ID=' + soId + ')' }); return; }
      var it = (so.items || [])[itemIdx];
      if (!it) { rejects.push({ rowNum: rowNum, reason: 'ไม่พบรายการสินค้าลำดับนี้ใน SO ' + (so.soNumber || soId) + ' (แถว/ลำดับอาจถูกลบหรือสลับไปแล้ว)' }); return; }
      if ((it.sku || '') !== sku) { rejects.push({ rowNum: rowNum, reason: 'SKU ไม่ตรงกับแถวเดิมใน SO ' + (so.soNumber || soId) + ' (ไฟล์มี "' + sku + '" ของจริงคือ "' + (it.sku || '') + '") — ข้ามทั้งแถวเพื่อความปลอดภัย' }); return; }

      var exportedAt = String(r[H.exportedAt] || '').trim();
      var currentUpdatedAt = so.updatedAt || so.createdAt || '';
      if (exportedAt && currentUpdatedAt && exportedAt !== currentUpdatedAt) staleSO[soId] = so;

      var fields = [];
      var rowRejects = [];

      // สถานะ SO — เก็บ candidate ไว้ก่อน ตัดสินใจทีหลังตอนรวมทุกแถวของ SO เดียวกัน (กันกรณีแก้ไม่ตรงกันในหลายแถว)
      var statusLookup = _poTrackerFindEnumKeyByLabel(SO_STATUS, r[H.status]);
      if (!statusLookup.ok) {
        rowRejects.push('สถานะ SO ไม่ถูกต้อง: "' + r[H.status] + '" (ไม่ตรงกับรายการในชีตคำแนะนำ)');
      } else if (!statusLookup.key) {
        rowRejects.push('สถานะ SO ห้ามเว้นว่าง');
      } else {
        soStatusCandidates[soId] = soStatusCandidates[soId] || {};
        soStatusCandidates[soId][statusLookup.key] = (soStatusCandidates[soId][statusLookup.key] || 0) + 1;
      }

      // ประเภทแหล่งที่มา
      var srcLookup = _poTrackerFindEnumKeyByLabel(_soItemSourceTypes(), r[H.sourceType]);
      if (!srcLookup.ok) {
        rowRejects.push('ประเภทแหล่งที่มาไม่ถูกต้อง: "' + r[H.sourceType] + '"');
      } else if (srcLookup.key !== (it.sourceType || '')) {
        fields.push({ key: 'sourceType', label: 'ประเภทแหล่งที่มา', old: _poTrackerSourceTypeLabel(it.sourceType), newVal: srcLookup.key, newLabel: _poTrackerSourceTypeLabel(srcLookup.key) });
      }

      // จำนวน / ราคาต่อหน่วย — ว่าง = ไม่แก้, ต้อง >= 0
      [['qty', H.qty, 'จำนวน'], ['unitPrice', H.unitPrice, 'ราคาต่อหน่วย']].forEach(function(t) {
        var key = t[0], raw = r[t[1]], label = t[2];
        if (raw === '' || raw === null || raw === undefined) return;
        var num = Number(raw);
        if (isNaN(num) || num < 0) { rowRejects.push(label + 'ไม่ถูกต้อง: "' + raw + '" (ต้องเป็นเลข ≥ 0 หรือเว้นว่างไว้ถ้าไม่แก้)'); return; }
        var old = Number(it[key]) || 0;
        if (num !== old) {
          var big = old > 0 && Math.abs(num - old) / old > 0.5;
          fields.push({ key: key, label: label, old: old, newVal: num, newLabel: String(num), big: big });
        }
      });

      // ข้อความอิสระ — ว่าง = ลบค่าเดิม (เพราะ export เติมค่าเดิมมาให้แล้ว)
      [['comment', H.comment, 'คอมเมนต์'], ['link', H.link, 'Link'], ['prNumber', H.prNumber, 'เลขที่ PR ภายใน']].forEach(function(t) {
        var key = t[0], raw = String(r[t[1]] || '').trim(), label = t[2];
        var old = String(it[key] || '').trim();
        if (raw !== old) fields.push({ key: key, label: label, old: old || '(ว่าง)', newVal: raw, newLabel: raw || '(ว่าง)' });
      });

      // สถานะ PR/PO
      var prpoRaw = String(r[H.prpoStatus] || '').trim();
      var prpoMatch = !prpoRaw ? { ok: true, id: '' } : (function() {
        var f = (cfg.prpoStatuses || []).filter(function(p) { return p.name === prpoRaw; })[0];
        return f ? { ok: true, id: f.id } : { ok: false };
      })();
      if (!prpoMatch.ok) {
        rowRejects.push('สถานะ PR/PO ไม่ถูกต้อง: "' + prpoRaw + '"');
      } else if ((prpoMatch.id || '') !== (it.prpoStatus || '')) {
        fields.push({ key: 'prpoStatus', label: 'สถานะ PR/PO', old: prpoRaw ? '' : (it.prpoStatus || '(ว่าง)'), newVal: prpoMatch.id, newLabel: prpoRaw || '(ว่าง)',
          oldLabelResolved: (cfg.prpoStatuses || []).filter(function(p) { return p.id === it.prpoStatus; }).map(function(p) { return p.name; })[0] || '(ว่าง)' });
      }

      // วันที่จอง / วันที่หมดจอง
      [['reserveDate', H.reserveDate, 'วันที่จอง'], ['reserveExpiryDate', H.reserveExpiryDate, 'วันที่หมดจอง/ครบกำหนด']].forEach(function(t) {
        var key = t[0], label = t[2];
        var parsed = _poTrackerParseDateCell(r[t[1]]);
        if (!parsed.ok) { rowRejects.push(label + 'ไม่ถูกต้อง: "' + r[t[1]] + '" (ต้องเป็นวันที่ หรือเว้นว่างไว้)'); return; }
        var old = it[key] || '';
        if (parsed.val !== old) fields.push({ key: key, label: label, old: old || '(ว่าง)', newVal: parsed.val, newLabel: parsed.val || '(ว่าง)' });
      });

      if (rowRejects.length) { rejects.push({ rowNum: rowNum, reason: rowRejects.join('; ') }); return; }
      if (!fields.length) return;

      changedBySO[soId] = changedBySO[soId] || { so: so, items: [] };
      changedBySO[soId].items.push({ idx: itemIdx, it: it, fields: fields });
    });

    // รวมสถานะ SO: ถ้าแถวของ SO เดียวกันแก้ไม่ตรงกัน ให้ reject การแก้สถานะของ SO นั้นทั้งหมด (ฟิลด์อื่นยังแก้ได้ตามปกติ)
    var statusBySO = {};
    Object.keys(soStatusCandidates).forEach(function(soId) {
      var cand = soStatusCandidates[soId];
      var keys = Object.keys(cand);
      if (keys.length === 1) {
        var so = ST.getOne('salesOrders', soId);
        if (so && keys[0] !== so.status) statusBySO[soId] = { from: so.status, to: keys[0] };
      } else if (keys.length > 1) {
        rejects.push({ rowNum: '-', reason: 'SO ' + soId + ': คอลัมน์ "สถานะ SO" ถูกแก้ไม่ตรงกันในหลายแถวของใบเดียวกัน (' + keys.map(function(k){return SO_STATUS[k].label;}).join(' / ') + ') — ข้ามการแก้สถานะของใบนี้ทั้งหมด' });
      }
    });

    window._poTrkImportPending = { changedBySO: changedBySO, statusBySO: statusBySO, rejects: rejects, staleSO: staleSO };

    // reset ตัวเลือก — ค่าเริ่มต้นติ๊ก "เลือก import" ไว้ให้ทุกแถวที่ไม่ถูก reject (ผู้ใช้ค่อยไปติ๊กออกเองทีละแถว)
    _poTrkImportSel = { items: {}, status: {} };
    Object.keys(statusBySO).forEach(function(soId) { _poTrkImportSel.status[soId] = true; });
    Object.keys(changedBySO).forEach(function(soId) {
      changedBySO[soId].items.forEach(function(x) { _poTrkImportSel.items[soId + '|' + x.idx] = true; });
    });
    _poTrkImportSearchTerm = '';

    _poTrackerRenderImportPreview();
  };
  reader.readAsArrayBuffer(file);
}

// วาดหน้า preview ใหม่ทุกครั้งที่ผู้ใช้พิมพ์ค้นหา หรือติ๊กเลือก/ไม่เลือกแถวไหน — ไม่ parse ไฟล์ใหม่ ใช้ pending ที่ parse ไว้แล้ว
function _poTrackerRenderImportPreview() {
  var prev = document.getElementById('poTrkImpPreview');
  var pending = window._poTrkImportPending;
  if (!prev || !pending) return;
  var rejects = pending.rejects;

  // เก็บ focus/cursor ของช่องค้นหาไว้ก่อน innerHTML โดนแทนที่ทั้งก้อน (เหมือน pattern ใน render() หลักของแอป)
  // ไม่งั้นจะหลุด focus ทุกครั้งที่พิมพ์ค้นหาแม้แต่ตัวเดียว
  var _active = document.activeElement;
  var _focusSearch = !!(_active && prev.contains(_active) && _active.id === 'poTrkImpSearch');
  var _selStart = _focusSearch ? _active.selectionStart : null, _selEnd = _focusSearch ? _active.selectionEnd : null;

  var allStatusIds = Object.keys(pending.statusBySO);
  var allItemKeys = [];
  Object.keys(pending.changedBySO).forEach(function(soId) {
    pending.changedBySO[soId].items.forEach(function(x) { allItemKeys.push(soId + '|' + x.idx); });
  });
  var selStatusCount = allStatusIds.filter(function(id) { return _poTrkImportSel.status[id]; }).length;
  var selItemCount = allItemKeys.filter(function(k) { return _poTrkImportSel.items[k]; }).length;
  var bigChangeCount = 0;
  Object.keys(pending.changedBySO).forEach(function(soId) {
    pending.changedBySO[soId].items.forEach(function(x) {
      if (_poTrkImportSel.items[soId + '|' + x.idx]) bigChangeCount += x.fields.filter(function(f) { return f.big; }).length;
    });
  });

  var view = _poTrackerImportFilteredView();
  var staleIds = Object.keys(pending.staleSO || {});

  var h = '';
  if (staleIds.length) {
    h += '<div style="font-size:12px;color:#ea580c;background:rgba(234,88,12,.12);border-radius:6px;padding:8px;margin-bottom:8px">' +
      '⚠️ ' + staleIds.length + ' SO ถูกแก้ไขในหน้าเว็บไปแล้วหลังจาก export ไฟล์นี้ (' +
      staleIds.map(function(id) { return sanitize(pending.staleSO[id].soNumber || id); }).join(', ') +
      ') — ตรวจให้ดีก่อน import ว่าไม่ได้ทับข้อมูลใหม่กว่าที่กรอกไว้ในหน้าเว็บ ไม่ใช่จากไฟล์นี้ ถ้าไม่แน่ใจ ลอง export ไฟล์ใหม่แล้วแก้ซ้ำ</div>';
  }
  if (allStatusIds.length || allItemKeys.length) {
    h += '<div style="display:flex;gap:6px;align-items:center;margin:8px 0;flex-wrap:wrap">';
    h += '<input type="text" id="poTrkImpSearch" class="inp" style="flex:1;min-width:140px" placeholder="🔍 ค้นหา SO/Dealer/SKU/สินค้า" value="' + sanitize(_poTrkImportSearchTerm) + '" oninput="_poTrackerImportSearchChanged(this.value)">';
    h += '<button class="btn bsm bo" onclick="_poTrackerImportBulkSelectFiltered(true)">✅ เลือกที่กรองอยู่ทั้งหมด</button>';
    h += '<button class="btn bsm bo" onclick="_poTrackerImportBulkSelectFiltered(false)">❌ ไม่เลือกที่กรองอยู่เลย</button>';
    h += '</div>';
  }

  h += '<div style="font-size:12px;color:var(--text2);background:#0f172a;border-radius:6px;padding:8px;margin:8px 0">' +
    '✅ เลือกไว้ <strong style="color:#f59e0b">' + selItemCount + '/' + allItemKeys.length + ' รายการสินค้า</strong>' +
    (allStatusIds.length ? ' + สถานะ SO <strong style="color:#f59e0b">' + selStatusCount + '/' + allStatusIds.length + ' ใบ</strong>' : '') +
    (bigChangeCount ? ' · <span style="color:#ef4444">⚠️ ' + bigChangeCount + ' ค่าที่เลือกไว้เปลี่ยนมากกว่า 50% (จำนวน/ราคา) ตรวจสอบดีๆ</span>' : '') +
    (rejects.length ? ' · <span style="color:#ef4444">⚠️ ' + rejects.length + ' แถว/ใบถูกข้าม (ดูเหตุผลด้านล่าง)</span>' : '') +
    (_poTrkImportSearchTerm ? ' · <span style="color:var(--text2)">กำลังกรอง: "' + sanitize(_poTrkImportSearchTerm) + '" (' + view.statusRows.length + '+' + view.itemRows.length + ' แถวที่ตรง)</span>' : '') +
    '</div>';

  if (view.statusRows.length) {
    h += '<div style="font-weight:600;font-size:12px;margin-bottom:4px">การเปลี่ยนสถานะ SO</div>';
    h += '<div style="max-height:160px;overflow-y:auto;border:1px solid #334155;border-radius:8px;margin-bottom:10px">';
    view.statusRows.forEach(function(r) {
      var checked = !!_poTrkImportSel.status[r.soId];
      h += '<div style="padding:6px 10px;border-bottom:1px solid #1e293b;font-size:11.5px;display:flex;gap:8px;align-items:flex-start">';
      h += '<input type="checkbox" style="margin-top:2px" ' + (checked ? 'checked' : '') + ' onchange="_poTrackerImportToggleStatus(\'' + r.soId + '\',this.checked)">';
      h += '<div' + (checked ? '' : ' style="opacity:.5"') + '>' + sanitize(r.so.soNumber || r.soId) +
        ': <span style="color:var(--text2)">' + sanitize(_poTrackerSoStatusLabel(r.change.from)) + '</span> → <span style="color:#22c55e">' + sanitize(_poTrackerSoStatusLabel(r.change.to)) + '</span></div>';
      h += '</div>';
    });
    h += '</div>';
  }

  if (view.itemRows.length) {
    h += '<div style="font-weight:600;font-size:12px;margin-bottom:4px">การเปลี่ยนแปลงรายการสินค้า</div>';
    h += '<div style="max-height:320px;overflow-y:auto;border:1px solid #334155;border-radius:8px">';
    view.itemRows.forEach(function(r) {
      var checked = !!_poTrkImportSel.items[r.key];
      h += '<div style="padding:8px 10px;border-bottom:1px solid #1e293b;font-size:11.5px;display:flex;gap:8px;align-items:flex-start">';
      h += '<input type="checkbox" style="margin-top:2px" ' + (checked ? 'checked' : '') + ' onchange="_poTrackerImportToggleItem(\'' + r.key + '\',this.checked)">';
      h += '<div' + (checked ? '' : ' style="opacity:.5"') + ' style="flex:1">';
      h += '<div style="font-weight:600;margin-bottom:3px">' + sanitize(r.so.soNumber || r.soId) + ' — ' + sanitize(r.x.it.model || r.x.it.sku || '') + '</div>';
      r.x.fields.forEach(function(f) {
        h += '<div' + (f.big ? ' style="color:#ef4444"' : '') + '>' + (f.big ? '⚠️ ' : '') + sanitize(f.label) + ': ' +
          '<span style="color:var(--text2)">' + sanitize(String(f.old)) + '</span> → <span style="color:#22c55e">' + sanitize(String(f.newLabel)) + '</span></div>';
      });
      h += '</div></div>';
    });
    h += '</div>';
  }

  if (_poTrkImportSearchTerm && !view.statusRows.length && !view.itemRows.length) {
    h += '<div style="padding:10px;font-size:12px;color:var(--text2)">ไม่มีรายการที่ตรงกับคำค้นหา</div>';
  }

  if (rejects.length) {
    h += '<div style="font-weight:600;font-size:12px;margin:10px 0 4px;color:#ef4444">แถว/รายการที่ถูกข้าม (ไม่ import)</div>';
    h += '<div style="max-height:200px;overflow-y:auto;border:1px solid #334155;border-radius:8px">';
    rejects.forEach(function(rj) {
      h += '<div style="padding:6px 10px;border-bottom:1px solid #1e293b;font-size:11.5px;color:#ef4444">แถว ' + rj.rowNum + ': ' + sanitize(rj.reason) + '</div>';
    });
    h += '</div>';
  }

  if (!allItemKeys.length && !allStatusIds.length) h = '<div style="padding:10px;font-size:12px;color:var(--text2)">ไม่มีค่าที่เปลี่ยนจากเดิม</div>' + h;
  prev.innerHTML = h;

  if (_focusSearch) {
    var newSearch = document.getElementById('poTrkImpSearch');
    if (newSearch) { newSearch.focus(); try { newSearch.setSelectionRange(_selStart, _selEnd); } catch (e) {} }
  }

  var canApply = selItemCount > 0 || selStatusCount > 0;
  var wrap = document.getElementById('poTrkImpConfirmWrap');
  var chk = document.getElementById('poTrkImpConfirm');
  var btn = document.getElementById('poTrkImpBtn');
  if (wrap) wrap.style.display = canApply ? 'flex' : 'none';
  if (btn) { btn.style.display = (canApply && chk && chk.checked) ? 'block' : 'none'; btn.disabled = !canApply || !chk || !chk.checked; }
  if (chk) chk.onchange = function() {
    if (btn) { btn.style.display = (canApply && chk.checked) ? 'block' : 'none'; btn.disabled = !canApply || !chk.checked; }
  };
}

function applyPoTrackerImport() {
  var pending = window._poTrkImportPending;
  if (!pending) return;
  var chk = document.getElementById('poTrkImpConfirm');
  if (!chk || !chk.checked) { toast('⚠️ ต้องติ๊กยืนยันก่อนบันทึก'); return; }

  var cfg = getConfig();
  var undoSnapshot = []; // [{soId, items, status}] ของ SO ที่จะถูกแก้ ก่อนแก้ — ใช้ย้อนกลับได้
  // นับเฉพาะรายการ/SO ที่ยังติ๊ก "เลือก" ไว้ในหน้า preview (ผู้ใช้อาจติ๊กออกบางแถวก่อนกดบันทึก)
  var soIds = {};
  Object.keys(pending.changedBySO).forEach(function(soId) {
    var hasSelected = pending.changedBySO[soId].items.some(function(x) { return _poTrkImportSel.items[soId + '|' + x.idx]; });
    if (hasSelected) soIds[soId] = true;
  });
  Object.keys(pending.statusBySO).forEach(function(id) { if (_poTrkImportSel.status[id]) soIds[id] = true; });
  if (!Object.keys(soIds).length) { toast('ไม่มีรายการที่เลือกไว้ให้บันทึก'); return; }

  var itemChangeCount = 0, soTouchedCount = 0;
  Object.keys(soIds).forEach(function(soId) {
    var so = ST.getOne('salesOrders', soId);
    if (!so) return;
    undoSnapshot.push({ soId: soId, items: JSON.parse(JSON.stringify(so.items || [])), status: so.status });

    var items = (so.items || []).slice();
    var g = pending.changedBySO[soId];
    var fieldSummary = [];
    if (g) {
      g.items.forEach(function(x) {
        if (!_poTrkImportSel.items[soId + '|' + x.idx]) return; // ผู้ใช้ติ๊กออก — ข้ามรายการนี้
        var item = Object.assign({}, items[x.idx]);
        x.fields.forEach(function(f) { item[f.key] = f.newVal; fieldSummary.push(f.label); });
        items[x.idx] = item;
        itemChangeCount++;
      });
    }
    var update = { items: items, updatedAt: new Date().toISOString() };
    var statusChange = pending.statusBySO[soId];
    if (statusChange && _poTrkImportSel.status[soId]) { update.status = statusChange.to; fieldSummary.push('สถานะ SO → ' + _poTrackerSoStatusLabel(statusChange.to)); }

    if (!fieldSummary.length) return; // ติ๊กออกหมดทั้ง SO นี้ (เช่นเลือกแค่สถานะแต่ติ๊กสถานะออกทีหลัง) — ไม่ต้องบันทึก/ไม่ต้องนับ undo

    var logs = (so.logs || []).slice();
    logs.push({ date: _td(), action: '📥 Import Excel แก้ไขรายการ (PO Tracker)', note: fieldSummary.join(', '), by: cfg.saleName || '' });
    update.logs = logs;

    var updated = ST.update('salesOrders', soId, update);
    if (typeof syncItemToFirebase === 'function') syncItemToFirebase('salesOrders', updated);
    soTouchedCount++;
  });

  window._poTrkImportUndo = undoSnapshot;
  toast('💾 Import แล้ว ' + itemChangeCount + ' รายการสินค้า ใน ' + soTouchedCount + ' SO');

  var undoWrap = document.getElementById('poTrkImpUndoWrap');
  if (undoWrap) {
    undoWrap.innerHTML = '<button class="btn bsm bo btn-full" style="margin-top:8px" onclick="undoPoTrackerImport()">↩️ ย้อนกลับการ Import นี้</button>';
  }
  var btn = document.getElementById('poTrkImpBtn');
  if (btn) btn.style.display = 'none';
  var wrap = document.getElementById('poTrkImpConfirmWrap');
  if (wrap) wrap.style.display = 'none';
  render();
}

// ย้อนกลับการ import ล่าสุด — ใช้ snapshot ที่เก็บไว้ใน memory ตอน apply (คงอยู่แค่ session นี้ ไม่ใช่ backup ถาวร
// ถ้าต้องการสำรองถาวรให้ใช้ปุ่ม export backup เต็มรูปแบบของระบบ ก่อน import ไฟล์ใหญ่)
function undoPoTrackerImport() {
  var snap = window._poTrkImportUndo;
  if (!snap || !snap.length) { toast('⚠️ ไม่มีการ import ล่าสุดให้ย้อนกลับแล้ว'); return; }
  var cfg = getConfig();
  snap.forEach(function(s) {
    var so = ST.getOne('salesOrders', s.soId);
    if (!so) return;
    var logs = (so.logs || []).slice();
    logs.push({ date: _td(), action: '↩️ ย้อนกลับการ Import Excel (PO Tracker)', note: '', by: cfg.saleName || '' });
    var updated = ST.update('salesOrders', s.soId, { items: s.items, status: s.status, logs: logs, updatedAt: new Date().toISOString() });
    if (typeof syncItemToFirebase === 'function') syncItemToFirebase('salesOrders', updated);
  });
  window._poTrkImportUndo = null;
  toast('↩️ ย้อนกลับแล้ว ' + snap.length + ' SO');
  render();
}

// ---------------------------------------------------------------- แท็บ "จองคลัง 1021" — สรุปรายการสินค้าที่จองคลัง 1021 ทุก SO เรียงใกล้ครบกำหนดก่อน
// ดึงจาก item.reserveDate/reserveExpiryDate/link ที่กรอกไว้ในแต่ละรายการอยู่แล้ว (sync กับ lot จริงผ่าน stockSOItemReadyInfo เหมือนหน้า SO) ไม่มี collection ใหม่
function _poTrackerReserve1021Days(dateStr) {
  if (!dateStr) return null;
  return Math.round((new Date(dateStr) - new Date(_td())) / 86400000);
}
function _poTrackerReserve1021Status(days) {
  if (days === null) return { key: 'unknown', color: '#94a3b8', label: 'ไม่ระบุวันครบกำหนด' };
  if (days <= 2) return { key: 'danger', color: '#ef4444', label: days < 0 ? 'เลยกำหนด ' + Math.abs(days) + ' วัน' : (days === 0 ? 'ครบกำหนดวันนี้' : 'เหลือ ' + days + ' วัน') };
  if (days <= 7) return { key: 'warn', color: '#d97706', label: 'เหลือ ' + days + ' วัน' };
  return { key: 'ok', color: '#16a34a', label: 'เหลือ ' + days + ' วัน' };
}
function _poTrackerReserve1021Flatten(baseRows) {
  var list = [];
  baseRows.forEach(function(r) {
    var so = r.so;
    (so.items || []).forEach(function(it, idx) {
      // ไม่พึ่ง it.sourceType อย่างเดียว — ถ้าจองคลัง 1021 จริงไว้แล้ว (มี lot จริงผูก SO+SKU นี้ที่คลัง 1021)
      // ก็ต้องนับด้วย แม้ sourceType ของรายการจะยังไม่ถูกเซ็ตเป็น 'reserve_1021' ก็ตาม (เช่น จองผ่านหน้า "จัดการคลัง"
      // โดยตรงด้วยการลากของเข้า 1021 แล้วผูก SO นี้ โดยไม่ได้เปิดฟอร์มแก้ไขรายการสินค้าของ SO มาบันทึกซ้ำอีกที
      // ทำให้ it.sourceType ที่เก็บไว้จริงยังเป็นค่าเดิมอยู่ — ดู _soItemRowHtml ที่ override แค่ตอน render ฟอร์ม
      // ไม่ได้ย้อนไปบันทึกกลับ item จนกว่าจะมีการ save ฟอร์มนั้นอีกครั้ง)
      var hasRealLotAt1021 = it.sku && typeof stockGetLots === 'function' &&
        stockGetLots(it.sku).some(function(l) { return l.location === '1021' && l.soId === so.id; });
      if (it.sourceType !== 'reserve_1021' && !hasRealLotAt1021) return;
      var qty = Number(it.qty) || 0;
      var reserveDate = it.reserveDate || '';
      var reserveExpiryDate = it.reserveExpiryDate || '';
      var delivered = 0;
      if (it.sku && typeof stockSOItemReadyInfo === 'function') {
        var info = stockSOItemReadyInfo(it.sku, qty, so);
        if (info) {
          reserveDate = info.reserveDate || reserveDate;
          reserveExpiryDate = info.bookingExpiryDate || reserveExpiryDate;
        }
      }
      // ใช้จำนวนส่งมอบจริงจาก lot ตรงๆ (ไม่ผ่าน shortcut "SO ปิด/ออก invoice แล้ว = ส่งครบเสมอ" ของ stockSOItemReadyInfo)
      // เพราะแท็บนี้ต้องแยกของที่จองไว้ใน 1021 แต่ยังไม่ถูกส่งออกจริง ออกจากของที่ส่งจริงแล้ว โดยไม่สนสถานะเอกสารของ SO
      if (it.sku && typeof stockSOItemRealDeliveredQty === 'function') {
        delivered = stockSOItemRealDeliveredQty(it.sku, so.id);
      }
      // สถานะส่งมอบของรายการนี้ — ใช้ตัดสินว่าควรไปอยู่แท็บไหน (ดู _poTrackerReserve1021Html):
      // pending = ยังไม่ส่งเลย (ต้องสนใจ/ติดตามต่อ), delivered = ส่งครบแล้ว (ไม่ต้องสนใจลิ้งจองอีก),
      // partial = ส่งไปบางส่วน แต่ยังเหลือจำนวนที่ยังไม่ส่ง (เคสจองเกิน/ของเหลือที่ไม่ได้ขาย ต้องพิจารณาดีดจองออก)
      var remaining = Math.max(0, qty - delivered);
      var deliveryStatus = delivered <= 0 ? 'pending' : (remaining <= 0 ? 'delivered' : 'partial');
      // หลุดจอง: ถึงกำหนดวันจองแล้วแต่ของไม่ได้เลื่อน ทำให้เสียสิทธิ์จองไป — มาร์ค/ยกเลิกเองผ่านปุ่มในตารางนี้
      // (soToggleItemReserveLost, views-so.js) เก็บ it.reserveLost (สถานะปัจจุบัน) + it.everReserveLost (ติดค้างถาวร
      // ไว้โชว์ป้าย "เคยหลุดจอง" ต่อแม้จะจองใหม่/ยกเลิกสถานะไปแล้ว)
      list.push({ so: so, idx: idx, name: it.model || it.sku || '-', sku: it.sku || '', qty: qty, delivered: delivered, remaining: remaining, deliveryStatus: deliveryStatus, reserveDate: reserveDate, reserveExpiryDate: reserveExpiryDate, link: it.link || '', reserveLost: !!it.reserveLost, everReserveLost: !!it.everReserveLost });
    });
  });
  list.sort(function(a, b) {
    var da = _poTrackerReserve1021Days(a.reserveExpiryDate), db = _poTrackerReserve1021Days(b.reserveExpiryDate);
    if (da === null && db === null) return 0;
    if (da === null) return 1;
    if (db === null) return -1;
    return da - db;
  });
  return list;
}
// หน้า Track ตาม Invoice — group ทุกรอบส่งมอบ (shipments[]) ข้ามทุก SO ตามเลข Invoice เดียวกัน พร้อม SKU/ราคา/รวม ต่อรายการ
function _poTrackerInvoiceTrackHtml() {
  var groups = (typeof soGroupShipmentsByInvoice === 'function') ? soGroupShipmentsByInvoice() : [];
  var q = poTrackerSearch.trim().toLowerCase();
  if (q) {
    groups = groups.filter(function(g) {
      var hay = (g.invoiceNumber + ' ' + g.rounds.map(function(r) { return (r.soNumber || '') + ' ' + (r.dealerName || ''); }).join(' ')).toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }
  var html = '<div class="card" style="padding:16px">';
  html += '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">';
  html += '<div style="font-weight:600">🧾 Track ตาม Invoice (รวมข้ามหลาย SO ที่ใช้เลขเดียวกัน)</div>';
  html += '<div style="display:flex;gap:6px;flex-wrap:wrap">';
  html += '<button class="btn bsm bo" onclick="poTrackerExportInvoiceSNXlsx()" title="Export รายการต่อหน่วย พร้อม Serial ที่มีอยู่แล้ว เอาไปกรอกใน Excel">📤 Export SN</button>';
  html += '<button class="btn bsm bo" onclick="showImportInvoiceSNModal()" title="นำเข้าไฟล์ Excel ที่กรอก Serial แล้วกลับเข้าระบบ">📥 Import SN</button>';
  html += '</div></div>';
  if (!groups.length) {
    html += '<div class="hint">ยังไม่มี Invoice ที่บันทึกไว้' + (q ? ' ตรงกับคำค้นหา' : '') + '</div></div>';
    return html;
  }
  groups.forEach(function(g) {
    var soSet = {};
    var grandTotal = 0;
    g.rounds.forEach(function(r) { soSet[r.soNumber] = true; });
    html += '<div style="border:1px solid var(--border);border-radius:10px;overflow:hidden;margin-bottom:12px">';
    html += '<div style="padding:10px 14px;background:var(--bg2);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px">';
    html += '<div style="font-weight:700">' + qcopyHtml(g.invoiceNumber) + (g.invoiceDate ? ' <span style="color:var(--text2);font-size:11px">(' + fD(g.invoiceDate) + ')</span>' : '') + '</div>';
    html += '<div style="font-size:11px;color:var(--text2)">' + Object.keys(soSet).length + ' SO</div>';
    html += '</div>';
    html += '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">';
    html += '<thead><tr style="text-align:left;background:var(--bg2)">' +
      '<th style="padding:6px 10px;font-weight:600;color:var(--text2)">SO</th>' +
      '<th style="padding:6px 10px;font-weight:600;color:var(--text2)">Dealer</th>' +
      '<th style="padding:6px 10px;font-weight:600;color:var(--text2)">SKU</th>' +
      '<th style="padding:6px 10px;font-weight:600;color:var(--text2)">สินค้า</th>' +
      '<th style="padding:6px 10px;font-weight:600;color:var(--text2);text-align:center">จำนวน</th>' +
      '<th style="padding:6px 10px;font-weight:600;color:var(--text2);text-align:right">ราคา/หน่วย</th>' +
      '<th style="padding:6px 10px;font-weight:600;color:var(--text2);text-align:right">ราคารวม</th>' +
      '<th style="padding:6px 10px;font-weight:600;color:var(--text2)">DO</th></tr></thead><tbody>';
    g.rounds.forEach(function(r) {
      var items = (typeof _soShipRoundItemsWithPrice === 'function') ? _soShipRoundItemsWithPrice(r) : [];
      var roundActions = ' <a href="#" onclick="showSOEditShipmentRoundModal(\'' + r.soId + '\',\'' + r.id + '\');return false" title="แก้ไขเลข Invoice/DO/วันที่/หมายเหตุของรอบนี้" style="margin-left:4px;text-decoration:none">✏️</a>' +
        ' <a href="#" onclick="showSOEditSerialsModal(\'' + r.soId + '\',\'' + r.id + '\');return false" title="บันทึก/แก้ไข Serial เฉพาะรอบ/Invoice นี้" style="margin-left:2px;text-decoration:none">🔢</a>' +
        ' <a href="#" onclick="deleteSOShipmentRound(\'' + r.soId + '\',\'' + r.id + '\');return false" title="ลบรอบส่งมอบนี้" style="margin-left:2px;text-decoration:none">🗑️</a>';
      if (!items.length) {
        html += '<tr style="border-top:1px solid var(--border)">';
        html += '<td style="padding:6px 10px">' + sanitize(r.soNumber || '-') + '</td>';
        html += '<td style="padding:6px 10px">' + sanitize(r.dealerName || '-') + '</td>';
        html += '<td colspan="4" style="padding:6px 10px;color:var(--text2)">ไม่มีรายการสินค้า</td>';
        html += '<td style="padding:6px 10px;text-align:right">' + fmtMoney(0) + '</td>';
        html += '<td style="padding:6px 10px">' + sanitize(r.doNumber || '-') + roundActions + '</td>';
        html += '</tr>';
        return;
      }
      items.forEach(function(it, ii) {
        grandTotal += it.total;
        html += '<tr style="border-top:1px solid var(--border)">';
        html += '<td style="padding:6px 10px">' + sanitize(r.soNumber || '-') + '</td>';
        html += '<td style="padding:6px 10px">' + sanitize(r.dealerName || '-') + '</td>';
        html += '<td style="padding:6px 10px">' + sanitize(it.sku || '-') + '</td>';
        html += '<td style="padding:6px 10px">' + sanitize(it.model || '-') + (it.estimated ? ' <span style="color:var(--text2);font-size:10px" title="รอบนี้ไม่มีรายละเอียดรายการที่ส่งจริง (ย้ายจากข้อมูลเดิมก่อนรองรับแบ่งส่ง) — แสดงประมาณจากรายการทั้งหมดของ SO">~ประมาณ</span>' : '') + '</td>';
        html += '<td style="padding:6px 10px;text-align:center">' + (it.qty || 0) + '</td>';
        html += '<td style="padding:6px 10px;text-align:right">' + fmtMoney(it.unitPrice) + '</td>';
        html += '<td style="padding:6px 10px;text-align:right">' + fmtMoney(it.total) + '</td>';
        html += '<td style="padding:6px 10px">' + sanitize(r.doNumber || '-') + (ii === 0 ? roundActions : '') + '</td>';
        html += '</tr>';
      });
    });
    html += '<tr style="font-weight:600;background:var(--bg2);border-top:1px solid var(--border)">' +
      '<td colspan="6" style="padding:6px 10px;text-align:right">รวม</td>' +
      '<td style="padding:6px 10px;text-align:right">' + fmtMoney(grandTotal) + '</td><td></td></tr>';
    html += '</tbody></table></div></div>';
  });
  html += '</div>';
  return html;
}

// ================================================================
// 🔁 ตรวจรายการซ้ำ — เลข Invoice/PO ลูกค้าที่ซ้ำกันข้าม SO อาจเป็นเพราะ (1) บันทึกรอบส่งมอบ/นำเข้า PDF
// ซ้ำโดยไม่ตั้งใจ (ยอดเท่ากันเป๊ะในรอบเดียวกัน หรือแม้แต่ SO เดียวกัน) หรือ (2) เป็นของจริงที่ถูกต้อง เช่น
// Invoice ใบเดียวถูกออกให้ครอบคลุมหลาย SO/แบ่งส่งหลายรอบ (ยอดคนละยอดต่อ SO) — ไม่ลบอะไรอัตโนมัติ แค่ชี้ให้ตรวจ
// แล้วให้ผู้ใช้เลือกเองว่าจะลบรอบไหน/SO ไหนทิ้ง (ใช้ deleteSOShipmentRound/deleteSalesOrder เดิม มี confirm/undo toast
// อยู่แล้วเป็นด่านรีวิวก่อนลบจริง)
// ================================================================

// เลข Invoice ที่มีมากกว่า 1 รอบส่งมอบ จัดระดับความน่าสงสัย: dup = รอบซ้ำใน SO เดียวกัน (มักเป็นบันทึก/นำเข้าซ้ำ)
// check = คนละ SO แต่ยอดเท่ากันเป๊ะ (เผื่อพิมพ์/เลือก SO ผิดตอนบันทึก) · split = คนละ SO คนละยอด (ส่วนใหญ่เป็น Invoice เดียวครอบหลาย SO จริง แต่ก็ยังโชว์ให้ตรวจ)
function _poTrackerDuplicateInvoiceGroups() {
  var groups = (typeof soGroupShipmentsByInvoice === 'function') ? soGroupShipmentsByInvoice() : [];
  return groups.filter(function(g) { return g.rounds.length > 1; }).map(function(g) {
    var bySoCount = {};
    var amountKeys = {};
    g.rounds.forEach(function(r) {
      var items = (typeof _soShipRoundItemsWithPrice === 'function') ? _soShipRoundItemsWithPrice(r) : [];
      r._amt = items.reduce(function(s, it) { return s + (Number(it.total) || 0); }, 0);
      bySoCount[r.soId] = (bySoCount[r.soId] || 0) + 1;
      amountKeys[Math.round(r._amt * 100)] = true;
    });
    var sameSO = Object.keys(bySoCount).some(function(k) { return bySoCount[k] > 1; });
    var sameAmt = Object.keys(amountKeys).length === 1;
    var severity = sameSO ? 'dup' : (sameAmt ? 'check' : 'split');
    return { group: g, severity: severity };
  }).sort(function(a, b) {
    var rank = { dup: 0, check: 1, split: 2 };
    return rank[a.severity] - rank[b.severity];
  });
}

// เลข PO ลูกค้าที่ซ้ำกันข้าม SO คนละใบ (เทียบ string ตรงๆ — PO ฉบับแก้ไข/REV ปกติจะมีคำต่อท้ายต่างกันอยู่แล้วจึงไม่ชนกันเอง)
function _poTrackerDuplicatePOGroups() {
  var all = ST.getAll('salesOrders');
  var byPO = {};
  all.forEach(function(s) {
    var po = (s.customerPO || '').trim();
    if (!po) return;
    byPO[po] = byPO[po] || [];
    byPO[po].push(s);
  });
  return Object.keys(byPO).map(function(k) { return { po: k, sos: byPO[k] }; }).filter(function(g) { return g.sos.length > 1; });
}

var _poTrackerDupSevInfo = {
  dup:   { label: '🔴 น่าจะซ้ำจริง — รอบส่งมอบซ้ำกันใน SO เดียวกัน', bg: 'rgba(239,68,68,.12)', bd: 'rgba(239,68,68,.4)', color: '#ef4444' },
  check: { label: '🟡 ยอดเท่ากันเป๊ะคนละ SO — ควรตรวจสอบว่าเลือก SO ผิดหรือไม่', bg: 'rgba(245,158,11,.12)', bd: 'rgba(245,158,11,.4)', color: '#b45309' },
  split: { label: '🟢 คนละยอด — มักเป็น Invoice ใบเดียวครอบหลาย SO/แบ่งส่งหลายรอบ (ของปกติ) แต่ยังตรวจดูได้', bg: 'rgba(100,116,139,.1)', bd: 'rgba(100,116,139,.3)', color: 'var(--text2)' }
};

function _poTrackerDuplicateInvoiceGroupHtml(entry) {
  var g = entry.group, sev = _poTrackerDupSevInfo[entry.severity];
  var soSet = {}, grandTotal = 0;
  g.rounds.forEach(function(r) { soSet[r.soNumber] = true; grandTotal += r._amt || 0; });
  var html = '<div style="border:1px solid ' + sev.bd + ';border-radius:10px;overflow:hidden;margin-bottom:12px">';
  html += '<div style="padding:8px 14px;background:' + sev.bg + ';color:' + sev.color + ';font-size:11.5px;font-weight:600">' + sev.label + '</div>';
  html += '<div style="padding:10px 14px;background:var(--bg2);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px">';
  html += '<div style="font-weight:700">' + qcopyHtml(g.invoiceNumber) + (g.invoiceDate ? ' <span style="color:var(--text2);font-size:11px">(' + fD(g.invoiceDate) + ')</span>' : '') + '</div>';
  html += '<div style="font-size:11px;color:var(--text2)">' + Object.keys(soSet).length + ' SO · ' + g.rounds.length + ' รอบ · รวม ' + fmtMoney(grandTotal) + '</div>';
  html += '</div>';
  html += '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">';
  html += '<thead><tr style="text-align:left;background:var(--bg2)">' +
    '<th style="padding:6px 10px;font-weight:600;color:var(--text2)">SO</th>' +
    '<th style="padding:6px 10px;font-weight:600;color:var(--text2)">Dealer</th>' +
    '<th style="padding:6px 10px;font-weight:600;color:var(--text2)">วันที่ส่ง</th>' +
    '<th style="padding:6px 10px;font-weight:600;color:var(--text2)">DO</th>' +
    '<th style="padding:6px 10px;font-weight:600;color:var(--text2);text-align:right">ยอดรอบนี้</th>' +
    '<th style="padding:6px 10px;font-weight:600;color:var(--text2)">สถานะจ่าย</th>' +
    '<th style="padding:6px 10px;font-weight:600;color:var(--text2)">จัดการ</th></tr></thead><tbody>';
  g.rounds.forEach(function(r) {
    html += '<tr style="border-top:1px solid var(--border)">';
    html += '<td style="padding:6px 10px"><a href="#" onclick="closeMForce();go(\'soDetail\',{soId:\'' + sanitize(r.soId) + '\'});return false">' + sanitize(r.soNumber || '-') + '</a></td>';
    html += '<td style="padding:6px 10px">' + sanitize(r.dealerName || '-') + '</td>';
    html += '<td style="padding:6px 10px">' + (r.date ? fD(r.date) : '-') + '</td>';
    html += '<td style="padding:6px 10px">' + sanitize(r.doNumber || '-') + '</td>';
    html += '<td style="padding:6px 10px;text-align:right">' + fmtMoney(r._amt || 0) + '</td>';
    html += '<td style="padding:6px 10px">' + (r.paid ? '<span style="color:var(--good)">✅ จ่ายแล้ว</span>' : '<span style="color:#f59e0b">⏳ ยังไม่จ่าย</span>') + '</td>';
    html += '<td style="padding:6px 10px;white-space:nowrap">' +
      '<a href="#" onclick="showInvoiceDetailModal(\'' + r.soId + '\',\'' + r.id + '\');return false" title="ดูรายละเอียดรอบนี้" style="text-decoration:none;margin-right:6px">🔎 ดู</a>' +
      '<a href="#" onclick="if(confirm(\'ลบรอบส่งมอบนี้ออกจากการตรวจรายการซ้ำ และกลับมาหน้านี้ใหม่?\')){deleteSOShipmentRound(\'' + r.soId + '\',\'' + r.id + '\')}return false" title="ลบรอบนี้ (คืนสต็อก + มี dialog ยืนยันอีกชั้น)" style="text-decoration:none;color:#ef4444">🗑️ ลบ</a>' +
      '</td>';
    html += '</tr>';
  });
  html += '</tbody></table></div></div>';
  return html;
}

function _poTrackerDuplicatePOGroupHtml(g) {
  var html = '<div style="border:1px solid rgba(239,68,68,.4);border-radius:10px;overflow:hidden;margin-bottom:12px">';
  html += '<div style="padding:10px 14px;background:var(--bg2);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px">';
  html += '<div style="font-weight:700">📄 PO ' + qcopyHtml(g.po) + '</div>';
  html += '<div style="font-size:11px;color:var(--text2)">' + g.sos.length + ' SO ใช้เลข PO นี้</div>';
  html += '</div>';
  html += '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">';
  html += '<thead><tr style="text-align:left;background:var(--bg2)">' +
    '<th style="padding:6px 10px;font-weight:600;color:var(--text2)">SO</th>' +
    '<th style="padding:6px 10px;font-weight:600;color:var(--text2)">Dealer</th>' +
    '<th style="padding:6px 10px;font-weight:600;color:var(--text2)">สถานะ</th>' +
    '<th style="padding:6px 10px;font-weight:600;color:var(--text2)">วันที่สร้าง</th>' +
    '<th style="padding:6px 10px;font-weight:600;color:var(--text2);text-align:right">มูลค่ารวม</th>' +
    '<th style="padding:6px 10px;font-weight:600;color:var(--text2)">จัดการ</th></tr></thead><tbody>';
  g.sos.forEach(function(s) {
    var total = (typeof soComputeTotal === 'function') ? soComputeTotal(s) : 0;
    var st = SO_STATUS[s.status] || { label: s.status, icon: '?' };
    html += '<tr style="border-top:1px solid var(--border)">';
    html += '<td style="padding:6px 10px"><a href="#" onclick="closeMForce();go(\'soDetail\',{soId:\'' + sanitize(s.id) + '\'});return false">' + sanitize(s.soNumber || '-') + '</a></td>';
    html += '<td style="padding:6px 10px">' + sanitize(s.dealerName || '-') + '</td>';
    html += '<td style="padding:6px 10px">' + st.icon + ' ' + sanitize(st.label || '') + '</td>';
    html += '<td style="padding:6px 10px">' + (s.createdAt ? fD(s.createdAt.slice(0, 10)) : '-') + '</td>';
    html += '<td style="padding:6px 10px;text-align:right">' + fmtMoney(total) + '</td>';
    html += '<td style="padding:6px 10px;white-space:nowrap">' +
      '<a href="#" onclick="closeMForce();go(\'soDetail\',{soId:\'' + sanitize(s.id) + '\'});return false" title="เปิดดู SO นี้" style="text-decoration:none;margin-right:6px">🔎 ดู</a>' +
      '<a href="#" onclick="if(confirm(\'ลบ SO ' + sanitize((s.soNumber || '').replace(/'/g, "\\'")) + ' ทั้งใบ ใช่หรือไม่? (กู้คืนได้ทันทีจากปุ่ม Undo ที่จะขึ้นมา)\')){deleteSalesOrder(\'' + s.id + '\')}return false" title="ลบ SO นี้ทั้งใบ (มี Undo)" style="text-decoration:none;color:#ef4444">🗑️ ลบ SO</a>' +
      '</td>';
    html += '</tr>';
  });
  html += '</tbody></table></div></div>';
  return html;
}

function _poTrackerDuplicatesHtml() {
  var invGroups = _poTrackerDuplicateInvoiceGroups();
  var poGroups = _poTrackerDuplicatePOGroups();
  var html = '<div class="card" style="padding:16px">';
  html += '<div style="font-weight:600;margin-bottom:4px">🔁 ตรวจรายการซ้ำ (เลข Invoice / PO ลูกค้า)</div>';
  html += '<div class="hint" style="margin-bottom:12px">สแกนทุก SO หาเลข Invoice หรือ PO ลูกค้าที่ถูกใช้มากกว่า 1 ครั้ง ไม่ลบอะไรอัตโนมัติ — ตรวจรายละเอียดแต่ละกลุ่มแล้วค่อยเลือกลบเองถ้าเป็นของซ้ำจริง การลบมี dialog ยืนยันอีกชั้นเสมอ และการลบ SO ทั้งใบกู้คืนได้ทันทีด้วยปุ่ม Undo</div>';

  html += '<div style="font-weight:700;margin-bottom:8px">🧾 เลข Invoice ซ้ำกัน (' + invGroups.length + ')</div>';
  if (!invGroups.length) {
    html += '<div class="hint" style="margin-bottom:16px">✅ ไม่พบเลข Invoice ที่ใช้ซ้ำกัน</div>';
  } else {
    invGroups.forEach(function(entry) { html += _poTrackerDuplicateInvoiceGroupHtml(entry); });
  }

  html += '<div style="font-weight:700;margin:16px 0 8px">📄 เลข PO ลูกค้าซ้ำกัน (' + poGroups.length + ')</div>';
  if (!poGroups.length) {
    html += '<div class="hint">✅ ไม่พบเลข PO ลูกค้าที่ใช้ซ้ำกัน</div>';
  } else {
    poGroups.forEach(function(g) { html += _poTrackerDuplicatePOGroupHtml(g); });
  }

  html += '</div>';
  return html;
}

// ================================================================
// Export/Import SN (Serial) จากหน้า Track Invoice — 1 แถว = 1 หน่วยสินค้า
// ไม่มีระบบผูก serial กับรอบส่งมอบโดยตรง (it.serials เก็บเป็น flat list ต่อ SO+SKU เดียว ไม่แยกรอบ)
// จึงอิงตำแหน่งสะสม: หน่วยที่ 1..N ของ SO+SKU หนึ่ง เรียงตามลำดับรอบส่งมอบจริง (soSkuShipmentTimeline) แล้ว map เข้า it.serials[หน่วยที่-1]
// ข้ามรอบ legacy ที่ไม่มีรายละเอียดรายการจริง (estimated) เพราะไม่รู้ว่าหน่วยไหนอยู่ใน invoice ไหน — ให้กรอกผ่าน 🔢 แก้ไข Serial ตรงๆ แทน
// ================================================================
function poTrackerExportInvoiceSNXlsx() {
  ensureXLSX().then(function() {
    _poTrackerExportInvoiceSNXlsxImpl();
  }).catch(function(e) {
    if (typeof toast === 'function') toast('⚠️ โหลดไลบรารีไม่สำเร็จ: ' + (e && e.message || e), true);
  });
}

function _poTrackerExportInvoiceSNXlsxImpl() {
  var groups = (typeof soGroupShipmentsByInvoice === 'function') ? soGroupShipmentsByInvoice() : [];
  var q = poTrackerSearch.trim().toLowerCase();
  if (q) {
    groups = groups.filter(function(g) {
      var hay = (g.invoiceNumber + ' ' + g.rounds.map(function(r) { return (r.soNumber || '') + ' ' + (r.dealerName || ''); }).join(' ')).toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }
  if (!groups.length) { toast('⚠️ ไม่มี Invoice ให้ export ตามตัวกรองนี้'); return; }

  var rows = [];
  var seenSoSku = {}; // soId+sku → กันออกซ้ำถ้า SKU เดียวกันโผล่หลายรอบ/หลาย invoice ที่ถูก filter มาพร้อมกัน (ออกครบทุกหน่วยของ SO+SKU นั้นในรอบเดียว)
  groups.forEach(function(g) {
    g.rounds.forEach(function(r) {
      var items = (typeof _soShipRoundItemsWithPrice === 'function') ? _soShipRoundItemsWithPrice(r) : [];
      items.forEach(function(it) {
        if (!it.sku || it.estimated) return;
        var key = r.soId + '|' + it.sku;
        if (seenSoSku[key]) return;
        seenSoSku[key] = true;
        var timeline = (typeof soSkuShipmentTimeline === 'function') ? soSkuShipmentTimeline(r.soId, it.sku) : [];
        var s = ST.getOne('salesOrders', r.soId);
        var soItem = s ? (s.items || []).filter(function(x) { return x.sku === it.sku; })[0] : null;
        var serials = soItem ? ((typeof _soItemSerials === 'function') ? _soItemSerials(soItem) : (soItem.serials || [])) : [];
        var unit = 0;
        timeline.forEach(function(round) {
          for (var i = 0; i < round.qty; i++) {
            unit++;
            rows.push({
              'SO ID': r.soId, 'SO': r.soNumber, 'Dealer': r.dealerName, 'Invoice': round.invoiceNumber,
              'วันที่ Invoice': round.invoiceDate, 'DO': round.doNumber, 'SKU': it.sku, 'สินค้า': it.model,
              'หน่วยที่': unit, 'Serial': serials[unit - 1] || ''
            });
          }
        });
      });
    });
  });
  if (!rows.length) { toast('⚠️ ไม่มีรายการสินค้าที่ export SN ได้ (รอบที่เป็นข้อมูลเก่าไม่มีรายละเอียด ให้กรอกผ่าน 🔢 แก้ไข Serial โดยตรง)'); return; }

  var ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [{ wch: 10 }, { wch: 14 }, { wch: 22 }, { wch: 16 }, { wch: 13 }, { wch: 16 }, { wch: 16 }, { wch: 26 }, { wch: 8 }, { wch: 22 }];
  var wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'SN');
  XLSX.writeFile(wb, 'track-invoice-sn-' + _td() + '.xlsx');
  toast('📤 Export SN แล้ว (' + rows.length + ' หน่วย)');
}

function showImportInvoiceSNModal() {
  var html = '<div class="hint" style="margin-bottom:8px">ใช้ไฟล์ที่ได้จากปุ่ม "📤 Export SN" เท่านั้น (ต้องมีคอลัมน์ SO ID, SKU, หน่วยที่, Serial) — กรอกคอลัมน์ Serial ที่ว่างอยู่ แล้วอัปโหลดไฟล์เดิมกลับมาที่นี่</div>';
  html += '<input type="file" id="invSnImpFile" accept=".xlsx,.xls" class="fi" onchange="previewInvoiceSNImport(this)">';
  html += '<div id="invSnImpPreview"></div>';
  html += '<button class="btn bp btn-full" id="invSnImpBtn" style="margin-top:8px;display:none" onclick="importInvoiceSNExcel()">💾 บันทึก Serial ทั้งหมด</button>';
  openM('📥 Import SN จาก Excel (Track Invoice)', html);
}

function previewInvoiceSNImport(input) {
  ensureXLSX().then(function() {
    _previewInvoiceSNImport_impl(input);
  }).catch(function(e) {
    if (typeof toast === 'function') toast('⚠️ โหลดไลบรารีไม่สำเร็จ: ' + (e && e.message || e), true);
  });
}

function _previewInvoiceSNImport_impl(input) {
  var file = input.files[0];
  if (!file) return;
  var reader = new FileReader();
  reader.onload = function(e) {
    var wb = XLSX.read(e.target.result, { type: 'array' });
    var ws = wb.Sheets[wb.SheetNames[0]];
    var rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
    var prev = document.getElementById('invSnImpPreview');
    if (!prev) return;
    if (!rows.length) { prev.innerHTML = '<div style="color:#ef4444;font-size:12px">ไม่พบข้อมูลในไฟล์</div>'; return; }

    var bySoSku = {};
    var invalid = 0;
    rows.forEach(function(r) {
      var soId = String(r['SO ID'] || '').trim();
      var sku = String(r['SKU'] || '').trim();
      var unit = parseInt(r['หน่วยที่'], 10);
      var sn = String(r['Serial'] || '').trim();
      if (!soId || !sku || !unit) { invalid++; return; }
      var key = soId + '|' + sku;
      bySoSku[key] = bySoSku[key] || { soId: soId, sku: sku, max: 0, vals: {} };
      bySoSku[key].max = Math.max(bySoSku[key].max, unit);
      if (sn) bySoSku[key].vals[unit] = sn;
    });

    var groups = Object.keys(bySoSku).map(function(k) { return bySoSku[k]; });
    var changeCount = 0, missingCount = 0;
    groups.forEach(function(g) {
      var s = ST.getOne('salesOrders', g.soId);
      g.so = s;
      var it = s ? (s.items || []).filter(function(x) { return x.sku === g.sku; })[0] : null;
      g.item = it;
      if (!s || !it) { missingCount++; return; }
      var existing = (typeof _soItemSerials === 'function') ? _soItemSerials(it) : (it.serials || []);
      var next = [];
      for (var i = 1; i <= g.max; i++) {
        var v = g.vals.hasOwnProperty(i) ? g.vals[i] : (existing[i - 1] || '');
        if (v) next.push(v);
      }
      g.oldSerials = existing;
      g.newSerials = next;
      if (JSON.stringify(existing) !== JSON.stringify(next)) changeCount++;
    });
    window._invSnImportPending = groups;

    var h = '<div style="font-size:12px;color:var(--text2);background:#0f172a;border-radius:6px;padding:8px;margin:8px 0">' +
      '✅ พบ <strong>' + groups.length + '</strong> รายการสินค้า (SO+SKU) — ' +
      '<strong style="color:#f59e0b">✏️ ' + changeCount + ' มีการเปลี่ยนแปลง</strong>' +
      (missingCount ? ' · <span style="color:#ef4444">⚠️ ' + missingCount + ' หา SO/SKU ไม่เจอ (ข้าม)</span>' : '') +
      (invalid ? ' · <span style="color:#ef4444">⚠️ ' + invalid + ' แถวข้อมูลไม่ครบ (ข้าม)</span>' : '') +
      '</div>';
    h += '<div style="max-height:320px;overflow-y:auto;border:1px solid #334155;border-radius:8px">';
    groups.forEach(function(g) {
      if (!g.so || !g.item) return;
      var changed = JSON.stringify(g.oldSerials) !== JSON.stringify(g.newSerials);
      if (!changed) return;
      h += '<div style="padding:8px 10px;border-bottom:1px solid #1e293b;font-size:11.5px">';
      h += '<div style="font-weight:600;margin-bottom:3px">' + sanitize(g.so.soNumber || '') + ' — ' + sanitize(g.item.model || g.sku) + '</div>';
      h += '<div style="color:var(--text2)">เดิม: ' + (g.oldSerials.length ? sanitize(g.oldSerials.join(', ')) : '(ว่าง)') + '</div>';
      h += '<div style="color:#22c55e">ใหม่: ' + (g.newSerials.length ? sanitize(g.newSerials.join(', ')) : '(ว่าง)') + '</div>';
      h += '</div>';
    });
    if (!changeCount) h += '<div style="padding:10px;font-size:12px;color:var(--text2)">ไม่มี Serial ใหม่ที่ต่างจากเดิม</div>';
    h += '</div>';
    prev.innerHTML = h;
    var btn = document.getElementById('invSnImpBtn');
    if (btn) btn.style.display = changeCount ? 'block' : 'none';
  };
  reader.readAsArrayBuffer(file);
}

function importInvoiceSNExcel() {
  var groups = window._invSnImportPending;
  if (!groups) return;
  var saved = 0;
  groups.forEach(function(g) {
    if (!g.so || !g.item) return;
    if (JSON.stringify(g.oldSerials) === JSON.stringify(g.newSerials)) return;
    var s = ST.getOne('salesOrders', g.soId);
    if (!s) return;
    var newItems = (s.items || []).map(function(it) {
      if (it.sku !== g.sku) return it;
      var clone = JSON.parse(JSON.stringify(it));
      clone.serials = g.newSerials;
      delete clone.serialsReceived;
      delete clone.serialsShipped;
      return clone;
    });
    var cfg = getConfig();
    var logs = (s.logs || []).slice();
    logs.push({ date: _td(), action: '🔢 นำเข้า Serial จาก Excel (Track Invoice)', note: g.sku, by: cfg.saleName || '' });
    var updated = ST.update('salesOrders', g.soId, { items: newItems, logs: logs, updatedAt: new Date().toISOString() });
    if (typeof syncItemToFirebase === 'function') syncItemToFirebase('salesOrders', updated);
    saved++;
  });
  closeMForce();
  toast('💾 นำเข้า Serial แล้ว (' + saved + ' รายการสินค้า)');
  if (typeof render === 'function') render();
}

function poTrackerReserve1021SetFlt(v) {
  poTrackerReserve1021Flt = v;
  render();
}

function _poTrackerReserve1021Html(baseRows) {
  var full = _poTrackerReserve1021Flatten(baseRows);
  var cPending = 0, cDelivered = 0, cPartial = 0;
  full.forEach(function(x) {
    if (x.deliveryStatus === 'pending') cPending++;
    else if (x.deliveryStatus === 'delivered') cDelivered++;
    else cPartial++;
  });
  var cLost = full.filter(function(x) { return x.reserveLost; }).length;
  var flt = poTrackerReserve1021Flt;
  var list = flt === 'all' ? full : (flt === 'lost' ? full.filter(function(x) { return x.reserveLost; }) : full.filter(function(x) { return x.deliveryStatus === flt; }));
  var cDanger = 0, cWarn = 0, cOk = 0, cNoLink = 0;
  list.forEach(function(x) {
    var s = _poTrackerReserve1021Status(_poTrackerReserve1021Days(x.reserveExpiryDate)).key;
    if (s === 'danger') cDanger++;
    if (s === 'warn') cWarn++;
    if (s === 'ok') cOk++;
    if (!x.link) cNoLink++;
  });
  var html = '<div class="card" style="margin-bottom:12px;padding:16px">';
  html += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px">';
  html += '<div style="font-weight:600;font-size:14px">🔖 รายการจองคลัง 1021 (' + list.length + '/' + full.length + ' รายการ)</div>';
  html += '<button class="btn bo" onclick="poTrackerExportReserve1021Xlsx()">📤 Export Excel (ตามตัวกรองนี้)</button>';
  html += '</div>';
  html += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px">';
  [
    { key: 'pending', label: '🕗 ยังไม่ส่ง', count: cPending },
    { key: 'partial', label: '📦 ส่งบางส่วน (เหลือจอง)', count: cPartial },
    { key: 'delivered', label: '✅ ส่งแล้ว', count: cDelivered },
    { key: 'lost', label: '❌ หลุดจอง', count: cLost },
    { key: 'all', label: 'ทั้งหมด', count: full.length }
  ].forEach(function(tab) {
    html += '<button class="btn bsm ' + (flt === tab.key ? 'bp' : 'bo') + '" onclick="poTrackerReserve1021SetFlt(\'' + tab.key + '\')">' + tab.label + ' (' + tab.count + ')</button>';
  });
  html += '</div>';
  if (flt === 'partial') {
    html += '<div class="hint" style="margin-bottom:12px;font-size:11.5px">รายการที่ส่งไปแล้วบางส่วน แต่ยังเหลือจำนวนที่ยังไม่ส่ง — เช่น กรณีจองเกินแล้วของเหลือไม่ได้ขาย ควรตรวจสอบและพิจารณาดีดจองส่วนที่เหลือออก</div>';
  }
  if (flt === 'lost') {
    html += '<div class="hint" style="margin-bottom:12px;font-size:11.5px">รายการที่ถึงกำหนดวันจองแล้วแต่ไม่ได้เลื่อน ทำให้หลุดจอง — กด "↩️ เลิกหลุดจอง" ถ้าจองใหม่/เลื่อนให้แล้ว</div>';
  }
  html += '<div style="display:flex;gap:14px;flex-wrap:wrap;margin-bottom:14px">';
  html += '<div><div style="font-size:20px;font-weight:600;color:#ef4444">' + cDanger + '</div><div style="font-size:11px;color:var(--text2)">เลยกำหนด / เหลือ ≤2 วัน</div></div>';
  html += '<div><div style="font-size:20px;font-weight:600;color:#d97706">' + cWarn + '</div><div style="font-size:11px;color:var(--text2)">ใกล้ครบกำหนด (≤7 วัน)</div></div>';
  html += '<div><div style="font-size:20px;font-weight:600;color:#16a34a">' + cOk + '</div><div style="font-size:11px;color:var(--text2)">ยังมีเวลา</div></div>';
  html += '<div><div style="font-size:20px;font-weight:600;color:var(--text2)">' + cNoLink + '</div><div style="font-size:11px;color:var(--text2)">ยังไม่มีลิงก์แนบ</div></div>';
  html += '</div>';
  if (!list.length) {
    html += '<div style="color:var(--text2);font-size:12.5px;padding:10px 0">ไม่มีรายการที่จองคลัง 1021 อยู่ตามตัวกรองด้านบน (ลองเปลี่ยนแท็บสถานะส่งมอบ หรือเลือก Dealer/ค้นหาใหม่)</div>';
    html += '</div>';
    return html;
  }
  html += '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12.5px;min-width:720px">';
  html += '<thead><tr style="text-align:left;color:var(--text2);font-size:11px">';
  ['สินค้า', 'SKU', 'จำนวน', 'ส่งแล้ว/เหลือ', 'SO / Dealer', 'จองวันที่ → ถึงวันที่', 'เหลือเวลา', 'ลิงก์แนบ', ''].forEach(function(h) {
    html += '<th style="padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">' + h + '</th>';
  });
  html += '</tr></thead><tbody>';
  list.forEach(function(x) {
    var days = _poTrackerReserve1021Days(x.reserveExpiryDate);
    var st = _poTrackerReserve1021Status(days);
    var rowBg = st.key === 'danger' ? 'background:#ef44441a' : (st.key === 'warn' ? 'background:#d977061a' : '');
    html += '<tr style="' + rowBg + '">';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);font-weight:600">' + sanitize(x.name);
    if (x.reserveLost) html += '<br><span style="font-size:10px;padding:2px 7px;border-radius:999px;background:rgba(239,68,68,.15);color:#ef4444;display:inline-block;margin-top:3px">❌ หลุดจอง' + (x.so.items[x.idx] && x.so.items[x.idx].reserveLostDate ? ' ' + fD(x.so.items[x.idx].reserveLostDate) : '') + '</span>';
    else if (x.everReserveLost) html += '<br><span style="font-size:10px;padding:2px 7px;border-radius:999px;background:rgba(217,119,6,.15);color:#d97706;display:inline-block;margin-top:3px">⚠️ เคยหลุดจอง</span>';
    html += '</td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);font-family:monospace;font-size:11px;color:var(--text2)">' + sanitize(x.sku) + '</td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);text-align:center">' + x.qty + '</td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);text-align:center">' +
      (x.deliveryStatus === 'delivered' ? '<span style="color:#16a34a">✅ ครบ</span>' :
       x.deliveryStatus === 'partial' ? '<span style="color:#d97706">' + x.delivered + '/' + x.qty + ' (เหลือ ' + x.remaining + ')</span>' :
       '<span style="color:var(--text2)">0/' + x.qty + '</span>') + '</td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border)">' + _poTrackerSoLinksHtml(x.so) + '<div style="font-size:10px;color:var(--text2);margin-top:1px">' + sanitize(x.so.dealerName || '-') + '</div></td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">' + (x.reserveDate ? fD(x.reserveDate) : '-') + ' → ' + (x.reserveExpiryDate ? fD(x.reserveExpiryDate) : '-') + '</td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border)"><span style="font-weight:700;color:' + st.color + '">' + st.label + '</span></td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border)">' + (x.link ? '<a href="' + sanitize(x.link) + '" target="_blank" rel="noopener" style="color:var(--accent)">🔗 เปิดลิงก์</a>' : '<span style="color:var(--text2);font-size:11px">—</span>') + '</td>';
    html += '<td style="padding:7px 8px;border-bottom:1px solid var(--border);white-space:nowrap">' +
      '<a href="#" onclick="showSOEditItemsModal(\'' + x.so.id + '\');return false" style="font-size:11px;color:var(--accent)">✏️ แก้ไขวันจอง</a><br>' +
      '<a href="#" onclick="soToggleItemReserveLost(\'' + x.so.id + '\',' + x.idx + ');return false" style="font-size:11px;color:' + (x.reserveLost ? 'var(--text2)' : '#ef4444') + '">' + (x.reserveLost ? '↩️ เลิกหลุดจอง' : '❌ มาร์คหลุดจอง') + '</a></td>';
    html += '</tr>';
  });
  html += '</tbody></table></div></div>';
  return html;
}

function poTrackerExportReserve1021Xlsx() {
  ensureXLSX().then(function() {
    _poTrackerExportReserve1021XlsxImpl();
  }).catch(function(e) {
    if (typeof toast === 'function') toast('⚠️ โหลดไลบรารีไม่สำเร็จ: ' + (e && e.message || e), true);
  });
}
var POTRACKER_RESERVE1021_DELIVERY_LABEL = { pending: 'ยังไม่ส่ง', partial: 'ส่งบางส่วน (เหลือจอง)', delivered: 'ส่งแล้ว' };
function _poTrackerExportReserve1021XlsxImpl() {
  var all = ST.getAll('salesOrders').slice();
  var baseRows = all.map(_poTrackerBuildRow);
  var full = _poTrackerReserve1021Flatten(baseRows);
  var flt = poTrackerReserve1021Flt;
  var list = flt === 'all' ? full : (flt === 'lost' ? full.filter(function(x) { return x.reserveLost; }) : full.filter(function(x) { return x.deliveryStatus === flt; }));
  var fltLabel = flt === 'lost' ? 'หลุดจอง' : (POTRACKER_RESERVE1021_DELIVERY_LABEL[flt] || 'ทั้งหมด');
  if (!list.length) { toast('ไม่มีรายการจองคลัง 1021 ตามตัวกรองที่เลือก (' + fltLabel + ')'); return; }
  var header = ['SKU', 'รายการสินค้า', 'จำนวน', 'ส่งแล้ว', 'เหลือยังไม่ส่ง', 'สถานะส่งมอบ', 'SO Number', 'PO ลูกค้า', 'Dealer', 'จองวันที่', 'จองถึงวันที่', 'เหลือเวลา (วัน)', 'สถานะจอง', 'หลุดจอง', 'ลิงก์แนบ'];
  var dataRows = list.map(function(x) {
    var days = _poTrackerReserve1021Days(x.reserveExpiryDate);
    var st = _poTrackerReserve1021Status(days);
    var lostLabel = x.reserveLost ? 'หลุดจอง' : (x.everReserveLost ? 'เคยหลุดจอง' : '');
    return [x.sku, x.name, x.qty, x.delivered, x.remaining, POTRACKER_RESERVE1021_DELIVERY_LABEL[x.deliveryStatus] || '',
      x.so.soNumber || '', x.so.customerPO || '', x.so.dealerName || '',
      x.reserveDate ? fD(x.reserveDate) : '', x.reserveExpiryDate ? fD(x.reserveExpiryDate) : '',
      days === null ? '' : days, st.label, lostLabel, x.link || ''];
  });
  var ws = XLSX.utils.aoa_to_sheet([header].concat(dataRows));
  ws['!cols'] = [{ wch: 14 }, { wch: 28 }, { wch: 8 }, { wch: 9 }, { wch: 12 }, { wch: 18 }, { wch: 14 }, { wch: 16 }, { wch: 22 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 12 }, { wch: 34 }];
  var wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'จองคลัง 1021');
  XLSX.writeFile(wb, 'po-tracker-จองคลัง-1021-' + _td() + '.xlsx');
  toast('📤 Export รายการจองคลัง 1021 แล้ว (' + list.length + ' รายการ)');
}

// ================================================================
// หน้าแยกตาม Dealer — รวมสินค้าทุก PO ของ Dealer เดียวกันเข้าด้วยกันต่อ product (เช่น Matrice 400 รวม 5 ลำ
// จาก PO 123 3 ลำ รอ PR/PO + PO 124 2 ลำ ส่งแล้ว) ให้เห็นงานค้างทั้งหมดของ Dealer นี้ในที่เดียว
// ================================================================

var poTrackerDealerPageFlt = ''; // Dealer ที่เลือกดูอยู่ในหน้านี้ — จำค่าไว้ข้ามการ render ภายในหน้าเดียวกัน
var poTrackerDealerViewMode = 'table'; // table | card — ตารางเป็นค่าเริ่มต้น (ผู้ใช้ขอให้ดูง่ายกว่าการ์ด 2026-10-08)
var poTrackerDealerSort = 'product';   // product | date_desc | date_asc — เรียงตารางรายละเอียด (product = จัดกลุ่มตามสินค้า)
var poTrackerDealerSearch = '';        // ค้นหาสินค้าตาม SKU/ชื่อ ในหน้านี้
var poTrackerDealerStatusFlt = '';     // '' | shipped | pending — กรองตามสถานะส่งของ ใช้ร่วมกันทั้งมุมมองการ์ด/ตาราง/สรุปต่อสินค้า/คัดลอกสรุป
var poTrackerDealerPageMode = 'dealer'; // dealer | allProducts — ดูตาม Dealer เดียว หรือสรุปสินค้ารวมทุก Dealer
var poTrackerDealerAllProductsExpanded = {}; // sku/model -> เปิด/ปิดรายละเอียดต่อ Dealer ในมุมมองสรุปรวมทุก Dealer
var poTrackerDealerVatMode = 'ex';     // ex | in — การ์ดสรุปยอดเงินด้านบนโชว์ไม่รวม VAT (ตรงกับ unitPrice ในระบบ) หรือรวม VAT 7%
var poTrackerDealerAllViewMode = 'byProduct'; // byProduct | byDealer — มุมมอง "สรุปสินค้ารวมทุก Dealer": จัดกลุ่มตามสินค้า (เดิม) หรือเทียบยอดต่อ Dealer
var poTrackerDealerAllSortKey = 'totalVal'; // name | totalVal | doneVal | leftVal | openVal — คอลัมน์ที่เรียงอยู่ในตารางเทียบยอดต่อ Dealer
var poTrackerDealerAllSortDir = -1; // 1 = น้อยไปมาก, -1 = มากไปน้อย (ชื่อ Dealer ใช้ -1 = Z→A)
var poTrackerDealerPOStatusFlt = ''; // '' | pending | partial | closed — กรองมุมมอง "ตาม PO" ตามสถานะทั้งใบ (ต่างจาก poTrackerDealerStatusFlt ที่กรองระดับรายการสินค้า)
var poTrackerDealerPOExpanded = {}; // soId -> เปิด/ปิดรายการสินค้าทั้งหมดของ PO/SO นั้นในมุมมอง "ตาม PO"
var poTrackerDealerMonthlySubView = 'po'; // po | invoice — มุมมอง "รายเดือน": ยอด PO รายเดือน (ตามวันที่ PO ลูกค้า) หรือ ยอด Invoice รายเดือน (ตามวันที่ Invoice ของแต่ละรอบส่งมอบ)
var poTrackerDealerMonthlyYear = '';      // '' = ทุกปี, else 'YYYY' — กรองปีในมุมมอง "รายเดือน"
var poTrackerDealerMonthlyExpanded = {};  // 'po:YYYY-MM' / 'invoice:YYYY-MM' -> เปิด/ปิด drill-down รายการของเดือนนั้น
var POTRACKER_DEALER_LS_KEY = 'v7_poTrackerDealer_lastDealer'; // จำ Dealer ล่าสุดที่เปิดดู (ต่อเครื่อง)
var POTRACKER_VAT_RATE = 0.07;

function poTrackerDealerSelect(v) {
  poTrackerDealerPageFlt = v;
  try { localStorage.setItem(POTRACKER_DEALER_LS_KEY, v || ''); } catch (e) {}
  render();
}

// รวมสินค้าทุก PO/SO ของ Dealer หนึ่งเป็น product เดียวกัน + เก็บยอดแยกตาม bucket (ส่งแล้ว/รอPR-PO/จองรอส่ง/อื่นๆ)
// แยกออกมาเป็นฟังก์ชันกลาง ใช้ร่วมกันทั้งหน้า render, ปุ่มคัดลอกสรุป, และปุ่ม export Excel เฉพาะ Dealer นี้
function _poTrackerDealerBuildProducts(dealerName) {
  var dealerSOs = ST.getAll('salesOrders').filter(function(s) { return s.dealerName === dealerName; });
  var productMap = {};
  dealerSOs.forEach(function(s) {
    (s.items || []).forEach(function(it, idx) {
      var key = it.sku || it.model || '-';
      if (!productMap[key]) {
        productMap[key] = { model: it.model || it.sku || '-', sku: it.sku || '', totalQty: 0, deliveredQty: 0, pos: [], byBucket: {} };
        POTRACKER_ITEM_BUCKETS.forEach(function(b) { productMap[key].byBucket[b.key] = 0; });
      }
      var qty = Number(it.qty) || 0;
      var bucket = _poTrackerItemBucket(it, s);
      productMap[key].totalQty += qty;
      productMap[key].byBucket[bucket] += qty;
      if (bucket === 'shipped') productMap[key].deliveredQty += qty;
      productMap[key].pos.push({ so: s, idx: idx, item: it, qty: qty, bucket: bucket, model: it.model || it.sku || '-', sku: it.sku || '' });
    });
  });
  var products = Object.keys(productMap).map(function(k) { return productMap[k]; })
    .sort(function(a, b) { return b.totalQty - a.totalQty; });
  return { dealerSOs: dealerSOs, products: products };
}

// กรองรายการ pos ของแต่ละ product ตามสถานะส่ง (ส่งแล้ว/ค้างส่ง) แล้วคำนวณยอดรวมใหม่จากรายการที่เหลือ
// ใช้ร่วมกันทั้งมุมมองตาราง/การ์ด/ปุ่มคัดลอกสรุป เพื่อให้ตัวเลขตรงกับสิ่งที่กรองอยู่บนจอ
function _poTrackerDealerApplyStatusFilter(products, statusFlt) {
  if (!statusFlt) return products;
  var out = [];
  products.forEach(function(p) {
    var pos = p.pos.filter(function(x) { return statusFlt === 'shipped' ? x.bucket === 'shipped' : x.bucket !== 'shipped'; });
    if (!pos.length) return;
    var byBucket = {};
    POTRACKER_ITEM_BUCKETS.forEach(function(b) { byBucket[b.key] = 0; });
    var totalQty = 0, deliveredQty = 0;
    pos.forEach(function(x) { totalQty += x.qty; byBucket[x.bucket] += x.qty; if (x.bucket === 'shipped') deliveredQty += x.qty; });
    out.push({ model: p.model, sku: p.sku, totalQty: totalQty, deliveredQty: deliveredQty, pos: pos, byBucket: byBucket });
  });
  return out;
}

// สรุปยอดเงินของ Dealer 1 ราย จาก SO ทั้งหมดของ Dealer นั้น (ไม่ขึ้นกับตัวกรองค้นหา/สถานะบนจอ — ไว้โชว์การ์ดสรุปรวม)
// - totalVal/totalQty: ทุกรายการในทุก SO ไม่ว่าจะปิดหรือยังเปิด
// - doneVal/doneQty: เฉพาะส่วนที่ bucket เป็น "ส่งแล้ว" จริง (เหมือน deliveredQty ใน _poTrackerDealerBuildProducts)
// - openVal/openCount: ยอดรวมทั้งใบ (ไม่ใช่แค่ส่วนที่เหลือ) ของ SO ที่สถานะยังไม่ถึง "ปิด" — นับรวมใบที่ส่งไปแล้วบางส่วนด้วย
//   เพราะยังไม่ออก Invoice/ปิดงาน ราคาต่อหน่วย (unitPrice) ในระบบเป็นราคาไม่รวม VAT เหมือนใบเสนอราคา/SO
function _poTrackerDealerMoneyTotals(dealerSOs) {
  var totalQty = 0, totalVal = 0, doneQty = 0, doneVal = 0, openVal = 0, openCount = 0;
  dealerSOs.forEach(function(s) {
    var soVal = 0;
    (s.items || []).forEach(function(it) {
      var qty = Number(it.qty) || 0;
      var price = Number(it.unitPrice) || 0;
      var lineVal = qty * price;
      totalQty += qty; totalVal += lineVal; soVal += lineVal;
      if (_poTrackerItemBucket(it, s) === 'shipped') { doneQty += qty; doneVal += lineVal; }
    });
    if (s.status !== 'closed') { openVal += soVal; openCount++; }
  });
  return {
    soCount: dealerSOs.length, openCount: openCount,
    totalQty: totalQty, totalVal: totalVal,
    doneQty: doneQty, doneVal: doneVal,
    leftQty: totalQty - doneQty, leftVal: totalVal - doneVal,
    openVal: openVal
  };
}

// แปลงยอด "ไม่รวม VAT" ตามโหมดที่เลือกไว้ (poTrackerDealerVatMode) — ไม่รวม VAT (ค่าเริ่มต้น ตรงกับ unitPrice จริง) หรือรวม VAT 7%
function _poTrackerDealerMoney(exVatVal) {
  var v = poTrackerDealerVatMode === 'in' ? exVatVal * (1 + POTRACKER_VAT_RATE) : exVatVal;
  return '฿' + fmtMoney(Math.round(v));
}

function poTrackerDealerSetVatMode(mode) { poTrackerDealerVatMode = mode; render(); }

// คัดลอกยอดเดียว (ตัวเลขดิบของ metric 1 การ์ด) — กดปุ่ม 📋 บนการ์ด
function poTrackerDealerCopyMetric(label, text) {
  if (typeof copyText === 'function') copyText(text, '📋 คัดลอก "' + label + '" แล้ว');
}

// คัดลอกตัวเลขสรุปทั้ง 4 การ์ดของ Dealer ที่เลือกอยู่ เป็นก้อนเดียว — สำหรับเอาไปกรอก forecast/วิเคราะห์ต่อ
function poTrackerDealerCopyAllMetrics() {
  if (!poTrackerDealerPageFlt) return;
  var dealerSOs = ST.getAll('salesOrders').filter(function(s) { return s.dealerName === poTrackerDealerPageFlt; });
  var t = _poTrackerDealerMoneyTotals(dealerSOs);
  var tag = poTrackerDealerVatMode === 'in' ? '(รวม VAT 7%)' : '(ไม่รวม VAT)';
  var lines = [
    'สรุปยอด PO — ' + poTrackerDealerPageFlt + ' ' + tag,
    'รวมทุก PO\t' + t.totalQty + ' ชิ้น\t' + _poTrackerDealerMoney(t.totalVal).replace('฿', '') + ' บาท',
    'ส่งแล้ว\t' + t.doneQty + ' ชิ้น\t' + _poTrackerDealerMoney(t.doneVal).replace('฿', '') + ' บาท',
    'คงเหลือค้างส่ง\t' + t.leftQty + ' ชิ้น\t' + _poTrackerDealerMoney(t.leftVal).replace('฿', '') + ' บาท',
    'PO ที่ยังไม่ปิด (' + t.openCount + '/' + t.soCount + ' ใบ)\t-\t' + _poTrackerDealerMoney(t.openVal).replace('฿', '') + ' บาท'
  ];
  if (typeof copyText === 'function') copyText(lines.join('\n'), '📋 คัดลอกสรุปยอด ' + poTrackerDealerPageFlt + ' แล้ว');
}

// การ์ดสรุปยอด 1 ใบ (ไอคอน/label ซ้าย ปุ่มคัดลอกขวาบน ยอดเงินตัวใหญ่ + จำนวนชิ้นเล็กด้านล่าง)
function _poTrackerDealerMetricCardHtml(icon, label, qtyLabel, color, exVatVal) {
  var copyVal = fmtMoney(Math.round(poTrackerDealerVatMode === 'in' ? exVatVal * (1 + POTRACKER_VAT_RATE) : exVatVal));
  return '<div style="flex:1;min-width:150px;background:var(--bg2);border:1px solid var(--border);border-radius:10px;padding:12px 14px;position:relative">' +
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px">' +
    '<div style="font-size:11px;color:var(--text2);font-weight:600">' + icon + ' ' + label + '</div>' +
    '<button class="btn bsm bo" style="padding:2px 6px;font-size:10px" title="คัดลอกยอดนี้" onclick="poTrackerDealerCopyMetric(\'' + label.replace(/'/g, "\\'") + '\',\'' + copyVal + '\')">📋</button>' +
    '</div>' +
    '<div style="font-size:19px;font-weight:700;color:' + color + ';margin-top:4px">' + _poTrackerDealerMoney(exVatVal) + '</div>' +
    (qtyLabel ? '<div style="font-size:10.5px;color:var(--text3);margin-top:2px">' + qtyLabel + '</div>' : '') +
    '</div>';
}

// แผงการ์ดสรุปยอด 4 ใบของ Dealer ที่เลือกอยู่ + ตัวสลับ VAT + ปุ่มคัดลอกรวม — แสดงบนสุดของมุมมอง Dealer เดียว
function _poTrackerDealerMetricCardsHtml(dealerName, t) {
  var html = '<div class="card" style="margin-bottom:12px;padding:16px">';
  html += '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">';
  html += '<div style="font-size:11px;color:var(--text2)">สรุปยอด PO — ' + sanitize(dealerName) + ' (' + t.soCount + ' SO)</div>';
  html += '<div style="display:flex;gap:4px;background:var(--bg2);border:1px solid var(--border);border-radius:8px;padding:2px">';
  html += '<button class="btn bsm" style="border:none;' + (poTrackerDealerVatMode === 'ex' ? 'background:var(--accent);color:#fff' : 'background:none;color:var(--text2)') + '" onclick="poTrackerDealerSetVatMode(\'ex\')">ไม่รวม VAT</button>';
  html += '<button class="btn bsm" style="border:none;' + (poTrackerDealerVatMode === 'in' ? 'background:var(--accent);color:#fff' : 'background:none;color:var(--text2)') + '" onclick="poTrackerDealerSetVatMode(\'in\')">รวม VAT 7%</button>';
  html += '</div></div>';

  html += '<div style="display:flex;gap:10px;flex-wrap:wrap">';
  html += _poTrackerDealerMetricCardHtml('📦', 'รวมทุก PO', 'สั่งรวม ' + t.totalQty + ' ชิ้น', 'var(--text)', t.totalVal);
  html += _poTrackerDealerMetricCardHtml('✅', 'ส่งแล้ว', 'ส่งแล้ว ' + t.doneQty + ' ชิ้น', '#22c55e', t.doneVal);
  html += _poTrackerDealerMetricCardHtml('⏳', 'คงเหลือค้างส่ง', 'ค้างส่ง ' + t.leftQty + ' ชิ้น', '#f59e0b', t.leftVal);
  html += _poTrackerDealerMetricCardHtml('📂', 'PO ที่ยังไม่ปิด', t.openCount + '/' + t.soCount + ' ใบยังไม่ปิด', '#8b5cf6', t.openVal);
  html += '</div>';

  html += '<div style="margin-top:10px;text-align:right">';
  html += '<button class="btn bsm bo" onclick="poTrackerDealerCopyAllMetrics()">📋 คัดลอกตัวเลขทั้งหมด (สำหรับ Forecast)</button>';
  html += '</div>';
  html += '</div>';
  return html;
}

// เรียงตารางเทียบยอดต่อ Dealer ตามคอลัมน์ที่กด — กดซ้ำคอลัมน์เดิมสลับทิศทาง
function poTrackerDealerAllSortBy(key) {
  if (poTrackerDealerAllSortKey === key) poTrackerDealerAllSortDir *= -1;
  else { poTrackerDealerAllSortKey = key; poTrackerDealerAllSortDir = (key === 'name' ? 1 : -1); }
  render();
}

// ตารางเทียบยอดเงิน (รวมทุก PO / ส่งแล้ว / คงเหลือค้างส่ง / PO ที่ยังไม่ปิด) ของทุก Dealer ในหน้าเดียว — นิยามเดียวกับการ์งสรุปในมุมมอง Dealer เดียว
function _poTrackerAllDealersMoneySummaryHtml() {
  var all = ST.getAll('salesOrders');
  var dealerNames = Array.from(new Set(all.map(function(s) { return s.dealerName || ''; }).filter(Boolean)));
  var rowsData = dealerNames.map(function(name) {
    var t = _poTrackerDealerMoneyTotals(all.filter(function(s) { return s.dealerName === name; }));
    t.name = name;
    return t;
  });
  var key = poTrackerDealerAllSortKey, dir = poTrackerDealerAllSortDir;
  var fieldMap = { name: 'name', totalVal: 'totalVal', doneVal: 'doneVal', leftVal: 'leftVal', openVal: 'openVal' };
  rowsData.sort(function(a, b) {
    if (key === 'name') return dir * String(a.name).localeCompare(String(b.name), 'th');
    return dir * ((b[fieldMap[key]] || 0) - (a[fieldMap[key]] || 0));
  });

  var html = '<div style="display:flex;justify-content:flex-end;margin-bottom:8px">';
  html += '<button class="btn bsm bo" onclick="poTrackerDealerAllCopyMoneyTable()">📋 คัดลอกตาราง (วางลง Excel)</button>';
  html += '</div>';
  html += '<div style="overflow-x:auto;border:1px solid var(--border);border-radius:10px">';
  html += '<table style="width:100%;border-collapse:collapse;font-size:12.5px"><thead><tr style="background:var(--bg2)">';
  [['name', 'Dealer'], ['totalVal', 'รวมทุก PO'], ['doneVal', 'ส่งแล้ว'], ['leftVal', 'คงเหลือค้างส่ง'], ['openVal', 'PO ที่ยังไม่ปิด']].forEach(function(c) {
    html += '<th style="text-align:' + (c[0] === 'name' ? 'left' : 'right') + ';padding:8px 10px;font-size:11px;color:var(--text2);white-space:nowrap;cursor:pointer" onclick="poTrackerDealerAllSortBy(\'' + c[0] + '\')">' + c[1] + (poTrackerDealerAllSortKey === c[0] ? (poTrackerDealerAllSortDir === 1 ? ' ▲' : ' ▼') : ' ⇕') + '</th>';
  });
  html += '<th style="text-align:right;padding:8px 10px;font-size:11px;color:var(--text2);white-space:nowrap">SO เปิด/ทั้งหมด</th>';
  html += '</tr></thead><tbody>';
  if (!rowsData.length) {
    html += '<tr><td colspan="6" style="padding:20px;text-align:center;color:var(--text2)">ยังไม่มีข้อมูล</td></tr>';
  }
  rowsData.forEach(function(t) {
    html += '<tr style="border-top:1px solid var(--border)">';
    html += '<td style="padding:8px 10px"><a href="#" onclick="go(\'poTrackerDealer\',{dealerName:\'' + sanitize(t.name).replace(/'/g, "\\'") + '\'});return false" style="color:var(--accent);font-weight:600">🏪 ' + sanitize(t.name) + '</a></td>';
    html += '<td class="num" style="padding:8px 10px;text-align:right">' + _poTrackerDealerMoney(t.totalVal) + '</td>';
    html += '<td style="padding:8px 10px;text-align:right;color:#22c55e">' + _poTrackerDealerMoney(t.doneVal) + '</td>';
    html += '<td style="padding:8px 10px;text-align:right;color:#f59e0b">' + _poTrackerDealerMoney(t.leftVal) + '</td>';
    html += '<td style="padding:8px 10px;text-align:right;color:#8b5cf6">' + _poTrackerDealerMoney(t.openVal) + '</td>';
    html += '<td style="padding:8px 10px;text-align:right;color:var(--text2)">' + t.openCount + '/' + t.soCount + '</td>';
    html += '</tr>';
  });
  html += '</tbody></table></div>';
  return html;
}

// คัดลอกตารางเทียบยอดต่อ Dealer เป็น TSV (ลำดับ/การเรียงตรงกับที่โชว์บนจอ) — วางลง Excel/Sheets ได้เลย
function poTrackerDealerAllCopyMoneyTable() {
  var all = ST.getAll('salesOrders');
  var dealerNames = Array.from(new Set(all.map(function(s) { return s.dealerName || ''; }).filter(Boolean)));
  var rowsData = dealerNames.map(function(name) {
    var t = _poTrackerDealerMoneyTotals(all.filter(function(s) { return s.dealerName === name; }));
    t.name = name;
    return t;
  });
  var key = poTrackerDealerAllSortKey, dir = poTrackerDealerAllSortDir;
  var fieldMap = { name: 'name', totalVal: 'totalVal', doneVal: 'doneVal', leftVal: 'leftVal', openVal: 'openVal' };
  rowsData.sort(function(a, b) {
    if (key === 'name') return dir * String(a.name).localeCompare(String(b.name), 'th');
    return dir * ((b[fieldMap[key]] || 0) - (a[fieldMap[key]] || 0));
  });
  var tag = poTrackerDealerVatMode === 'in' ? ' (รวม VAT 7%)' : ' (ไม่รวม VAT)';
  var rows = [['Dealer', 'รวมทุก PO' + tag, 'ส่งแล้ว' + tag, 'คงเหลือค้างส่ง' + tag, 'PO ที่ยังไม่ปิด' + tag, 'SO เปิด/ทั้งหมด'].join('\t')];
  rowsData.forEach(function(t) {
    rows.push([t.name, _poTrackerDealerMoney(t.totalVal).replace('฿', ''), _poTrackerDealerMoney(t.doneVal).replace('฿', ''),
      _poTrackerDealerMoney(t.leftVal).replace('฿', ''), _poTrackerDealerMoney(t.openVal).replace('฿', ''), t.openCount + '/' + t.soCount].join('\t'));
  });
  if (typeof copyText === 'function') copyText(rows.join('\n'), '📋 คัดลอกตารางเทียบยอดต่อ Dealer แล้ว');
}

// รวมสินค้าทุก Dealer (ทุก PO/SO ที่มี dealerName) เป็น product เดียวกัน + แยกยอดต่อ Dealer พร้อมรายการ SO/PO ที่มาของแต่ละยอด
// ใช้สำหรับมุมมอง "สรุปสินค้ารวมทุก Dealer" ดูภาพรวมว่าสินค้าหนึ่งสั่ง/ส่งแล้ว/ค้างเท่าไหร่รวมทุกบริษัท และแยกต่อบริษัทมาจาก SO/PO ไหนบ้าง
function _poTrackerAllDealersBuildProducts() {
  var all = ST.getAll('salesOrders').filter(function(s) { return s.dealerName; });
  var productMap = {};
  all.forEach(function(s) {
    (s.items || []).forEach(function(it, idx) {
      var key = it.sku || it.model || '-';
      if (!productMap[key]) productMap[key] = { model: it.model || it.sku || '-', sku: it.sku || '', totalQty: 0, deliveredQty: 0, dealers: {} };
      var qty = Number(it.qty) || 0;
      var bucket = _poTrackerItemBucket(it, s);
      var p = productMap[key];
      p.totalQty += qty;
      if (bucket === 'shipped') p.deliveredQty += qty;
      var dn = s.dealerName || '(ไม่ระบุ Dealer)';
      if (!p.dealers[dn]) p.dealers[dn] = { name: dn, totalQty: 0, deliveredQty: 0, pos: [] };
      p.dealers[dn].totalQty += qty;
      if (bucket === 'shipped') p.dealers[dn].deliveredQty += qty;
      p.dealers[dn].pos.push({ so: s, idx: idx, item: it, qty: qty, bucket: bucket });
    });
  });
  var products = Object.keys(productMap).map(function(k) {
    var p = productMap[k];
    p.dealerList = Object.keys(p.dealers).map(function(dn) { return p.dealers[dn]; })
      .sort(function(a, b) { return b.totalQty - a.totalQty; });
    return p;
  }).sort(function(a, b) { return b.totalQty - a.totalQty; });
  return products;
}

// ปุ่มกรองสถานะส่งของ (ทั้งหมด/ส่งแล้ว/ค้างส่ง) — ใช้ร่วมกันทั้งมุมมอง Dealer เดียวและมุมมองสรุปรวมทุก Dealer
function _poTrackerDealerStatusFltHtml() {
  var html = '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">';
  html += '<span style="font-size:12px;color:var(--text2)">สถานะส่ง:</span>';
  [['', 'ทั้งหมด'], ['pending', '⏳ ค้างส่ง'], ['shipped', '✅ ส่งแล้ว']].forEach(function(o) {
    html += '<button class="btn bsm ' + (poTrackerDealerStatusFlt === o[0] ? 'bp' : 'bo') + '" onclick="poTrackerDealerStatusFlt=\'' + o[0] + '\';render()">' + o[1] + '</button>';
  });
  html += '</div>';
  return html;
}

function poTrackerDealerAllProductsToggle(key) {
  poTrackerDealerAllProductsExpanded[key] = !poTrackerDealerAllProductsExpanded[key];
  render();
}

// มุมมอง "สรุปสินค้ารวมทุก Dealer" — สำหรับ 1 สินค้า ดูได้ว่าสั่งรวมทุกบริษัทกี่ชิ้น ส่งแล้ว/ค้างเท่าไหร่
// กดขยายดูรายละเอียดต่อ Dealer ได้ว่าแต่ละบริษัทสั่งกี่ชิ้น มาจาก SO/PO ไหนบ้าง (ดูประวัติ ไม่ต้องไล่เปิดทีละ Dealer)
// สลับมุมมองของ "สรุปสินค้ารวมทุก Dealer": ตามสินค้า (เดิม) หรือเทียบยอดเงินต่อ Dealer
function poTrackerDealerSetAllViewMode(mode) { poTrackerDealerAllViewMode = mode; render(); }

function _poTrackerAllDealersPageHtml() {
  var html = '';
  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">';
  html += '<button class="btn bsm ' + (poTrackerDealerAllViewMode === 'byProduct' ? 'bp' : 'bo') + '" onclick="poTrackerDealerSetAllViewMode(\'byProduct\')">🧩 ตามสินค้า</button>';
  html += '<button class="btn bsm ' + (poTrackerDealerAllViewMode === 'byDealer' ? 'bp' : 'bo') + '" onclick="poTrackerDealerSetAllViewMode(\'byDealer\')">💰 เทียบยอดต่อ Dealer</button>';
  html += '</div>';

  if (poTrackerDealerAllViewMode === 'byDealer') {
    html += _poTrackerAllDealersMoneySummaryHtml();
    return html;
  }

  html += '<div class="card" style="margin-bottom:12px;padding:16px">';
  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">';
  html += '<input class="inp" style="flex:1;min-width:160px;max-width:260px" placeholder="🔎 ค้นหาสินค้า/SKU" value="' + sanitize(poTrackerDealerSearch) + '" oninput="poTrackerDealerSearch=this.value;render()">';
  html += _poTrackerDealerStatusFltHtml();
  html += '</div></div>';

  var allProducts = _poTrackerAllDealersBuildProducts();
  var q = poTrackerDealerSearch.trim().toLowerCase();
  var products = !q ? allProducts : allProducts.filter(function(p) {
    return (p.model || '').toLowerCase().indexOf(q) !== -1 || (p.sku || '').toLowerCase().indexOf(q) !== -1;
  });

  // กรองตามสถานะส่ง — กรองลึกถึงระดับ pos ของแต่ละ Dealer แล้วคำนวณยอดต่อสินค้า/ต่อ Dealer ใหม่จากของที่เหลือ
  if (poTrackerDealerStatusFlt) {
    var statusFlt = poTrackerDealerStatusFlt;
    products = products.map(function(p) {
      var dealerList = [];
      var totalQty = 0, deliveredQty = 0;
      p.dealerList.forEach(function(d) {
        var pos = d.pos.filter(function(x) { return statusFlt === 'shipped' ? x.bucket === 'shipped' : x.bucket !== 'shipped'; });
        if (!pos.length) return;
        var dTotalQty = 0, dDeliveredQty = 0;
        pos.forEach(function(x) { dTotalQty += x.qty; if (x.bucket === 'shipped') dDeliveredQty += x.qty; });
        totalQty += dTotalQty; deliveredQty += dDeliveredQty;
        dealerList.push({ name: d.name, totalQty: dTotalQty, deliveredQty: dDeliveredQty, pos: pos });
      });
      if (!dealerList.length) return null;
      return { model: p.model, sku: p.sku, totalQty: totalQty, deliveredQty: deliveredQty, dealerList: dealerList };
    }).filter(Boolean);
  }

  if (!products.length) {
    html += '<div class="card" style="padding:20px;text-align:center;color:var(--text2)">ไม่พบสินค้าที่ค้นหา/ตรงกับสถานะที่กรอง</div>';
    return html;
  }

  products.forEach(function(p) {
    var key = p.sku || p.model;
    var remain = p.totalQty - p.deliveredQty;
    var open = !!poTrackerDealerAllProductsExpanded[key];
    html += '<div class="card" style="margin-bottom:10px;padding:14px">';
    html += '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;cursor:pointer" onclick="poTrackerDealerAllProductsToggle(\'' + sanitize(key).replace(/'/g, "\\'") + '\')">';
    html += '<div><div style="font-weight:600;font-size:14px">' + (open ? '▼' : '▶') + ' ' + sanitize(p.model) + (p.sku ? ' <span style="font-size:11px;color:var(--text2)">(' + sanitize(p.sku) + ')</span>' : '') + '</div>' +
      '<div style="font-size:11px;color:var(--text2);margin-top:2px">' + p.dealerList.length + ' บริษัท</div></div>';
    html += '<div style="display:flex;gap:6px;flex-wrap:wrap">';
    html += '<span style="padding:2px 8px;border-radius:8px;background:var(--bg2);color:var(--text2);font-size:11px">สั่งรวม ' + p.totalQty + ' ชิ้น</span>';
    html += '<span style="padding:2px 8px;border-radius:8px;background:rgba(34,197,94,.12);color:#22c55e;font-size:11px">✅ ส่งแล้ว ' + p.deliveredQty + '</span>';
    if (remain > 0) html += '<span style="padding:2px 8px;border-radius:8px;background:rgba(245,158,11,.12);color:#f59e0b;font-size:11px">⏳ ค้าง ' + remain + '</span>';
    html += '</div></div>';

    if (open) {
      html += '<div style="border-top:1px solid var(--border);margin-top:10px;padding-top:10px">';
      p.dealerList.forEach(function(d) {
        var dRemain = d.totalQty - d.deliveredQty;
        html += '<div style="margin-bottom:10px">';
        html += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">';
        html += '<a href="#" onclick="go(\'poTrackerDealer\',{dealerName:\'' + sanitize(d.name).replace(/'/g, "\\'") + '\'});return false" style="font-weight:600;color:var(--accent)">🏪 ' + sanitize(d.name) + '</a>';
        html += '<div style="display:flex;gap:6px;flex-wrap:wrap;font-size:11px">';
        html += '<span style="color:var(--text2)">สั่ง ' + d.totalQty + '</span>';
        html += '<span style="color:#22c55e">ส่งแล้ว ' + d.deliveredQty + '</span>';
        if (dRemain > 0) html += '<span style="color:#f59e0b">ค้าง ' + dRemain + '</span>';
        html += '</div></div>';
        d.pos.forEach(function(x) {
          var b = _poTrackerBucketInfo(x.bucket);
          html += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 8px;border-radius:6px;background:var(--bg2);margin-bottom:3px;font-size:12px">';
          html += '<div><a href="#" onclick="go(\'soDetail\',{soId:\'' + x.so.id + '\'});return false" style="color:var(--accent)">📋 ' + sanitize(x.so.soNumber || x.so.customerPO || '-') + '</a>' +
            (x.so.customerPO && x.so.soNumber ? ' <span style="color:var(--text2)">· PO ' + sanitize(x.so.customerPO) + '</span>' : '') +
            (x.so.createdAt ? ' <span style="color:var(--text2)">· ' + fD(x.so.createdAt) + '</span>' : '') + '</div>';
          html += '<div style="display:flex;gap:8px;align-items:center">';
          html += '<span>x' + x.qty + '</span>';
          html += '<span style="color:' + b.color + '">' + b.icon + ' ' + b.label + '</span>';
          html += '</div></div>';
        });
        html += '</div>';
      });
      html += '</div>';
    }
    html += '</div>';
  });
  return html;
}

// สถานะทั้งใบของ PO/SO หนึ่งใบ สำหรับมุมมอง "ตาม PO" — ปิดแล้ว / แบ่งส่งบางส่วน (รวมส่งครบแล้วแต่ยังไม่ปิด) / ค้างส่ง (ยังไม่ส่งเลย)
// ต่างจาก _poTrackerItemBucket ที่เป็นสถานะต่อรายการสินค้า — ที่นี่สรุปเป็นสถานะเดียวของทั้งใบ ใช้กรอง/โชว์ badge บนหัวการ์ด
function _poTrackerSoWholeStatus(so, items) {
  var totalQty = 0, deliveredQty = 0;
  items.forEach(function(x) { totalQty += x.qty; if (x.bucket === 'shipped') deliveredQty += x.qty; });
  if (so.status === 'closed') return { key: 'closed', totalQty: totalQty, deliveredQty: deliveredQty };
  if (deliveredQty <= 0) return { key: 'pending', totalQty: totalQty, deliveredQty: deliveredQty };
  return { key: 'partial', totalQty: totalQty, deliveredQty: deliveredQty };
}

// badge สถานะทั้งใบ — ปิดแล้ว ใช้สไตล์เดียวกับ _soClosedBadgeHtml (views-so.js) ส่วนค้างส่ง/แบ่งส่งบางส่วนทำสไตล์ใกล้เคียงกัน
function _poTrackerSoWholeStatusBadgeHtml(ws) {
  if (ws.key === 'closed') return (typeof _soClosedBadgeHtml === 'function') ? _soClosedBadgeHtml({ status: 'closed' }).trim() :
    '<span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:10px;background:rgba(100,116,139,.2);color:#64748b;white-space:nowrap">🔒 ปิดแล้ว</span>';
  if (ws.key === 'pending') return '<span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:10px;background:rgba(239,68,68,.15);color:#ef4444;white-space:nowrap">⏳ ค้างส่ง</span>';
  var full = ws.totalQty > 0 && ws.deliveredQty >= ws.totalQty;
  return '<span style="font-size:10px;font-weight:700;padding:2px 8px;border-radius:10px;background:rgba(245,158,11,.15);color:#f59e0b;white-space:nowrap">🚚 ' +
    (full ? 'ส่งครบแล้ว (รอปิด)' : 'แบ่งส่งบางส่วน (ยังไม่ปิด)') + '</span>';
}

// ปุ่มกรองสถานะทั้งใบ — เฉพาะมุมมอง "ตาม PO"
function _poTrackerDealerPOStatusFltHtml() {
  var html = '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">';
  html += '<span style="font-size:12px;color:var(--text2)">สถานะ PO:</span>';
  [['', 'ทั้งหมด'], ['pending', '⏳ ค้างส่ง'], ['partial', '🚚 แบ่งส่งบางส่วนยังไม่ปิด'], ['closed', '🔒 ปิดแล้ว']].forEach(function(o) {
    html += '<button class="btn bsm ' + (poTrackerDealerPOStatusFlt === o[0] ? 'bp' : 'bo') + '" onclick="poTrackerDealerPOStatusFlt=\'' + o[0] + '\';render()">' + o[1] + '</button>';
  });
  html += '</div>';
  return html;
}

function poTrackerDealerPOToggle(soId) {
  poTrackerDealerPOExpanded[soId] = !poTrackerDealerPOExpanded[soId];
  render();
}

// มุมมอง "ตาม PO" — แยกตามใบ PO/SO ของ Dealer ที่เลือกอยู่ ดูได้ทีเดียวว่าใบไหนค้างส่ง/แบ่งส่งบางส่วนยังไม่ปิด/ปิดแล้ว
// กดขยายดูทุกรายการสินค้าในใบนั้นพร้อมสถานะแต่ละชิ้น (ไม่ต้องไปไล่เปิดทีละ SO)
function _poTrackerDealerPOViewHtml(dealerSOs, search, statusFlt) {
  var q = (search || '').trim().toLowerCase();
  var rows = dealerSOs.map(function(so) {
    var items = (so.items || []).map(function(it, idx) {
      return { idx: idx, item: it, qty: Number(it.qty) || 0, bucket: _poTrackerItemBucket(it, so), model: it.model || it.sku || '-', sku: it.sku || '' };
    });
    return { so: so, items: items, ws: _poTrackerSoWholeStatus(so, items) };
  });

  if (q) {
    rows = rows.filter(function(r) {
      if ((r.so.soNumber || '').toLowerCase().indexOf(q) !== -1) return true;
      if ((r.so.customerPO || '').toLowerCase().indexOf(q) !== -1) return true;
      return r.items.some(function(x) { return (x.model || '').toLowerCase().indexOf(q) !== -1 || (x.sku || '').toLowerCase().indexOf(q) !== -1; });
    });
  }
  if (statusFlt) rows = rows.filter(function(r) { return r.ws.key === statusFlt; });

  var prio = { pending: 0, partial: 1, closed: 2 };
  rows.sort(function(a, b) {
    if (prio[a.ws.key] !== prio[b.ws.key]) return prio[a.ws.key] - prio[b.ws.key];
    return (b.so.createdAt || '').localeCompare(a.so.createdAt || '');
  });

  var html = '<div style="margin-bottom:10px">' + _poTrackerDealerPOStatusFltHtml() + '</div>';

  if (!rows.length) {
    html += '<div class="card" style="padding:20px;text-align:center;color:var(--text2)">ไม่พบ PO/SO ที่ค้นหา/ตรงกับสถานะที่กรอง</div>';
    return html;
  }

  rows.forEach(function(r) {
    var so = r.so, ws = r.ws, open = !!poTrackerDealerPOExpanded[so.id];
    var pct = ws.totalQty > 0 ? Math.min(100, Math.round(ws.deliveredQty / ws.totalQty * 100)) : 0;
    html += '<div class="card" style="margin-bottom:10px;padding:14px">';
    html += '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap">';
    html += '<div style="min-width:0">';
    html += '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">' +
      '<a href="#" onclick="go(\'soDetail\',{soId:\'' + so.id + '\'});return false" style="font-weight:600;color:var(--accent)">📋 ' + sanitize(so.soNumber || '-') + '</a>' +
      (so.customerPO ? '<span style="font-size:11px;color:var(--text2)">· PO ' + sanitize(so.customerPO) + '</span>' : '') +
      _poTrackerSoWholeStatusBadgeHtml(ws) + _poTrackerInvoiceBadgeHtml(so) + '</div>';
    html += _poTrackerDateLineHtml(so);
    html += '</div>';
    html += '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end">';
    if (ws.key !== 'closed') html += _poTrackerWaitBadgeHtml(so);
    html += '</div></div>';

    html += '<div style="margin-top:10px">';
    html += '<div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text2);margin-bottom:3px">' +
      '<span>ส่งแล้ว ' + ws.deliveredQty + '/' + ws.totalQty + ' ชิ้น</span><span>' + pct + '%</span></div>';
    html += '<div style="height:7px;border-radius:5px;background:var(--bg2);overflow:hidden"><div style="height:100%;width:' + pct + '%;background:' + (ws.key === 'closed' ? '#64748b' : (pct >= 100 ? '#22c55e' : '#f59e0b')) + '"></div></div>';
    html += '</div>';

    html += '<div style="margin-top:10px">';
    html += '<a href="#" onclick="poTrackerDealerPOToggle(\'' + so.id + '\');return false" style="font-size:12px;color:var(--accent)">' + (open ? '▼ ซ่อนรายการสินค้า' : '▶ ดูทุกรายการสินค้า (' + r.items.length + ')') + '</a>';
    html += '</div>';

    if (open) {
      html += '<div style="border-top:1px solid var(--border);margin-top:8px;padding-top:8px">';
      r.items.forEach(function(x) {
        var b = _poTrackerBucketInfo(x.bucket);
        html += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 8px;border-radius:6px;background:var(--bg2);margin-bottom:4px;font-size:12px;flex-wrap:wrap">';
        html += '<div style="min-width:0">' + sanitize(x.model) + (x.sku ? ' <span style="font-size:10px;color:var(--text2)">(' + sanitize(x.sku) + ')</span>' : '') + '</div>';
        html += '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">';
        html += '<span>x' + x.qty + '</span>';
        html += '<span style="color:' + b.color + '">' + b.icon + ' ' + b.label + '</span>';
        html += '</div></div>';
      });
      html += '</div>';
    }
    html += '</div>';
  });
  return html;
}

// สรุปยอด PO ของ Dealer แยกตามเดือน — ใช้วันที่ PO ลูกค้า (customerPODate) ถ้ามี ไม่งั้น fallback วันที่สร้าง SO (createdAt)
// ยอด = มูลค่ารวมทั้งใบ (นิยามเดียวกับ totalVal ใน _poTrackerDealerMoneyTotals) ไม่ขึ้นกับว่าส่งแล้วหรือยัง เพราะเป็นยอดตาม "วันที่ตั้ง PO" ไม่ใช่วันส่ง
// แต่ละใบยังคำนวณสถานะส่งของ (ws) + ยอดค้างส่ง ด้วย _poTrackerSoWholeStatus เดียวกับที่ใช้ในมุมมอง "ตาม PO" กันนิยามเพี้ยนไปคนละที่
function _poTrackerDealerMonthlyPOData(dealerSOs) {
  var map = {};
  dealerSOs.forEach(function(s) {
    var d = s.customerPODate || (s.createdAt || '').slice(0, 10);
    if (!d) return;
    var month = d.slice(0, 7);
    if (!map[month]) map[month] = { month: month, amount: 0, remainingAmount: 0, count: 0, list: [] };
    var items = (s.items || []).map(function(it) {
      return { qty: Number(it.qty) || 0, val: (Number(it.qty) || 0) * (Number(it.unitPrice) || 0), bucket: _poTrackerItemBucket(it, s) };
    });
    var val = items.reduce(function(sum, it) { return sum + it.val; }, 0);
    var remainingVal = items.reduce(function(sum, it) { return sum + (it.bucket === 'shipped' ? 0 : it.val); }, 0);
    var ws = _poTrackerSoWholeStatus(s, items.map(function(it) { return { qty: it.qty, bucket: it.bucket }; }));
    if (ws.key === 'closed') remainingVal = 0; // ปิดแล้วถือว่าจบ ไม่นับเป็นยอดค้างส่งอีก แม้มีรายการที่ bucket ไม่ใช่ shipped หลงเหลือ
    map[month].amount += val;
    map[month].remainingAmount += remainingVal;
    map[month].count++;
    map[month].list.push({ so: s, date: d, amount: val, remainingAmount: remainingVal, ws: ws });
  });
  return Object.keys(map).map(function(k) { return map[k]; }).sort(function(a, b) { return b.month.localeCompare(a.month); });
}

// สรุปยอด Invoice ของ Dealer แยกตามเดือน — ใช้วันที่ Invoice ของแต่ละรอบส่งมอบ (invoiceDate) นับเฉพาะรอบที่ตั้งเลข Invoice แล้ว
// ยอดต่อรอบคิดจากราคา ณ ตอนส่งรอบนั้น (snapshot จาก PR #122 ผ่าน _soShipRoundItemsWithPrice) ไม่ใช่ราคาปัจจุบันของ SO กันมูลค่า Invoice เก่าขยับถ้ามีการแก้ราคาทีหลัง
function _poTrackerDealerMonthlyInvoiceData(dealerName) {
  var rounds = (typeof soAllShipmentRounds === 'function' ? soAllShipmentRounds() : [])
    .filter(function(r) { return r.dealerName === dealerName && r.invoiceNumber; });
  var map = {};
  rounds.forEach(function(r) {
    var d = r.invoiceDate || r.date || '';
    if (!d) return;
    var month = d.slice(0, 7);
    var items = (typeof _soShipRoundItemsWithPrice === 'function') ? _soShipRoundItemsWithPrice(r) : [];
    var val = items.reduce(function(sum, it) { return sum + (Number(it.total) || 0); }, 0);
    if (!map[month]) map[month] = { month: month, amount: 0, invoiceSet: {}, list: [] };
    map[month].amount += val;
    map[month].invoiceSet[r.invoiceNumber] = true;
    map[month].list.push({ round: r, date: d, amount: val });
  });
  return Object.keys(map).map(function(k) {
    var m = map[k];
    return { month: m.month, amount: m.amount, count: Object.keys(m.invoiceSet).length, list: m.list };
  }).sort(function(a, b) { return b.month.localeCompare(a.month); });
}

function _poTrackerDealerMonthlyYears(rows) {
  return Array.from(new Set(rows.map(function(r) { return r.month.slice(0, 4); }))).sort().reverse();
}

var POTRACKER_TH_MONTH_SHORT = ['', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
function _poTrackerMonthLabel(month) {
  var parts = month.split('-');
  return (POTRACKER_TH_MONTH_SHORT[parseInt(parts[1], 10)] || parts[1]) + ' ' + parts[0];
}

function poTrackerDealerMonthlySetSubView(v) { poTrackerDealerMonthlySubView = v; render(); }
function poTrackerDealerMonthlySetYear(v) { poTrackerDealerMonthlyYear = v; render(); }
function poTrackerDealerMonthlyToggle(key) { poTrackerDealerMonthlyExpanded[key] = !poTrackerDealerMonthlyExpanded[key]; render(); }

// มุมมอง "รายเดือน" — สองแท็บย่อยสลับกันดู: ยอด PO รายเดือน (ตามวันที่ PO ลูกค้า) / ยอด Invoice รายเดือน (ตามวันที่ Invoice ของแต่ละรอบส่งมอบ)
// แต่ละแถวกดดูรายการ (drill-down) PO/Invoice ของเดือนนั้นได้ รองรับตัวกรองปี และตัวสลับ VAT ร่วมกับทั้งหน้า (poTrackerDealerVatMode)
function _poTrackerDealerMonthlyHtml(dealerName, dealerSOs) {
  var isInvoice = poTrackerDealerMonthlySubView === 'invoice';
  var rows = isInvoice ? _poTrackerDealerMonthlyInvoiceData(dealerName) : _poTrackerDealerMonthlyPOData(dealerSOs);
  var years = _poTrackerDealerMonthlyYears(rows);
  if (poTrackerDealerMonthlyYear && years.indexOf(poTrackerDealerMonthlyYear) === -1) poTrackerDealerMonthlyYear = '';
  var filtered = poTrackerDealerMonthlyYear ? rows.filter(function(r) { return r.month.slice(0, 4) === poTrackerDealerMonthlyYear; }) : rows;

  var html = '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">';
  html += '<div style="display:flex;gap:4px;background:var(--bg2);border:1px solid var(--border);border-radius:8px;padding:2px">';
  html += '<button class="btn bsm" style="border:none;' + (!isInvoice ? 'background:var(--accent);color:#fff' : 'background:none;color:var(--text2)') + '" onclick="poTrackerDealerMonthlySetSubView(\'po\')">📄 ยอด PO รายเดือน</button>';
  html += '<button class="btn bsm" style="border:none;' + (isInvoice ? 'background:var(--accent);color:#fff' : 'background:none;color:var(--text2)') + '" onclick="poTrackerDealerMonthlySetSubView(\'invoice\')">🧾 ยอด Invoice รายเดือน</button>';
  html += '</div>';
  if (years.length > 1) {
    html += '<select class="inp bsm" style="width:auto" onchange="poTrackerDealerMonthlySetYear(this.value)">';
    html += '<option value=""' + (!poTrackerDealerMonthlyYear ? ' selected' : '') + '>ทุกปี</option>';
    years.forEach(function(y) { html += '<option value="' + y + '"' + (poTrackerDealerMonthlyYear === y ? ' selected' : '') + '>ปี ' + y + '</option>'; });
    html += '</select>';
  }
  html += '</div>';

  if (!filtered.length) {
    html += '<div class="card" style="padding:20px;text-align:center;color:var(--text2)">ยังไม่มีข้อมูล' + (isInvoice ? ' Invoice' : ' PO') + '</div>';
    return html;
  }

  var colCount = isInvoice ? 4 : 5;
  html += '<div style="overflow-x:auto;border:1px solid var(--border);border-radius:10px">';
  html += '<table style="width:100%;border-collapse:collapse;font-size:12.5px"><thead><tr style="background:var(--bg2)">';
  html += '<th style="text-align:left;padding:8px 10px;font-size:11px;color:var(--text2)">เดือน</th>';
  html += '<th style="text-align:right;padding:8px 10px;font-size:11px;color:var(--text2)">ยอด</th>';
  if (!isInvoice) html += '<th style="text-align:right;padding:8px 10px;font-size:11px;color:var(--text2);white-space:nowrap">ยอดค้างส่ง</th>';
  html += '<th style="text-align:right;padding:8px 10px;font-size:11px;color:var(--text2);white-space:nowrap">จำนวน ' + (isInvoice ? 'Invoice' : 'PO') + '</th>';
  html += '<th></th>';
  html += '</tr></thead><tbody>';
  filtered.forEach(function(r) {
    var key = (isInvoice ? 'invoice:' : 'po:') + r.month;
    var open = !!poTrackerDealerMonthlyExpanded[key];
    html += '<tr style="border-top:1px solid var(--border)">';
    html += '<td style="padding:8px 10px;font-weight:600;white-space:nowrap">' + _poTrackerMonthLabel(r.month) + '</td>';
    html += '<td class="num" style="padding:8px 10px;text-align:right;font-weight:700">' + _poTrackerDealerMoney(r.amount) + '</td>';
    if (!isInvoice) html += '<td class="num" style="padding:8px 10px;text-align:right;font-weight:700;color:' + (r.remainingAmount > 0 ? '#f59e0b' : 'var(--text3)') + '">' + (r.remainingAmount > 0 ? _poTrackerDealerMoney(r.remainingAmount) : '—') + '</td>';
    html += '<td style="padding:8px 10px;text-align:right;color:var(--text2)">' + r.count + '</td>';
    html += '<td style="padding:8px 10px;text-align:right;white-space:nowrap"><a href="#" onclick="poTrackerDealerMonthlyToggle(\'' + key + '\');return false" style="color:var(--accent)">' + (open ? '▼ ซ่อน' : '▶ ดูรายการ') + '</a></td>';
    html += '</tr>';
    if (open) {
      html += '<tr><td colspan="' + colCount + '" style="padding:0 10px 10px 10px;background:var(--bg2)"><div style="padding-top:6px">';
      if (!isInvoice) html += _poTrackerDealerMonthlyPOStatusChipsHtml(r.list);
      r.list.forEach(function(x) {
        html += '<div style="display:flex;justify-content:space-between;gap:8px;padding:5px 6px;border-bottom:1px solid var(--border);flex-wrap:wrap">';
        if (isInvoice) {
          var rr = x.round;
          html += '<div style="min-width:0"><a href="#" onclick="go(\'soDetail\',{soId:\'' + rr.soId + '\'});return false" style="color:var(--accent);font-weight:600">🧾 ' + sanitize(rr.invoiceNumber) + '</a>' +
            '<span style="font-size:11px;color:var(--text2)"> · ' + sanitize(rr.soNumber || '-') + ' · ' + fD(x.date) + '</span></div>';
          html += '<div style="font-weight:600;white-space:nowrap">' + _poTrackerDealerMoney(x.amount) + '</div>';
        } else {
          var so = x.so, ws = x.ws;
          var pct = ws.totalQty > 0 ? Math.min(100, Math.round(ws.deliveredQty / ws.totalQty * 100)) : 0;
          html += '<div style="min-width:0;flex:1">';
          html += '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">' +
            '<a href="#" onclick="go(\'soDetail\',{soId:\'' + so.id + '\'});return false" style="color:var(--accent);font-weight:600">📋 ' + sanitize(so.soNumber || '-') + '</a>' +
            (so.customerPO ? '<span style="font-size:11px;color:var(--text2)">· PO ' + sanitize(so.customerPO) + '</span>' : '') +
            '<span style="font-size:11px;color:var(--text2)">· ' + fD(x.date) + '</span>' +
            _poTrackerSoWholeStatusBadgeHtml(ws) + '</div>';
          html += '<div style="display:flex;align-items:center;gap:6px;margin-top:4px;max-width:260px">' +
            '<div style="flex:1;height:6px;min-width:60px;border-radius:4px;background:var(--border-light,var(--bg3));overflow:hidden"><div style="height:100%;width:' + pct + '%;background:' + (ws.key === 'closed' ? '#64748b' : (pct >= 100 ? '#22c55e' : (pct > 0 ? '#f59e0b' : '#ef4444'))) + '"></div></div>' +
            '<span style="font-size:10.5px;color:var(--text2);white-space:nowrap">' + ws.deliveredQty + '/' + ws.totalQty + ' ชิ้น</span></div>';
          html += '</div>';
          html += '<div style="text-align:right;white-space:nowrap">' +
            '<div style="font-weight:600">' + _poTrackerDealerMoney(x.amount) + '</div>' +
            (x.remainingAmount > 0 ? '<div style="font-size:10.5px;color:#f59e0b">ค้าง ' + _poTrackerDealerMoney(x.remainingAmount) + '</div>' : '') +
            '</div>';
        }
        html += '</div>';
      });
      html += '</div></td></tr>';
    }
  });
  html += '</tbody></table></div>';
  return html;
}

// ชิปสรุปจำนวน PO แยกตามสถานะส่งของ (ปิดแล้ว/ส่งครบแล้วรอปิด/แบ่งส่งบางส่วน/ค้างส่ง) ของเดือนที่กำลังดู drill-down อยู่
// ใช้ key เดียวกับ _poTrackerSoWholeStatus ('closed' รวมทั้งปิดแล้ว, 'partial' แยกเป็นครบ/ไม่ครบด้วย ws.deliveredQty>=ws.totalQty)
function _poTrackerDealerMonthlyPOStatusChipsHtml(list) {
  var c = { closed: 0, full: 0, partial: 0, pending: 0 };
  list.forEach(function(x) {
    var ws = x.ws;
    if (ws.key === 'closed') c.closed++;
    else if (ws.key === 'pending') c.pending++;
    else if (ws.totalQty > 0 && ws.deliveredQty >= ws.totalQty) c.full++;
    else c.partial++;
  });
  var chips = [];
  if (c.full) chips.push(['rgba(34,197,94,.14)', '#22c55e', '✅ ส่งครบแล้ว ' + c.full]);
  if (c.partial) chips.push(['rgba(245,158,11,.14)', '#f59e0b', '🚚 แบ่งส่ง ' + c.partial]);
  if (c.pending) chips.push(['rgba(239,68,68,.14)', '#ef4444', '⏳ ค้างส่ง ' + c.pending]);
  if (c.closed) chips.push(['rgba(100,116,139,.14)', '#64748b', '🔒 ปิดแล้ว ' + c.closed]);
  if (!chips.length) return '';
  var html = '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">';
  chips.forEach(function(ch) {
    html += '<span style="font-size:10.5px;font-weight:600;padding:2px 9px;border-radius:99px;white-space:nowrap;background:' + ch[0] + ';color:' + ch[1] + '">' + ch[2] + '</span>';
  });
  html += '</div>';
  return html;
}

function rPOTrackerDealer(el) {
  document.getElementById('pgT').textContent = '🏪 สินค้าตาม Dealer';
  if (S.dealerName) {
    // มาจากลิงก์ภายนอก (เช่นหน้า PO Tracker) — ใช้ค่านี้ครั้งเดียวแล้วลบทิ้ง ไม่งั้นจะทับการเลือก Dealer เองทุกครั้งที่ render
    poTrackerDealerPageFlt = S.dealerName;
    delete S.dealerName;
    poTrackerDealerPageMode = 'dealer';
    try { localStorage.setItem(POTRACKER_DEALER_LS_KEY, poTrackerDealerPageFlt); } catch (e) {}
  } else if (!poTrackerDealerPageFlt) {
    try { poTrackerDealerPageFlt = localStorage.getItem(POTRACKER_DEALER_LS_KEY) || ''; } catch (e) {}
  }

  var all = ST.getAll('salesOrders');
  var dealers = Array.from(new Set(all.map(function(s) { return s.dealerName || ''; }).filter(Boolean))).sort();
  if (poTrackerDealerPageFlt && dealers.indexOf(poTrackerDealerPageFlt) === -1) poTrackerDealerPageFlt = ''; // Dealer ที่จำไว้ไม่มีข้อมูลแล้ว

  var html = navHistory.length ? '<div class="bc"><a class="back-btn" onclick="goBack()"><span class="ic">←</span> กลับ</a></div>' : '<button class="btn bo bsm" onclick="go(\'poTracker\')" style="margin-bottom:10px">← กลับ PO Tracker</button>';

  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">';
  html += '<button class="btn bsm ' + (poTrackerDealerPageMode === 'dealer' ? 'bp' : 'bo') + '" onclick="poTrackerDealerPageMode=\'dealer\';render()">👤 ดูตาม Dealer</button>';
  html += '<button class="btn bsm ' + (poTrackerDealerPageMode === 'allProducts' ? 'bp' : 'bo') + '" onclick="poTrackerDealerPageMode=\'allProducts\';render()">📦 สรุปสินค้ารวมทุก Dealer</button>';
  html += '</div>';

  if (poTrackerDealerPageMode === 'allProducts') {
    html += _poTrackerAllDealersPageHtml();
    el.innerHTML = html;
    return;
  }

  html += '<div class="card" style="margin-bottom:12px;padding:16px">';
  html += '<div style="font-weight:600;margin-bottom:8px">เลือก Dealer</div>';
  html += '<select class="inp" style="max-width:280px" onchange="poTrackerDealerSelect(this.value)">';
  html += '<option value="">-- เลือก Dealer --</option>';
  dealers.forEach(function(d) { html += '<option value="' + sanitize(d) + '"' + (poTrackerDealerPageFlt === d ? ' selected' : '') + '>' + sanitize(d) + '</option>'; });
  html += '</select>';
  html += '</div>';

  if (!poTrackerDealerPageFlt) {
    html += '<div class="card" style="padding:20px;text-align:center;color:var(--text2)">เลือก Dealer ด้านบนเพื่อดูสินค้าค้าง/ส่งแล้วทั้งหมด</div>';
    el.innerHTML = html;
    return;
  }

  var built = _poTrackerDealerBuildProducts(poTrackerDealerPageFlt);
  var allProducts = built.products;

  var moneyTotals = _poTrackerDealerMoneyTotals(built.dealerSOs);
  html += _poTrackerDealerMetricCardsHtml(poTrackerDealerPageFlt, moneyTotals);

  if (!allProducts.length) {
    html += '<div class="card" style="padding:20px;text-align:center;color:var(--text2)">Dealer นี้ยังไม่มีรายการสินค้า</div>';
    el.innerHTML = html;
    return;
  }

  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;align-items:center">';
  html += '<button class="btn bsm ' + (poTrackerDealerViewMode === 'table' ? 'bp' : 'bo') + '" onclick="poTrackerDealerViewMode=\'table\';render()">📋 ตาราง</button>';
  html += '<button class="btn bsm ' + (poTrackerDealerViewMode === 'card' ? 'bp' : 'bo') + '" onclick="poTrackerDealerViewMode=\'card\';render()">🗂️ การ์ด</button>';
  html += '<button class="btn bsm ' + (poTrackerDealerViewMode === 'po' ? 'bp' : 'bo') + '" onclick="poTrackerDealerViewMode=\'po\';render()" title="ดูทีละ PO/SO ว่าใบไหนค้างส่ง/แบ่งส่งบางส่วนยังไม่ปิด/ปิดแล้ว">🧾 ตาม PO</button>';
  html += '<button class="btn bsm ' + (poTrackerDealerViewMode === 'monthly' ? 'bp' : 'bo') + '" onclick="poTrackerDealerViewMode=\'monthly\';render()" title="ดูยอด PO และยอด Invoice แยกตามเดือน">📅 รายเดือน</button>';
  html += '<button class="btn bsm bo" onclick="poTrackerDealerCopySummary()" title="คัดลอกเป็นตาราง (Tab-separated) วางลง Excel ได้เลย">📋 คัดลอกสรุปของค้าง</button>';
  html += '<button class="btn bsm bo" onclick="poTrackerDealerExportXlsx()">📤 Export Excel (Dealer นี้)</button>';
  html += '<button class="btn bsm bo" onclick="poTrackerDealerExportEditTemplateXlsx()" title="Export แบบฟอร์มแก้ไขเฉพาะ Dealer นี้ ที่เอากลับมา Import ได้">📝 Export แบบฟอร์มแก้ไข (Dealer นี้)</button>';
  html += '<input class="inp" style="flex:1;min-width:160px;max-width:260px" placeholder="🔎 ค้นหาสินค้า/SKU/SO/PO" value="' + sanitize(poTrackerDealerSearch) + '" oninput="poTrackerDealerSearch=this.value;render()">';
  html += '</div>';

  if (poTrackerDealerViewMode === 'po') {
    html += _poTrackerDealerPOViewHtml(built.dealerSOs, poTrackerDealerSearch, poTrackerDealerPOStatusFlt);
    el.innerHTML = html;
    return;
  }

  if (poTrackerDealerViewMode === 'monthly') {
    html += _poTrackerDealerMonthlyHtml(poTrackerDealerPageFlt, built.dealerSOs);
    el.innerHTML = html;
    return;
  }

  html += '<div style="margin-bottom:10px">' + _poTrackerDealerStatusFltHtml() + '</div>';

  var q = poTrackerDealerSearch.trim().toLowerCase();
  var products = !q ? allProducts : allProducts.filter(function(p) {
    return (p.model || '').toLowerCase().indexOf(q) !== -1 || (p.sku || '').toLowerCase().indexOf(q) !== -1;
  });
  products = _poTrackerDealerApplyStatusFilter(products, poTrackerDealerStatusFlt);

  if (!products.length) {
    html += '<div class="card" style="padding:20px;text-align:center;color:var(--text2)">ไม่พบสินค้าที่ค้นหา/ตรงกับสถานะที่กรอง</div>';
    el.innerHTML = html;
    return;
  }

  html += (poTrackerDealerViewMode === 'table') ? _poTrackerDealerTableHtml(products) : _poTrackerDealerCardHtml(products);

  el.innerHTML = html;
}

// วันนับจากวันที่ที่ให้มา ถึงวันนี้ — ใช้เช็คว่ารอ PR/PO นานผิดปกติหรือยัง (>= 7 วัน ไฮไลต์เตือน)
function _poTrackerDaysSince(dateStr) {
  if (!dateStr) return null;
  var d = String(dateStr).split('T')[0];
  return Math.max(0, Math.round((new Date(_td()) - new Date(d)) / 864e5));
}

// แก้ field เดียวของรายการสินค้า 1 ชิ้นใน SO แล้วบันทึกทันที — ใช้กับการแก้สถานะ/วันที่ PR/PO ตรงในตาราง Dealer
function poTrackerDealerUpdateItemField(soId, idx, field, value) {
  var so = ST.getOne('salesOrders', soId);
  if (!so || !so.items || !so.items[idx]) return;
  var items = so.items.slice();
  items[idx] = Object.assign({}, items[idx]);
  items[idx][field] = value;
  ST.update('salesOrders', soId, { items: items });
  toast('💾 บันทึกแล้ว');
  render();
}

function poTrackerDealerPrpoStatusChanged(selectEl, soId, idx) {
  if (selectEl.value === '__new__') {
    var nm = (prompt('ชื่อสถานะ PR/PO ใหม่') || '').trim();
    if (!nm || typeof admAddPrpoStQuick !== 'function') { selectEl.value = ''; return; }
    var id = admAddPrpoStQuick(nm);
    poTrackerDealerUpdateItemField(soId, idx, 'prpoStatusId', id);
    return;
  }
  poTrackerDealerUpdateItemField(soId, idx, 'prpoStatusId', selectEl.value);
}

// คัดลอกสรุปสินค้าค้างส่ง (หรือตามสถานะที่กรองอยู่) ของ Dealer ที่เลือกอยู่ เป็นตาราง TSV (คั่นด้วย Tab + แถวหัว)
// วางลง Excel/Google Sheets ได้เลยเป็นตารางจริง ยังเป็นข้อความธรรมดาใช้วางในแอปอื่นได้ตามปกติ
// เคารพตัวกรองค้นหา/สถานะที่ตั้งไว้บนจอ — ถ้าไม่ได้กรองสถานะไว้ (ทั้งหมด) จะเลือกเฉพาะรายการค้างส่งให้ตามชื่อปุ่ม
function poTrackerDealerCopySummary() {
  if (!poTrackerDealerPageFlt || typeof copyText !== 'function') return;
  var clean = function(v) { return String(v == null ? '' : v).replace(/[\t\n\r]+/g, ' ').trim(); };
  var allProducts = _poTrackerDealerBuildProducts(poTrackerDealerPageFlt).products;
  var q = poTrackerDealerSearch.trim().toLowerCase();
  var products = !q ? allProducts : allProducts.filter(function(p) {
    return (p.model || '').toLowerCase().indexOf(q) !== -1 || (p.sku || '').toLowerCase().indexOf(q) !== -1;
  });
  var statusFlt = poTrackerDealerStatusFlt || 'pending'; // ไม่ได้กรองไว้ -> ค่าเริ่มต้นคือ "ของค้าง" ตามชื่อปุ่ม
  products = _poTrackerDealerApplyStatusFilter(products, statusFlt);

  var rows = [['Dealer', 'สินค้า', 'SKU', 'SO', 'PO', 'วันที่ PO', 'สั่ง', 'ส่งแล้ว', 'คงเหลือ', 'สถานะ'].join('\t')];
  products.forEach(function(p) {
    p.pos.forEach(function(x) {
      var b = _poTrackerBucketInfo(x.bucket);
      var shipped = x.bucket === 'shipped' ? x.qty : 0;
      rows.push([
        clean(poTrackerDealerPageFlt), clean(x.model), clean(x.sku || '-'),
        clean(x.so.soNumber || '-'), clean(x.so.customerPO || '-'),
        x.so.createdAt ? fD(x.so.createdAt) : '-',
        x.qty, shipped, x.qty - shipped, b.icon + ' ' + b.label
      ].join('\t'));
    });
  });
  if (rows.length <= 1) { toast('ไม่มีรายการ'); return; }
  copyText(rows.join('\n'), '📋 คัดลอกสรุปของ ' + poTrackerDealerPageFlt + ' แล้ว (วางลง Excel ได้เลย)');
}

// export Excel เฉพาะ SO ของ Dealer ที่เลือกอยู่ — ใช้ตัวสร้างไฟล์เดียวกับปุ่ม export รวมในหน้า PO Tracker
function poTrackerDealerExportXlsx() {
  if (!poTrackerDealerPageFlt) return;
  var dealerSOs = ST.getAll('salesOrders').filter(function(s) { return s.dealerName === poTrackerDealerPageFlt; })
    .sort(function(a, b) { return (b.createdAt || '').localeCompare(a.createdAt || ''); });
  if (!dealerSOs.length) { toast('ไม่มี SO ให้ export'); return; }
  var slug = poTrackerDealerPageFlt.replace(/[^a-zA-Z0-9ก-๙]+/g, '-').slice(0, 40);
  ensureXLSX().then(function() {
    _poTrackerExportXlsxImpl(dealerSOs, '-' + slug);
  }).catch(function(e) {
    if (typeof toast === 'function') toast('⚠️ โหลดไลบรารีไม่สำเร็จ: ' + (e && e.message || e), true);
  });
}

// export แบบฟอร์มแก้ไข (import กลับได้) เฉพาะ SO ของ Dealer ที่เลือกอยู่
function poTrackerDealerExportEditTemplateXlsx() {
  if (!poTrackerDealerPageFlt) return;
  var dealerSOs = ST.getAll('salesOrders').filter(function(s) { return s.dealerName === poTrackerDealerPageFlt; })
    .sort(function(a, b) { return (b.createdAt || '').localeCompare(a.createdAt || ''); });
  if (!dealerSOs.length) { toast('ไม่มี SO ให้ export'); return; }
  var slug = poTrackerDealerPageFlt.replace(/[^a-zA-Z0-9ก-๙]+/g, '-').slice(0, 40);
  poTrackerExportEditTemplateXlsx(dealerSOs, '-' + slug);
}

// มุมมองตาราง — ตารางสรุปต่อสินค้า (รวม/ส่งแล้ว/รอ PR/PO/จองรอส่ง/อื่นๆ) + ตารางรายละเอียดต่อ PO/SO แยกบรรทัด พร้อมวันที่
// แก้สถานะ/วันที่คาดว่าจะได้ของของรายการที่รอ PR/PO ได้ตรงนี้เลย และไฮไลต์แถวที่รอนานเกิน 7 วัน
function _poTrackerDealerTableHtml(products) {
  var html = '';

  // ---- ตารางสรุปต่อสินค้า
  html += '<div class="card" style="margin-bottom:12px;padding:0;overflow-x:auto">';
  html += '<table style="width:100%;border-collapse:collapse;font-size:12px;white-space:nowrap">';
  html += '<thead><tr style="border-bottom:1px solid var(--border);text-align:left">';
  ['สินค้า', 'รวม', 'ส่งแล้ว', 'คงเหลือยังไม่ส่ง', '🛒 รอ PR/PO', '⏳ รอของเข้า', '📌 จองรอส่ง', 'อื่นๆ'].forEach(function(h, i) {
    html += '<th style="padding:8px 10px;color:var(--text2);font-weight:600' + (i > 0 ? ';text-align:right' : '') + '">' + h + '</th>';
  });
  html += '</tr></thead><tbody>';
  products.forEach(function(p) {
    var other = (p.byBucket.not_sent || 0) + (p.byBucket.ready || 0);
    var remain = p.totalQty - p.deliveredQty;
    html += '<tr style="border-bottom:1px solid var(--border)">';
    html += '<td style="padding:7px 10px;white-space:normal">' + sanitize(p.model) + (p.sku ? ' <span style="font-size:10px;color:var(--text2)">(' + sanitize(p.sku) + ')</span>' : '') + '</td>';
    html += '<td style="padding:7px 10px;text-align:right">' + p.totalQty + '</td>';
    html += '<td style="padding:7px 10px;text-align:right;color:#22c55e">' + (p.deliveredQty || '-') + '</td>';
    html += '<td style="padding:7px 10px;text-align:right;font-weight:600;color:' + (remain > 0 ? '#f59e0b' : 'var(--text2)') + '">' + (remain || '-') + '</td>';
    html += '<td style="padding:7px 10px;text-align:right;color:#ef4444">' + (p.byBucket.pending_prpo || '-') + '</td>';
    html += '<td style="padding:7px 10px;text-align:right;color:#d97706">' + (p.byBucket.pending_restock || '-') + '</td>';
    html += '<td style="padding:7px 10px;text-align:right;color:#f59e0b">' + (p.byBucket.reserved || '-') + '</td>';
    html += '<td style="padding:7px 10px;text-align:right;color:var(--text2)">' + (other || '-') + '</td>';
    html += '</tr>';
  });
  html += '</tbody></table></div>';

  // ---- ตารางรายละเอียดต่อ PO/SO — แถวละ 1 รายการสินค้าของ 1 PO/SO พร้อมวันที่และสถานะ
  // (products ที่ส่งเข้ามาถูกกรองตามสถานะส่ง/ค้นหาจากด้านบนแล้ว — ตรงนี้เลือกแค่การจัดเรียงเท่านั้น)
  html += '<div class="card" style="padding:14px">';
  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;align-items:center">';
  html += '<select class="inp" style="max-width:170px;margin-left:auto" onchange="poTrackerDealerSort=this.value;render()">';
  [['product', 'จัดกลุ่มตามสินค้า'], ['date_desc', 'วันที่ใหม่สุด'], ['date_asc', 'วันที่เก่าสุด']].forEach(function(o) {
    html += '<option value="' + o[0] + '"' + (poTrackerDealerSort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
  });
  html += '</select>';
  html += '</div>';

  var headerCols = ['สินค้า', 'PO', 'SO', 'วันที่', 'จำนวน', 'สถานะ'];
  var rowFn = function(l) {
    var b = POTRACKER_ITEM_BUCKETS.filter(function(bb) { return bb.key === l.bucket; })[0] || POTRACKER_ITEM_BUCKETS[0];
    var overdueDays = null;
    if (l.bucket === 'pending_prpo') overdueDays = _poTrackerDaysSince(l.item.prpoSubmittedDate || l.so.createdAt);
    var overdue = overdueDays !== null && overdueDays >= 7;
    var row = '<tr style="border-bottom:1px solid var(--border)' + (overdue ? ';background:rgba(239,68,68,.08)' : '') + '">';
    row += '<td style="padding:7px 10px;white-space:normal">' + sanitize(l.model) + '</td>';
    row += '<td style="padding:7px 10px">' + sanitize(l.so.customerPO || '-') + '</td>';
    row += '<td style="padding:7px 10px"><a href="#" onclick="go(\'soDetail\',{soId:\'' + l.so.id + '\'});return false" style="color:var(--accent)">' + sanitize(l.so.soNumber || '-') + '</a></td>';
    row += '<td style="padding:7px 10px">' + (l.so.createdAt ? fD(l.so.createdAt) : '-') + '</td>';
    row += '<td style="padding:7px 10px">x' + l.qty + '</td>';
    if (l.bucket === 'pending_prpo') {
      row += '<td style="padding:7px 10px;white-space:normal"><div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">';
      row += '<select class="inp bsm" style="font-size:11px;padding:2px 4px" onchange="poTrackerDealerPrpoStatusChanged(this,\'' + l.so.id + '\',' + l.idx + ')">' + _soPrpoStatusOptionsHtml(l.item.prpoStatusId || '') + '</select>';
      row += '<input type="date" class="inp bsm" style="font-size:11px;padding:2px 4px;width:120px" title="วันที่คาดว่าจะได้ของ" value="' + sanitize(l.item.prpoExpectedDate || '') + '" onchange="poTrackerDealerUpdateItemField(\'' + l.so.id + '\',' + l.idx + ',\'prpoExpectedDate\',this.value)">';
      if (overdue) row += '<span style="color:#ef4444;font-weight:600">⚠️ ค้าง ' + overdueDays + ' วัน</span>';
      row += '</div></td>';
    } else {
      row += '<td style="padding:7px 10px;white-space:normal"><span style="color:' + b.color + '">' + b.icon + ' ' + b.label + '</span>' +
        ' <a href="#" onclick="go(\'soDetail\',{soId:\'' + l.so.id + '\'});return false" style="font-size:11px;color:var(--accent);margin-left:6px;white-space:nowrap">✏️ แก้ไขใน SO</a></td>';
    }
    row += '</tr>';
    return row;
  };

  if (poTrackerDealerSort === 'product') {
    // จัดกลุ่มตามสินค้า — sub-header ต่อ product แล้วค่อยแถวรายละเอียดเรียงวันที่ใหม่สุดก่อนในกลุ่มนั้น
    var anyLine = false;
    html += '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px;white-space:nowrap">';
    products.forEach(function(p) {
      var lines = p.pos.slice();
      if (!lines.length) return;
      anyLine = true;
      lines.sort(function(a, b) { return (b.so.createdAt || '').localeCompare(a.so.createdAt || ''); });
      html += '<thead><tr style="background:var(--bg2)"><th colspan="6" style="padding:6px 10px;text-align:left;font-weight:600">' + sanitize(p.model) + (p.sku ? ' <span style="font-size:10px;color:var(--text2);font-weight:400">(' + sanitize(p.sku) + ')</span>' : '') + '</th></tr>';
      html += '<tr style="border-bottom:1px solid var(--border);text-align:left">';
      headerCols.forEach(function(h) { html += '<th style="padding:6px 10px;color:var(--text2);font-weight:600;font-size:11px">' + h + '</th>'; });
      html += '</tr></thead><tbody>';
      lines.forEach(function(l) { html += rowFn(l); });
      html += '</tbody>';
    });
    if (!anyLine) html += '<tbody><tr><td style="padding:10px;text-align:center;color:var(--text2)">ไม่มีรายการ</td></tr></tbody>';
    html += '</table></div></div>';
    return html;
  }

  // เรียงตามวันที่ — แสดงเป็นตารางแบนราบ ไม่แบ่งกลุ่ม
  var flatLines = [];
  products.forEach(function(p) { p.pos.forEach(function(x) { flatLines.push(x); }); });
  flatLines.sort(function(a, b) {
    if (poTrackerDealerSort === 'date_asc') return (a.so.createdAt || '').localeCompare(b.so.createdAt || '');
    return (b.so.createdAt || '').localeCompare(a.so.createdAt || '');
  });

  if (!flatLines.length) {
    html += '<div style="padding:10px;text-align:center;color:var(--text2);font-size:12px">ไม่มีรายการ</div></div>';
    return html;
  }

  html += '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px;white-space:nowrap">';
  html += '<thead><tr style="border-bottom:1px solid var(--border);text-align:left">';
  headerCols.forEach(function(h) { html += '<th style="padding:8px 10px;color:var(--text2);font-weight:600">' + h + '</th>'; });
  html += '</tr></thead><tbody>';
  flatLines.forEach(function(l) { html += rowFn(l); });
  html += '</tbody></table></div></div>';
  return html;
}

// มุมมองการ์ด (ของเดิม) — การ์ดต่อสินค้า พร้อมรายการ PO/SO ย่อยด้านใน
function _poTrackerDealerCardHtml(products) {
  var html = '';
  products.forEach(function(p) {
    var outstanding = p.totalQty - p.deliveredQty;
    html += '<div class="card" style="margin-bottom:10px;padding:14px">';
    html += '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;margin-bottom:8px">';
    html += '<div><div style="font-weight:600;font-size:14px">' + sanitize(p.model) + (p.sku ? ' <span style="font-size:11px;color:var(--text2)">(' + sanitize(p.sku) + ')</span>' : '') + '</div></div>';
    html += '<div style="display:flex;gap:6px;flex-wrap:wrap">';
    html += '<span style="padding:2px 8px;border-radius:8px;background:var(--bg2);color:var(--text2);font-size:11px">รวม ' + p.totalQty + ' ชิ้น</span>';
    html += '<span style="padding:2px 8px;border-radius:8px;background:rgba(34,197,94,.12);color:#22c55e;font-size:11px">✅ ส่งแล้ว ' + p.deliveredQty + '</span>';
    if (outstanding > 0) html += '<span style="padding:2px 8px;border-radius:8px;background:rgba(245,158,11,.12);color:#f59e0b;font-size:11px">⏳ ค้าง ' + outstanding + '</span>';
    html += '</div></div>';

    html += '<div style="border-top:1px solid var(--border);padding-top:8px">';
    p.pos.forEach(function(x) {
      var b = POTRACKER_ITEM_BUCKETS.filter(function(bb) { return bb.key === x.bucket; })[0] || POTRACKER_ITEM_BUCKETS[0];
      html += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 8px;border-radius:6px;background:var(--bg2);margin-bottom:3px;font-size:12px">';
      html += '<div><a href="#" onclick="go(\'soDetail\',{soId:\'' + x.so.id + '\'});return false" style="color:var(--accent)">📋 ' + sanitize(x.so.soNumber || x.so.customerPO || '-') + '</a>' +
        (x.so.customerPO && x.so.soNumber ? ' <span style="color:var(--text2)">· PO ' + sanitize(x.so.customerPO) + '</span>' : '') +
        (x.so.createdAt ? ' <span style="color:var(--text2)">· ' + fD(x.so.createdAt) + '</span>' : '') + '</div>';
      html += '<div style="display:flex;gap:8px;align-items:center">';
      html += '<span>x' + x.qty + '</span>';
      html += '<span style="color:' + b.color + '">' + b.icon + ' ' + b.label + '</span>';
      html += '</div></div>';
    });
    html += '</div></div>';
  });
  return html;
}
