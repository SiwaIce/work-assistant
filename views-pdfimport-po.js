// ================================================================
// นำเข้า PO ลูกค้า (customer Purchase Order) PDF — ใช้ตอนลูกค้าส่ง PO มาแล้วยังไม่เคยสร้าง SO/ใบเสนอราคา
// เลย (คนละสถานการณ์กับ views-pdfimport.js ที่อ่านใบกำกับภาษีตอนบันทึกส่งมอบ และ views-pdfimport-quote.js
// ที่อ่านใบเสนอราคาของเราเองตอนสร้าง SO) — ต่างจากทั้งสองไฟล์นั้นตรงที่ PO ลูกค้ามาจากหลายบริษัท รูปแบบ
// เอกสารไม่เหมือนกันเลย (ดูตัวอย่างจริง 2 ไฟล์จากบริษัทเดียวกันที่ใช้ทดสอบตอนออกแบบ — หน้าตาต่างกันเองแล้ว)
// และมักเป็น "PDF รูปภาพ/สแกน" ไม่มี text layer เลย (ต่างจากใบกำกับภาษี/ใบเสนอราคาที่ออกจากระบบบัญชีของเรา)
//
// กลยุทธ์ที่ต่างจาก 2 ไฟล์นั้นโดยเจตนา:
//   1) ลองอ่าน text layer ด้วย pdf.js ก่อนเสมอ (เผื่อบริษัทไหน export PO เป็น PDF ข้อความจริง) — ไม่มี/น้อย
//      เกินไปค่อย fallback ไป OCR (Tesseract.js, โหลด lazy แบบเดียวกับ pdf.js — ดู ensureTesseract ใน utils.js)
//   2) ดึงค่าด้วยการ "หาคำยึด" (anchor keyword) ที่อาจอยู่ตำแหน่งไหนก็ได้ในเอกสาร แทนที่จะ regex ตำแหน่งตายตัว
//      แบบ _pdfiParseInvoice/_pdfqParseQuotation เพราะ PO แต่ละบริษัทจัดหน้าไม่เหมือนกันเลย — แม่นน้อยกว่า
//      จึงไม่มีโหมด bulk auto-create ในเวอร์ชันแรกนี้ ทุกไฟล์ต้องผ่านหน้าตรวจสอบเสมอ
//   3) ตรวจจับ "PO ฉบับแก้ไข (REV)" ที่ชี้ถึง PO เดิม — รีไซเคิล _pdfiNormPO/_pdfiFindCandidateSOs ของเดิม
//      เป๊ะ (แก้ _pdfiNormPO เพิ่มให้ตัด "_REV.1" แบบมีจุดคั่นได้ด้วย — ดูคอมเมนต์ตรงนั้น) แล้วถ้าเจอ SO เดิมที่
//      ใช้ PO เลขฐานเดียวกัน ให้เลือกได้ว่าจะ "อัปเดต SO เดิม" (เปิดหน้าแก้ไขรายการสินค้าเดิม พรีฟิลด้วยรายการ
//      จาก REV ใหม่ให้ — ไม่เขียนทับอัตโนมัติ ผู้ใช้ต้องกด "บันทึกรายการสินค้า" เองเสมอ) หรือ "สร้าง SO ใหม่แยก"
//   4) ไม่มีฟิลด์ "ครบกำหนดชำระ/Due Date" ในขั้นตอนนี้ (ผู้ใช้ขอตัดออก — PO มาก่อนส่งของ ยังไม่รู้วันที่ของจะ
//      เข้าจริง กำหนดวันครบกำหนดชำระตอนบันทึกส่งมอบ/ออก invoice ทีหลังตามของเดิมที่มีอยู่แล้ว)
//
// ผลลัพธ์สุดท้ายของ "สร้าง SO ใหม่": สร้างใบเสนอราคา (Quotation, draft) แล้วเปิดฟอร์มสร้าง SO ให้ — เส้นทาง
// เดียวกับ views-pdfimport-quote.js (createSOFromQuotation) ไม่เขียนโค้ดสร้าง SO ใหม่เอง
// ================================================================

function showPoPdfImportModal() {
  if (_pdfpoFiles.length && _pdfpoFileIdx < _pdfpoFiles.length) {
    var remain = _pdfpoFiles.length - _pdfpoFileIdx;
    var html = '<div class="hint" style="margin-bottom:10px">มีไฟล์ PO ที่ยังไม่ได้นำเข้าจากครั้งก่อนอีก ' + remain + ' ไฟล์</div>';
    html += '<button class="btn bp btn-full" onclick="closeMForce();_pdfpoProcessNextFile()">▶️ ดำเนินการไฟล์ถัดไป (' + remain + ')</button>';
    html += '<button class="btn bo btn-full" style="margin-top:8px" onclick="_pdfpoFiles=[];_pdfpoFileIdx=0;showPoPdfImportModal()">🗑️ ล้างคิวเดิม แล้วเลือกไฟล์ใหม่</button>';
    openM('📥 นำเข้า PO ลูกค้า (PDF)', html);
    return;
  }
  var html = '<div class="hint" style="margin-bottom:10px">เลือกไฟล์ PDF ใบสั่งซื้อ (PO) ของลูกค้า — เลือกได้ทีละไฟล์หรือหลายไฟล์พร้อมกัน รองรับทั้ง PDF ที่มีข้อความจริงและไฟล์สแกน/รูปภาพ (จะอ่านด้วย OCR ให้อัตโนมัติถ้าจำเป็น ช้ากว่าปกติ) ทุกค่าที่ดึงได้ต้องตรวจสอบ/แก้ไขก่อนสร้าง SO เสมอ เพราะแต่ละบริษัทจัดหน้า PO ไม่เหมือนกัน</div>';
  html += '<input type="file" accept="application/pdf" id="pdfpoFileInput" class="inp" multiple onchange="_pdfpoOnFilesChosen(this)">';
  openM('📥 นำเข้า PO ลูกค้า (PDF)', html);
}

var _pdfpoFiles = [];
var _pdfpoFileIdx = 0;

function _pdfpoOnFilesChosen(input) {
  var files = input.files ? Array.prototype.slice.call(input.files) : [];
  if (!files.length) return;
  _pdfpoFiles = files;
  _pdfpoFileIdx = 0;
  closeMForce();
  _pdfpoProcessNextFile();
}

function _pdfpoAnnounceQueueRemainder() {
  var remain = _pdfpoFiles.length - _pdfpoFileIdx;
  if (remain > 0) toast('📥 เหลืออีก ' + remain + ' ไฟล์ — กดปุ่ม "นำเข้า PO ลูกค้า (PDF)" อีกครั้งเพื่อนำเข้าไฟล์ถัดไป');
}

function _pdfpoProcessNextFile() {
  if (_pdfpoFileIdx >= _pdfpoFiles.length) return;
  var file = _pdfpoFiles[_pdfpoFileIdx];
  var total = _pdfpoFiles.length;
  toast('⏳ (' + (_pdfpoFileIdx + 1) + '/' + total + ') กำลังอ่าน ' + file.name + '...');
  _pdfpoReadAndParseFile(file).then(function(parsed) {
    if (!parsed || !parsed.items.length) {
      toast('⚠️ ' + file.name + ': ดึงรายการสินค้าไม่สำเร็จ (รูปแบบนี้ยังอ่านไม่ได้) — ข้ามไฟล์นี้ กรุณากรอกฟอร์มสร้าง SO เอง');
      _pdfpoFileIdx++;
      _pdfpoProcessNextFile();
      return;
    }
    _pdfpoStartConfirm(parsed, file.name);
  }).catch(function(err) {
    toast('❌ ' + file.name + ': ' + (err && err.message ? err.message : 'เกิดข้อผิดพลาดระหว่างอ่านไฟล์ PDF'));
    _pdfpoFileIdx++;
    _pdfpoProcessNextFile();
  });
}

// ---------------------------------------------------------------- อ่านไฟล์: text layer ก่อน ไม่พอค่อย OCR

// เกณฑ์ "พอมี text layer จริง" — นับจำนวนตัวอักษรที่ไม่ใช่ช่องว่างรวมทุกบรรทัด เอกสาร PO จริงมีอย่างน้อย
// หัวกระดาษ+เลขที่+ตารางรายการ รวมกันควรเกินหลักสิบตัวอักษรเสมอถ้ามี text layer จริง ต่ำกว่านี้ถือว่าเป็น
// รูปสแกน (text layer ว่างเปล่า หรือมีแค่ metadata ปลอมๆ 2-3 ตัวอักษร)
var PDFPO_MIN_TEXT_LEN = 30;

function _pdfpoReadAndParseFile(file) {
  return ensurePdfJs().then(function() {
    return file.arrayBuffer();
  }).then(function(buf) {
    return _pdfiExtractLines(buf);
  }).then(function(lines) {
    var textLen = lines.join('').replace(/\s/g, '').length;
    if (textLen >= PDFPO_MIN_TEXT_LEN) return _pdfpoParsePO(lines, false);
    toast('🔎 ไฟล์นี้ไม่มีข้อความจริง (น่าจะเป็นไฟล์สแกน/รูปภาพ) — กำลังอ่านด้วย OCR อาจใช้เวลาสักครู่...');
    return _pdfpoOcrFile(file).then(function(ocrLines) { return _pdfpoParsePO(ocrLines, true); });
  });
}

// OCR ทีละหน้าด้วย Tesseract.js (ภาษาไทย+อังกฤษ) — render หน้า PDF เป็น canvas ด้วย pdf.js ก่อน (scale สูง
// ขึ้นหน่อยเพื่อความคมชัด) แล้วส่ง canvas เข้า Tesseract ตรงๆ ไม่ผ่านเซิร์ฟเวอร์ไหนทั้งสิ้น รันในเบราว์เซอร์ล้วน
function _pdfpoOcrFile(file) {
  return ensureTesseract().then(function() {
    return file.arrayBuffer();
  }).then(function(buf) {
    return pdfjsLib.getDocument({ data: buf }).promise;
  }).then(function(doc) {
    var allLines = [];
    var chain = Promise.resolve();
    var _loop = function(pageNum) {
      chain = chain.then(function() {
        return doc.getPage(pageNum).then(function(page) {
          var viewport = page.getViewport({ scale: 2.2 });
          var canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          var ctx = canvas.getContext('2d');
          return page.render({ canvasContext: ctx, viewport: viewport }).promise.then(function() {
            return Tesseract.recognize(canvas, 'tha+eng');
          }).then(function(result) {
            var txt = (result && result.data && result.data.text) || '';
            txt.split('\n').forEach(function(l) { l = l.trim(); if (l) allLines.push(l); });
          });
        });
      });
    };
    for (var i = 1; i <= doc.numPages; i++) _loop(i);
    return chain.then(function() { return allLines; });
  });
}

// ---------------------------------------------------------------- parse แบบ "หาคำยึด" (ทนรูปแบบต่างบริษัท)

function _pdfpoFindAfterLabels(lines, regexes) {
  for (var r = 0; r < regexes.length; r++) {
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(regexes[r]);
      if (m && m[1] && m[1].trim()) return m[1].trim();
    }
  }
  return '';
}

function _pdfpoToIsoDate(dmy) {
  var p = (dmy || '').split('/');
  return p.length === 3 ? (p[2] + '-' + p[1] + '-' + p[0]) : '';
}

// Tesseract (ภาษาไทย) อ่านสระอำ (ำ, U+0E33) ผิดเป็นนิคหิต+สระอา แยกกัน (ํา, U+0E4D U+0E32) อยู่เรื่อยๆ —
// เจอจริงกับไฟล์ตัวอย่างทั้งคำว่า "จำหน่าย"/"จำกัด"/"ทำ" ฯลฯ ทำให้ regex ที่เขียนด้วย ำ ตัวจริงจับคำพวกนี้ไม่ติด
// เลยสักคำ ไม่ใช่ปัญหา normalize ของ Unicode ธรรมดา (NFC ไม่ช่วย เพราะ U+0E33 ไม่มี canonical decomposition
// จริงในมาตรฐาน) ต้องแก้ด้วยการแทนที่ลำดับตัวอักษรนี้ตรงๆ ก่อนเริ่ม parse ทุกครั้ง (เผื่อ OCR เจอรูปแบบนี้)
function _pdfpoFixThaiOcrGlyphs(s) {
  return (s || '').replace(/\u0E4D\u0E32/g, '\u0E33');
}

// ดึงรายการสินค้าแบบ "บรรทัดเดียวครบ" (รหัส/รายละเอียด/จำนวน/ราคา/มูลค่าอยู่บรรทัดเดียวกัน) — ใช้ได้กับ PDF ที่มี
// text layer จริง และบาง PDF สแกนที่ OCR อ่านได้เรียงบรรทัดตรงเป๊ะ (เช่นตารางคอลัมน์เดียวไม่ซับซ้อน)
function _pdfpoExtractItemsInline(lines) {
  var itemRe = /^(\d+)\s+(\S+)\s+(.+?)\s+(\d+)\s+([\d,]+\.\d{2})\s+([\d,]+\.\d{2})\s*$/;
  var items = [];
  lines.forEach(function(l) {
    var m = itemRe.exec(l);
    if (m) {
      items.push({
        code: m[2], desc: m[3].trim(),
        qty: parseInt(m[4], 10) || 1,
        unitPrice: parseFloat(m[5].replace(/,/g, '')) || 0,
        amount: parseFloat(m[6].replace(/,/g, '')) || 0
      });
    }
  });
  return items;
}

// ดึงรายการสินค้าแบบ "คอลัมน์แยกบล็อก" — Tesseract วิเคราะห์หน้ากระดาษเป็นบล็อกตามคอลัมน์ภาพ (page segmentation)
// ทำให้ตารางสินค้าที่เห็นเป็นแถวเดียวในไฟล์จริง ถูกอ่านออกมาเป็นคนละบล็อก (บล็อกรหัส+รายละเอียดก่อน แล้วค่อยบล็อก
// จำนวน แล้วค่อยบล็อกราคา/หน่วย แยกกันคนละที่ในข้อความที่ได้ — ยืนยันจากการ OCR ไฟล์ตัวอย่างจริงทั้ง 2 ไฟล์ บาง
// ไฟล์จำนวน+ราคาติดกันบรรทัดเดียว บางไฟล์แยกกันคนละบล็อกเลย) ลำดับภายในแต่ละบล็อกยังตรงกับแถวจริงเสมอ (จาก
// บนลงล่าง) จึงจับคู่ "ตามลำดับที่เจอ" (รหัสตัวที่ 1 คู่กับจำนวน/ราคาตัวที่ 1 ของแต่ละบล็อก) แทนตำแหน่งบรรทัด —
// ไม่เชื่อค่า "มูลค่า" ที่ OCR อ่านได้เลย (คำนวณ qty×ราคา/หน่วยเอาเองแม่นกว่า เผื่อมันปนกับบล็อกราคา/หน่วยจนนับเกิน)
function _pdfpoExtractItemsSplitColumns(lines) {
  var codeRe = /^\d{1,3}\s+([A-Za-z]{0,4}\.?\s?\d{6,})\s+(.*)$/;
  var codes = [], descs = [], firstIdx = -1, lastIdx = -1, i;
  for (i = 0; i < lines.length; i++) {
    var m = lines[i].match(codeRe);
    if (m) {
      if (firstIdx === -1) firstIdx = i;
      lastIdx = i;
      codes.push(m[1].replace(/\s+/g, ''));
      descs.push((m[2] || '').trim());
    }
  }
  if (!codes.length) return [];
  var totalIdx = lines.length;
  for (i = 0; i < lines.length; i++) { if (/รวมเป็นเงิน/.test(lines[i])) { totalIdx = i; break; } }
  var scanEnd = Math.min(lines.length, Math.max(lastIdx + 1, totalIdx));
  var qtys = [], prices = [];
  for (i = firstIdx; i < scanEnd; i++) {
    var t = lines[i].trim();
    var mBoth = t.match(/^(\d{1,4})\s+([\d,]+\.\d{2})$/);
    if (mBoth) { qtys.push(parseInt(mBoth[1], 10)); prices.push(parseFloat(mBoth[2].replace(/,/g, ''))); continue; }
    if (/^\d{1,4}$/.test(t)) { qtys.push(parseInt(t, 10)); continue; }
    var mP = t.match(/^[\d,]+\.\d{2}$/);
    if (mP) prices.push(parseFloat(t.replace(/,/g, '')));
  }
  var items = [];
  for (i = 0; i < codes.length; i++) {
    var qty = qtys[i] != null ? qtys[i] : 1;
    var price = prices[i] != null ? prices[i] : 0;
    items.push({ code: codes[i], desc: descs[i] || codes[i], qty: qty, unitPrice: price, amount: qty * price });
  }
  return items;
}

function _pdfpoParsePO(lines, isOcr) {
  lines = lines.map(_pdfpoFixThaiOcrGlyphs);

  // ส่วนของ "ผู้ซื้อ" (ลูกค้า) อยู่ก่อนบรรทัดที่พูดถึง "ผู้จำหน่าย/ผู้ขาย" (= เรา) เสมอในเอกสาร PO ทุกแบบที่เจอ —
  // ใช้ตัดขอบเขตก่อนหาเลขผู้เสียภาษี/ชื่อบริษัท กันดึงเลขผู้เสียภาษี/ชื่อของ "เรา" มาเข้าใจผิดว่าเป็น Dealer
  var sellerIdx = -1;
  for (var i = 0; i < lines.length; i++) { if (/ผู้จำหน่าย|ผู้ขาย/.test(lines[i])) { sellerIdx = i; break; } }
  var buyerLines = sellerIdx > 0 ? lines.slice(0, sellerIdx) : lines;

  var poNo = _pdfpoFindAfterLabels(lines, [
    /เลขที่เอกสาร\s*[:\-]?\s*(\S+)/,
    /^เลขที่(?!เอกสาร|โครงการ)\s*[:\-]?\s*(\S+)/,
    /PO\s*No\.?\s*[:\-]?\s*(\S+)/i
  ]);
  // Fallback: ถ้าหาแบบ "ป้ายกำกับ+ค่าบรรทัดเดียวกัน" ไม่เจอ (OCR มักแยกบล็อกป้ายกำกับกับบล็อกค่าออกจากกันเวลา
  // เอกสารจัดเป็น 2 คอลัมน์ซ้าย/ขวา — ป้ายกำกับทุกอันไปกองรวมกันบล็อกนึง ค่าทุกอันไปกองอีกบล็อกนึง คนละที่กับ
  // ป้ายของมันเอง) ลองหาเอาจาก "รูปร่าง" ของค่าตรงๆ แทน (เช่นเลข PO ขึ้นต้นด้วย PO ตามด้วยตัวเลข)
  if (!poNo) {
    for (i = 0; i < lines.length; i++) {
      var mShape = lines[i].trim().match(/^(PO0?\d{6,}(?:[_.\-]?REV[.\s]?\d+)?)$/i);
      if (mShape) { poNo = mShape[1]; break; }
    }
  }
  var poDate = _pdfpoFindAfterLabels(lines, [
    /วันที่เอกสาร\s*[:\-]?\s*(\d{2}\/\d{2}\/\d{4})/,
    /^วันที่(?!เอกสาร)\s*[:\-]?\s*(\d{2}\/\d{2}\/\d{4})/
  ]);
  if (!poDate) {
    for (i = 0; i < lines.length; i++) {
      var mD = lines[i].trim().match(/^(\d{2}\/\d{2}\/\d{4})$/);
      if (mD) { poDate = mD[1]; break; }
    }
  }
  var projectCode = _pdfpoFindAfterLabels(lines, [
    /รหัสโครงการ\s*[:\-]?\s*(\S+)/,
    /เลขที่โครงการ\s*[:\-]?\s*\(?([^\s)]+)\)?/
  ]);
  if (!projectCode) {
    for (i = 0; i < lines.length; i++) {
      var mPc = lines[i].trim().match(/^(\d{8}-\d{4})$/);
      if (mPc) { projectCode = mPc[1]; break; }
    }
  }
  var creditDaysRaw = _pdfpoFindAfterLabels(lines, [
    /จำนวนวันเครดิต\s*[:\-]?\s*(\d+)/,
    /วงเงินเครดิต\D*?(\d+)\s*วัน/,
    /เครดิต\D*?(\d+)\s*วัน/
  ]);
  if (!creditDaysRaw) {
    for (i = 0; i < lines.length; i++) {
      var mCd = lines[i].trim().match(/^(\d{1,3})\s*วัน$/);
      if (mCd) { creditDaysRaw = mCd[1]; break; }
    }
  }
  var mPr = lines.join(' ').match(/\bPR\d{6,}\b/i);

  var mTax = null;
  for (i = 0; i < buyerLines.length; i++) {
    // ทนช่องว่างแทรกกลางเลขได้ (OCR บางครั้งอ่านเลขกลางๆ หายไปเป็นช่องว่างแทน) แต่ถ้าหักช่องว่างแล้วได้ไม่ถึง
    // 10 หลัก ถือว่าไม่น่าเชื่อถือพอ ปล่อยว่างไว้ให้ไปจับคู่ Dealer ด้วยชื่อแทน ดีกว่าใช้เลขที่ผิดไปเต็มๆ
    var mt = buyerLines[i].match(/เลขประจำตัวผู้เสียภาษี\s*[:\-]?\s*([\d\s\-]{6,30})/);
    if (mt) { var digits = mt[1].replace(/\D/g, ''); if (digits.length >= 10) { mTax = digits; break; } }
  }
  if (!mTax) {
    for (i = 0; i < buyerLines.length; i++) {
      var mDigits = buyerLines[i].match(/\b(\d{13})\b/);
      if (mDigits) { mTax = mDigits[1]; break; }
    }
  }
  var dealerName = '';
  for (i = 0; i < buyerLines.length; i++) {
    if (/บริษัท.{0,60}(จำกัด|บจก)/.test(buyerLines[i])) { dealerName = buyerLines[i].trim(); break; }
  }

  // รายการสินค้า — ลองแบบ "บรรทัดเดียวครบ" ก่อนเสมอ (แม่นกว่าถ้าใช้ได้) ไม่เจอเลยสักแถวค่อย fallback ไปแบบ
  // "คอลัมน์แยกบล็อก" (ดูคอมเมนต์ของแต่ละฟังก์ชัน) — ไม่เจอทั้งคู่ก็ปล่อยว่าง ให้กรอกเองในหน้าตรวจสอบ
  var items = _pdfpoExtractItemsInline(lines);
  if (!items.length) items = _pdfpoExtractItemsSplitColumns(lines);
  if (typeof _pdfiMergeDuplicateSkuRows === 'function') items = _pdfiMergeDuplicateSkuRows(items);

  var subtotal = _pdfpoFindAfterLabels(lines, [/รวมเป็นเงิน\s*[:\-]?\s*([\d,]+\.\d{2})/]);
  var vat = _pdfpoFindAfterLabels(lines, [/ภาษีมูลค่าเพิ่ม\s*\d*%?\s*([\d,]+\.\d{2})/]);
  var grandTotal = _pdfpoFindAfterLabels(lines, [/จำนวนเงินรวมทั้งสิ้น\s*([\d,]+\.\d{2})/]);
  // Fallback แบบรูปร่าง: ป้ายกำกับ "รวมเป็นเงิน/ภาษีมูลค่าเพิ่ม/จำนวนเงินรวมทั้งสิ้น" ของ 3 ยอดนี้มักอยู่คนละ
  // บล็อกกับตัวเลขเสมอเวลา OCR (เหมือนปัญหาเดียวกับ poNo/poDate ด้านบน) แถมบางทีตัว "เงิน" ยังอ่านเพี้ยนเป็นคำ
  // อื่นจนจับคำป้ายกำกับไม่ติดด้วยซ้ำ — 3 บรรทัดสุดท้ายที่มีรูปร่าง "ตัวเลข.00 บาท" ล้วนๆ ก่อนถึง "หมายเหตุ"
  // มักเรียงเป็น รวมเป็นเงิน/VAT/รวมทั้งสิ้น ตามลำดับเสมอในเอกสารที่เจอจริง ใช้เป็นตัวสำรองได้
  if (!subtotal || !vat || !grandTotal) {
    var bahtAmounts = [];
    lines.forEach(function(l) {
      var m = l.trim().match(/^([\d,]+\.\d{2})\s*บาท$/);
      if (m) bahtAmounts.push(m[1]);
    });
    if (bahtAmounts.length >= 3) {
      var last3 = bahtAmounts.slice(-3);
      if (!subtotal) subtotal = last3[0];
      if (!vat) vat = last3[1];
      if (!grandTotal) grandTotal = last3[2];
    }
  }

  var noteIdx = -1;
  for (i = 0; i < lines.length; i++) { if (/^หมายเหตุ/.test(lines[i])) { noteIdx = i; break; } }
  var stopRe = /^(ในนาม|ผู้ขาย|ผู้อนุมัติ|ผู้สั่งซื้อ)/;
  var noteLines = [];
  if (noteIdx !== -1) {
    for (i = noteIdx + 1; i < lines.length; i++) {
      if (stopRe.test(lines[i])) break;
      noteLines.push(lines[i]);
    }
  }

  return {
    isOcr: !!isOcr,
    poNo: poNo,
    poDate: poDate, poDateIso: _pdfpoToIsoDate(poDate),
    projectCode: (projectCode || '').replace(/[()]/g, ''),
    creditDays: creditDaysRaw ? (parseInt(creditDaysRaw, 10) || null) : null,
    prNumber: mPr ? mPr[0] : '',
    taxId: mTax ? mTax.replace(/\D/g, '') : '',
    customerCode: '', // PO ไม่พิมพ์ SIS Code — จับคู่ Dealer ด้วยเลขผู้เสียภาษี/ชื่อเป็นหลัก
    dealerName: dealerName,
    subtotal: subtotal ? parseFloat(subtotal.replace(/,/g, '')) : null,
    vat: vat ? parseFloat(vat.replace(/,/g, '')) : null,
    grandTotal: grandTotal ? parseFloat(grandTotal.replace(/,/g, '')) : null,
    notesRaw: noteLines.join(' ').trim(),
    items: items,
    rawPreview: lines.slice(0, 60).join('\n')
  };
}

// ---------------------------------------------------------------- จำค่าที่ผู้ใช้เคยแก้ไว้ (ต่อ Dealer)
//
// OCR อ่านพลาดแบบเดิมซ้ำๆ ได้บ่อยสำหรับ PO จากบริษัทเดียวกัน (เทมเพลต/สแกนเนอร์/ฟอนต์เดิม) — เก็บค่าที่ผู้ใช้
// แก้ไว้ (รหัสสินค้า/จำนวน/Dealer) เทียบกับค่าดิบที่ OCR อ่านได้ ผูกกับ Dealer เพื่อนำกลับมาใช้อัตโนมัติรอบถัดไป
// ถ้าเจอค่าดิบตัวเดิมเป๊ะอีก — ยังคงแสดงในหน้าตรวจสอบเสมอเพื่อให้ผู้ใช้ยืนยัน/แก้ไขซ้ำได้ ไม่เขียน SO ตรงๆ
var PDFPO_CORRECTIONS_KEY = 'v7_pdfpoCorrections';

function _pdfpoLoadCorrections() {
  try { return JSON.parse(localStorage.getItem(PDFPO_CORRECTIONS_KEY) || '{}'); } catch (e) { return {}; }
}
function _pdfpoSaveCorrections(c) {
  try { localStorage.setItem(PDFPO_CORRECTIONS_KEY, JSON.stringify(c)); } catch (e) {}
}
function _pdfpoNormKey(s) { return (typeof _pdfiNormName === 'function') ? _pdfiNormName(s) : (s || '').replace(/\s+/g, '').toLowerCase(); }

// จำว่า Dealer นี้ (เลือกเองหรือยืนยันแล้ว) ตรงกับเลขผู้เสียภาษี/ชื่อดิบจากไฟล์นี้ — ใช้เดาอัตโนมัติรอบถัดไป
function _pdfpoRememberDealerMatch(parsed, dealerId) {
  if (!dealerId) return;
  var c = _pdfpoLoadCorrections();
  if (parsed.taxId) { c.dealerByTax = c.dealerByTax || {}; c.dealerByTax[parsed.taxId] = dealerId; }
  else if (parsed.dealerName) { c.dealerByName = c.dealerByName || {}; c.dealerByName[_pdfpoNormKey(parsed.dealerName)] = dealerId; }
  _pdfpoSaveCorrections(c);
}
function _pdfpoRecallDealerMatch(parsed) {
  var c = _pdfpoLoadCorrections();
  if (parsed.taxId && c.dealerByTax && c.dealerByTax[parsed.taxId]) return c.dealerByTax[parsed.taxId];
  if (parsed.dealerName && c.dealerByName) {
    var id = c.dealerByName[_pdfpoNormKey(parsed.dealerName)];
    if (id) return id;
  }
  return '';
}

function _pdfpoRememberSkuCorrection(dealerId, rawCode, sku) {
  if (!dealerId || !rawCode || !sku) return;
  var c = _pdfpoLoadCorrections();
  c.perDealer = c.perDealer || {};
  c.perDealer[dealerId] = c.perDealer[dealerId] || { skuByCode: {}, qtyByCode: {} };
  c.perDealer[dealerId].skuByCode[rawCode] = sku;
  _pdfpoSaveCorrections(c);
}
function _pdfpoRecallSkuCorrection(dealerId, rawCode) {
  var c = _pdfpoLoadCorrections();
  var byDealer = dealerId && c.perDealer && c.perDealer[dealerId];
  return (byDealer && byDealer.skuByCode && byDealer.skuByCode[rawCode]) || '';
}

// เก็บคู่ "ค่าดิบที่ OCR อ่านได้" กับ "ค่าที่ถูกต้องผู้ใช้แก้ไว้" — ใช้ต่อเมื่อรอบถัดไป OCR อ่านรหัสเดิมได้
// ค่าดิบตัวเดิมเป๊ะเท่านั้น (กันจำนวนสั่งซื้อจริงที่เปลี่ยนไปในแต่ละรอบมาปนกับการแก้ OCR)
function _pdfpoRememberQtyCorrection(dealerId, rawCode, rawQty, correctedQty) {
  if (!dealerId || !rawCode || rawQty === correctedQty) return;
  var c = _pdfpoLoadCorrections();
  c.perDealer = c.perDealer || {};
  c.perDealer[dealerId] = c.perDealer[dealerId] || { skuByCode: {}, qtyByCode: {} };
  c.perDealer[dealerId].qtyByCode[rawCode] = { raw: rawQty, corrected: correctedQty };
  _pdfpoSaveCorrections(c);
}
function _pdfpoRecallQtyCorrection(dealerId, rawCode, rawQty) {
  var c = _pdfpoLoadCorrections();
  var byDealer = dealerId && c.perDealer && c.perDealer[dealerId];
  var entry = byDealer && byDealer.qtyByCode && byDealer.qtyByCode[rawCode];
  if (entry && Number(entry.raw) === Number(rawQty)) return entry.corrected;
  return null;
}

// ลองจับคู่รหัสสินค้าที่ OCR อ่านได้แบบ "ใกล้เคียง" กับ SKU จริงในแคตตาล็อก (กันตัวอักษร/ตัวเลขผิดเพี้ยน 1-2 ตัว
// เช่น "PO2026090010" อ่านเพี้ยนเป็น "PO02026090010" หรือเลข 0/O สลับกัน) ใช้เฉพาะตอนมีผู้สมัครเดียวที่ใกล้เคียง
// ชัดเจน (ระยะห่าง Levenshtein ไม่เกิน ~20% ของความยาวรหัส และทิ้งห่างจากตัวรองลงมาชัดเจน) ไม่งั้นปล่อยว่างให้
// ผู้ใช้เลือกเอง — ผลลัพธ์ยังคงต้องแสดง/แก้ไขได้ในหน้าตรวจสอบเสมอ ไม่ใช่การจับคู่แบบเงียบๆ
function _pdfpoFuzzyMatchProduct(rawCode) {
  var code = (rawCode || '').trim();
  if (!code || code.length < 4 || typeof levenshteinDistance !== 'function' || typeof getAllProducts !== 'function') return null;
  var all = getAllProducts().filter(function(p) { return p.sku; });
  var bestP = null, bestDist = Infinity, secondDist = Infinity;
  all.forEach(function(p) {
    var dist = levenshteinDistance(code.toUpperCase(), String(p.sku).toUpperCase());
    if (dist < bestDist) { secondDist = bestDist; bestDist = dist; bestP = p; }
    else if (dist < secondDist) { secondDist = dist; }
  });
  var threshold = Math.max(1, Math.min(3, Math.round(code.length * 0.2)));
  if (bestP && bestDist > 0 && bestDist <= threshold && bestDist < secondDist) return bestP;
  return null;
}

// ---------------------------------------------------------------- state หน้าตรวจสอบ

var _pdfpoState = null;

function _pdfpoStartConfirm(parsed, fileName) {
  _pdfpoBuildState(parsed, fileName);
  _pdfpoRenderConfirm();
}

function _pdfpoBuildState(parsed, fileName) {
  var dm = (typeof _pdfiFindDealerMatchDetailed === 'function') ? _pdfiFindDealerMatchDetailed(parsed) : { dealer: null, certain: false };
  var dealerLearned = false;
  if (!dm.certain) {
    var recalledId = _pdfpoRecallDealerMatch(parsed);
    var recalledDealer = recalledId ? ST.getOne('dealers', recalledId) : null;
    if (recalledDealer) { dm = { dealer: recalledDealer, certain: true }; dealerLearned = true; }
  }
  var items = parsed.items.map(function(raw) {
    var resolved = (typeof _pdfiResolveItem === 'function') ? _pdfiResolveItem(raw) : { model: raw.desc, sku: '', qty: raw.qty, unitPrice: raw.unitPrice };
    var skuAuto = '';
    if (!resolved.sku && dm.dealer) {
      var rememberedSku = _pdfpoRecallSkuCorrection(dm.dealer.id, raw.code);
      var prodR = rememberedSku ? getProductBySku(rememberedSku) : null;
      if (prodR) { resolved = { model: prodR.name, sku: prodR.sku, qty: raw.qty, unitPrice: raw.unitPrice }; skuAuto = 'memory'; }
    }
    if (!resolved.sku) {
      var fuzzyP = _pdfpoFuzzyMatchProduct(raw.code);
      if (fuzzyP) { resolved = { model: fuzzyP.name, sku: fuzzyP.sku, qty: raw.qty, unitPrice: raw.unitPrice }; skuAuto = 'fuzzy'; }
    }
    var qty = raw.qty, qtyAuto = false;
    if (dm.dealer) {
      var remQty = _pdfpoRecallQtyCorrection(dm.dealer.id, raw.code, raw.qty);
      if (remQty != null && Number(remQty) !== Number(raw.qty)) { qty = remQty; qtyAuto = true; }
    }
    return {
      code: raw.code, desc: raw.desc,
      sku: resolved.sku || '', name: resolved.sku ? resolved.model : raw.desc,
      qty: qty, unitPrice: raw.unitPrice,
      matched: !!resolved.sku, showQuickCreate: false,
      origCode: raw.code, origQty: raw.qty,
      skuAuto: skuAuto, qtyAuto: qtyAuto
    };
  });
  var candidates = (dm.dealer && typeof _pdfiFindCandidateSOs === 'function') ? _pdfiFindCandidateSOs(dm.dealer, parsed.poNo) : [];
  var exactCandidates = candidates.filter(function(c) { return c.reason === 'exact'; });
  _pdfpoState = {
    parsed: parsed, fileName: fileName,
    dealerId: dm.dealer ? dm.dealer.id : '', dealerCertain: dm.certain, dealerLearned: dealerLearned,
    items: items,
    candidates: candidates,
    revTargetSoId: exactCandidates.length === 1 ? exactCandidates[0].so.id : ''
  };
}

function _pdfpoItemsTotal(st) {
  var sum = 0;
  st.items.forEach(function(it) { sum += (Number(it.qty) || 0) * (Number(it.unitPrice) || 0); });
  return sum;
}

// เทียบรายการเดิมของ SO ที่เจอ กับรายการที่ parse ได้จากไฟล์ REV ใหม่ — จับคู่ด้วย SKU ก่อน ไม่มี SKU ค่อยจับคู่
// ด้วยชื่อ ให้เห็นว่าอะไรเปลี่ยน (จำนวน/ราคา) อะไรเป็นรายการใหม่ อะไรหายไปจากของเดิม ก่อนตัดสินใจอัปเดต
function _pdfpoDiffItems(oldItems, newItems) {
  var rows = [], seen = {};
  function keyOf(it) { return it.sku ? ('sku:' + it.sku) : ('name:' + (it.name || it.model || '').trim().toLowerCase()); }
  (oldItems || []).forEach(function(it) {
    var k = keyOf({ sku: it.sku, name: it.model });
    seen[k] = { name: it.model || it.sku, oldQty: Number(it.qty) || 0, oldPrice: Number(it.unitPrice) || 0, newQty: null, newPrice: null };
  });
  newItems.forEach(function(it) {
    var k = keyOf({ sku: it.sku, name: it.name });
    if (!seen[k]) seen[k] = { name: it.name, oldQty: null, oldPrice: null, newQty: null, newPrice: null };
    seen[k].newQty = Number(it.qty) || 0;
    seen[k].newPrice = Number(it.unitPrice) || 0;
    seen[k].name = it.name || seen[k].name;
  });
  Object.keys(seen).forEach(function(k) { rows.push(seen[k]); });
  return rows;
}

function _pdfpoRenderConfirm() {
  var st = _pdfpoState;
  if (!st) return;
  var parsed = st.parsed;
  var html = '<div class="hint" style="margin-bottom:10px">ตรวจสอบ/แก้ไขก่อนสร้าง/อัปเดต SO — ยังไม่บันทึกอะไรจนกว่าจะกดยืนยันด้านล่างสุด' +
    (parsed.isOcr ? ' · 🔎 ไฟล์นี้อ่านด้วย OCR (ไม่มี text layer) ความแม่นยำต่ำกว่าปกติ โดยเฉพาะข้อความภาษาไทย ตรวจให้ละเอียด' : '') + '</div>';

  // ---- Dealer ----
  html += '<div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:10px">';
  html += '<div style="font-size:12px;color:var(--text2);margin-bottom:4px">🏢 Dealer (จากเลขผู้เสียภาษี ' + sanitize(parsed.taxId || '-') + ')</div>';
  var dealerNow = st.dealerId ? ST.getOne('dealers', st.dealerId) : null;
  if (dealerNow && st.dealerCertain) {
    html += '<div style="font-weight:600">✅ ' + sanitize(dealerNow.name) +
      (st.dealerLearned ? ' <span style="font-size:10px;font-weight:400;color:#2563eb">🧠 จำจากครั้งก่อน</span>' : '') + '</div>';
    if (st.dealerLearned) {
      html += '<button class="btn bo bsm" style="font-size:10px;padding:2px 8px;margin-top:4px" onclick="_pdfpoForceDealerPicker()">เปลี่ยน Dealer</button>';
    }
  } else {
    html += '<div style="color:#b45309;font-size:12px;margin-bottom:6px">⚠️ ' + (dealerNow ? 'จับคู่แบบไม่ชัดเจน (ชื่อใกล้เคียง "' + sanitize(parsed.dealerName || '') + '")' : 'ไม่พบ Dealer ที่ตรงกับเลขผู้เสียภาษี/ชื่อนี้') + ' — กรุณายืนยัน/เลือก Dealer ที่ถูกต้องก่อนดำเนินการต่อ</div>';
    var dealersAll = ST.getAll('dealers');
    html += '<select class="inp" onchange="_pdfpoDealerPick(this.value)"><option value="">-- เลือก Dealer --</option>' +
      dealersAll.map(function(d) { return '<option value="' + sanitize(d.id) + '"' + (d.id === st.dealerId ? ' selected' : '') + '>' + sanitize(d.name) + '</option>'; }).join('') + '</select>';
  }
  html += '</div>';

  // ---- PO No. / ตรวจ REV ซ้ำ ----
  html += '<div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:10px">';
  html += '<div style="display:flex;gap:8px;margin-bottom:6px">';
  html += '<div style="flex:1"><label class="lbl">เลขที่ PO ลูกค้า</label><input class="inp" value="' + sanitize(parsed.poNo || '') + '" onchange="_pdfpoFieldChanged(\'poNo\',this.value)"></div>';
  html += '<div style="flex:1"><label class="lbl">วันที่ PO</label><input class="inp" value="' + sanitize(parsed.poDate || '') + '" onchange="_pdfpoFieldChanged(\'poDate\',this.value)"></div>';
  html += '</div>';

  if (st.candidates.length) {
    html += '<div class="hint" style="margin-bottom:6px">พบ SO เดิมของ Dealer นี้ที่เลขที่ PO ตรง/ใกล้เคียงกัน — เลือกว่าจะเชื่อมกับ SO เดิม (อัปเดตเป็นฉบับแก้ไข) หรือสร้างใหม่แยกต่างหาก:</div>';
    html += '<select class="inp" onchange="_pdfpoRevTargetChanged(this.value)">';
    html += '<option value="">-- ไม่เชื่อม สร้าง SO ใหม่แยกต่างหาก --</option>';
    st.candidates.forEach(function(c) {
      var sel = (c.so.id === st.revTargetSoId) ? ' selected' : '';
      html += '<option value="' + sanitize(c.so.id) + '"' + sel + '>' + sanitize(c.so.soNumber || c.so.id) + ' (PO เดิม: ' + sanitize(c.so.customerPO || '-') + (c.reason === 'exact' ? ', ตรงเป๊ะ' : ', ใกล้เคียง') + ')</option>';
    });
    html += '</select>';
    if (st.revTargetSoId) {
      var targetSo = ST.getOne('salesOrders', st.revTargetSoId);
      if (targetSo) {
        html += '<div class="hint" style="margin:8px 0 4px">รายการที่เปลี่ยนไปจาก SO เดิม ' + sanitize(targetSo.soNumber || '') + ':</div>';
        var diff = _pdfpoDiffItems(targetSo.items, st.items);
        html += '<table style="width:100%;border-collapse:collapse;font-size:11.5px"><tr style="color:var(--text2)"><th style="text-align:left;padding:3px">สินค้า</th><th style="text-align:right;padding:3px">จำนวนเดิม</th><th style="text-align:right;padding:3px">จำนวนใหม่</th><th style="text-align:right;padding:3px">ราคาใหม่</th></tr>';
        diff.forEach(function(r) {
          var qtyChanged = r.oldQty !== r.newQty;
          html += '<tr>' +
            '<td style="padding:3px">' + sanitize(r.name || '') + '</td>' +
            '<td style="padding:3px;text-align:right' + (qtyChanged ? ';color:#f87171;text-decoration:line-through' : '') + '">' + (r.oldQty == null ? '—' : r.oldQty) + '</td>' +
            '<td style="padding:3px;text-align:right' + (qtyChanged ? ';color:#34d399;font-weight:700' : '') + '">' + (r.newQty == null ? '— (ตัดออก)' : r.newQty) + '</td>' +
            '<td style="padding:3px;text-align:right">' + (r.newPrice == null ? '-' : fmtMoney(r.newPrice)) + '</td>' +
            '</tr>';
        });
        html += '</table>';
        html += '<div class="hint" style="margin-top:6px">กดยืนยันจะอัปเดตเลขที่ PO ของ SO นี้เป็นฉบับล่าสุด แล้วเปิดหน้าแก้ไขรายการสินค้า พรีฟิลด้วยรายการข้างบนให้ — ยังต้องกด "บันทึกรายการสินค้า" เองอีกครั้งในหน้านั้นเพื่อยืนยันจริง ไม่เขียนทับอัตโนมัติ</div>';
      }
    }
  }
  html += '</div>';

  // ---- โครงการ/เครดิต/PR ----
  html += '<div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:10px">';
  html += '<div style="display:flex;gap:8px;flex-wrap:wrap">';
  html += '<div style="flex:1;min-width:140px"><label class="lbl">รหัส/เลขที่โครงการ</label><input class="inp" value="' + sanitize(parsed.projectCode || '') + '" onchange="_pdfpoFieldChanged(\'projectCode\',this.value)"></div>';
  html += '<div style="flex:1;min-width:100px"><label class="lbl">เครดิต (วัน)</label><input class="inp" type="number" value="' + (parsed.creditDays != null ? parsed.creditDays : '') + '" onchange="_pdfpoFieldChanged(\'creditDays\',this.value)"></div>';
  html += '</div>';
  html += '<div style="margin-top:8px"><label class="lbl">หมายเหตุจากไฟล์ (เช่นช่วงต้องการสินค้า/กำหนดส่ง — เก็บเป็นโน้ตใน SO ไม่มีช่องวันครบกำหนดชำระในขั้นตอนนี้)</label><textarea class="inp" rows="2" onchange="_pdfpoFieldChanged(\'notesRaw\',this.value)">' + sanitize(parsed.notesRaw || '') + '</textarea></div>';
  html += '</div>';

  // ---- รายการสินค้า ----
  html += '<div style="font-weight:600;font-size:13px;margin-bottom:6px">📦 รายการสินค้า (' + st.items.length + ' รายการ)</div>';
  st.items.forEach(function(it, idx) {
    var borderColor = !it.matched ? '#b45309' : 'var(--border)';
    html += '<div style="border:1px solid ' + borderColor + ';border-radius:8px;padding:8px;margin-bottom:6px">';
    html += '<div style="font-size:11px;color:var(--text2);margin-bottom:4px"><span style="font-family:monospace">' + sanitize(it.code) + '</span> — ' + sanitize(it.desc) + '</div>';
    html += '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:flex-end">';
    html += '<div style="flex:2;min-width:180px"><label class="lbl">จับคู่สินค้าในระบบ</label>' +
      '<input class="inp" list="pdfpoProductDL" value="' + sanitize(it.name) + '" oninput="_pdfpoItemProductChanged(' + idx + ',this.value)"></div>';
    html += '<div style="width:70px"><label class="lbl">จำนวน</label><input class="inp" type="number" min="1" value="' + it.qty + '" onchange="_pdfpoItemQtyChanged(' + idx + ',this.value)"></div>';
    html += '<div style="width:110px"><label class="lbl">ราคา/หน่วย</label><input class="inp" type="number" step="0.01" value="' + it.unitPrice + '" onchange="_pdfpoItemPriceChanged(' + idx + ',this.value)"></div>';
    html += '</div>';
    if (!it.matched) {
      html += '<div style="margin-top:4px"><span style="font-size:10px;color:#b45309;font-weight:700">⚠️ ไม่พบรหัสนี้ในระบบ — พิมพ์เลือกสินค้าที่ตรงกันด้านบน หรือสร้างใหม่</span> ' +
        '<button class="btn bo bsm" style="font-size:10px;padding:3px 8px" onclick="_pdfpoToggleQuickCreate(' + idx + ')">➕ สร้างสินค้าใหม่</button></div>';
      if (it.showQuickCreate) {
        html += '<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border)">';
        html += '<div style="display:flex;gap:6px;flex-wrap:wrap">';
        html += '<div style="flex:2;min-width:160px"><label class="lbl">ชื่อสินค้า</label><input class="inp" id="pdfpoQcName_' + idx + '" value="' + sanitize(it.desc) + '"></div>';
        html += '<div style="flex:1;min-width:120px"><label class="lbl">SKU/รหัส</label><input class="inp" id="pdfpoQcSku_' + idx + '" value="' + sanitize(it.code) + '"></div>';
        html += '<div style="width:110px"><label class="lbl">ราคา (บาท)</label><input class="inp" type="number" step="0.01" id="pdfpoQcPrice_' + idx + '" value="' + it.unitPrice + '"></div>';
        html += '</div>';
        html += '<button class="btn bg bsm" style="margin-top:6px" onclick="_pdfpoQuickCreateSave(' + idx + ')">✅ สร้างสินค้านี้ และใช้กับรายการนี้</button>';
        html += '</div>';
      }
    } else {
      var skuBadge = it.skuAuto === 'memory' ? ' <span style="font-size:10px;color:#2563eb">🧠 จำจากครั้งก่อน — ตรวจสอบอีกครั้ง</span>' :
        it.skuAuto === 'fuzzy' ? ' <span style="font-size:10px;color:#2563eb">🔍 จับคู่แบบใกล้เคียง — ตรวจสอบอีกครั้ง</span>' : '';
      html += '<div style="margin-top:4px"><span style="font-size:10px;color:#16a34a;font-weight:700">✓ ตรง SKU ในระบบ</span>' + skuBadge + '</div>';
    }
    if (it.qtyAuto) {
      html += '<div style="margin-top:2px"><span style="font-size:10px;color:#2563eb">🧠 ปรับจำนวนจากค่าที่เคยแก้ไว้ก่อนหน้า (OCR อ่านได้ ' + sanitize(String(it.origQty)) + ') — ตรวจสอบอีกครั้ง</span></div>';
    }
    html += '</div>';
  });
  var allProducts = getAllProducts();
  html += '<datalist id="pdfpoProductDL">' + allProducts.map(function(p) {
    return '<option value="' + sanitize(p.name || '') + '">' + sanitize((p.sku ? p.sku + ' — ' : '') + (p.name || '')) + '</option>';
  }).join('') + '</datalist>';

  // ---- ตรวจยอดรวม ----
  var calc = _pdfpoItemsTotal(st);
  html += '<div style="border:1px solid var(--border);border-radius:8px;padding:10px;margin:10px 0">';
  html += '<div style="font-size:12px;font-weight:600;margin-bottom:6px">🧮 ตรวจยอดรวม</div>';
  html += '<div style="font-size:12px;display:flex;justify-content:space-between"><span>รวมเป็นเงิน (คำนวณจากรายการ)</span><span>฿' + fmtMoney(calc) + '</span></div>';
  if (parsed.subtotal != null) {
    var ok = Math.abs(calc - parsed.subtotal) < 1;
    html += '<div style="font-size:11px;color:' + (ok ? '#16a34a' : '#b45309') + '">' + (ok ? '✅ ตรงกับ "รวมเป็นเงิน" ในไฟล์ (฿' + fmtMoney(parsed.subtotal) + ')' : '⚠️ ไม่ตรงกับ "รวมเป็นเงิน" ในไฟล์ (฿' + fmtMoney(parsed.subtotal) + ') — ตรวจรายการ/ราคาอีกครั้ง') + '</div>';
  }
  if (parsed.grandTotal != null) html += '<div style="font-size:11px;color:var(--text2);margin-top:4px">จำนวนเงินรวมทั้งสิ้นในไฟล์ (รวม VAT): ฿' + fmtMoney(parsed.grandTotal) + '</div>';
  html += '</div>';

  if (parsed.isOcr) {
    html += '<details style="margin-bottom:10px"><summary style="cursor:pointer;font-size:11px;color:var(--text2)">ดูข้อความดิบที่ OCR อ่านได้ (เผื่อต้องเทียบ/แก้ค่าด้านบน)</summary>' +
      '<pre style="white-space:pre-wrap;font-size:10.5px;color:var(--text2);background:var(--bg2);border-radius:6px;padding:8px;margin-top:6px;max-height:160px;overflow:auto">' + sanitize(parsed.rawPreview || '') + '</pre></details>';
  }

  var btnLabel = st.revTargetSoId ?
    '🔄 ยืนยัน → อัปเดต SO เดิม (' + sanitize((ST.getOne('salesOrders', st.revTargetSoId) || {}).soNumber || '') + ')' :
    '✅ ยืนยัน → สร้างใบเสนอราคา + เปิดฟอร์มสร้าง SO ใหม่';
  html += '<button class="btn bp btn-full" onclick="_pdfpoConfirmAndCreate()">' + btnLabel + '</button>';

  openM('🔎 ตรวจสอบ PO ลูกค้าก่อนนำเข้า — ' + sanitize(st.fileName || ''), html);
}

function _pdfpoDealerPick(dealerId) {
  _pdfpoState.dealerId = dealerId;
  _pdfpoState.dealerCertain = !!dealerId;
  _pdfpoState.dealerLearned = false;
  if (dealerId) _pdfpoRememberDealerMatch(_pdfpoState.parsed, dealerId);
  var dealer = dealerId ? ST.getOne('dealers', dealerId) : null;
  _pdfpoState.candidates = (dealer && typeof _pdfiFindCandidateSOs === 'function') ? _pdfiFindCandidateSOs(dealer, _pdfpoState.parsed.poNo) : [];
  var exact = _pdfpoState.candidates.filter(function(c) { return c.reason === 'exact'; });
  _pdfpoState.revTargetSoId = exact.length === 1 ? exact[0].so.id : '';
  _pdfpoRenderConfirm();
}

function _pdfpoForceDealerPicker() {
  _pdfpoState.dealerCertain = false;
  _pdfpoState.dealerLearned = false;
  _pdfpoRenderConfirm();
}

function _pdfpoRevTargetChanged(soId) {
  _pdfpoState.revTargetSoId = soId || '';
  _pdfpoRenderConfirm();
}

function _pdfpoFieldChanged(field, value) {
  if (field === 'creditDays') { _pdfpoState.parsed.creditDays = value ? (parseInt(value, 10) || null) : null; return; }
  _pdfpoState.parsed[field] = value;
}

function _pdfpoItemProductChanged(idx, text) {
  var it = _pdfpoState.items[idx];
  var prod = (typeof _pipeResolveProduct === 'function') ? _pipeResolveProduct(text) : null;
  if (prod) {
    it.sku = prod.sku || ''; it.name = prod.name; it.matched = true; it.skuAuto = '';
    if (_pdfpoState.dealerId && it.origCode && it.sku) _pdfpoRememberSkuCorrection(_pdfpoState.dealerId, it.origCode, it.sku);
  } else { it.sku = ''; it.name = text; it.matched = false; it.skuAuto = ''; }
  _pdfpoRenderConfirm();
}
function _pdfpoItemQtyChanged(idx, val) {
  var it = _pdfpoState.items[idx];
  var newQty = Math.max(1, Math.round(Number(val) || 1));
  it.qty = newQty; it.qtyAuto = false;
  if (_pdfpoState.dealerId && it.origCode && it.origQty != null) _pdfpoRememberQtyCorrection(_pdfpoState.dealerId, it.origCode, it.origQty, newQty);
  _pdfpoRenderConfirm();
}
function _pdfpoItemPriceChanged(idx, val) { _pdfpoState.items[idx].unitPrice = Number(val) || 0; _pdfpoRenderConfirm(); }
function _pdfpoToggleQuickCreate(idx) { _pdfpoState.items[idx].showQuickCreate = !_pdfpoState.items[idx].showQuickCreate; _pdfpoRenderConfirm(); }

function _pdfpoQuickCreateSave(idx) {
  var nameEl = document.getElementById('pdfpoQcName_' + idx);
  var skuEl = document.getElementById('pdfpoQcSku_' + idx);
  var priceEl = document.getElementById('pdfpoQcPrice_' + idx);
  var name = nameEl ? nameEl.value.trim() : '';
  if (!name) { toast('กรุณาใส่ชื่อสินค้า'); return; }
  var sku = skuEl ? skuEl.value.trim() : '';
  var price = priceEl ? (parseFloat(priceEl.value) || 0) : 0;
  var newProd = addProduct({ name: name, sku: sku, price: price, rrpExVat: price, typePrices: { S: price, A: price, B: price, Other: price } });
  if (typeof syncItemToFirebase === 'function') syncItemToFirebase('products', newProd);
  var it = _pdfpoState.items[idx];
  it.sku = newProd.sku || ''; it.name = newProd.name; it.matched = true; it.showQuickCreate = false; it.skuAuto = '';
  if (_pdfpoState.dealerId && it.origCode && it.sku) _pdfpoRememberSkuCorrection(_pdfpoState.dealerId, it.origCode, it.sku);
  toast('✅ เพิ่มสินค้า "' + name + '" แล้ว');
  _pdfpoRenderConfirm();
}

// ---------------------------------------------------------------- ยืนยัน: อัปเดต SO เดิม หรือสร้างใหม่

function _pdfpoBuildNoteText(parsed) {
  var parts = [];
  if (parsed.projectCode) parts.push('รหัสโครงการ: ' + parsed.projectCode);
  if (parsed.creditDays != null) parts.push('เครดิต: ' + parsed.creditDays + ' วัน');
  if (parsed.prNumber) parts.push('PR: ' + parsed.prNumber);
  if (parsed.notesRaw) parts.push(parsed.notesRaw);
  var head = 'นำเข้าจาก PO ลูกค้า ' + (parsed.poNo || '-') + (parsed.poDate ? ' (' + parsed.poDate + ')' : '');
  return [head].concat(parts).join(' · ');
}

function _pdfpoConfirmAndCreate() {
  var st = _pdfpoState;
  if (!st) return;
  if (!st.dealerId) { toast('⚠️ กรุณายืนยัน/เลือก Dealer ก่อน'); return; }
  var unmatched = st.items.filter(function(it) { return !it.matched; });
  if (unmatched.length) { toast('⚠️ ยังมีรายการที่ยังไม่ได้จับคู่สินค้า (' + unmatched.length + ' รายการ) — เลือกสินค้าที่ตรงกัน หรือสร้างสินค้าใหม่ก่อน'); return; }

  var parsed = st.parsed;

  if (st.revTargetSoId) {
    var so = ST.getOne('salesOrders', st.revTargetSoId);
    if (!so) { toast('❌ ไม่พบ SO ที่เลือกไว้'); return; }
    var updated = ST.update('salesOrders', so.id, { customerPO: parsed.poNo || so.customerPO, updatedAt: new Date().toISOString() });
    if (typeof syncItemToFirebase === 'function') syncItemToFirebase('salesOrders', updated);
    closeMForce();
    toast('🔄 อัปเดตเลขที่ PO ของ ' + (so.soNumber || '') + ' เป็น ' + (parsed.poNo || '-') + ' แล้ว — ตรวจ/แก้รายการสินค้าตาม REV ใหม่แล้วกด "บันทึกรายการสินค้า"');
    _pdfpoOpenItemsEditSeeded(so.id, st.items);
    _pdfpoFileIdx++;
    _pdfpoAnnounceQueueRemainder();
    return;
  }

  var dealer = ST.getOne('dealers', st.dealerId);
  var items = st.items.map(function(it) {
    return { sku: it.sku, name: it.name, quantity: it.qty, unitPrice: it.unitPrice, amount: it.unitPrice * it.qty, cashDiscountPercent: 0 };
  });
  var totals = (typeof computeQuoteTotals === 'function') ? computeQuoteTotals(items, [], 0) : null;

  var newQuote = {
    id: 'qt_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
    quoteNo: (typeof getNextQuoteNumber === 'function') ? getNextQuoteNumber() : ('QT-' + Date.now()),
    dealerId: st.dealerId, dealerName: dealer ? dealer.name : parsed.dealerName,
    dealerLevel: (dealer && dealer.level) || 'B', levelUsed: (dealer && dealer.level) || 'B',
    createdAt: new Date().toISOString(),
    linkType: 'project', pipelineId: '', runrateId: '', projectId: '',
    validFrom: parsed.poDateIso || _td(),
    validTo: addD(parsed.poDateIso || _td(), 30),
    paymentTerm: parsed.creditDays != null ? ('เครดิต ' + parsed.creditDays + ' วัน') : ((dealer && dealer.creditTerm) || ''),
    quotedBy: '',
    poNo: parsed.poNo || '',
    items: items,
    grossTotal: totals ? totals.grossTotal : 0,
    discountPercent: 0, discountAmount: 0,
    netAmount: totals ? totals.netAmount : 0,
    vatPercent: 7, vatAmount: totals ? totals.vatAmount : 0,
    totalAmount: totals ? totals.totalAmount : 0,
    remark: _pdfpoBuildNoteText(parsed),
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

  closeMForce();
  toast('📄 สร้างใบเสนอราคา ' + newQuote.quoteNo + ' จาก PO ' + (parsed.poNo || '-') + ' แล้ว — เปิดฟอร์มสร้าง SO ให้');
  createSOFromQuotation(newQuote.id);
  var noteEl = document.getElementById('soN_note');
  if (noteEl) noteEl.value = _pdfpoBuildNoteText(parsed);

  _pdfpoFileIdx++;
  _pdfpoAnnounceQueueRemainder();
}

// เปิดหน้าแก้ไขรายการสินค้าของ SO เดิม (เส้นทางเดียวกับปุ่ม "แก้ไขรายการสินค้า" ปกติ — showSOEditItemsModal/
// saveSOItemsEdit ใน views-so.js) แต่พรีฟิลแถวด้วยรายการจาก PO ฉบับ REV ใหม่แทนรายการเดิมของ SO — ไม่เขียน
// ฟังก์ชันบันทึกเอง ใช้ saveSOItemsEdit ตัวเดิมเป๊ะๆ (อ่านจาก DOM) ผู้ใช้ต้องกด "บันทึกรายการสินค้า" เองเสมอ
function _pdfpoOpenItemsEditSeeded(soId, newItems) {
  var s = ST.getOne('salesOrders', soId);
  if (!s) return;
  var body = '<div style="background:rgba(251,191,36,.12);border:1px solid rgba(251,191,36,.35);border-radius:8px;padding:8px 10px;margin-bottom:10px;font-size:11.5px;color:#b45309">🔄 พรีฟิลรายการตาม PO ฉบับแก้ไข (REV) ใหม่ให้แล้ว — ตรวจสอบ/แก้ไขแล้วกด "บันทึกรายการสินค้า" ด้านล่างเพื่อยืนยันจริง ยังไม่บันทึกอะไรจนกว่าจะกด</div>';
  body += '<input type="hidden" id="soN_dealerId" value="' + sanitize(s.dealerId || '') + '">';
  body += (typeof buildAdminModelDatalist === 'function') ? buildAdminModelDatalist('soItemModelDL') : '';
  body += '<div id="soN_items">';
  newItems.forEach(function(it, idx) { body += _soItemRowHtml(idx, it.name, it.qty, it.unitPrice, it.sku, {}, s); });
  body += '</div><button class="btn bo bsm" onclick="_soAddItemRow()" style="margin:8px 0">+ เพิ่มสินค้า</button>';
  body += '<button class="btn bp btn-full" style="margin-top:6px" onclick="_btnBusy(this, function(){ saveSOItemsEdit(\'' + soId + '\') })">💾 บันทึกรายการสินค้า</button>';
  openM('✏️ แก้ไขรายการสินค้าตาม REV ใหม่ — ' + sanitize(s.soNumber || ''), body);
  _soIC = newItems.length;
}
