// ================================================================
// นำเข้าใบเสนอราคา (Quotation) PDF — แยกจาก views-pdfimport.js (ใบกำกับภาษี/invoice) โดยเจตนา: ใบเสนอราคา
// ใช้ตอนกำลังจะ "สร้าง PO/SO ใหม่" (ยังไม่ส่งของ ไม่มี DO/Invoice ยัง) จึงไม่มีขั้นตอน "บันทึกส่งมอบรอบนี้"
// แบบใบกำกับภาษี — ผลลัพธ์สุดท้ายคือสร้างใบเสนอราคา (Quotation record) ในระบบ แล้วเปิดฟอร์มสร้าง SO ที่ดึง
// รายการ/ราคา/เงื่อนไขมาจากใบเสนอราคานั้นให้ (เส้นทางเดียวกับปุ่ม "สร้าง SO" ในหน้าใบเสนอราคา —
// createSOFromQuotation ใน views-so.js) ใช้ pdf.js ตัวเดียวกับใบกำกับภาษี (ensurePdfJs + _pdfiExtractLines)
// และรีไซเคิล helper ของใบกำกับภาษีหลายตัว (จับคู่ Dealer จาก SIS Code, จับคู่ชื่อเซล+จำ alias, จับคู่สินค้า
// จากรหัส) เพราะเป็นปัญหาเดียวกันทุกประการ ไม่สร้างซ้ำ
// ================================================================

function showQuotePdfImportModal() {
  var html = '<div class="hint" style="margin-bottom:10px">เลือกไฟล์ PDF ใบเสนอราคา (Quotation) 1 ไฟล์ — ต้องเป็น PDF ที่มีข้อความจริง ไม่ใช่รูปสแกน ระบบจะดึง Dealer/เซล/รายการสินค้า/เงื่อนไขชำระเงินมาให้ตรวจสอบก่อนสร้างใบเสนอราคา+เปิดฟอร์มสร้าง SO</div>';
  html += '<input type="file" accept="application/pdf" id="pdfqFileInput" class="inp" onchange="_pdfqOnFileChosen(this)">';
  html += '<div id="pdfqStatus" style="margin-top:12px;font-size:12.5px;color:var(--text2)"></div>';
  openM('📄 นำเข้าใบเสนอราคา (Quotation PDF)', html);
}

function _pdfqOnFileChosen(input) {
  var file = input.files && input.files[0];
  if (!file) return;
  var statusEl = document.getElementById('pdfqStatus');
  if (statusEl) statusEl.textContent = '⏳ กำลังโหลดตัวอ่าน PDF...';
  ensurePdfJs().then(function() {
    if (statusEl) statusEl.textContent = '⏳ กำลังอ่านไฟล์...';
    return file.arrayBuffer();
  }).then(function(buf) {
    return _pdfiExtractLines(buf);
  }).then(function(lines) {
    var parsed = _pdfqParseQuotation(lines);
    if (!parsed.items.length) {
      if (statusEl) statusEl.innerHTML = '⚠️ ดึงรายการสินค้าจากไฟล์นี้ไม่สำเร็จ — อาจเป็นรูปสแกน หรือรูปแบบไม่ตรงกับที่รองรับตอนนี้ (ใบเสนอราคา SiS Distribution) กรุณากรอกข้อมูลเองแทน';
      return;
    }
    closeMForce();
    _pdfqStartConfirm(parsed);
  }).catch(function(err) {
    if (statusEl) statusEl.textContent = '❌ ' + (err && err.message ? err.message : 'เกิดข้อผิดพลาดระหว่างอ่านไฟล์ PDF');
  });
}

// ---------------------------------------------------------------- parse รูปแบบใบเสนอราคา SiS Distribution

function _pdfqParseQuotation(lines) {
  function findLine(re, excludeRe) {
    for (var i = 0; i < lines.length; i++) {
      if (excludeRe && excludeRe.test(lines[i])) continue;
      var m = lines[i].match(re);
      if (m) return m;
    }
    return null;
  }
  function toIsoDate(dmy) {
    var p = (dmy || '').split('/');
    return p.length === 3 ? (p[2] + '-' + p[1] + '-' + p[0]) : '';
  }

  var mRunningNo = findLine(/Running No\.\s+(\S+)/);
  var mValidity  = findLine(/Validity Date\s+(\d{2}\/\d{2}\/\d{4})/);
  var mDate      = findLine(/\bDate\s+(\d{2}\/\d{2}\/\d{4})/, /Validity Date/);
  var mCustCode  = findLine(/Customer Code\s+(\S+)/);
  var mQuotedBy  = findLine(/Quoted By\s+(.+)$/);
  var mAttention = findLine(/Attention\s*:\s*(.+)$/);
  var mProjectName = findLine(/Project Name\s*:\s*(.+)$/);
  var mPayTerm   = findLine(/Term of Payment\s*:\s*(.+)$/);
  var mDelivery  = findLine(/Delivery Within\s*:\s*(.+)$/);
  // ชื่อ Dealer ในไฟล์ — เอาไว้เป็น fallback แบบ "ใกล้เคียง" เท่านั้น (ฟอนต์ไทยในไฟล์นี้มักสลับตัวอักษรตอนดึง
  // ข้อความ เชื่อถือไม่ได้ร้อยเปอร์เซ็นต์) จับคู่ Dealer จริงใช้ Customer Code (= SIS Code) เป็นหลักเสมอ
  var mDealer    = findLine(/^(.+?)\s+Date\s+\d{2}\/\d{2}\/\d{4}\s*$/, /Validity Date/);

  var itemRe = /^(\d+)\s+(\S+)\s+(.+?)\s+(\d+)\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s*$/;
  var items = [];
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
    }
  });
  if (typeof _pdfiMergeDuplicateSkuRows === 'function') items = _pdfiMergeDuplicateSkuRows(items);

  var mTotal = findLine(/^Total\s+([\d,]+\.\d{2})\s*$/);
  var mVat   = findLine(/^Vat\s+(\d+)%\s+([\d,]+\.\d{2})\s*$/);
  var mGrand = findLine(/^Grand Total\s+([\d,]+\.\d{2})\s*$/);

  return {
    quotationNo: mRunningNo ? mRunningNo[1] : '',
    quoteDate: mDate ? mDate[1] : '',
    quoteDateIso: mDate ? toIsoDate(mDate[1]) : '',
    validityDate: mValidity ? mValidity[1] : '',
    validityDateIso: mValidity ? toIsoDate(mValidity[1]) : '',
    customerCode: mCustCode ? mCustCode[1] : '',
    taxId: '', // ใบเสนอราคาไม่พิมพ์ Tax ID — จับคู่ Dealer ด้วย Customer Code (SIS Code) เป็นหลักเท่านั้น
    dealerName: mDealer ? mDealer[1].trim() : '',
    attention: mAttention ? mAttention[1].trim() : '',
    projectName: mProjectName ? mProjectName[1].trim() : '',
    paymentTerm: mPayTerm ? mPayTerm[1].trim() : '',
    deliveryWithin: mDelivery ? mDelivery[1].trim() : '',
    saleRepRaw: mQuotedBy ? mQuotedBy[1].trim() : '',
    totalStated: mTotal ? parseFloat(mTotal[1].replace(/,/g, '')) : null,
    vatStated: mVat ? parseFloat(mVat[2].replace(/,/g, '')) : null,
    grandTotalStated: mGrand ? parseFloat(mGrand[1].replace(/,/g, '')) : null,
    items: items
  };
}

// ---------------------------------------------------------------- state ของหน้าตรวจสอบ (แก้ไขแล้ว re-render ทั้งหมด)

var _pdfqState = null;

function _pdfqStartConfirm(parsed) {
  var dm = (typeof _pdfiFindDealerMatchDetailed === 'function') ? _pdfiFindDealerMatchDetailed(parsed) : { dealer: null, certain: false };
  // ถามจับคู่ชื่อเซล (Quoted By) ก่อนเปิดหน้าตรวจสอบเสมอถ้ายังไม่รู้จัก — รีไซเคิล dialog เดียวกับใบกำกับภาษี
  // (อ่าน parsed.saleRepRaw / คืนค่าผ่าน onResolved เหมือนกันทุกประการ)
  _pdfiResolveSaleOwnerAndProceed(parsed, dm.dealer, function(saleOwner) {
    _pdfqBuildState(parsed, dm, saleOwner);
    _pdfqRenderConfirm();
  });
}

function _pdfqBuildState(parsed, dm, saleOwner) {
  var dealer = dm.dealer;
  var level = (dealer && dealer.level) || 'B';
  var items = parsed.items.map(function(raw) {
    var resolved = (typeof _pdfiResolveItem === 'function') ? _pdfiResolveItem(raw) : { model: raw.desc, sku: '', qty: raw.qty, unitPrice: raw.unitPrice };
    var prod = resolved.sku ? getProductBySku(resolved.sku) : null;
    var systemPrice = null;
    if (prod) systemPrice = (prod.typePrices && prod.typePrices[level] != null && prod.typePrices[level] > 0) ? prod.typePrices[level] : (prod.price || prod.rrpExVat || 0);
    return {
      code: raw.code, desc: raw.desc,
      sku: resolved.sku || '', name: resolved.sku ? resolved.model : raw.desc,
      qty: raw.qty, unitPrice: raw.unitPrice,
      matched: !!resolved.sku,
      systemPrice: systemPrice,
      priceMismatch: !!(systemPrice && Math.abs(systemPrice - raw.unitPrice) > 0.01),
      showQuickCreate: false
    };
  });
  _pdfqState = {
    parsed: parsed,
    dealerId: dealer ? dealer.id : '',
    dealerCertain: dm.certain,
    saleOwner: saleOwner || '',
    items: items,
    isCash: /cash/i.test(parsed.paymentTerm || ''),
    cashDiscountApplies: /cash/i.test(parsed.paymentTerm || ''), // ค่าเริ่มต้น: เดาว่าใช่ก่อน ให้ผู้ใช้ยืนยัน/แก้ไขได้เสมอ
    cashDiscountPercent: 0.5
  };
}

function _pdfqItemsTotals(st) {
  var sum = 0;
  st.items.forEach(function(it) { sum += (Number(it.qty) || 0) * (Number(it.unitPrice) || 0); });
  var vat = Math.round(sum * 0.07 * 100) / 100;
  return { sum: sum, vat: vat, grand: Math.round((sum + vat) * 100) / 100 };
}

function _pdfqRenderConfirm() {
  var st = _pdfqState;
  if (!st) return;
  var parsed = st.parsed;
  var html = '<div class="hint" style="margin-bottom:10px">ตรวจสอบ/แก้ไขก่อนสร้างใบเสนอราคา + เปิดฟอร์มสร้าง SO — ยังไม่บันทึกอะไรจนกว่าจะกด "ยืนยัน" ด้านล่างสุด</div>';

  // ---- Dealer ----
  html += '<div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:10px">';
  html += '<div style="font-size:12px;color:var(--text2);margin-bottom:4px">🏢 Dealer (จาก Customer Code ' + sanitize(parsed.customerCode || '-') + ')</div>';
  var dealerNow = st.dealerId ? ST.getOne('dealers', st.dealerId) : null;
  if (dealerNow && st.dealerCertain) {
    html += '<div style="font-weight:600">✅ ' + sanitize(dealerNow.name) + '</div>';
  } else {
    html += '<div style="color:#b45309;font-size:12px;margin-bottom:6px">⚠️ ' + (dealerNow ? 'จับคู่แบบไม่ชัดเจน (ชื่อใกล้เคียง "' + sanitize(parsed.dealerName || '') + '")' : 'ไม่พบ Dealer ที่ตรงกับ Customer Code นี้') + ' — กรุณายืนยัน/เลือก Dealer ที่ถูกต้องก่อนดำเนินการต่อ</div>';
    var dealersAll = ST.getAll('dealers');
    html += '<select class="inp" onchange="_pdfqDealerPick(this.value)"><option value="">-- เลือก Dealer --</option>' +
      dealersAll.map(function(d) { return '<option value="' + sanitize(d.id) + '"' + (d.id === st.dealerId ? ' selected' : '') + '>' + sanitize(d.name) + '</option>'; }).join('') + '</select>';
  }
  if (parsed.attention) html += '<div style="font-size:11px;color:var(--text2);margin-top:4px">Attention: ' + sanitize(parsed.attention) + '</div>';
  if (parsed.projectName && parsed.projectName !== '-') html += '<div style="font-size:11px;color:var(--text2)">Project Name: ' + sanitize(parsed.projectName) + '</div>';
  html += '</div>';

  // ---- เซล / เลขที่ ----
  html += '<div style="display:flex;gap:8px;margin-bottom:10px">';
  html += '<div style="flex:1;border:1px solid var(--border);border-radius:8px;padding:10px"><div style="font-size:11px;color:var(--text2)">👤 Quoted By → เซลเจ้าของ</div><div style="font-weight:600">' + sanitize(st.saleOwner || '-') + '</div></div>';
  html += '<div style="flex:1;border:1px solid var(--border);border-radius:8px;padding:10px"><div style="font-size:11px;color:var(--text2)">📄 เลขที่ใบเสนอราคา (Running No.)</div><div style="font-weight:600">' + sanitize(parsed.quotationNo || '-') + '</div></div>';
  html += '</div>';
  html += '<div class="hint" style="margin-bottom:10px">วันที่ออก: ' + sanitize(parsed.quoteDate || '-') + ' · วันหมดอายุ: ' + sanitize(parsed.validityDate || '-') + '</div>';

  // ---- รายการสินค้า ----
  html += '<div style="font-weight:600;font-size:13px;margin-bottom:6px">📦 รายการสินค้า (' + st.items.length + ' รายการ)</div>';
  st.items.forEach(function(it, idx) {
    var borderColor = !it.matched ? '#b45309' : (it.priceMismatch ? '#b45309' : 'var(--border)');
    html += '<div style="border:1px solid ' + borderColor + ';border-radius:8px;padding:8px;margin-bottom:6px">';
    html += '<div style="font-size:11px;color:var(--text2);margin-bottom:4px"><span style="font-family:monospace">' + sanitize(it.code) + '</span> — ' + sanitize(it.desc) + '</div>';
    html += '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:flex-end">';
    html += '<div style="flex:2;min-width:180px"><label class="lbl">จับคู่สินค้าในระบบ</label>' +
      '<input class="inp" list="pdfqProductDL" value="' + sanitize(it.name) + '" oninput="_pdfqItemProductChanged(' + idx + ',this.value)"></div>';
    html += '<div style="width:70px"><label class="lbl">จำนวน</label><input class="inp" type="number" min="1" value="' + it.qty + '" onchange="_pdfqItemQtyChanged(' + idx + ',this.value)"></div>';
    html += '<div style="width:110px"><label class="lbl">ราคา/หน่วย</label><input class="inp" type="number" step="0.01" value="' + it.unitPrice + '" onchange="_pdfqItemPriceChanged(' + idx + ',this.value)"></div>';
    html += '</div>';
    html += '<div style="margin-top:4px">';
    if (!it.matched) {
      html += '<span style="font-size:10px;color:#b45309;font-weight:700">⚠️ ไม่พบรหัสนี้ในระบบ — พิมพ์เลือกสินค้าที่ตรงกันด้านบน หรือสร้างใหม่</span> ';
      html += '<button class="btn bo bsm" style="font-size:10px;padding:3px 8px" onclick="_pdfqToggleQuickCreate(' + idx + ')">➕ สร้างสินค้าใหม่</button>';
    } else if (it.priceMismatch) {
      html += '<span style="font-size:10px;color:#b45309;font-weight:700">⚠️ ราคาต่างจากราคาระบบ (ระบบ: ฿' + fmtMoney(it.systemPrice) + ') — แก้ไขได้ตามจริง</span>';
    } else {
      html += '<span style="font-size:10px;color:#16a34a;font-weight:700">✓ SKU และราคาตรงกับระบบ</span>';
    }
    html += '</div>';
    if (it.showQuickCreate) {
      html += '<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border)">';
      html += '<div class="hint" style="margin-bottom:6px">สร้างสินค้าใหม่จากข้อมูลในไฟล์ (แก้ไขได้ก่อนบันทึก)</div>';
      html += '<div style="display:flex;gap:6px;flex-wrap:wrap">';
      html += '<div style="flex:2;min-width:160px"><label class="lbl">ชื่อสินค้า</label><input class="inp" id="pdfqQcName_' + idx + '" value="' + sanitize(it.desc) + '"></div>';
      html += '<div style="flex:1;min-width:120px"><label class="lbl">SKU/รหัส</label><input class="inp" id="pdfqQcSku_' + idx + '" value="' + sanitize(it.code) + '"></div>';
      html += '<div style="width:110px"><label class="lbl">ราคา (บาท)</label><input class="inp" type="number" step="0.01" id="pdfqQcPrice_' + idx + '" value="' + it.unitPrice + '"></div>';
      html += '</div>';
      html += '<button class="btn bg bsm" style="margin-top:6px" onclick="_pdfqQuickCreateSave(' + idx + ')">✅ สร้างสินค้านี้ และใช้กับรายการนี้</button>';
      html += '</div>';
    }
    html += '</div>';
  });

  // datalist สินค้าทั้งหมด (สร้างครั้งเดียวต่อการ render หน้านี้)
  var allProducts = getAllProducts();
  html += '<datalist id="pdfqProductDL">' + allProducts.map(function(p) {
    return '<option value="' + sanitize(p.name || '') + '">' + sanitize((p.sku ? p.sku + ' — ' : '') + (p.name || '')) + '</option>';
  }).join('') + '</datalist>';

  // ---- ตรวจยอดรวม ----
  var calc = _pdfqItemsTotals(st);
  html += '<div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin:10px 0">';
  html += '<div style="font-size:12px;font-weight:600;margin-bottom:6px">🧮 ตรวจยอดรวม</div>';
  html += '<div style="font-size:12px;display:flex;justify-content:space-between"><span>Total (คำนวณจากรายการ)</span><span>฿' + fmtMoney(calc.sum) + '</span></div>';
  if (parsed.totalStated != null) {
    var totalOk = Math.abs(calc.sum - parsed.totalStated) < 1;
    html += '<div style="font-size:11px;color:' + (totalOk ? '#16a34a' : '#b45309') + '">' + (totalOk ? '✅ ตรงกับ Total ในไฟล์ (฿' + fmtMoney(parsed.totalStated) + ')' : '⚠️ ไม่ตรงกับ Total ในไฟล์ (฿' + fmtMoney(parsed.totalStated) + ') — ตรวจสอบรายการ/ราคาอีกครั้ง') + '</div>';
  }
  if (parsed.grandTotalStated != null) {
    html += '<div style="font-size:11px;color:var(--text2);margin-top:4px">Grand Total ในไฟล์: ฿' + fmtMoney(parsed.grandTotalStated) + '</div>';
  }
  html += '</div>';

  // ---- เงื่อนไขชำระเงิน / ส่วนลดเงินสด ----
  html += '<div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:10px">';
  html += '<div style="font-size:12px;font-weight:600;margin-bottom:6px">💳 เงื่อนไขชำระเงิน: ' + sanitize(parsed.paymentTerm || '-') + '</div>';
  if (st.isCash) {
    html += '<div style="font-size:11.5px;color:#b45309;margin-bottom:6px">💵 เงื่อนไขนี้เป็นเงินสด — ราคาต่อหน่วยในไฟล์อาจหักส่วนลดเงินสดไว้แล้ว ต้องยืนยันก่อนสร้างใบเสนอราคา เพื่อให้ระบบรู้ "ราคาเต็ม" ที่ถูกต้อง</div>';
    html += '<div style="display:flex;gap:8px;margin-bottom:6px">';
    html += '<button class="btn ' + (st.cashDiscountApplies ? 'bp' : 'bo') + ' bsm" style="flex:1" onclick="_pdfqCashToggle(true)">✅ ใช่ ราคานี้หักส่วนลดเงินสดแล้ว</button>';
    html += '<button class="btn ' + (!st.cashDiscountApplies ? 'bp' : 'bo') + ' bsm" style="flex:1" onclick="_pdfqCashToggle(false)">ยังไม่หัก — ใช้ราคานี้เป็นราคาเต็ม</button>';
    html += '</div>';
    if (st.cashDiscountApplies) {
      html += '<div style="display:flex;gap:8px;align-items:center;margin-bottom:6px"><label class="lbl" style="margin:0">% ส่วนลดเงินสด</label><input class="inp" style="width:90px" type="number" step="0.1" value="' + st.cashDiscountPercent + '" onchange="_pdfqCashPercentChanged(this.value)"></div>';
      var exItem = st.items[0];
      if (exItem) {
        var fullPrice = Math.round((exItem.unitPrice / (1 - st.cashDiscountPercent / 100)) * 100) / 100;
        html += '<div style="font-family:monospace;font-size:11px;background:rgba(255,255,255,.04);border-radius:6px;padding:8px;color:var(--text2)">ราคาเต็ม = ราคาในไฟล์ / (1 − ' + st.cashDiscountPercent + '%)<br>เช่นรายการแรก: ' + fmtMoney(exItem.unitPrice) + ' / (1 − ' + (st.cashDiscountPercent / 100) + ') = ' + fmtMoney(fullPrice) + ' ต่อหน่วย</div>';
      }
    }
  }
  html += '</div>';

  html += '<div class="info-box" style="background:rgba(59,130,246,.08);border:1px solid rgba(59,130,246,.25);border-radius:8px;padding:10px;font-size:11.5px;color:#93c5fd;margin-bottom:10px">กด "ยืนยัน" แล้วจะสร้างใบเสนอราคาในระบบ (สถานะ Draft) แล้วเปิดฟอร์มสร้าง SO พร้อมดึง Dealer/เซล/รายการ/เงื่อนไขชำระเงินจากใบเสนอราคานี้ให้ — ทุกช่องยังแก้ไขต่อในฟอร์มได้ตามปกติก่อนกด "สร้าง SO" จริง</div>';

  html += '<button class="btn bp btn-full" onclick="_pdfqConfirmAndCreate()">✅ ยืนยัน → สร้างใบเสนอราคา + เปิดฟอร์มสร้าง SO</button>';

  openM('🔎 ตรวจสอบใบเสนอราคาก่อนนำเข้า', html);
}

function _pdfqDealerPick(dealerId) {
  _pdfqState.dealerId = dealerId;
  _pdfqState.dealerCertain = !!dealerId;
  _pdfqRenderConfirm();
}

function _pdfqItemProductChanged(idx, text) {
  var it = _pdfqState.items[idx];
  var prod = (typeof _pipeResolveProduct === 'function') ? _pipeResolveProduct(text) : null;
  if (prod) {
    it.sku = prod.sku || '';
    it.name = prod.name;
    it.matched = true;
    var dealer = _pdfqState.dealerId ? ST.getOne('dealers', _pdfqState.dealerId) : null;
    var level = (dealer && dealer.level) || 'B';
    it.systemPrice = (prod.typePrices && prod.typePrices[level] != null && prod.typePrices[level] > 0) ? prod.typePrices[level] : (prod.price || prod.rrpExVat || 0);
    it.priceMismatch = !!(it.systemPrice && Math.abs(it.systemPrice - it.unitPrice) > 0.01);
  } else {
    it.sku = ''; it.name = text; it.matched = false; it.systemPrice = null; it.priceMismatch = false;
  }
  _pdfqRenderConfirm();
}

function _pdfqItemQtyChanged(idx, val) {
  _pdfqState.items[idx].qty = Math.max(1, Math.round(Number(val) || 1));
  _pdfqRenderConfirm();
}
function _pdfqItemPriceChanged(idx, val) {
  var it = _pdfqState.items[idx];
  it.unitPrice = Number(val) || 0;
  it.priceMismatch = !!(it.systemPrice && Math.abs(it.systemPrice - it.unitPrice) > 0.01);
  _pdfqRenderConfirm();
}

function _pdfqToggleQuickCreate(idx) {
  _pdfqState.items[idx].showQuickCreate = !_pdfqState.items[idx].showQuickCreate;
  _pdfqRenderConfirm();
}

function _pdfqQuickCreateSave(idx) {
  var nameEl = document.getElementById('pdfqQcName_' + idx);
  var skuEl = document.getElementById('pdfqQcSku_' + idx);
  var priceEl = document.getElementById('pdfqQcPrice_' + idx);
  var name = nameEl ? nameEl.value.trim() : '';
  if (!name) { toast('กรุณาใส่ชื่อสินค้า'); return; }
  var sku = skuEl ? skuEl.value.trim() : '';
  var price = priceEl ? (parseFloat(priceEl.value) || 0) : 0;
  var newProd = addProduct({ name: name, sku: sku, price: price, rrpExVat: price, typePrices: { S: price, A: price, B: price, Other: price } });
  if (typeof syncItemToFirebase === 'function') syncItemToFirebase('products', newProd);
  var it = _pdfqState.items[idx];
  it.sku = newProd.sku || ''; it.name = newProd.name; it.matched = true;
  it.systemPrice = price; it.priceMismatch = false; it.showQuickCreate = false;
  toast('✅ เพิ่มสินค้า "' + name + '" แล้ว');
  _pdfqRenderConfirm();
}

function _pdfqCashToggle(applies) {
  _pdfqState.cashDiscountApplies = !!applies;
  _pdfqRenderConfirm();
}
function _pdfqCashPercentChanged(val) {
  _pdfqState.cashDiscountPercent = Math.max(0, Number(val) || 0);
  _pdfqRenderConfirm();
}

function _pdfqConfirmAndCreate() {
  var st = _pdfqState;
  if (!st) return;
  if (!st.dealerId) { toast('⚠️ กรุณายืนยัน/เลือก Dealer ก่อน'); return; }
  var unmatched = st.items.filter(function(it) { return !it.matched; });
  if (unmatched.length) { toast('⚠️ ยังมีรายการที่ยังไม่ได้จับคู่สินค้า (' + unmatched.length + ' รายการ) — เลือกสินค้าที่ตรงกัน หรือสร้างสินค้าใหม่ก่อน'); return; }

  var dealer = ST.getOne('dealers', st.dealerId);
  var parsed = st.parsed;
  var pct = st.cashDiscountApplies ? st.cashDiscountPercent : 0;

  // ราคาเต็ม (ก่อนหักส่วนลดเงินสด) = ราคาในไฟล์ / (1 - pct%) — เก็บเป็น unitPrice ของใบเสนอราคา พร้อม
  // cashDiscountPercent ต่อรายการ (แพทเทิร์นเดียวกับที่หน้าใบเสนอราคา/ฟอร์ม SO ใช้อยู่แล้ว — ดู
  // computeQuoteTotals/_soQuoteDiscountedItems) เพื่อให้ยอดสุทธิหลังหักส่วนลดตรงกับราคาที่พิมพ์ในไฟล์เป๊ะ
  var items = st.items.map(function(it) {
    var fullUnit = pct > 0 ? Math.round((it.unitPrice / (1 - pct / 100)) * 100) / 100 : it.unitPrice;
    return {
      sku: it.sku, name: it.name, quantity: it.qty, unitPrice: fullUnit,
      amount: fullUnit * it.qty, cashDiscountPercent: pct
    };
  });
  var totals = (typeof computeQuoteTotals === 'function') ? computeQuoteTotals(items, [], 0) : null;

  var newQuote = {
    id: 'qt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
    quoteNo: parsed.quotationNo || (typeof getNextQuoteNumber === 'function' ? getNextQuoteNumber() : ('QT-' + Date.now())),
    dealerId: st.dealerId, dealerName: dealer ? dealer.name : parsed.dealerName,
    dealerLevel: (dealer && dealer.level) || 'B', levelUsed: (dealer && dealer.level) || 'B',
    createdAt: new Date().toISOString(),
    linkType: 'project', pipelineId: '', runrateId: '', projectId: '',
    validFrom: parsed.quoteDateIso || _td(),
    validTo: parsed.validityDateIso || addD(_td(), 30),
    paymentTerm: parsed.paymentTerm || (dealer && dealer.creditTerm) || '',
    quotedBy: st.saleOwner,
    poNo: '',
    items: items,
    grossTotal: totals ? totals.grossTotal : 0,
    discountPercent: 0,
    discountAmount: 0,
    netAmount: totals ? totals.netAmount : 0,
    vatPercent: 7,
    vatAmount: totals ? totals.vatAmount : 0,
    totalAmount: totals ? totals.totalAmount : 0,
    remark: 'นำเข้าจากใบเสนอราคา PDF Running No. ' + (parsed.quotationNo || '-'),
    contacts: [],
    status: 'draft',
    sentDate: null, approvedDate: null,
    updatedAt: new Date().toISOString(),
    sourceTaskId: ''
  };

  var existingQuotes = [];
  try { existingQuotes = JSON.parse(localStorage.getItem('v7_quotations_v2') || '[]'); } catch (e) {}
  existingQuotes.push(newQuote);
  localStorage.setItem('v7_quotations_v2', JSON.stringify(existingQuotes));
  if (typeof quotations !== 'undefined') quotations = existingQuotes;
  if (typeof syncItemToFirebase === 'function') syncItemToFirebase('quotations_v2', newQuote);

  window._pdfiPendingSaleOwner = st.saleOwner || '';
  _pdfqState = null;
  closeMForce();
  toast('📄 สร้างใบเสนอราคา ' + newQuote.quoteNo + ' แล้ว — เปิดฟอร์มสร้าง SO ให้');
  createSOFromQuotation(newQuote.id);
}
