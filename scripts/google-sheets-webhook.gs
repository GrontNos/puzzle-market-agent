/**
 * Google Apps Script Webhook cho Puzzle Market Agent
 * Tự động tạo 3 sheet: Top_New, Trending, AI_Insights và ghi nối tiếp dữ liệu mỗi sáng.
 *
 * Hướng dẫn deploy:
 * 1. Mở Google Sheet -> Extensions -> Apps Script -> dán toàn bộ file này.
 * 2. Bấm Deploy -> New deployment -> Web app.
 * 3. Execute as: "Me" | Who has access: "Anyone".
 * 4. Copy URL Web App dán vào GSHEET_WEBHOOK_URL trong file .env.
 */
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

    var addedTopNew = appendRows_(ss, 'Top_New', SHEET_HEADERS.Top_New, payload.top_new || []);
    var addedTrending = appendRows_(ss, 'Trending', SHEET_HEADERS.Trending, payload.trending || []);
    var addedAi = appendRows_(ss, 'AI_Insights', SHEET_HEADERS.AI_Insights, payload.ai_insights || []);

    return ContentService.createTextOutput(
      JSON.stringify({
        ok: true,
        snapshot_date: payload.snapshot_date || '',
        added: {
          Top_New: addedTopNew,
          Trending: addedTrending,
          AI_Insights: addedAi,
        },
      }),
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) }),
    ).setMimeType(ContentService.MimeType.JSON);
  }
}

function appendRows_(ss, sheetName, defaultHeaders, rows) {
  if (!rows || !rows.length) return 0;

  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }

  var headers = defaultHeaders && defaultHeaders.length ? defaultHeaders : Object.keys(rows[0]);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }

  var values = rows.map(function (row) {
    return headers.map(function (h) {
      var v = row[h];
      return v === null || v === undefined ? '' : v;
    });
  });

  sheet.getRange(sheet.getLastRow() + 1, 1, values.length, headers.length).setValues(values);
  return values.length;
}
