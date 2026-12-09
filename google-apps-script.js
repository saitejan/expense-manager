/**
 * Google Apps Script for Money Track - Expense Manager
 *
 * DEPLOYMENT INSTRUCTIONS:
 * 1. Go to https://script.google.com/
 * 2. Create a new project
 * 3. Copy and paste this entire code
 * 4. Click "Deploy" > "New deployment"
 * 5. Select type: "Web app"
 * 6. Execute as: "Me"
 * 7. Who has access: "Anyone" (required for cross-origin requests)
 * 8. Click "Deploy"
 * 9. Copy the Web App URL and paste it in your Money Track app settings
 *
 * UPDATING AN EXISTING DEPLOYMENT (keeps the same URL):
 * Deploy > Manage deployments > pencil icon > Version: "New version" > Deploy.
 * A brand-new deployment gets a new URL that you must paste into the app again.
 *
 * TOKEN (required for every action: export, sheets, read):
 * 1. Project Settings (gear) > Script Properties > Add property
 *    READ_TOKEN = a long random string (24 to 200 characters)
 * 2. Deploy a new version (see above), so the URL stays the same.
 * 3. Paste the same token in the app: Settings > "Script token", under the Web App URL.
 * Without READ_TOKEN the script refuses every request. Anyone with the URL and the token can
 * add rows and read your sheets, so keep both private.
 *
 * INVESTMENTS: action "investments" replaces the "investments_mcp" tab with the family holdings snapshot
 * pushed by pr/portfolio/build_family_xlsx.py (same token). Add "investments_mcp" to READ_SHEETS if the
 * app should read it.
 *
 * OPTIONAL: READ_SHEETS = a comma-separated list of tab names, e.g. "Holdings,INDmoney".
 * When set, the app can list and read only these tabs (net worth). Export still writes to SHEET_NAME.
 *
 * SPREADSHEET SETUP:
 * - The script will create a new sheet named "Expenses" if it doesn't exist
 * - Or you can specify a different sheet name in the SHEET_NAME variable below
 */

// Configuration
const SHEET_NAME = 'Expenses_app'; // Change this to your preferred sheet name
const SPREADSHEET_ID = null; // Optional: Set a specific spreadsheet ID, or leave null to use the bound spreadsheet

const json = (data) => ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);

/**
 * Checks the token of a request against the READ_TOKEN script property.
 * @return {string|null} The refusal message, or null when the token is correct
 */
function checkToken(token) {
    const expected = PropertiesService.getScriptProperties().getProperty('READ_TOKEN');
    if (!expected || expected.length < 24) {
        return 'The script is locked. Add a READ_TOKEN script property (24+ characters) and deploy a new version.';
    }
    return token === expected ? null : 'Wrong script token. Check the token in the app settings.';
}

/** Tabs the app may list and read: all, or only the READ_SHEETS script property list */
function readableSheet(name) {
    const allowed = (PropertiesService.getScriptProperties().getProperty('READ_SHEETS') || '')
        .split(',').map(s => s.trim()).filter(Boolean);
    return allowed.length === 0 || allowed.indexOf(name) >= 0;
}

/**
 * Read-only access for the app's net worth screen (doPost checks the token first):
 *   { action: 'sheets', token }          → { success, sheets: [names] }
 *   { action: 'read', sheet: NAME, token } → { success, values: [[...], ...] }
 */
function readSheets(data) {
    const spreadsheet = SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
    if (data.action === 'sheets') {
        return { success: true, sheets: spreadsheet.getSheets().map(sheet => sheet.getName()).filter(readableSheet) };
    }
    const name = String(data.sheet || '');
    const sheet = readableSheet(name) ? spreadsheet.getSheetByName(name) : null;
    if (!sheet) return { success: false, message: 'No readable tab with that name.' };
    return { success: true, values: sheet.getDataRange().getValues() };
}

/**
 * Handle POST requests from the Money Track app. The app sends a text/plain POST
 * with a JSON body, so it can read the reply. Every action needs the token.
 */
function doPost(e) {
    try {
        const data = JSON.parse(e.postData.contents);

        const refusal = checkToken(data.token);
        if (refusal) return json({ success: false, message: refusal });

        if (data.action === 'sheets' || data.action === 'read') {
            return json(readSheets(data));
        }

        if (data.action === 'investments') {
            return json(replaceInvestments(data.rows));
        }

        if (data.action === 'export') {
            if (!Array.isArray(data.expenses)) return json({ success: false, message: 'No expenses in the request.' });
            return json(exportExpenses(data.expenses));
        }

        return json({ success: false, message: 'Unknown action.' });

    } catch (error) {
        // Details go to the execution log only, not to the caller
        console.error('Error in doPost: ' + error.stack);
        return json({ success: false, message: 'The script failed. See Executions in the Apps Script editor.' });
    }
}

/**
 * Text that a spreadsheet could run as a formula (=, +, -, @, tab, CR at the start) gets a leading '.
 * Expense text can come from bank emails and SMS that a stranger wrote.
 * Numbers and dates are not changed.
 */
function safeCell(value) {
    return typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
}

// Tab for the family holdings pushed by pr/portfolio/build_family_xlsx.py. Fixed here, not taken
// from the request, so a token holder cannot overwrite any other tab.
const INVESTMENTS_SHEET = 'investments_mcp';
const MAX_INVESTMENT_ROWS = 2000;

/**
 * Replace the investments_mcp tab with a full snapshot:
 *   { action: 'investments', token, rows: [[header...], [row...], ...] }
 * Every row must have the header's length. Writes first, then clears leftover rows, so a failed
 * write never leaves the tab empty. The tab gets a TOTAL row (SUM formulas) above the header.
 */
function replaceInvestments(rows) {
    if (!Array.isArray(rows) || rows.length < 2 || rows.length > MAX_INVESTMENT_ROWS + 1) {
        return { success: false, message: 'rows must be a header plus 1-' + MAX_INVESTMENT_ROWS + ' rows.' };
    }
    const width = Array.isArray(rows[0]) ? rows[0].length : 0;
    if (width === 0 || width > 50 || rows.some(r => !Array.isArray(r) || r.length !== width)) {
        return { success: false, message: 'Every row must be an array with the header length (max 50).' };
    }
    const values = rows.map(r => r.map(v => (v === null || v === undefined) ? '' : safeCell(v)));

    const spreadsheet = SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
    const sheet = spreadsheet.getSheetByName(INVESTMENTS_SHEET) || spreadsheet.insertSheet(INVESTMENTS_SHEET);
    // Row 1: live totals. Row 2: header. Rows 3+: data.
    const col = name => rows[0].indexOf(name);
    const letter = i => String.fromCharCode(65 + i); // width <= 50, totals columns sit in A-Z
    const totals = new Array(width).fill('');
    totals[0] = 'TOTAL';
    ['invested_amount', 'market_value', 'total_pnl'].forEach(name => {
        const i = col(name);
        if (i > 0 && i < 26) totals[i] = '=SUM(' + letter(i) + '3:' + letter(i) + ')';
    });
    const inv = col('invested_amount'), pnl = col('total_pnl'), pct = col('pnl_per');
    if (pct > 0 && inv > 0 && pnl > 0 && pct < 26) {
        totals[pct] = '=IFERROR(ROUND(' + letter(pnl) + '1/' + letter(inv) + '1*100,2),"")';
    }

    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
        sheet.getRange(2, 1, values.length, width).setValues(values);
        sheet.getRange(1, 1, 1, width).setValues([totals]); // formulas built here, not from the request
        const used = values.length + 1, lastRow = sheet.getLastRow(), lastCol = sheet.getLastColumn();
        if (lastRow > used) sheet.getRange(used + 1, 1, lastRow - used, lastCol).clearContent();
        if (lastCol > width) sheet.getRange(1, width + 1, lastRow, lastCol - width).clearContent();
    } finally {
        lock.releaseLock();
    }
    sheet.setFrozenRows(2);
    sheet.getRange(1, 1, 1, width).setFontWeight('bold').setBackground('#DDEBF7').setFontColor('#000000');
    sheet.getRange(2, 1, 1, width).setFontWeight('bold').setBackground('#1F4E78').setFontColor('#FFFFFF');
    return { success: true, message: 'Wrote ' + (values.length - 1) + ' rows to ' + INVESTMENTS_SHEET + '.' };
}

/**
 * Export expenses to Google Sheet
 * @param {Array} expenses - Array of expense objects
 * @return {Object} Result object with success status and message
 */
function exportExpenses(expenses) {
    try {
        // Get or create the spreadsheet and sheet
        const sheet = getOrCreateSheet();

        // Ensure headers exist
        ensureHeaders(sheet);

        // Get existing data to check for duplicates
        const existingData = sheet.getDataRange().getValues();
        const existingIds = new Set();

        // Skip header row (index 0) and collect IDs
        for (let i = 1; i < existingData.length; i++) {
            if (existingData[i][0]) { // Column A contains ID
                existingIds.add(existingData[i][0]);
            }
        }

        // Prepare data rows
        const newRows = [];
        let updatedCount = 0;
        let addedCount = 0;

        expenses.forEach(expense => {
            const row = [
                expense.id || '',
                expense.userId || '',
                expense.amount || 0,
                expense.currency || '',
                expense.amountINR || 0,
                expense.amountUSD || 0,
                expense.description || '',
                expense.tag || '',
                expense.timestamp || '',
                expense.dateStr || '',
                expense.timeStr || '',
                expense.syncStatus || 'synced',
                new Date(), // Last updated timestamp
                // From local date, not the UTC timestamp: 00:30 IST on the 1st is still the previous month in UTC
                (expense.dateStr || expense.timestamp).slice(0, 7),
                (expense.dateStr || expense.timestamp).slice(0, 4),
                expense.type || 'Expense', // 'Expense' rows add to spending. 'Refund' rows subtract. Income, Transfer and Investment rows do not count.
                expense.trip || '',
                expense.account || '',
                expense.note || ''
            ].map(safeCell);

            // Check if this expense already exists
            if (existingIds.has(expense.id)) {
                // Update existing row
                updateExistingRow(sheet, existingData, expense.id, row);
                updatedCount++;
            } else {
                // Add to new rows
                newRows.push(row);
                addedCount++;
            }
        });

        // Append new rows if any
        if (newRows.length > 0) {
            const lastRow = sheet.getLastRow();
            sheet.getRange(lastRow + 1, 1, newRows.length, newRows[0].length).setValues(newRows);
        }

        // Format the sheet
        formatSheet(sheet);

        // Return success response
        return {
            success: true,
            message: `Successfully exported ${expenses.length} expenses (${addedCount} new, ${updatedCount} updated)`,
            stats: {
                total: expenses.length,
                added: addedCount,
                updated: updatedCount
            }
        };

    } catch (error) {
        console.error('Error in exportExpenses: ' + error.stack);
        return {
            success: false,
            message: 'The export failed. See Executions in the Apps Script editor.'
        };
    }
}

/**
 * Get or create the target sheet
 * @return {Sheet} The target sheet
 */
function getOrCreateSheet() {
    let spreadsheet;

    if (SPREADSHEET_ID) {
        spreadsheet = SpreadsheetApp.openById(SPREADSHEET_ID);
    } else {
        spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
        if (!spreadsheet) {
            // Create a new spreadsheet if none exists
            spreadsheet = SpreadsheetApp.create('Money Track - Expenses');
        }
    }

    let sheet = spreadsheet.getSheetByName(SHEET_NAME);

    if (!sheet) {
        sheet = spreadsheet.insertSheet(SHEET_NAME);
    }

    return sheet;
}

/**
 * Ensure the sheet has proper headers
 * @param {Sheet} sheet - The target sheet
 */
function ensureHeaders(sheet) {
    const headers = [
        'id',
        'userId',
        'amount',
        'currency',
        'amountINR',
        'amountUSD',
        'description',
        'tag',
        'timestamp',
        'dateStr',
        'timeStr',
        'syncStatus',
        'Last Updated',
        'Month',
        'Year',
        'Type',
        'Trip',
        'Account',
        'Note'
    ];
    // Write headers on an empty sheet, and also when an older sheet lacks the newer columns
    const current = sheet.getLastRow() === 0 ? [] : sheet.getRange(1, 1, 1, headers.length).getValues()[0];
    if (current.join('|') !== headers.join('|')) {
        sheet.getRange(1, 1, 1, headers.length).setValues([headers]);

        // Format headers
        const headerRange = sheet.getRange(1, 1, 1, headers.length);
        headerRange.setFontWeight('bold');
        headerRange.setBackground('#4F46E5'); // Indigo color
        headerRange.setFontColor('#FFFFFF');
        headerRange.setHorizontalAlignment('center');
    }
}

/**
 * Update an existing row with new data
 * @param {Sheet} sheet - The target sheet
 * @param {Array} existingData - Current sheet data
 * @param {string} id - The expense ID to update
 * @param {Array} newRow - The new row data
 */
function updateExistingRow(sheet, existingData, id, newRow) {
    for (let i = 1; i < existingData.length; i++) {
        if (existingData[i][0] === id) {
            // Found the row, update it
            sheet.getRange(i + 1, 1, 1, newRow.length).setValues([newRow]);
            break;
        }
    }
}

/**
 * Format the sheet for better readability
 * @param {Sheet} sheet - The target sheet
 */
function formatSheet(sheet) {
    const columnCount = sheet.getLastColumn();

    // Auto-resize columns
    for (let i = 1; i <= columnCount; i++) {
        sheet.autoResizeColumn(i);
    }

    // Freeze header row
    sheet.setFrozenRows(1);

    // Add alternating row colors for data rows
    const lastRow = sheet.getLastRow();
    if (lastRow > 1) {
        const dataRange = sheet.getRange(2, 1, lastRow - 1, columnCount);

        // Apply banding (alternating colors). Existing banding must go first: applying it twice throws,
        // which used to abort formatting on every export after the first.
        sheet.getBandings().forEach(banding => banding.remove());
        dataRange.applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, false, false);
    }

    // Format amount columns as numbers
    if (lastRow > 1) {
        // Original amount column
        const amountRange = sheet.getRange(2, 3, lastRow - 1, 1);
        amountRange.setNumberFormat('#,##0.00');

        // Amount INR column
        const amountINRRange = sheet.getRange(2, 5, lastRow - 1, 1);
        amountINRRange.setNumberFormat('₹#,##0.00');

        // Amount USD column
        const amountUSDRange = sheet.getRange(2, 6, lastRow - 1, 1);
        amountUSDRange.setNumberFormat('$#,##0.00');
    }

    // Format timestamp column
    if (lastRow > 1) {
        const timestampRange = sheet.getRange(2, 9, lastRow - 1, 1);
        timestampRange.setNumberFormat('yyyy-mm-dd hh:mm:ss');

        // Column 13 is "Last Updated" (column 10 is dateStr)
        const lastUpdatedRange = sheet.getRange(2, 13, lastRow - 1, 1);
        lastUpdatedRange.setNumberFormat('yyyy-mm-dd hh:mm:ss');
    }
}

/**
 * Test function to verify the script works
 * Run this function manually to test
 */
function testExport() {
    const testData = {
        action: 'export',
        expenses: [
            {
                id: 'test-1',
                userId: 'test-user',
                amount: 100.50,
                currency: 'USD',
                amountINR: 8350.00,
                amountUSD: 100.50,
                description: 'Test Expense 1',
                tag: 'Food',
                timestamp: new Date().toISOString(),
                dateStr: '2025-12-27',
                timeStr: '10:30',
                syncStatus: 'synced',
                type: 'Expense',
                trip: 'Goa Dec'
            },
            {
                id: 'test-2',
                userId: 'test-user',
                amount: 500.00,
                currency: 'INR',
                amountINR: 500.00,
                amountUSD: 6.02,
                description: 'Test Expense 2',
                tag: 'Shopping',
                timestamp: new Date().toISOString(),
                dateStr: '2025-12-27',
                timeStr: '14:45',
                syncStatus: 'synced',
                type: 'Income',
                trip: ''
            }
        ]
    };

    const result = exportExpenses(testData.expenses);
    Logger.log('Test result: ' + JSON.stringify(result));
}
