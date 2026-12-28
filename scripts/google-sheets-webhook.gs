/**
 * Google Apps Script Webhook cho Puzzle Market Agent
 *
 * Tính năng:
 * 1. Mỗi lần chạy tạo 1 tab báo cáo riêng tên: "Report (DD/MM/YYYY)"
 *    (nếu chạy lại trong ngày sẽ tự đánh số #2, #3... KHÔNG ghi đè tab cũ).
 * 2. Gộp toàn bộ 4 bảng vào cùng 1 sheet, mỗi bảng có bảng màu riêng:
 *    - 🆕 Top Game Mới ≤ 7 Ngày       (Xanh ngọc / Emerald)
 *    - 🚀 Top Game Mới ≤ 30 Ngày      (Xanh dương / Royal Blue)
 *    - 🔥 Top Game Đang Nổi (Trending)(Cam / Orange)
 *    - 🧠 AI Phân Tích Đối Thủ        (Tím / Purple)
 * 3. Row 2 có 2 Dropdown điều khiển qua trigger tự động onEdit(e):
 *    - Ô B2 (Hiển thị): xem Tất cả bảng hoặc lọc riêng từng bảng.
 *    - Ô D2 (Sort by):  Mặc định | Download | Release Date.
 *
 * Hướng dẫn cập nhật Apps Script:
 * 1. Mở Google Sheet -> Extensions -> Apps Script -> dán toàn bộ file này -> Ctrl+S.
 * 2. Bấm Deploy -> Manage deployments -> biểu tượng bút chì (Edit) -> Version: "New version" -> Deploy.
 */

var DROPDOWN_ALL = 'Tất cả bảng (All)';
var SECTION_7D = '🆕 Top Game Mới ≤ 7 Ngày';
var SECTION_30D = '🚀 Top Game Mới ≤ 30 Ngày';
var SECTION_TRENDING = '🔥 Top Game Đang Nổi (Trending)';
var SECTION_AI = '🧠 AI Phân Tích Đối Thủ';

var DROPDOWN_OPTIONS = [
  DROPDOWN_ALL,
  SECTION_7D,
  SECTION_30D,
  SECTION_TRENDING,
  SECTION_AI,
];

var SORT_DEFAULT = 'Mặc định';
var SORT_DOWNLOAD = 'Download';
var SORT_RELEASE_DATE = 'Release Date';
var SORT_OPTIONS = [SORT_DEFAULT, SORT_DOWNLOAD, SORT_RELEASE_DATE];

var SHEET_HEADERS = {
  Top_New: [
    'Date',
    'Store',
    'Country',
    'Title',
    'URL',
    'Developer',
    'Sub-Genre',
    'Release Date',
    'Days Old',
    'Daily Downloads',
    'Rank',
    'Rank Change',
    'Release Note',
  ],
  Trending: [
    'Date',
    'Store',
    'Country',
    'Title',
    'URL',
    'Sub-Genre',
    'Release Date',
    'Rising Score',
    'Daily Downloads',
    'Ratings Delta',
    'Rank',
    'Rank Change',
    'Release Note',
  ],
  AI_Insights: [
    'Date',
    'Store',
    'Title',
    'Sub-Genre',
    'Core Mechanic',
    'Top Praise',
    'Ads Pain',
    'Difficulty Pain',
    'Bugs Pain',
    'UX Pain',
    'Opportunity',
  ],
};

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    var displayDate = formatDisplayDate_(payload.snapshot_date);
    var tabName = buildUniqueTabName_(ss, displayDate);
    var sheet = ss.insertSheet(tabName, 0);

    var top7d = payload.top_new_7d || [];
    var top30d = payload.top_new || [];
    var trending = payload.trending || [];
    var aiInsights = payload.ai_insights || [];
    var summary = payload.summary || {};

    var maxCols = 13;

    // Row 1: Title Banner
    var titleText =
      '🧩 PUZZLE MARKET REPORT (' +
      displayDate +
      ')' +
      buildSummarySuffix_(summary, top7d.length, top30d.length, trending.length, aiInsights.length);

    sheet.getRange(1, 1, 1, maxCols).merge();
    sheet
      .getRange(1, 1)
      .setValue(titleText)
      .setBackground('#0F172A')
      .setFontColor('#F8FAFC')
      .setFontWeight('bold')
      .setFontSize(12)
      .setVerticalAlignment('middle');
    sheet.setRowHeight(1, 36);

    // Row 2: Interactive Controls (B2 = View Filter, D2 = Sort By)
    sheet
      .getRange(2, 1)
      .setValue('Hiển thị:')
      .setBackground('#1E293B')
      .setFontColor('#E2E8F0')
      .setFontWeight('bold')
      .setVerticalAlignment('middle');

    var viewRule = SpreadsheetApp.newDataValidation()
      .requireValueInList(DROPDOWN_OPTIONS, true)
      .setAllowInvalid(false)
      .build();
    sheet
      .getRange(2, 2)
      .setDataValidation(viewRule)
      .setValue(DROPDOWN_ALL)
      .setBackground('#FFFFFF')
      .setFontColor('#0F172A')
      .setFontWeight('bold')
      .setVerticalAlignment('middle');

    sheet
      .getRange(2, 3)
      .setValue('Sort by:')
      .setBackground('#1E293B')
      .setFontColor('#E2E8F0')
      .setFontWeight('bold')
      .setHorizontalAlignment('right')
      .setVerticalAlignment('middle');

    var sortRule = SpreadsheetApp.newDataValidation()
      .requireValueInList(SORT_OPTIONS, true)
      .setAllowInvalid(false)
      .build();
    sheet
      .getRange(2, 4)
      .setDataValidation(sortRule)
      .setValue(SORT_DEFAULT)
      .setBackground('#FFFFFF')
      .setFontColor('#0F172A')
      .setFontWeight('bold')
      .setVerticalAlignment('middle');

    sheet.getRange(2, 5, 1, maxCols - 4).merge();
    sheet
      .getRange(2, 5)
      .setValue('👉 Chọn B2 để lọc bảng • Chọn D2 (Download / Release Date) để sắp xếp')
      .setBackground('#1E293B')
      .setFontColor('#94A3B8')
      .setFontStyle('italic')
      .setVerticalAlignment('middle');
    sheet.setRowHeight(2, 28);

    // Row 3: Spacer
    sheet.setRowHeight(3, 10);
    sheet.setFrozenRows(3);

    var cursorRow = 4;

    // Table 1: Top Game Mới <= 7 Ngày (Emerald)
    cursorRow = writeSectionTable_(sheet, cursorRow, maxCols, {
      sectionTitle: SECTION_7D,
      headers: SHEET_HEADERS.Top_New,
      rows: top7d,
      bannerBg: '#047857',
      headerBg: '#059669',
      zebraBg: '#ECFDF5',
      numericCols: [9, 10, 11, 12],
    });

    // Table 2: Top Game Mới <= 30 Ngày (Royal Blue)
    cursorRow = writeSectionTable_(sheet, cursorRow, maxCols, {
      sectionTitle: SECTION_30D,
      headers: SHEET_HEADERS.Top_New,
      rows: top30d,
      bannerBg: '#1D4ED8',
      headerBg: '#2563EB',
      zebraBg: '#EFF6FF',
      numericCols: [9, 10, 11, 12],
    });

    // Table 3: Top Game Đang Nổi / Trending (Orange)
    cursorRow = writeSectionTable_(sheet, cursorRow, maxCols, {
      sectionTitle: SECTION_TRENDING,
      headers: SHEET_HEADERS.Trending,
      rows: trending,
      bannerBg: '#C2410C',
      headerBg: '#EA580C',
      zebraBg: '#FFF7ED',
      numericCols: [9, 10, 11, 12],
    });

    // Table 4: AI Phân Tích Đối Thủ (Purple)
    cursorRow = writeSectionTable_(sheet, cursorRow, maxCols, {
      sectionTitle: SECTION_AI,
      headers: SHEET_HEADERS.AI_Insights,
      rows: aiInsights,
      bannerBg: '#6D28D9',
      headerBg: '#7C3AED',
      zebraBg: '#F5F3FF',
      numericCols: [],
    });

    // Column widths
    var widths = [110, 105, 85, 230, 200, 175, 145, 115, 95, 125, 95, 105, 220];
    for (var c = 0; c < widths.length; c++) {
      sheet.setColumnWidth(c + 1, widths[c]);
    }

    return ContentService.createTextOutput(
      JSON.stringify({
        ok: true,
        tab: tabName,
        snapshot_date: payload.snapshot_date || '',
        added: {
          top_new_7d: top7d.length,
          top_new: top30d.length,
          trending: trending.length,
          ai_insights: aiInsights.length,
        },
      }),
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) }),
    ).setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * Trigger tự động chạy khi chỉnh sửa B2 (Hiển thị) hoặc D2 (Sort by) trên tab "Report (...)"
 */
function onEdit(e) {
  if (!e || !e.range) return;
  var sheet = e.range.getSheet();
  var name = sheet.getName();
  if (name.indexOf('Report (') !== 0) return;
  if (e.range.getRow() !== 2) return;

  var col = e.range.getColumn();
  if (col !== 2 && col !== 4) return;

  var sections = parseSections_(sheet);
  if (!sections.length) return;

  if (col === 4) {
    var sortBy = String(e.value || e.range.getValue() || SORT_DEFAULT).trim();
    sortAllSections_(sheet, sections, sortBy);
  }

  var viewFilter = String(sheet.getRange(2, 2).getValue() || DROPDOWN_ALL).trim();
  applyViewFilter_(sheet, sections, viewFilter);
}

function parseSections_(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 4) return [];

  var sectionConfigs = [
    { prefix: SECTION_7D, zebraBg: '#ECFDF5', headers: SHEET_HEADERS.Top_New },
    { prefix: SECTION_30D, zebraBg: '#EFF6FF', headers: SHEET_HEADERS.Top_New },
    { prefix: SECTION_TRENDING, zebraBg: '#FFF7ED', headers: SHEET_HEADERS.Trending },
    { prefix: SECTION_AI, zebraBg: '#F5F3FF', headers: SHEET_HEADERS.AI_Insights },
  ];

  var colA = sheet.getRange(4, 1, lastRow - 3, 1).getValues();
  var sections = [];

  for (var i = 0; i < colA.length; i++) {
    var cellText = String(colA[i][0] || '');
    for (var s = 0; s < sectionConfigs.length; s++) {
      if (cellText.indexOf(sectionConfigs[s].prefix) === 0) {
        if (sections.length > 0) {
          sections[sections.length - 1].endRow = i + 4 - 1;
        }
        sections.push({
          key: sectionConfigs[s].prefix,
          zebraBg: sectionConfigs[s].zebraBg,
          colCount: sectionConfigs[s].headers.length,
          bannerRow: i + 4,
          headerRow: i + 5,
          dataStartRow: i + 6,
          endRow: lastRow,
        });
        break;
      }
    }
  }
  return sections;
}

function applyViewFilter_(sheet, sections, selected) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 4) return;

  sheet.showRows(4, lastRow - 3);
  if (!selected || selected === DROPDOWN_ALL) return;

  for (var k = 0; k < sections.length; k++) {
    var sec = sections[k];
    if (sec.key !== selected) {
      var count = sec.endRow - sec.bannerRow + 1;
      if (count > 0) {
        sheet.hideRows(sec.bannerRow, count);
      }
    }
  }
}

function sortAllSections_(sheet, sections, sortBy) {
  for (var s = 0; s < sections.length; s++) {
    var sec = sections[s];
    if (sec.key === SECTION_AI) continue;

    // Exclude trailing blank spacer row
    var dataEndRow = sec.endRow;
    while (dataEndRow >= sec.dataStartRow && String(sheet.getRange(dataEndRow, 1).getValue() || '') === '') {
      dataEndRow--;
    }
    var rowCount = dataEndRow - sec.dataStartRow + 1;
    if (rowCount <= 1) continue;

    var headerRowVals = sheet.getRange(sec.headerRow, 1, 1, sec.colCount).getValues()[0];
    var colIdx = buildHeaderIndexMap_(headerRowVals);
    var dataRange = sheet.getRange(sec.dataStartRow, 1, rowCount, sec.colCount);
    var rows = dataRange.getValues();

    // Skip placeholder empty row
    if (rows.length === 1 && String(rows[0][0] || '').indexOf('Không có dữ liệu') === 0) {
      continue;
    }

    rows.sort(function (a, b) {
      if (sortBy === SORT_DOWNLOAD) {
        var dlA = parseNumberOrNull_(a[colIdx['Daily Downloads']]);
        var dlB = parseNumberOrNull_(b[colIdx['Daily Downloads']]);
        var cmpDl = compareNullableDesc_(dlA, dlB);
        if (cmpDl !== 0) return cmpDl;
        var ratA = parseNumberOrNull_(a[colIdx['Ratings Delta']]);
        var ratB = parseNumberOrNull_(b[colIdx['Ratings Delta']]);
        var cmpRat = compareNullableDesc_(ratA, ratB);
        if (cmpRat !== 0) return cmpRat;
      } else if (sortBy === SORT_RELEASE_DATE) {
        var dtA = parseDateMsOrNull_(a[colIdx['Release Date']]);
        var dtB = parseDateMsOrNull_(b[colIdx['Release Date']]);
        var cmpDt = compareNullableDesc_(dtA, dtB);
        if (cmpDt !== 0) return cmpDt;
      } else {
        // Mặc định: Trending theo Rising Score desc, Top_New theo Daily Downloads desc
        if (colIdx['Rising Score'] !== undefined) {
          var rsA = parseNumberOrNull_(a[colIdx['Rising Score']]);
          var rsB = parseNumberOrNull_(b[colIdx['Rising Score']]);
          var cmpRs = compareNullableDesc_(rsA, rsB);
          if (cmpRs !== 0) return cmpRs;
        } else {
          var defDlA = parseNumberOrNull_(a[colIdx['Daily Downloads']]);
          var defDlB = parseNumberOrNull_(b[colIdx['Daily Downloads']]);
          var cmpDefDl = compareNullableDesc_(defDlA, defDlB);
          if (cmpDefDl !== 0) return cmpDefDl;
        }
      }

      // Tie-breaker: Rank ascending (1, 2, 3...)
      var rA = parseNumberOrNull_(a[colIdx['Rank']]);
      var rB = parseNumberOrNull_(b[colIdx['Rank']]);
      return compareNullableAsc_(rA, rB);
    });

    var backgrounds = [];
    for (var r = 0; r < rows.length; r++) {
      var bg = r % 2 === 1 ? sec.zebraBg : '#FFFFFF';
      var bgRow = [];
      for (var c = 0; c < sec.colCount; c++) {
        bgRow.push(bg);
      }
      backgrounds.push(bgRow);
    }

    dataRange.setValues(rows).setBackgrounds(backgrounds);
  }
}

function buildHeaderIndexMap_(headers) {
  var map = {};
  for (var i = 0; i < headers.length; i++) {
    map[String(headers[i] || '').trim()] = i;
  }
  return map;
}

function parseNumberOrNull_(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return isNaN(val) ? null : val;
  var cleaned = String(val).replace(/,/g, '').trim();
  if (!cleaned) return null;
  var num = Number(cleaned);
  return isNaN(num) ? null : num;
}

function parseDateMsOrNull_(val) {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date) {
    return isNaN(val.getTime()) ? null : val.getTime();
  }
  var str = String(val).trim();
  if (!str) return null;
  var ms = Date.parse(str);
  return isNaN(ms) ? null : ms;
}

function compareNullableDesc_(a, b) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

function compareNullableAsc_(a, b) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

function writeSectionTable_(sheet, startRow, maxCols, cfg) {
  var headers = cfg.headers;
  var rows = cfg.rows || [];
  var colCount = headers.length;

  // 1. Section Banner Row
  var bannerRange = sheet.getRange(startRow, 1, 1, maxCols);
  bannerRange.merge();
  sheet
    .getRange(startRow, 1)
    .setValue(cfg.sectionTitle + ' (' + rows.length + ' dòng)')
    .setBackground(cfg.bannerBg)
    .setFontColor('#FFFFFF')
    .setFontWeight('bold')
    .setFontSize(10.5)
    .setVerticalAlignment('middle');
  sheet.setRowHeight(startRow, 28);

  // 2. Table Header Row
  var headerRow = startRow + 1;
  var headerRange = sheet.getRange(headerRow, 1, 1, colCount);
  headerRange
    .setValues([headers])
    .setBackground(cfg.headerBg)
    .setFontColor('#FFFFFF')
    .setFontWeight('bold')
    .setVerticalAlignment('middle');
  sheet.setRowHeight(headerRow, 24);

  // 3. Data Rows (or clean empty placeholder)
  var nextRow;
  if (rows.length === 0) {
    var emptyRow = headerRow + 1;
    sheet.getRange(emptyRow, 1, 1, colCount).merge();
    sheet
      .getRange(emptyRow, 1)
      .setValue('Không có dữ liệu trong lần quét này.')
      .setBackground(cfg.zebraBg)
      .setFontColor('#64748B')
      .setFontStyle('italic');
    sheet
      .getRange(headerRow, 1, 2, colCount)
      .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
    nextRow = emptyRow + 2;
  } else {
    var values = [];
    var backgrounds = [];
    for (var r = 0; r < rows.length; r++) {
      var rowObj = rows[r];
      var rowArr = [];
      var rowBg = r % 2 === 1 ? cfg.zebraBg : '#FFFFFF';
      var bgArr = [];
      for (var h = 0; h < colCount; h++) {
        var val = rowObj[headers[h]];
        rowArr.push(val === null || val === undefined ? '' : val);
        bgArr.push(rowBg);
      }
      values.push(rowArr);
      backgrounds.push(bgArr);
    }

    var dataStart = headerRow + 1;
    var dataRange = sheet.getRange(dataStart, 1, values.length, colCount);
    dataRange
      .setValues(values)
      .setBackgrounds(backgrounds)
      .setFontColor('#0F172A')
      .setVerticalAlignment('middle')
      .setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);

    // Format integer numeric columns nicely
    for (var n = 0; n < (cfg.numericCols || []).length; n++) {
      var colIdx = cfg.numericCols[n];
      if (colIdx <= colCount) {
        sheet.getRange(dataStart, colIdx, values.length, 1).setNumberFormat('#,##0');
      }
    }

    // Borders for header + data block
    sheet
      .getRange(headerRow, 1, values.length + 1, colCount)
      .setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);

    nextRow = dataStart + values.length + 1;
  }

  // Spacer row height
  sheet.setRowHeight(nextRow - 1, 12);
  return nextRow;
}

function formatDisplayDate_(isoDate) {
  if (isoDate && /^\d{4}-\d{2}-\d{2}$/.test(String(isoDate))) {
    var parts = String(isoDate).split('-');
    return parts[2] + '/' + parts[1] + '/' + parts[0];
  }
  return Utilities.formatDate(new Date(), 'GMT+7', 'dd/MM/yyyy');
}

function buildUniqueTabName_(ss, displayDate) {
  var baseName = 'Report (' + displayDate + ')';
  if (!ss.getSheetByName(baseName)) {
    return baseName;
  }
  var counter = 2;
  while (ss.getSheetByName(baseName + ' #' + counter)) {
    counter++;
  }
  return baseName + ' #' + counter;
}

function buildSummarySuffix_(summary, count7d, count30d, countTrending, countAi) {
  var parts = [];
  if (summary && summary.countries && summary.countries.length) {
    parts.push('Markets: ' + summary.countries.join(', '));
  }
  if (summary && summary.total_apps) {
    parts.push('Tổng apps: ' + summary.total_apps);
  }
  parts.push('≤7d: ' + count7d);
  parts.push('≤30d: ' + count30d);
  parts.push('Trending: ' + countTrending);
  parts.push('AI: ' + countAi);
  return '   |   ' + parts.join(' • ');
}
