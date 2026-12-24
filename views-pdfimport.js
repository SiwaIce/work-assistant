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
  var html = '<div class="hint" style="margin-bottom:10px">เลือกไฟล์ PDF ใบกำกับภาษี/invoice ได้ทีละไฟล์ หรือเลือกพร้อมกันหลายไฟล์เลยก็ได้ (เช่น 30 ไฟล์) — ระบบจะอ่านให้ครบทุกไฟล์ก่อน แล้วให้ตรวจสอบ/นำเข้าทีละใบเหมือนเดิม (ต้องเป็น PDF ที่มีข้อความจริง ไม่ใช่รูปสแกน)</div>';
  html += '<input type="file" accept="application/pdf" id="pdfiFileInput" class="inp" multiple onchange="_pdfiOnFilesChosen(this)">';
  html += '<div id="pdfiStatus" style="margin-top:12px;font-size:12.5px;color:var(--text2)"></div>';
  openM('📄 นำเข้าใบกำกับภาษี PDF', html);
}

// เลือกไฟล์เดียว: ใช้ flow เดิมทุกประการ (_pdfiOnFileChosen) ไม่เปลี่ยนพฤติกรรม
// เลือกหลายไฟล์: อ่าน/parse ให้ครบทุกไฟล์ก่อน (แสดงความคืบหน้า) แล้วค่อยเปิดหน้าคิวให้ตรวจสอบ/นำเข้าทีละใบ
// (ยังต้องตรวจสอบและกดยืนยันทีละใบเหมือนเดิมเสมอ — แค่ไม่ต้องกดแนบไฟล์ใหม่ทีละรอบ)
// แถบความคืบหน้าแบบภาพ ใช้ซ้ำทั้งตอนอ่านไฟล์ (_pdfiProcessFileQueue), ตอนดูสรุปคิว (_pdfiShowQueueList)
// และตอนกำลังสร้าง/บันทึกแบบ bulk (_pdfiQueueBulkCommit) — ให้เห็นชัดว่าทำไปกี่ไฟล์จากทั้งหมด เสร็จหรือยัง
function _pdfiProgressBarHtml(done, total, opts) {
  opts = opts || {};
  var pct = total ? Math.round((done / total) * 100) : 0;
  var barColor = opts.errors ? '#f59e0b' : '#16a34a';
  var html = '<div style="margin:4px 0 8px">';
  if (opts.label) html += '<div style="font-size:12px;margin-bottom:5px">' + opts.label + '</div>';
  html += '<div style="background:var(--border,#334155);border-radius:6px;height:10px;overflow:hidden;position:relative">' +
    '<div style="background:' + barColor + ';height:100%;width:' + pct + '%;transition:width .15s"></div></div>';
  html += '<div style="font-size:11px;color:var(--text2);margin-top:4px">' + done + '/' + total + ' (' + pct + '%)' + (opts.sub ? ' · ' + opts.sub : '') + '</div>';
  html += '</div>';
  return html;
}

function _pdfiOnFilesChosen(input) {
  var files = input.files ? Array.prototype.slice.call(input.files) : [];
  if (!files.length) return;
  if (files.length === 1) { _pdfiOnFileChosen(input, null); return; }
  _pdfiProcessFileQueue(files);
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

// รวมแถวที่เป็นรหัสสินค้า(code)เดียวกันแต่แยกคนละแถวในใบกำกับภาษี (เช่น สินค้าตัวเดียวกันแต่แยกพิมพ์คนละ
// บรรทัดเพราะคนละล็อต/serial คนละชุด) ให้เหลือแถวเดียวต่อรหัสก่อนส่งต่อให้ส่วนอื่นใช้งาน — ไม่รวมก่อนจะทำให้
// ทุกจุดที่ใช้ parsed.items ต่อ (จับคู่/เติมรายการใน SO, เทียบกับรอบที่บันทึกไว้แล้วตอนเช็คไฟล์ซ้ำ, สร้างรอบ
// ส่งมอบแบบ bulk) เห็นเป็นคนละรายการที่จำนวนไม่ครบ ทำให้เทียบกับรอบเดิมไม่ตรง ("ไม่ตรงกันทั้งหมด") ทั้งที่จริง
// เป็นไฟล์เดิม/จำนวนรวมเท่ากันทุกประการ แล้วดูเหมือนต้องเพิ่มรอบส่งมอบใหม่ให้ทั้งที่ไม่ควร — รวม qty/amount
// และต่อ serials เข้าด้วยกัน คงลำดับ/ราคาต่อหน่วยของแถวแรกที่เจอไว้
function _pdfiMergeDuplicateSkuRows(items) {
  var order = [], byCode = {};
  items.forEach(function(it) {
    var key = it.code;
    if (!byCode[key]) { byCode[key] = Object.assign({}, it, { serials: (it.serials || []).slice() }); order.push(key); }
    else {
      var merged = byCode[key];
      merged.qty = (Number(merged.qty) || 0) + (Number(it.qty) || 0);
      merged.amount = (Number(merged.amount) || 0) + (Number(it.amount) || 0);
      merged.serials = merged.serials.concat(it.serials || []);
    }
  });
  return order.map(function(key) { return byCode[key]; });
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
  // (\S*) ไม่ใช่ (\S+) ทั้งสองฝั่ง — เจอใบจริงที่มีแค่ SO หรือแค่ DO ฝั่งเดียว (อีกฝั่งว่าง) เช่น "12020123/"
  // ถ้าบังคับ \S+ ทั้งคู่ พอฝั่งใดฝั่งว่างทั้งแพทเทิร์นจะไม่ match เลยสักฝั่ง (เคยเจอกับ PO No. ว่างแบบเดียวกันมาก่อน)
  var mSoDo     = findLine(/SO No\.\/DO No\.\s+(\S*)\/(\S*)/);
  // เผื่อไฟล์ไหนไม่มีบรรทัดรวม "SO No./DO No." แต่แยกเป็นคนละบรรทัด ("SO No. XXXX" / "DO No. YYYY" เดี่ยวๆ)
  var mSoOnly   = findLine(/\bSO No\.\s+(\S+)/);
  var mDoOnly   = findLine(/\bDO No\.\s+(\S+)/);
  // PO No. อาจว่างเปล่า (ไม่อ้างอิง PO ของลูกค้า) แล้วตามด้วย "Credit Rep." ติดกันทันทีบนบรรทัดเดียวกัน — ใช้
  // (.*?) ไม่ใช่ (.+?) ไม่งั้นจับคำว่า "Credit" (คำแรกของป้ายถัดไป) มาเป็นเลข PO ผิดๆ เวลา PO ว่าง
  // "Credit Rep." คือชื่อเซลที่ดูแลการขายใบนี้ (ผู้แทนขาย) — ดึงมาด้วยเพื่อจับคู่เซลในระบบอัตโนมัติ
  // (ดู _pdfiResolveSaleOwner) ลองจับคู่กับ Credit Rep. ก่อน ไม่เจอค่อย fallback regex เดิมที่ไม่ดึงชื่อ
  var mPoRep    = findLine(/PO No\.\s+(.*?)\s*Credit Rep\.\s*(.+)$/);
  var mPo       = mPoRep || findLine(/PO No\.\s+(.*?)\s*(?:Credit Rep\.|$)/);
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

  items = _pdfiMergeDuplicateSkuRows(items);

  return {
    invoiceNo: mInvNo ? mInvNo[1] : '',
    invoiceDate: mInvDate ? mInvDate[1] : '',
    invoiceDateIso: mInvDate ? toIsoDate(mInvDate[1]) : '',
    dueDate: mDue ? mDue[1] : '',
    dueDateIso: mDue ? toIsoDate(mDue[1]) : '',
    soNoRaw: pickByPrefix(soDoNums, '12', 0) || (mSoOnly ? mSoOnly[1] : ''),
    doNoRaw: pickByPrefix(soDoNums, '13', 1) || (mDoOnly ? mDoOnly[1] : ''),
    poNo: mPo ? mPo[1].trim() : '',
    customerCode: mCustCode ? mCustCode[1] : '',
    dealerName: mDealer ? mDealer[1].trim() : '',
    taxId: mTaxId ? mTaxId[1] : '',
    paymentTerm: mPayTerm ? mPayTerm[1].trim() : '',
    saleRepRaw: mPoRep ? mPoRep[2].trim() : '',
    items: items
  };
}

// จับคู่ชื่อเซลที่ parse ได้จากช่อง Credit Rep. กับเซลในระบบ — เจอ alias ที่เคยจำไว้/ชื่อตรงเป๊ะก็ใช้เลย ไม่
// เจอก็ fallback ไปใช้เซลที่ dealer ถูกตั้งค่าไว้ (needsMap:true ให้ผู้เรียกถามผู้ใช้ว่าชื่อนี้คือใคร)
function _pdfiResolveSaleOwner(parsed, dealerMatch) {
  var raw = (parsed && parsed.saleRepRaw || '').trim();
  var dealerDefault = (dealerMatch && dealerMatch.saleName) || '';
  if (!raw) return { value: dealerDefault, needsMap: false, raw: '' };
  var mapped = (typeof resolveSaleNameFromRaw === 'function') ? resolveSaleNameFromRaw(raw) : '';
  if (mapped) return { value: mapped, needsMap: false, raw: raw };
  return { value: dealerDefault, needsMap: true, raw: raw };
}

// ถามผู้ใช้ว่าชื่อเซลที่ parse ได้ (ไม่ตรงกับใครในระบบ) คือใคร แล้วค่อยเรียก onResolved(saleOwnerName) ต่อ —
// ใช้เฉพาะ flow ไฟล์เดียวที่มีคนนั่งตรวจอยู่หน้าจอเท่านั้น (ไม่ใช้ในคิวหลายไฟล์ที่รันอัตโนมัติ กันค้าง)
// เลือกแล้วจะจำ alias ไว้ (rememberSaleNameAlias) ให้จับคู่เองได้เลยครั้งถัดไปไม่ต้องถามซ้ำ
var _pdfiSaleOwnerCtx = null;
function _pdfiResolveSaleOwnerAndProceed(parsed, dealerMatch, onResolved) {
  var r = _pdfiResolveSaleOwner(parsed, dealerMatch);
  if (!r.needsMap) { onResolved(r.value); return; }
  var names = (typeof salesOverviewSaleNames === 'function' ? salesOverviewSaleNames() : []);
  var html = '<div class="hint" style="margin-bottom:10px">พบชื่อเซลในบิล (Credit Rep.): <b>"' + sanitize(r.raw) + '"</b> — ไม่ตรงกับชื่อเซลคนไหนในระบบ เลือกว่าเป็นใคร (จะจำไว้ให้จับคู่เองครั้งถัดไป)</div>';
  html += '<select id="pdfiSaleOwnerSel" class="inp"><option value="">-- ใช้เซลของ Dealer แทน (' + sanitize(r.value || 'ไม่ระบุ') + ') --</option>' +
    names.map(function(n) { return '<option value="' + sanitize(n) + '">' + sanitize(n) + '</option>'; }).join('') + '</select>';
  html += '<button class="btn bp btn-full" style="margin-top:12px" onclick="_pdfiConfirmSaleOwnerMap()">✅ ยืนยัน</button>';
  _pdfiSaleOwnerCtx = { raw: r.raw, fallback: r.value, onResolved: onResolved };
  openM('👤 จับคู่ชื่อเซลจากบิล', html);
}
function _pdfiConfirmSaleOwnerMap() {
  var ctx = _pdfiSaleOwnerCtx; _pdfiSaleOwnerCtx = null;
  if (!ctx) return;
  var sel = document.getElementById('pdfiSaleOwnerSel');
  var picked = sel ? sel.value : '';
  if (picked && typeof rememberSaleNameAlias === 'function') rememberSaleNameAlias(ctx.raw, picked);
  closeMForce();
  ctx.onResolved(picked || ctx.fallback || '');
}

// ---------------------------------------------------------------- จับคู่ Dealer / สินค้า / PO ซ้ำ

function _pdfiNormName(s) { return (s || '').replace(/\s+/g, '').toLowerCase(); }

// ตัวเต็ม: นอกจาก Dealer ที่เดาได้แล้ว บอกด้วยว่าเดา "ชัวร์" แค่ไหน — ชัวร์ (certain:true) เฉพาะจับคู่ได้
// ด้วยรหัสเฉพาะตัว (SIS Code/Tax ID) หรือชื่อตรงเป๊ะแบบไม่ซ้ำใครเท่านั้น ส่วนจับคู่แบบ "ใกล้เคียง" (fuzzy
// ชื่อ) ถือว่าไม่ชัวร์เสมอแม้จะเจอแค่เจ้าเดียว เพราะชื่อใกล้เคียงกันเดาผิด Dealer ได้ง่าย — ผู้เรียกต้องให้
// ผู้ใช้ยืนยัน/เลือกเองก่อนเสมอเมื่อ certain:false ห้ามเดาเงียบๆ ทั้งหน้าตรวจสอบทีละไฟล์และคิวหลายไฟล์
function _pdfiFindDealerMatchDetailed(parsed) {
  var dealers = ST.getAll('dealers');
  // Customer Code ในใบกำกับภาษี = SIS Code ของ Dealer ในระบบนี้ (เลขเฉพาะตัวต่อ Dealer ของผู้ขายรายนี้)
  // แม่นกว่า Tax ID/ชื่อเพราะไม่มีทางซ้ำข้าม Dealer เลย เช็คก่อนเป็นอันดับแรก
  if (parsed.customerCode) {
    var bySis = dealers.filter(function(d) { return d.sisCode && d.sisCode.trim().toLowerCase() === parsed.customerCode.trim().toLowerCase(); });
    if (bySis.length) return { dealer: bySis[0], certain: bySis.length === 1 };
  }
  if (parsed.taxId) {
    var byTax = dealers.filter(function(d) { return d.taxId && d.taxId.replace(/\D/g, '') === parsed.taxId.replace(/\D/g, ''); });
    if (byTax.length) return { dealer: byTax[0], certain: byTax.length === 1 };
  }
  if (parsed.dealerName) {
    var norm = _pdfiNormName(parsed.dealerName);
    var exact = dealers.filter(function(d) { return _pdfiNormName(d.name) === norm; });
    if (exact.length) return { dealer: exact[0], certain: exact.length === 1 };
    var partial = dealers.filter(function(d) {
      var dn = _pdfiNormName(d.name);
      return dn && norm && (dn.indexOf(norm) !== -1 || norm.indexOf(dn) !== -1);
    });
    if (partial.length) return { dealer: partial[0], certain: false };
  }
  return { dealer: null, certain: false };
}

// ตัดส่วนท้าย PO ที่มักใช้บอกรอบ/เวอร์ชันแทนที่จะเป็น PO คนละใบจริงๆ ออกก่อนเทียบ (เช่น "#2", "_REV1", "-R2",
// "_REV.1" — เจอรูปแบบมีจุดคั่นนี้จริงจาก PO ลูกค้า (views-pdfimport-po.js) จึงเพิ่ม "." เข้าไปในตัวคั่นที่ตัดได้)
function _pdfiNormPO(po) {
  return (po || '')
    .replace(/[\s_.-]*(rev|r)[\s_.-]*\d+$/i, '')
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

// เช็คว่าเลขที่ Invoice/DO จากไฟล์นี้เคยถูกบันทึกไว้แล้วในระบบหรือยัง (ทุกรอบส่งมอบของทุก SO ทั้งระบบ ไม่ใช่
// แค่ SO ที่จับคู่ได้) — กันไฟล์เดิมถูกนำเข้าซ้ำโดยไม่รู้ตัว (เช่นเผลอเลือกไฟล์เดิมซ้ำตอนเลือกหลายไฟล์พร้อมกัน)
// แค่เตือน ไม่บล็อก เพราะบางที supplier ออกใบแก้ไข invoice เลขเดิมจริงๆ ก็มี ต้องให้คนตัดสินเองเสมอ
function _pdfiFindDuplicateImport(parsed) {
  if (!parsed || (!parsed.invoiceNo && !parsed.doNoRaw)) return null;
  if (typeof soAllShipmentRounds !== 'function') return null;
  var invNorm = (parsed.invoiceNo || '').trim().toLowerCase();
  var doNorm = (parsed.doNoRaw || '').trim().toLowerCase();
  var rounds = soAllShipmentRounds();
  for (var i = 0; i < rounds.length; i++) {
    var r = rounds[i];
    var rInv = (r.invoiceNumber || '').trim().toLowerCase();
    var rDo = (r.doNumber || '').trim().toLowerCase();
    if ((invNorm && rInv && rInv === invNorm) || (doNorm && rDo && rDo === doNorm)) return r;
  }
  return null;
}

// parsed (ถ้ามี): เทียบรายการสินค้าในไฟล์ PDF นี้กับรายการของรอบที่ซ้ำกันจริงๆ ว่าตรงกันทุกอย่าง (น่าจะเป็นไฟล์
// เดิมที่เคยนำเข้าไปแล้ว) หรือจำนวน/รายการต่างกัน (อาจเป็นใบแก้ไข invoice เลขเดิม) ช่วยตัดสินใจไม่ต้องเปิด SO
// ไปไล่ดูเองว่าจะข้ามไฟล์นี้ดีหรือยังมีส่วนที่ต้องบันทึกเพิ่ม
function _pdfiDuplicateWarningHtml(dup, parsed) {
  if (!dup) return '';
  var html = '<div style="border:1px solid #b45309;background:rgba(180,83,9,.12);border-radius:8px;padding:8px 10px;margin-bottom:10px;font-size:12px;color:#b45309">' +
    '⚠️ เลขที่ Invoice/DO นี้มีบันทึกไว้แล้วที่ SO ' + sanitize(dup.soNumber) + (dup.date ? ' (รอบวันที่ ' + sanitize(dup.date) + ')' : '') +
    ' — ไฟล์นี้อาจเคยนำเข้าไปแล้ว ตรวจสอบก่อนนำเข้าซ้ำ';
  if (parsed) {
    var cmp = _pdfiCompareItemsToRound(dup, parsed);
    html += '<div style="margin-top:4px">' + (cmp.same ? '✅ รายการ/จำนวนในไฟล์นี้ตรงกับรอบที่บันทึกไว้แล้วทุกอย่าง (น่าจะเป็นไฟล์เดิม กดข้ามได้)' :
      '⚠️ รายการ/จำนวนในไฟล์นี้ไม่ตรงกับรอบที่บันทึกไว้ทั้งหมด (อาจเป็นใบแก้ไข invoice เลขเดิม) — ตรวจรายการด้านล่างก่อนตัดสินใจ') + '</div>';
  }
  html += '</div>';
  return html;
}

// เทียบจำนวนต่อ SKU ของรอบที่บันทึกไว้แล้ว (round, จาก soAllShipmentRounds/_pdfiFindDuplicateImport) กับ
// รายการในไฟล์ PDF ที่กำลังจะนำเข้า (resolve SKU ด้วยตรรกะเดียวกับตอนบันทึกจริง — ดู _pdfiResolveItem)
function _pdfiCompareItemsToRound(round, parsed) {
  var roundQty = {};
  (round.items || []).forEach(function(it) { if (it.sku) roundQty[it.sku] = (roundQty[it.sku] || 0) + (Number(it.qty) || 0); });
  var pdfQty = {};
  (parsed.items || []).forEach(function(raw) {
    var resolved = _pdfiResolveItem(raw);
    if (resolved.sku) pdfQty[resolved.sku] = (pdfQty[resolved.sku] || 0) + (Number(raw.qty) || 0);
  });
  var allSkus = Object.keys(Object.assign({}, roundQty, pdfQty));
  var same = allSkus.length > 0 && allSkus.every(function(sku) { return (roundQty[sku] || 0) === (pdfQty[sku] || 0); });
  return { same: same, roundQty: roundQty, pdfQty: pdfQty };
}

// สรุปสถานะส่งมอบปัจจุบันของ SO ที่จับคู่ได้ (สั่ง/ส่งแล้ว/คงเหลือต่อรายการ) + ประวัติทุกรอบที่เคยบันทึกแล้ว
// (วันที่/DO/Invoice/รายการ) เทียบกับรายการในไฟล์ PDF ที่กำลังจะนำเข้า — ให้เห็นภาพรวมว่า SO นี้นำเข้า/บันทึก
// ส่งมอบอะไรไปแล้วบ้างโดยไม่ต้องเปิด SO ไปไล่ดูเอง ช่วยตัดสินใจว่าควรกดข้ามไฟล์นี้ หรือบันทึกส่วนที่ยังไม่ได้
// บันทึก — ใช้ร่วมกันทั้งหน้าตรวจสอบก่อนนำเข้า (ต่อ SO ที่จับคู่ได้แต่ละใบ) และหน้าบันทึกส่งมอบรอบนี้ (ต่อ SO เดียว)
function _pdfiSoHistoryHtml(so, parsed, dup) {
  if (!so) return '';
  var shipments = (typeof _soMigrateLegacyShipment === 'function') ? _soMigrateLegacyShipment(so) : (so.shipments || []);
  var delivered = {};
  shipments.forEach(function(sh) {
    (sh.items || []).forEach(function(it) { if (it.sku) delivered[it.sku] = (delivered[it.sku] || 0) + (Number(it.qty) || 0); });
  });
  var pdfQtyBySku = {};
  (parsed.items || []).forEach(function(raw) {
    var resolved = _pdfiResolveItem(raw);
    if (resolved.sku) pdfQtyBySku[resolved.sku] = (pdfQtyBySku[resolved.sku] || 0) + (Number(raw.qty) || 0);
  });

  var html = '<div style="font-size:12px;color:var(--text2);margin-bottom:6px">📦 สถานะส่งมอบปัจจุบันของ SO ' + sanitize(so.soNumber) + ' — บันทึกไปแล้ว ' + shipments.length + ' รอบ</div>';

  var itemRows = (so.items || []).filter(function(it) { return it.sku; });
  if (itemRows.length) {
    html += '<table style="width:100%;border-collapse:collapse;margin-bottom:8px"><thead><tr style="color:var(--text2)">' +
      '<th style="text-align:left;padding:2px 6px;font-size:10.5px">สินค้า</th>' +
      '<th style="text-align:right;padding:2px 6px;font-size:10.5px">สั่ง</th>' +
      '<th style="text-align:right;padding:2px 6px;font-size:10.5px">ส่งแล้ว</th>' +
      '<th style="text-align:right;padding:2px 6px;font-size:10.5px">คงเหลือ</th>' +
      '<th style="text-align:right;padding:2px 6px;font-size:10.5px">ในไฟล์นี้</th>' +
      '</tr></thead><tbody>';
    itemRows.forEach(function(it) {
      var ord = Number(it.qty) || 0;
      var del = delivered[it.sku] || 0;
      var rem = Math.max(0, ord - del);
      var pdfQty = pdfQtyBySku[it.sku] || 0;
      var overshoot = pdfQty > rem;
      html += '<tr' + (overshoot ? ' style="color:#b45309"' : '') + '>' +
        '<td style="padding:2px 6px;font-size:11px">' + sanitize(it.model || it.sku) + '</td>' +
        '<td style="padding:2px 6px;font-size:11px;text-align:right">' + ord + '</td>' +
        '<td style="padding:2px 6px;font-size:11px;text-align:right">' + del + '</td>' +
        '<td style="padding:2px 6px;font-size:11px;text-align:right">' + rem + '</td>' +
        '<td style="padding:2px 6px;font-size:11px;text-align:right">' + (pdfQty ? pdfQty + (overshoot ? ' ⚠️' : '') : '-') + '</td>' +
        '</tr>';
    });
    html += '</tbody></table>';
  }

  if (shipments.length) {
    html += '<div style="font-size:11px;color:var(--text2);margin-bottom:4px">ประวัติรอบที่บันทึกแล้ว:</div>';
    shipments.forEach(function(sh) {
      var isDup = dup && dup.id === sh.id;
      var itemsSummary = (sh.items || []).map(function(it) { return sanitize(it.model || it.sku || '') + ' ×' + (it.qty || 0); }).join(', ') || '-';
      html += '<div style="font-size:11px;padding:4px 6px;border-radius:6px;margin-bottom:3px;' + (isDup ? 'background:rgba(180,83,9,.15);border:1px solid #b45309' : 'background:var(--bg2)') + '">' +
        (isDup ? '⚠️ ตรงกับไฟล์นี้ (เลข Invoice/DO เดียวกัน) — ' : '') +
        (sh.date ? fD(sh.date) : '-') + ' · DO ' + sanitize(sh.doNumber || '-') + ' / Invoice ' + sanitize(sh.invoiceNumber || '-') + '<br>' + itemsSummary +
        '</div>';
    });
  } else {
    html += '<div style="font-size:11px;color:var(--text2)">ยังไม่เคยบันทึกรอบส่งมอบใดเลยสำหรับ SO นี้</div>';
  }
  return html;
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

// ---------------------------------------------------------------- คิวนำเข้าหลายไฟล์พร้อมกัน

var _pdfiQueue = [];           // [{ name, status: 'pending'|'reviewing'|'opened'|'committed'|'error', parsed, error, dealerMatch, candidates }]
var _pdfiQueueActiveIdx = null; // index ของไฟล์ที่กำลังตรวจสอบอยู่ ณ ตอนนี้ (ใช้ mark สถานะตอนกดดำเนินการต่อ)

// อ่าน+parse ทุกไฟล์ทีละไฟล์ตามลำดับ (กันโหลด PDF หลายสิบไฟล์พร้อมกันจนเบราว์เซอร์หน่วง) พร้อมอัปเดตสถานะ
// ความคืบหน้าไปเรื่อยๆ ระหว่างรอ แล้วค่อยเปิดหน้าคิวให้ตรวจสอบ/นำเข้าทีละใบหลังอ่านครบทุกไฟล์
function _pdfiProcessFileQueue(files) {
  var statusEl = document.getElementById('pdfiStatus');
  var total = files.length;
  _pdfiQueue = files.map(function(f) { return { name: f.name, status: 'pending', parsed: null, error: null, dealerMatch: null, dealerCertain: false, saleOwnerInfo: null, candidates: [], duplicate: null, selected: false, expanded: false }; });
  var chain = Promise.resolve();
  files.forEach(function(file, idx) {
    chain = chain.then(function() {
      if (statusEl) statusEl.innerHTML = _pdfiProgressBarHtml(idx, total, { label: '⏳ กำลังอ่านไฟล์ — ' + sanitize(file.name) });
      return ensurePdfJs()
        .then(function() { return file.arrayBuffer(); })
        .then(_pdfiExtractLines)
        .then(function(lines) {
          var parsed = _pdfiParseInvoice(lines);
          if (!parsed.items.length) {
            _pdfiQueue[idx].status = 'error';
            _pdfiQueue[idx].error = 'ดึงรายการสินค้าไม่สำเร็จ — อาจเป็นรูปสแกน หรือรูปแบบไม่ตรงกับที่รองรับตอนนี้';
            return;
          }
          _pdfiQueue[idx].parsed = parsed;
          var dm = _pdfiFindDealerMatchDetailed(parsed);
          _pdfiQueue[idx].dealerMatch = dm.dealer;
          _pdfiQueue[idx].dealerCertain = dm.certain;
          _pdfiQueue[idx].saleOwnerInfo = _pdfiResolveSaleOwner(parsed, dm.dealer);
          _pdfiQueue[idx].candidates = _pdfiFindCandidateSOs(_pdfiQueue[idx].dealerMatch, parsed.poNo);
          _pdfiQueue[idx].duplicate = _pdfiFindDuplicateImport(parsed);
        })
        .catch(function(err) {
          _pdfiQueue[idx].status = 'error';
          _pdfiQueue[idx].error = (err && err.message) ? err.message : 'เกิดข้อผิดพลาดระหว่างอ่านไฟล์ PDF';
        });
    });
  });
  chain.then(function() {
    closeMForce();
    _pdfiShowQueueList();
  });
}

function _pdfiQueueCounts() {
  var done = 0, errors = 0, skipped = 0;
  _pdfiQueue.forEach(function(q) {
    if (q.status === 'committed' || q.status === 'opened' || q.status === 'created') done++;
    else if (q.status === 'error') errors++;
    else if (q.status === 'skipped') skipped++;
  });
  return { total: _pdfiQueue.length, done: done, errors: errors, skipped: skipped };
}

// ไฟล์ที่ "ปลอดภัยพอ" จะให้ระบบสร้าง/บันทึกให้อัตโนมัติจากหน้าคิวได้เลยโดยไม่ต้องเปิดฟอร์มตรวจทีละอัน —
// จำกัดเฉพาะกรณีจับคู่ Dealer ได้ "ชัวร์" (dealerCertain — ดู _pdfiFindDealerMatchDetailed, ไม่ใช่แค่เจอ
// Dealer ใกล้เคียงแบบเดา) และจับคู่ PO ได้ "เป๊ะ" กับ SO เดิมอันเดียวเท่านั้น (เพิ่มรอบส่งมอบให้ SO นั้น ใช้
// soRecordShipmentRound ตรงๆ ไม่มี confirm()/การสร้าง Dealer ใหม่/ย้ายหน้าเหมือนตอนสร้าง SO ใหม่ จึงวนทำ
// หลายไฟล์รวดเดียวได้อย่างปลอดภัย) — เคสอื่น (ไม่เจอ Dealer, Dealer กำกวม/ไม่ชัดเจน, ไม่เจอ PO ที่ตรง,
// หรือเจอ PO ใกล้เคียงหลายอัน) ถือว่ากำกวม ต้องให้คนตรวจเอง ไม่ให้ระบบเดาแทน
function _pdfiQueueEligibleForBulk(q) {
  return q && q.status === 'pending' && q.parsed && q.dealerMatch && q.dealerCertain &&
    q.candidates && q.candidates.length === 1 && q.candidates[0].reason === 'exact';
}

// ไฟล์ที่จับคู่ Dealer ได้ชัดเจน (dealerCertain) แต่ "ไม่เจอ PO เดิมเลยสักใบ" (ไม่ใช่แค่ไม่เจอ แบบเป๊ะ —
// ไม่เจอใกล้เคียงด้วย) และชื่อเซลจากบิล (Credit Rep.) จับคู่ได้ชัดเจนหรือไม่มีให้จับคู่เลย (ไม่ต้องถามใคร —
// ดู saleOwnerInfo.needsMap) ถือว่าปลอดภัยพอให้ระบบสร้าง SO ใหม่ให้อัตโนมัติได้เช่นกัน เพราะ Dealer มีอยู่
// แล้วไม่ต้องถามสร้าง Dealer ใหม่ (ตัด confirm() ของฟอร์มปกติออกได้) — เคสที่ยังกำกวม (ไม่เจอ Dealer, Dealer
// ไม่ชัดเจน, เจอ PO ใกล้เคียงแต่ไม่เป๊ะ, หรือชื่อเซลในบิลไม่รู้จัก) ยังต้องให้คนตรวจเองผ่านหน้าตรวจสอบปกติเสมอ
// (หน้าตรวจสอบปกติจะถามให้เลือก Dealer/จับคู่ชื่อเซลเอง — ไม่เดาเงียบๆ แบบที่คิวเคยทำมาก่อน)
function _pdfiQueueEligibleForNewSOBulk(q) {
  return q && q.status === 'pending' && q.parsed && q.dealerMatch && q.dealerCertain &&
    q.candidates && q.candidates.length === 0 &&
    !(q.saleOwnerInfo && q.saleOwnerInfo.needsMap);
}

// 'round' = เพิ่มรอบส่งมอบให้ SO เดิมที่เจอ, 'new' = สร้าง SO ใหม่, null = กำกวม ต้องตรวจเอง
function _pdfiQueueBulkAction(q) {
  if (_pdfiQueueEligibleForBulk(q)) return 'round';
  if (_pdfiQueueEligibleForNewSOBulk(q)) return 'new';
  return null;
}

// ตั้งสถานะ SO ให้ตรงตามตัวเลือก "หลังนำเข้า" ที่ผู้ใช้เลือกไว้ (เช่น "ปิด SO ทันที") หลังสร้าง/บันทึกส่งมอบ
// จากไฟล์ PDF สำเร็จแล้ว — เดินหน้าอย่างเดียวตาม _SO_ORDER (เผื่อ targetStatus ตามหลังสถานะปัจจุบันอยู่แล้ว
// เช่น SO ก่อนหน้าในชุดเดียวกันทำให้ปิดไปแล้ว) ไม่ผ่าน saveSOStatus เพราะฟังก์ชันนั้นอ่านค่าจาก DOM ของฟอร์ม
// สถานะโดยตรง ไม่เหมาะกับการตั้งค่าแบบ bulk/เบื้องหลังแบบนี้ — ทำ log entry ให้เหมือนกันแค่ไม่มีช่องกรอกเพิ่มเติม
function _pdfiApplyPostImportStatus(soId, targetStatus) {
  if (!targetStatus || !soId) return;
  var s = ST.getOne('salesOrders', soId);
  if (!s) return;
  var order = (typeof _SO_ORDER !== 'undefined' && _SO_ORDER) ? _SO_ORDER : ['po_received', 'so_open', 'partial_shipped', 'shipped', 'invoiced', 'closed'];
  var curIdx = order.indexOf(s.status);
  var targetIdx = order.indexOf(targetStatus);
  if (targetIdx === -1 || targetIdx <= curIdx) return;
  var cfg = (typeof getConfig === 'function') ? getConfig() : {};
  var info = (typeof SO_STATUS !== 'undefined' && SO_STATUS[targetStatus]) ? SO_STATUS[targetStatus] : { label: targetStatus, icon: '?' };
  var logs = (s.logs || []).slice();
  logs.push({ date: _td(), action: info.icon + ' ' + info.label, note: 'ตั้งสถานะอัตโนมัติหลังนำเข้า PDF', by: cfg.saleName || '', fromStatus: s.status, toStatus: targetStatus });
  var updated = ST.update('salesOrders', soId, { status: targetStatus, logs: logs, updatedAt: new Date().toISOString() });
  if (typeof syncItemToFirebase === 'function') syncItemToFirebase('salesOrders', updated);
}

function _pdfiQueueToggleExpand(idx) {
  var q = _pdfiQueue[idx];
  if (!q) return;
  q.expanded = !q.expanded;
  _pdfiShowQueueList();
}

function _pdfiQueueToggleSelect(idx, checked) {
  var q = _pdfiQueue[idx];
  if (!q) return;
  q.selected = !!checked;
}

function _pdfiQueueSelectAllSafe() {
  _pdfiQueue.forEach(function(q) { if (_pdfiQueueBulkAction(q) && !q.duplicate) q.selected = true; });
  _pdfiShowQueueList();
}

function _pdfiQueueSkip(idx) {
  var q = _pdfiQueue[idx];
  if (!q) return;
  q.status = 'skipped';
  q.selected = false;
  _pdfiShowQueueList();
}

function _pdfiQueueSkipAllDuplicates() {
  _pdfiQueue.forEach(function(q) { if (q.status === 'pending' && q.duplicate) { q.status = 'skipped'; q.selected = false; } });
  _pdfiShowQueueList();
}

// รายการสินค้าแบบย่อ ให้ดูได้ในหน้าคิวเลยโดยไม่ต้องกดเข้าหน้าตรวจสอบทีละไฟล์ก่อน
function _pdfiItemsPreviewHtml(parsed) {
  var rows = parsed.items.map(function(raw) {
    var resolved = _pdfiResolveItem(raw);
    return '<tr><td style="padding:2px 6px;font-size:11px">' + sanitize(raw.code) + '</td>' +
      '<td style="padding:2px 6px;font-size:11px">' + sanitize(resolved.model) + '</td>' +
      '<td style="padding:2px 6px;font-size:11px;text-align:right">' + (raw.qty || 0) + '</td>' +
      '<td style="padding:2px 6px;font-size:11px;text-align:right">' + (raw.unitPrice || 0).toLocaleString() + '</td></tr>';
  }).join('');
  return '<table style="width:100%;border-collapse:collapse;margin-top:4px"><thead><tr style="color:var(--text2)">' +
    '<th style="text-align:left;padding:2px 6px;font-size:10.5px">รหัส</th><th style="text-align:left;padding:2px 6px;font-size:10.5px">สินค้า</th>' +
    '<th style="text-align:right;padding:2px 6px;font-size:10.5px">จำนวน</th><th style="text-align:right;padding:2px 6px;font-size:10.5px">ราคา/หน่วย</th>' +
    '</tr></thead><tbody>' + rows + '</tbody></table>';
}

function _pdfiQueueRowDetailHtml(q) {
  var parsed = q.parsed;
  var html = '<div style="margin-top:6px;padding-top:6px;border-top:1px dashed var(--border);font-size:11.5px">';
  html += '<div>PO จากไฟล์: ' + sanitize(parsed.poNo || '-') + ' · SO ' + sanitize(parsed.soNoRaw || '-') + ' / DO ' + sanitize(parsed.doNoRaw || '-') + ' / Invoice ' + sanitize(parsed.invoiceNo || '-') + '</div>';
  if (q.candidates && q.candidates.length) {
    html += '<div style="margin-top:4px">' + (q.candidates[0].reason === 'exact' ? '✅ ตรงกับ SO เดิมแบบเป๊ะ: ' : '⚠️ ใกล้เคียง SO เดิม (ตรวจสอบก่อน): ') +
      q.candidates.map(function(c) { return sanitize(c.so.soNumber); }).join(', ') + '</div>';
  } else {
    html += '<div style="margin-top:4px;color:var(--text2)">ไม่เจอ PO เดิมที่ตรง — จะเป็นการสร้าง SO ใหม่</div>';
  }
  html += _pdfiDuplicateWarningHtml(q.duplicate, parsed);
  html += _pdfiItemsPreviewHtml(parsed);
  (q.candidates || []).forEach(function(c) {
    html += '<details style="margin-top:6px"><summary style="cursor:pointer;font-size:11px;color:var(--text2)">📦 ดูสถานะส่งมอบ/ประวัตินำเข้าของ SO ' + sanitize(c.so.soNumber) + '</summary>' +
      '<div style="margin-top:6px">' + _pdfiSoHistoryHtml(c.so, parsed, q.duplicate) + '</div></details>';
  });
  html += '</div>';
  return html;
}

// ไฟล์อื่นในคิวอาจอ้างถึง PO เดียวกับไฟล์ที่เพิ่งสร้าง SO ใหม่ไป หรือ PO เดียวกับไฟล์ที่เพิ่งบันทึกรอบส่งมอบ
// ไปแล้วก่อนหน้านี้ — candidates/duplicate ของแต่ละไฟล์คำนวณไว้ "ครั้งเดียว" ตอนอ่านไฟล์ครั้งแรก (ก่อนไฟล์อื่น
// ในคิวถูกนำเข้าจริง) จึงอาจเก่า/ไม่เห็น SO ที่เพิ่งถูกสร้าง/อัปเดตจากไฟล์ก่อนหน้าในคิวเดียวกัน (เช่น 2 ไฟล์
// เป็น PO ใหม่เดียวกัน — ไฟล์แรกสร้าง SO ใหม่ไปแล้ว ไฟล์ที่สองควรเห็นว่ามี SO นี้แล้วแทนที่จะสร้างซ้ำอีกใบ)
// — คำนวณใหม่ทุกครั้งที่เปิดหน้าคิว (ไม่แพง แค่ดู SO/รอบส่งมอบที่มีอยู่ ไม่ต้องอ่าน PDF ซ้ำ) ให้ไฟล์ที่ยัง
// ไม่ได้ตรวจสอบ (status 'pending') เห็นสถานะล่าสุดเสมอตอนกลับมาดูคิว
function _pdfiQueueRefreshPendingMatches() {
  _pdfiQueue.forEach(function(q) {
    if (q.status !== 'pending' || !q.parsed) return;
    q.candidates = _pdfiFindCandidateSOs(q.dealerMatch, q.parsed.poNo);
    q.duplicate = _pdfiFindDuplicateImport(q.parsed);
    // ชื่อเซลที่เคยกำกวม (ไม่รู้จัก) อาจเพิ่งถูกจำ alias ไว้จากไฟล์อื่นในคิวเดียวกันที่เพิ่งตรวจสอบไป
    // (ดู _pdfiConfirmSaleOwnerMap) — คำนวณใหม่ทุกครั้งที่เปิดหน้าคิวเพื่อให้ไฟล์ที่เหลือจับคู่เองได้ทันที
    q.saleOwnerInfo = _pdfiResolveSaleOwner(q.parsed, q.dealerMatch);
  });
}

// หน้าสรุปคิว — แสดงสถานะทุกไฟล์ (สำเร็จ/ดึงไม่ได้/นำเข้าแล้ว/ข้าม) กดขยายดูสรุปย่อได้โดยไม่ต้องเข้าหน้า
// ตรวจสอบทีละไฟล์ก่อน และติ๊กไฟล์ที่ "จับคู่ PO ได้เป๊ะ" (ไม่กำกวม) ให้ระบบบันทึกส่งมอบให้พร้อมกันหลายไฟล์ได้เลย
// — ไฟล์ที่กำกวม/ไม่เจอ Dealer ยังคงต้องกด "ตรวจสอบ" แล้วผ่านหน้าตรวจสอบทีละไฟล์เหมือนเดิมเสมอ
function _pdfiShowQueueList() {
  _pdfiQueueRefreshPendingMatches();
  var c = _pdfiQueueCounts();
  var eligible = _pdfiQueue.filter(function(q) { return _pdfiQueueBulkAction(q) && !q.duplicate; }).length;
  var selected = _pdfiQueue.filter(function(q) { return _pdfiQueueBulkAction(q) && q.selected; }).length;
  var anyDuplicatePending = _pdfiQueue.some(function(q) { return q.status === 'pending' && q.duplicate; });

  var resolved = c.done + c.errors + c.skipped;
  var html = '<div class="hint" style="margin-bottom:10px">อ่านไฟล์ครบแล้ว ' + c.total + ' ไฟล์ — กด "▸" เพื่อดูสรุปย่อแต่ละไฟล์ในนี้ได้เลย ไฟล์ที่จับคู่ Dealer/PO ได้ชัดเจนไม่กำกวม ติ๊กเลือกแล้วกด "สร้าง/บันทึกที่เลือก" พร้อมกันได้ (ทั้งเพิ่มรอบส่งมอบให้ SO เดิม และสร้าง SO ใหม่) ส่วนไฟล์ที่กำกวมยังต้องกด "ตรวจสอบ" ทีละไฟล์</div>';
  html += _pdfiProgressBarHtml(resolved, c.total, {
    errors: c.errors > 0,
    sub: 'สำเร็จ ' + c.done + ' · ข้าม ' + c.skipped + ' · ดึงไม่ได้ ' + c.errors + ' · เหลืออีก ' + Math.max(0, c.total - resolved)
  });
  if (resolved >= c.total && c.total > 0) {
    html += '<div style="font-size:12.5px;font-weight:600;margin-bottom:8px;color:' + (c.errors ? '#b45309' : '#16a34a') + '">' + (c.errors ? '⚠️ ดำเนินการครบทุกไฟล์แล้ว แต่มีไฟล์ที่ผิดพลาด ' + c.errors + ' ไฟล์' : '✅ นำเข้าครบทุกไฟล์แล้ว') + '</div>';
  }

  if (eligible > 0 || anyDuplicatePending) {
    html += '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">';
    if (eligible > 0) html += '<button class="btn bo" style="padding:4px 10px;font-size:11.5px" onclick="_pdfiQueueSelectAllSafe()">เลือกไฟล์ที่ปลอดภัยทั้งหมด (' + eligible + ')</button>';
    if (anyDuplicatePending) html += '<button class="btn bo" style="padding:4px 10px;font-size:11.5px" onclick="_pdfiQueueSkipAllDuplicates()">ข้ามไฟล์ที่ซ้ำทั้งหมด</button>';
    html += '</div>';
    if (eligible > 0) {
      html += '<div style="margin-bottom:6px"><label class="lbl" style="font-size:11px">หลังสร้าง/บันทึกแล้ว ให้ตั้งสถานะ SO เป็น (ใช้กับไฟล์ที่ติ๊กเลือกไว้ตอนกดปุ่มด้านล่าง)</label>';
      html += '<select class="inp" id="pdfiPostStatus" style="max-width:360px">' +
        '<option value="">ตามระบบปกติ (เป็น "ส่งแล้ว" อัตโนมัติถ้าส่งครบทุกรายการ)</option>' +
        '<option value="closed">ปิด SO ทันที (ไม่ต้องไปกดอัปเดตสถานะ/ปิด PO ทีหลัง)</option>' +
        '</select></div>';
    }
    if (selected > 0) html += '<div><button class="btn bs" style="padding:4px 10px;font-size:11.5px" onclick="_pdfiQueueBulkCommit()">✅ สร้าง/บันทึกที่เลือก (' + selected + ')</button></div>';
  }

  _pdfiQueue.forEach(function(q, idx) {
    var bulkAction = _pdfiQueueBulkAction(q);
    html += '<div style="border:1px solid var(--border);border-radius:8px;padding:8px 10px;margin-bottom:6px">';
    html += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px">';
    html += '<div style="min-width:0;flex:1;display:flex;align-items:center;gap:6px">';
    if (bulkAction) html += '<input type="checkbox" ' + (q.selected ? 'checked' : '') + ' onchange="_pdfiQueueToggleSelect(' + idx + ',this.checked)">';
    if (q.parsed) html += '<button class="btn bo" style="padding:1px 6px;font-size:11px" onclick="_pdfiQueueToggleExpand(' + idx + ')">' + (q.expanded ? '▾' : '▸') + '</button>';
    html += '<div style="min-width:0;flex:1">';
    html += '<div style="font-size:12.5px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + sanitize(q.name) + '</div>';
    if (q.status === 'error') {
      html += '<div style="font-size:11px;color:#b91c1c">⚠️ ' + sanitize(q.error || 'ดึงข้อมูลไม่สำเร็จ') + '</div>';
    } else if (q.status === 'committed') {
      html += '<div style="font-size:11px;color:#16a34a">✅ บันทึกส่งมอบแล้ว</div>';
    } else if (q.status === 'created') {
      html += '<div style="font-size:11px;color:#16a34a">✅ สร้าง SO ใหม่แล้ว</div>';
    } else if (q.status === 'opened') {
      html += '<div style="font-size:11px;color:#16a34a">✅ เปิดฟอร์มสร้าง SO ให้แล้ว (ตรวจสอบ/กดบันทึกในฟอร์มนั้นต่อให้เสร็จ)</div>';
    } else if (q.status === 'skipped') {
      html += '<div style="font-size:11px;color:var(--text2)">⏭️ ข้ามไฟล์นี้แล้ว</div>';
    } else {
      var tag = bulkAction === 'round' ? ' · ✅ จับคู่ PO เป๊ะ (เพิ่มรอบส่งมอบ)' : bulkAction === 'new' ? ' · ✅ ไม่มี PO ซ้ำ (จะสร้าง SO ใหม่)' : '';
      var dealerLabel = q.dealerMatch ? sanitize(q.dealerMatch.name) + (q.dealerCertain ? '' : ' ⚠️ไม่ชัดเจน') : '❓ ไม่พบ Dealer';
      var saleWarn = (q.saleOwnerInfo && q.saleOwnerInfo.needsMap) ? ' · ⚠️ไม่รู้จักชื่อเซล "' + sanitize(q.saleOwnerInfo.raw) + '"' : '';
      html += '<div style="font-size:11px;color:var(--text2)">' + q.parsed.items.length + ' รายการ · ' + dealerLabel + saleWarn + tag + '</div>';
      if (q.duplicate) html += '<div style="font-size:11px;color:#b45309">⚠️ ซ้ำกับ SO ' + sanitize(q.duplicate.soNumber) + ' ที่เคยบันทึกไว้แล้ว</div>';
    }
    html += '</div></div>';
    html += '<div style="display:flex;gap:4px;flex-shrink:0">';
    if (q.status === 'pending' || q.status === 'reviewing') {
      html += '<button class="btn bs" style="padding:4px 8px;font-size:12px" onclick="_pdfiQueueReview(' + idx + ')">ตรวจสอบ</button>';
      html += '<button class="btn bo" style="padding:4px 8px;font-size:12px" onclick="_pdfiQueueSkip(' + idx + ')">ข้าม</button>';
    }
    html += '</div>';
    html += '</div>';
    if (q.expanded && q.parsed) html += _pdfiQueueRowDetailHtml(q);
    html += '</div>';
  });
  html += '<div class="hint" style="margin-top:8px">ปิดหน้าต่างนี้ได้ตามปกติ — กดปุ่ม "📄 ดูคิว PDF" ที่มุมจอกลับมาที่รายการนี้ได้จนกว่าจะครบทุกไฟล์</div>';
  openM('📄 คิวนำเข้า PDF (' + c.total + ' ไฟล์)', html);
  _pdfiRenderQueueBadge();
}

function _pdfiQueueReview(idx) {
  var q = _pdfiQueue[idx];
  if (!q || !q.parsed) return;
  q.status = 'reviewing';
  _pdfiQueueActiveIdx = idx;
  closeMForce();
  _pdfiShowMatchConfirm(q.parsed, q.dealerMatch, q.candidates, q.dealerCertain);
}

// สร้าง roundItems เริ่มต้นจากรายการที่ parse ได้ตรงๆ (จับคู่ SKU เดา guess เดียวกับหน้าตรวจสอบรายไฟล์ —
// ดู _pdfiShowSoRoundReview) ใช้จำนวน/Serial ตามที่อ่านได้จากไฟล์ทั้งหมดโดยไม่ถามผู้ใช้ทีละรายการ เพราะ
// เป็นเส้นทาง "ปลอดภัย" ที่จับคู่ PO ได้เป๊ะแล้วเท่านั้น (ดู _pdfiQueueEligibleForBulk)
function _pdfiBuildRoundItemsFromParsed(soId, parsed) {
  var s = ST.getOne('salesOrders', soId);
  if (!s) return null;
  var items = (s.items || []).slice();
  var roundItems = [];
  var anyNew = false;
  parsed.items.forEach(function(raw) {
    var qty = Math.max(0, Math.round(Number(raw.qty) || 0));
    if (qty <= 0) return;
    var resolved = _pdfiResolveItem(raw);
    var guessIdx = -1;
    if (resolved.sku) {
      for (var i = 0; i < items.length; i++) { if (items[i].sku === resolved.sku) { guessIdx = i; break; } }
    }
    var sku;
    if (guessIdx === -1) {
      sku = resolved.sku || ('pdfi_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7));
      items.push({ sku: sku, model: resolved.model, qty: qty, unitPrice: resolved.unitPrice });
      anyNew = true;
    } else {
      sku = items[guessIdx].sku;
    }
    roundItems.push({ sku: sku, qtyShortage: qty, serials: raw.serials || [] });
  });
  if (anyNew) {
    var updated = ST.update('salesOrders', soId, { items: items });
    if (typeof syncItemToFirebase === 'function') syncItemToFirebase('salesOrders', updated);
  }
  return roundItems;
}

// สร้าง SO ใหม่ตรงๆ จากข้อมูลที่ parse ได้ (ไม่ผ่านฟอร์ม showCreateSOModal/saveCreateSO) — ใช้เฉพาะตอน
// Dealer จับคู่ได้ชัดเจนแล้วเท่านั้น (ดู _pdfiQueueEligibleForNewSOBulk) จึงไม่ต้องมี confirm() ถาม "สร้าง
// Dealer ใหม่ไหม" แบบฟอร์มปกติ และไม่ไป go('soDetail',...) ย้ายหน้าเหมือนฟอร์มปกติ เพื่อให้วนสร้างหลายไฟล์
// รวดเดียวจากหน้าคิวได้อย่างปลอดภัย — ปฏิบัติเหมือนโหมด "บันทึกย้อนหลัง" ของฟอร์มปกติเสมอ (ของที่มาจาก PDF
// ใบกำกับภาษีถือว่าสั่ง+ส่งไปแล้วจริง) คือสร้าง SO แล้วบันทึกส่งมอบรายการที่ผูก SKU ได้ทันทีในขั้นตอนเดียว
function _pdfiCreateNewSOFromParsed(dealerMatch, parsed, postStatus) {
  var presetItems = parsed.items.map(_pdfiResolveItem);
  var items = presetItems.map(function(it) { return { model: it.model, sku: it.sku, qty: it.qty, unitPrice: it.unitPrice }; });
  if (!items.length) return null;
  var cfg = (typeof getConfig === 'function') ? getConfig() : {};
  var now = new Date().toISOString();
  var soNumber = parsed.soNoRaw || (typeof _soNextNum === 'function' ? _soNextNum('SO') : ('SO' + Date.now()));
  // เงื่อนไขชำระเงินจากไฟล์ (ช่อง "Payment Term") ถ้าไม่มีค่อย fallback ไปใช้ของ Dealer ที่ตั้งไว้ — parsed
  // ดึงมาอยู่แล้วแต่เดิมปล่อยว่างตรงนี้เฉยๆ ไม่ได้เอามาใช้เลย
  var paymentTerm = parsed.paymentTerm || dealerMatch.creditTerm || '';
  var quotationId = '';
  if (typeof _soAutoCreateQuotation === 'function') {
    var newQ = _soAutoCreateQuotation({ dealerId: dealerMatch.id, dealerName: dealerMatch.name, pipelineId: '', poNo: parsed.poNo || '', projectName: '', paymentTerm: paymentTerm }, items);
    if (newQ) quotationId = newQ.id;
  }
  var obj = {
    soNumber: soNumber, type: 'runrate', dealerId: dealerMatch.id, dealerName: dealerMatch.name,
    customerPO: parsed.poNo || '', customerPODate: parsed.invoiceDateIso || '', pipelineId: '', quotationId: quotationId, projectId: '',
    deliveryAddress: '', paymentTerm: paymentTerm, pendingSoNumber: false, runrateId: '', runrateProjectId: '',
    prNumber: '', poNumber: '', invoiceNumber: '', invoiceDate: '', doNumber: '', expectedDelivery: '',
    status: 'po_received', items: items, saleName: cfg.saleName || '',
    // ฟังก์ชันนี้ถูกเรียกจากคิวหลายไฟล์ที่รันอัตโนมัติไม่มีคนนั่งตรวจเท่านั้น — ผู้เรียก (_pdfiQueueBulkAction/
    // _pdfiQueueBulkCommitOne) กรองไฟล์ที่ชื่อเซลในบิลยังไม่รู้จัก (needsMap) ออกไปให้คนตรวจเองก่อนแล้ว จึง
    // เรียก resolve ตรงนี้ได้อย่างปลอดภัย (ไม่ใช่การเดาเงียบๆ อีกต่อไป)
    saleOwner: _pdfiResolveSaleOwner(parsed, dealerMatch).value,
    logs: [{ date: _td(), action: '📄 สร้าง SO / ได้รับ PO', note: 'นำเข้าจาก PDF ใบกำกับภาษี ' + (parsed.invoiceNo || '') + ' (สร้างจากหน้าคิวนำเข้าหลายไฟล์)', by: cfg.saleName || '' }],
    createdAt: now, updatedAt: now, sourceTaskId: ''
  };
  var saved = ST.add('salesOrders', obj);
  if (typeof syncItemToFirebase === 'function') syncItemToFirebase('salesOrders', saved);
  if (typeof addAuditLog === 'function') addAuditLog('create_so', 'salesOrder', saved.id, soNumber, dealerMatch.id, dealerMatch.name);

  var roundItems = [];
  presetItems.forEach(function(it) {
    if (!it.sku || !(it.qty > 0)) return;
    roundItems.push({ sku: it.sku, qtyShortage: it.qty, serials: it.serials || [] });
  });
  if (roundItems.length) {
    var dueSuggest = parsed.dueDateIso || (typeof _soSuggestPaymentDueDate === 'function' ? _soSuggestPaymentDueDate(dealerMatch.id, parsed.invoiceDateIso || '') : '');
    var recorded = soRecordShipmentRound(saved.id, roundItems, parsed.doNoRaw || '', parsed.invoiceNo || '', parsed.invoiceDateIso || '', 'นำเข้าจาก PDF ใบกำกับภาษี ' + (parsed.invoiceNo || ''), dueSuggest || '');
    if (recorded) _pdfiApplyPostImportStatus(saved.id, postStatus);
  }
  return saved;
}

// สร้าง/บันทึกส่งมอบให้ทุกไฟล์ที่ติ๊กเลือกไว้รวดเดียว — จำกัดเฉพาะไฟล์ที่ผ่าน _pdfiQueueBulkAction เท่านั้น
// (จับคู่ Dealer ได้ชัดเจน + PO เป๊ะใบเดียวหรือไม่มี PO ซ้ำเลย ไม่กำกวม) ประมวลผลทีละไฟล์ตามลำดับ (ไม่ใช่
// พร้อมกันจริง) และ "เช็คใหม่สดๆ" ก่อนตัดสินใจทุกไฟล์ (ไม่ใช้ q.candidates เดิมที่อาจเก่าไปแล้วจากไฟล์ก่อน
// หน้าในชุดเดียวกัน) — กัน 2 ไฟล์ที่เป็น PO ใหม่เดียวกันถูกสร้างเป็น SO ซ้ำซ้อน 2 ใบ: ไฟล์แรกสร้าง SO ใหม่
// ไปแล้ว พอถึงไฟล์ที่สองเช็คใหม่จะเจอว่ามี SO นี้แล้ว (เป๊ะ 1 ใบ) เลยเพิ่มรอบส่งมอบให้ใบนั้นแทนที่จะสร้างซ้ำ
// แต่ละไฟล์ประมวลผลแยกใน try/catch ของตัวเอง — เดิมถ้าไฟล์ใดไฟล์หนึ่งเกิด exception (เช่น error ลึกๆ จาก
// stockDeliverSOItemXxx/_soAutoCreateQuotation ที่ไม่คาดคิด) จะหลุดออกจาก forEach ทั้งก้อนทันที ไฟล์ที่เหลือ
// ในชุดเดียวกัน (ที่ยังไม่ถึงคิว) จะค้างเป็น "pending" เงียบๆ ไม่มีสถานะ/เหตุผลบอกเลยว่าทำไมไม่ถูกสร้าง — ผู้ใช้
// เจอว่า import 30 ไฟล์ได้ไม่ครบ ต้อง import ใหม่ทั้งหมดถึงจะรู้ (ไฟล์ที่สำเร็จไปแล้วจะขึ้นเตือน "ซ้ำ" ไฟล์ที่ยัง
// ไม่สำเร็จจะไม่ซ้ำ) — ตอนนี้ไฟล์ที่พลาดจะถูก mark เป็น 'error' พร้อมเหตุผลให้เห็นในหน้าคิวทันที ไม่กระทบไฟล์อื่น
// ประมวลผลไฟล์เดียว (idx ใน _pdfiQueue) — คืนค่า 'round'|'created'|'ambiguous'|'error' และปรับ counts ที่ส่งเข้ามาให้
function _pdfiQueueBulkCommitOne(idx, postStatus, counts) {
  var q = _pdfiQueue[idx];
  var parsed = q.parsed;
  try {
    var liveCandidates = _pdfiFindCandidateSOs(q.dealerMatch, parsed.poNo);
    var exactLive = liveCandidates.filter(function(c) { return c.reason === 'exact'; });

    if (exactLive.length === 1) {
      var soId = exactLive[0].so.id;
      var s = ST.getOne('salesOrders', soId);
      if (!s) { q.status = 'error'; q.error = 'ไม่พบ SO ที่จับคู่ไว้ (อาจถูกลบไปแล้วระหว่างนำเข้า)'; q.selected = false; counts.fail++; return; }
      var roundItems = _pdfiBuildRoundItemsFromParsed(soId, parsed);
      if (!roundItems || !roundItems.length) { q.status = 'error'; q.error = 'ไม่มีรายการที่จำนวน > 0 ให้บันทึกส่งมอบ'; q.selected = false; counts.fail++; return; }
      var dueSuggest = parsed.dueDateIso || (typeof _soSuggestPaymentDueDate === 'function' ? _soSuggestPaymentDueDate(s.dealerId, parsed.invoiceDateIso || '') : '');
      var recorded = soRecordShipmentRound(soId, roundItems, parsed.doNoRaw || '', parsed.invoiceNo || '', parsed.invoiceDateIso || '', 'นำเข้าจาก PDF ใบกำกับภาษี ' + (parsed.invoiceNo || ''), dueSuggest || '');
      if (!recorded) { q.status = 'error'; q.error = 'ไม่มีรายการที่พร้อมส่งให้บันทึก'; q.selected = false; counts.fail++; return; }
      _pdfiApplyPostImportStatus(soId, postStatus);
      q.status = 'committed';
      q.error = null;
      q.selected = false;
      counts.round++;
    } else if (liveCandidates.length === 0) {
      // เผื่อไว้ (ไม่ควรเกิดจริง เพราะ _pdfiQueueBulkAction กรองออกไปแล้วตอนเลือกไฟล์) — ถ้าชื่อเซลในบิลยัง
      // ไม่รู้จัก ห้ามเดาสร้าง SO ใหม่ไปเงียบๆ ปล่อยเป็นกำกวมให้คนตรวจเองแทน
      if (q.saleOwnerInfo && q.saleOwnerInfo.needsMap) { q.selected = false; counts.ambiguous++; return; }
      var saved = _pdfiCreateNewSOFromParsed(q.dealerMatch, parsed, postStatus);
      if (!saved) { q.status = 'error'; q.error = 'สร้าง SO ไม่สำเร็จ (ไม่มีรายการสินค้าที่จับคู่ได้)'; q.selected = false; counts.fail++; return; }
      q.status = 'created';
      q.error = null;
      q.selected = false;
      counts.created++;
    } else {
      // กลายเป็นกำกวมระหว่างทาง (เช่นเจอ PO ใกล้เคียงหลายใบหลังไฟล์ก่อนหน้าสร้าง SO ใหม่ไป) — ปล่อยเป็น
      // pending ไว้เหมือนเดิม ให้ผู้ใช้ตรวจเองผ่านปุ่ม "ตรวจสอบ" แทนที่จะเดาให้ (ไม่ใช่ error เพราะไม่ใช่
      // ความล้มเหลว แค่ต้องให้คนตัดสินใจเอง)
      q.selected = false;
      counts.ambiguous++;
    }
  } catch (err) {
    q.status = 'error';
    q.error = 'เกิดข้อผิดพลาดระหว่างบันทึก: ' + (err && err.message ? err.message : String(err));
    q.selected = false;
    counts.fail++;
  }
}

// รันทีละไฟล์แบบ async (setTimeout คั่นแต่ละไฟล์) แทนที่จะวน forEach รวดเดียว เพื่อให้เบราว์เซอร์มีจังหวะวาดหน้าจอ
// ใหม่ระหว่างทาง — แสดงแถบความคืบหน้าสดๆ ว่าทำไปกี่ไฟล์จากทั้งหมดแล้วระหว่างกำลังนำเข้า ไม่ใช่เห็นผลตอนจบทีเดียว
function _pdfiQueueBulkCommit() {
  var targets = [];
  _pdfiQueue.forEach(function(q, idx) { if (_pdfiQueueBulkAction(q) && q.selected) targets.push(idx); });
  if (!targets.length) return;
  var postStatus = (document.getElementById('pdfiPostStatus') || {}).value || '';
  var total = targets.length;
  var counts = { created: 0, round: 0, fail: 0, ambiguous: 0 };
  var i = 0;

  function renderRunningProgress(doneCount, currentName) {
    var html = _pdfiProgressBarHtml(doneCount, total, {
      errors: counts.fail > 0,
      label: doneCount < total ? '⏳ กำลังนำเข้า — ' + sanitize(currentName || '') : '✅ ดำเนินการครบแล้ว',
      sub: 'สำเร็จ ' + (counts.created + counts.round) + ' · ล้มเหลว ' + counts.fail + ' · กำกวม ' + counts.ambiguous
    });
    openM('📄 กำลังนำเข้า PDF...', html);
  }

  function step() {
    if (i >= targets.length) {
      var parts = [];
      if (counts.created) parts.push('สร้าง SO ใหม่ ' + counts.created + ' ไฟล์');
      if (counts.round) parts.push('บันทึกส่งมอบ ' + counts.round + ' ไฟล์');
      if (counts.ambiguous) parts.push('กลายเป็นกำกวม ต้องตรวจเอง ' + counts.ambiguous + ' ไฟล์');
      if (counts.fail) parts.push('⚠️ ล้มเหลว ' + counts.fail + ' ไฟล์ (ดูเหตุผลในรายการคิวแต่ละไฟล์)');
      toast((counts.fail ? '⚠️ ' : '✅ ') + (parts.join(' · ') || 'ไม่มีไฟล์ที่ประมวลผล'));
      closeMForce();
      _pdfiShowQueueList();
      return;
    }
    var idx = targets[i];
    renderRunningProgress(i, _pdfiQueue[idx].name);
    setTimeout(function() {
      _pdfiQueueBulkCommitOne(idx, postStatus, counts);
      i++;
      step();
    }, 0);
  }
  step();
}

// ป้ายลอยมุมจอ — อยู่นอก modal หลัก เลยยังอยู่ต่อแม้เปิดฟอร์มสร้าง SO/ปิด modal ไปแล้ว ให้กลับมาที่คิวได้ตลอด
function _pdfiRenderQueueBadge() {
  _pdfiRemoveQueueBadge();
  var c = _pdfiQueueCounts();
  var resolved = c.done + c.errors + c.skipped;
  if (!c.total || resolved >= c.total) return;
  var el = document.createElement('div');
  el.id = 'pdfiQueueBadge';
  el.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:9999;background:var(--card,#1e293b);border:1px solid var(--border,#334155);border-radius:10px;padding:8px 10px;box-shadow:0 2px 10px rgba(0,0,0,.25);font-size:12.5px;display:flex;gap:8px;align-items:center;color:var(--text,#e2e8f0)';
  el.innerHTML = '<span>📄 คิว PDF ' + resolved + '/' + c.total + ' เสร็จ</span>' +
    '<button class="btn bs" style="padding:2px 8px" onclick="_pdfiShowQueueList()">ดูคิว</button>' +
    '<button class="btn bo" style="padding:2px 8px" onclick="_pdfiDismissQueue()" title="ล้างคิว">✕</button>';
  document.body.appendChild(el);
}

function _pdfiRemoveQueueBadge() {
  var el = document.getElementById('pdfiQueueBadge');
  if (el && el.parentNode) el.parentNode.removeChild(el);
}

function _pdfiDismissQueue() {
  _pdfiQueue = [];
  _pdfiQueueActiveIdx = null;
  _pdfiRemoveQueueBadge();
}

// ---------------------------------------------------------------- เคส 1: ยังไม่มี SO (จากหน้า List)

function _pdfiHandleNewFlow(parsed) {
  var dm = _pdfiFindDealerMatchDetailed(parsed);
  var candidates = _pdfiFindCandidateSOs(dm.dealer, parsed.poNo);
  _pdfiShowMatchConfirm(parsed, dm.dealer, candidates, dm.certain);
}

var _pdfiPendingParsed = null;
var _pdfiPendingDealerMatch = null;
var _pdfiPendingDealerCertain = true;
var _pdfiConfirmManualPick = null;

// หน้าตรวจสอบก่อนนำเข้าเสมอ (ไม่ข้ามแม้จับคู่ Dealer/PO ได้ชัดเจน) — โชว์ SO ที่น่าจะตรง (เป๊ะ/ใกล้เคียง)
// ให้เลือก พร้อมช่องค้นหา SO อื่นเองอิสระด้วยเลข SO/PO/ชื่อ Dealer/Project ID เผื่อระบบเดาผิดหรือเดาไม่ได้เลย
function _pdfiShowMatchConfirm(parsed, dealerMatch, candidates, dealerCertain) {
  _pdfiPendingParsed = parsed;
  _pdfiPendingDealerMatch = dealerMatch;
  _pdfiPendingDealerCertain = dealerCertain !== false;
  _pdfiConfirmManualPick = null;

  var dup = _pdfiFindDuplicateImport(parsed);
  var html = _pdfiDuplicateWarningHtml(dup, parsed);
  html += '<div class="hint" style="margin-bottom:10px">ตรวจสอบการจับคู่ก่อนดำเนินการต่อ — แก้ Dealer ได้ตอนเปิดฟอร์มสร้าง SO หรือเลือก SO เองได้เลยถ้าจับคู่อัตโนมัติผิด/เดาไม่ได้</div>';
  html += '<div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:10px">';
  html += '<div style="font-size:12px;color:var(--text2);margin-bottom:4px">Dealer ที่จับคู่ได้ (จาก Tax ID / ชื่อบริษัทในไฟล์)</div>';
  html += '<div style="font-weight:600">' + (dealerMatch ? sanitize(dealerMatch.name) : '❓ ไม่พบ Dealer ที่ตรงกับ "' + sanitize(parsed.dealerName) + '" — จะถามให้สร้างใหม่ตอนบันทึก') + '</div>';
  html += '<div style="font-size:11px;color:var(--text2);margin-top:4px">PO จากไฟล์: ' + sanitize(parsed.poNo || '-') + '</div>';
  // จับคู่ Dealer ได้แบบ "ใกล้เคียง" เท่านั้น (ไม่ใช่รหัสเฉพาะตัวหรือชื่อตรงเป๊ะ) — ชื่อใกล้เคียงกันเดาผิด
  // Dealer ได้ง่าย ห้ามปล่อยให้ผ่านไปเงียบๆ บังคับให้ผู้ใช้ยืนยัน/เลือก Dealer ที่ถูกต้องเองก่อนเสมอ
  if (dealerMatch && dealerCertain === false) {
    var dealersAll = ST.getAll('dealers');
    html += '<div style="margin-top:8px;border:1px solid #b45309;background:rgba(180,83,9,.12);border-radius:6px;padding:8px 10px;font-size:12px;color:#b45309">' +
      '⚠️ จับคู่ Dealer แบบไม่ชัดเจน (ชื่อใกล้เคียง "' + sanitize(parsed.dealerName || '') + '" ไม่ตรงเป๊ะ) — กรุณายืนยัน Dealer ที่ถูกต้องก่อนดำเนินการต่อ</div>';
    html += '<select class="inp" id="pdfiDealerPick" style="margin-top:6px"><option value="">-- เลือก Dealer ที่ถูกต้อง --</option>' +
      dealersAll.map(function(d) { return '<option value="' + sanitize(d.id) + '">' + sanitize(d.name) + '</option>'; }).join('') + '</select>';
  }
  html += '</div>';

  // PO เดียวอาจมีหลาย SO จริงๆ (เช่นแยกรอบ/แยกย่อยเป็นหลาย SO) — ถ้าเจอ PO ตรงเป๊ะมากกว่า 1 SO ถือว่ากำกวม
  // ห้าม default-check ให้ SO ใดใบใดใบหนึ่งเงียบๆ (เสี่ยงผู้ใช้กดข้ามไปโดยไม่ทันสังเกตว่ามีให้เลือกหลายใบ)
  // ต้องให้ผู้ใช้เลือกเองชัดเจนเท่านั้น — บังคับอีกชั้นที่ _pdfiConfirmMatchChoice ด้วย
  var exactCandidates = candidates.filter(function(c) { return c.reason === 'exact'; });
  var isAmbiguousExact = exactCandidates.length > 1;
  var isUnambiguousExact = exactCandidates.length === 1;
  if (isAmbiguousExact) {
    html += '<div style="border:1px solid #b45309;background:rgba(180,83,9,.12);border-radius:8px;padding:8px 10px;margin-bottom:10px;font-size:12px;color:#b45309">' +
      '⚠️ PO นี้ตรงกับ SO เดิมถึง ' + exactCandidates.length + ' ใบ (' + exactCandidates.map(function(c) { return sanitize(c.so.soNumber); }).join(', ') + ') — เลือกให้ถูกต้องก่อนดำเนินการต่อ</div>';
  }

  html += '<div style="margin-bottom:6px;font-size:13px;font-weight:600">จะบันทึกอย่างไร?</div>';
  html += '<div id="pdfiMatchChoices">';
  html += '<label style="display:flex;gap:8px;align-items:flex-start;margin-bottom:6px;cursor:pointer"><input type="radio" name="pdfiMatchPick" value="new"' + (!isUnambiguousExact && !isAmbiguousExact ? ' checked' : '') + ' style="margin-top:3px">' +
    '<span><b>สร้าง SO ใหม่</b><div class="hint" style="font-size:11px">ยังไม่มี PO นี้ในระบบ หรือจงใจแยกเป็นรอบ/SO ใหม่</div></span></label>';
  candidates.forEach(function(c) {
    var warn = c.reason === 'fuzzy' ? ' <span style="color:#b45309">⚠️ PO ใกล้เคียง ไม่ตรงเป๊ะ (' + sanitize(c.so.customerPO || '') + ') ตรวจสอบก่อนเลือก</span>' : '';
    html += '<label style="display:flex;gap:8px;align-items:flex-start;margin-bottom:2px;cursor:pointer"><input type="radio" name="pdfiMatchPick" value="' + sanitize(c.so.id) + '"' + (isUnambiguousExact && c.reason === 'exact' ? ' checked' : '') + ' style="margin-top:3px">' +
      '<span><b>เพิ่มรอบส่งมอบให้ SO ' + sanitize(c.so.soNumber) + '</b>' + warn + '<div class="hint" style="font-size:11px">DO ' + sanitize(c.so.doNumber || '-') + ' / Invoice ' + sanitize(c.so.invoiceNumber || '-') + ' (' + (c.so.items || []).length + ' รายการ)</div></span></label>';
    html += '<details style="margin:0 0 10px 26px"><summary style="cursor:pointer;font-size:11px;color:var(--text2)">📦 ดูสถานะส่งมอบ/ประวัตินำเข้าของ SO นี้</summary>' +
      '<div style="margin-top:6px">' + _pdfiSoHistoryHtml(c.so, parsed, dup) + '</div></details>';
  });
  html += '</div>';

  html += '<div style="margin-top:10px"><label class="lbl">หรือค้นหา SO อื่นเอง (เลข SO / PO / ชื่อ Dealer / Project ID)</label>' +
    '<input class="inp" id="pdfiManualSearch" placeholder="พิมพ์เพื่อค้นหา..." oninput="_pdfiManualSearchSO(this.value)">' +
    '<div id="pdfiManualResults" style="margin-top:6px"></div></div>';

  html += '<div style="display:flex;gap:8px;margin-top:14px">';
  if (_pdfiQueueActiveIdx !== null) html += '<button class="btn bo" onclick="_pdfiBackToQueueFromReview()">← กลับไปหน้าคิว</button>';
  html += '<button class="btn bp" style="flex:1" onclick="_pdfiConfirmMatchChoice()">ดำเนินการต่อ</button>';
  if (_pdfiQueueActiveIdx !== null) html += '<button class="btn bo" onclick="_pdfiSkipActiveQueueItem()">ข้ามไฟล์นี้</button>';
  html += '</div>';
  openM('🔎 ตรวจสอบก่อนนำเข้า', html);
}

// ข้ามไฟล์ที่กำลังตรวจสอบอยู่ (เรียกจากหน้าตรวจสอบ/หน้าบันทึกรอบส่งมอบ เมื่อเปิดมาจากคิวหลายไฟล์เท่านั้น) —
// เคลียร์ state ที่ค้างไว้แล้วกลับไปหน้าคิวให้เลย ไม่ต้องกดปิด modal เองแล้วไปกดปุ่ม "ดูคิว" ต่อ
function _pdfiSkipActiveQueueItem() {
  if (_pdfiQueueActiveIdx === null) return;
  var idx = _pdfiQueueActiveIdx;
  _pdfiPendingParsed = null; _pdfiPendingDealerMatch = null; _pdfiPendingDealerCertain = true; _pdfiConfirmManualPick = null;
  _pdfiRoundSoId = null; _pdfiRoundParsed = null;
  _pdfiQueueActiveIdx = null;
  closeMForce();
  _pdfiQueueSkip(idx);
}

// กลับไปหน้าคิว (เรียกจากหน้าตรวจสอบ/หน้าบันทึกรอบส่งมอบ เมื่อเปิดมาจากคิวหลายไฟล์เท่านั้น) — ต่างจาก
// _pdfiSkipActiveQueueItem ตรงที่ "ไม่ข้าม" ไฟล์นี้ แค่คืนสถานะเป็น pending เหมือนยังไม่ได้กดตรวจสอบเลย
// (ไม่เสียความคืบหน้าของไฟล์อื่นในคิว) ให้กลับมากดตรวจสอบใหม่ทีหลังได้ตามปกติ
function _pdfiBackToQueueFromReview() {
  if (_pdfiQueueActiveIdx === null) return;
  var idx = _pdfiQueueActiveIdx;
  _pdfiPendingParsed = null; _pdfiPendingDealerMatch = null; _pdfiPendingDealerCertain = true; _pdfiConfirmManualPick = null;
  _pdfiRoundSoId = null; _pdfiRoundParsed = null;
  _pdfiQueueActiveIdx = null;
  if (_pdfiQueue[idx] && _pdfiQueue[idx].status === 'reviewing') _pdfiQueue[idx].status = 'pending';
  closeMForce();
  _pdfiShowQueueList();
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
  var checkedEl = document.querySelector('input[name="pdfiMatchPick"]:checked');
  // ไม่มีตัวไหนถูกติ๊กไว้เลย (เช่นเจอ PO ตรงเป๊ะกับ SO เดิมหลายใบพร้อมกัน — ดู _pdfiShowMatchConfirm) ห้าม
  // เดาเลือก "สร้าง SO ใหม่" ให้เงียบๆ ต้องบังคับให้ผู้ใช้กดเลือกเองก่อนเท่านั้น
  if (!_pdfiConfirmManualPick && !checkedEl) { alert('กรุณาเลือกก่อนว่าจะดำเนินการอย่างไร (พบ SO ที่ตรงกับ PO นี้มากกว่า 1 ใบ ต้องเลือกเอง)'); return; }
  // Dealer จับคู่ได้แบบไม่ชัดเจน (ใกล้เคียง) — บังคับให้เลือก Dealer ที่ถูกต้องจาก dropdown ก่อนเสมอ ห้ามปล่อย
  // ให้ใช้ Dealer ที่เดาไว้ไปเงียบๆ
  var dealerPickEl = document.getElementById('pdfiDealerPick');
  if (dealerPickEl && !dealerPickEl.value) { alert('กรุณายืนยัน Dealer ที่ถูกต้องก่อน (ระบบจับคู่ชื่อ Dealer แบบไม่ชัดเจน)'); return; }
  var picked = _pdfiConfirmManualPick || checkedEl.value;
  var parsed = _pdfiPendingParsed, dealerMatch = _pdfiPendingDealerMatch;
  if (dealerPickEl && dealerPickEl.value) {
    var chosenDealer = ST.getOne('dealers', dealerPickEl.value);
    if (chosenDealer) dealerMatch = chosenDealer;
  }
  _pdfiPendingParsed = null; _pdfiPendingDealerMatch = null; _pdfiPendingDealerCertain = true; _pdfiConfirmManualPick = null;
  closeMForce();
  if (picked === 'new') {
    _pdfiOpenCreateSOWithPreset(parsed, dealerMatch);
    // ไฟล์นี้มาจากคิวหลายไฟล์ — เปิดฟอร์มสร้าง SO ให้แล้ว ที่เหลือผู้ใช้กรอก/กดบันทึกเองในฟอร์มนั้น
    // (ฟอร์มสร้าง SO เป็นฟอร์มกลางที่ใช้ร่วมกับตอนพิมพ์มือ ไม่มี callback แจ้งตอนบันทึกจริงให้คิวนี้)
    if (_pdfiQueueActiveIdx !== null && _pdfiQueue[_pdfiQueueActiveIdx]) {
      _pdfiQueue[_pdfiQueueActiveIdx].status = 'opened';
      _pdfiQueueActiveIdx = null;
      _pdfiRenderQueueBadge();
    }
  } else {
    _pdfiShowSoRoundReview(picked, parsed);
  }
}

// เปิดฟอร์มสร้าง SO ตัวจริง (showCreateSOModal เดิม) พร้อมกรอก Dealer/PO/รายการสินค้าให้ — รายการสินค้าดึง
// จากแคตตาล็อกเหมือนพิมพ์เลือกเองทุกประการ (ดู _pdfiResolveItem) ทุกช่องแก้ไขได้ตามปกติก่อนกด "สร้าง SO"
function _pdfiOpenCreateSOWithPreset(parsed, dealerMatch) {
  // ถามจับคู่ชื่อเซล (Credit Rep.) ก่อนเปิดฟอร์มเสมอถ้ายังไม่รู้จัก — เปิดฟอร์มสร้าง SO ต่อหลังได้คำตอบ/
  // ตัดสินใจ fallback แล้วเท่านั้น (saveCreateSO อ่านค่าจาก window._pdfiPendingSaleOwner)
  _pdfiResolveSaleOwnerAndProceed(parsed, dealerMatch, function(saleOwner) {
    window._pdfiPendingSaleOwner = saleOwner || '';
    var presetItems = parsed.items.map(_pdfiResolveItem);
    showCreateSOModal({
      dealerId: dealerMatch ? dealerMatch.id : '',
      dealerName: parsed.dealerName,
      customerPO: parsed.poNo,
      customerPODate: parsed.invoiceDateIso,
      // เดิมไม่ได้ส่งมาเลยทั้งที่ parse เงื่อนไขชำระเงิน (Payment Term) จากไฟล์ไว้แล้ว — ฟอร์มจะ fallback ไป
      // ใช้ของ Dealer เองถ้าตรงนี้ว่าง (ดู showCreateSOModal) จึงส่งแค่ตามที่ parse ได้พอ ไม่ต้อง fallback ซ้ำ
      paymentTerm: parsed.paymentTerm || '',
      presetItems: presetItems
    });
    _pdfiFillBackdatedFields(parsed, presetItems);
    toast('📄 ดึงข้อมูลจาก PDF แล้ว — ตรวจสอบก่อนกด "สร้าง SO"');
  });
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
  var dup = _pdfiFindDuplicateImport(parsed);
  var html = _pdfiDuplicateWarningHtml(dup, parsed);
  html += '<div class="hint" style="margin-bottom:10px">ตรวจสอบก่อนบันทึกส่งมอบรอบนี้ให้ SO ' + sanitize(s.soNumber) + '</div>';
  html += '<details style="margin-bottom:10px" open><summary style="cursor:pointer;font-size:12px;color:var(--text2)">📦 สถานะส่งมอบ/ประวัตินำเข้าที่ผ่านมาของ SO นี้</summary>' +
    '<div style="margin-top:6px">' + _pdfiSoHistoryHtml(s, parsed, dup) + '</div></details>';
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
  html += '<div style="margin-top:8px"><label class="lbl">หลังบันทึกแล้ว ให้ตั้งสถานะ SO เป็น</label><select class="inp" id="pdfiR_postStatus">' +
    '<option value="">ตามระบบปกติ (เป็น "ส่งแล้ว" อัตโนมัติถ้าส่งครบทุกรายการ)</option>' +
    '<option value="closed">ปิด SO ทันที (ไม่ต้องไปกดอัปเดตสถานะ/ปิด PO ทีหลัง)</option>' +
    '</select></div>';
  html += '<div style="display:flex;gap:8px;margin-top:14px">';
  if (_pdfiQueueActiveIdx !== null) html += '<button class="btn bo" onclick="_pdfiBackToQueueFromReview()">← กลับไปหน้าคิว</button>';
  html += '<button class="btn bp" style="flex:1" onclick="_pdfiCommitSoRound()">✓ บันทึกส่งมอบรอบนี้</button>';
  if (_pdfiQueueActiveIdx !== null) html += '<button class="btn bo" onclick="_pdfiSkipActiveQueueItem()">ข้ามไฟล์นี้</button>';
  html += '</div>';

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
  var postStatus = (document.getElementById('pdfiR_postStatus') || {}).value || '';

  _pdfiRoundSoId = null;
  _pdfiRoundParsed = null;
  var recorded = soRecordShipmentRound(soId, roundItems, doNo, invNo, invDate, note, dueDate);
  if (recorded) _pdfiApplyPostImportStatus(soId, postStatus);

  // ถ้าไฟล์นี้มาจากคิวหลายไฟล์: soRecordShipmentRound ปิด modal เองเมื่อบันทึกสำเร็จ (ไม่ปิดถ้า validate
  // ไม่ผ่าน เช่น "ไม่มีรายการที่พร้อมส่ง") — เช็ค modal หลังจากนั้นก่อน mark ว่าบันทึกแล้วแล้วเปิดคิวต่อ
  if (_pdfiQueueActiveIdx !== null) {
    var queueIdx = _pdfiQueueActiveIdx;
    setTimeout(function() {
      var modalEl = document.getElementById('modal');
      if (modalEl && !modalEl.classList.contains('show') && _pdfiQueue[queueIdx]) {
        _pdfiQueue[queueIdx].status = 'committed';
        _pdfiQueueActiveIdx = null;
        if (_pdfiQueue.length) _pdfiShowQueueList();
      }
    }, 50);
  }
}
