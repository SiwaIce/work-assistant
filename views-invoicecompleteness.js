// ================================================================
// เช็คความครบถ้วน PO ลูกค้า → SO → Invoice — ใช้ร่วมกันใน 2 ที่ (ตามที่ผู้ใช้ขอ 2026-12-23):
// 1) PO Tracker (poTrackerMainTab==='completeness', views-potracker.js) — มุมมองรวมทุก Dealer/จัดซื้อ
// 2) เมนู SO (soViewMode==='completeness', views-so.js) — มุมมองฝั่งขาย/ผู้ดูแล SO
// ที่มา: ผู้ใช้เจอปัญหา import invoice PDF แล้วเช็คไม่ได้ว่าครบไหม (เช่น มิ.ย. Invoice 12 ใบ แต่ PO ลูกค้ามีแค่ 9
// ใบ เพราะ PO ถูกแบ่งเปิดหลาย SO/แบ่งส่งหลายรอบ) ดู mockup plans/invoice-completeness-mockup-2026-12-23.html
//
// ไม่สร้างแหล่งข้อมูลใหม่ — อิง soAllShipmentRounds()/_soShipRoundItemsWithPrice() (views-so.js) ที่ Track Invoice
// ใช้อยู่แล้ว กรองตามเดือนของ "วันที่ Invoice" (invoiceDate ถ้ามี ไม่งั้น fallback วันที่บันทึกรอบ) + ชื่อ Dealer
// (ใช้ dealerName string เหมือนตัวกรอง poTrackerDealerFlt เดิม ไม่ใช้ dealerId)
// ================================================================

function _icInPeriod(dateStr, period) {
  if (!period) return true;
  return (dateStr || '').slice(0, 7) === period;
}

function soInvoiceCompletenessData(period, dealerName) {
  var allSOs = ST.getAll('salesOrders');
  var soMap = {};
  allSOs.forEach(function(s) { soMap[s.id] = s; });
  var allRounds = (typeof soAllShipmentRounds === 'function') ? soAllShipmentRounds() : [];

  var roundsBySo = {};
  allRounds.forEach(function(r) { (roundsBySo[r.soId] = roundsBySo[r.soId] || []).push(r); });

  // รอบที่มีเลข Invoice ตรงช่วง/Dealer ที่เลือก — group ข้าม SO ตามเลข Invoice เดียวกัน (เหมือน soGroupShipmentsByInvoice แต่กรองก่อน)
  var invRoundsFiltered = allRounds.filter(function(r) {
    if (!r.invoiceNumber) return false;
    if (dealerName && r.dealerName !== dealerName) return false;
    return _icInPeriod(r.invoiceDate || r.date, period);
  });
  var byInv = {};
  invRoundsFiltered.forEach(function(r) {
    var g = byInv[r.invoiceNumber] = byInv[r.invoiceNumber] || { invoiceNumber: r.invoiceNumber, invoiceDate: '', rounds: [] };
    if (r.invoiceDate && (!g.invoiceDate || r.invoiceDate < g.invoiceDate)) g.invoiceDate = r.invoiceDate;
    g.rounds.push(r);
  });
  var invoiceGroups = Object.keys(byInv).map(function(k) { return byInv[k]; })
    .sort(function(a, b) { return (a.invoiceDate || '').localeCompare(b.invoiceDate || ''); });

  // จัดเป็นต้นไม้ PO ลูกค้า -> SO -> Invoice (ข้าม SO ได้ถ้าหลาย SO ใช้เลข Invoice เดียวกัน) — SO ที่ไม่มี customerPO แยกไปกอง noPoGroups
  var poMapTmp = {};
  var noPoGroups = [];
  invoiceGroups.forEach(function(g) {
    var soIdsInGroup = {};
    g.rounds.forEach(function(r) { soIdsInGroup[r.soId] = true; });
    Object.keys(soIdsInGroup).forEach(function(soId) {
      var so = soMap[soId];
      if (!so) return;
      if (so.customerPO) {
        var p = poMapTmp[so.customerPO] = poMapTmp[so.customerPO] || { poNumber: so.customerPO, dealerName: so.dealerName, soMapTmp: {} };
        var se = p.soMapTmp[soId] = p.soMapTmp[soId] || { soId: soId, soNumber: so.soNumber, status: so.status, invoiceGroups: [] };
        se.invoiceGroups.push(g);
      } else {
        noPoGroups.push({ invoiceNumber: g.invoiceNumber, invoiceDate: g.invoiceDate, soId: soId, soNumber: so.soNumber, dealerName: so.dealerName });
      }
    });
  });
  var pos = Object.keys(poMapTmp).map(function(k) {
    var p = poMapTmp[k];
    p.sos = Object.keys(p.soMapTmp).map(function(sid) { return p.soMapTmp[sid]; });
    delete p.soMapTmp;
    return p;
  }).sort(function(a, b) { return (a.poNumber || '').localeCompare(b.poNumber || ''); });

  // SO ที่ยังไม่มี Invoice เลย (ไม่อิงช่วงเดือน เพราะไม่มีวันที่ Invoice ให้กรอง — ดูทั้งระบบ/Dealer ที่เลือก)
  // จัดป้ายตามสถานะจริงของ SO กันปนกันระหว่าง "ปกติยังไม่ถึงรอบ" กับ "ต้องตามจริงๆ" ตามที่ผู้ใช้ขอ (รวมทั้งหมดแต่แยกป้าย)
  var pendingSOs = allSOs.filter(function(s) {
    if (dealerName && s.dealerName !== dealerName) return false;
    var rounds = roundsBySo[s.id] || [];
    return !rounds.some(function(r) { return r.invoiceNumber; });
  }).map(function(s) {
    var rounds = roundsBySo[s.id] || [];
    var tag;
    if (rounds.length > 0) {
      tag = { key: 'shipped_no_invoice', level: 'warn', label: '⚠️ ส่งของแล้ว (มี DO) รอออก Invoice' };
    } else if (['shipped', 'invoiced', 'closed'].indexOf(s.status) !== -1) {
      tag = { key: 'done_status_no_round', level: 'bad', label: '🔴 สถานะไปถึง "ส่งแล้ว/ปิด" แต่ไม่มีรอบส่งมอบเลย' };
    } else {
      tag = { key: 'not_due', level: 'neutral', label: 'ปกติ · ยังไม่ถึงรอบส่ง' };
    }
    return { soId: s.id, soNumber: s.soNumber, customerPO: s.customerPO, dealerName: s.dealerName, status: s.status, roundCount: rounds.length, tag: tag };
  }).sort(function(a, b) {
    var order = { bad: 0, warn: 1, neutral: 2 };
    return (order[a.tag.level] - order[b.tag.level]) || (a.soNumber || '').localeCompare(b.soNumber || '');
  });

  var soIdSet = {};
  pos.forEach(function(p) { p.sos.forEach(function(se) { soIdSet[se.soId] = true; }); });
  noPoGroups.forEach(function(x) { soIdSet[x.soId] = true; });

  return {
    period: period, dealerName: dealerName,
    pos: pos, noPoGroups: noPoGroups, pendingSOs: pendingSOs,
    stats: {
      poCount: pos.length,
      soCount: Object.keys(soIdSet).length,
      invoiceCount: invoiceGroups.length,
      pendingWarnCount: pendingSOs.filter(function(x) { return x.tag.level === 'warn'; }).length,
      pendingBadCount: pendingSOs.filter(function(x) { return x.tag.level === 'bad'; }).length,
      pendingNeutralCount: pendingSOs.filter(function(x) { return x.tag.level === 'neutral'; }).length,
      noPoCount: noPoGroups.length
    }
  };
}

// เทียบเลข Invoice ที่ผู้ใช้แปะมา (เช่นจากฝ่ายบัญชี/ไฟล์ PDF ที่ import) กับเลขที่อยู่ในข้อมูล (data จาก soInvoiceCompletenessData ชุดเดียวกัน)
function soInvoiceCompletenessDiff(data, pastedText) {
  var wanted = (pastedText || '').split(/[\n,]+/).map(function(s) { return s.trim(); }).filter(Boolean);
  var haveSet = {};
  data.pos.forEach(function(p) { p.sos.forEach(function(se) { se.invoiceGroups.forEach(function(g) { haveSet[g.invoiceNumber] = true; }); }); });
  data.noPoGroups.forEach(function(x) { haveSet[x.invoiceNumber] = true; });
  var wantedSet = {};
  wanted.forEach(function(w) { wantedSet[w] = true; });
  var missing = wanted.filter(function(w) { return !haveSet[w]; });
  var extra = Object.keys(haveSet).filter(function(h) { return !wantedSet[h]; });
  return { missing: missing, extra: extra };
}

function _icStatTile(n, l, cls) {
  return '<div class="' + (cls || 'stat-neutral') + '" style="border-radius:10px;padding:12px;text-align:center">' +
    '<div style="font-size:20px;font-weight:700">' + n + '</div><div style="font-size:11px;opacity:.85;margin-top:2px">' + sanitize(l) + '</div></div>';
}

// ids ที่ dynamic ทั้งหมด (textarea/ผลลัพธ์) ขึ้นกับ idPrefix กัน id ชนกันตอนฝังในสองหน้า (PO Tracker='pt', เมนู SO='sol')
function _icBodyHtml(data, idPrefix) {
  var s = data.stats;
  var html = '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-bottom:10px">';
  html += _icStatTile(s.poCount, 'PO ลูกค้า', 'stat-info');
  html += _icStatTile(s.soCount, 'SO', 'stat-info');
  html += _icStatTile(s.invoiceCount, 'Invoice', 'stat-info');
  html += _icStatTile(s.pendingWarnCount, '⚠️ ส่งแล้ว รอ Invoice', 'stat-warn');
  html += _icStatTile(s.pendingBadCount, '🔴 ผิดปกติ', 'stat-bad');
  html += _icStatTile(s.noPoCount, '⚠️ Invoice ไม่มี PO', 'stat-bad');
  html += '</div>';

  if (s.invoiceCount !== s.poCount) {
    html += '<div class="hint" style="margin-bottom:10px">📝 Invoice (' + s.invoiceCount + ') ' + (s.invoiceCount > s.poCount ? 'มากกว่า' : 'น้อยกว่า') +
      ' PO (' + s.poCount + ') ของช่วงนี้ — ปกติถ้า PO ถูกแบ่งเป็นหลาย SO หรือ 1 SO แบ่งส่งหลายรอบ ไล่ดูแต่ละ PO ด้านล่างเพื่อตรวจว่าจำนวน SO/Invoice ของมันสมเหตุสมผล</div>';
  }

  html += '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">';
  html += '<thead><tr style="text-align:left;background:var(--bg2)">' +
    '<th style="padding:6px 10px;color:var(--text2)">PO ลูกค้า / SO / Invoice</th>' +
    '<th style="padding:6px 10px;color:var(--text2)">Dealer</th>' +
    '<th style="padding:6px 10px;color:var(--text2)">วันที่ Invoice</th>' +
    '<th style="padding:6px 10px;color:var(--text2)">DO</th>' +
    '<th style="padding:6px 10px;color:var(--text2);text-align:right">มูลค่า</th></tr></thead><tbody>';

  if (!data.pos.length && !data.noPoGroups.length) {
    html += '<tr><td colspan="5" class="hint" style="text-align:center;padding:14px;border-top:1px solid var(--border)">ไม่มี Invoice ในช่วงที่เลือก</td></tr>';
  }

  data.pos.forEach(function(p) {
    html += '<tr style="background:var(--bg2);border-top:1px solid var(--border)">' +
      '<td style="padding:6px 10px;font-weight:700">📄 PO ' + sanitize(p.poNumber) + '</td>' +
      '<td style="padding:6px 10px">' + sanitize(p.dealerName || '-') + '</td>' +
      '<td colspan="2" style="padding:6px 10px" class="hint">' + p.sos.length + ' SO</td><td></td></tr>';
    p.sos.forEach(function(se) {
      html += '<tr style="border-top:1px solid var(--border)">' +
        '<td style="padding:6px 10px 6px 26px">📋 <a href="#" onclick="go(\'soDetail\',{soId:\'' + se.soId + '\'});return false" style="color:var(--accent)">' + sanitize(se.soNumber || '-') + '</a></td>' +
        '<td></td><td colspan="2" class="hint" style="padding:6px 10px">' + se.invoiceGroups.length + ' Invoice</td><td></td></tr>';
      se.invoiceGroups.forEach(function(g) {
        var total = 0;
        var doSet = {};
        g.rounds.forEach(function(r) {
          (typeof _soShipRoundItemsWithPrice === 'function' ? _soShipRoundItemsWithPrice(r) : []).forEach(function(it) { total += it.total; });
          if (r.doNumber) doSet[r.doNumber] = true;
        });
        html += '<tr style="border-top:1px solid var(--border)">' +
          '<td style="padding:6px 10px 6px 48px">🧾 ' + sanitize(g.invoiceNumber) + '</td>' +
          '<td></td>' +
          '<td style="padding:6px 10px">' + (g.invoiceDate ? fD(g.invoiceDate) : '-') + '</td>' +
          '<td style="padding:6px 10px">' + (Object.keys(doSet).join(', ') || '-') + '</td>' +
          '<td style="padding:6px 10px;text-align:right">' + fmtMoney(total) + '</td></tr>';
      });
    });
  });

  if (data.noPoGroups.length) {
    html += '<tr style="border-top:1px solid var(--border)"><td colspan="5" style="padding:6px 10px;font-weight:700;color:#fca5a5">⚠️ Invoice ที่ SO ไม่มี PO ลูกค้าอ้างอิง</td></tr>';
    data.noPoGroups.forEach(function(x) {
      html += '<tr style="border-top:1px solid var(--border);background:rgba(239,68,68,.08)">' +
        '<td style="padding:6px 10px 6px 26px">🧾 ' + sanitize(x.invoiceNumber) + '</td>' +
        '<td style="padding:6px 10px">' + sanitize(x.dealerName || '-') + '</td>' +
        '<td style="padding:6px 10px">' + (x.invoiceDate ? fD(x.invoiceDate) : '-') + '</td>' +
        '<td colspan="2" style="padding:6px 10px"><a href="#" onclick="go(\'soDetail\',{soId:\'' + x.soId + '\'});return false" style="color:var(--accent)">เปิด SO ' + sanitize(x.soNumber || '-') + ' →</a></td></tr>';
    });
  }
  html += '</tbody></table></div>';

  html += '<div style="margin-top:16px">';
  html += '<div style="font-weight:600;margin-bottom:6px">🚩 SO ที่ยังไม่มี Invoice (' + data.pendingSOs.length + ')</div>';
  if (!data.pendingSOs.length) {
    html += '<div class="hint">ไม่มี — ทุก SO (ตามตัวกรองที่เลือก) มี Invoice แล้ว</div>';
  } else {
    html += '<div class="hint" style="margin-bottom:6px">รวมทุก SO ที่ยังไม่มี Invoice ไว้ทั้งหมด แยกป้ายให้รู้ว่าอันไหนปกติ อันไหนควรตามจริง (ไม่ผูกกับเดือนที่เลือกด้านบน เพราะยังไม่มีวันที่ Invoice ให้กรอง)</div>';
    html += '<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:12px">';
    html += '<thead><tr style="text-align:left;background:var(--bg2)"><th style="padding:6px 10px;color:var(--text2)">SO</th><th style="padding:6px 10px;color:var(--text2)">PO ลูกค้า</th><th style="padding:6px 10px;color:var(--text2)">Dealer</th><th style="padding:6px 10px;color:var(--text2)">สถานะ</th><th style="padding:6px 10px;color:var(--text2)">หมายเหตุ</th><th></th></tr></thead><tbody>';
    data.pendingSOs.forEach(function(x) {
      var tagBg = x.tag.level === 'bad' ? 'rgba(239,68,68,.15);color:#fca5a5' : (x.tag.level === 'warn' ? 'rgba(245,158,11,.15);color:#fcd34d' : 'rgba(148,163,184,.15);color:#cbd5e1');
      html += '<tr style="border-top:1px solid var(--border)">' +
        '<td style="padding:6px 10px">' + sanitize(x.soNumber || '-') + '</td>' +
        '<td style="padding:6px 10px">' + sanitize(x.customerPO || '-') + '</td>' +
        '<td style="padding:6px 10px">' + sanitize(x.dealerName || '-') + '</td>' +
        '<td style="padding:6px 10px">' + ((SO_STATUS[x.status] || {}).label || x.status || '-') + '</td>' +
        '<td style="padding:6px 10px"><span style="display:inline-block;font-size:10.5px;padding:1px 7px;border-radius:99px;background:' + tagBg + '">' + x.tag.label + '</span></td>' +
        '<td style="padding:6px 10px"><a href="#" onclick="go(\'soDetail\',{soId:\'' + x.soId + '\'});return false" style="color:var(--accent)">เปิด →</a></td></tr>';
    });
    html += '</tbody></table></div>';
  }
  html += '</div>';

  html += '<div style="margin-top:16px">';
  html += '<div style="font-weight:600;margin-bottom:6px">📋 เช็คกับรายการ Invoice จริง</div>';
  html += '<div class="hint" style="margin-bottom:6px">แปะเลข Invoice ที่ควรจะมีทั้งหมดของช่วงนี้ (เช่นจากฝ่ายบัญชี หรือไฟล์ PDF ที่ import มา) บรรทัดละ 1 เลข แล้วกดเทียบ</div>';
  html += '<textarea id="' + idPrefix + 'ComplDiffInput" style="width:100%;min-height:70px;background:var(--bg2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:8px;font-size:12px;font-family:\'Courier New\',monospace"></textarea>';
  html += '<button class="btn bp" style="margin-top:6px" onclick="icRunDiff(\'' + idPrefix + '\')">🔍 เทียบรายการ</button>';
  html += '<div id="' + idPrefix + 'ComplDiffResult" style="margin-top:8px"></div>';
  html += '</div>';

  return html;
}

function _icDiffCard(title, items, color) {
  return '<div style="border:1px solid ' + color + ';border-radius:8px;padding:10px">' +
    '<div style="font-weight:600;margin-bottom:4px">' + title + ' (' + items.length + ')</div>' +
    (items.length ? '<ul style="margin:0;padding-left:18px;font-size:12px">' + items.map(function(x) { return '<li>' + sanitize(x) + '</li>'; }).join('') + '</ul>' : '<div class="hint">ไม่มี</div>') +
    '</div>';
}

// เรียกตอนกด "เทียบรายการ" — idPrefix 'pt' อ่านตัวกรองของ PO Tracker, 'sol' อ่านตัวกรองของเมนู SO
function icRunDiff(idPrefix) {
  var ta = document.getElementById(idPrefix + 'ComplDiffInput');
  var out = document.getElementById(idPrefix + 'ComplDiffResult');
  if (!ta || !out) return;
  var period, dealerName;
  if (idPrefix === 'pt') { period = poTrackerCompletenessMonth; dealerName = poTrackerDealerFlt; }
  else { period = soComplMonth; dealerName = soComplDealerFlt; }
  var data = soInvoiceCompletenessData(period, dealerName);
  var diff = soInvoiceCompletenessDiff(data, ta.value);
  out.innerHTML = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
    _icDiffCard('❌ อยู่ในรายการที่แปะ แต่ไม่มีในระบบ', diff.missing, '#ef4444') +
    _icDiffCard('⚠️ มีในระบบ แต่ไม่อยู่ในรายการที่แปะ', diff.extra, '#f59e0b') +
    '</div>';
}

// เดือนที่มี Invoice จริง (จาก invoiceDate) ให้เลือกในตัวกรอง — ใหม่สุดก่อน รวม "ทุกช่วง" เป็นตัวเลือกแรกเสมอ
function _icAvailableMonths() {
  var set = {};
  (typeof soAllShipmentRounds === 'function' ? soAllShipmentRounds() : []).forEach(function(r) {
    if (r.invoiceNumber && r.invoiceDate) set[r.invoiceDate.slice(0, 7)] = true;
  });
  return Object.keys(set).sort().reverse();
}
function _icMonthLabel(ym) {
  var parts = String(ym || '').split('-');
  var mi = parseInt(parts[1], 10) - 1;
  return (THAI_MONTHS_SHORT[mi] || '?') + ' ' + parts[0];
}
