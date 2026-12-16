// ================================================================
// นำเข้าใบกำกับภาษี/invoice PDF — กรอกฟอร์มสร้าง SO (หรือบันทึกส่งมอบของ SO ที่มีอยู่แล้ว) ให้อัตโนมัติ
// รองรับเฉพาะ PDF ที่มี text layer จริง (ไม่ใช่รูปสแกน) และ parse เจาะจงรูปแบบใบกำกับภาษีของ
// SiS Distribution (ประเทศไทย) ก่อน — ซัพพลายเออร์เจ้าอื่นที่ฟอร์แมตต่างออกไปจะดึงไม่ได้ ต้องกรอกเอง
// ทุกอย่างรันในเบราว์เซอร์ล้วนด้วย pdf.js (โหลดแบบ lazy ผ่าน ensurePdfJs() ใน utils.js) ไม่มีการอัปโหลด
// ไฟล์ไปเซิร์ฟเวอร์ไหน และทุกครั้งที่ดึงมาได้ผู้ใช้ต้องตรวจ/แก้ไขแล้วกดยืนยันเองเสมอ ไม่บันทึกอัตโนมัติ
//
// 2 ทางเข้า:
//   1) showPdfImportModal()      — จากหน้า List SO: ยังไม่รู้ว่าเป็น SO ไหน จับคู่ Dealer (Tax ID/ชื่อ) และ PO
//      (ตัดส่วนท้ายที่มักบอกรอบ/เวอร์ชันออกก่อนเทียบ เช่น "#2", "_REV1") แล้วโชว์หน้าตรวจสอบเสมอ — เลือกได้ว่า
//      จะสร้าง SO ใหม่ หรือเพิ่มรอบส่งมอบให้ SO เดิมที่เจอ หรือค้นหา SO อื่นเองอิสระถ้าเดาผิด/เดาไม่ได้เลย
//   2) showPdfImportModalForSO(soId) — จากหน้า SO Detail ที่มีอยู่แล้ว: รู้ SO/Dealer/PO อยู่แล้ว
//      แค่จับคู่รายการสินค้าในใบกำกับภาษีกับรายการที่มีอยู่ใน SO แล้วบันทึกส่งมอบรอบนี้
// ================================================================

function showPdfImportModal() {
  var html = '<div class="hint" style="margin-bottom:10px">เลือกไฟล์ PDF ใบกำกับภาษี/invoice (ต้องเป็น PDF ที่มีข้อความจริง ไม่ใช่รูปสแกน) — ระบบจะลองดึงข้อมูลแล้วเปิดฟอร์มสร้าง SO พร้อมกรอกให้อัตโนมัติ ตรวจสอบ/แก้ไขได้ก่อนกดบันทึกจริงเสมอ</div>';
  html += '<input type="file" accept="application/pdf" id="pdfiFileInput" class="inp" onchange="_pdfiOnFileChosen(this,null)">';
  html += '<div id="pdfiStatus" style="margin-top:12px;font-size:12.5px;color:var(--text2)"></div>';
  openM('📄 นำเข้าใบกำกับภาษี PDF', html);
}

function showPdfImportModalForSO(soId) {
  var s = ST.getOne('salesOrders', soId);
  if (!s) return;
  var html = '<div class="hint" style="margin-bottom:10px">นำเข้าใบกำกับภาษี PDF เพื่อบันทึกส่งมอบรอบนี้ให้ SO ' + sanitize(s.soNumber) + ' — ไม่ต้องค้นหา Dealer/PO ซ้ำ ระบบจะจับคู่รายการสินค้าในไฟล์กับรายการที่มีอยู่ใน SO นี้ด้วยรหัสสินค้าให้</div>';
  html += '<input type="file" accept="application/pdf" id="pdfiFileInput" class="inp" onchange="_pdfiOnFileChosen(this,\'' + sanitize(soId) + '\')">';
  html += '<div id="pdfiStatus" style="margin-top:12px;font-size:12.5px;color:var(--text2)"></div>';
  openM('📄 นำเข้า PDF — บันทึกส่งมอบ ' + sanitize(s.soNumber), html);
}

function _pdfiOnFileChosen(input, soId) {
  var file = input.files && input.files[0];
  if (!file) return;
  var statusEl = document.getElementById('pdfiStatus');
  if (statusEl) statusEl.textContent = '⏳ กำลังโหลดตัวอ่าน PDF...';
  ensurePdfJs().then(function() {
    if (statusEl) statusEl.textContent = '⏳ กำลังอ่านไฟล์...';
    return file.arrayBuffer();
  }).then(function(buf) {
    return _pdfiExtractLines(buf);
  }).then(function(lines) {
    var parsed = _pdfiParseInvoice(lines);
    if (!parsed.items.length) {
      if (statusEl) statusEl.innerHTML = '⚠️ ดึงรายการสินค้าจากไฟล์นี้ไม่สำเร็จ — อาจเป็นรูปสแกน หรือรูปแบบไม่ตรงกับที่รองรับตอนนี้ (ใบกำกับภาษี SiS Distribution) กรุณากรอกข้อมูลเองแทน';
      return;
    }
    closeMForce();
    if (soId) {
      _pdfiShowSoRoundReview(soId, parsed);
    } else {
      _pdfiHandleNewFlow(parsed);
    }
  }).catch(function(err) {
    if (statusEl) statusEl.textContent = '❌ ' + (err && err.message ? err.message : 'เกิดข้อผิดพลาดระหว่างอ่านไฟล์ PDF');
  });
}

// ---------------------------------------------------------------- อ่านข้อความจาก PDF ด้วย pdf.js

function _pdfiExtractLines(arrayBuffer) {
  return pdfjsLib.getDocument({ data: arrayBuffer }).promise.then(function(doc) {
    var pagePromises = [];
    for (var i = 1; i <= doc.numPages; i++) {
      pagePromises.push((function(pageNum) {
        return doc.getPage(pageNum).then(function(page) {
          return page.getTextContent().then(function(tc) { return _pdfiLinesFromTextContent(tc); });
        });
      })(i));
    }
    return Promise.all(pagePromises).then(function(pagesLines) {
      var all = [];
      pagesLines.forEach(function(lines) { all = all.concat(lines); });
      return all;
    });
  });
}

// จัดกลุ่ม text item ของ pdf.js เป็น "บรรทัด" ตามตำแหน่งแนวตั้ง (transform[5]) แล้วเรียงซ้ายไปขวาในแต่ละ
// บรรทัดตามตำแหน่งแนวนอน (transform[4]) — pdf.js คืนลำดับ item ตามลำดับที่ฝังในไฟล์ ไม่ใช่ลำดับการอ่านจริง
// (โดยเฉพาะหน้าที่มีหลายคอลัมน์แบบใบกำกับภาษีนี้) ต้องจัดเรียงเองก่อนจะ regex ได้แม่นยำ
function _pdfiLinesFromTextContent(tc) {
  var items = (tc.items || []).filter(function(it) { return it.str && it.str.replace(/\s/g, '').length; });
  var rows = [];
  items.forEach(function(it) {
    var y = Math.round(it.transform[5]);
    var row = null;
    for (var i = 0; i < rows.length; i++) { if (Math.abs(rows[i].y - y) <= 2) { row = rows[i]; break; } }
    if (!row) { row = { y: y, items: [] }; rows.push(row); }
    row.items.push(it);
  });
  rows.sort(function(a, b) { return b.y - a.y; });
  return rows.map(function(row) {
    row.items.sort(function(a, b) { return a.transform[4] - b.transform[4]; });
    var line = '', prevRight = null;
    row.items.forEach(function(it) {
      var x = it.transform[4];
      if (prevRight !== null && (x - prevRight) > (it.height || 10) * 0.25) line += ' ';
      line += it.str;
      prevRight = x + (it.width || 0);
    });
    return line.replace(/\s+/g, ' ').trim();
  }).filter(function(l) { return l; });
}

// ---------------------------------------------------------------- parse รูปแบบใบกำกับภาษี SiS Distribution

function _pdfiParseInvoice(lines) {
  function findLine(re) {
    for (var i = 0; i < lines.length; i++) { var m = lines[i].match(re); if (m) return m; }
    return null;
  }
  function toIsoDate(dmy) {
    var p = (dmy || '').split('/');
    return p.length === 3 ? (p[2] + '-' + p[1] + '-' + p[0]) : '';
  }
  var mInvNo    = findLine(/เลขที่\/No\.\s+(\S+)/);
  var mInvDate  = findLine(/วันที่\/Date\s+(\d{2}\/\d{2}\/\d{4})/);
  var mDue      = findLine(/Due date\s+(\d{2}\/\d{2}\/\d{4})/);
  var mSoDo     = findLine(/SO No\.\/DO No\.\s+(\S+)\/(\S+)/);
  // PO No. อาจว่างเปล่า (ไม่อ้างอิง PO ของลูกค้า) แล้วตามด้วย "Credit Rep." ติดกันทันทีบนบรรทัดเดียวกัน — ใช้
  // (.*?) ไม่ใช่ (.+?) ไม่งั้นจับคำว่า "Credit" (คำแรกของป้ายถัดไป) มาเป็นเลข PO ผิดๆ เวลา PO ว่าง
  var mPo       = findLine(/PO No\.\s+(.*?)\s*(?:Credit Rep\.|$)/);
  var mCustCode = findLine(/Customer Code\s+(\S+)/);
  var mDealer   = findLine(/ชื่อ\/Name\s+(.+?)\s+(?:\d[\d\-]{7,}|วันที่\/Date)/);
  var mTaxId    = findLine(/Tax ID\.\s+(\S+)/);
  var mPayTerm  = findLine(/Payment Term\s+(.+)$/);

  var itemRe = /^(\d+)\s+(\S+)\s+(.+?)\s+(\d+)\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s*$/;
  var snRe = /^SN:\s*(.+)$/i;
  // บรรทัดที่เป็น SN ต่อเนื่อง (ล้นจากบรรทัด "SN:" บรรทัดแรกเวลามี serial จำนวนมากจนไม่พอความกว้างบรรทัดเดียว
  // — เจอจริงกับใบที่มี SN 10 ตัว/รายการแต่ดึงมาได้แค่ 3) ไม่มีคำว่า "SN:" นำหน้าแล้ว เป็นแค่ token serial คั่น
  // ด้วยเว้นวรรคล้วนๆ
  var snContRe = /^[A-Za-z0-9][A-Za-z0-9\-]{3,}(\s+[A-Za-z0-9][A-Za-z0-9\-]{3,})*$/;
  var items = [];
  var collectingSerials = false;
  lines.forEach(function(l) {
    var m = itemRe.exec(l);
    if (m) {
      items.push({
        code: m[2], desc: m[3].trim(),
        qty: parseInt(m[4], 10) || 1,
        unitPrice: parseFloat(m[5].replace(/,/g, '')) || 0,
        amount: parseFloat(m[6].replace(/,/g, '')) || 0,
        serials: []
      });
      collectingSerials = false;
      return;
    }
    var m2 = snRe.exec(l);
    if (m2 && items.length) {
      items[items.length - 1].serials = items[items.length - 1].serials.concat(_splitSerialTokens(m2[1]));
      collectingSerials = true;
      return;
    }
    if (collectingSerials && items.length && snContRe.test(l)) {
      items[items.length - 1].serials = items[items.length - 1].serials.concat(_splitSerialTokens(l));
      return;
    }
    collectingSerials = false;
  });

  // SO ขึ้นต้นด้วย "12", DO ขึ้นต้นด้วย "13" เสมอในระบบนี้ (ไม่ใช่ตำแหน่งซ้าย/ขวาของ "SO No./DO No. A/B")
  // — จับคู่ด้วยเลขนำหน้าก่อน เผื่อไฟล์ไหนสลับตำแหน่งกัน ไม่เจอเลขนำหน้าที่ตรงค่อย fallback ตามตำแหน่งเดิม
  var soDoNums = mSoDo ? [mSoDo[1], mSoDo[2]] : [];
  function pickByPrefix(nums, prefix, fallbackIdx) {
    for (var i = 0; i < nums.length; i++) { if (nums[i] && nums[i].indexOf(prefix) === 0) return nums[i]; }
    return nums[fallbackIdx] || '';
  }

  return {
    invoiceNo: mInvNo ? mInvNo[1] : '',
    invoiceDate: mInvDate ? mInvDate[1] : '',
    invoiceDateIso: mInvDate ? toIsoDate(mInvDate[1]) : '',
    dueDate: mDue ? mDue[1] : '',
    dueDateIso: mDue ? toIsoDate(mDue[1]) : '',
    soNoRaw: pickByPrefix(soDoNums, '12', 0),
    doNoRaw: pickByPrefix(soDoNums, '13', 1),
    poNo: mPo ? mPo[1].trim() : '',
    customerCode: mCustCode ? mCustCode[1] : '',
    dealerName: mDealer ? mDealer[1].trim() : '',
    taxId: mTaxId ? mTaxId[1] : '',
    paymentTerm: mPayTerm ? mPayTerm[1].trim() : '',
    items: items
  };
}

// ---------------------------------------------------------------- จับคู่ Dealer / สินค้า / PO ซ้ำ

function _pdfiNormName(s) { return (s || '').replace(/\s+/g, '').toLowerCase(); }

function _pdfiFindDealerMatch(parsed) {
  var dealers = ST.getAll('dealers');
  // Customer Code ในใบกำกับภาษี = SIS Code ของ Dealer ในระบบนี้ (เลขเฉพาะตัวต่อ Dealer ของผู้ขายรายนี้)
  // แม่นกว่า Tax ID/ชื่อเพราะไม่มีทางซ้ำข้าม Dealer เลย เช็คก่อนเป็นอันดับแรก
  if (parsed.customerCode) {
    var bySis = dealers.filter(function(d) { return d.sisCode && d.sisCode.trim().toLowerCase() === parsed.customerCode.trim().toLowerCase(); })[0];
    if (bySis) return bySis;
  }
  if (parsed.taxId) {
    var byTax = dealers.filter(function(d) { return d.taxId && d.taxId.replace(/\D/g, '') === parsed.taxId.replace(/\D/g, ''); })[0];
    if (byTax) return byTax;
  }
  if (parsed.dealerName) {
    var norm = _pdfiNormName(parsed.dealerName);
    var exact = dealers.filter(function(d) { return _pdfiNormName(d.name) === norm; })[0];
    if (exact) return exact;
    var partial = dealers.filter(function(d) {
      var dn = _pdfiNormName(d.name);
      return dn && norm && (dn.indexOf(norm) !== -1 || norm.indexOf(dn) !== -1);
    })[0];
    if (partial) return partial;
  }
  return null;
}

// ตัดส่วนท้าย PO ที่มักใช้บอกรอบ/เวอร์ชันแทนที่จะเป็น PO คนละใบจริงๆ ออกก่อนเทียบ (เช่น "#2", "_REV1", "-R2")
function _pdfiNormPO(po) {
  return (po || '')
    .replace(/[\s_-]*(rev|r)[\s_-]*\d+$/i, '')
    .replace(/#\d+$/, '')
    .trim().toLowerCase();
}
// ตัวอักษร/ตัวเลขช่วงแรกของ PO ล้วนๆ — ใช้เป็นชั้น "ใกล้เคียง" เผื่อรูปแบบเลขรอบ/เวอร์ชันที่ _pdfiNormPO
// ยังไม่ครอบคลุม (เช่น "PO01-A", "PO01 แก้ไข") — ไม่ตัดสินให้เองว่าใช่ ต้องมีคำเตือนให้ผู้ใช้ตรวจก่อนเลือก
function _pdfiPoLeadingToken(po) {
  var m = (po || '').match(/^[A-Za-z0-9]+/);
  return m ? m[0].toLowerCase() : '';
}

// หา SO ที่น่าจะเป็น PO เดียวกันของ Dealer ที่จับคู่ได้ — เป๊ะ (normalized ตรงกัน) ก่อน ไม่เจอค่อยลองแบบ
// ใกล้เคียง (ขึ้นต้นเหมือนกัน) แล้วปล่อยให้หน้าตรวจสอบก่อนนำเข้าเป็นคนตัดสินสุดท้ายเสมอ ไม่เดาแทนผู้ใช้
function _pdfiFindCandidateSOs(dealerMatch, poNo) {
  if (!dealerMatch || !poNo) return [];
  var base = _pdfiNormPO(poNo);
  var lead = _pdfiPoLeadingToken(poNo);
  var sos = ST.getAll('salesOrders').filter(function(s) { return s.dealerId === dealerMatch.id; });
  if (base) {
    var exact = sos.filter(function(s) { return _pdfiNormPO(s.customerPO) === base; });
    if (exact.length) return exact.map(function(s) { return { so: s, reason: 'exact' }; });
  }
  var fuzzy = lead ? sos.filter(function(s) { return s.customerPO && _pdfiPoLeadingToken(s.customerPO) === lead; }) : [];
  return fuzzy.map(function(s) { return { so: s, reason: 'fuzzy' }; });
}

// หา product ในแคตตาล็อกด้วยรหัสสินค้า(SKU)ก่อน แล้วค่อยชื่อ — เหมือนตอนพิมพ์เลือกสินค้าในฟอร์มสร้าง SO ปกติ
// (ดู _pipeResolveProduct ใน modals.js) ไม่เจอก็ปล่อยเป็นชื่อดิบจาก PDF ไว้ ผู้ใช้เลือก/แก้จาก datalist เองได้
function _pdfiResolveItem(raw) {
  var prod = (typeof _pipeResolveProduct === 'function') ? (_pipeResolveProduct(raw.code) || _pipeResolveProduct(raw.desc)) : null;
  return {
    model: prod ? prod.name : raw.desc,
    sku: prod ? (prod.sku || '') : '',
    qty: raw.qty,
    unitPrice: raw.unitPrice,
    serials: raw.serials || []
  };
}

// ---------------------------------------------------------------- เคส 1: ยังไม่มี SO (จากหน้า List)

function _pdfiHandleNewFlow(parsed) {
  var dealerMatch = _pdfiFindDealerMatch(parsed);
  var candidates = _pdfiFindCandidateSOs(dealerMatch, parsed.poNo);
  _pdfiShowMatchConfirm(parsed, dealerMatch, candidates);
}

var _pdfiPendingParsed = null;
var _pdfiPendingDealerMatch = null;
var _pdfiConfirmManualPick = null;

// หน้าตรวจสอบก่อนนำเข้าเสมอ (ไม่ข้ามแม้จับคู่ Dealer/PO ได้ชัดเจน) — โชว์ SO ที่น่าจะตรง (เป๊ะ/ใกล้เคียง)
// ให้เลือก พร้อมช่องค้นหา SO อื่นเองอิสระด้วยเลข SO/PO/ชื่อ Dealer/Project ID เผื่อระบบเดาผิดหรือเดาไม่ได้เลย
function _pdfiShowMatchConfirm(parsed, dealerMatch, candidates) {
  _pdfiPendingParsed = parsed;
  _pdfiPendingDealerMatch = dealerMatch;
  _pdfiConfirmManualPick = null;

  var html = '<div class="hint" style="margin-bottom:10px">ตรวจสอบการจับคู่ก่อนดำเนินการต่อ — แก้ Dealer ได้ตอนเปิดฟอร์มสร้าง SO หรือเลือก SO เองได้เลยถ้าจับคู่อัตโนมัติผิด/เดาไม่ได้</div>';
  html += '<div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:10px">';
  html += '<div style="font-size:12px;color:var(--text2);margin-bottom:4px">Dealer ที่จับคู่ได้ (จาก Tax ID / ชื่อบริษัทในไฟล์)</div>';
  html += '<div style="font-weight:600">' + (dealerMatch ? sanitize(dealerMatch.name) : '❓ ไม่พบ Dealer ที่ตรงกับ "' + sanitize(parsed.dealerName) + '" — จะถามให้สร้างใหม่ตอนบันทึก') + '</div>';
  html += '<div style="font-size:11px;color:var(--text2);margin-top:4px">PO จากไฟล์: ' + sanitize(parsed.poNo || '-') + '</div>';
  html += '</div>';

  html += '<div style="margin-bottom:6px;font-size:13px;font-weight:600">จะบันทึกอย่างไร?</div>';
  html += '<div id="pdfiMatchChoices">';
  html += '<label style="display:flex;gap:8px;align-items:flex-start;margin-bottom:6px;cursor:pointer"><input type="radio" name="pdfiMatchPick" value="new"' + (!(candidates.length && candidates[0].reason === 'exact') ? ' checked' : '') + ' style="margin-top:3px">' +
    '<span><b>สร้าง SO ใหม่</b><div class="hint" style="font-size:11px">ยังไม่มี PO นี้ในระบบ หรือจงใจแยกเป็นรอบ/SO ใหม่</div></span></label>';
  candidates.forEach(function(c, i) {
    var warn = c.reason === 'fuzzy' ? ' <span style="color:#b45309">⚠️ PO ใกล้เคียง ไม่ตรงเป๊ะ (' + sanitize(c.so.customerPO || '') + ') ตรวจสอบก่อนเลือก</span>' : '';
    html += '<label style="display:flex;gap:8px;align-items:flex-start;margin-bottom:6px;cursor:pointer"><input type="radio" name="pdfiMatchPick" value="' + sanitize(c.so.id) + '"' + (i === 0 && c.reason === 'exact' ? ' checked' : '') + ' style="margin-top:3px">' +
      '<span><b>เพิ่มรอบส่งมอบให้ SO ' + sanitize(c.so.soNumber) + '</b>' + warn + '<div class="hint" style="font-size:11px">DO ' + sanitize(c.so.doNumber || '-') + ' / Invoice ' + sanitize(c.so.invoiceNumber || '-') + ' (' + (c.so.items || []).length + ' รายการ)</div></span></label>';
  });
  html += '</div>';

  html += '<div style="margin-top:10px"><label class="lbl">หรือค้นหา SO อื่นเอง (เลข SO / PO / ชื่อ Dealer / Project ID)</label>' +
    '<input class="inp" id="pdfiManualSearch" placeholder="พิมพ์เพื่อค้นหา..." oninput="_pdfiManualSearchSO(this.value)">' +
    '<div id="pdfiManualResults" style="margin-top:6px"></div></div>';

  html += '<button class="btn bp" style="margin-top:14px" onclick="_pdfiConfirmMatchChoice()">ดำเนินการต่อ</button>';
  openM('🔎 ตรวจสอบก่อนนำเข้า', html);
}

function _pdfiManualSearchSO(q) {
  var box = document.getElementById('pdfiManualResults');
  if (!box) return;
  q = (q || '').trim().toLowerCase();
  if (!q) { box.innerHTML = ''; return; }
  var matches = ST.getAll('salesOrders').filter(function(s) {
    return (s.soNumber || '').toLowerCase().indexOf(q) !== -1 ||
           (s.customerPO || '').toLowerCase().indexOf(q) !== -1 ||
           (s.dealerName || '').toLowerCase().indexOf(q) !== -1 ||
           (s.projectId || '').toLowerCase().indexOf(q) !== -1;
  }).slice(0, 8);
  box.innerHTML = matches.length ? matches.map(function(s) {
    return '<div style="border:1px solid var(--border);border-radius:6px;padding:6px 8px;margin-bottom:4px;cursor:pointer;font-size:12px" onclick="_pdfiPickManualSO(\'' + s.id + '\')">' +
      '<b>SO ' + sanitize(s.soNumber) + '</b> — ' + sanitize(s.dealerName || '') + ' · PO ' + sanitize(s.customerPO || '-') + (s.projectId ? ' · Project ' + sanitize(s.projectId) : '') + '</div>';
  }).join('') : '<div class="hint" style="font-size:11px">ไม่พบ</div>';
}

function _pdfiPickManualSO(soId) {
  _pdfiConfirmManualPick = soId;
  document.querySelectorAll('input[name="pdfiMatchPick"]').forEach(function(r) { r.checked = false; });
  toast('✅ เลือก SO นี้แล้ว — กด "ดำเนินการต่อ" เพื่อบันทึกส่งมอบ');
}

function _pdfiConfirmMatchChoice() {
  var picked = _pdfiConfirmManualPick || (document.querySelector('input[name="pdfiMatchPick"]:checked') || {}).value || 'new';
  var parsed = _pdfiPendingParsed, dealerMatch = _pdfiPendingDealerMatch;
  _pdfiPendingParsed = null; _pdfiPendingDealerMatch = null; _pdfiConfirmManualPick = null;
  closeMForce();
  if (picked === 'new') {
    _pdfiOpenCreateSOWithPreset(parsed, dealerMatch);
  } else {
    _pdfiShowSoRoundReview(picked, parsed);
  }
}

// เปิดฟอร์มสร้าง SO ตัวจริง (showCreateSOModal เดิม) พร้อมกรอก Dealer/PO/รายการสินค้าให้ — รายการสินค้าดึง
// จากแคตตาล็อกเหมือนพิมพ์เลือกเองทุกประการ (ดู _pdfiResolveItem) ทุกช่องแก้ไขได้ตามปกติก่อนกด "สร้าง SO"
function _pdfiOpenCreateSOWithPreset(parsed, dealerMatch) {
  var presetItems = parsed.items.map(_pdfiResolveItem);
  showCreateSOModal({
    dealerId: dealerMatch ? dealerMatch.id : '',
    dealerName: parsed.dealerName,
    customerPO: parsed.poNo,
    customerPODate: parsed.invoiceDateIso,
    presetItems: presetItems
  });
  _pdfiFillBackdatedFields(parsed, presetItems);
  toast('📄 ดึงข้อมูลจาก PDF แล้ว — ตรวจสอบก่อนกด "สร้าง SO"');
}

// เปิดสวิตช์ "บันทึกย้อนหลัง" ของฟอร์มสร้าง SO ให้เอง แล้วกรอก DO/Invoice/วันที่/Serial ต่อรายการให้ทันที
function _pdfiFillBackdatedFields(parsed, presetItems) {
  var soNumEl = document.getElementById('soN_soNumber'); if (soNumEl && parsed.soNoRaw) soNumEl.value = parsed.soNoRaw;
  var chk = document.getElementById('soN_backdated');
  if (chk) { chk.checked = true; _soBackdatedToggle(true); }
  var doEl = document.getElementById('soN_bk_do'); if (doEl && parsed.doNoRaw) doEl.value = parsed.doNoRaw;
  var invEl = document.getElementById('soN_bk_inv'); if (invEl && parsed.invoiceNo) invEl.value = parsed.invoiceNo;
  var dateEl = document.getElementById('soN_bk_invDate'); if (dateEl && parsed.invoiceDateIso) dateEl.value = parsed.invoiceDateIso;
  var dueEl = document.getElementById('soN_bk_dueDate');
  if (dueEl) dueEl.value = parsed.dueDateIso || (typeof _soSuggestPaymentDueDate === 'function' ? _soSuggestPaymentDueDate((document.getElementById('soN_dealerId') || {}).value, parsed.invoiceDateIso || '') : '');
  var noteEl = document.getElementById('soN_bk_note'); if (noteEl) noteEl.value = 'นำเข้าจาก PDF ใบกำกับภาษี ' + (parsed.invoiceNo || '');
  presetItems.forEach(function(it, idx) {
    var snEl = document.getElementById('soI_sn_' + idx);
    if (snEl && it.serials && it.serials.length) snEl.value = it.serials.join(' ');
  });
}

// ---------------------------------------------------------------- เคส 2: มี SO อยู่แล้ว (จากหน้า SO Detail)

var _pdfiRoundSoId = null;
var _pdfiRoundParsed = null;

function _pdfiShowSoRoundReview(soId, parsed) {
  var s = ST.getOne('salesOrders', soId);
  if (!s) return;
  _pdfiRoundSoId = soId;
  _pdfiRoundParsed = parsed;

  var soItems = s.items || [];
  var html = '<div class="hint" style="margin-bottom:10px">ตรวจสอบก่อนบันทึกส่งมอบรอบนี้ให้ SO ' + sanitize(s.soNumber) + '</div>';
  html += '<div style="display:flex;gap:8px">' +
    '<div style="flex:1"><label class="lbl">เลขที่ DO</label><input id="pdfiR_do" class="inp" value="' + sanitize(parsed.doNoRaw || '') + '"></div>' +
    '<div style="flex:1"><label class="lbl">เลขที่ Invoice</label><input id="pdfiR_inv" class="inp" value="' + sanitize(parsed.invoiceNo || '') + '"></div></div>';
  html += '<div style="margin-top:8px"><label class="lbl">วันที่ Invoice</label><input id="pdfiR_invDate" class="inp" type="date" value="' + sanitize(parsed.invoiceDateIso || '') + '"></div>';
  // parsed.dueDate เป็นรูปแบบ dd/mm/yyyy จากไฟล์ตรงๆ (ดู _pdfiParseInvoice) ต้องแปลงเป็น ISO ก่อนใส่ input type=date — ถ้าอ่านไม่ได้ fallback ไปใช้ค่าเสนอจาก dealer.creditDays แทน
  var pdfiDueIso = parsed.dueDateIso || '';
  var dueSuggest = pdfiDueIso || (typeof _soSuggestPaymentDueDate === 'function' ? _soSuggestPaymentDueDate(s.dealerId, parsed.invoiceDateIso || '') : '');
  html += '<div style="margin-top:8px"><label class="lbl">วันครบกำหนดชำระ (Due Date)' + (pdfiDueIso ? ' <span style="color:#16a34a">✓ อ่านจาก PDF</span>' : '') + '</label><input id="pdfiR_dueDate" class="inp" type="date" value="' + sanitize(dueSuggest || '') + '"></div>';
  html += '<div style="margin-top:8px"><label class="lbl">หมายเหตุ</label><input id="pdfiR_note" class="inp" value="นำเข้าจาก PDF ใบกำกับภาษี ' + sanitize(parsed.invoiceNo || '') + '"></div>';

  html += '<div style="margin-top:14px"><label class="lbl">จับคู่รายการสินค้ากับ SO นี้</label><div id="pdfiR_items">';
  parsed.items.forEach(function(raw, idx) {
    var resolved = _pdfiResolveItem(raw);
    var guessIdx = -1;
    if (resolved.sku) {
      for (var i = 0; i < soItems.length; i++) { if (soItems[i].sku === resolved.sku) { guessIdx = i; break; } }
    }
    html += '<div style="border:1px solid var(--border);border-radius:8px;padding:8px;margin-bottom:6px">';
    html += '<div style="font-size:11.5px;color:var(--text2);margin-bottom:4px">' + sanitize(raw.code) + ' — ' + sanitize(raw.desc) + '</div>';
    html += '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">';
    html += '<select class="inp" style="flex:2;min-width:180px" id="pdfiR_map_' + idx + '">';
    html += '<option value="-1"' + (guessIdx === -1 ? ' selected' : '') + '>+ เพิ่มเป็นรายการใหม่ใน SO</option>';
    soItems.forEach(function(it, i) {
      html += '<option value="' + i + '"' + (guessIdx === i ? ' selected' : '') + '>' +
        (i === guessIdx ? '✅ ' : '') + sanitize(it.model || it.sku || '') + ' (สั่ง ' + (it.qty || 0) + ')</option>';
    });
    html += '</select>';
    html += '<input class="inp" type="number" min="1" style="width:70px" id="pdfiR_qty_' + idx + '" value="' + (raw.qty || 1) + '" title="จำนวนส่งรอบนี้">';
    html += '</div>';
    html += '<input class="inp" style="margin-top:6px;font-family:monospace;font-size:11px" id="pdfiR_sn_' + idx + '" placeholder="Serial (ไม่บังคับ)" value="' + sanitize((raw.serials || []).join(' ')) + '">';
    html += '</div>';
  });
  html += '</div></div>';
  html += '<div class="hint" style="margin-top:6px">ส่งไม่ครบทุกรายการก็บันทึกได้ — SO จะกลายเป็น "ส่งมอบบางส่วน" แล้วนำเข้ารอบถัดไปมาบันทึกส่วนที่เหลือได้อีก</div>';
  html += '<button class="btn bp" style="margin-top:14px" onclick="_pdfiCommitSoRound()">✓ บันทึกส่งมอบรอบนี้</button>';

  openM('📄 บันทึกส่งมอบจาก PDF — ' + sanitize(s.soNumber), html);
}

// รายการที่ผู้ใช้ไม่ได้จับคู่กับของเดิมใน SO เลย (เลือก "+ เพิ่มเป็นรายการใหม่") จะถูกเติมเข้า s.items ก่อน
// แล้วค่อยเรียก soRecordShipmentRound เดียวกับปุ่ม "บันทึกการส่งมอบรอบนี้" ปกติ ไม่สร้างเส้นทางข้อมูลใหม่ซ้อน
function _pdfiCommitSoRound() {
  var soId = _pdfiRoundSoId, parsed = _pdfiRoundParsed;
  var s = ST.getOne('salesOrders', soId);
  if (!s || !parsed) return;
  var items = (s.items || []).slice();
  var roundItems = [];
  var anyNew = false;

  parsed.items.forEach(function(raw, idx) {
    var mapEl = document.getElementById('pdfiR_map_' + idx);
    var qtyEl = document.getElementById('pdfiR_qty_' + idx);
    var snEl = document.getElementById('pdfiR_sn_' + idx);
    var mapVal = mapEl ? mapEl.value : '-1';
    var qty = Math.max(0, Math.round(Number(qtyEl ? qtyEl.value : raw.qty) || 0));
    var serials = (typeof _splitSerialTokens === 'function') ? _splitSerialTokens(snEl ? snEl.value : '') : [];
    if (qty <= 0) return;
    var sku;
    if (mapVal === '-1') {
      var resolved = _pdfiResolveItem(raw);
      sku = resolved.sku || ('pdfi_' + Date.now() + '_' + idx);
      items.push({ sku: sku, model: resolved.model, qty: qty, unitPrice: resolved.unitPrice });
      anyNew = true;
    } else {
      var i = Number(mapVal);
      sku = items[i] ? items[i].sku : null;
    }
    if (sku) roundItems.push({ sku: sku, qtyShortage: qty, serials: serials });
  });

  if (!roundItems.length) { toast('⚠️ ไม่มีรายการที่จะบันทึกส่งมอบ'); return; }

  if (anyNew) {
    var updated = ST.update('salesOrders', soId, { items: items });
    if (typeof syncItemToFirebase === 'function') syncItemToFirebase('salesOrders', updated);
  }

  var doNo = (document.getElementById('pdfiR_do') || {}).value || '';
  var invNo = (document.getElementById('pdfiR_inv') || {}).value || '';
  var invDate = (document.getElementById('pdfiR_invDate') || {}).value || '';
  var dueDate = (document.getElementById('pdfiR_dueDate') || {}).value || '';
  var note = (document.getElementById('pdfiR_note') || {}).value || '';

  _pdfiRoundSoId = null;
  _pdfiRoundParsed = null;
  soRecordShipmentRound(soId, roundItems, doNo, invNo, invDate, note, dueDate);
}
