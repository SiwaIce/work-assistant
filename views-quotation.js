// ================================================================
// QUOTATION MODULE V2 - PROFESSIONAL QUOTATION MANAGEMENT
// ================================================================

// ทางลัดสลับไปมาระหว่าง 3 หน้าที่ใช้ข้อมูล v7_quotations_v2 ชุดเดียวกัน (list/ประเมินราคาไว/margin) — เดิม
// เป็น 3 เมนูแยกใน sidebar ยุบมารวมเป็นปุ่มสลับแทนเพื่อลดจำนวนเมนู (2026-08-31) หน้าเดิมทั้ง 3 ไม่ได้แก้/ย้าย
// อะไร ยังทำงานเหมือนเดิมทุกอย่าง แค่ไม่มีลิงก์แยกใน sidebar อีก 2 อัน (เหลือ quotationV2)
function _qtTabsHtml(active) {
  var tabs = [
    { id: 'quotationV2', label: '💰 Quotation V2' },
    { id: 'quoteEstimator', label: '💡 ประเมินราคาคร่าวๆ' },
    { id: 'marginAnalysis', label: '📊 Margin Analysis' }
  ];
  return '<div style="margin-bottom:10px">' + tabs.map(function(t) {
    return '<button class="btn bsm ' + (t.id === active ? 'bp' : 'bo') + '" ' + (t.id === active ? '' : 'onclick="go(\'' + t.id + '\')"') + ' style="margin-right:4px">' + t.label + '</button>';
  }).join('') + '</div>';
}

// ================================================================
// GLOBAL VARIABLES
// ================================================================
var quotations = [];
var currentQuoteId = null;
var quotationItems = [];
var selectedLevelForPrice = 'B';
var showQuotationCost = false;
var quoteViewMode = localStorage.getItem('quoteViewMode') || 'card';
var quoteSort = 'date_desc';
var quoteSelectMode = false;
var quoteSelected = {};
var _quoteVisibleIds = [];
var quoteStatusList = ['draft', 'sent', 'approved', 'rejected', 'expired'];
var quoteStatusLabels = {
  draft: '📝 Draft',
  sent: '📧 ส่งแล้ว',
  approved: '✅ อนุมัติ',
  rejected: '❌ ปฏิเสธ',
  expired: '⏰ หมดอายุ'
};
var quoteExtraDiscounts = []; // ส่วนลดอื่นๆ ที่กำหนดเอง (ชื่อ+ประเภท %/บาท) ต่อใบเสนอราคา — ดู computeQuoteTotals
var quoteStatusColors = {
  draft: '#64748b',
  sent: '#3b82f6',
  approved: '#22c55e',
  rejected: '#ef4444',
  expired: '#f59e0b'
};

// ================================================================
// LOAD & SAVE QUOTATIONS
// ================================================================

function loadQuotations() {
  try {
    var saved = localStorage.getItem('v7_quotations_v2');
    if (saved) {
      quotations = JSON.parse(saved);
    } else {
      quotations = [];
    }
  } catch(e) {
    quotations = [];
  }
  return quotations;
}

// ⚠️ เคยชื่อ saveQuotations() ซ้ำกับ saveQuotations(list) ใน features.js (ระบบ Quotation Tracker เก่า
// คนละชุดข้อมูล คนละ key — v7_quotes vs v7_quotations_v2) โหลดทีหลังเลยบัง ทำให้ปุ่ม "ทำเครื่องหมายว่าส่งแล้ว"
// เขียนลง key ผิดและไม่ sync Firebase เลย เปลี่ยนชื่อกันชนกัน (พบ 2026-07-19 ตอนไล่ตรวจฟังก์ชันชื่อซ้ำ)
function _saveQuotationsV2() {
  // ✅ บันทึกไป localStorage
  localStorage.setItem('v7_quotations_v2', JSON.stringify(quotations));
  
  // ✅ Sync to Firebase
  if (typeof db !== 'undefined' && typeof CURRENT_USER !== 'undefined' && CURRENT_USER) {
    // ใช้ batch ดีกว่า
    var batch = db.batch();
    var userRef = db.collection('users').doc(CURRENT_USER.uid).collection('quotations_v2');
    
    quotations.forEach(function(q) {
      var ref = userRef.doc(q.id);
      batch.set(ref, q);
    });
    
    batch.commit().catch(function(e) {
      console.warn('Firebase sync error:', e);
    });
  }
}

function getNextQuoteNumber() {
  var today = new Date();
  var yyyy = today.getFullYear();
  var mm = String(today.getMonth() + 1).padStart(2, '0');
  var dd = String(today.getDate()).padStart(2, '0');
  var prefix = 'QT-' + yyyy + mm + dd + '-';
  
  var maxSeq = 0;
  for (var i = 0; i < quotations.length; i++) {
    if (quotations[i].quoteNo && quotations[i].quoteNo.startsWith(prefix)) {
      var seq = parseInt(quotations[i].quoteNo.split('-').pop()) || 0;
      if (seq > maxSeq) maxSeq = seq;
    }
  }
  var nextSeq = String(maxSeq + 1).padStart(3, '0');
  return prefix + nextSeq;
}

// ================================================================
// HELPER FUNCTIONS
// ================================================================

// ================================================================
// HELPER FUNCTIONS (FIXED)
// ================================================================

function getModelPriceByLevelForQuote(modelName, level) {
  if (!modelName) return 0;
  
  // 1. ลองจาก Products module
  if (typeof Products !== 'undefined' && Products.getByName) {
    var p = Products.getByName(modelName);
    if (p) {
      if (level === 'RRP') return p.rrpExVat || p.price || 0;
      var levelMap = { 'S': 'S', 'A': 'A', 'B': 'B', 'Other': 'Other' };
      var target = levelMap[level] || 'B';
      // ถ้าราคาตาม level เป็น 0/ว่าง (สินค้า accessory มักไม่มีราคา level) → fallback RRP Ex VAT ไม่คืน 0
      return (p.typePrices && p.typePrices[target] > 0) ? p.typePrices[target] : (p.rrpExVat || p.price || 0);
    }
  }
  
  // 2. ลองจาก localStorage v7_products โดยตรง
  try {
    var saved = localStorage.getItem('v7_products');
    if (saved) {
      var parsed = JSON.parse(saved);
      var products = [];
      if (Array.isArray(parsed)) products = parsed;
      else if (parsed && Array.isArray(parsed.models)) products = parsed.models;
      else if (parsed && typeof parsed === 'object') {
        var vals = Object.values(parsed);
        if (vals.length && vals[0] && vals[0].id) products = vals;
      }
      for (var i = 0; i < products.length; i++) {
        if (products[i].name === modelName) {
          if (level === 'RRP') return products[i].rrpExVat || products[i].price || 0;
          var levelMap2 = { 'S': 'S', 'A': 'A', 'B': 'B', 'Other': 'Other' };
          var target2 = levelMap2[level] || 'B';
          return (products[i].typePrices && products[i].typePrices[target2] > 0) ? products[i].typePrices[target2] : (products[i].rrpExVat || products[i].price || 0);
        }
      }
    }
  } catch(e) {}

  // ไม่พบใน catalog จริง — ไม่ fallback ไป config.models (list default) อีกต่อไป
  return 0;
}

function getAllModelsWithPriceForQuote() {
  var products = [];
  
  // 1. ลองจาก Products module
  if (typeof Products !== 'undefined' && Products.getAll) {
    var prods = Products.getAll();
    if (prods && prods.length && prods[0] && prods[0].name) {
      return prods.filter(function(p) { return p && p.name; });
    }
  }
  
  // 2. ลองจาก localStorage v7_products โดยตรง
  try {
    var saved = localStorage.getItem('v7_products');
    if (saved) {
      var parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length && parsed[0].name) {
        return parsed.filter(function(p) { return p && p.name; });
      }
      if (parsed && Array.isArray(parsed.models) && parsed.models.length && parsed.models[0].name) {
        return parsed.models.filter(function(p) { return p && p.name; });
      }
      if (parsed && typeof parsed === 'object') {
        var vals = Object.values(parsed);
        if (vals.length && vals[0] && vals[0].name) {
          return vals.filter(function(p) { return p && p.name; });
        }
      }
    }
  } catch(e) { console.warn('Error reading v7_products:', e); }

  // ยังไม่มีสินค้าใน catalog เลย — ไม่ fallback ไป config.models หรือ hardcoded list อีกต่อไป กรอกเองได้อิสระ
  return [];
}
function formatNumber(n) {
  if (n === null || n === undefined) return '0';
  return Number(n).toLocaleString('th-TH');
}

// ปัดทศนิยม 2 ตำแหน่งแบบปัดครึ่งขึ้น (round half up) กันปัญหา float เช่น 1.005 ปัดลงเพราะ floating point
// เก็บจริงเป็น 1.00499999... — ใช้ทุกจุดที่คำนวณส่วนลดเงินสดต่อรายการ ให้ราคา/หน่วย ยอดต่อแถว และยอดสรุปตรงกัน
function round2(n) {
  n = Number(n) || 0;
  var sign = n < 0 ? -1 : 1;
  return sign * Math.round((Math.abs(n) + 1e-9) * 100) / 100;
}

// คำนวณยอดทั้งใบจากรายการสินค้า + ส่วนลดเงินสดต่อรายการ + ส่วนลดอื่นๆ (กำหนดเอง % หรือบาท เรียงตามลำดับ) +
// ส่วนลดท้ายบิล % เดิม แล้วค่อยคิด VAT — ใช้ฟังก์ชันเดียวนี้ร่วมกันทั้งการ์ดสรุป/แถวสรุปท้ายตาราง/ตอนบันทึก
// เพื่อไม่ให้สูตรเพี้ยนไม่ตรงกันระหว่างจุด (เดิมแต่ละจุดคำนวณซ้ำเองคนละที่)
function computeQuoteTotals(items, extraDiscounts, overallDiscountPct) {
  items = items || [];
  extraDiscounts = extraDiscounts || [];
  var grossTotal = 0, totalCost = 0, cashDiscountTotal = 0;
  for (var i = 0; i < items.length; i++) {
    var amt = Number(items[i].amount) || 0;
    grossTotal += amt;
    totalCost += (Number(items[i].cost) || 0) * (Number(items[i].quantity) || 1);
    // ปัดส่วนลดเงินสดต่อรายการเป็น 2 ตำแหน่งต่อแถวก่อนรวม ให้ตรงกับยอดที่โชว์ในตาราง (ดู renderQuotationItemsTable)
    cashDiscountTotal += round2(amt * (Number(items[i].cashDiscountPercent) || 0) / 100);
  }
  var running = grossTotal - cashDiscountTotal;
  var extraDiscountTotal = 0;
  var extraBreakdown = [];
  for (var j = 0; j < extraDiscounts.length; j++) {
    var d = extraDiscounts[j];
    var dAmt = d.type === 'amount' ? (Number(d.value) || 0) : running * (Number(d.value) || 0) / 100;
    if (dAmt < 0) dAmt = 0;
    if (dAmt > running) dAmt = running; // กันยอดติดลบถ้าส่วนลดรวมกันเกินยอดคงเหลือ
    running -= dAmt;
    extraDiscountTotal += dAmt;
    extraBreakdown.push({ id: d.id, name: d.name, type: d.type, value: d.value, amount: dAmt });
  }
  var discountAmount = running * (Number(overallDiscountPct) || 0) / 100;
  var netAmount = running - discountAmount;
  var vatAmount = Math.round(netAmount * 7 / 100 * 100) / 100;
  var totalAmount = netAmount + vatAmount;
  return {
    grossTotal: grossTotal, totalCost: totalCost, cashDiscountTotal: cashDiscountTotal,
    extraDiscountTotal: extraDiscountTotal, extraBreakdown: extraBreakdown, afterExtraTotal: running,
    discountAmount: discountAmount, netAmount: netAmount, vatAmount: vatAmount, totalAmount: totalAmount
  };
}

function recalculateQuotationTotal() {
  var discountPercentElem = document.getElementById('quoteDiscountPercent');
  var discountPct = discountPercentElem ? (parseFloat(discountPercentElem.value) || 0) : 0;
  var t = computeQuoteTotals(quotationItems, quoteExtraDiscounts, discountPct);

  var grossEl = document.getElementById('quoteGrossTotal');
  if (grossEl) grossEl.textContent = formatNumber(t.grossTotal) + ' ฿';
  var cashDiscEl = document.getElementById('quoteCashDiscountAmount');
  if (cashDiscEl) cashDiscEl.textContent = formatNumber(t.cashDiscountTotal) + ' ฿';
  var extraDiscEl = document.getElementById('quoteExtraDiscountAmount');
  if (extraDiscEl) extraDiscEl.textContent = formatNumber(t.extraDiscountTotal) + ' ฿';
  var discountAmtEl = document.getElementById('quoteDiscountAmount');
  if (discountAmtEl) discountAmtEl.textContent = formatNumber(t.discountAmount) + ' ฿';
  var netEl = document.getElementById('quoteNetAmount');
  if (netEl) netEl.textContent = formatNumber(t.netAmount) + ' ฿';
  var vatEl = document.getElementById('quoteVatAmount');
  if (vatEl) vatEl.textContent = formatNumber(t.vatAmount) + ' ฿';
  var totalEl = document.getElementById('quoteTotalAmount');
  if (totalEl) totalEl.textContent = formatNumber(t.totalAmount) + ' ฿';

  var costSummaryEl = document.getElementById('quoteCostSummary');
  if (costSummaryEl) {
    costSummaryEl.style.display = showQuotationCost ? '' : 'none';
    if (showQuotationCost) {
      var grossProfit = t.netAmount - t.totalCost;
      var marginPct = t.netAmount > 0 ? (grossProfit / t.netAmount * 100) : 0;
      var costEl = document.getElementById('quoteTotalCost');
      var profitEl = document.getElementById('quoteGrossProfit');
      var mPctEl = document.getElementById('quoteMarginPct');
      if (costEl) costEl.textContent = formatNumber(Math.round(t.totalCost)) + ' ฿';
      if (profitEl) { profitEl.textContent = formatNumber(Math.round(grossProfit)) + ' ฿'; profitEl.style.color = grossProfit >= 0 ? '#22c55e' : '#ef4444'; }
      if (mPctEl) { mPctEl.textContent = marginPct.toFixed(2) + '%'; mPctEl.style.color = marginPct >= 10 ? '#22c55e' : (marginPct >= 5 ? '#f59e0b' : '#ef4444'); }
    }
  }

  return t;
}

// ================================================================
// RENDER QUOTATION ITEMS TABLE
// ================================================================

// ป้าย/ปุ่ม Level ต่อรายการ (RRP/S/A/B/Other) — ปุ่มที่ตรงกับ item.priceLevel จะ highlight, สีแดงถ้าไม่ตรงกับ
// Level ของใบเสนอราคาทั้งใบ (selectedLevelForPrice) เตือนว่าราคานี้ยังไม่ได้ปรับตาม Level ปัจจุบัน
function _qiLevelChips(item, idx) {
  var levels = ['RRP', 'S', 'A', 'B', 'Other'];
  var itemLevel = item.priceLevel || null;
  var html = '';
  levels.forEach(function(lv) {
    var isActive = itemLevel === lv;
    var isMismatch = isActive && lv !== selectedLevelForPrice;
    var style;
    if (isMismatch) style = 'border:1px solid #ef4444;background:#7f1d1d;color:#fca5a5';
    else if (isActive) style = 'border:1px solid var(--accent);background:var(--accent-light);color:var(--accent)';
    else style = 'border:1px solid var(--border);background:transparent;color:var(--text2)';
    html += '<button type="button" title="ตั้งราคาตาม Level ' + lv + '" style="padding:1px 5px;font-size:9px;border-radius:4px;cursor:pointer;line-height:1.6;' + style + '" onclick="_qiSetItemLevel(' + idx + ',\'' + lv + '\')">' + lv + '</button>';
  });
  return html;
}

// ขยายเต็มจอ — เผื่อกรณีชื่อสินค้ายาวแล้วโดนบีบตอนเปิดคอลัมน์ต้นทุน/กำไร (ตาราง export-table ปกติ
// มีแค่ overflow-x:auto ในกรอบการ์ดแคบๆ) overlay กว้างเต็มจอให้เห็นทุกคอลัมน์พร้อมกันโดยไม่ต้องเลื่อน
var quotationItemsFullscreen = false;
function toggleQuotationItemsFullscreen() {
  quotationItemsFullscreen = !quotationItemsFullscreen;
  var overlay = document.getElementById('qiFullscreenOverlay');
  if (quotationItemsFullscreen) {
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'qiFullscreenOverlay';
      overlay.style.cssText = 'position:fixed;inset:0;z-index:2000;background:var(--bg,#0f172a);padding:20px;flex-direction:column;box-sizing:border-box';
      document.body.appendChild(overlay);
    }
    overlay.style.display = 'flex';
  } else if (overlay) {
    overlay.style.display = 'none';
  }
  renderQuotationItemsTable();
}

function renderQuotationItemsTable() {
  var container = document.getElementById('quotationItemsContainer');
  if (!container) return;

  if (quotationItems.length === 0) {
    var emptyHtml = '<div class="empty-state" style="padding:20px;text-align:center"><div class="empty-state-icon">📦</div><p>ยังไม่มีสินค้า — เลือกสินค้าด้านล่าง แล้วกด ➕ เพิ่ม</p></div>';
    container.innerHTML = quotationItemsFullscreen ? _qiFullscreenPlaceholderHtml() : emptyHtml;
    var ovEmpty = document.getElementById('qiFullscreenOverlay');
    if (quotationItemsFullscreen && ovEmpty) ovEmpty.innerHTML = _qiFullscreenWrapHtml(emptyHtml);
    return;
  }

  var dlId = 'quoteItemNameList';
  var prods = ST.getAll('products');
  var dlHtml = '<datalist id="' + dlId + '">';
  for (var pi = 0; pi < prods.length; pi++) dlHtml += '<option value="' + sanitize(prods[pi].name) + '">';
  dlHtml += '</datalist>';

  var _curQuote = (currentQuoteId && typeof getQuoteById === 'function') ? getQuoteById(currentQuoteId) : null;

  // ค่า default ของ .export-wrap (style.css) คือ max-height:400px ซึ่งพอดีกับแค่ ~3-4 แถวเพราะแต่ละแถว
  // ค่อนข้างสูง (ชื่อสินค้า+SKU+badge คงเหลือสต็อก) — override ตรงนี้ให้สูงพอเห็นได้ราว 10 แถวโดยไม่ต้องเลื่อน
  // แต่ยังไม่เกินจอ (min() กับความสูง viewport) สำหรับจอเล็ก/จอสั้น
  var wrapStyle = quotationItemsFullscreen ? 'overflow:auto;max-height:none;height:100%' : 'overflow:auto;max-height:min(960px, calc(100vh - 220px))';
  var html = dlHtml + '<div class="export-wrap" style="' + wrapStyle + '"><table class="export-table" style="width:100%">';
  html += '<thead><tr>';
  html += '<th style="width:40px">#</th>';
  html += '<th>SKU</th>';
  html += '<th>ชื่อสินค้า</th>';
  html += '<th style="width:80px;text-align:center">จำนวน</th>';
  html += '<th style="width:120px;text-align:right">ราคา/หน่วย</th>';
  html += '<th style="width:95px;text-align:center">ส่วนลดเงินสด %</th>';
  html += '<th style="width:120px;text-align:right">รวม</th>';
  if (showQuotationCost) {
    html += '<th style="width:110px;text-align:right">ต้นทุน/หน่วย</th>';
    html += '<th style="width:110px;text-align:right">ต้นทุนรวม</th>';
    html += '<th style="width:70px;text-align:right">Margin</th>';
  }
  html += '<th style="width:50px"></th>';
  html += '</tr></thead><tbody>';

  for (var i = 0; i < quotationItems.length; i++) {
    var item = quotationItems[i];
    var itemCost = Number(item.cost) || 0;
    var itemQty = Number(item.quantity) || 1;
    var itemTotalCost = itemCost * itemQty;
    var itemMargin = item.unitPrice > 0 ? ((item.unitPrice - itemCost) / item.unitPrice * 100) : 0;
    var itemAmount = Number(item.amount) || 0;
    var itemCashDiscPct = Number(item.cashDiscountPercent) || 0;
    var itemCashDiscAmt = round2(itemAmount * itemCashDiscPct / 100);
    var itemNetAmount = round2(itemAmount - itemCashDiscAmt);
    html += '<tr>';
    html += '<td class="pipe-row-num" style="text-align:center">' + (i + 1) + '</td>';
    html += '<td style="font-size:11px" id="qiskucel_' + i + '">' + (item.sku ? qcopyHtml(item.sku) : '-') + '</td>';
    html += '<td>' + (item.isOther ? '<span style="display:inline-block;font-size:10px;padding:1px 7px;border-radius:999px;background:#8b5cf618;color:#8b5cf6;margin-bottom:3px">🏷️ นอกแคตตาล็อก</span><br>' : '') +
      '<input type="text" list="' + dlId + '" value="' + sanitize(item.name) + '" style="width:100%;font-weight:700;padding:4px" autocomplete="off" onchange="updateQuotationItemName(' + i + ', this.value)">' +
      (!quotationItemsFullscreen && !item.isOther && typeof stockQuoteAvailabilityHtml === 'function' ? stockQuoteAvailabilityHtml(item.sku, itemQty, _curQuote) : '') + '</td>';
    html += '<td style="text-align:center"><input type="number" class="quote-item-qty" data-idx="' + i + '" value="' + itemQty + '" min="1" style="width:70px;text-align:center;padding:4px" onchange="updateQuotationItemQty(' + i + ', this.value)"></td>';
    html += '<td style="text-align:right"><input type="text" inputmode="decimal" class="quote-item-price js-money" data-idx="' + i + '" value="' + nmI(item.unitPrice || 0) + '" style="width:110px;text-align:right;padding:4px" onchange="updateQuotationItemPrice(' + i + ', this.value)">' +
      (itemCashDiscPct > 0 ? '<div style="font-size:10px;color:#f59e0b;text-align:right;margin-top:2px">หลังลดเงินสด: ' + formatNumber(round2((item.unitPrice || 0) - (item.unitPrice || 0) * itemCashDiscPct / 100)) + ' ฿/หน่วย</div>' : '') +
      '<div style="display:flex;gap:2px;justify-content:flex-end;margin-top:3px">' + _qiLevelChips(item, i) + '</div></td>';
    html += '<td style="text-align:center"><input type="number" class="quote-item-cashdisc" data-idx="' + i + '" value="' + itemCashDiscPct + '" min="0" max="100" step="0.1" style="width:65px;text-align:center;padding:4px" onchange="updateQuotationItemCashDiscount(' + i + ', this.value)"></td>';
    html += '<td style="text-align:right;font-weight:700;color:#22c55e">' + formatNumber(itemNetAmount) + ' ฿' +
      (itemCashDiscPct > 0 ? '<div style="font-size:10px;font-weight:400;color:var(--text2);text-decoration:line-through">' + formatNumber(itemAmount) + ' ฿</div>' : '') + '</td>';
    if (showQuotationCost) {
      html += '<td style="text-align:right"><input type="text" inputmode="decimal" class="js-money" value="' + nmI(itemCost) + '" style="width:100px;text-align:right;padding:4px;background:var(--bg2)" onchange="updateQuotationItemCost(' + i + ', this.value)"></td>';
      html += '<td style="text-align:right;color:#f59e0b">' + formatNumber(Math.round(itemTotalCost)) + ' ฿</td>';
      html += '<td style="text-align:right;font-weight:700;color:' + (itemMargin >= 10 ? '#22c55e' : (itemMargin >= 5 ? '#f59e0b' : '#ef4444')) + '">' + (item.unitPrice > 0 ? itemMargin.toFixed(2) + '%' : '-') + '</td>';
    }
    html += '<td style="text-align:center"><button class="btn bsm bd" onclick="removeQuotationItem(' + i + ')">🗑️</button></td>';
    html += '</tr>';
  }

  // แถวสรุปท้ายตาราง — รวม / ต้นทุนรวม / Margin รวม (screenshot เก็บได้) — อิงสูตรเดียวกับ recalculateQuotationTotal
  // (computeQuoteTotals) อ่านส่วนลดท้ายบิล % จากช่องในการ์ดสรุปด้านล่างของหน้า ถ้ายังไม่มี (เช่น หน้ายังโหลดไม่เสร็จ) ถือว่าไม่มี
  var discountPctEl = document.getElementById('quoteDiscountPercent');
  var discountPct = discountPctEl ? (parseFloat(discountPctEl.value) || 0) : 0;
  var ft = computeQuoteTotals(quotationItems, quoteExtraDiscounts, discountPct);
  var totalMargin = ft.grossTotal > 0 ? ((ft.grossTotal - ft.totalCost) / ft.grossTotal * 100) : 0;
  // sticky bottom — แถวสรุปให้ติดล่างของกรอบเลื่อนเสมอ (เหมือน thead ที่ติดบนอยู่แล้ว) จะได้เห็นยอดรวมโดยไม่ต้องเลื่อนลงสุด
  html += '</tbody><tfoot><tr style="position:sticky;bottom:0;border-top:2px solid var(--border);font-weight:700;background:var(--bg2)">';
  html += '<td colspan="6" style="text-align:right;padding:8px">รวมทั้งหมด</td>';
  html += '<td style="text-align:right;color:#22c55e;padding:8px">' + formatNumber(Math.round(ft.grossTotal)) + ' ฿' +
    (ft.cashDiscountTotal > 0 ? '<div style="font-size:.72em;font-weight:400;color:#f59e0b;margin-top:2px">- ส่วนลดเงินสด: ' + formatNumber(Math.round(ft.cashDiscountTotal)) + ' ฿</div>' : '') +
    (ft.extraDiscountTotal > 0 ? '<div style="font-size:.72em;font-weight:400;color:#f59e0b;margin-top:2px">- ส่วนลดอื่นๆ: ' + formatNumber(Math.round(ft.extraDiscountTotal)) + ' ฿</div>' : '') +
    '<div style="font-size:.72em;font-weight:400;color:var(--text2);margin-top:2px">+VAT 7%: ' + formatNumber(Math.round(ft.vatAmount)) + ' ฿</div>' +
    '<div style="font-size:1em;font-weight:800;color:var(--accent);margin-top:4px;padding:4px 10px;background:var(--accent-light);border-radius:8px;display:inline-block;white-space:nowrap">🧾 รวม VAT ' + formatNumber(Math.round(ft.totalAmount)) + ' ฿</div>' +
    '</td>';
  if (showQuotationCost) {
    html += '<td style="text-align:right;color:var(--text2);padding:8px">ต้นทุนรวม</td>';
    html += '<td style="text-align:right;color:#f59e0b;padding:8px">' + formatNumber(Math.round(ft.totalCost)) + ' ฿</td>';
    html += '<td style="text-align:right;padding:8px;color:' + (totalMargin >= 10 ? '#22c55e' : (totalMargin >= 5 ? '#f59e0b' : '#ef4444')) + '">' + totalMargin.toFixed(2) + '%</td>';
  }
  html += '<td></td></tr></tfoot></table></div>';

  if (quotationItemsFullscreen) {
    container.innerHTML = _qiFullscreenPlaceholderHtml();
    var overlay = document.getElementById('qiFullscreenOverlay');
    if (overlay) overlay.innerHTML = _qiFullscreenWrapHtml(html);
  } else {
    container.innerHTML = html;
  }
}

function _qiFullscreenPlaceholderHtml() {
  return '<div style="padding:24px;text-align:center;color:var(--text2)">⛶ กำลังแสดงแบบเต็มจอ — <button class="btn bsm bo" onclick="toggleQuotationItemsFullscreen()">↙ กลับมาปกติ</button></div>';
}

function _qiFullscreenWrapHtml(tableHtml) {
  // เต็มความสูงจอจริงๆ ด้วย flex column: header คงที่ ตารางกินพื้นที่ที่เหลือทั้งหมด (min-height:0 ให้ flex child เลื่อนได้เอง
  // แทนที่จะดันความสูงล้น) — ตาราง (.export-wrap) ตั้ง height:100% เอง (ดู renderQuotationItemsTable) เลยพอดีเต็มพื้นที่นี้
  return '<div style="max-width:1400px;margin:0 auto;height:100%;display:flex;flex-direction:column;min-height:0">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex:none">' +
    '<h2 style="margin:0">📦 รายการสินค้า</h2>' +
    '<div style="display:flex;gap:8px">' +
    '<button class="btn bsm ' + (showQuotationCost ? 'bp' : 'bo') + '" onclick="toggleQuotationCostView()" title="แสดง/ซ่อนต้นทุน-กำไร">📊 กำไร</button>' +
    '<button class="btn bsm bo" onclick="toggleQuotationItemsFullscreen()">✕ ปิด</button>' +
    '</div></div>' +
    '<div style="flex:1;min-height:0">' + tableHtml + '</div></div>';
}

function updateQuotationItemQty(idx, qty) {
  qty = parseInt(qty) || 1;
  if (qty < 1) qty = 1;
  quotationItems[idx].quantity = qty;
  quotationItems[idx].amount = qty * (quotationItems[idx].unitPrice || 0);
  renderQuotationItemsTable();
  recalculateQuotationTotal();
}

function updateQuotationItemPrice(idx, price) {
  price = parseNum(price);
  quotationItems[idx].unitPrice = price;
  quotationItems[idx].amount = (quotationItems[idx].quantity || 1) * price;
  quotationItems[idx].priceLevel = null; // แก้ราคาเองมือ ไม่ผูกกับ Level ไหนแล้ว (ป้าย Level จะไม่ highlight)
  renderQuotationItemsTable();
  recalculateQuotationTotal();
}

// ส่วนลดเงินสด % ต่อรายการ (กรณีลูกค้าชำระเงินสด) — ไม่กระทบ item.amount (ยอดตั้งต้น) เพื่อไม่ให้ไปยุ่งกับ
// margin/SO/export อื่นๆ ที่อ้างอิง amount อยู่แล้ว คิดลดสดเป็นอีกชั้นหนึ่งตอนสรุปยอด (ดู recalculateQuotationTotal)
function updateQuotationItemCashDiscount(idx, val) {
  if (!quotationItems[idx]) return;
  var pct = parseFloat(val) || 0;
  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;
  quotationItems[idx].cashDiscountPercent = pct;
  renderQuotationItemsTable();
  recalculateQuotationTotal();
}

// ปุ่ม "ใช้กับทุกรายการ" — เติมส่วนลดเงินสด % เดียวกันให้ทุกแถวในคลิกเดียว (ค่าเริ่มต้น 0.5 แก้ไขได้ก่อนกด)
function applyCashDiscountToAllItems() {
  var el = document.getElementById('qiCashDiscAll');
  var pct = el ? (parseFloat(el.value) || 0) : 0;
  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;
  quotationItems.forEach(function(it) { it.cashDiscountPercent = pct; });
  renderQuotationItemsTable();
  recalculateQuotationTotal();
  toast('💵 ใส่ส่วนลดเงินสด ' + pct + '% ให้ทุกรายการแล้ว (' + quotationItems.length + ' รายการ)');
}

// ================================================================
// ส่วนลดอื่นๆ (กำหนดเอง) ระดับใบเสนอราคา — เพิ่มได้หลายรายการ ตั้งชื่อเอง เลือกเป็น % หรือจำนวนเงิน
// คิดต่อจากยอดหลังหักส่วนลดเงินสดต่อรายการ เรียงตามลำดับที่เพิ่ม แล้วค่อยคิดส่วนลดท้ายบิล % เดิมทับอีกชั้น
// (ดู computeQuoteTotals) — ใบเสนอราคาเก่าที่ไม่มี extraDiscounts ยังทำงานปกติ (ถือว่าไม่มีส่วนลดอื่นๆ)
// ================================================================
function renderQuoteExtraDiscountsZone() {
  var zone = document.getElementById('quoteExtraDiscountsZone');
  if (!zone) return;
  if (!quoteExtraDiscounts.length) { zone.innerHTML = ''; return; }
  var h = '';
  quoteExtraDiscounts.forEach(function(d) {
    h += '<div class="fr" style="gap:4px;align-items:center;padding:3px 0;flex-wrap:nowrap">' +
      '<input type="text" value="' + sanitize(d.name || '') + '" placeholder="ชื่อส่วนลด เช่น ส่วนลดโครงการ" style="flex:1;min-width:0;padding:4px;font-size:12px" onchange="updateQuoteExtraDiscount(\'' + d.id + '\',\'name\',this.value)">' +
      '<select style="padding:4px;font-size:12px" onchange="updateQuoteExtraDiscount(\'' + d.id + '\',\'type\',this.value)">' +
      '<option value="percent"' + (d.type !== 'amount' ? ' selected' : '') + '>%</option>' +
      '<option value="amount"' + (d.type === 'amount' ? ' selected' : '') + '>฿</option>' +
      '</select>' +
      '<input type="number" value="' + (Number(d.value) || 0) + '" min="0" step="0.01" style="width:80px;text-align:right;padding:4px;font-size:12px" onchange="updateQuoteExtraDiscount(\'' + d.id + '\',\'value\',this.value)">' +
      '<button class="btn bsm bd" type="button" onclick="removeQuoteExtraDiscount(\'' + d.id + '\')">🗑️</button>' +
      '</div>';
  });
  zone.innerHTML = h;
}

function addQuoteExtraDiscount() {
  quoteExtraDiscounts.push({ id: 'ed_' + Date.now().toString(36) + Math.random().toString(36).substr(2, 5), name: '', type: 'percent', value: 0 });
  renderQuoteExtraDiscountsZone();
  recalculateQuotationTotal();
}

function removeQuoteExtraDiscount(id) {
  quoteExtraDiscounts = quoteExtraDiscounts.filter(function(d) { return d.id !== id; });
  renderQuoteExtraDiscountsZone();
  recalculateQuotationTotal();
}

function updateQuoteExtraDiscount(id, field, val) {
  var d = quoteExtraDiscounts.find(function(x) { return x.id === id; });
  if (!d) return;
  if (field === 'value') { val = parseFloat(val) || 0; if (val < 0) val = 0; }
  d[field] = val;
  recalculateQuotationTotal();
}

// ป้าย Level ต่อรายการในตาราง — คลิกเพื่อ re-price แถวนี้แถวเดียวตาม Level ที่เลือก
function _qiSetItemLevel(idx, level) {
  var item = quotationItems[idx];
  if (!item) return;
  var newPrice = getModelPriceByLevelForQuote(item.name, level);
  if (newPrice > 0) {
    item.unitPrice = newPrice;
    item.amount = (Number(item.quantity) || 1) * newPrice;
  }
  item.priceLevel = level;
  renderQuotationItemsTable();
  recalculateQuotationTotal();
}

function updateQuotationItemName(idx, newName) {
  newName = newName.trim();
  if (!newName || !quotationItems[idx]) return;
  quotationItems[idx].name = newName;
  var prods = ST.getAll('products');
  var found = prods.find(function(p) { return p.name === newName; });
  if (found) {
    quotationItems[idx].isOther = false; // แก้ชื่อให้ตรงกับสินค้าในแคตตาล็อกหลักแล้ว ไม่ใช่สินค้าอื่นๆ อีกต่อไป
    if (found.sku) quotationItems[idx].sku = found.sku;
    if (found.cost !== undefined) quotationItems[idx].cost = found.cost;
    var selectedLevel = document.getElementById('editQuoteLevel');
    var level = selectedLevel ? selectedLevel.value : null;
    var newPrice = level && typeof getModelPriceByLevelForQuote === 'function'
      ? getModelPriceByLevelForQuote(newName, level)
      : (found.rrpExVat || found.price || 0);
    if (newPrice > 0) {
      quotationItems[idx].unitPrice = newPrice;
      quotationItems[idx].amount = (quotationItems[idx].quantity || 1) * newPrice;
    }
  }
  renderQuotationItemsTable();
  recalculateQuotationTotal();
}

function updateQuotationItemCost(idx, val) {
  quotationItems[idx].cost = parseNum(val);
  renderQuotationItemsTable();
  recalculateQuotationTotal();
}

function toggleQuotationCostView() {
  showQuotationCost = !showQuotationCost;
  var btn = document.getElementById('btnToggleCost');
  if (btn) { btn.classList.toggle('bp', showQuotationCost); btn.classList.toggle('bo', !showQuotationCost); }
  renderQuotationItemsTable();
  recalculateQuotationTotal();
}

function removeQuotationItem(idx) {
  quotationItems.splice(idx, 1);
  renderQuotationItemsTable();
  recalculateQuotationTotal();
}

// ================================================================
// ADD PRODUCT WITH AUTOCOMPLETE
// ================================================================

function pickerAddToQuote(model, qty) {
  var mi = document.getElementById('newItemModel');
  var qi = document.getElementById('newItemQty');
  if (mi) mi.value = model;
  if (qi) qi.value = qty || 1;
  if (typeof addRecentModel === 'function') addRecentModel(model);
  addQuotationItemFromInput();
}

function addQuotationItemFromInput() {
  var modelInput = document.getElementById('newItemModel');
  var modelName = modelInput ? modelInput.value.trim() : '';
  var qty = parseInt(document.getElementById('newItemQty')?.value) || 1;
  
  if (!modelName) {
    toast('กรุณาเลือกสินค้า');
    return;
  }
  
  var products = getAllModelsWithPriceForQuote();
  var selectedProduct = null;
  for (var i = 0; i < products.length; i++) {
    if (products[i].name === modelName) {
      selectedProduct = products[i];
      break;
    }
  }
  
  if (!selectedProduct) {
    toast('ไม่พบสินค้าในระบบ');
    return;
  }
  
  var unitPrice = getModelPriceByLevelForQuote(modelName, selectedLevelForPrice);

  // Check for duplicate — เจอรายการเดิมแล้ว บวกจำนวนเพิ่ม และรีเฟรชราคาตาม Level ปัจจุบันด้วย (กันราคาค้างจาก Level
  // เก่าตอนเพิ่มซ้ำ) เว้นแต่ priceLevel เป็น null แปลว่าผู้ใช้เคยแก้ราคาเองมือแล้ว — กรณีนั้นคงราคาเดิมไว้ไม่เขียนทับ
  var existing = false;
  for (var i = 0; i < quotationItems.length; i++) {
    if (quotationItems[i].name === modelName) {
      quotationItems[i].quantity += qty;
      if (quotationItems[i].priceLevel && unitPrice > 0) { // ไม่เขียนทับด้วย 0 — คงราคาเดิมไว้ถ้าหาราคาใหม่ไม่ได้
        quotationItems[i].unitPrice = unitPrice;
        quotationItems[i].priceLevel = selectedLevelForPrice;
      }
      quotationItems[i].amount = quotationItems[i].quantity * quotationItems[i].unitPrice;
      existing = true;
      break;
    }
  }

  if (!existing) {
    quotationItems.push({
      sku: selectedProduct.sku || '',
      name: modelName,
      quantity: qty,
      unitPrice: unitPrice,
      amount: qty * unitPrice,
      cost: selectedProduct.cost || 0,
      priceLevel: selectedLevelForPrice
    });
  }
  
  if (modelInput) modelInput.value = '';
  document.getElementById('newItemQty').value = '1';
  
  renderQuotationItemsTable();
  recalculateQuotationTotal();
  toast('➕ เพิ่ม ' + modelName);
}

// กล่องแนะนำสินค้าแบบ custom (ค้นได้ทั้งชื่อและ SKU, พิมพ์แล้วกด Enter เพิ่มได้เลยไม่ต้องกด ➕) — ทำแพทเทิร์น
// เดียวกับ _pqaFilterSuggest ใน modals.js (ใช้ CSS class .pqa-suggest ร่วมกัน)
function _qiaFilterSuggest() {
  var input = document.getElementById('newItemModel');
  var box = document.getElementById('newItemSuggestBox');
  if (!input || !box) return;
  var q = (input.value || '').trim().toLowerCase();
  if (!q) { box.style.display = 'none'; box.innerHTML = ''; window._qiaSuggestMatches = []; return; }
  var products = getAllModelsWithPriceForQuote();
  var matches = products.filter(function(p) {
    if (!p || !p.name) return false;
    var n = p.name.toLowerCase();
    var s = (p.sku || '').toLowerCase();
    return n.indexOf(q) !== -1 || s.indexOf(q) !== -1;
  }).slice(0, 8);
  window._qiaSuggestMatches = matches;
  window._qiaSuggestActiveIdx = -1;
  if (!matches.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
  var html = '';
  matches.forEach(function(p, i) {
    var price = getModelPriceByLevelForQuote(p.name, selectedLevelForPrice);
    html += '<div class="pqa-suggest-item" onmousedown="_qiaSuggestPick(' + i + ')">' +
      '<div class="pqa-suggest-name">' + sanitize(p.name) + '</div>' +
      ((p.sku || price > 0) ? '<div class="pqa-suggest-meta">' +
        (p.sku ? '<span class="pqa-suggest-sku">' + sanitize(p.sku) + '</span>' : '') +
        (price > 0 ? '<span class="pqa-suggest-price">฿' + fmtMoney(price) + '</span>' : '') +
        '</div>' : '') +
      '</div>';
  });
  box.innerHTML = html;
  box.style.display = '';
}
function _qiaSuggestPick(i, autoAdd) {
  var p = (window._qiaSuggestMatches || [])[i];
  if (!p) return;
  var input = document.getElementById('newItemModel');
  if (input) input.value = p.name;
  var box = document.getElementById('newItemSuggestBox');
  if (box) { box.style.display = 'none'; box.innerHTML = ''; }
  if (autoAdd) { addQuotationItemFromInput(); return; }
  var qtyEl = document.getElementById('newItemQty');
  if (qtyEl) qtyEl.focus();
}
function _qiaSuggestHighlight() {
  var box = document.getElementById('newItemSuggestBox');
  if (!box) return;
  var items = box.querySelectorAll('.pqa-suggest-item');
  for (var i = 0; i < items.length; i++) items[i].classList.toggle('active', i === window._qiaSuggestActiveIdx);
  var activeEl = items[window._qiaSuggestActiveIdx];
  if (activeEl && activeEl.scrollIntoView) activeEl.scrollIntoView({ block: 'nearest' });
}
function _qiaSuggestKeydown(event) {
  var box = document.getElementById('newItemSuggestBox');
  var matches = window._qiaSuggestMatches || [];
  var open = box && box.style.display !== 'none' && matches.length;
  if (event.key === 'ArrowDown' && open) {
    event.preventDefault();
    window._qiaSuggestActiveIdx = Math.min((window._qiaSuggestActiveIdx == null ? -1 : window._qiaSuggestActiveIdx) + 1, matches.length - 1);
    _qiaSuggestHighlight();
    return;
  }
  if (event.key === 'ArrowUp' && open) {
    event.preventDefault();
    window._qiaSuggestActiveIdx = Math.max((window._qiaSuggestActiveIdx == null ? 0 : window._qiaSuggestActiveIdx) - 1, 0);
    _qiaSuggestHighlight();
    return;
  }
  if (event.key === 'Escape' && open) { box.style.display = 'none'; return; }
  if (event.key === 'Enter') {
    event.preventDefault();
    // เจอ suggestion แล้วกด Enter เพิ่มได้เลย ไม่ต้องกดลูกศรเลือกก่อน (ยังไม่ highlight ตัวไหน = เอาตัวบนสุด)
    if (open) { _qiaSuggestPick(window._qiaSuggestActiveIdx >= 0 ? window._qiaSuggestActiveIdx : 0, true); }
    else { addQuotationItemFromInput(); }
  }
}
function _qiaBindOutsideClose() {
  if (window._qiaOutsideBound) return;
  window._qiaOutsideBound = true;
  document.addEventListener('click', function(e) {
    var box = document.getElementById('newItemSuggestBox');
    var input = document.getElementById('newItemModel');
    if (!box || box.style.display === 'none') return;
    if (box.contains(e.target) || e.target === input) return;
    box.style.display = 'none';
  });
}

// ================================================================
// สินค้าอื่นๆ (นอกแคตตาล็อก) — สินค้าที่ไม่อยู่ในรายการสินค้าหลัก/ไม่เกี่ยวกับ DJI (เช่น SD Card ยี่ห้ออื่น)
// เพิ่มเองแบบ manual ในใบเสนอราคาได้ และเลือกบันทึกเก็บไว้ใน "ถังแยก" (collection otherCatalog) เพื่อเรียกใช้ซ้ำ
// ได้ในใบเสนอราคาถัดไป — แยกจาก products/stockLevels โดยตั้งใจ จึงไม่โผล่ใน Stock/ราคา DJI/รายงานสินค้าหลัก
// รายการในใบเสนอราคาที่มาจากตรงนี้ถูกตีตรา item.isOther = true (ดู renderQuotationItemsTable) เพื่อแสดงป้าย
// "นอกแคตตาล็อก" และข้ามการเช็ค availability ของ Stock ให้
// ================================================================
function getOtherCatalogItems() { return ST.getAll('otherCatalog'); }
function saveOtherCatalogItems(list) {
  localStorage.setItem('v7_otherCatalog', JSON.stringify(list));
  if (typeof syncToFirebase === 'function') syncToFirebase('otherCatalog', list);
}

var _ocEditingId = null; // ถ้าตั้งไว้ = กำลังแก้ไขรายการนี้ในแคตตาล็อกสินค้าอื่นๆ (บันทึกจะทับของเดิม)

function showAddOtherItemM() {
  _ocEditingId = null;
  var h = '<div style="max-width:420px">';
  h += '<div id="ocCatalogListZone"></div>';
  h += '<div style="font-weight:700;margin:10px 0 6px;border-top:1px solid var(--border);padding-top:10px">➕ เพิ่มสินค้าใหม่</div>';
  h += '<div id="ocFormZone"></div>';
  h += '</div>';
  openM('🏷️ สินค้าอื่นๆ (นอกแคตตาล็อก)', h);
  _ocRenderCatalogList();
  _ocRenderForm();
}

function _ocRenderCatalogList() {
  var zone = document.getElementById('ocCatalogListZone');
  if (!zone) return;
  var items = getOtherCatalogItems();
  if (!items.length) { zone.innerHTML = '<div class="hint">ยังไม่มีสินค้าอื่นๆ ที่บันทึกไว้ — เพิ่มใหม่ด้านล่างได้เลย</div>'; return; }
  var h = '<div style="font-size:11px;color:var(--text2);margin-bottom:6px">📂 สินค้าอื่นๆ ที่บันทึกไว้ (กดชื่อเพื่อเพิ่มเข้าใบเสนอราคา)</div>';
  h += '<div style="max-height:220px;overflow-y:auto">';
  items.forEach(function(it) {
    h += '<div style="display:flex;align-items:center;gap:6px;padding:6px 0;border-bottom:1px solid var(--border)">';
    h += '<div style="flex:1;cursor:pointer" onclick="_ocPickToQuote(\'' + it.id + '\')">' +
      '<div style="font-weight:600">' + sanitize(it.name) + '</div>' +
      '<div style="font-size:11px;color:var(--text2)">' + (it.sku ? sanitize(it.sku) + ' • ' : '') + '฿' + fmtMoney(it.price || 0) + (it.unit ? ' / ' + sanitize(it.unit) : '') + (it.category ? ' • ' + sanitize(it.category) : '') + '</div>' +
      '</div>';
    h += '<button class="btn bsm bo" title="แก้ไข" onclick="_ocEditLoad(\'' + it.id + '\')">✏️</button>';
    h += '<button class="btn bsm bd" title="ลบออกจากแคตตาล็อก" onclick="_ocDeleteItem(\'' + it.id + '\')">🗑️</button>';
    h += '</div>';
  });
  h += '</div>';
  zone.innerHTML = h;
}

function _ocRenderForm() {
  var zone = document.getElementById('ocFormZone');
  if (!zone) return;
  var editing = _ocEditingId ? getOtherCatalogItems().find(function(x) { return x.id === _ocEditingId; }) : null;
  var h = '';
  if (editing) h += '<div class="hint" style="background:#f59e0b18;border:1px solid #f59e0b40;border-radius:6px;padding:6px 10px;margin-bottom:8px">📝 กำลังแก้ไข "' + sanitize(editing.name) + '" — บันทึกแล้วจะทับของเดิม</div>';
  h += '<div class="fr"><div class="fg" style="flex:1"><label>SKU (ถ้ามี)</label><input type="text" id="ocSku" class="fm-input" value="' + sanitize(editing ? (editing.sku || '') : '') + '"></div>';
  h += '<div class="fg" style="flex:2"><label>ชื่อสินค้า *</label><input type="text" id="ocName" class="fm-input" value="' + sanitize(editing ? editing.name : '') + '" placeholder="เช่น Lexar LXR-LMSSIPL512G#"></div></div>';
  h += '<div class="fr"><div class="fg"><label>ราคา/หน่วย *</label><input type="text" inputmode="decimal" id="ocPrice" class="fm-input js-money" value="' + (editing ? nmI(editing.price || 0) : '') + '"></div>';
  h += '<div class="fg"><label>หน่วย</label><input type="text" id="ocUnit" class="fm-input" value="' + sanitize(editing ? (editing.unit || '') : '') + '" placeholder="ชิ้น/กล่อง/ชุด"></div></div>';
  h += '<div class="fg"><label>หมวด/แบรนด์</label><input type="text" id="ocCategory" class="fm-input" value="' + sanitize(editing ? (editing.category || '') : '') + '" placeholder="เช่น Lexar, Accessory"></div>';
  h += '<div class="fg"><label>จำนวนที่จะเพิ่มเข้าใบเสนอราคา</label><input type="number" id="ocQty" class="fm-input" value="1" min="1"></div>';
  h += '<label style="display:flex;align-items:center;gap:6px;font-size:13px;margin:6px 0"><input type="checkbox" id="ocSaveToCatalog" ' + (editing ? '' : 'checked') + '> บันทึกเก็บไว้ในแคตตาล็อก "สินค้าอื่นๆ" เพื่อเรียกใช้ซ้ำ (ไม่ปนกับ Stock/DJI)</label>';
  h += '<div class="fm-actions">';
  h += '<button class="btn bp" style="background:#22c55e" onclick="_ocAddFromForm()">➕ เพิ่มเข้าใบเสนอราคา</button>';
  if (editing) h += '<button class="btn bo" onclick="_ocEditingId=null;_ocRenderForm();">ยกเลิกแก้ไข</button>';
  h += '<button class="btn" onclick="closeM()">ปิด</button>';
  h += '</div>';
  zone.innerHTML = h;
}

function _ocAddFromForm() {
  var sku = (document.getElementById('ocSku').value || '').trim();
  var name = (document.getElementById('ocName').value || '').trim();
  var price = parseNum(document.getElementById('ocPrice').value);
  var unit = (document.getElementById('ocUnit').value || '').trim();
  var category = (document.getElementById('ocCategory').value || '').trim();
  var qty = parseInt(document.getElementById('ocQty').value) || 1;
  var saveToCatalog = document.getElementById('ocSaveToCatalog').checked;

  if (!name) { toast('⚠️ กรุณาใส่ชื่อสินค้า'); return; }
  if (!price || price <= 0) { toast('⚠️ กรุณาใส่ราคา/หน่วย'); return; }

  var catalogId = _ocEditingId || null;
  if (saveToCatalog) {
    var items = getOtherCatalogItems();
    if (_ocEditingId) {
      var existing = items.find(function(x) { return x.id === _ocEditingId; });
      if (existing) { existing.sku = sku; existing.name = name; existing.price = price; existing.unit = unit; existing.category = category; existing.updatedAt = new Date().toISOString(); }
    } else {
      catalogId = 'oc_' + Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
      items.push({ id: catalogId, sku: sku, name: name, price: price, unit: unit, category: category, createdAt: new Date().toISOString() });
    }
    saveOtherCatalogItems(items);
  }

  var existingQi = quotationItems.find(function(qi) { return qi.isOther && qi.name === name; });
  if (existingQi) {
    existingQi.quantity += qty;
    existingQi.unitPrice = price;
    existingQi.amount = existingQi.quantity * price;
  } else {
    quotationItems.push({
      sku: sku,
      name: name,
      quantity: qty,
      unitPrice: price,
      amount: qty * price,
      cost: 0,
      unit: unit,
      category: category,
      isOther: true,
      otherCatalogId: catalogId
    });
  }

  _ocEditingId = null;
  closeMForce();
  renderQuotationItemsTable();
  recalculateQuotationTotal();
  toast('➕ เพิ่ม ' + name + ' (นอกแคตตาล็อก)');
}

function _ocPickToQuote(id) {
  var it = getOtherCatalogItems().find(function(x) { return x.id === id; });
  if (!it) return;
  var existingQi = quotationItems.find(function(qi) { return qi.isOther && qi.otherCatalogId === id; });
  if (existingQi) {
    existingQi.quantity += 1;
    existingQi.amount = existingQi.quantity * existingQi.unitPrice;
  } else {
    quotationItems.push({
      sku: it.sku || '',
      name: it.name,
      quantity: 1,
      unitPrice: it.price || 0,
      amount: it.price || 0,
      cost: 0,
      unit: it.unit || '',
      category: it.category || '',
      isOther: true,
      otherCatalogId: it.id
    });
  }
  closeMForce();
  renderQuotationItemsTable();
  recalculateQuotationTotal();
  toast('➕ เพิ่ม ' + it.name + ' (นอกแคตตาล็อก)');
}

function _ocEditLoad(id) {
  _ocEditingId = id;
  _ocRenderForm();
}

function _ocDeleteItem(id) {
  if (!confirm('🗑️ ลบสินค้านี้ออกจากแคตตาล็อก "สินค้าอื่นๆ"? (รายการที่เคยเพิ่มในใบเสนอราคาเดิมจะไม่หายไป)')) return;
  var items = getOtherCatalogItems().filter(function(x) { return x.id !== id; });
  saveOtherCatalogItems(items);
  if (_ocEditingId === id) _ocEditingId = null;
  _ocRenderCatalogList();
  _ocRenderForm();
}

// ================================================================
// PASTE รายการสินค้า — วางข้อความที่ copy มาจากต้นทาง (เช่น PO ลูกค้า/ใบเสนอราคาเดิม) คอลัมน์:
// ลำดับ, SKU, ชื่อสินค้า, จำนวน, ราคาต่อหน่วย, รวม — รองรับตัวคั่นทั้ง tab และช่องว่างหลายช่อง และตัวเลขมีคอมมา
// แยกแต่ละแถวแล้วเช็ค SKU กับสินค้าในระบบ ถ้าตรง ให้เลือกได้ว่าจะใช้ชื่อ/ราคาจากระบบหรือจากที่ copy มา (แยกกันได้)
// ถ้า SKU ไม่ตรงกับระบบ จะเพิ่มเป็นรายการตามที่ copy มาเลย (ไม่บังคับแก้)
// ================================================================
var _pqiRows = []; // { sku, name, quantity, copyUnitPrice, copyAmount, product, nameSource, priceSource }

function showPasteQuoteItemsM() {
  _pqiRows = [];
  var h = '<div style="max-width:640px">';
  h += '<div class="hint" style="margin-bottom:8px">วางข้อความที่ copy มาได้เลย แต่ละแถว = 1 รายการ เช่น:<br>' +
    '<code style="font-size:11px;white-space:pre-wrap">1 DJI-6937224120570A Matrice400 (M400) RC BAG CH Adapt 2Yrs 1 172,602.65 172,602.65</code></div>';
  h += '<textarea id="pqiRawText" rows="8" class="fm-input" style="font-family:monospace;font-size:12px" placeholder="วางรายการที่ copy มาที่นี่..."></textarea>';
  h += '<div class="fm-actions"><button class="btn bp" type="button" onclick="_pqiParseText()">🔎 แยกรายการ</button><button class="btn" type="button" onclick="closeM()">ปิด</button></div>';
  h += '<div id="pqiReviewZone" style="margin-top:14px"></div>';
  h += '</div>';
  openM('📥 Paste รายการสินค้า', h);
  setMWide(760);
}

// แยกแต่ละแถว: token สุดท้าย 2-3 ตัวที่เป็นตัวเลข = จำนวน/ราคาต่อหน่วย/รวม, token แรกถ้าเป็นเลขล้วนตัดออก (ลำดับ),
// token ถัดมา = SKU, ที่เหลือตรงกลางรวมกัน = ชื่อสินค้า
function _pqiParseLine(line) {
  var tokens = line.trim().split(/\s+/).filter(Boolean);
  if (tokens.length < 4) return null;
  function isNum(t) { return /^-?[0-9]+(\.[0-9]+)?$/.test(t.replace(/,/g, '')); }
  var numCount = 0;
  for (var k = tokens.length - 1; k >= 0 && numCount < 3; k--) {
    if (isNum(tokens[k])) numCount++;
    else break;
  }
  if (numCount < 2) return null; // ต้องมีอย่างน้อยจำนวน + ราคา/หน่วย
  var restEnd = tokens.length - numCount;
  var qtyTok = tokens[restEnd], priceTok = tokens[restEnd + 1];
  var totalTok = numCount === 3 ? tokens[restEnd + 2] : null;
  var rest = tokens.slice(0, restEnd);
  if (rest.length > 1 && /^[0-9]+$/.test(rest[0])) rest = rest.slice(1); // ตัดคอลัมน์ลำดับ
  if (rest.length < 2) return null; // ต้องมี SKU + ชื่อ เหลืออย่างน้อย 2 token
  var sku = rest[0];
  var name = rest.slice(1).join(' ');
  var qtyN = parseInt(parseNum(qtyTok)) || 1;
  var priceN = parseNum(priceTok);
  var totalN = totalTok != null ? parseNum(totalTok) : qtyN * priceN;
  return { sku: sku, name: name, quantity: qtyN, copyUnitPrice: priceN, copyAmount: totalN };
}

function _pqiFindProductBySku(sku) {
  if (!sku) return null;
  var norm = sku.trim().toLowerCase();
  var prods = ST.getAll('products');
  return prods.find(function(p) { return p.sku && p.sku.trim().toLowerCase() === norm; }) || null;
}

function _pqiParseText() {
  var raw = (document.getElementById('pqiRawText') || {}).value || '';
  var lines = raw.split(/\r?\n/).map(function(l) { return l.trim(); }).filter(Boolean);
  var rows = [];
  var failCount = 0;
  lines.forEach(function(line) {
    var parsed = _pqiParseLine(line);
    if (!parsed) { failCount++; return; }
    var product = _pqiFindProductBySku(parsed.sku);
    rows.push({
      sku: parsed.sku,
      copyName: parsed.name,
      quantity: parsed.quantity,
      copyUnitPrice: parsed.copyUnitPrice,
      copyAmount: parsed.copyAmount,
      product: product,
      nameSource: 'system',
      priceSource: 'system'
    });
  });
  _pqiRows = rows;
  if (!rows.length) { toast('⚠️ ไม่พบรายการที่แยกได้ — เช็ครูปแบบข้อความที่วาง'); }
  else if (failCount) { toast('⚠️ แยกได้ ' + rows.length + ' รายการ (ข้าม ' + failCount + ' แถวที่อ่านไม่ออก)'); }
  _pqiRenderReview();
}

function _pqiRenderReview() {
  var zone = document.getElementById('pqiReviewZone');
  if (!zone) return;
  if (!_pqiRows.length) { zone.innerHTML = ''; return; }
  var h = '<div style="font-size:12px;color:var(--text2);margin-bottom:8px">ตรวจสอบรายการก่อนเพิ่ม — รายการที่ SKU ตรงกับระบบ (🟢) เลือกได้ว่าจะใช้ชื่อสินค้า/ราคาจากระบบหรือจากที่ copy มา แยกกันได้ ส่วนรายการที่ SKU ไม่ตรง (🟠) จะเพิ่มตามที่ copy มา</div>';
  h += '<div style="max-height:360px;overflow-y:auto">';
  _pqiRows.forEach(function(row, i) {
    var matched = !!row.product;
    var sysName = matched ? row.product.name : '';
    var sysPrice = matched ? getModelPriceByLevelForQuote(row.product.name, selectedLevelForPrice) : 0;
    h += '<div style="border:1px solid var(--border);border-radius:8px;padding:8px 10px;margin-bottom:8px;background:var(--bg2)">';
    h += '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">' +
      '<span style="font-size:11px;color:var(--text2)">SKU: ' + sanitize(row.sku) + (matched ? ' <span style="color:#22c55e">🟢 ตรงกับระบบ</span>' : ' <span style="color:#f59e0b">🟠 ไม่พบใน SKU ระบบ — จะเพิ่มตามที่ copy มา</span>') + '</span>' +
      '<button class="btn bsm bd" type="button" onclick="_pqiRemoveRow(' + i + ')">🗑️</button></div>';
    if (matched) {
      h += '<div style="font-size:12px;margin-bottom:4px"><b>ชื่อสินค้า:</b> ' +
        '<label style="margin-right:10px"><input type="radio" name="pqiName' + i + '" ' + (row.nameSource === 'system' ? 'checked' : '') + ' onchange="_pqiSetField(' + i + ',\'nameSource\',\'system\')"> จากระบบ: ' + sanitize(sysName) + '</label>' +
        '<label><input type="radio" name="pqiName' + i + '" ' + (row.nameSource === 'copy' ? 'checked' : '') + ' onchange="_pqiSetField(' + i + ',\'nameSource\',\'copy\')"> จากที่ copy มา: ' + sanitize(row.copyName) + '</label></div>';
      h += '<div style="font-size:12px;margin-bottom:4px"><b>ราคา/หน่วย:</b> ' +
        '<label style="margin-right:10px"><input type="radio" name="pqiPrice' + i + '" ' + (row.priceSource === 'system' ? 'checked' : '') + ' onchange="_pqiSetField(' + i + ',\'priceSource\',\'system\')"> จากระบบ: ' + formatNumber(sysPrice) + ' ฿</label>' +
        '<label><input type="radio" name="pqiPrice' + i + '" ' + (row.priceSource === 'copy' ? 'checked' : '') + ' onchange="_pqiSetField(' + i + ',\'priceSource\',\'copy\')"> จากที่ copy มา: ' + formatNumber(row.copyUnitPrice) + ' ฿</label></div>';
    } else {
      h += '<div style="font-size:12px;margin-bottom:4px"><b>ชื่อสินค้า:</b> ' + sanitize(row.copyName) + '</div>';
      h += '<div style="font-size:12px;margin-bottom:4px"><b>ราคา/หน่วย:</b> ' + formatNumber(row.copyUnitPrice) + ' ฿</div>';
    }
    h += '<div style="font-size:12px">จำนวน: <input type="number" min="1" value="' + row.quantity + '" style="width:70px;text-align:center;padding:2px" onchange="_pqiSetField(' + i + ',\'quantity\',parseInt(this.value)||1)"></div>';
    h += '</div>';
  });
  h += '</div>';
  h += '<button class="btn bp" style="background:#22c55e" type="button" onclick="_pqiConfirmAdd()">✅ เพิ่มทั้งหมดเข้าใบเสนอราคา (' + _pqiRows.length + ' รายการ)</button>';
  zone.innerHTML = h;
}

function _pqiSetField(i, field, val) {
  if (!_pqiRows[i]) return;
  _pqiRows[i][field] = val;
  _pqiRenderReview();
}

function _pqiRemoveRow(i) {
  _pqiRows.splice(i, 1);
  _pqiRenderReview();
}

function _pqiConfirmAdd() {
  if (!_pqiRows.length) return;
  var added = 0;
  _pqiRows.forEach(function(row) {
    var matched = !!row.product;
    var name = matched && row.nameSource === 'system' ? row.product.name : row.copyName;
    var unitPrice = matched && row.priceSource === 'system' ? getModelPriceByLevelForQuote(row.product.name, selectedLevelForPrice) : row.copyUnitPrice;
    var qty = row.quantity || 1;
    var sku = matched ? (row.product.sku || row.sku) : row.sku;
    var cost = matched ? (row.product.cost || 0) : 0;

    var existing = quotationItems.find(function(qi) { return qi.sku && sku && qi.sku === sku; });
    if (existing) {
      existing.quantity += qty;
      existing.amount = existing.quantity * existing.unitPrice;
    } else {
      quotationItems.push({
        sku: sku,
        name: name,
        quantity: qty,
        unitPrice: unitPrice,
        amount: qty * unitPrice,
        cost: cost,
        priceLevel: matched && row.priceSource === 'system' ? selectedLevelForPrice : null,
        isOther: !matched
      });
    }
    added++;
  });
  _pqiRows = [];
  closeMForce();
  renderQuotationItemsTable();
  recalculateQuotationTotal();
  toast('➕ เพิ่ม ' + added + ' รายการจาก Paste');
}

// ================================================================
// QUICK PRICE ESTIMATOR — ดูยอดรวมคร่าวๆ ไม่ผูก Dealer ไม่ใช่ใบเสนอราคาจริง
// บันทึกชุดสินค้าที่ใช้บ่อยเป็น "Solution" เรียกซ้ำได้ (เก็บแค่ model+qty ราคาคำนวณสดเสมอ)
// ================================================================
var estimatorItems = [];
var estimatorLevel = 'RRP'; // ระดับราคา "ทั้งหมด" ของ Estimator — ค่าเริ่มต้นเหมือนเดิม (RRP) ไม่กระทบของเก่า
var _editingSolutionId = null; // ถ้าตั้งไว้ = กำลังแก้ไข Solution นี้ (บันทึกทับ)

// ตัวเลือกระดับราคาแบบเดียวกับที่ใช้ตอนสร้าง/แก้ใบเสนอราคาจริง (ดู levelOptions ใน showCreateQuotationModal)
function _estLevelOptionsHtml(selected) {
  var levels = [
    ['RRP', '💰 RRP (ราคาขายปลีก)'],
    ['S', '👑 S (Type 1)'],
    ['A', '⭐ A (Type 2)'],
    ['B', '📦 B (Type 3)'],
    ['Other', '🔄 Other (Type 4)']
  ];
  var h = '';
  levels.forEach(function(lv) { h += '<option value="' + lv[0] + '"' + (lv[0] === selected ? ' selected' : '') + '>' + lv[1] + '</option>'; });
  return h;
}

function getSolutionPresets() { return ST.getAll('solutionPresets'); }
function saveSolutionPresets(list) {
  localStorage.setItem('v7_solutionPresets', JSON.stringify(list));
  if (typeof syncToFirebase === 'function') syncToFirebase('solutionPresets', list);
}

function rQuoteEstimator(el) {
  document.getElementById('pgT').textContent = '💡 ประเมินราคาคร่าวๆ';
  estimatorItems = [];
  estimatorLevel = 'RRP';

  var html = '<div style="max-width:640px;margin:0 auto">';
  html += _qtTabsHtml('quoteEstimator');
  html += '<div style="font-size:11px;color:var(--text2);margin:8px 0 14px">⚡ เลือกสินค้าก่อนได้เลย ยังไม่ต้องผูก Dealer — เลือกระดับราคาได้เลยที่นี่ (ทั้งหมด หรือรายการ) หรือพร้อมแล้วกด "แปลงเป็นใบเสนอราคาจริง" ด้านล่างเพื่อผูก Dealer</div>';

  html += '<div id="estPresetZone"></div>';

  html += '<div class="fg" style="margin-bottom:10px"><label>💰 ระดับราคา (ใช้กับทุกรายการ)</label>' +
    '<select id="estLevelAll" class="fm-input" onchange="changeEstimatorGlobalLevel(this.value)">' + _estLevelOptionsHtml(estimatorLevel) + '</select></div>';

  html += '<div style="display:flex;gap:6px;margin-bottom:12px" id="estAddRow">';
  html += '<input type="text" id="estNewModel" list="estProdList" class="fm-input" placeholder="🔍 ค้นหาสินค้า..." style="flex:1" autocomplete="off">';
  html += '<datalist id="estProdList">' + getAllModelsWithPriceForQuote().map(function(p) { return '<option value="' + sanitize(p.name) + '">'; }).join('') + '</datalist>';
  html += '<input type="number" id="estNewQty" class="fm-input" value="1" min="1" style="width:70px;text-align:center">';
  html += '<button class="btn bp" onclick="addEstimatorItemFromInput()">➕ เพิ่ม</button>';
  html += '</div>';

  html += '<div id="estItemsZone"></div>';
  html += '<div id="estTotalZone"></div>';

  html += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:12px">';
  html += '<button class="btn bp" style="flex:1;background:#22c55e" onclick="showSaveSolutionM()">💾 บันทึกเป็น Solution</button>';
  html += '<button class="btn bo" style="flex:1" onclick="showSolutionManagerM()">📂 จัดการ Solution</button>';
  html += '<button class="btn bo" style="flex:1" onclick="estimatorItems=[];_editingSolutionId=null;renderEstimatorItemsTable();">🗑️ ล้างทั้งหมด</button>';
  html += '</div>';
  html += '<button class="btn bo" style="width:100%;margin-top:6px" onclick="copyEstimatorItemsList()">📋 ก็อปปี้รายการสินค้า (สำหรับ Project Pipeline)</button>';
  html += '<button class="btn bo" style="width:100%;margin-top:6px" onclick="showExportQTTemplateM(estimatorItems, \'QT-estimate\')" title="Export รายการสินค้าเป็นไฟล์ QT Template ของบริษัท สำหรับ import เข้าระบบ">📤 Export QT Template</button>';
  html += '<button class="btn bo" style="width:100%;margin-top:6px" onclick="estimatorToQuotation()">➡️ แปลงเป็นใบเสนอราคาจริง (ผูก Dealer)</button>';
  html += '</div>';

  el.innerHTML = html;
  renderEstimatorPresetChips();
  renderEstimatorItemsTable();
}

function renderEstimatorPresetChips() {
  var zone = document.getElementById('estPresetZone');
  if (!zone) return;
  var presets = getSolutionPresets();
  if (!presets.length) { zone.innerHTML = ''; return; }
  var h = '<div style="font-size:11px;color:var(--text2);margin-bottom:6px">📂 Solution ที่บันทึกไว้ (กดเพื่อโหลด)</div>';
  h += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px">';
  presets.forEach(function(p) {
    h += '<span style="display:inline-flex;align-items:center;gap:6px;background:var(--card);border:1px solid var(--border);border-radius:20px;padding:4px 6px 4px 12px">' +
      '<span style="cursor:pointer;font-size:12px" onclick="loadSolutionPreset(\'' + p.id + '\')">' + sanitize(p.name) + ' <span style="color:var(--text2)">(' + (p.items || []).length + ' รายการ)</span></span>' +
      '<button class="btn-xs btn-red" title="ลบ Solution นี้" onclick="deleteSolutionPreset(\'' + p.id + '\')">✕</button>' +
      '</span>';
  });
  h += '</div>';
  zone.innerHTML = h;
}

function renderEstimatorItemsTable() {
  var zone = document.getElementById('estItemsZone');
  if (!zone) return;
  if (!estimatorItems.length) {
    zone.innerHTML = '<div class="empty" style="padding:20px;text-align:center"><div class="icon">📦</div><p>ยังไม่มีสินค้า — ค้นหาแล้วกด ➕ เพิ่ม หรือโหลด Solution ที่บันทึกไว้</p></div>';
    recalcEstimatorTotal();
    return;
  }
  var h = '<div class="export-wrap" style="overflow-x:auto;margin-bottom:10px"><table class="export-table" style="width:100%">';
  h += '<thead><tr><th style="width:40px">#</th><th>สินค้า</th><th style="width:80px;text-align:center">จำนวน</th><th style="width:120px;text-align:right">ราคาต่อหน่วย</th><th style="width:120px;text-align:right">รวม</th><th style="width:40px"></th></tr></thead><tbody>';
  estimatorItems.forEach(function(item, i) {
    h += '<tr>';
    h += '<td class="pipe-row-num" style="text-align:center">' + (i + 1) + '</td>';
    h += '<td>' + sanitize(item.name) + '</td>';
    h += '<td style="text-align:center"><input type="number" value="' + (item.quantity || 1) + '" min="1" style="width:60px;text-align:center;padding:4px" onchange="updateEstimatorItemQty(' + i + ', this.value)"></td>';
    h += '<td style="text-align:right"><input type="text" inputmode="decimal" class="js-money" value="' + nmI(item.unitPrice || 0) + '" style="width:100px;text-align:right;padding:4px" onchange="updateEstimatorItemPrice(' + i + ', this.value)">' +
      '<div style="display:flex;gap:2px;justify-content:flex-end;margin-top:3px">' + _eiLevelChips(item, i) + '</div></td>';
    h += '<td style="text-align:right;font-weight:700;color:#22c55e">' + formatNumber(item.amount) + ' ฿</td>';
    h += '<td style="text-align:center"><button class="btn bsm bd" onclick="removeEstimatorItem(' + i + ')">🗑️</button></td>';
    h += '</tr>';
  });
  h += '</tbody></table></div>';
  zone.innerHTML = h;
  recalcEstimatorTotal();
}

function recalcEstimatorTotal() {
  var sub = estimatorItems.reduce(function(s, it) { return s + (Number(it.amount) || 0); }, 0);
  var vat = sub * 0.07;
  var zone = document.getElementById('estTotalZone');
  if (!zone) return;
  zone.innerHTML = '<div style="background:var(--card);border:1px solid var(--accent);border-radius:10px;padding:14px;text-align:center">' +
    '<div style="font-size:10px;color:var(--text2)">รวมประมาณ (ก่อน VAT)</div>' +
    '<div style="font-size:24px;font-weight:700;color:var(--accent)">' + formatNumber(sub) + ' ฿</div>' +
    '<div style="font-size:10px;color:var(--text2);margin-top:2px">รวม VAT 7%: ' + formatNumber(sub + vat) + ' ฿</div>' +
    '</div>';
}

function addEstimatorItemFromInput() {
  var modelInput = document.getElementById('estNewModel');
  var modelName = modelInput ? modelInput.value.trim() : '';
  var qty = parseInt(document.getElementById('estNewQty').value) || 1;
  if (!modelName) { toast('กรุณาเลือกสินค้า'); return; }

  var products = getAllModelsWithPriceForQuote();
  var product = products.find(function(p) { return p.name === modelName; });
  if (!product) { toast('ไม่พบสินค้าในระบบ'); return; }

  var unitPrice = getModelPriceByLevelForQuote(modelName, estimatorLevel);

  var existing = estimatorItems.find(function(it) { return it.name === modelName; });
  if (existing) {
    existing.quantity += qty;
    if (existing.priceLevel && unitPrice > 0) { // ไม่เขียนทับด้วย 0 — คงราคาเดิมไว้ถ้าหาราคาใหม่ไม่ได้ (เหมือน addQuotationItemFromInput)
      existing.unitPrice = unitPrice;
      existing.priceLevel = estimatorLevel;
    }
    existing.amount = existing.quantity * existing.unitPrice;
  } else {
    estimatorItems.push({ sku: product.sku || '', name: modelName, quantity: qty, unitPrice: unitPrice, amount: qty * unitPrice, priceLevel: estimatorLevel });
  }

  modelInput.value = '';
  document.getElementById('estNewQty').value = '1';
  renderEstimatorItemsTable();
}

function updateEstimatorItemQty(idx, qty) {
  qty = parseInt(qty) || 1;
  if (qty < 1) qty = 1;
  estimatorItems[idx].quantity = qty;
  estimatorItems[idx].amount = qty * (estimatorItems[idx].unitPrice || 0);
  renderEstimatorItemsTable();
}

function updateEstimatorItemPrice(idx, price) {
  price = parseNum(price);
  estimatorItems[idx].unitPrice = price;
  estimatorItems[idx].amount = (estimatorItems[idx].quantity || 1) * price;
  estimatorItems[idx].priceLevel = null; // แก้ราคาเองมือ ไม่ผูกกับ Level ไหนแล้ว (ป้าย Level จะไม่ highlight) — เหมือน updateQuotationItemPrice
  renderEstimatorItemsTable();
}

function removeEstimatorItem(idx) {
  estimatorItems.splice(idx, 1);
  renderEstimatorItemsTable();
}

// ก็อปปี้รายชื่อสินค้าใน Estimator เป็นข้อความบรรทัดเดียว (ชื่อ + " xN" ถ้าจำนวน > 1, คั่นด้วยจุลภาค)
// ไว้ไปวางในช่อง "ข้อมูลสินค้า" ตอนสร้างโปรเจกต์ใน Google Sheet Project Pipeline — ไม่มีราคา
function copyEstimatorItemsList() {
  if (!estimatorItems.length) { toast('⚠️ ยังไม่มีสินค้าในรายการ'); return; }
  var text = estimatorItems.map(function(it) {
    var qty = Number(it.quantity) || 1;
    return it.name + (qty > 1 ? ' x' + qty : '');
  }).join(', ');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function() { toast('📋 คัดลอกรายการสินค้าแล้ว — ไปวางใน Project Pipeline ได้เลย'); }).catch(function() { toast('❌ คัดลอกไม่สำเร็จ'); });
  } else {
    toast('❌ เบราว์เซอร์ไม่รองรับการคัดลอก');
  }
}

// ป้าย/ปุ่ม Level ต่อรายการใน Estimator (เหมือน _qiLevelChips ของใบเสนอราคาจริง) — เลือกเลเวลรายการนี้
// รายการเดียว override ระดับราคา "ทั้งหมด" (estimatorLevel) ได้ ปุ่มที่ตรงกับ item.priceLevel จะ highlight
// สีแดงถ้าไม่ตรงกับ estimatorLevel ปัจจุบัน (เตือนว่าราคานี้ไม่ได้มาจากระดับที่เลือกไว้ตอนนี้)
function _eiLevelChips(item, idx) {
  var levels = ['RRP', 'S', 'A', 'B', 'Other'];
  var itemLevel = item.priceLevel || null;
  var html = '';
  levels.forEach(function(lv) {
    var isActive = itemLevel === lv;
    var isMismatch = isActive && lv !== estimatorLevel;
    var style;
    if (isMismatch) style = 'border:1px solid #ef4444;background:#7f1d1d;color:#fca5a5';
    else if (isActive) style = 'border:1px solid var(--accent);background:var(--accent-light);color:var(--accent)';
    else style = 'border:1px solid var(--border);background:transparent;color:var(--text2)';
    html += '<button type="button" title="ตั้งราคารายการนี้ตาม Level ' + lv + '" style="padding:1px 5px;font-size:9px;border-radius:4px;cursor:pointer;line-height:1.6;' + style + '" onclick="_eiSetItemLevel(' + idx + ',\'' + lv + '\')">' + lv + '</button>';
  });
  return html;
}

function _eiSetItemLevel(idx, level) {
  var item = estimatorItems[idx];
  if (!item) return;
  var newPrice = getModelPriceByLevelForQuote(item.name, level);
  if (newPrice > 0) {
    item.unitPrice = newPrice;
    item.amount = (Number(item.quantity) || 1) * newPrice;
  }
  item.priceLevel = level;
  renderEstimatorItemsTable();
}

// เปลี่ยนระดับราคา "ทั้งหมด" — re-price ทุกรายการที่ยังผูกกับ Level อยู่ (ไม่แตะรายการที่เคยแก้ราคาเองมือ
// priceLevel เป็น null — เหมือนตอนเพิ่มสินค้าซ้ำ กันราคาค้างแบบไม่ได้ตั้งใจ)
function changeEstimatorGlobalLevel(level) {
  estimatorLevel = level;
  estimatorItems.forEach(function(item) {
    if (!item.priceLevel) return;
    var newPrice = getModelPriceByLevelForQuote(item.name, level);
    if (newPrice > 0) {
      item.unitPrice = newPrice;
      item.amount = (Number(item.quantity) || 1) * newPrice;
    }
    item.priceLevel = level;
  });
  renderEstimatorItemsTable();
}

// โหลด Solution ที่บันทึกไว้ — ดึงแค่ model+qty+level แล้วคำนวณราคาสดจากสินค้าปัจจุบันเสมอ (ไม่ใช้ราคาแช่แข็งตอนบันทึก)
// level เก่าที่บันทึกไม่มี field นี้ (ก่อนรองรับเลือกเลเวล) ถือเป็น RRP เหมือนพฤติกรรมเดิม
function loadSolutionPreset(presetId) {
  var preset = getSolutionPresets().find(function(p) { return p.id === presetId; });
  if (!preset) return;
  estimatorItems = (preset.items || []).map(function(it) {
    var level = it.level || 'RRP';
    var unitPrice = getModelPriceByLevelForQuote(it.name, level);
    return { sku: it.sku || '', name: it.name, quantity: it.quantity || 1, unitPrice: unitPrice, amount: (it.quantity || 1) * unitPrice, priceLevel: level };
  });
  renderEstimatorItemsTable();
  toast('📂 โหลด "' + preset.name + '" แล้ว');
}

// chip "Solution ที่บันทึกไว้" ในใบเสนอราคาจริง — กดทีเดียวเพิ่มหลายรายการพร้อมราคาตาม Level ของใบนี้ (ไม่ใช่ราคา RRP แช่แข็งแบบ Estimator)
function renderQuoteSolutionChips() {
  var zone = document.getElementById('quoteSolutionChipZone');
  if (!zone) return;
  var presets = getSolutionPresets();
  if (!presets.length) { zone.innerHTML = ''; return; }
  var h = '<div style="font-size:11px;color:var(--text2);margin-bottom:6px">📂 Solution ที่บันทึกไว้ (กดเพื่อเพิ่มเข้าใบเสนอราคา) · <a href="#" onclick="showSolutionManagerM();return false" style="color:var(--accent)">⚙️ จัดการ</a></div>';
  h += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px">';
  presets.forEach(function(p) {
    h += '<span style="display:inline-flex;align-items:center;cursor:pointer;background:var(--card);border:1px solid var(--border);border-radius:20px;padding:4px 12px;font-size:12px" onclick="loadSolutionPresetIntoQuotation(\'' + p.id + '\')">' +
      sanitize(p.name) + ' <span style="color:var(--text2);margin-left:4px">(' + (p.items || []).length + ' รายการ)</span></span>';
  });
  h += '</div>';
  zone.innerHTML = h;
}

function loadSolutionPresetIntoQuotation(presetId) {
  var preset = getSolutionPresets().find(function(p) { return p.id === presetId; });
  if (!preset) return;
  (preset.items || []).forEach(function(it) {
    var unitPrice = getModelPriceByLevelForQuote(it.name, selectedLevelForPrice);
    var existing = quotationItems.find(function(qi) { return qi.name === it.name; });
    if (existing) {
      existing.quantity += (it.quantity || 1);
      existing.amount = existing.quantity * existing.unitPrice;
    } else {
      quotationItems.push({ sku: it.sku || '', name: it.name, quantity: it.quantity || 1, unitPrice: unitPrice, amount: (it.quantity || 1) * unitPrice });
    }
  });
  renderQuotationItemsTable();
  recalculateQuotationTotal();
  toast('📂 เพิ่ม "' + preset.name + '" แล้ว');
}

function showSaveSolutionM() {
  if (!estimatorItems.length) { toast('⚠️ ยังไม่มีสินค้าให้บันทึก'); return; }
  var editing = _editingSolutionId ? getSolutionPresets().filter(function(p){ return p.id === _editingSolutionId; })[0] : null;
  var h = '<div style="max-width:360px">' +
    (editing ? '<div class="hint" style="background:#f59e0b18;border:1px solid #f59e0b40;border-radius:6px;padding:6px 10px;margin-bottom:8px">📝 กำลังแก้ไข Solution เดิม — บันทึกแล้วจะทับของเดิม</div>' : '') +
    '<div class="fg"><label>📝 ชื่อ Solution</label><input type="text" id="estSolName" class="fm-input" value="' + sanitize(editing ? editing.name : '') + '" placeholder="เช่น ชุดทำแผนที่"></div>' +
    '<div class="hint">เก็บแค่รายการสินค้า+จำนวน ไม่เก็บราคา (ราคาจะคำนวณสดทุกครั้งที่โหลด)</div>' +
    '<div class="fm-actions"><button class="btn bp" onclick="saveSolutionPreset()">💾 บันทึก' + (editing ? 'ทับ' : '') + '</button><button class="btn" onclick="closeM()">ยกเลิก</button></div>' +
    '</div>';
  openM(editing ? '📝 แก้ไข Solution' : '💾 บันทึกเป็น Solution', h);
}

function saveSolutionPreset() {
  var name = (document.getElementById('estSolName').value || '').trim();
  if (!name) { toast('กรุณาใส่ชื่อ Solution'); return; }
  var presets = getSolutionPresets();
  var items = estimatorItems.map(function(it) { return { name: it.name, sku: it.sku || '', quantity: it.quantity, level: it.priceLevel || null }; });
  if (_editingSolutionId) {
    var p = presets.filter(function(x){ return x.id === _editingSolutionId; })[0];
    if (p) { p.name = name; p.items = items; p.updatedAt = new Date().toISOString(); }
    _editingSolutionId = null;
  } else {
    presets.push({ id: 'sol_' + Date.now(), name: name, items: items, createdAt: new Date().toISOString() });
  }
  saveSolutionPresets(presets);
  closeMForce();
  toast('💾 บันทึก Solution "' + name + '" แล้ว');
  renderEstimatorPresetChips();
}

function deleteSolutionPreset(presetId, fromManager) {
  if (!confirm('🗑️ ลบ Solution นี้?')) return;
  var presets = getSolutionPresets().filter(function(p) { return p.id !== presetId; });
  saveSolutionPresets(presets);
  if (_editingSolutionId === presetId) _editingSolutionId = null;
  if (typeof renderEstimatorPresetChips === 'function') renderEstimatorPresetChips();
  if (fromManager) showSolutionManagerM();
}

// ตารางจัดการ Solution — ดูรายละเอียด + เปลี่ยนชื่อ + แก้รายการ + ลบ
function showSolutionManagerM() {
  var presets = getSolutionPresets();
  var h = '<div style="max-width:640px">';
  if (!presets.length) {
    h += '<div class="hint" style="padding:20px;text-align:center">ยังไม่มี Solution — เพิ่มสินค้าในตารางด้านล่างแล้วกด "💾 บันทึกเป็น Solution"</div>';
  } else {
    h += '<div class="export-wrap" style="overflow-x:auto"><table class="export-table" style="width:100%;font-size:12px"><thead><tr>' +
      '<th>#</th><th>ชื่อ Solution</th><th>รายการสินค้า</th><th style="text-align:center;white-space:nowrap">จัดการ</th></tr></thead><tbody>';
    presets.forEach(function(p, i) {
      var itemsTxt = (p.items || []).map(function(it) { return sanitize(it.name) + ' <span style="color:var(--text2)">×' + (it.quantity || 1) + '</span>'; }).join('<br>');
      h += '<tr>' +
        '<td>' + (i + 1) + '</td>' +
        '<td style="font-weight:600">' + sanitize(p.name) + '<div style="font-size:10px;color:var(--text2)">' + (p.items || []).length + ' รายการ</div></td>' +
        '<td style="font-size:11px">' + (itemsTxt || '<span style="color:var(--text2)">-</span>') + '</td>' +
        '<td style="text-align:center;white-space:nowrap">' +
          '<button class="btn bsm bo" onclick="renameSolutionPreset(\'' + p.id + '\')" title="เปลี่ยนชื่อ">✏️</button> ' +
          '<button class="btn bsm bo" onclick="editSolutionPreset(\'' + p.id + '\')" title="แก้ไขรายการสินค้า">📝</button> ' +
          '<button class="btn bsm bo" onclick="loadSolutionPreset(\'' + p.id + '\');closeM()" title="โหลดไป Estimator">📂</button> ' +
          '<button class="btn bsm bd" onclick="deleteSolutionPreset(\'' + p.id + '\',true)" title="ลบ">🗑️</button>' +
        '</td></tr>';
    });
    h += '</tbody></table></div>';
  }
  h += '<div class="fm-actions" style="margin-top:12px"><button class="btn" onclick="closeM()">ปิด</button></div></div>';
  openM('📂 จัดการ Solution', h);
}

function renameSolutionPreset(id) {
  var presets = getSolutionPresets();
  var p = presets.filter(function(x){ return x.id === id; })[0];
  if (!p) return;
  var name = prompt('เปลี่ยนชื่อ Solution:', p.name);
  if (name === null) return;
  name = name.trim();
  if (!name) { toast('ชื่อว่างไม่ได้'); return; }
  p.name = name;
  p.updatedAt = new Date().toISOString();
  saveSolutionPresets(presets);
  showSolutionManagerM();
  if (typeof renderEstimatorPresetChips === 'function') renderEstimatorPresetChips();
  toast('✏️ เปลี่ยนชื่อแล้ว');
}

// แก้ไขรายการสินค้า: โหลดเข้า Estimator + ตั้งโหมดแก้ไข (บันทึกครั้งถัดไปจะทับ)
function editSolutionPreset(id) {
  loadSolutionPreset(id);
  _editingSolutionId = id;
  closeM();
  toast('📝 แก้รายการในตารางได้เลย แล้วกด "💾 บันทึกเป็น Solution" เพื่อบันทึกทับ');
}

// ส่งรายการที่ประเมินไว้ไปสร้างใบเสนอราคาจริง — เปิด modal สร้างใบเสนอราคาเดิม แล้วฝัง items
// ผ่าน window._pendingEstimatorItems ให้ createNewQuotation() อ่านไปเติมให้หลังสร้างใบเสร็จ
function estimatorToQuotation() {
  if (!estimatorItems.length) { toast('⚠️ ยังไม่มีสินค้าให้แปลง'); return; }
  window._pendingEstimatorItems = JSON.parse(JSON.stringify(estimatorItems));
  showCreateQuotationModal();
}

// ================================================================
// RENDER QUOTATION LIST PAGE (HOME)
// ================================================================

function rQuotationV2(el) {
  document.getElementById('pgT').textContent = '💰 Quotation Tracker';
  
  // ✅ โหลดข้อมูลทุกครั้งที่เปิดหน้า
  try {
    quotations = JSON.parse(localStorage.getItem('v7_quotations_v2') || '[]');
  } catch(e) {
    quotations = [];
  }
  
  var dealers = ST.getAll('dealers');
  var dealerMap = {};
  for (var i = 0; i < dealers.length; i++) {
    dealerMap[dealers[i].id] = dealers[i];
  }
  
  var html = _qtTabsHtml('quotationV2');

  // Header with create button
  html += '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:8px">';
  html += '<h2 style="font-size:1rem;margin:0">📋 รายการใบเสนอราคา</h2>';
  html += '<div style="display:flex;gap:8px">';
  html += '<button class="btn bp" onclick="showCreateQuotationModal()" style="background:#22c55e">➕ สร้างใบเสนอราคา</button>';
  html += '<button class="btn bo" onclick="go(\'quoteEstimator\')" title="เลือกสินค้าก่อน ค่อยผูก Dealer/ระดับราคาทีหลัง">⚡ Quick Quotation</button>';
  html += '</div>';
  html += '</div>';
  
  // Filter + sort + view toggle
  html += '<div class="card" style="padding:12px;margin-bottom:12px">';
  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">';
  html += '<div class="fg" style="flex:2"><label>🔍 ค้นหา</label><input type="text" id="quoteSearchInput" class="fm-input" placeholder="เลขที่ / โครงการ / PO / SO / Dealer" oninput="filterQuoteList()"></div>';
  html += '<div class="fg" style="flex:1"><label>🏪 Dealer</label><select id="quoteDealerFilter" class="fm-input" onchange="filterQuoteList()"><option value="all">ทั้งหมด</option>' + dealers.map(function(d) { return '<option value="' + d.id + '">' + sanitize(d.name) + '</option>'; }).join('') + '</select></div>';
  html += '<div class="fg" style="flex:1"><label>📊 สถานะ</label><select id="quoteStatusFilter" class="fm-input" onchange="filterQuoteList()"><option value="all">ทั้งหมด</option>' + quoteStatusList.map(function(s) { return '<option value="' + s + '">' + quoteStatusLabels[s] + '</option>'; }).join('') + '</select></div>';
  html += '<div class="fg" style="flex:1"><label>⇅ เรียง</label><select id="quoteSortSel" class="fm-input" onchange="quoteSort=this.value;filterQuoteList()">' +
    '<option value="date_desc"' + (quoteSort==='date_desc'?' selected':'') + '>วันที่ ใหม่สุด</option>' +
    '<option value="date_asc"' + (quoteSort==='date_asc'?' selected':'') + '>วันที่ เก่าสุด</option>' +
    '<option value="amount_desc"' + (quoteSort==='amount_desc'?' selected':'') + '>มูลค่า มากสุด</option>' +
    '<option value="amount_asc"' + (quoteSort==='amount_asc'?' selected':'') + '>มูลค่า น้อยสุด</option>' +
    '<option value="quoteno"' + (quoteSort==='quoteno'?' selected':'') + '>เลขที่</option>' +
    '</select></div>';
  html += '<div class="fg" style="flex:0.5"><label>&nbsp;</label><button class="btn bo" style="width:100%" onclick="resetQuoteFilters()">✖️ ล้าง</button></div>';
  html += '</div></div>';

  html += '<div style="display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap">';
  html += '<div style="display:inline-flex;border:1px solid var(--border);border-radius:8px;overflow:hidden">';
  html += '<button id="btnQuoteCard" class="btn bsm' + (quoteViewMode==='card'?' bp':'') + '" style="border-radius:0" onclick="setQuoteView(\'card\')">🗂️ Card</button>';
  html += '<button id="btnQuoteTable" class="btn bsm' + (quoteViewMode==='table'?' bp':'') + '" style="border-radius:0" onclick="setQuoteView(\'table\')">📋 Table</button>';
  html += '</div>';
  html += '<button class="btn bsm ' + (quoteSelectMode?'bd':'bo') + '" onclick="toggleQuoteSelectMode()">☑️ ' + (quoteSelectMode?'ยกเลิก':'เลือก') + '</button>';
  html += '<button class="btn bsm bo" onclick="exportQuotationTable()">📥 Export Excel</button>';
  html += '</div>';

  html += '<div id="quoteViewContainer"></div>';
  el.innerHTML = html;
  refreshQuoteView();

  // Deep link จาก task.links (ดู openTaskLink ใน utils.js) — เปิดใบเสนอราคานี้ต่อทันทีหลัง render เสร็จ
  if (S.focusQuoteId) {
    var _fq = S.focusQuoteId;
    S.focusQuoteId = null;
    setTimeout(function() { editQuotation(_fq); }, 0);
  }
}

// กรอง + เรียง ตาม input ปัจจุบัน — ใช้ร่วมทั้ง Card และ Table
function _quoteFilteredSorted() {
  var search = (document.getElementById('quoteSearchInput')?.value || '').toLowerCase();
  var dealerFilter = document.getElementById('quoteDealerFilter')?.value || 'all';
  var statusFilter = document.getElementById('quoteStatusFilter')?.value || 'all';
  var list = quotations.filter(function(q) {
    if (search) {
      var hay = [(q.quoteNo||''), (q.projectName||''), (q.poNo||''), (q.soNo||''), (q.invoiceNo||''), (q.dealerName||'')].join(' ').toLowerCase();
      if (hay.indexOf(search) === -1) return false;
    }
    if (dealerFilter !== 'all' && q.dealerId !== dealerFilter) return false;
    if (statusFilter !== 'all' && q.status !== statusFilter) return false;
    return true;
  });
  list.sort(function(a, b) {
    if (quoteSort === 'amount_desc') return (Number(b.totalAmount)||0) - (Number(a.totalAmount)||0);
    if (quoteSort === 'amount_asc')  return (Number(a.totalAmount)||0) - (Number(b.totalAmount)||0);
    if (quoteSort === 'quoteno')     return (a.quoteNo||'').localeCompare(b.quoteNo||'');
    var da = a.validFrom || (a.createdAt||'').split('T')[0] || '', db = b.validFrom || (b.createdAt||'').split('T')[0] || '';
    return quoteSort === 'date_asc' ? da.localeCompare(db) : db.localeCompare(da);
  });
  return list;
}

function setQuoteView(mode) {
  quoteViewMode = mode;
  localStorage.setItem('quoteViewMode', mode);
  var bc = document.getElementById('btnQuoteCard'), bt = document.getElementById('btnQuoteTable');
  if (bc) bc.className = 'btn bsm' + (mode==='card'?' bp':'');
  if (bt) bt.className = 'btn bsm' + (mode==='table'?' bp':'');
  refreshQuoteView();
}

function refreshQuoteView() {
  var cont = document.getElementById('quoteViewContainer');
  if (!cont) return;
  var list = _quoteFilteredSorted();
  _quoteVisibleIds = list.map(function(q) { return q.id; });
  if (!list.length) {
    cont.innerHTML = '<div class="empty-state" style="text-align:center;padding:40px"><div class="empty-state-icon" style="font-size:48px">💰</div><p>ไม่พบใบเสนอราคา</p></div>';
    return;
  }
  var html = quoteViewMode === 'table' ? renderQuoteTableHTML(list) : renderQuoteCardsHTML(list);
  if (quoteSelectMode) {
    var selCnt = Object.keys(quoteSelected).length;
    html += '<div id="quoteSelBar" class="sel-bar" style="background:var(--card);border-top:2px solid var(--accent);padding:10px 14px;margin-top:12px;border-radius:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">' +
      '<span id="quoteSelCount" style="font-size:13px;font-weight:600;min-width:80px">' + selCnt + ' รายการที่เลือก</span>' +
      '<button class="btn bo bsm" onclick="toggleQuoteSelectAll(true)">เลือกทั้งหมด (' + _quoteVisibleIds.length + ')</button>' +
      '<button class="btn bo bsm" onclick="toggleQuoteSelectAll(false)">ยกเลิกเลือก</button>' +
      (function() {
        var opts = quoteStatusList.map(function(k) { return '<option value="' + k + '">' + quoteStatusLabels[k] + '</option>'; }).join('');
        return '<select id="quoteSelStatusSel" ' + (!selCnt ? 'disabled' : '') + ' style="font-size:12px;min-width:130px"><option value="">✏️ เปลี่ยนสถานะ...</option>' + opts + '</select>' +
          '<button class="btn bo bsm" id="quoteSelStatusBtn" ' + (!selCnt ? 'disabled' : '') + ' onclick="bulkChangeQuoteStatus()">ยืนยัน</button>';
      })() +
      '<button class="btn bo bsm" id="quoteSelExportBtn" ' + (!selCnt ? 'disabled' : '') + ' onclick="bulkExportQuotesSelected()">📥 Export ที่เลือก</button>' +
      '<button class="btn bd" id="quoteSelDelBtn" ' + (!selCnt ? 'disabled' : '') + ' onclick="bulkDeleteQuotes()">🗑️ ลบที่เลือก (' + selCnt + ')</button>' +
      '</div>';
  }
  cont.innerHTML = html;
}

function toggleQuoteSelectMode() {
  quoteSelectMode = !quoteSelectMode;
  quoteSelected = {};
  render();
}

function toggleQuoteSelect(id) {
  if (quoteSelected[id]) delete quoteSelected[id];
  else quoteSelected[id] = true;
  var cb = document.getElementById('quoteChk_' + id);
  if (cb) cb.checked = !!quoteSelected[id];
  var cnt = Object.keys(quoteSelected).length;
  _quoteSelBarUpdate(cnt);
  var allCb = document.getElementById('quoteSelAll');
  if (allCb) allCb.checked = cnt === _quoteVisibleIds.length && cnt > 0;
}

function toggleQuoteSelectAll(selectAll) {
  quoteSelected = {};
  if (selectAll) _quoteVisibleIds.forEach(function(id) { quoteSelected[id] = true; });
  _quoteVisibleIds.forEach(function(id) {
    var cb = document.getElementById('quoteChk_' + id);
    if (cb) cb.checked = !!quoteSelected[id];
  });
  _quoteSelBarUpdate(Object.keys(quoteSelected).length);
}

function _quoteSelBarUpdate(cnt) {
  var countEl = document.getElementById('quoteSelCount');
  if (countEl) countEl.textContent = cnt + ' รายการที่เลือก';
  var delBtn = document.getElementById('quoteSelDelBtn');
  if (delBtn) { delBtn.disabled = !cnt; delBtn.textContent = '🗑️ ลบที่เลือก (' + cnt + ')'; }
  var exportBtn = document.getElementById('quoteSelExportBtn');
  if (exportBtn) exportBtn.disabled = !cnt;
  var statusSel = document.getElementById('quoteSelStatusSel');
  if (statusSel) statusSel.disabled = !cnt;
  var statusBtn = document.getElementById('quoteSelStatusBtn');
  if (statusBtn) statusBtn.disabled = !cnt;
}

function bulkDeleteQuotes() {
  var ids = Object.keys(quoteSelected);
  if (!ids.length) return;
  if (!confirm('ลบ ' + ids.length + ' ใบเสนอราคาที่เลือก?\nไม่สามารถกู้คืนได้')) return;
  quotations = quotations.filter(function(q) { return ids.indexOf(q.id) === -1; });
  localStorage.setItem('v7_quotations_v2', JSON.stringify(quotations));
  // ลบออกจาก Firestore ด้วย (ทีละ doc ตาม id) — แค่เขียนทับ localStorage เฉยๆ ไม่พอ เพราะ doc ของใบที่ลบ
  // จะยังอยู่บน Firestore แล้วโดน listener (initFirebaseListeners) ดึงกลับมาเขียนทับ localStorage ทีหลัง
  // กลายเป็นใบที่ลบไปแล้ว "ฟื้นคืนชีพ" เองตอนรีเฟรช/เปิดเครื่องใหม่
  if (typeof getCollectionRef === 'function' && typeof db !== 'undefined') {
    var ref = getCollectionRef('quotations_v2');
    if (ref) {
      var batch = db.batch();
      ids.forEach(function(id) { batch.delete(ref.doc(id)); });
      batch.commit().catch(function(e) { console.warn('bulkDeleteQuotes Firebase error:', e); });
    }
  }
  quoteSelected = {};
  quoteSelectMode = false;
  toast('🗑️ ลบแล้ว ' + ids.length + ' รายการ');
  render();
}
// เปลี่ยนสถานะทีเดียวหลายใบ + Export ที่เลือก — เจอจากการสแกน UX 2026-08-23 ว่า Quotation มีแค่ "ลบ" อย่างเดียว
// ต่างจาก Pipeline ที่มีครบ ใช้ _saveQuotationsV2() (ตัวเดียวกับที่จุดแก้ไขทีละใบใช้อยู่แล้ว) กันเขียนตรง
// localStorage เฉยๆ แบบ bulkDeleteQuotes ด้านบนที่ไม่ sync ขึ้น Firebase เลย (ของเดิม ไม่ใช่จุดนี้แก้)
function bulkChangeQuoteStatus() {
  var sel = document.getElementById('quoteSelStatusSel');
  var statusId = sel ? sel.value : '';
  if (!statusId) { toast('⚠️ เลือกสถานะก่อน'); return; }
  var ids = Object.keys(quoteSelected);
  if (!ids.length) return;
  if (!confirm('เปลี่ยนสถานะ ' + ids.length + ' รายการ เป็น "' + quoteStatusLabels[statusId] + '"?')) return;
  quotations.forEach(function(q) { if (quoteSelected[q.id]) q.status = statusId; });
  _saveQuotationsV2();
  toast('✏️ เปลี่ยนสถานะแล้ว ' + ids.length + ' รายการ');
  render();
}
function bulkExportQuotesSelected() {
  ensureXLSX().then(function() {
    _bulkExportQuotesSelected_impl();
  }).catch(function(e) {
    if (typeof toast === 'function') toast('⚠️ โหลดไลบรารีไม่สำเร็จ: ' + (e && e.message || e), true);
  });
}

function _bulkExportQuotesSelected_impl() {
  var ids = Object.keys(quoteSelected);
  if (!ids.length) return;
  var list = quotations.filter(function(q) { return quoteSelected[q.id]; });
  var headers = ['เลขที่', 'โครงการ', 'Dealer', 'สถานะ', 'มูลค่า', 'วันที่'];
  var rows = [headers].concat(list.map(function(q) {
    return [q.quoteNo || '', q.projectName || '', q.dealerName || '', quoteStatusLabels[q.status] || q.status || '', q.totalAmount || 0, q.validFrom || ''];
  }));
  var wb = XLSX.utils.book_new();
  var ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 16 }, { wch: 28 }, { wch: 24 }, { wch: 14 }, { wch: 14 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Quotations');
  XLSX.writeFile(wb, 'quotations-selected-' + _td() + '.xlsx');
  toast('📥 Export ' + list.length + ' รายการที่เลือก');
}

function renderQuoteCardsHTML(list) {
  var dealers = ST.getAll('dealers'), dealerMap = {};
  dealers.forEach(function(d) { dealerMap[d.id] = d; });
  var html = '<div class="quote-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px">';
  list.forEach(function(q) {
    var dealer = dealerMap[q.dealerId] || { name: q.dealerName || '-' };
    var statusColor = quoteStatusColors[q.status] || '#64748b';
    var statusLabel = quoteStatusLabels[q.status] || q.status;
    var cardClick = quoteSelectMode ? "toggleQuoteSelect('" + q.id + "')" : "editQuotation('" + q.id + "')";
    html += '<div class="quote-card" style="position:relative;background:var(--card);border:1px solid ' + (quoteSelected[q.id] ? 'var(--accent)' : 'var(--border)') + ';border-radius:16px;padding:16px;cursor:pointer" onclick="' + cardClick + '">';
    if (quoteSelectMode) html += '<input type="checkbox" id="quoteChk_' + q.id + '" ' + (quoteSelected[q.id] ? 'checked' : '') + ' onclick="event.stopPropagation();toggleQuoteSelect(\'' + q.id + '\')" style="position:absolute;top:12px;right:12px;width:18px;height:18px">';
    html += '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px">';
    html += '<div><div style="font-weight:800;font-size:16px;color:var(--accent)">' + qcopyHtml(q.quoteNo) + (q.revisionNum ? ' <span class="tag" style="font-size:9px;background:var(--accent-light);color:var(--accent);border:1px solid var(--accent)">rev ' + q.revisionNum + '</span>' : '') + '</div>';
    html += '<div style="font-size:12px;color:var(--text2);margin-top:2px">' + sanitize(dealer.name) + '</div></div>';
    html += '<span class="tag" style="background:' + statusColor + '20;color:' + statusColor + ';border:1px solid ' + statusColor + '40">' + statusLabel + '</span>';
    html += '</div>';
    if (q.projectName) html += '<div style="font-size:12px;color:var(--text2);margin-bottom:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">🏗️ ' + sanitize(q.projectName) + '</div>';
    html += '<div style="display:flex;justify-content:space-between;margin-bottom:12px">';
    html += '<div><div style="font-size:11px;color:var(--text2)">วันที่</div><div style="font-size:13px">' + (q.validFrom || '-') + '</div></div>';
    html += '<div><div style="font-size:11px;color:var(--text2)">หมดอายุ</div><div style="font-size:13px">' + (q.validTo || '-') + '</div></div>';
    html += '<div><div style="font-size:11px;color:var(--text2)">มูลค่า</div><div style="font-size:16px;font-weight:800;color:#22c55e">' + formatNumber(q.totalAmount) + ' ฿</div></div>';
    html += '</div>';
    html += '<div style="display:flex;gap:6px;border-top:1px solid var(--border);padding-top:12px">';
    html += '<button class="btn bsm bo" onclick="event.stopPropagation();editQuotation(\'' + q.id + '\')">✏️ แก้ไข</button>';
    html += '<button class="btn bsm bo" onclick="event.stopPropagation();previewQuotation(\'' + q.id + '\')">👁️ Preview</button>';
    html += '<button class="btn bsm bs" onclick="event.stopPropagation();exportQuotationToPDF(\'' + q.id + '\')">📎 PDF</button>';
    html += '</div></div>';
  });
  html += '</div>';
  return html;
}

// สรุปรายการสินค้าแบบย่อ เช่น "M4E ×17, Terra +2 (4)"
function _quoteItemsSummary(items) {
  items = items || [];
  if (!items.length) return '<span style="color:var(--text2)">-</span>';
  var first = items[0];
  var s = sanitize((first.name || '').substr(0, 18)) + ' ×' + (Number(first.quantity) || 1);
  if (items.length > 1) s += ', +' + (items.length - 1);
  return s + ' <span style="color:var(--text2)">(' + items.length + ')</span>';
}

// รายชื่อสินค้าเต็มๆ ทุกรายการ (ไม่ตัด) ไว้ใช้เป็น title= tooltip — ต่างจาก _quoteItemsSummary ที่ตัดสั้น
// ไว้แสดงในตารางเท่านั้น
function _quoteItemsSummaryFull(items) {
  items = items || [];
  if (!items.length) return '';
  return items.map(function(it) { return (it.name || '') + ' x' + (Number(it.quantity) || 1); }).join(', ');
}

function renderQuoteTableHTML(list) {
  var sumAmount = 0;
  list.forEach(function(q) { sumAmount += Number(q.totalAmount) || 0; });
  var h = '<div class="export-wrap" style="overflow-x:auto;border:1px solid var(--border);border-radius:12px"><table class="export-table" style="width:100%;font-size:12px;white-space:nowrap">';
  h += '<thead><tr>' +
    (quoteSelectMode ? '<th style="width:32px;text-align:center"><input type="checkbox" id="quoteSelAll" title="เลือกทั้งหมด" onclick="toggleQuoteSelectAll(this.checked)"></th>' : '') +
    '<th>#</th><th>วันที่</th><th>เลขใบเสนอราคา</th><th>ชื่อโครงการ</th><th>Dealer</th><th>PO</th><th>รายการสินค้า</th>' +
    '<th style="text-align:right">มูลค่า</th><th>SO</th><th>Invoice</th><th>สถานะ</th></tr></thead><tbody>';
  list.forEach(function(q, i) {
    var statusColor = quoteStatusColors[q.status] || '#64748b';
    var statusLabel = quoteStatusLabels[q.status] || q.status;
    h += '<tr>';
    if (quoteSelectMode) h += '<td style="text-align:center" onclick="toggleQuoteSelect(\'' + q.id + '\')"><input type="checkbox" id="quoteChk_' + q.id + '" ' + (quoteSelected[q.id] ? 'checked' : '') + ' onclick="event.stopPropagation();toggleQuoteSelect(\'' + q.id + '\')"></td>';
    h += '<td style="color:var(--text2)">' + (i + 1) + '</td>';
    h += '<td>' + (q.validFrom || '-') + '</td>';
    h += '<td style="color:var(--accent);font-weight:600;cursor:pointer" onclick="editQuotation(\'' + q.id + '\')">' + qcopyHtml(q.quoteNo || '-') + (q.revisionNum ? ' <span class="tag" style="font-size:9px;background:var(--accent-light);color:var(--accent);border:1px solid var(--accent)">rev ' + q.revisionNum + '</span>' : '') + '</td>';
    h += '<td style="max-width:180px;overflow:hidden;text-overflow:ellipsis;cursor:pointer" onclick="editQuotation(\'' + q.id + '\')" title="' + sanitize(q.projectName || '') + '">' + (q.projectName ? sanitize(q.projectName) : '<span style="color:var(--text2)">-</span>') + '</td>';
    h += '<td style="max-width:140px;overflow:hidden;text-overflow:ellipsis" title="' + sanitize(q.dealerName || '') + '">' + (q.dealerName ? sanitize(q.dealerName) : '<span style="color:var(--text2)">-</span>') + '</td>';
    h += '<td>' + (q.poNo ? qcopyHtml(q.poNo) : '<span style="color:var(--text2)">-</span>') + '</td>';
    h += '<td style="color:var(--text2);max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + sanitize(_quoteItemsSummaryFull(q.items)) + '">' + _quoteItemsSummary(q.items) + '</td>';
    h += '<td style="text-align:right;color:#22c55e;font-weight:600">' + formatNumber(q.totalAmount) + '</td>';
    h += '<td><input type="text" value="' + sanitize(q.soNo || '') + '" placeholder="+ SO" onchange="updateQuoteInline(\'' + q.id + '\',\'soNo\',this.value)" onclick="event.stopPropagation()" style="width:90px;font-size:11px;padding:3px 5px"></td>';
    h += '<td><input type="text" value="' + sanitize(q.invoiceNo || '') + '" placeholder="+ Invoice" onchange="updateQuoteInline(\'' + q.id + '\',\'invoiceNo\',this.value)" onclick="event.stopPropagation()" style="width:90px;font-size:11px;padding:3px 5px"></td>';
    h += '<td><span class="tag" style="background:' + statusColor + '20;color:' + statusColor + ';border:1px solid ' + statusColor + '40;font-size:11px">' + statusLabel + '</span></td>';
    h += '</tr>';
  });
  h += '<tr style="font-weight:800;border-top:2px solid var(--accent)"><td colspan="' + (quoteSelectMode ? 8 : 7) + '">รวม ' + list.length + ' ใบเสนอราคา</td>';
  h += '<td style="text-align:right;color:#22c55e">' + formatNumber(Math.round(sumAmount)) + '</td><td colspan="3"></td></tr>';
  h += '</tbody></table></div>';
  return h;
}

// แก้ SO/Invoice inline จากตาราง — บันทึกทันที
function updateQuoteInline(id, field, val) {
  var updated = null;
  for (var i = 0; i < quotations.length; i++) {
    if (quotations[i].id === id) {
      quotations[i][field] = (val || '').trim();
      quotations[i].updatedAt = new Date().toISOString();
      updated = quotations[i];
      break;
    }
  }
  localStorage.setItem('v7_quotations_v2', JSON.stringify(quotations));
  // ดันขึ้น Firestore ด้วย — ดู comment ใน createNewQuotation()
  if (updated && typeof syncItemToFirebase === 'function') syncItemToFirebase('quotations_v2', updated);
  toast('💾 บันทึก ' + (field === 'soNo' ? 'SO' : 'Invoice') + ' แล้ว');
}

function exportQuotationTable() {
  ensureXLSX().then(function() {
    _exportQuotationTable_impl();
  }).catch(function(e) {
    if (typeof toast === 'function') toast('⚠️ โหลดไลบรารีไม่สำเร็จ: ' + (e && e.message || e), true);
  });
}

function _exportQuotationTable_impl() {
  if (typeof XLSX === 'undefined') { toast('⚠️ โหลด XLSX ไม่สำเร็จ'); return; }
  var list = _quoteFilteredSorted();
  var head = ['#', 'วันที่', 'เลขใบเสนอราคา', 'ชื่อโครงการ', 'Dealer', 'PO', 'รายการสินค้า', 'มูลค่า', 'SO', 'Invoice', 'สถานะ'];
  var rows = [head];
  list.forEach(function(q, i) {
    var itemsTxt = (q.items || []).map(function(it) { return (it.name || '') + ' x' + (Number(it.quantity) || 1); }).join(', ');
    rows.push([i + 1, q.validFrom || '', q.quoteNo || '', q.projectName || '', q.dealerName || '', q.poNo || '', itemsTxt, Number(q.totalAmount) || 0, q.soNo || '', q.invoiceNo || '', quoteStatusLabels[q.status] || q.status]);
  });
  var ws = XLSX.utils.aoa_to_sheet(rows);
  var wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Quotations');
  XLSX.writeFile(wb, 'quotations-' + _td() + '.xlsx');
  toast('📥 Export แล้ว (' + list.length + ' ใบ)');
}

function filterQuoteList() { refreshQuoteView(); }

function resetQuoteFilters() {
  var searchInput = document.getElementById('quoteSearchInput');
  if (searchInput) searchInput.value = '';
  var dealerFilter = document.getElementById('quoteDealerFilter');
  if (dealerFilter) dealerFilter.value = 'all';
  var statusFilter = document.getElementById('quoteStatusFilter');
  if (statusFilter) statusFilter.value = 'all';
  refreshQuoteView();
}

// ================================================================
// CREATE NEW QUOTATION (MODAL)
// ================================================================

function showCreateQuotationModal() {
  var dealers = ST.getAll('dealers');

  // ถ้าเปิดมาจากลิงก์ "รอสร้าง" ของ Task (ดู openTaskLinkCreate ใน utils.js) เติมชื่อ Dealer ของงานนั้นให้เลย
  var _prefillDealerName = '', _prefillDealerId = '';
  if (typeof _pendingLinkTaskId !== 'undefined' && _pendingLinkTaskId) {
    var _pt = ST.getOne('tasks', _pendingLinkTaskId);
    if (_pt && _pt.dealerId) {
      var _ptd = ST.getOne('dealers', _pt.dealerId);
      if (_ptd) { _prefillDealerName = _ptd.name; _prefillDealerId = _ptd.id; }
    }
  }

  // สร้าง datalist สำหรับ Dealer ให้พิมพ์ค้นหาได้
  var dealerDatalistId = 'dealerList_' + Date.now();
  var dealerOptionsHtml = '';
  for (var i = 0; i < dealers.length; i++) {
    dealerOptionsHtml += '<option value="' + sanitize(dealers[i].name) + '" data-id="' + dealers[i].id + '" data-level="' + (dealers[i].level || 'B') + '" data-term="' + (dealers[i].creditTerm || '') + '">';
  }
  
  var levelOptions = '<option value="RRP">💰 RRP (ราคาขายปลีก)</option>';
  levelOptions += '<option value="S">👑 S (Type 1)</option>';
  levelOptions += '<option value="A">⭐ A (Type 2)</option>';
  levelOptions += '<option value="B" selected>📦 B (Type 3)</option>';
  levelOptions += '<option value="Other">🔄 Other (Type 4)</option>';
  
  var html = '<div class="modal-overlay" onclick="if(event.target===this)closeModal()" style="position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.7);display:flex;align-items:center;justify-content:center;z-index:10000">';
  html += '<div class="modal-container" style="background:var(--card);border-radius:20px;max-width:550px;width:90%;max-height:85vh;overflow-y:auto;border:1px solid var(--border)">';
  html += '<div class="modal-header" style="padding:16px 20px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;position:sticky;top:0;background:var(--card)">';
  html += '<h3 style="font-size:18px;color:var(--accent);margin:0">➕ สร้างใบเสนอราคาใหม่</h3>';
  html += '<button class="modal-close" onclick="closeModal()" style="background:none;border:none;color:var(--text2);font-size:24px;cursor:pointer">✕</button>';
  html += '</div>';
  html += '<div class="modal-body" style="padding:20px">';
  html += (typeof _pendingLinkGuidelineHtml === 'function') ? _pendingLinkGuidelineHtml() : '';

  // Dealer - เปลี่ยนเป็น input + datalist ให้พิมพ์เองได้
  html += '<div class="fg"><label>🏪 ชื่อ Dealer <span style="color:#ef4444">*</span></label>';
  html += '<input type="text" id="newQuoteDealerName" list="' + dealerDatalistId + '" class="fm-input" value="' + sanitize(_prefillDealerName) + '" placeholder="พิมพ์ชื่อ Dealer หรือเลือกจากรายการ..." autocomplete="off" style="width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg);color:var(--text)">';
  html += '<datalist id="' + dealerDatalistId + '">' + dealerOptionsHtml + '</datalist>';
  html += '<input type="hidden" id="newQuoteDealerId" value="' + _prefillDealerId + '">';
  html += '<input type="hidden" id="newQuoteDealerLevel">';
  html += '</div>';
  
  html += '<div class="fr"><div class="fg"><label>📅 วันที่เริ่ม</label>';
  html += '<input type="text" id="newQuoteValidFrom" class="fm-input dp" value="' + _td() + '" style="width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg);color:var(--text)"></div>';
  html += '<div class="fg"><label>📅 วันที่หมดอายุ</label>';
  html += '<input type="text" id="newQuoteValidTo" class="fm-input dp" value="' + addD(_td(), 30) + '" style="width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg);color:var(--text)"></div></div>';
  
  html += '<div class="fr"><div class="fg"><label>💰 ระดับราคาที่ใช้</label>';
  html += '<select id="newQuoteLevel" class="fm-input" style="width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg);color:var(--text)">' + levelOptions + '</select></div>';
  html += '<div class="fg"><label>💳 เงื่อนไขชำระเงิน</label>';
  html += '<input type="text" id="newQuotePaymentTerm" class="fm-input" placeholder="Net due 30 days" style="width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg);color:var(--text)"></div></div>';
  
  html += '<div class="fg"><label>📄 เลขที่อ้างอิง (PO No.)</label>';
  html += '<input type="text" id="newQuotePoNo" class="fm-input" placeholder="1214845984" style="width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg);color:var(--text)"></div>';
  
  html += '<div class="fg"><label>📝 หมายเหตุ</label>';
  html += '<textarea id="newQuoteRemark" rows="2" class="fm-input" placeholder="เงื่อนไขเพิ่มเติม..." style="width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--border);background:var(--bg);color:var(--text)"></textarea></div>';
  
  html += '</div>';
  html += '<div class="modal-footer" style="padding:16px 20px;border-top:1px solid var(--border);display:flex;justify-content:flex-end;gap:12px">';
  html += '<button class="btn" onclick="closeModal()" style="padding:8px 16px;border-radius:10px;border:1px solid var(--border);background:transparent;color:var(--text2);cursor:pointer">ยกเลิก</button>';
  html += '<button class="btn btn-primary" onclick="createNewQuotation()" style="padding:8px 16px;border-radius:10px;background:var(--accent);color:#fff;border:none;cursor:pointer">📝 สร้าง</button>';
  html += '</div></div></div>';
  
  document.body.insertAdjacentHTML('beforeend', html);
  
  // เพิ่ม event เมื่อเลือก Dealer จาก datalist
  var dealerInput = document.getElementById('newQuoteDealerName');
  if (dealerInput) {
    dealerInput.addEventListener('change', function() {
      var selectedName = this.value;
      var option = document.querySelector('#dealerList_' + dealerDatalistId.split('_')[1] + ' option[value="' + selectedName.replace(/"/g, '&quot;') + '"]');
      if (option) {
        document.getElementById('newQuoteDealerId').value = option.dataset.id;
        document.getElementById('newQuoteDealerLevel').value = option.dataset.level;
        // sync ระดับราคาที่จะใช้ (#newQuoteLevel) ให้ตรงกับ Level ของ Dealer ที่เลือกด้วย — เดิมค้างที่ default
        // 'B' เสมอไม่ว่า Dealer จะระดับอะไร ทำให้ตอนสร้างใบใหม่ราคาที่คำนวณผิด Level ตั้งแต่แรก
        var levelSel = document.getElementById('newQuoteLevel');
        if (levelSel && option.dataset.level) levelSel.value = option.dataset.level;
        var termInput = document.getElementById('newQuotePaymentTerm');
        if (termInput && !termInput.value && option.dataset.term) {
          termInput.value = option.dataset.term;
        }
      }
    });
  }
}

function createNewQuotation() {
  var dealerName = document.getElementById('newQuoteDealerName').value.trim();
  var dealerId = document.getElementById('newQuoteDealerId').value;
  var dealerLevel = document.getElementById('newQuoteDealerLevel').value;
  var validFrom = dpG('newQuoteValidFrom') || _td();
  var validTo = dpG('newQuoteValidTo') || addD(_td(), 30);
  var levelUsed = document.getElementById('newQuoteLevel').value;
  var paymentTerm = document.getElementById('newQuotePaymentTerm').value.trim() || 'Net due 30 days';
  var poNo = document.getElementById('newQuotePoNo').value.trim();
  var remark = document.getElementById('newQuoteRemark').value.trim();
  
  if (!dealerName) { toast('กรุณากรอกชื่อ Dealer'); return; }
  
  // ถ้าไม่มี dealerId (พิมพ์เอง) ให้สร้าง dealer ชั่วคราว
  if (!dealerId) {
    dealerId = 'temp_' + Date.now();
    dealerLevel = 'B';
  }
  
  var newId = 'qt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
  var newQuoteNo = getNextQuoteNumber();
  
  var newQuote = {
    id: newId,
    quoteNo: newQuoteNo,
    dealerId: dealerId,
    dealerName: dealerName,
    dealerLevel: dealerLevel || 'B',
    levelUsed: levelUsed,
    createdAt: new Date().toISOString(),
    // ใบเปล่า — ยังไม่ผูกอะไร ค่อยเลือกโครงการ/ถังและกรอก Project ID ในหน้าแก้ไขทีหลังได้
    linkType: 'project', pipelineId: '', runrateId: '', projectId: '',
    validFrom: validFrom,
    validTo: validTo,
    paymentTerm: paymentTerm,
    quotedBy: (typeof CURRENT_USER !== 'undefined' && CURRENT_USER) ? CURRENT_USER.displayName : (getConfig().saleName || 'Siwawong'),
    poNo: poNo,
    items: [],
    grossTotal: 0,
    discountPercent: 0,
    discountAmount: 0,
    netAmount: 0,
    vatPercent: 7,
    vatAmount: 0,
    totalAmount: 0,
    remark: remark,
    contacts: [],
    status: 'draft',
    sentDate: null,
    approvedDate: null,
    updatedAt: new Date().toISOString(),
    // ถ้าสร้างผ่านลิงก์ "รอสร้าง" ของ Task (ดู openTaskLinkCreate ใน utils.js) จำไว้ว่ามาจากงานไหน เพื่อ
    // โชว์ลิงก์ย้อนกลับตอนเปิดใบเสนอราคานี้ตรงๆ ทีหลัง (ดู _sourceTaskBackLinkHtml)
    sourceTaskId: (typeof _pendingLinkTaskId !== 'undefined' && _pendingLinkTaskId) || ''
  };
  
  // โหลดข้อมูลเดิม
  var existingQuotes = [];
  try {
    existingQuotes = JSON.parse(localStorage.getItem('v7_quotations_v2') || '[]');
  } catch(e) {}
  
  existingQuotes.push(newQuote);
  localStorage.setItem('v7_quotations_v2', JSON.stringify(existingQuotes));
  quotations = existingQuotes;
  // ดันใบใหม่ขึ้น Firestore ด้วย — เดิมจุดนี้เขียนแค่ localStorage เฉยๆ ไม่เคย sync เลย ทั้งที่ quotations_v2
  // ลงทะเบียนไว้ใน SYNC_KEY_MAP (มี listener คอยดึงจาก Firestore มาทับ localStorage ทุกครั้งที่เปิดแอป) พอไม่มี
  // อะไร push ขึ้นไปเลย listener ก็ดึงของเก่า/ว่างจาก Firestore กลับมาทับ ทำให้ใบที่เพิ่งสร้างหายไปตอนรีเฟรช
  if (typeof syncItemToFirebase === 'function') syncItemToFirebase('quotations_v2', newQuote);
  if (typeof resolveTaskPendingLink === 'function') resolveTaskPendingLink('quotation', newQuote.id, newQuote.quoteNo);

  closeModal();
  toast('✅ สร้างใบเสนอราคา: ' + newQuoteNo);
  
  // ไปที่หน้าแก้ไขทันที
  renderEditQuotationPage(newQuote);

  // ถ้ามารายการจาก "ประเมินราคาคร่าวๆ" ให้เติมเข้าใบเสนอราคาที่สร้างใหม่ทันที
  if (window._pendingEstimatorItems && window._pendingEstimatorItems.length) {
    quotationItems = window._pendingEstimatorItems;
    // มาจาก "ประเมินราคาคร่าวๆ" ซึ่งตั้งราคาแบบ RRP เสมอ (ดู addEstimatorItemFromInput) — ระบุ level ไว้
    // ให้ป้าย Level ในตารางรู้ว่าไม่ตรงกับ Level ของ Dealer/ใบเสนอราคานี้ จะได้ขึ้นเตือนให้กดปรับราคาใหม่
    quotationItems.forEach(function(it) { if (!it.priceLevel) it.priceLevel = 'RRP'; });
    window._pendingEstimatorItems = null;
    // อัปเดต snapshot ให้รวมรายการที่เพิ่งเติมเข้ามาด้วย — เดิม renderEditQuotationPage ข้างบนถ่าย snapshot
    // ไปแล้วตอนใบยังว่างอยู่ (ก่อนเติมรายการ) พอกด "บันทึก" ครั้งแรกเลยเข้าใจผิดว่า "รายการเปลี่ยนไปจากต้นฉบับ"
    // แล้วถามจะสร้างเป็นฉบับแก้ไข (revision) ทั้งที่ใบนี้เพิ่งสร้าง ยังไม่เคยบันทึกเลยสักครั้ง
    window._quoteItemsSnapshot = JSON.stringify(quotationItems);
    renderQuotationItemsTable();
    recalculateQuotationTotal();
  }
}
function getQuoteById(id) {
  var qs = [];
  try { qs = JSON.parse(localStorage.getItem('v7_quotations_v2') || '[]'); } catch(e) {}
  for (var i = 0; i < qs.length; i++) { if (qs[i].id === id) return qs[i]; }
  return null;
}

function showPipelineQuotesM(pipelineId) {
  var allQuotes = [];
  try { allQuotes = JSON.parse(localStorage.getItem('v7_quotations_v2') || '[]'); } catch(e) {}
  var quotes = allQuotes.filter(function(q) { return q.pipelineId === pipelineId; });

  var html = '<div style="min-width:320px">';
  if (!quotes.length) {
    html += '<div style="padding:12px;opacity:.6;text-align:center">ยังไม่มีใบเสนอราคา</div>';
  } else {
    quotes.forEach(function(q) {
      var statusLabel = (typeof quoteStatusLabels !== 'undefined' ? quoteStatusLabels[q.status] : '') || q.status;
      html += '<div onclick="closeM();renderEditQuotationPage(getQuoteById(\'' + q.id + '\'))" style="cursor:pointer;padding:10px 12px;border-bottom:1px solid var(--border)">';
      html += '<div style="font-weight:600">' + sanitize(q.quoteNo) + ' <span style="font-size:.75rem;opacity:.6">' + statusLabel + '</span></div>';
      html += '<div style="font-size:.78rem;opacity:.65">' + (q.validFrom||'') + (q.totalAmount ? ' • ' + fmtMoneyShort(q.totalAmount) : '') + '</div>';
      html += '</div>';
    });
  }
  html += '<div class="fm-actions" style="margin-top:12px">';
  html += '<button class="btn bp" onclick="closeM();showPipelineQuoteBuilderM(\'' + pipelineId + '\')">➕ สร้างใบเสนอราคา</button>';
  html += '<button class="btn" onclick="closeM()">ปิด</button>';
  html += '</div></div>';

  openM('📄 ใบเสนอราคา Project', html);
}

// จับคู่สินค้ากับแคตตาล็อกแล้วคำนวณราคาต่อหน่วยตาม level ของ Dealer — ใช้ร่วมกันทั้งสร้างใบเสนอราคาจาก Pipeline และจาก Run Rate
// fallbackPrice: ราคาสำรองถ้าหาในแคตตาล็อกไม่เจอเลย (เช่น ราคาที่บันทึกไว้ใน pipeline item เดิม)
function _qResolveItem(model, qty, sku, dealerLevel, fallbackPrice) {
  var groupKeys = [
    { keys: ['M3M','MULTISPECTRAL'], group: 'm3m' },
    { keys: ['M4TD'],               group: 'm4td' },
    { keys: ['M4T'],                group: 'm4t' },
    { keys: ['M4E'],                group: 'm4e' },
    { keys: ['M400'],               group: 'm400' },
    { keys: ['DOCK'],               group: 'dock3' }
  ];
  var prod = null;
  // 1. SKU ตรงเป๊ะก่อน — แม่นที่สุด (SKU เก็บซ่อนไว้กับ item ตอนเลือกจากแคตตาล็อก)
  if (sku && typeof Products !== 'undefined' && Products.getBySku) prod = Products.getBySku(sku);
  // 2. ชื่อตรงเป๊ะ → normalize (ตัด space เกิน, ไม่สนตัวพิมพ์)
  if (!prod && typeof Products !== 'undefined' && Products.getByName) {
    prod = Products.getByName(model);
    if (!prod && Products.getAll) {
      var norm = (model || '').trim().replace(/\s+/g, ' ').toLowerCase();
      var all = Products.getAll();
      for (var ai = 0; ai < all.length; ai++) {
        if ((all[ai].name || '').trim().replace(/\s+/g, ' ').toLowerCase() === norm) { prod = all[ai]; break; }
      }
    }
  }
  // 3. fallback: จับคู่ตามกลุ่มโดรนหลัก (รองรับชื่อย่อ M4T*2 ฯลฯ ที่พิมพ์เอง)
  if (!prod) {
    var mu = (model || '').toUpperCase();
    var group = null;
    for (var i = 0; i < groupKeys.length; i++) {
      var spec = groupKeys[i];
      if (spec.keys.some(function(k) { return mu.indexOf(k) !== -1; })) { group = spec.group; break; }
    }
    prod = (group && typeof getProductForModelGroup === 'function') ? getProductForModelGroup(group) : null;
  }
  // ราคา: ตาม Level → RRP Ex VAT → ราคาสำรองที่ส่งเข้ามา (กันเป็น 0)
  var unitPrice = 0;
  var resolvedLevel = null;
  if (prod) {
    // ใช้ getModelPriceByLevelForQuote ตัวเดียวกับที่ใช้ตอนเพิ่มสินค้าเองมือ/เปลี่ยน Level ในหน้าใบเสนอราคา (ไม่ใช่
    // getModelPriceByLevel ของ products.js เฉยๆ) กันราคาเพี้ยนถ้า logic fallback ของสองฟังก์ชันแตกต่างกัน (เช่น
    // getModelPriceByLevel ไม่รองรับ level 'RRP' เป็นพิเศษเหมือนตัวนี้)
    if (typeof getModelPriceByLevelForQuote === 'function') unitPrice = getModelPriceByLevelForQuote(prod.name, dealerLevel) || 0;
    if (unitPrice) resolvedLevel = dealerLevel;
    if (!unitPrice) unitPrice = Number(prod.rrpExVat) || Number(prod.price) || 0;
  }
  if (!unitPrice) unitPrice = Number(fallbackPrice) || 0;
  qty = qty || 1;
  return { sku: prod ? (prod.sku||'') : '', name: prod ? prod.name : model, quantity: qty, unitPrice: unitPrice, amount: unitPrice * qty, cost: prod ? (Number(prod.cost) || 0) : 0, priceLevel: resolvedLevel };
}

// ================================================================
// เลือกจำนวนก่อนออกใบเสนอราคาจาก Pipeline — เติม "เหลือที่ยังไม่เคยออกใบ" ให้อัตโนมัติ
// (เทียบจากใบเสนอราคาเก่าที่ผูก pipelineId เดียวกัน สถานะ draft/sent/approved) กันออกใบซ้ำ/เกินตอนแบ่งส่งหลายรอบ
// ================================================================
function _pqNormKey(s) { return (s || '').trim().toLowerCase().replace(/\s+/g, ' '); }

function showPipelineQuoteBuilderM(pipelineId) {
  var p = ST.getOne('pipeline', pipelineId);
  if (!p) { toast('ไม่พบ Pipeline'); return; }
  var pipeItems = (p.items && p.items.length) ? p.items : (p.model ? [{ model: p.model, qty: p.modelQty || 1, price: 0 }] : []);
  if (!pipeItems.length) { toast('⚠️ โปรเจคนี้ยังไม่มีรายการสินค้า'); return; }

  var allQuotes = [];
  try { allQuotes = JSON.parse(localStorage.getItem('v7_quotations_v2') || '[]'); } catch(e) {}
  var priorQuotes = allQuotes.filter(function(q) { return q.pipelineId === pipelineId && q.status !== 'rejected' && q.status !== 'expired'; });
  var quotedQtyByKey = {};
  priorQuotes.forEach(function(q) {
    (q.items || []).forEach(function(it) {
      var key = _pqNormKey(it.sku || it.name);
      quotedQtyByKey[key] = (quotedQtyByKey[key] || 0) + (Number(it.quantity) || 0);
    });
  });

  var lines = pipeItems.map(function(it) {
    var key = _pqNormKey(it.sku || it.model);
    var fullQty = Number(it.qty) || 1;
    var quotedQty = quotedQtyByKey[key] || 0;
    var remainingQty = Math.max(0, fullQty - quotedQty);
    return { model: it.model, sku: it.sku || '', price: it.price || 0, fullQty: fullQty, quotedQty: quotedQty, remainingQty: remainingQty };
  });

  window._pqBuilderLines = lines;
  window._pqBuilderPipelineId = pipelineId;
  window._pqBuilderPicked = {};
  lines.forEach(function(l, i) { window._pqBuilderPicked[i] = l.remainingQty; });

  var h = '<div>';
  h += '<div style="font-size:.8rem;color:var(--text2);margin-bottom:8px">' +
    (priorQuotes.length ? 'มีใบเสนอราคาก่อนหน้าแล้ว ' + priorQuotes.length + ' ใบ — ระบบเติมจำนวนที่ยังไม่เคยออกใบให้อัตโนมัติ ปรับเองได้' : 'เลือกจำนวนที่จะออกในใบเสนอราคานี้') +
    '</div>';
  h += '<div id="pqBuilderList"></div>';
  h += '<div class="fm-actions" style="margin-top:12px">';
  h += '<button class="btn bp" onclick="_pqBuilderCreate()">📄 สร้างใบเสนอราคา</button>';
  h += '<button class="btn bo" onclick="closeMForce()">ยกเลิก</button>';
  h += '</div></div>';
  openM('📄 สร้างใบเสนอราคาจาก Pipeline', h);
  _pqBuilderRenderList();
}

function _pqBuilderRenderList() {
  var wrap = document.getElementById('pqBuilderList');
  if (!wrap) return;
  var h = '';
  window._pqBuilderLines.forEach(function(l, i) {
    var val = window._pqBuilderPicked[i] || 0;
    h += '<div style="display:flex;align-items:center;gap:8px;padding:8px;border:1px solid var(--border);border-radius:8px;margin-bottom:6px">';
    h += '<input type="checkbox" ' + (val > 0 ? 'checked' : '') + ' onchange="_pqBuilderToggle(' + i + ',this.checked)">';
    h += '<div style="flex:1;min-width:0"><b>' + sanitize(l.model) + '</b><div style="font-size:.68rem;color:var(--text2)">ทั้งหมด ' + l.fullQty + ' — ออกใบไปแล้ว ' + l.quotedQty + ' — เหลือ ' + l.remainingQty + '</div></div>';
    h += '<input type="number" min="0" max="' + l.fullQty + '" value="' + val + '" style="width:60px" onchange="_pqBuilderSetQty(' + i + ',this.value)">';
    h += '</div>';
  });
  wrap.innerHTML = h;
}
function _pqBuilderSetQty(i, v) {
  var l = window._pqBuilderLines[i];
  var val = Math.max(0, Math.min(l.fullQty, parseInt(v, 10) || 0));
  window._pqBuilderPicked[i] = val;
  _pqBuilderRenderList();
}
function _pqBuilderToggle(i, checked) {
  var l = window._pqBuilderLines[i];
  window._pqBuilderPicked[i] = checked ? l.remainingQty : 0;
  _pqBuilderRenderList();
}
function _pqBuilderCreate() {
  var selections = [];
  window._pqBuilderLines.forEach(function(l, i) {
    var qty = window._pqBuilderPicked[i] || 0;
    if (qty > 0) selections.push({ model: l.model, sku: l.sku, qty: qty, price: l.price });
  });
  if (!selections.length) { toast('⚠️ เลือกอย่างน้อย 1 รายการ'); return; }
  var pipelineId = window._pqBuilderPipelineId;
  closeMForce();
  createQuoteFromPipeline(pipelineId, selections);
}

// selections (ถ้ามี) — [{model, sku, qty, price}] ที่เลือกไว้จาก showPipelineQuoteBuilderM (เช่น เฉพาะล็อตที่ยังไม่เคยออกใบ)
// ไม่ส่งมา = เอา item เต็มทั้งหมดของ pipeline เหมือนพฤติกรรมเดิม
function createQuoteFromPipeline(pipelineId, selections) {
  var p = ST.getOne('pipeline', pipelineId);
  if (!p) { toast('ไม่พบ Pipeline'); return; }
  var dealer = ST.getOne('dealers', p.dealerId);
  var dealerLevel = dealer ? (dealer.level || 'B') : 'B';

  var pipeItems = selections || ((p.items && p.items.length) ? p.items : (p.model ? [{ model: p.model, qty: p.modelQty || 1 }] : []));
  var items = pipeItems.map(function(it) {
    return _qResolveItem(it.model, it.qty, it.sku, dealerLevel, it.price);
  });

  var newId = 'qt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
  var newQuoteNo = getNextQuoteNumber();
  var newQuote = {
    id: newId, quoteNo: newQuoteNo,
    dealerId: p.dealerId || '', dealerName: dealer ? dealer.name : (p.dealerName||''),
    dealerLevel: dealerLevel, levelUsed: dealerLevel,
    pipelineId: pipelineId, projectName: p.projectName||'', endUserTH: p.endUserTH||'',
    // สร้างจากโครงการ — หยิบ Project ID ของโครงการมาถือไว้เลย ถ้ายังไม่มีก็เว้นไว้แล้วมากรอกในใบนี้ได้
    linkType: 'project', runrateId: '', projectId: p.projectId || '',
    createdAt: new Date().toISOString(), validFrom: _td(), validTo: addD(_td(), 30),
    paymentTerm: 'Net due 30 days',
    quotedBy: (typeof CURRENT_USER !== 'undefined' && CURRENT_USER) ? CURRENT_USER.displayName : (getConfig().saleName || ''),
    poNo: '', items: items,
    grossTotal: 0, discountPercent: 0, discountAmount: 0,
    netAmount: 0, vatPercent: 7, vatAmount: 0, totalAmount: 0,
    remark: '', contacts: [], status: 'draft',
    sentDate: null, approvedDate: null, updatedAt: new Date().toISOString()
  };

  var existingQuotes = [];
  try { existingQuotes = JSON.parse(localStorage.getItem('v7_quotations_v2') || '[]'); } catch(e) {}
  existingQuotes.push(newQuote);
  localStorage.setItem('v7_quotations_v2', JSON.stringify(existingQuotes));
  quotations = existingQuotes;
  // ดันขึ้น Firestore ด้วย — ดู comment ใน createNewQuotation() (จุดเดียวกัน ไม่งั้นใบที่สร้างจาก Pipeline นี้
  // ก็หายตอนรีเฟรชเหมือนกัน)
  if (typeof syncItemToFirebase === 'function') syncItemToFirebase('quotations_v2', newQuote);

  toast('✅ สร้างใบเสนอราคา: ' + newQuoteNo);
  renderEditQuotationPage(newQuote);
}

// ================================================================
// สร้างใบเสนอราคาจาก Run Rate — เลือกได้หลายรุ่น ปรับจำนวนเปิดบางส่วนได้ (ไม่บังคับเปิดเต็ม forecast)
// ================================================================
function showRunrateQuoteBuilderM(dealerId) {
  var dealer = ST.getOne('dealers', dealerId);
  var runrate = fcGetApprovedRunrate(dealerId);
  var seenModel = {};
  var lines = [];
  runrate.forEach(function(r) {
    var key = _fcNorm(r.model);
    if (!key || seenModel[key]) return;
    seenModel[key] = true;
    var conv = fcRunrateConversion(dealerId, r.model);
    if (conv.remainingQty > 0) lines.push({ model: r.model, forecastQty: conv.forecastQty, openedQty: conv.openedQty, remainingQty: conv.remainingQty });
  });

  if (!lines.length) { toast('⚠️ ไม่มี Run Rate ที่ยังเปิดใบเสนอราคาได้ (เปิดครบหมดแล้ว หรือยังไม่มีข้อมูล)'); return; }

  window._rrBuilderLines = lines;
  window._rrBuilderDealerId = dealerId;
  window._rrBuilderPicked = {};
  lines.forEach(function(l) { window._rrBuilderPicked[l.model] = l.remainingQty; });

  var h = '<div>';
  h += '<div style="font-size:.8rem;color:var(--text2);margin-bottom:8px">เลือกรุ่นและปรับจำนวนที่จะเปิดในใบเสนอราคานี้ — ไม่ต้องเปิดเต็มจำนวนที่ forecast ไว้ก็ได้</div>';
  h += '<div id="rrBuilderList"></div>';
  h += '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;padding-top:10px;border-top:1px solid var(--border)">';
  h += '<span style="font-size:.8rem;color:var(--text2)">เลือกแล้ว <b id="rrBuilderCount">0</b> ชิ้น</span>';
  h += '</div>';
  h += '<div class="fm-actions" style="margin-top:12px">';
  h += '<button class="btn bp" onclick="_rrBuilderCreate()">📄 สร้างใบเสนอราคา</button>';
  h += '<button class="btn bo" onclick="closeMForce()">ยกเลิก</button>';
  h += '</div></div>';
  openM('📄 สร้างใบเสนอราคาจาก Run Rate — ' + (dealer ? sanitize(dealer.name) : ''), h);
  _rrBuilderRenderList();
}
function _rrBuilderRenderList() {
  var wrap = document.getElementById('rrBuilderList');
  if (!wrap) return;
  var h = '';
  var total = 0;
  window._rrBuilderLines.forEach(function(l, i) {
    var val = window._rrBuilderPicked[l.model] || 0;
    total += val;
    h += '<div style="display:flex;align-items:center;gap:8px;padding:8px;border:1px solid var(--border);border-radius:8px;margin-bottom:6px">';
    h += '<input type="checkbox" ' + (val > 0 ? 'checked' : '') + ' onchange="_rrBuilderToggle(' + i + ',this.checked)">';
    h += '<div style="flex:1;min-width:0"><b>' + sanitize(l.model) + '</b><div style="font-size:.68rem;color:var(--text2)">Forecast ' + l.forecastQty + ' — เปิดแล้ว ' + l.openedQty + ' — เหลือ ' + l.remainingQty + '</div></div>';
    h += '<input type="number" min="0" max="' + l.remainingQty + '" value="' + val + '" style="width:60px" onchange="_rrBuilderSetQty(' + i + ',this.value)">';
    h += '</div>';
  });
  wrap.innerHTML = h;
  var countEl = document.getElementById('rrBuilderCount');
  if (countEl) countEl.textContent = total;
}
function _rrBuilderSetQty(i, v) {
  var l = window._rrBuilderLines[i];
  var val = Math.max(0, Math.min(l.remainingQty, parseInt(v) || 0));
  window._rrBuilderPicked[l.model] = val;
  _rrBuilderRenderList();
}
function _rrBuilderToggle(i, checked) {
  var l = window._rrBuilderLines[i];
  window._rrBuilderPicked[l.model] = checked ? l.remainingQty : 0;
  _rrBuilderRenderList();
}
function _rrBuilderCreate() {
  var selections = [];
  window._rrBuilderLines.forEach(function(l) {
    var qty = window._rrBuilderPicked[l.model] || 0;
    if (qty > 0) selections.push({ model: l.model, qty: qty });
  });
  if (!selections.length) { toast('⚠️ เลือกอย่างน้อย 1 รายการ'); return; }
  var dealerId = window._rrBuilderDealerId;
  closeMForce();
  createQuoteFromRunrateSelection(dealerId, selections);
}

function createQuoteFromRunrateSelection(dealerId, selections) {
  var dealer = ST.getOne('dealers', dealerId);
  if (!dealer) { toast('ไม่พบ Dealer'); return; }
  var dealerLevel = dealer.level || 'B';

  var items = selections.map(function(sel) {
    return _qResolveItem(sel.model, sel.qty, '', dealerLevel, 0);
  });

  var newId = 'qt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
  var newQuoteNo = getNextQuoteNumber();
  var newQuote = {
    id: newId, quoteNo: newQuoteNo,
    dealerId: dealerId, dealerName: dealer.name,
    dealerLevel: dealerLevel, levelUsed: dealerLevel,
    pipelineId: '', projectName: '', endUserTH: '',
    // มาจาก Run Rate forecast — ตั้งประเภทไว้ให้ตรงตั้งแต่ต้น ส่วนถัง/เลขค่อยเลือกในใบ (forecast บอกแค่รุ่นกับจำนวน)
    linkType: 'runrate', runrateId: '', projectId: '',
    createdAt: new Date().toISOString(), validFrom: _td(), validTo: addD(_td(), 30),
    paymentTerm: 'Net due 30 days',
    quotedBy: (typeof CURRENT_USER !== 'undefined' && CURRENT_USER) ? CURRENT_USER.displayName : (getConfig().saleName || ''),
    poNo: '', items: items,
    grossTotal: 0, discountPercent: 0, discountAmount: 0,
    netAmount: 0, vatPercent: 7, vatAmount: 0, totalAmount: 0,
    remark: '📦 สร้างจาก Run Rate forecast', contacts: [], status: 'draft',
    sentDate: null, approvedDate: null, updatedAt: new Date().toISOString()
  };

  var existingQuotes = [];
  try { existingQuotes = JSON.parse(localStorage.getItem('v7_quotations_v2') || '[]'); } catch (e) {}
  existingQuotes.push(newQuote);
  localStorage.setItem('v7_quotations_v2', JSON.stringify(existingQuotes));
  quotations = existingQuotes;
  // ดันขึ้น Firestore ด้วย — ดู comment ใน createNewQuotation()
  if (typeof syncItemToFirebase === 'function') syncItemToFirebase('quotations_v2', newQuote);

  toast('✅ สร้างใบเสนอราคา: ' + newQuoteNo);
  renderEditQuotationPage(newQuote);
}

// ================================================================
// การผูกงานของใบเสนอราคา — โครงการ (Pipeline) หรือ Run rate (ถังรับยอด) + Project ID
//
// ใบเสนอราคาคือจุดแรกที่มักได้ Project ID จริงมาถือ: ลูกค้าลงทะเบียน CRM ตอน Bidding แล้วส่งเลขมาให้พร้อม
// ตอนขอราคา แต่เดิมช่องนี้มีแค่ใน Pipeline กับ SO เลยต้องวนไปกรอกที่อื่นก่อนแล้วค่อยกลับมาออกใบ — ย้ายมา
// กรอกตรงนี้ได้เลย แล้วเขียนกลับไปต้นทางให้ ทั้งระบบจะได้ถือเลขชุดเดียวกัน
//
// ทุกช่องผูกทีหลังได้: เปิดใบเปล่าไว้ก่อนแล้วค่อยเลือกโครงการ/ถังทีหลังก็ได้ หรือพิมพ์เลขไว้ก่อนแล้วค่อยผูก
// ก็ได้ — งานจริงไม่ได้เดินเป็นเส้นตรง บังคับลำดับแล้วจะกรอกไม่ได้
//
// เลือกได้อย่างใดอย่างหนึ่งเท่านั้น (โครงการ หรือ Run rate) ด้วยเหตุผลเดียวกับฝั่ง SO — ยอดก้อนเดียวต้องไม่
// ถูกนับสองที่ ดู saveCreateSO ใน views-so.js
// ================================================================
function _quoteLinkType(quote) {
  if (quote && quote.linkType) return quote.linkType;
  if (quote && quote.runrateId) return 'runrate';
  return 'project';
}

// โครงการของ Dealer รายนี้ — ไม่กรองสถานะ เพราะใบเสนอราคาออกได้ตั้งแต่ก่อน Win (ต่างจากฟอร์มสร้าง SO
// ที่จำกัดเฉพาะ Win/Contracting/Deliver เพราะกว่าจะเปิด SO ต้องได้งานแล้ว)
function _quotePipelineOptionsHtml(dealerId, keepId) {
  var list = ST.getAll('pipeline').filter(function(p) {
    return p.id === keepId || !dealerId || p.dealerId === dealerId;
  }).sort(function(a, b) { return (a.projectName || '') > (b.projectName || '') ? 1 : -1; });
  var h = '<option value="">-- ยังไม่ผูก / เลือกทีหลัง --</option>';
  list.forEach(function(p) {
    h += '<option value="' + p.id + '"' + (keepId === p.id ? ' selected' : '') + '>' +
      sanitize(pipeRowPrefix(p) + (p.projectName || '(ไม่มีชื่อ)').substr(0, 44)) +
      (pidNorm(p.projectId) ? ' · ' + sanitize(p.projectId) : ' · ยังไม่มี Project ID') + '</option>';
  });
  return h;
}

// ถัง Run rate ของ Dealer รายนี้ — บอกยอดที่อยู่ในถังแล้วเหมือนฝั่ง SO จะได้รู้ว่าเลือกถูกใบ
function _quoteRunrateOptionsHtml(dealerId, keepId) {
  var list = ST.getAll('runrate').filter(function(r) {
    if ((r.status || 'active') !== 'active' && r.id !== keepId) return false;
    return !dealerId || r.dealerId === dealerId;
  }).sort(function(a, b) { return (a.projectId || '') > (b.projectId || '') ? 1 : -1; });
  var h = '<option value="">-- ยังไม่ผูกถัง / พิมพ์เลขไว้ก่อนได้ --</option>';
  list.forEach(function(r) {
    var cnt = (typeof _rrSOs === 'function') ? _rrSOs(r.id).length : 0;
    var amt = (typeof _rrTotal === 'function') ? _rrTotal(r.id) : 0;
    h += '<option value="' + r.id + '"' + (keepId === r.id ? ' selected' : '') + '>' +
      sanitize(r.projectId || '(ไม่มีเลข)') + (r.models ? ' · ' + sanitize(String(r.models).substr(0, 20)) : '') +
      ' · มี ' + cnt + ' SO ฿' + fmtMoney(amt) + '</option>';
  });
  return h;
}

function _quoteLinkSectionHtml(quote) {
  var type = _quoteLinkType(quote);
  var h = '<div class="fr"><div class="fg"><label>🔗 ประเภทงาน</label>' +
    '<select id="editQuoteLinkType" class="fm-input" onchange="quoteLinkTypeToggle(this.value)">' +
    '<option value="project"' + (type === 'project' ? ' selected' : '') + '>📋 โครงการ (Pipeline)</option>' +
    '<option value="runrate"' + (type === 'runrate' ? ' selected' : '') + '>🏪 Run rate (ซื้อไปขายต่อ)</option>' +
    '</select></div>';
  h += '<div class="fg"><label>🗂️ Project ID <small style="color:var(--text2)">(' + PROJECT_ID_HINT + ')</small></label>' +
    '<input type="text" id="editQuoteProjectId" class="fm-input" value="' + sanitize(quote.projectId || '') +
    '" placeholder="20260912-0005 — ยังไม่มีก็เว้นไว้ก่อนได้" oninput="quoteProjIdTouched()"></div></div>';
  h += '<div id="editQuoteProjIdNote" class="hint" style="font-size:11px;margin:-4px 0 8px"></div>';

  h += '<div class="fg" id="editQuotePipeSec"' + (type !== 'project' ? ' style="display:none"' : '') + '>' +
    '<label>📋 โครงการใน Pipeline <small style="color:var(--text2)">(ผูกทีหลังได้)</small></label>' +
    '<select id="editQuotePipelineId" class="fm-input" onchange="quoteLinkPipePick(this.value)">' +
    _quotePipelineOptionsHtml(quote.dealerId, quote.pipelineId || '') + '</select></div>';

  h += '<div class="fg" id="editQuoteRRSec"' + (type !== 'runrate' ? ' style="display:none"' : '') + '>' +
    '<label>🏪 ถังรับยอด Run rate <small style="color:var(--text2)">(SO หลายใบรวมเข้าถังเดียวกันได้)</small></label>' +
    '<div style="display:flex;gap:6px">' +
    '<select id="editQuoteRunrateId" class="fm-input" style="flex:1" onchange="quoteLinkRRPick(this.value)">' +
    _quoteRunrateOptionsHtml(quote.dealerId, quote.runrateId || '') + '</select>' +
    '<button class="btn bo bsm" onclick="quoteNewRunrate()" title="สร้างถังใหม่แล้วกลับมาเลือกให้เลย">➕ ถังใหม่</button>' +
    '</div><div id="editQuoteRRNote" class="hint" style="font-size:11px;margin-top:3px"></div></div>';
  return h;
}

function quoteLinkTypeToggle(type) {
  var pipeSec = document.getElementById('editQuotePipeSec');
  var rrSec = document.getElementById('editQuoteRRSec');
  if (pipeSec) pipeSec.style.display = type === 'project' ? '' : 'none';
  if (rrSec) rrSec.style.display = type === 'runrate' ? '' : 'none';
  // ตั้งใจ "ไม่" ล้างค่าของฝั่งที่ซ่อน — saveCurrentQuotation ล้างให้ตามประเภทตอนบันทึกอยู่แล้ว ถ้าล้างตรงนี้
  // ด้วย แค่กดสลับโหมดดูแล้วสลับกลับ โครงการ/ถังที่ผูกไว้เดิมจะหายทั้งที่ยังไม่ได้กดบันทึก
  _quoteLinkNotes();
}

// ผู้ใช้พิมพ์เลขเองแล้ว อย่าให้การเลือกโครงการ/ถังมาทับของที่พิมพ์ไว้เงียบๆ (เหมือน _soProjIdDirty ฝั่ง SO)
var _quoteProjIdDirty = false;
function quoteProjIdTouched() { _quoteProjIdDirty = true; _quoteLinkNotes(); }

function quoteLinkPipePick(pipeId) {
  var p = pipeId ? ST.getOne('pipeline', pipeId) : null;
  var pidEl = document.getElementById('editQuoteProjectId');
  if (p && pidEl && !_quoteProjIdDirty && pidNorm(p.projectId)) pidEl.value = p.projectId;
  // เลือกโครงการแล้วเติมชื่อโครงการให้ด้วยถ้ายังว่าง — ช่องนี้เอาไว้โชว์บนใบเสนอราคาที่ส่งลูกค้า
  var nameEl = document.getElementById('editQuoteProject');
  if (p && nameEl && !nameEl.value.trim()) nameEl.value = p.projectName || '';
  _quoteLinkNotes();
}

function quoteLinkRRPick(rrId) {
  var r = rrId ? ST.getOne('runrate', rrId) : null;
  var pidEl = document.getElementById('editQuoteProjectId');
  // ถังมีเลขของตัวเองเสมอ (saveRunRate บังคับกรอก) เลือกถังจึงเท่ากับเลือกเลขไปด้วย
  if (r && pidEl && !_quoteProjIdDirty) pidEl.value = r.projectId || '';
  _quoteLinkNotes();
}

// สร้างถังใหม่กลางคันโดยไม่เสียของที่กรอกค้างไว้ — ฟอร์มถังเป็น modal ซ้อนบนหน้าใบเสนอราคา ปิดแล้วกลับมา
// หน้าเดิมที่ค่ายังอยู่ครบ แล้วเลือกถังที่เพิ่งสร้างให้เลย
function quoteNewRunrate() {
  if (typeof showRunRateM !== 'function') { toast('เปิดฟอร์มถัง Run rate ไม่ได้'); return; }
  var dealerId = (document.getElementById('editQuoteDealer') || {}).value || '';
  var typed = pidNorm((document.getElementById('editQuoteProjectId') || {}).value);
  showRunRateM(null, dealerId, function(saved) {
    var sel = document.getElementById('editQuoteRunrateId');
    if (sel) {
      sel.innerHTML = _quoteRunrateOptionsHtml(dealerId, saved.id);
      sel.value = saved.id;
    }
    var pidEl = document.getElementById('editQuoteProjectId');
    if (pidEl) pidEl.value = saved.projectId || '';
    _quoteProjIdDirty = false;
    _quoteLinkNotes();
    toast('✅ ผูกถัง ' + (saved.projectId || '') + ' กับใบเสนอราคานี้แล้ว');
  });
  // เลขที่พิมพ์ค้างไว้ในใบเสนอราคา เอาไปตั้งต้นให้ในฟอร์มถัง จะได้ไม่ต้องพิมพ์ซ้ำ
  if (typed) { var el = document.getElementById('rr_pid'); if (el && !el.value) { el.value = typed; if (typeof _rrPidNote === 'function') _rrPidNote(); } }
}

// คำเตือนสดใต้ช่อง Project ID + ใต้ช่องถัง — บอกตั้งแต่ตอนกรอกว่าจะเกิดอะไรตอนบันทึก
function _quoteLinkNotes() {
  var pidEl = document.getElementById('editQuoteProjectId');
  var note = document.getElementById('editQuoteProjIdNote');
  var type = (document.getElementById('editQuoteLinkType') || {}).value || 'project';
  if (pidEl && note) {
    var typed = pidNorm(pidEl.value);
    var msg = '', color = '';
    if (!typed) {
      msg = 'ยังไม่มีเลขก็เว้นไว้ได้ — ค่อยมาเติมทีหลัง หรือไปเติมตอนเปิด SO ก็ได้';
    } else if (type === 'project') {
      var pipeId = (document.getElementById('editQuotePipelineId') || {}).value || '';
      var p = pipeId ? ST.getOne('pipeline', pipeId) : null;
      var onPipe = p ? pidNorm(p.projectId) : '';
      if (!p) { msg = 'จะบันทึกไว้กับใบเสนอราคานี้ — ผูกโครงการทีหลังแล้วค่อยเขียนกลับก็ได้'; }
      else if (pidSame(typed, onPipe)) { msg = '✓ ตรงกับที่บันทึกไว้ในโครงการแล้ว'; color = 'var(--text2)'; }
      else if (onPipe) { msg = '⚠️ ไม่ตรงกับของเดิมในโครงการ (' + onPipe + ') — ตอนบันทึกจะถามก่อนว่าจะแก้ต้นทางไหม'; color = 'var(--warn, #f59e0b)'; }
      else { msg = '↩︎ ตอนบันทึกจะเขียนกลับไปที่โครงการให้ด้วย (นับเป็นลงทะเบียน CRM แล้ว)'; color = 'var(--ok, #10b981)'; }
    } else {
      var rrId = (document.getElementById('editQuoteRunrateId') || {}).value || '';
      var r = rrId ? ST.getOne('runrate', rrId) : null;
      if (!r) { msg = 'ยังไม่ได้ผูกถัง — กด “➕ ถังใหม่” หรือเลือกถังที่มีอยู่ ไม่งั้นยอดจะยังไม่เข้าถังไหน'; color = 'var(--warn, #f59e0b)'; }
      else if (pidSame(typed, r.projectId)) { msg = '✓ ตรงกับถังที่เลือกไว้'; color = 'var(--text2)'; }
      else { msg = '⚠️ ไม่ตรงกับเลขของถังที่เลือก (' + (r.projectId || '-') + ') — ยอดจะเข้าถังตามที่เลือก ไม่ใช่ตามเลขที่พิมพ์'; color = 'var(--warn, #f59e0b)'; }
    }
    // รูปแบบเลขแปลกก็เตือนพ่วงไปด้วย แต่ไม่ไปแทนข้อความเรื่องการผูก ซึ่งสำคัญกว่า
    var fmt = typed ? pidFormatWarning(typed) : '';
    note.textContent = msg + (fmt ? '  ·  ⚠️ ' + fmt : '');
    note.style.color = fmt && !color ? 'var(--warn, #f59e0b)' : color;
  }

  var rrNote = document.getElementById('editQuoteRRNote');
  if (rrNote) {
    var rid = (document.getElementById('editQuoteRunrateId') || {}).value || '';
    var rr = rid ? ST.getOne('runrate', rid) : null;
    rrNote.textContent = rr
      ? 'ยอดของ SO ที่เปิดจากใบนี้จะไปรวมในถัง ' + (rr.projectId || '(ไม่มีเลข)') +
        ' — ตอนนี้มี ' + ((typeof _rrSOs === 'function') ? _rrSOs(rr.id).length : 0) + ' ใบอยู่ในถังแล้ว'
      : '';
    rrNote.style.color = 'var(--text2)';
  }
}

// ✅ ฟังก์ชันใหม่: Render Edit Page โดยตรง (ไม่ต้องพึ่ง editQuotation)
function renderEditQuotationPage(quote) {
  if (!quote) {
    toast('❌ ไม่พบข้อมูล');
    go('quotationV2');
    return;
  }
  
  currentQuoteId = quote.id;
  quotationItems = quote.items ? JSON.parse(JSON.stringify(quote.items)) : [];
  quoteExtraDiscounts = quote.extraDiscounts ? JSON.parse(JSON.stringify(quote.extraDiscounts)) : [];
  // จำสภาพรายการสินค้าตอนเปิดฟอร์ม ไว้เทียบตอนกดบันทึกว่าเปลี่ยนไปไหม (ใช้ตัดสินใจว่าจะถามสร้าง revision)
  window._quoteItemsSnapshot = JSON.stringify(quotationItems);
  selectedLevelForPrice = quote.levelUsed || 'B';
  window._quoteAttach = (quote.attachments || []).slice();
  quotationItemsFullscreen = false; // เข้าเพจใหม่/เปิดใบอื่น เริ่มมุมมองปกติเสมอ กัน overlay ค้างจากใบก่อนหน้า
  var _qiOv = document.getElementById('qiFullscreenOverlay');
  if (_qiOv) _qiOv.style.display = 'none';

  // ซ่อมค่าที่เป็น 0 อัตโนมัติตอนเปิด — เติมราคา + ต้นทุนจากแคตตาล็อกให้แถวที่ยังว่าง (ใบเก่าที่บันทึกก่อนแก้จะเติมให้เอง)
  quotationItems.forEach(function(it) {
    if (!it.name) return;
    var prod = (typeof Products !== 'undefined') ?
      ((it.sku && Products.getBySku ? Products.getBySku(it.sku) : null) || (Products.getByName ? Products.getByName(it.name) : null)) : null;
    if (!Number(it.unitPrice)) {
      var fixed = getModelPriceByLevelForQuote(it.name, selectedLevelForPrice) || 0;
      if (fixed > 0) { it.unitPrice = fixed; it.amount = (Number(it.quantity) || 1) * fixed; }
    }
    if (!Number(it.cost) && prod && Number(prod.cost) > 0) it.cost = Number(prod.cost);
  });
  
  var dealers = ST.getAll('dealers');
  var dealerOptions = '<option value="">-- เลือก Dealer --</option>';
  for (var i = 0; i < dealers.length; i++) {
    dealerOptions += '<option value="' + dealers[i].id + '"' + (quote.dealerId === dealers[i].id ? ' selected' : '') + '>' + sanitize(dealers[i].name) + ' (' + (dealers[i].level || '-') + ')</option>';
  }
  
  var levelOptions = '';
  var levels = ['RRP', 'S', 'A', 'B', 'Other'];
  var levelLabels = {
    'RRP': '💰 RRP (ราคาขายปลีก)',
    'S': '👑 S (Type 1)',
    'A': '⭐ A (Type 2)',
    'B': '📦 B (Type 3)',
    'Other': '🔄 Other (Type 4)'
  };
  for (var i = 0; i < levels.length; i++) {
    levelOptions += '<option value="' + levels[i] + '"' + (quote.levelUsed === levels[i] ? ' selected' : '') + '>' + levelLabels[levels[i]] + '</option>';
  }
  
  var statusOptions = '';
  for (var i = 0; i < quoteStatusList.length; i++) {
    var s = quoteStatusList[i];
    statusOptions += '<option value="' + s + '"' + (quote.status === s ? ' selected' : '') + '>' + quoteStatusLabels[s] + '</option>';
  }
  
  var html = '<div style="max-width:1200px;margin:0 auto;padding:16px">';
  html += '<div class="bc"><a onclick="go(\'quotationV2\')">💰 Quotation</a><span class="sep">›</span><span class="cur">' + qcopyHtml(quote.quoteNo) + '</span></div>';
  html += (typeof _sourceTaskBackLinkHtml === 'function') ? _sourceTaskBackLinkHtml(quote.sourceTaskId) : '';
  if (quote.revisionNum) {
    html += '<div class="hint" style="margin-bottom:10px">🔀 ฉบับแก้ไข #' + quote.revisionNum + ' จาก <a onclick="editQuotation(\'' + quote.revisionOf + '\')" style="color:var(--accent)">' + sanitize(quote.baseQuoteNo || '-') + '</a></div>';
  } else {
    var revs = _quoteRevisionsOf(quote.id);
    if (revs.length) {
      var latest = revs[revs.length - 1];
      html += '<div class="hint" style="margin-bottom:10px">🔀 มีฉบับแก้ไข ' + revs.length + ' ฉบับ — ล่าสุด <a onclick="editQuotation(\'' + latest.id + '\')" style="color:var(--accent)">' + sanitize(latest.quoteNo) + '</a></div>';
    }
  }
  // reverse link: ใบเสนอราคานี้ถูกใช้สร้าง SO ไปแล้วหรือยัง (ดูจาก salesOrders.quotationId)
  var _linkedSOs = (typeof ST !== 'undefined') ? ST.getAll('salesOrders').filter(function(s) { return s.quotationId === quote.id; }) : [];
  if (_linkedSOs.length) {
    html += '<div class="hint" style="margin-bottom:10px">📦 ใช้สร้าง SO แล้ว: ' + _linkedSOs.map(function(s) {
      return '<a href="#" onclick="go(\'soDetail\',{soId:\'' + s.id + '\'});return false" style="color:var(--accent)">' + sanitize(s.soNumber || '-') + '</a>';
    }).join(', ') + '</div>';
  }
  
  // Form Card
  html += '<div class="card" style="margin-bottom:16px">';
  html += '<h2>✏️ แก้ไขใบเสนอราคา <span class="ml"><button class="btn bsm bd" onclick="deleteQuotation(\'' + quote.id + '\')">🗑️ ลบ</button></span></h2>';
  
  html += '<div class="fr"><div class="fg"><label>🏪 Dealer *</label><select id="editQuoteDealer" class="fm-input" onchange="editQuoteDealerChanged()">' + dealerOptions + '</select></div>';
  html += '<div class="fg"><label>📄 เลขที่</label><input type="text" id="editQuoteNo" class="fm-input" value="' + sanitize(quote.quoteNo) + '"></div></div>';

  html += '<div class="fg"><label>🏗️ ชื่อโครงการ</label><input type="text" id="editQuoteProject" class="fm-input" value="' + sanitize(quote.projectName || '') + '" placeholder="ชื่อโครงการ (ดึงจาก Pipeline อัตโนมัติ ถ้าสร้างจากโครงการ)"></div>';

  html += _quoteLinkSectionHtml(quote);
  
  html += '<div class="fr"><div class="fg"><label>📅 วันที่เริ่ม</label><input type="text" id="editQuoteValidFrom" class="fm-input dp" value="' + quote.validFrom + '"></div>';
  html += '<div class="fg"><label>📅 หมดอายุ</label><input type="text" id="editQuoteValidTo" class="fm-input dp" value="' + quote.validTo + '"></div></div>';
  
  html += '<div class="fr"><div class="fg"><label>💰 ระดับราคา</label><select id="editQuoteLevel" class="fm-input" onchange="editQuoteLevelChanged()">' + levelOptions + '</select></div>';
  html += '<div class="fg"><label>💳 เงื่อนไขชำระเงิน</label><input type="text" id="editQuotePaymentTerm" class="fm-input" value="' + sanitize(quote.paymentTerm) + '"></div></div>';
  
  html += '<div class="fr"><div class="fg"><label>📄 PO No.</label><input type="text" id="editQuotePoNo" class="fm-input" value="' + sanitize(quote.poNo || '') + '"></div>';
  html += '<div class="fg"><label>👤 Quoted by</label><input type="text" id="editQuoteQuotedBy" class="fm-input" value="' + sanitize(quote.quotedBy) + '"></div></div>';

  html += '<div class="fr"><div class="fg"><label>📦 SO No. (Sales Order)</label><input type="text" id="editQuoteSoNo" class="fm-input" value="' + sanitize(quote.soNo || '') + '" placeholder="เลข SO — กรอกตอนสร้าง Sales Order"></div>';
  html += '<div class="fg"><label>🧾 Invoice No.</label><input type="text" id="editQuoteInvoiceNo" class="fm-input" value="' + sanitize(quote.invoiceNo || '') + '" placeholder="เลข Invoice — กรอกภายหลังตอนวางบิล"></div></div>';
  
  html += '<div class="fr"><div class="fg"><label>📊 สถานะ</label><select id="editQuoteStatus" class="fm-input">' + statusOptions + '</select></div>';
  html += '<div class="fg"></div></div>';
  
  html += '<div class="fg"><label>📝 หมายเหตุ</label><textarea id="editQuoteRemark" rows="2" class="fm-input">' + sanitize(quote.remark || '') + '</textarea></div>';
  html += attachUploadHtml('_quoteAttach', 'quotations', '📷 รูปแนบ (PO ลูกค้า/ใบเสนอราคาเซ็นกลับ/สัญญา)');
  html += '</div>';
  
  // Products Section
  html += '<div class="card" style="margin-bottom:16px">';
  html += '<h2>📦 รายการสินค้า <span class="ml"><button id="btnToggleCost" class="btn bsm ' + (showQuotationCost ? 'bp' : 'bo') + '" onclick="toggleQuotationCostView()" title="แสดง/ซ่อนต้นทุน-กำไร">📊 กำไร</button>' +
    '<button class="btn bsm bo" onclick="toggleQuotationItemsFullscreen()" title="ขยายเต็มจอ — เห็นทุกคอลัมน์โดยไม่ต้องเลื่อน">⛶ ขยายเต็มจอ</button>' +
    '<button class="btn bsm bo" onclick="showExportQTTemplateM(quotationItems, ' + jsArg(quote.quoteNo || 'QT') + ', ' + jsArg(quote.projectName || quote.dealerName || '') + ')" title="Export รายการสินค้าเป็นไฟล์ QT Template ของบริษัท สำหรับ import เข้าระบบ">📤 Export QT Template</button></span></h2>';

  // ส่วนลดเงินสด (กรณีลูกค้าชำระเงินสด) — ตั้งค่าเดียวแล้วกดใส่ให้ทุกแถวในตารางด้านล่างได้เลย ไม่ต้องกรอกทีละรายการ
  html += '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:10px;padding:8px 10px;background:var(--bg2);border-radius:8px">' +
    '<span style="font-size:13px">💵 ส่วนลดเงินสด:</span>' +
    '<input type="number" id="qiCashDiscAll" value="0.5" min="0" max="100" step="0.1" style="width:60px;text-align:center;padding:4px">' +
    '<span style="font-size:13px">%</span>' +
    '<button class="btn bsm bo" onclick="applyCashDiscountToAllItems()" title="ใส่ส่วนลดเงินสด % นี้ให้ทุกรายการในตาราง">ใช้กับทุกรายการ</button>' +
    '<span style="font-size:11px;color:var(--text2)">หรือแก้ทีละแถวในช่อง "ส่วนลดเงินสด %" ของตารางด้านล่าง</span>' +
    '</div>';

  // Solution preset chips — เอา pattern จาก Quick Price Estimator มาใช้ซ้ำ กดทีเดียวเพิ่มได้หลายรายการพร้อมราคาตาม Level ของใบนี้
  html += '<div id="quoteSolutionChipZone"></div>';

  // Add product row with autocomplete
  html += '<div style="display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap;align-items:flex-end">';
  html += '<div class="fg" style="flex:3;position:relative"><label>🔍 เลือกสินค้า (พิมพ์ชื่อหรือ SKU ค้นหา — เจอแล้วกด Enter เพิ่มได้เลย)</label>';
  html += '<input type="text" id="newItemModel" class="fm-input" placeholder="พิมพ์ชื่อสินค้าหรือ SKU..." autocomplete="off" oninput="_qiaFilterSuggest()" onkeydown="_qiaSuggestKeydown(event)">';
  html += '<div id="newItemSuggestBox" class="pqa-suggest" style="display:none"></div>';
  html += '</div>';
  html += '<div class="fg" style="width:100px"><label>🔢 จำนวน</label><input type="number" id="newItemQty" class="fm-input" value="1" min="1" onkeydown="if(event.key===\'Enter\'){event.preventDefault();addQuotationItemFromInput();}"></div>';
  html += '<div><button class="btn bp" onclick="addQuotationItemFromInput()" style="margin-bottom:4px;background:#22c55e">➕ เพิ่มสินค้า</button>' +
    '<button class="btn bo" type="button" onclick="openProductPicker({showPrice:true, onAdd:pickerAddToQuote})" title="เลือกจากแคตตาล็อก (แนะนำ/ค้นหา)" style="margin-bottom:4px;margin-left:4px">📋 แคตตาล็อก</button>' +
    '<button class="btn bo" type="button" onclick="showAddOtherItemM()" title="เพิ่มสินค้านอกรายการสินค้าทั้งหมด (ไม่ปนกับ Stock/DJI) — เช่นสินค้าอื่นๆที่ไม่เกี่ยว DJI" style="margin-bottom:4px;margin-left:4px">🏷️ สินค้าอื่นๆ</button>' +
    '<button class="btn bo" type="button" onclick="showPasteQuoteItemsM()" title="วางข้อความรายการสินค้าที่ copy มา (ลำดับ, SKU, ชื่อสินค้า, จำนวน, ราคาต่อหน่วย, รวม) แล้วให้ระบบแยกเป็นรายการให้" style="margin-bottom:4px;margin-left:4px">📥 Paste รายการ</button></div>';
  html += '</div>';
  _qiaBindOutsideClose();
  
  html += '<div id="quotationItemsContainer"></div>';
  html += '</div>';
  
  // Summary Card
  html += '<div class="card" style="margin-bottom:16px">';
  html += '<h2>💰 สรุป</h2>';
  html += '<div style="max-width:400px;margin-left:auto">';
  html += '<div class="fr" style="justify-content:space-between;padding:4px 0"><span>Gross Total:</span><span id="quoteGrossTotal" style="font-weight:700">0 ฿</span></div>';
  html += '<div id="quoteCashDiscountRow" class="fr" style="justify-content:space-between;padding:4px 0"><span>ส่วนลดเงินสด (ต่อรายการ):</span><span id="quoteCashDiscountAmount" style="font-weight:700;color:#f59e0b">0 ฿</span></div>';
  html += '<div id="quoteExtraDiscountRow" class="fr" style="justify-content:space-between;padding:4px 0"><span>ส่วนลดอื่นๆ:</span><span id="quoteExtraDiscountAmount" style="font-weight:700;color:#f59e0b">0 ฿</span></div>';
  html += '<div id="quoteExtraDiscountsZone" style="margin:2px 0"></div>';
  html += '<div style="text-align:right;margin:2px 0 6px"><button class="btn bsm bo" type="button" onclick="addQuoteExtraDiscount()">➕ เพิ่มส่วนลดอื่นๆ (กำหนดเอง)</button></div>';
  html += '<div id="quoteDiscountRow" class="fr" style="justify-content:space-between;padding:4px 0"><span>ส่วนลดท้ายบิล (<input type="number" id="quoteDiscountPercent" style="width:60px;text-align:center" value="0" min="0" max="100" onchange="recalculateQuotationTotal();renderQuotationItemsTable()"> %):</span><span id="quoteDiscountAmount" style="font-weight:700">0 ฿</span></div>';
  html += '<div class="fr" style="justify-content:space-between;padding:4px 0;border-top:1px solid var(--border);margin-top:4px;padding-top:8px"><span>Net Amount:</span><span id="quoteNetAmount" style="font-weight:700">0 ฿</span></div>';
  html += '<div class="fr" style="justify-content:space-between;padding:4px 0"><span>VAT 7%:</span><span id="quoteVatAmount" style="font-weight:700">0 ฿</span></div>';
  html += '<div class="fr" style="justify-content:space-between;padding:6px 0;border-top:2px solid var(--accent);margin-top:4px;padding-top:8px"><span style="font-weight:800">TOTAL:</span><span id="quoteTotalAmount" style="font-weight:800;color:#22c55e;font-size:18px">0 ฿</span></div>';
  html += '<div id="quoteCostSummary" style="display:none;margin-top:12px;padding-top:12px;border-top:1px dashed var(--border)">';
  html += '<div class="fr" style="justify-content:space-between;padding:4px 0"><span style="opacity:.7">ต้นทุนรวม (Ex VAT):</span><span id="quoteTotalCost" style="color:#f59e0b;font-weight:700">0 ฿</span></div>';
  html += '<div class="fr" style="justify-content:space-between;padding:4px 0"><span style="opacity:.7">กำไรขั้นต้น:</span><span id="quoteGrossProfit" style="color:#22c55e;font-weight:700">0 ฿</span></div>';
  html += '<div class="fr" style="justify-content:space-between;padding:4px 0"><span style="opacity:.7">Gross Margin %:</span><span id="quoteMarginPct" style="font-weight:800;font-size:16px">0%</span></div>';
  html += '</div>';
  html += '</div></div>';
  
  // Contacts Card
  html += '<div class="card" style="margin-bottom:16px">';
  html += '<h2>👤 ผู้ติดต่อ <span class="ml"><button class="btn bsm bp" onclick="showAddQuoteContactModal()">➕</button></span></h2>';
  html += '<div id="quoteContactsContainer">';
  if (quote.contacts && quote.contacts.length) {
    for (var i = 0; i < quote.contacts.length; i++) {
      var c = quote.contacts[i];
      html += '<div class="contact-item" style="display:flex;align-items:center;gap:8px;padding:8px;background:var(--bg2);border-radius:8px;margin-bottom:6px">';
      html += '<div style="flex:1"><strong>' + sanitize(c.name) + '</strong>' + (c.role ? ' (' + sanitize(c.role) + ')' : '') + '<br><span style="font-size:11px">📧 ' + (c.email || '-') + ' • 📞 ' + (c.phone || '-') + '</span></div>';
      html += '<button class="btn bsm bd" onclick="removeQuoteContact(' + i + ')">🗑️</button></div>';
    }
  } else {
    html += '<div class="empty"><p>ยังไม่มีผู้ติดต่อ — กด ➔ เพื่อเพิ่ม</p></div>';
  }
  html += '</div></div>';
  
  // Action Buttons
  html += '<div class="bg" style="margin-top:16px;gap:8px;justify-content:center;flex-wrap:wrap">';
  html += '<button class="btn bp" onclick="saveCurrentQuotation()">💾 บันทึก</button>';
  html += '<button class="btn bo" onclick="previewQuotation(\'' + quote.id + '\')">👁️ Preview</button>';
  html += '<button class="btn bs" onclick="exportQuotationToPDF(\'' + quote.id + '\')">📎 PDF</button>';
  html += '<button class="btn bp" onclick="createSOFromQuotation(\'' + quote.id + '\')" style="background:#8b5cf6">📦 สร้าง SO</button>';
  html += '<button class="btn bo" onclick="sendQuotationEmail(\'' + quote.id + '\')">📧 ส่ง Email</button>';
  html += '<button class="btn bo" onclick="go(\'quotationV2\')">↩️ กลับ</button>';
  html += '</div></div>';
  
  document.getElementById('ct').innerHTML = html;

  renderQuotationItemsTable();
  renderQuoteSolutionChips();
  renderQuoteExtraDiscountsZone();
  recalculateQuotationTotal();
  _quoteProjIdDirty = false;
  _quoteLinkNotes();
}

// ✅ แก้ไข editQuotation ให้ใช้ renderEditQuotationPage
function editQuotation(quoteId) {
  loadQuotations();
  var quote = null;
  for (var i = 0; i < quotations.length; i++) {
    if (quotations[i].id === quoteId) { 
      quote = quotations[i]; 
      break; 
    }
  }
  if (!quote) { 
    toast('❌ ไม่พบข้อมูลใบเสนอราคา');
    go('quotationV2');
    return; 
  }
  renderEditQuotationPage(quote);
}
function editQuoteDealerChanged() {
  var dealerId = document.getElementById('editQuoteDealer').value;
  // รายการโครงการ/ถังผูกกับ Dealer เลยต้องกรองใหม่ทุกครั้งที่เปลี่ยน Dealer — ทำก่อน return กรณีล้าง Dealer
  // ไม่งั้นจะค้างรายการของเจ้าเดิมไว้ให้เลือกผิด (เหมือน _soFilterRunrateByDealer ฝั่ง SO)
  var pipeSel = document.getElementById('editQuotePipelineId');
  if (pipeSel) {
    var keepP = pipeSel.value;
    pipeSel.innerHTML = _quotePipelineOptionsHtml(dealerId, keepP);
    if (pipeSel.value !== keepP) pipeSel.value = '';
  }
  var rrSel = document.getElementById('editQuoteRunrateId');
  if (rrSel) {
    var keepR = rrSel.value;
    rrSel.innerHTML = _quoteRunrateOptionsHtml(dealerId, keepR);
    if (rrSel.value !== keepR) rrSel.value = '';
  }
  _quoteLinkNotes();

  if (!dealerId) return;
  var dealer = ST.getOne('dealers', dealerId);
  if (dealer && dealer.creditTerm) {
    var termInput = document.getElementById('editQuotePaymentTerm');
    if (termInput && (!termInput.value || termInput.value === '')) termInput.value = dealer.creditTerm;
  }
}

function editQuoteLevelChanged() {
  var newLevel = document.getElementById('editQuoteLevel').value;
  selectedLevelForPrice = newLevel;
  for (var i = 0; i < quotationItems.length; i++) {
    var newPrice = getModelPriceByLevelForQuote(quotationItems[i].name, newLevel);
    if (newPrice > 0) { // ไม่เขียนทับด้วย 0 — คงราคาเดิมไว้ถ้าหาราคาใหม่ไม่ได้
      quotationItems[i].unitPrice = newPrice;
      quotationItems[i].amount = (quotationItems[i].quantity || 1) * newPrice;
    }
    quotationItems[i].priceLevel = newLevel; // sync ป้าย Level ต่อแถว (_qiLevelChips) ด้วย ไม่งั้นป้ายค้างระดับเก่าทั้งที่ราคาเปลี่ยนแล้ว — เหมือน _qiSetItemLevel
  }
  renderQuotationItemsTable();
  recalculateQuotationTotal();
}

// สร้างใบเสนอราคาฉบับแก้ไข (revision) ใหม่ — ไม่ทับต้นฉบับ เลขที่ = เลขฐานเดิม + #N (revision ล่าสุด+1)
// อ่าน/เขียน localStorage ตรงๆ (ไม่พึ่ง global `quotations`) เพื่อให้เรียกข้ามไฟล์ได้ปลอดภัย เช่นจาก views-so.js ตอนสร้าง SO
function createQuoteRevision(originalId, fields) {
  var all = [];
  try { all = JSON.parse(localStorage.getItem('v7_quotations_v2') || '[]'); } catch (e) {}
  var original = all.filter(function(q) { return q.id === originalId; })[0];
  if (!original) return null;
  var baseNo = original.baseQuoteNo || original.quoteNo;
  var maxRev = all.filter(function(q) { return (q.baseQuoteNo || q.quoteNo) === baseNo; })
    .reduce(function(m, q) { return Math.max(m, Number(q.revisionNum) || 0); }, 0);
  var nextRev = maxRev + 1;
  var clone = JSON.parse(JSON.stringify(original));
  if (fields) Object.assign(clone, fields);
  clone.id = 'qt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
  clone.quoteNo = baseNo + '#' + nextRev;
  clone.baseQuoteNo = baseNo;
  clone.revisionOf = originalId;
  clone.revisionNum = nextRev;
  clone.createdAt = new Date().toISOString();
  clone.updatedAt = clone.createdAt;
  all.push(clone);
  localStorage.setItem('v7_quotations_v2', JSON.stringify(all));
  if (typeof quotations !== 'undefined') quotations = all;
  // ดันขึ้น Firestore ด้วย — ดู comment ใน createNewQuotation() (ไม่ใช้ตัวแปร quotations ทำ sync เพราะฟังก์ชันนี้
  // ตั้งใจไม่พึ่ง global ตัวนั้นเพื่อให้เรียกข้ามไฟล์ได้ปลอดภัย — syncItemToFirebase รับ item ตรงๆ พอ)
  if (typeof syncItemToFirebase === 'function') syncItemToFirebase('quotations_v2', clone);
  return clone;
}

function _quoteRevisionsOf(originalId) {
  var all = [];
  try { all = JSON.parse(localStorage.getItem('v7_quotations_v2') || '[]'); } catch (e) {}
  return all.filter(function(q) { return q.revisionOf === originalId; })
    .sort(function(a, b) { return (Number(a.revisionNum) || 0) - (Number(b.revisionNum) || 0); });
}

function saveCurrentQuotation() {
  // อ่านค่าจากฟอร์ม
  var quoteNo = document.getElementById('editQuoteNo')?.value.trim();
  var dealerId = document.getElementById('editQuoteDealer')?.value;
  var dealerName = document.getElementById('editQuoteDealer')?.options[document.getElementById('editQuoteDealer').selectedIndex]?.text || '';
  var validFrom = dpG('editQuoteValidFrom') || _td();
  var validTo = dpG('editQuoteValidTo') || addD(_td(), 30);
  var levelUsed = document.getElementById('editQuoteLevel')?.value || 'B';
  var paymentTerm = document.getElementById('editQuotePaymentTerm')?.value || '';
  var poNo = document.getElementById('editQuotePoNo')?.value.trim() || '';
  var soNo = document.getElementById('editQuoteSoNo')?.value.trim() || '';
  var invoiceNo = document.getElementById('editQuoteInvoiceNo')?.value.trim() || '';
  var projectName = document.getElementById('editQuoteProject')?.value.trim() || '';
  var quotedBy = document.getElementById('editQuoteQuotedBy')?.value.trim() || (getConfig().saleName || 'Siwawong');
  var status = document.getElementById('editQuoteStatus')?.value || 'draft';
  var remark = document.getElementById('editQuoteRemark')?.value.trim() || '';
  
  if (!quoteNo) { toast('กรุณาใส่เลขที่'); return; }

  // ---- การผูกงาน + Project ID ----
  // อย่างใดอย่างหนึ่งเท่านั้น: โครงการ หรือ Run rate — ล้างอีกฝั่งทิ้งเสมอ ไม่ให้ยอดก้อนเดียวถูกนับสองที่
  // (กติกาเดียวกับ saveCreateSO ใน views-so.js)
  var linkType = document.getElementById('editQuoteLinkType')?.value || 'project';
  var linkPipelineId = document.getElementById('editQuotePipelineId')?.value || '';
  var linkRunrateId = document.getElementById('editQuoteRunrateId')?.value || '';
  var linkProjectId = pidNorm(document.getElementById('editQuoteProjectId')?.value);
  if (linkType === 'runrate') linkPipelineId = ''; else linkRunrateId = '';

  // รูปแบบเลขแปลก = เตือนแล้วให้ตัดสินใจ ไม่บล็อก เพราะต้องพิมพ์เลขคร่าวๆ ไว้ก่อนแล้วมาแก้ทีหลังได้
  var pidWarn = pidFormatWarning(linkProjectId);
  if (pidWarn && !confirm('⚠️ ' + pidWarn + '\n\nที่กรอก: ' + linkProjectId + '\n\nตกลง = บันทึกตามนี้  ยกเลิก = กลับไปแก้')) return;

  // เขียน Project ID กลับไปที่โครงการต้นทางให้ด้วย — ทำก่อนบันทึกใบ เพราะเกี่ยวกับ Pipeline ไม่ใช่ตัวใบ
  // จึงต้องเกิดเหมือนกันทั้งเส้นทางบันทึกทับและเส้นทางสร้างฉบับแก้ไข
  if (linkType === 'project' && linkProjectId && linkPipelineId) {
    pidWriteBackToPipeline(linkPipelineId, linkProjectId, 'กรอกในใบเสนอราคา ' + quoteNo);
  }
  // ใบนี้ระบุประเภทไว้แล้ว ถ้าทะเบียน Project ID ยังไม่รู้ว่าเลขนี้เป็นอะไร ก็บันทึกให้จากตรงนี้ได้เลย
  if (typeof djpNoteKindFromDoc === 'function') djpNoteKindFromDoc(linkProjectId, linkType);
  
  // ✅ คำนวณ totals จาก quotationItems + ส่วนลดเงินสดต่อรายการ + ส่วนลดอื่นๆ ปัจจุบัน (สูตรเดียวกับหน้าจอ — ดู computeQuoteTotals)
  var discountPercentElem = document.getElementById('quoteDiscountPercent');
  var discountPercent = discountPercentElem ? (parseFloat(discountPercentElem.value) || 0) : 0;
  var st = computeQuoteTotals(quotationItems, quoteExtraDiscounts, discountPercent);

  var updatedFields = {
    quoteNo: quoteNo, dealerId: dealerId, dealerName: dealerName, levelUsed: levelUsed,
    validFrom: validFrom, validTo: validTo, paymentTerm: paymentTerm, quotedBy: quotedBy,
    poNo: poNo, soNo: soNo, invoiceNo: invoiceNo, projectName: projectName,
    // ผูกกับโครงการหรือถัง Run rate + Project ID ที่ถือไว้ — SO ที่เปิดจากใบนี้จะสืบทอดไปต่อ (ดู _soFillFromQuote)
    linkType: linkType, pipelineId: linkPipelineId, runrateId: linkRunrateId, projectId: linkProjectId,
    items: JSON.parse(JSON.stringify(quotationItems)),
    extraDiscounts: st.extraBreakdown, // เก็บพร้อม amount ที่คำนวณไว้แล้ว (ชื่อ/ประเภท/ค่า/ยอดลด) ให้ Preview ใช้ได้ตรงๆ ไม่ต้องคำนวณซ้ำ
    grossTotal: st.grossTotal, cashDiscountTotal: st.cashDiscountTotal,
    extraDiscountTotal: st.extraDiscountTotal, discountPercent: discountPercent, discountAmount: st.discountAmount,
    netAmount: st.netAmount, vatPercent: 7, vatAmount: st.vatAmount, totalAmount: st.totalAmount,
    remark: remark, status: status, attachments: window._quoteAttach || [],
    updatedAt: new Date().toISOString()
  };

  // รายการสินค้าเปลี่ยนไปจากตอนเปิดฟอร์ม — ถามว่าจะเก็บเป็นฉบับแก้ไข (revision) ใหม่ไหม แทนที่จะทับต้นฉบับเงียบๆ
  var itemsChanged = JSON.stringify(quotationItems) !== (window._quoteItemsSnapshot || '[]');
  if (itemsChanged && confirm('รายการสินค้าเปลี่ยนไปจากต้นฉบับ\nต้องการบันทึกเป็นฉบับแก้ไข (revision) ใหม่ไหม?\n\nตกลง = สร้างฉบับแก้ไขใหม่ (เก็บต้นฉบับไว้)\nยกเลิก = บันทึกทับฉบับเดิมตามปกติ')) {
    var rev = createQuoteRevision(currentQuoteId, updatedFields);
    if (rev) {
      toast('🆕 สร้างฉบับแก้ไข ' + rev.quoteNo);
      editQuotation(rev.id);
      return;
    }
  }

  // ✅ อัปเดต quote ใน array (บันทึกทับฉบับเดิม)
  var savedQuote = null;
  for (var i = 0; i < quotations.length; i++) {
    if (quotations[i].id === currentQuoteId) {
      Object.assign(quotations[i], updatedFields);
      savedQuote = quotations[i];
      break;
    }
  }

  // ✅ บันทึก
  localStorage.setItem('v7_quotations_v2', JSON.stringify(quotations));
  // ดันขึ้น Firestore ด้วย — เดิมจุดนี้เขียนแค่ localStorage เฉยๆ ไม่เคย sync เลย ทั้งที่ quotations_v2 มี
  // listener (initFirebaseListeners) คอยดึงจาก Firestore มาทับ localStorage ทุกครั้งที่เปิดแอป พอไม่มีอะไร push
  // ขึ้นไปเลย พอกด "บันทึก" แล้วรีเฟรช/เปิดเครื่องใหม่ ใบที่เพิ่งบันทึกก็หายไปเพราะโดนของเก่า/ว่างจาก Firestore
  // เขียนทับ (พบจากผู้ใช้แจ้ง 2026-09-24)
  if (savedQuote && typeof syncItemToFirebase === 'function') syncItemToFirebase('quotations_v2', savedQuote);

  toast('💾 บันทึกใบเสนอราคาแล้ว');
  go('quotationV2');
}
function deleteQuotation(quoteId) {

  // ✅ โหลดข้อมูลปัจจุบัน
  var currentQuotes = [];
  try {
    currentQuotes = JSON.parse(localStorage.getItem('v7_quotations_v2') || '[]');
  } catch(e) {}

  var _undoQuote = currentQuotes.find(function(q) { return q.id === quoteId; });

  // ✅ กรองเอารายการที่ต้องการลบออก
  var newQuotes = currentQuotes.filter(function(q) { return q.id !== quoteId; });

  // ✅ บันทึก
  localStorage.setItem('v7_quotations_v2', JSON.stringify(newQuotes));

  // ✅ อัปเดต global array
  quotations = newQuotes;

  // ✅ ลบจาก Firebase
  if (typeof db !== 'undefined' && typeof CURRENT_USER !== 'undefined' && CURRENT_USER) {
    db.collection('users').doc(CURRENT_USER.uid).collection('quotations_v2').doc(quoteId).delete().catch(function(e) {
      console.warn('Firebase delete error:', e);
    });
  }

  // ✅ กลับไปหน้ารายการ
  go('quotationV2');

  showUndoToast('🗑️ ลบใบเสนอราคาแล้ว', function() {
    if (!_undoQuote) return;
    quotations.push(_undoQuote);
    localStorage.setItem('v7_quotations_v2', JSON.stringify(quotations));
    if (typeof db !== 'undefined' && typeof CURRENT_USER !== 'undefined' && CURRENT_USER) {
      db.collection('users').doc(CURRENT_USER.uid).collection('quotations_v2').doc(quoteId).set(_undoQuote).catch(function(e) {
        console.warn('Firebase restore error:', e);
      });
    }
    editQuotation(quoteId);
    toast('↩️ กู้คืนใบเสนอราคาแล้ว');
  });
}
// ================================================================
// QUOTATION CONTACTS
// ================================================================

function showAddQuoteContactModal() {
  var html = '<div class="modal-overlay" onclick="if(event.target===this)closeModal()"><div class="modal-container" style="max-width:450px">';
  html += '<div class="modal-header"><h3>➕ เพิ่มผู้ติดต่อ</h3><button class="modal-close" onclick="closeModal()">✕</button></div>';
  html += '<div class="modal-body">';
  html += '<div class="fg"><label>👤 ชื่อ *</label><input type="text" id="newContactName" class="fm-input" placeholder="เช่น คุณสมชาย"></div>';
  html += '<div class="fg"><label>💼 ตำแหน่ง</label><input type="text" id="newContactRole" class="fm-input" placeholder="เช่น Manager"></div>';
  html += '<div class="fr"><div class="fg"><label>📧 Email</label><input type="email" id="newContactEmail" class="fm-input" placeholder="email@company.com"></div>';
  html += '<div class="fg"><label>📞 เบอร์โทร</label><input type="tel" id="newContactPhone" class="fm-input" placeholder="088-xxx-xxxx"></div></div>';
  html += '</div><div class="modal-footer"><button class="btn" onclick="closeModal()">ยกเลิก</button><button class="btn btn-primary" onclick="addQuoteContact()">💾 เพิ่ม</button></div></div></div>';
  document.body.insertAdjacentHTML('beforeend', html);
}

function addQuoteContact() {
  var name = document.getElementById('newContactName').value.trim();
  if (!name) { toast('กรุณาใส่ชื่อ'); return; }
  var role = document.getElementById('newContactRole').value.trim();
  var email = document.getElementById('newContactEmail').value.trim();
  var phone = document.getElementById('newContactPhone').value.trim();
  
  for (var i = 0; i < quotations.length; i++) {
    if (quotations[i].id === currentQuoteId) {
      if (!quotations[i].contacts) quotations[i].contacts = [];
      quotations[i].contacts.push({ name: name, role: role, email: email, phone: phone });
      break;
    }
  }
  
  closeModal();
  editQuotation(currentQuoteId);
}

function removeQuoteContact(idx) {
  for (var i = 0; i < quotations.length; i++) {
    if (quotations[i].id === currentQuoteId) {
      quotations[i].contacts.splice(idx, 1);
      break;
    }
  }
  editQuotation(currentQuoteId);
}

// ================================================================
// QUOTATION PREVIEW & PDF
// ================================================================

function previewQuotation(quoteId) {
  // ✅ โหลดข้อมูลล่าสุดจาก localStorage
  var latestQuotes = [];
  try {
    latestQuotes = JSON.parse(localStorage.getItem('v7_quotations_v2') || '[]');
  } catch(e) {}
  
  var quote = null;
  for (var i = 0; i < latestQuotes.length; i++) {
    if (latestQuotes[i].id === quoteId) {
      quote = latestQuotes[i];
      break;
    }
  }
  
  if (!quote) { 
    toast('ไม่พบข้อมูล'); 
    return; 
  }
  
  // ที่เหลือเหมือนเดิม...
  var dealer = ST.getOne('dealers', quote.dealerId) || { name: quote.dealerName, address: '', phone: '', email: '' };
  var companyName = 'SIS Distribution (Thailand) PLC';
  var companyAddress = '9 G-Tower, 9th Floor, Room 901, Ratchadaphisek Road, Din Daeng, Bangkok 10400';
  var companyTel = '088-9465149';
  var companyTax = '0105563027693';
  
  var itemsHtml = '';
  var hasCashDiscount = (quote.items || []).some(function(it) { return (Number(it.cashDiscountPercent) || 0) > 0; });
  for (var i = 0; i < quote.items.length; i++) {
    var item = quote.items[i];
    var itemAmt = Number(item.amount) || 0;
    var itemCashPct = Number(item.cashDiscountPercent) || 0;
    var itemCashAmt = round2(itemAmt * itemCashPct / 100);
    var itemNetAmt = round2(itemAmt - itemCashAmt);
    itemsHtml += '<tr>';
    itemsHtml += '<td style="padding:8px;text-align:center">' + (i + 1) + '</td>';
    itemsHtml += '<td style="padding:8px">' + sanitize(item.sku || '-') + '</td>';
    itemsHtml += '<td style="padding:8px">' + sanitize(item.name) + '</td>';
    itemsHtml += '<td style="padding:8px;text-align:center">' + (item.quantity || 1) + '</td>';
    itemsHtml += '<td style="padding:8px;text-align:right">' + formatNumber(item.unitPrice) + '</td>';
    if (hasCashDiscount) itemsHtml += '<td style="padding:8px;text-align:center">' + (itemCashPct > 0 ? itemCashPct + '%' : '-') + '</td>';
    itemsHtml += '<td style="padding:8px;text-align:right;font-weight:700">' + formatNumber(itemNetAmt) + '</td>';
    itemsHtml += '</tr>';
  }

  var showDiscount = quote.discountPercent && quote.discountPercent > 0;
  var showCashDiscount = quote.cashDiscountTotal && quote.cashDiscountTotal > 0;
  var extraDiscountsHtml = (quote.extraDiscounts || []).filter(function(d) { return (Number(d.amount) || 0) > 0; })
    .map(function(d) {
      var label = (d.name ? sanitize(d.name) : 'ส่วนลดอื่นๆ') + (d.type === 'amount' ? '' : ' (' + (Number(d.value) || 0) + '%)');
      return '<div class="summary-row"><span>' + label + ':</span><span>-' + formatNumber(d.amount) + ' ฿</span></div>';
    }).join('');
  
  var html = '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Quotation ' + quote.quoteNo + '</title>';
  html += '<style>';
  html += '*{margin:0;padding:0;box-sizing:border-box}';
  html += 'body{font-family:"Segoe UI","Noto Sans Thai",sans-serif;background:#fff;color:#1e293b;padding:20px}';
  html += '.invoice-container{max-width:1000px;margin:0 auto;background:#fff}';
  html += '.invoice-header{display:flex;justify-content:space-between;margin-bottom:30px;padding-bottom:20px;border-bottom:2px solid #2563eb}';
  html += '.company-info h1{font-size:24px;color:#2563eb;margin-bottom:4px}.company-info p{font-size:12px;color:#64748b;margin:2px 0}';
  html += '.invoice-title{text-align:right}.invoice-title h2{font-size:20px;color:#1e293b}.invoice-title p{font-size:12px;color:#64748b}';
  html += '.customer-info{display:flex;justify-content:space-between;margin-bottom:30px;padding:16px;background:#f8fafc;border-radius:12px}';
  html += '.customer-info h3{font-size:14px;color:#64748b;margin-bottom:4px}.customer-info p{font-size:14px;margin:2px 0}';
  html += '.items-table{width:100%;border-collapse:collapse;margin:20px 0}.items-table th{background:#f1f5f9;padding:12px;text-align:left;font-size:12px;font-weight:700;color:#64748b;border-bottom:2px solid #e2e8f0}';
  html += '.items-table td{padding:10px;border-bottom:1px solid #e2e8f0;font-size:13px}.items-table tr:hover td{background:#f8fafc}';
  html += '.summary{max-width:400px;margin-left:auto;margin-top:20px;padding-top:16px;border-top:2px solid #e2e8f0}';
  html += '.summary-row{display:flex;justify-content:space-between;padding:6px 0}.summary-total{display:flex;justify-content:space-between;align-items:baseline;font-weight:800;font-size:18px;color:#2563eb;border-top:2px solid #e2e8f0;margin-top:8px;padding-top:10px}';
  html += '.remark{margin-top:30px;padding:12px;background:#fef3c7;border-radius:8px;font-size:12px;color:#92400e}';
  html += '.footer{text-align:center;margin-top:40px;padding-top:20px;border-top:1px solid #e2e8f0;font-size:10px;color:#94a3b8}';
  html += '@media print{body{padding:0}.customer-info{background:#f1f5f9}.remark{background:#fef3c7}}';
  html += '</style></head><body>';
  
  html += '<div class="invoice-container">';
  html += '<div class="invoice-header"><div class="company-info"><h1>🚁 ' + companyName + '</h1><p>' + companyAddress + '</p><p>Tel: ' + companyTel + ' | Tax ID: ' + companyTax + '</p></div>';
  html += '<div class="invoice-title"><h2>PROFORMA INVOICE</h2><p>No. ' + sanitize(quote.quoteNo) + '</p><p>Date: ' + quote.validFrom + '</p><p>Valid Until: ' + quote.validTo + '</p></div></div>';
  
  html += '<div class="customer-info"><div><h3>🏪 Customer</h3><p><strong>' + sanitize(dealer.name) + '</strong></p><p>' + (dealer.address || '-') + '</p><p>Tel: ' + (dealer.phone || '-') + '</p></div>';
  html += '<div><h3>📋 Reference</h3><p>PO No.: ' + (quote.poNo || '-') + '</p><p>Payment Term: ' + sanitize(quote.paymentTerm) + '</p><p>Quoted by: ' + sanitize(quote.quotedBy) + '</p></div></div>';
  
  html += '<table class="items-table"><thead><tr><th>#</th><th>SKU</th><th>Description</th><th>QTY</th><th>Unit Price</th>' + (hasCashDiscount ? '<th>Cash Disc.</th>' : '') + '<th>Amount</th></tr></thead><tbody>' + itemsHtml + '</tbody></table>';

  html += '<div class="summary"><div class="summary-row"><span>Gross Total:</span><span>' + formatNumber(quote.grossTotal) + ' ฿</span></div>';
  if (showCashDiscount) html += '<div class="summary-row"><span>Cash Payment Discount:</span><span>-' + formatNumber(quote.cashDiscountTotal) + ' ฿</span></div>';
  html += extraDiscountsHtml;
  if (showDiscount) html += '<div class="summary-row"><span>Discount (' + quote.discountPercent + '%):</span><span>' + formatNumber(quote.discountAmount) + ' ฿</span></div>';
  html += '<div class="summary-row"><span>Net Amount:</span><span>' + formatNumber(quote.netAmount) + ' ฿</span></div>';
  html += '<div class="summary-row"><span>VAT 7%:</span><span>' + formatNumber(quote.vatAmount) + ' ฿</span></div>';
  html += '<div class="summary-total"><span>TOTAL PAYMENT:</span><span>' + formatNumber(quote.totalAmount) + ' ฿</span></div></div>';
  
  if (quote.remark) html += '<div class="remark">📝 ' + sanitize(quote.remark) + '</div>';
  
  html += '<div class="footer"><p>SIS Distribution (Thailand) PLC — DJI Authorized Distributor</p><p>This is a computer-generated document, no signature required.</p></div>';
  html += '</div></body></html>';
  
  var previewWindow = window.open();
  previewWindow.document.write(html);
  previewWindow.document.close();
}

function exportQuotationToPDF(quoteId) {
  previewQuotation(quoteId);
  setTimeout(function() {
    var win = window.open();
    if (win) win.print();
  }, 500);
  toast('📎 เปิดหน้า Preview แล้วกด Print เพื่อเซฟเป็น PDF');
}

function sendQuotationEmail(quoteId) {
  var quote = null;
  for (var i = 0; i < quotations.length; i++) {
    if (quotations[i].id === quoteId) { quote = quotations[i]; break; }
  }
  if (!quote) { toast('ไม่พบข้อมูล'); return; }
  
  var dealer = ST.getOne('dealers', quote.dealerId);
  var emails = [];
  if (quote.contacts && quote.contacts.length) {
    for (var i = 0; i < quote.contacts.length; i++) {
      if (quote.contacts[i].email) emails.push(quote.contacts[i].email);
    }
  }
  if (dealer && dealer.email) emails.push(dealer.email);
  
  var to = emails.join(',');
  var subject = encodeURIComponent('Proforma Invoice ' + quote.quoteNo + ' — ' + (dealer ? dealer.name : ''));
  var body = encodeURIComponent('Dear Sir,\n\nAttached is the proforma invoice ' + quote.quoteNo + ' for your reference.\n\nTotal Amount: ' + formatNumber(quote.totalAmount) + ' ฿\nValid Until: ' + quote.validTo + '\n\nBest Regards,\n' + (quote.quotedBy || 'Siwawong') + '\nSIS Distribution (Thailand) PLC');
  
  window.open('mailto:' + to + '?subject=' + subject + '&body=' + body);
  toast('📧 เปิดอีเมลแล้ว กรุณาแนบ PDF (พิมพ์จากหน้า Preview)');
  
  if (quote.status === 'draft') {
    for (var i = 0; i < quotations.length; i++) {
      if (quotations[i].id === quoteId) {
        quotations[i].status = 'sent';
        quotations[i].sentDate = new Date().toISOString();
        break;
      }
    }
    _saveQuotationsV2();
  }
}

// ================================================================
// MARGIN ANALYSIS PAGE (B)
// ================================================================

var _maFilter = { status: 'all', dealerId: '', dateFrom: '', dateTo: '' };

function rMarginAnalysis(el) {
  document.getElementById('pgT').textContent = '📊 Margin Analysis';
  var allQuotes = [];
  try { allQuotes = JSON.parse(localStorage.getItem('v7_quotations_v2') || '[]'); } catch(e) {}

  // Filter — เรียก scopedDealers() ครั้งเดียวแล้วทำ id-set เอง (ไม่เรียก scopedDealerIdSet() แยก กัน
  // getConfig() deep-clone ซ้ำสองรอบในฟังก์ชันเดียว)
  var _maDealersOnce = scopedDealers();
  var _maScopedIds = {};
  _maDealersOnce.forEach(function(d) { _maScopedIds[d.id] = true; });
  var filtered = allQuotes.filter(function(q) {
    if (q.dealerId && !_maScopedIds[q.dealerId]) return false;
    if (_maFilter.status !== 'all' && q.status !== _maFilter.status) return false;
    if (_maFilter.dealerId && q.dealerId !== _maFilter.dealerId) return false;
    if (_maFilter.dateFrom && (q.validFrom || '') < _maFilter.dateFrom) return false;
    if (_maFilter.dateTo && (q.validFrom || '') > _maFilter.dateTo) return false;
    return true;
  });

  // Compute per-quote cost/margin
  var rows = filtered.map(function(q) {
    var totalCost = 0;
    (q.items || []).forEach(function(it) { totalCost += (Number(it.cost) || 0) * (Number(it.quantity) || 1); });
    var revenue = Number(q.netAmount) || 0;
    var grossProfit = revenue - totalCost;
    var margin = revenue > 0 ? (grossProfit / revenue * 100) : 0;
    return { q: q, totalCost: totalCost, revenue: revenue, grossProfit: grossProfit, margin: margin };
  });

  // Totals
  var sumRev = 0, sumCost = 0;
  rows.forEach(function(r) { sumRev += r.revenue; sumCost += r.totalCost; });
  var sumProfit = sumRev - sumCost;
  var avgMargin = sumRev > 0 ? (sumProfit / sumRev * 100) : 0;

  var dealers = _maDealersOnce;
  var dealerOptions = '<option value="">ทุก Dealer</option>';
  dealers.forEach(function(d) { dealerOptions += '<option value="' + d.id + '"' + (_maFilter.dealerId === d.id ? ' selected' : '') + '>' + sanitize(d.name) + '</option>'; });

  var statusOptions = '<option value="all"' + (_maFilter.status==='all'?' selected':'') + '>ทุก Status</option>';
  var sLabels = { draft:'Draft', sent:'Sent', approved:'Approved', rejected:'Rejected', expired:'Expired' };
  Object.keys(sLabels).forEach(function(s) { statusOptions += '<option value="' + s + '"' + (_maFilter.status===s?' selected':'') + '>' + sLabels[s] + '</option>'; });

  var marColor = avgMargin >= 10 ? '#22c55e' : (avgMargin >= 5 ? '#f59e0b' : '#ef4444');

  var html = '<div style="max-width:1200px;margin:0 auto">';
  html += _qtTabsHtml('marginAnalysis');

  // Summary cards
  html += '<div class="sr" style="margin-bottom:16px">';
  html += '<div class="sc"><div class="sn c2">' + fmtMoneyShort(sumRev) + '</div><div class="sl">Revenue (Net ExVAT)</div></div>';
  html += '<div class="sc"><div class="sn" style="color:#f59e0b">' + fmtMoneyShort(sumCost) + '</div><div class="sl">ต้นทุนรวม</div></div>';
  html += '<div class="sc"><div class="sn c2">' + fmtMoneyShort(sumProfit) + '</div><div class="sl">กำไรขั้นต้น</div></div>';
  html += '<div class="sc"><div class="sn" style="color:' + marColor + ';font-size:1.4rem">' + avgMargin.toFixed(1) + '%</div><div class="sl">Avg Gross Margin</div></div>';
  html += '<div class="sc"><div class="sn">' + rows.length + '</div><div class="sl">ใบเสนอราคา</div></div>';
  html += '</div>';

  // Filters
  html += '<div class="card" style="margin-bottom:16px"><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">';
  html += '<div class="fg"><label>Status</label><select class="fm-input" onchange="_maFilter.status=this.value;render()">' + statusOptions + '</select></div>';
  html += '<div class="fg"><label>Dealer</label><select class="fm-input" onchange="_maFilter.dealerId=this.value;render()">' + dealerOptions + '</select></div>';
  html += '<div class="fg"><label>จาก</label><input type="text" class="fm-input dp" value="' + (_maFilter.dateFrom||'') + '" placeholder="YYYY-MM-DD" onchange="_maFilter.dateFrom=this.value;render()"></div>';
  html += '<div class="fg"><label>ถึง</label><input type="text" class="fm-input dp" value="' + (_maFilter.dateTo||'') + '" placeholder="YYYY-MM-DD" onchange="_maFilter.dateTo=this.value;render()"></div>';
  html += '<button class="btn bo" onclick="_maFilter={status:\'all\',dealerId:\'\',dateFrom:\'\',dateTo:\'\'};render()">✖️ ล้าง</button>';
  html += '</div></div>';

  // Table
  html += '<div class="card"><div class="export-wrap" style="overflow-x:auto"><table class="export-table" style="width:100%">';
  html += '<thead><tr><th>#</th><th>เลขที่</th><th>Dealer</th><th>Project</th><th>Status</th><th>วันที่</th><th style="text-align:right">Revenue (ExVAT)</th><th style="text-align:right">ต้นทุน</th><th style="text-align:right">กำไร</th><th style="text-align:right">Margin%</th></tr></thead><tbody>';

  if (!rows.length) {
    html += '<tr><td colspan="10" style="text-align:center;padding:24px;opacity:.5">ไม่พบข้อมูล</td></tr>';
  } else {
    rows.forEach(function(r, idx) {
      var q = r.q;
      var mColor = r.margin >= 10 ? '#22c55e' : (r.margin >= 5 ? '#f59e0b' : '#ef4444');
      var hasCost = r.totalCost > 0;
      html += '<tr style="cursor:pointer" onclick="renderEditQuotationPage(getQuoteById(\'' + q.id + '\'))">';
      html += '<td class="pipe-row-num">' + (idx+1) + '</td>';
      html += '<td style="font-weight:600">' + sanitize(q.quoteNo) + '</td>';
      html += '<td style="max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + sanitize(q.dealerName || '') + '">' + sanitize(q.dealerName || '-') + '</td>';
      html += '<td style="max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + sanitize(q.projectName || '') + '">' + sanitize(q.projectName || '-') + '</td>';
      html += '<td>' + (sLabels[q.status] || q.status) + '</td>';
      html += '<td style="white-space:nowrap">' + (q.validFrom || '-') + '</td>';
      html += '<td style="text-align:right">' + formatNumber(Math.round(r.revenue)) + '</td>';
      html += '<td style="text-align:right;color:#f59e0b">' + (hasCost ? formatNumber(Math.round(r.totalCost)) : '<span style="opacity:.3">-</span>') + '</td>';
      html += '<td style="text-align:right;color:' + (r.grossProfit >= 0 ? '#22c55e' : '#ef4444') + '">' + (hasCost ? formatNumber(Math.round(r.grossProfit)) : '<span style="opacity:.3">-</span>') + '</td>';
      html += '<td style="text-align:right;font-weight:700;color:' + mColor + '">' + (hasCost ? r.margin.toFixed(1) + '%' : '<span style="opacity:.3">-</span>') + '</td>';
      html += '</tr>';
    });
    // Totals row
    html += '<tr style="font-weight:800;border-top:2px solid var(--accent)">';
    html += '<td colspan="6">รวม</td>';
    html += '<td style="text-align:right">' + formatNumber(Math.round(sumRev)) + '</td>';
    html += '<td style="text-align:right;color:#f59e0b">' + formatNumber(Math.round(sumCost)) + '</td>';
    html += '<td style="text-align:right;color:' + (sumProfit >= 0 ? '#22c55e' : '#ef4444') + '">' + formatNumber(Math.round(sumProfit)) + '</td>';
    html += '<td style="text-align:right;color:' + marColor + '">' + avgMargin.toFixed(1) + '%</td>';
    html += '</tr>';
  }
  html += '</tbody></table></div></div></div>';

  el.innerHTML = html;
  if (typeof initDatePickers === 'function') initDatePickers();
}

// ================================================================
// EXPORT: QT TEMPLATE (ไฟล์เทมเพลตของบริษัท สำหรับนำไป import เข้าระบบ)
// ================================================================
// เทมเพลตมีแค่หัวตาราง 9 คอลัมน์: Item No./Article/Vendor Article/Article Desc./Qty/Dealer Price/
// Total Price/Warranty/Header Text — ระบบไม่มี field "Warranty" เก็บไว้เลย เลย map Article = SKU,
// Vendor Article = EAN ในแคตตาล็อก (ยืนยันกับผู้ใช้แล้ว 2026-12-23), Dealer Price = ราคาต่อหน่วยหลังหัก
// ส่วนลดเงินสด (ราคาสุทธิจริงที่ใช้คิดยอดรวม) — Warranty/Header Text ให้ผู้ใช้กรอกเองตอน export (ไม่มีที่
// เก็บถาวรในระบบ) โดย Header Text ตั้งค่าเริ่มต้นเป็นชื่อโครงการ/Dealer ของใบเสนอราคาให้ (แก้ไขได้ก่อน export)
var QT_TEMPLATE_HEADERS = ['Item No.', 'Article', 'Vendor Article', 'Article Desc.', 'Qty', 'Dealer Price', 'Total Price', 'Warranty', 'Header Text'];

function showExportQTTemplateM(items, defaultFileName, defaultHeaderText) {
  if (!items || !items.length) { toast('⚠️ ยังไม่มีรายการสินค้า'); return; }
  window._qtExportItems = items;
  window._qtExportFileName = defaultFileName || 'QT';
  var h = '<div style="max-width:420px">';
  h += '<div class="hint" style="margin-bottom:10px">export รายการสินค้า ' + items.length + ' รายการ เป็นไฟล์ตาม QT Template ของบริษัท</div>';
  h += '<div class="fg"><label>🛡️ Warranty (ใส่ให้ทุกรายการ ถ้ามี)</label><input type="text" id="qtExpWarranty" class="fm-input" placeholder="เช่น 1 Year"></div>';
  h += '<div class="fg"><label>📝 Header Text (ถ้ามี — ใส่แถวแรก)</label><input type="text" id="qtExpHeaderText" class="fm-input" value="' + sanitize(defaultHeaderText || '') + '" placeholder="เช่น ชื่อโครงการ/อ้างอิง"></div>';
  h += '<div class="fm-actions" style="margin-top:12px"><button class="btn" onclick="closeMForce()">ยกเลิก</button><button class="btn bp" onclick="_qtExportConfirm()">📥 Export</button></div>';
  h += '</div>';
  openM('📤 Export QT Template', h);
}

function _qtExportConfirm() {
  var warranty = (document.getElementById('qtExpWarranty').value || '').trim();
  var headerText = (document.getElementById('qtExpHeaderText').value || '').trim();
  var items = window._qtExportItems || [];
  var fileName = window._qtExportFileName || 'QT';
  closeMForce();
  ensureXLSX().then(function() {
    _exportQTTemplate_impl(items, { warranty: warranty, headerText: headerText, fileName: fileName });
  }).catch(function(e) {
    if (typeof toast === 'function') toast('⚠️ โหลดไลบรารีไม่สำเร็จ: ' + (e && e.message || e), true);
  });
}

function _exportQTTemplate_impl(items, opts) {
  opts = opts || {};
  var rows = [QT_TEMPLATE_HEADERS.slice()];
  items.forEach(function(it, i) {
    var qty = Number(it.quantity) || 1;
    var cashPct = Number(it.cashDiscountPercent) || 0;
    var dealerPrice = Math.round((Number(it.unitPrice) || 0) * (1 - cashPct / 100) * 100) / 100;
    var prod = it.sku ? getProductBySku(it.sku) : null;
    rows.push([
      i + 1,
      it.sku || '',
      (prod && prod.ean) || '',
      it.name || '',
      qty,
      dealerPrice,
      Math.round(dealerPrice * qty * 100) / 100,
      opts.warranty || '',
      i === 0 ? (opts.headerText || '') : ''
    ]);
  });
  var wb = XLSX.utils.book_new();
  var ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 8 }, { wch: 19 }, { wch: 15 }, { wch: 55 }, { wch: 5 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  XLSX.writeFile(wb, opts.fileName + '-' + _td() + '.xlsx');
  toast('📥 Export QT Template แล้ว (' + items.length + ' รายการ)');
}

// ================================================================
// INITIALIZE
// ================================================================

loadQuotations();