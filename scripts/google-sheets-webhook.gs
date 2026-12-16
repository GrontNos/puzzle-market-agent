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
 * 3. Ô B2 có Dropdown chọn hiển thị "Tất cả bảng (All)" hoặc lọc riêng từng bảng
 *    qua trigger tự động onEdit(e).
 *
 * Hướng dẫn cập nhật Apps Script:
 * 1. Mở Google Sheet -> Extensions -> Apps Script -> thay toàn bộ code bằng file này -> Ctrl+S.
 * 2. Bấm Deploy -> Manage deployments -> biểu tượng bút chì (Edit) -> Version: "New version" -> Deploy.
 *    (Giữ nguyên được URL Webhook cũ trong .env / GitHub Secrets).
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

var SHEET_HEADERS = {
  Top_New: [
    'Date',
    'Store',
    'Country',
    'Title',
    'Developer',
    'Sub-Genre',
    'Release Date',
    'Days Old',
    'Daily Downloads',
    'Rank',
    'Rank Change',
    'URL',
  ],
  Trending: [
    'Date',
    'Store',
    'Country',
    'Title',
    'Sub-Genre',
    'Rising Score',
    'Daily Downloads',
    'Ratings Delta',
    'Rank',
    'Rank Change',
    'URL',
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

    var maxCols = 12;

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

    // Row 2: Interactive Dropdown Filter
    sheet
      .getRange(2, 1)
      .setValue('Chế độ hiển thị:')
      .setBackground('#1E293B')
      .setFontColor('#E2E8F0')
      .setFontWeight('bold')
      .setVerticalAlignment('middle');

    var dropdownCell = sheet.getRange(2, 2);
    var rule = SpreadsheetApp.newDataValidation()
      .requireValueInList(DROPDOWN_OPTIONS, true)
      .setAllowInvalid(false)
      .build();
    dropdownCell
      .setDataValidation(rule)
      .setValue(DROPDOWN_ALL)
      .setBackground('#FFFFFF')
      .setFontColor('#0F172A')
      .setFontWeight('bold')
      .setVerticalAlignment('middle');

    sheet.getRange(2, 3, 1, maxCols - 2).merge();
    sheet
      .getRange(2, 3)
      .setValue('👉 Chọn ở ô B2 để xem tất cả hoặc lọc riêng từng bảng bên dưới')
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
      numericCols: [8, 9, 10, 11],
    });

    // Table 2: Top Game Mới <= 30 Ngày (Royal Blue)
    cursorRow = writeSectionTable_(sheet, cursorRow, maxCols, {
      sectionTitle: SECTION_30D,
      headers: SHEET_HEADERS.Top_New,
      rows: top30d,
      bannerBg: '#1D4ED8',
      headerBg: '#2563EB',
      zebraBg: '#EFF6FF',
      numericCols: [8, 9, 10, 11],
    });

    // Table 3: Top Game Đang Nổi / Trending (Orange)
    cursorRow = writeSectionTable_(sheet, cursorRow, maxCols, {
      sectionTitle: SECTION_TRENDING,
      headers: SHEET_HEADERS.Trending,
      rows: trending,
      bannerBg: '#C2410C',
      headerBg: '#EA580C',
      zebraBg: '#FFF7ED',
      numericCols: [7, 8, 9, 10],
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

    // Set comfortable column widths so tables are readable immediately
    var widths = [110, 105, 78, 230, 175, 145, 115, 90, 125, 80, 105, 220];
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
 * Trigger tự động chạy khi chỉnh sửa ô B2 trên bất kỳ tab "Report (...)" nào
 */
function onEdit(e) {
  if (!e || !e.range) return;
  var sheet = e.range.getSheet();
  var name = sheet.getName();
  if (name.indexOf('Report (') !== 0) return;
  if (e.range.getRow() !== 2 || e.range.getColumn() !== 2) return;

  var selected = String(e.value || e.range.getValue() || DROPDOWN_ALL).trim();
  var lastRow = sheet.getLastRow();
  if (lastRow < 4) return;

  // Luôn hiện lại toàn bộ trước khi lọc
  sheet.showRows(4, lastRow - 3);
  if (!selected || selected === DROPDOWN_ALL) return;

  var sectionPrefixes = [SECTION_7D, SECTION_30D, SECTION_TRENDING, SECTION_AI];
  var colA = sheet.getRange(4, 1, lastRow - 3, 1).getValues();
  var sections = [];

  for (var i = 0; i < colA.length; i++) {
    var cellText = String(colA[i][0] || '');
    for (var s = 0; s < sectionPrefixes.length; s++) {
      if (cellText.indexOf(sectionPrefixes[s]) === 0) {
        if (sections.length > 0) {
          sections[sections.length - 1].endRow = i + 4 - 1;
        }
        sections.push({
          key: sectionPrefixes[s],
          startRow: i + 4,
          endRow: lastRow,
        });
        break;
      }
    }
  }

  for (var k = 0; k < sections.length; k++) {
    var sec = sections[k];
    if (sec.key !== selected) {
      var count = sec.endRow - sec.startRow + 1;
      if (count > 0) {
        sheet.hideRows(sec.startRow, count);
      }
    }
  }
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
    sheet.getRange(headerRow, 1, 2, colCount).setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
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
